import { createHash } from 'crypto';
import { FieldPath } from 'firebase-admin/firestore';
import { db } from '../lib/firebase';
import { AppError } from '../middleware/error-handler';
import {
  UserNotificationRecord,
  PushStatus,
  encodeNotificationCursor,
  decodeNotificationCursor,
} from '../features/notifications/notification.types';

const WRITE_CHUNK = 400;
const RETENTION_MS = 90 * 24 * 60 * 60_000;

/** gRPC NOT_FOUND. */
const isNotFound = (err: unknown): boolean => (err as { code?: number }).code === 5;

/** Delivery bookkeeping stays on the server. */
function toRecord(id: string, data: any): UserNotificationRecord {
  const { push_status: _status, expires_at: _expires, ...record } = data;
  return { ...record, id } as UserNotificationRecord;
}

export class NotificationRepository {
  private readonly col = db.collection('user_notifications');

  /**
   * Generates a collision-safe, deterministic document ID using SHA-256 of the full canonical dedupe key.
   */
  private generateDocId(dedupeKey: string): string {
    const hash = createHash('sha256').update(dedupeKey, 'utf8').digest('hex');
    return `notif_${hash}`;
  }

  /**
   * Persists notifications under deterministic ids, atomically per chunk: an existing dedupe_key
   * is left untouched, so repeating an event never creates a second item. Returns the ids in order.
   */
  async createMany(
    items: Array<Omit<UserNotificationRecord, 'id' | 'created_at' | 'read_at'>>
  ): Promise<string[]> {
    const ids = items.map((item) => this.generateDocId(item.dedupe_key));
    for (let start = 0; start < items.length; start += WRITE_CHUNK) {
      const chunk = items.slice(start, start + WRITE_CHUNK);
      const refs = chunk.map((_item, i) => this.col.doc(ids[start + i]));
      await db.runTransaction(async (tx) => {
        const snaps = await tx.getAll(...refs);
        const now = new Date();
        snaps.forEach((snap, i) => {
          if (snap.exists) return;
          tx.set(refs[i], {
            ...chunk[i],
            id: refs[i].id,
            created_at: now.toISOString(),
            read_at: null,
            push_status: 'pending',
            // For the Firestore TTL policy.
            expires_at: new Date(now.getTime() + RETENTION_MS),
          });
        });
      });
    }
    return ids;
  }

  /** Takes the items still waiting for a push; each one is handed out to a single sender. */
  async claimPush(ids: string[]): Promise<string[]> {
    const claimed: string[] = [];
    try {
      for (let start = 0; start < ids.length; start += WRITE_CHUNK) {
        const refs = ids.slice(start, start + WRITE_CHUNK).map((id) => this.col.doc(id));
        const taken = await db.runTransaction(async (tx) => {
          const waiting = (await tx.getAll(...refs)).filter((snap) => snap.data()?.push_status === 'pending');
          for (const snap of waiting) tx.update(snap.ref, { push_status: 'sending' });
          return waiting.map((snap) => snap.id);
        });
        claimed.push(...taken);
      }
    } catch (err) {
      // Nothing was sent yet: give back what was taken, or it would stay "sending" for good.
      await this.setPushStatus(new Map(claimed.map((id) => [id, 'pending' as const])));
      throw err;
    }
    return claimed;
  }

  async setPushStatus(statuses: Map<string, PushStatus>): Promise<void> {
    const entries = [...statuses];
    for (let start = 0; start < entries.length; start += WRITE_CHUNK) {
      const chunk = entries.slice(start, start + WRITE_CHUNK);
      const batch = db.batch();
      for (const [id, push_status] of chunk) batch.update(this.col.doc(id), { push_status });
      try {
        await batch.commit();
      } catch (err) {
        if (!isNotFound(err)) throw err;
        // One item was deleted meanwhile, which fails the whole batch: write the others one by one.
        for (const [id, push_status] of chunk) {
          await this.col.doc(id).update({ push_status }).catch((e) => {
            if (!isNotFound(e)) throw e;
          });
        }
      }
    }
  }

