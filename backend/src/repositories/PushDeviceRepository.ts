import crypto from 'crypto';
import { db } from '../lib/firebase';
import { AppError } from '../middleware/error-handler';
import {
  PushDeviceRecord,
  RegisterPushDeviceInput,
  isPushDeviceActive,
} from '../features/push_notifications/push-notifications.types';

export class PushDeviceRepository {
  private readonly collection = db.collection('push_devices');

  public static generateDeviceId(fcmToken: string): string {
    const hash = crypto.createHash('sha256').update(fcmToken).digest('hex');
    return `dev_${hash}`;
  }

  public static redactToken(token: string): string {
    if (!token || token.length < 12) return '***';
    return `${token.slice(0, 6)}...${token.slice(-4)}`;
  }

  /**
   * Idempotently upserts a device registration for a user.
   * If the token was previously registered by another user, rejects with 409 PUSH_TOKEN_CONFLICT.
   * Cross-user token hijacking is forbidden; normal account switching relies on logout token invalidation.
   */
  private buildUpsertRecord(
    existingSnap: { exists: boolean; data(): unknown },
    docId: string,
    userId: string,
    input: RegisterPushDeviceInput,
    now: string
  ): { record: PushDeviceRecord; merge: boolean } {
    if (existingSnap.exists) {
      const data = existingSnap.data() as PushDeviceRecord;
      if (data.user_id !== userId) {
        throw new AppError(
          409,
          'Este token FCM já está associado a outro usuário. O usuário anterior deve invalidar o token ao sair.',
          'PUSH_TOKEN_CONFLICT'
        );
      }

      const updatedRecord: PushDeviceRecord = {
        ...data,
        platform: input.platform,
        app_version: input.app_version ?? data.app_version,
        device_model: input.device_model ?? data.device_model,
        // Not kept from before: an older app on the same token cannot build the notification.
        chat_messages: input.chat_messages === true,
        updated_at: now,
        last_seen_at: now,
      };
      return { record: updatedRecord, merge: true };
    }

    const newRecord: PushDeviceRecord = {
      id: docId,
      user_id: userId,
      fcm_token: input.fcm_token,
      platform: input.platform,
      app_version: input.app_version,
      device_model: input.device_model,
      chat_messages: input.chat_messages === true,
      created_at: now,
      updated_at: now,
      last_seen_at: now,
    };
    return { record: newRecord, merge: false };
  }

  async upsertDevice(
    userId: string,
    input: RegisterPushDeviceInput
  ): Promise<PushDeviceRecord> {
    const docId = PushDeviceRepository.generateDeviceId(input.fcm_token);
    const docRef = this.collection.doc(docId);
    const now = new Date().toISOString();

    const txRunner = (this.collection as unknown as {
      firestore?: {
        runTransaction?: <T>(fn: (tx: FirebaseFirestore.Transaction) => Promise<T>) => Promise<T>;
      };
    })?.firestore;

    if (txRunner && typeof txRunner.runTransaction === 'function') {
      return txRunner.runTransaction(async (tx) => {
        const existingSnap = await tx.get(docRef);
        const { record, merge } = this.buildUpsertRecord(existingSnap, docId, userId, input, now);
        if (merge) {
          tx.set(docRef, record, { merge: true });
        } else {
          tx.set(docRef, record);
        }
        return record;
      });
    }

    // Fallback only for unit test collection stubs that omit .firestore
    const existingSnap = await docRef.get();
    const { record, merge } = this.buildUpsertRecord(existingSnap, docId, userId, input, now);
    if (merge) {
      await docRef.set(record, { merge: true });
    } else {
      await docRef.set(record);
    }
    return record;
  }

  /**
   * Deletes a device registration by token, ensuring it belongs to the authenticated user.
   * Returns true if deleted, false if not found or belongs to another user.
   */
  async deleteDeviceByToken(userId: string, fcmToken: string): Promise<boolean> {
    const docId = PushDeviceRepository.generateDeviceId(fcmToken);
    const docRef = this.collection.doc(docId);
    const snap = await docRef.get();

    if (!snap.exists) {
      return false;
    }

    const data = snap.data() as PushDeviceRecord;
    if (data.user_id !== userId) {
      // Security: Prevent cross-user deletion.
      return false;
    }

    await docRef.delete();
    return true;
  }

  /**
   * Deletes a device document directly by its doc ID (used for pruning invalid FCM tokens).
   */
  async deleteDeviceById(docId: string): Promise<void> {
    await this.collection.doc(docId).delete();
  }

  /**
   * Retrieves all registered devices for a specific user.
   * If onlyActive is true, devices inactive beyond the lease threshold are omitted.
   */
  async getDevicesByUserId(
    userId: string,
    options?: { onlyActive?: boolean; now?: Date }
  ): Promise<PushDeviceRecord[]> {
    const snap = await this.collection.where('user_id', '==', userId).get();
    const records = snap.docs.map((doc) => doc.data() as PushDeviceRecord);
    if (options?.onlyActive) {
      return records.filter((r) => isPushDeviceActive(r, options.now));
    }
    return records;
  }

  /** Active devices of several users, 30 per query (the Firestore `in` limit). */
  async getDevicesByUserIds(userIds: string[], options?: { now?: Date }): Promise<PushDeviceRecord[]> {
    const devices: PushDeviceRecord[] = [];
    for (let i = 0; i < userIds.length; i += 30) {
      const snap = await this.collection.where('user_id', 'in', userIds.slice(i, i + 30)).get();
      devices.push(...snap.docs.map((doc) => doc.data() as PushDeviceRecord));
    }
    return devices.filter((device) => isPushDeviceActive(device, options?.now));
  }

  /**
   * Retrieves a device by its FCM token.
   */
  async getDeviceByToken(fcmToken: string): Promise<PushDeviceRecord | null> {
    const docId = PushDeviceRepository.generateDeviceId(fcmToken);
    const snap = await this.collection.doc(docId).get();
    if (!snap.exists) return null;
    return snap.data() as PushDeviceRecord;
  }
}
