import { db } from '../lib/firebase';
import {
  NOTIFICATION_CATEGORIES,
  NotificationPreferences,
} from '../features/notifications/notification.types';

/** Every category is on until the person turns it off. */
const withDefaults = (stored: Record<string, unknown> | undefined): NotificationPreferences =>
  Object.fromEntries(
    NOTIFICATION_CATEGORIES.map((category) => [category, stored?.[category] !== false])
  ) as NotificationPreferences;

/** One document per user, keyed by the user id. */
export class NotificationPreferenceRepository {
  private readonly col = db.collection('notification_preferences');

  async get(userId: string): Promise<NotificationPreferences> {
    return withDefaults((await this.col.doc(userId).get()).data());
  }

  async getMany(userIds: string[]): Promise<Map<string, NotificationPreferences>> {
    const found = new Map<string, NotificationPreferences>();
    for (let i = 0; i < userIds.length; i += 300) {
      const refs = userIds.slice(i, i + 300).map((id) => this.col.doc(id));
      for (const doc of await db.getAll(...refs)) found.set(doc.id, withDefaults(doc.data()));
    }
    return found;
  }

  async update(userId: string, changes: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
    await this.col.doc(userId).set({ ...changes, updated_at: new Date().toISOString() }, { merge: true });
    return this.get(userId);
  }
}