  /**
   * Retrieves paginated notifications for an authenticated user, newest first.
   */
  async getNotificationsByUser(
    userId: string,
    options: { limit: number; cursor?: string }
  ): Promise<{ items: UserNotificationRecord[]; nextCursor: string | null }> {
    const fetchLimit = options.limit + 1;

    try {
      let query = this.col
        .where('user_id', '==', userId)
        .orderBy('created_at', 'desc')
        .orderBy(FieldPath.documentId(), 'desc');

      if (options.cursor) {
        const cursorData = decodeNotificationCursor(options.cursor, userId);
        query = query.startAfter(cursorData.c, cursorData.id);
      }

      const snap = await query.limit(fetchLimit).get();
      const docs = snap.docs.map(
        (d) => toRecord(d.id, d.data())
      );

      const hasNext = docs.length > options.limit;
      const items = hasNext ? docs.slice(0, options.limit) : docs;

      let nextCursor: string | null = null;
      if (hasNext && items.length > 0) {
        const last = items[items.length - 1];
        nextCursor = encodeNotificationCursor({
          id: last.id,
          c: last.created_at,
          u: userId,
        });
      }

      return { items, nextCursor };
    } catch (err: any) {
      if (process.env.NODE_ENV === 'production') {
        console.error('Erro na query de notificações do Firestore:', err);
        throw new AppError(
          500,
          'Erro ao consultar notificações. Verifique os índices do banco de dados.',
          { code: 'INDEX_REQUIRED_OR_QUERY_ERROR' }
        );
      }

      // Development / Test fallback when index is missing
      const snap = await this.col.where('user_id', '==', userId).get();
      let all = snap.docs.map(
        (d) => toRecord(d.id, d.data())
      );
      all.sort((a, b) => {
        if (b.created_at !== a.created_at) {
          return b.created_at > a.created_at ? 1 : -1;
        }
        return b.id > a.id ? 1 : -1;
      });

      if (options.cursor) {
        const cursorData = decodeNotificationCursor(options.cursor, userId);
        const idx = all.findIndex(
          (item) => item.created_at === cursorData.c && item.id === cursorData.id
        );
        if (idx !== -1) {
          all = all.slice(idx + 1);
        }
      }

      const hasNext = all.length > options.limit;
      const items = hasNext ? all.slice(0, options.limit) : all;
      let nextCursor: string | null = null;
      if (hasNext && items.length > 0) {
        const last = items[items.length - 1];
        nextCursor = encodeNotificationCursor({
          id: last.id,
          c: last.created_at,
          u: userId,
        });
      }

      return { items, nextCursor };
    }
  }

  /**
   * Counts unread notifications of a user in the given ministries. Equality filters only, so the
   * single-field indexes serve it.
   */
  async getUnreadCount(userId: string, ministryIds: string[]): Promise<number> {
    const counts = await Promise.all(
      ministryIds.map(async (ministryId) => {
        const query = this.col
          .where('user_id', '==', userId)
          .where('read_at', '==', null)
          .where('ministry_id', '==', ministryId);
        try {
          return (await query.count().get()).data().count;
        } catch {
          // Fallback if count() aggregation fails
          return (await query.get()).size;
        }
      })
    );
    return counts.reduce((total, count) => total + count, 0);
  }

  /**
   * Marks a specific notification as read.
   * Fails closed with 404 if notification doesn't exist or belongs to another user.
   */
  async markAsRead(notificationId: string, userId: string): Promise<UserNotificationRecord> {
    const ref = this.col.doc(notificationId);
    const snap = await ref.get();

    if (!snap.exists) {
      throw new AppError(404, 'Notificação não encontrada.');
    }

    const data = snap.data() as UserNotificationRecord;
    if (data.user_id !== userId) {
      throw new AppError(404, 'Notificação não encontrada.');
    }

    if (data.read_at) {
      return toRecord(snap.id, data);
    }

    const now = new Date().toISOString();
    await ref.update({ read_at: now });
    return toRecord(snap.id, { ...data, read_at: now });
  }

  /**
   * Marks all unread notifications for a user as read.
   */
  async markAllAsRead(userId: string): Promise<{ updatedCount: number }> {
    const snap = await this.col
      .where('user_id', '==', userId)
      .where('read_at', '==', null)
      .get();

    if (snap.empty) {
      return { updatedCount: 0 };
    }

    const now = new Date().toISOString();
    for (let i = 0; i < snap.docs.length; i += WRITE_CHUNK) {
      const batch = db.batch();
      snap.docs.slice(i, i + WRITE_CHUNK).forEach((doc) => {
        batch.update(doc.ref, { read_at: now });
      });
      await batch.commit();
    }

    return { updatedCount: snap.size };
  }

  /**
   * Deletes all notifications for a user (used during account deletion).
   */
  async deleteNotificationsByUserId(userId: string): Promise<number> {
    const snap = await this.col.where('user_id', '==', userId).get();
    if (snap.empty) return 0;

    for (let i = 0; i < snap.docs.length; i += WRITE_CHUNK) {
      const batch = db.batch();
      snap.docs.slice(i, i + WRITE_CHUNK).forEach((doc) => {
        batch.delete(doc.ref);
      });
      await batch.commit();
    }

    return snap.size;
  }
}
