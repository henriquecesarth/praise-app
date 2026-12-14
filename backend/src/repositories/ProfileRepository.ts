import { FieldValue } from 'firebase-admin/firestore';
import { authAdmin, db } from '../lib/firebase';
import { AppError } from '../middleware/error-handler';
import { AccountDeletionRepository } from './AccountDeletionRepository';

const BATCH_SIZE = 400;

/** The signed-in person's own profile, and how ministries see its name. */
export class ProfileRepository {
  private readonly usersCol = db.collection('users');
  private readonly membersCol = db.collection('ministry_members');

  constructor(
    private readonly deletions: Pick<AccountDeletionRepository, 'isDeletionPending'> = new AccountDeletionRepository()
  ) {}

  /**
   * users/{id} is the source of truth; the copies in ministry_members and the Auth displayName
   * follow it. Every step is idempotent, so a partial failure is fixed by sending the name again.
   */
  async updateName(userId: string, name: string): Promise<void> {
    const userRef = this.usersCol.doc(userId);
    if ((await userRef.get()).exists) {
      // update() and not set(): a profile removed meanwhile must not come back.
      await userRef.update({ name });
    } else {
      await this.createProfile(userId, name);
    }

    const snap = await this.membersCol.where('user_id', '==', userId).get();
    // A ministry the person already left keeps the name it knew.
    const active = snap.docs.filter((doc) => doc.data()?.status !== 'removed');
    for (let start = 0; start < active.length; start += BATCH_SIZE) {
      const batch = db.batch();
      for (const doc of active.slice(start, start + BATCH_SIZE)) batch.update(doc.ref, { name });
      await batch.commit();
    }

    await authAdmin.updateUser(userId, { displayName: name });
  }

  /** The profile name, else the Auth display name, else ''. */
  async getName(userId: string): Promise<string> {
    const data = (await this.usersCol.doc(userId).get()).data();
    const stored = String(data?.name || data?.displayName || '').trim();
    if (stored) return stored;
    return String((await authAdmin.getUser(userId)).displayName || '').trim();
  }

  /** Stored profile names, keyed by user id. */
  async getNamesByUserId(userIds: string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return names;

    const users = await db.getAll(...unique.map((id) => this.usersCol.doc(id)));
    for (const doc of users) {
      const name = String(doc.data()?.name || doc.data()?.displayName || '').trim();
      if (name) names.set(doc.id, name);
    }
    return names;
  }

  /** An account without a profile document gets one, unless it is being deleted. */
  private async createProfile(userId: string, name: string): Promise<void> {
    let record;
    try {
      record = await authAdmin.getUser(userId);
    } catch (error) {
      if ((error as { code?: string })?.code === 'auth/user-not-found') {
        throw new AppError(404, 'Perfil de usuário não encontrado.');
      }
      throw error;
    }

    const userRef = this.usersCol.doc(userId);
    try {
      await userRef.create({ id: userId, email: record.email || '', name, createdAt: new Date().toISOString() });
    } catch (error) {
      const code = (error as { code?: number | string })?.code;
      if (code !== 6 && code !== 'already-exists') throw error;
      await userRef.update({ name });
      return;
    }

    // Checked after writing: a deletion marked from here on removes this document itself.
    if (await this.deletions.isDeletionPending(userId)) {
      await userRef.delete();
      throw new AppError(403, 'Sua conta está em processo de exclusão ou foi excluída.', {
        code: 'ACCOUNT_DELETION_IN_PROGRESS',
      });
    }
  }

  /** Accounts without a profile document get one, so a photo has somewhere to be recorded. */
  async ensureProfile(userId: string): Promise<void> {
    if ((await this.usersCol.doc(userId).get()).exists) return;
    const record = await authAdmin.getUser(userId);
    await this.createProfile(userId, record.displayName || record.email?.split('@')[0] || 'Usuário');
  }

  /**
   * Set before an object is written and cleared only after it is deleted, so account deletion
   * knows when the storage has to be called. False when there is no profile document.
   */
  async setAvatarStored(userId: string, stored: boolean): Promise<boolean> {
    return this.updateIfPresent(userId, { avatar_stored: stored ? true : FieldValue.delete() });
  }

  async getAvatarVersion(userId: string): Promise<string | undefined> {
    const version = (await this.usersCol.doc(userId).get()).data()?.avatar_version;
    return typeof version === 'string' && version ? version : undefined;
  }

  /** False when there is no profile document to hold it. */
  async setAvatarVersion(userId: string, version: string | null): Promise<boolean> {
    return this.updateIfPresent(userId, { avatar_version: version ?? FieldValue.delete() });
  }

  private async updateIfPresent(userId: string, data: Record<string, unknown>): Promise<boolean> {
    try {
      await this.usersCol.doc(userId).update(data);
      return true;
    } catch (error) {
      const code = (error as { code?: number | string })?.code;
      if (code === 5 || code === 'not-found') return false;
      throw error;
    }
  }

  /** The account behind an active member of this ministry, found by member id or by user id. */
  async findMemberUserId(ministryId: string, memberId: string): Promise<string | undefined> {
    const byId = (await this.membersCol.doc(memberId).get()).data();
    const rows =
      byId?.ministry_id === ministryId
        ? [byId]
        : (await this.membersCol.where('user_id', '==', memberId).get()).docs
            .map((doc) => doc.data())
            .filter((data) => data.ministry_id === ministryId);
    return rows.find((data) => data.status !== 'removed' && data.user_id)?.user_id as string | undefined;
  }

  /**
   * Current profile names of a ministry's active members, keyed by member id and by user id.
   * Only the ids asked for are read. Manual members have no account and are left out.
   */
  async getMemberNames(ministryId: string, ids: string[]): Promise<Map<string, string>> {
    const wanted = new Set(ids);
    const names = new Map<string, string>();
    if (wanted.size === 0) return names;

    const snap = await this.membersCol.where('ministry_id', '==', ministryId).get();
    const linked = snap.docs
      .map((doc) => ({ id: doc.id, data: doc.data() }))
      .filter(({ id, data }) => data.status !== 'removed' && data.user_id && (wanted.has(id) || wanted.has(data.user_id)));
    if (linked.length === 0) return names;

    const byUser = await this.getNamesByUserId(linked.map(({ data }) => data.user_id as string));

    for (const { id, data } of linked) {
      const name = byUser.get(data.user_id);
      if (!name) continue;
      names.set(id, name);
      names.set(data.user_id, name);
    }
    return names;
  }
}
