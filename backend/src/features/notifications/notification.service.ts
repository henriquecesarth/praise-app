import { db } from '../../lib/firebase';
import { NotificationRepository } from '../../repositories/NotificationRepository';
import { NotificationDelivery } from './notification-delivery.service';
import { ScheduleRecord, ScheduleCommentRecord } from '../../repositories/ScheduleRepository';
import { AnnouncementRecord } from '../../repositories/AnnouncementRepository';
import { MinistryRepository } from '../../repositories/MinistryRepository';
import { isHiddenFrom } from '../schedules/schedule-visibility';
import type { PrepEventRecord } from '../schedules/prep-events';
import type { DevotionalRecord } from '../../repositories/DevotionalRepository';
import { NotificationPreferenceRepository } from '../../repositories/NotificationPreferenceRepository';
import { addDays, nowInFortaleza } from '../../lib/local-date';
import {
  UserNotificationRecord,
  NotificationPreferences,
} from './notification.types';

export const MATERIAL_SCHEDULE_FIELDS = [
  'title',
  'date',
  'time',
  'duration_minutes',
  'durationMinutes',
] as const;

export function hasMaterialScheduleChanges(
  existing: Partial<ScheduleRecord>,
  updated: Partial<ScheduleRecord>
): boolean {
  if (updated.title !== undefined && updated.title !== existing.title) return true;
  if (updated.date !== undefined && updated.date !== existing.date) return true;
  if (updated.time !== undefined && updated.time !== existing.time) return true;

  const existingDuration =
    existing.duration_minutes !== undefined
      ? existing.duration_minutes
      : existing.durationMinutes;
  const updatedDuration =
    updated.duration_minutes !== undefined
      ? updated.duration_minutes
      : updated.durationMinutes;

  if (updatedDuration !== undefined && updatedDuration !== existingDuration) {
    return true;
  }

  return false;
}

export function formatDateBr(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
}

export function sanitizeAuthorDisplayName(rawName?: string): string {
  if (!rawName) return 'Um integrante';
  const trimmed = rawName.trim();
  // Reject email, phone patterns, or raw UIDs/hashes
  if (
    !trimmed ||
    trimmed.includes('@') ||
    /^[0-9+() -]{8,}$/.test(trimmed) ||
    /^[a-zA-Z0-9_-]{24,}$/.test(trimmed)
  ) {
    return 'Um integrante';
  }
  return trimmed;
}

export class NotificationService {
  constructor(
    private readonly repo: NotificationRepository = new NotificationRepository(),
    private readonly delivery: NotificationDelivery = new NotificationDelivery(),
    private readonly ministryRepo: MinistryRepository = new MinistryRepository(),
    private readonly preferences: NotificationPreferenceRepository = new NotificationPreferenceRepository()
  ) {}

  /** Who may be told about a schedule: everyone given, or only the admins when it is private. */
  private async scheduleRecipients(
    ministryId: string,
    schedule: ScheduleRecord,
    userIds: string[]
  ): Promise<string[]> {
    if (!isHiddenFrom(schedule, false) || userIds.length === 0) return userIds;
    const adminIds = await this.ministryRepo.getAdminUserIds(ministryId);
    return userIds.filter((id) => adminIds.has(id));
  }

  sanitizeAuthorDisplayName(rawName?: string): string {
    return sanitizeAuthorDisplayName(rawName);
  }

  /** Ministries the person is in now, as member or owner. */
  async activeMinistryIds(userId: string): Promise<string[]> {
    const [memberships, owned] = await Promise.all([
      db.collection('ministry_members').where('user_id', '==', userId).get(),
      db.collection('ministries').where('owner_user_id', '==', userId).get(),
    ]);
    const ids = memberships.docs.filter((d) => d.data().status !== 'removed').map((d) => d.data().ministry_id);
    return [...new Set<string>([...ids, ...owned.docs.map((d) => d.id)].filter(Boolean))];
  }

  async listUserNotifications(
    userId: string,
    options: { limit: number; cursor?: string }
  ): Promise<{ items: UserNotificationRecord[]; nextCursor: string | null }> {
    const current = new Set(await this.activeMinistryIds(userId));
    let cursor = options.cursor;
    // A page made only of hidden items would look like the end of the list, so read on a little.
    for (let read = 1; ; read++) {
      const page = await this.repo.getNotificationsByUser(userId, { ...options, cursor });
      const items = page.items.filter((item) => current.has(item.ministry_id));
      if (items.length > 0 || !page.nextCursor || read === 5) return { items, nextCursor: page.nextCursor };
      cursor = page.nextCursor;
    }
  }

  async getUnreadCount(userId: string): Promise<number> {
    return this.repo.getUnreadCount(userId, await this.activeMinistryIds(userId));
  }

  getPreferences(userId: string): Promise<NotificationPreferences> {
    return this.preferences.get(userId);
  }

  updatePreferences(userId: string, changes: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
    return this.preferences.update(userId, changes);
  }

  async markAsRead(notificationId: string, userId: string): Promise<UserNotificationRecord> {
    return this.repo.markAsRead(notificationId, userId);
  }

  async markAllAsRead(userId: string): Promise<{ updatedCount: number }> {
    return this.repo.markAllAsRead(userId);
  }

  /**
   * Resolves schedule participants to authenticated user_ids within a ministry.
   */
  async resolveParticipantUserIds(
    ministryId: string,
    participants: Array<{ id: string; name?: string }>
  ): Promise<string[]> {
    if (!participants || participants.length === 0) return [];

    const rawIds = Array.from(
      new Set(
        participants
          .map((p) => (p as any).userId || (p as any).user_id || p.id)
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      )
    );

    if (rawIds.length === 0) return [];

    try {
      const membersSnap = await db
        .collection('ministry_members')
        .where('ministry_id', '==', ministryId)
        .get();

      const memberDocMap = new Map<string, string>(); // memberDocId -> user_id
      const memberUserSet = new Set<string>(); // set of all member user_ids

      for (const doc of membersSnap.docs) {
        const data = doc.data();
        if (data.status === 'removed') continue;
        if (data.user_id) {
          memberDocMap.set(doc.id, data.user_id);
          memberUserSet.add(data.user_id);
        }
      }

      const resolved = new Set<string>();
      for (const id of rawIds) {
        if (memberDocMap.has(id)) {
          resolved.add(memberDocMap.get(id)!);
        } else if (memberUserSet.has(id)) {
          resolved.add(id);
        }
      }

      return Array.from(resolved);
    } catch (err) {
      console.warn('Erro ao resolver participantes da escala para user_ids:', err);
      return [];
    }
  }

  /**
   * Resolves active member user_ids for a ministry.
   */
  async resolveMinistryMemberUserIds(
    ministryId: string,
    excludeUserId?: string
  ): Promise<string[]> {
    try {
      const [membersSnap, minDoc] = await Promise.all([
        db.collection('ministry_members').where('ministry_id', '==', ministryId).get(),
        db.collection('ministries').doc(ministryId).get(),
      ]);

      const userIds = new Set<string>();

      for (const doc of membersSnap.docs) {
        const data = doc.data();
        if (data?.status === 'removed') continue;
        const uid = data?.user_id;
        if (uid && (!excludeUserId || uid !== excludeUserId)) {
          userIds.add(uid);
        }
      }

      if (minDoc.exists) {
        const ownerId = minDoc.data()?.owner_user_id;
        if (ownerId && (!excludeUserId || ownerId !== excludeUserId)) {
          userIds.add(ownerId);
        }
      }

      return Array.from(userIds);
    } catch (err) {
      console.warn('Erro ao buscar membros do ministério para notificações:', err);
      return [];
    }
  }

  /**
   * Triggers schedule_assigned notifications for newly assigned participants.
   * Employs assignment occurrence timestamps to ensure that if a member is
   * removed and re-assigned in a subsequent mutation, a new notification is delivered,
   * while concurrent duplicates or retries of the same mutation are deduped.
   */
  async notifyScheduleAssigned(
    ministryId: string,
    schedule: ScheduleRecord,
    participantUserIds: string[],
    actorId?: string,
    publication?: string
  ): Promise<void> {
    const dateFormatted = formatDateBr(schedule.date);
    const timeFormatted = schedule.time ? ` às ${schedule.time}` : '';
    const title = `Nova escala: ${schedule.title}`;
    const body = `Você foi escalado(a) para ${schedule.title} (${dateFormatted}${timeFormatted}).`;

    const userIds = await this.scheduleRecipients(ministryId, schedule, participantUserIds);
    const recipients = userIds
      .filter((userId) => !actorId || userId !== actorId)
      .map((userId) => {
        const participant = schedule.participants?.find(
          (p: any) => p.user_id === userId || p.id === userId
        );
        const occurrence =
          publication || participant?.assigned_at || schedule.updated_at || schedule.created_at || 'initial';
        return { userId, dedupeKey: `sched_assign_${schedule.id}_${userId}_${occurrence}` };
      });

    await this.delivery.dispatch({
      ministryId,
      type: 'schedule_assigned',
      pushType: 'schedule',
      resourceId: schedule.id,
      title,
      body,
      recipients,
      actorId,
    });
  }

  /**
   * Triggers schedule_updated notifications when material fields change.
   * Also identifies newly assigned participants and triggers schedule_assigned for them.
   */
  async notifyScheduleUpdated(
    ministryId: string,
    previousSchedule: ScheduleRecord,
    updatedSchedule: ScheduleRecord,
    actorId?: string
  ): Promise<void> {
    const prevUserIds = await this.resolveParticipantUserIds(
      ministryId,
      previousSchedule.participants || []
    );
    const updatedUserIds = await this.resolveParticipantUserIds(
      ministryId,
      updatedSchedule.participants || []
    );

    // 1. Newly assigned participants get schedule_assigned. Someone who was on a private schedule
    // never heard of it, so publishing it counts as a new assignment for them.
    const knewIds = await this.scheduleRecipients(ministryId, previousSchedule, prevUserIds);
    const newUserIds = updatedUserIds.filter((id) => !knewIds.includes(id));
    const addedIds = newUserIds.filter((id) => !prevUserIds.includes(id));
    if (addedIds.length > 0) {
      await this.notifyScheduleAssigned(ministryId, updatedSchedule, addedIds, actorId);
    }
    // They may have been told about it before it went private, with an older date: the
    // publication gets its own dedupe occurrence so the current one reaches them.
    const revealedIds = newUserIds.filter((id) => prevUserIds.includes(id));
    if (revealedIds.length > 0) {
      await this.notifyScheduleAssigned(
        ministryId,
        updatedSchedule,
        revealedIds,
        actorId,
        `published_${updatedSchedule.updated_at}`
      );
    }

    // 2. Check material changes for remaining existing participants
    if (hasMaterialScheduleChanges(previousSchedule, updatedSchedule)) {
      const remainingUserIds = await this.scheduleRecipients(
        ministryId,
        updatedSchedule,
        updatedUserIds.filter((id) => knewIds.includes(id) && (!actorId || id !== actorId))
      );

      const title = `Escala alterada: ${updatedSchedule.title}`;
      const body = `A data ou horário da escala "${updatedSchedule.title}" foi alterada.`;
      const updateTimestamp = updatedSchedule.updated_at || new Date().toISOString();

      await this.delivery.dispatch(
        {
          ministryId,
          type: 'schedule_updated',
          pushType: 'schedule',
          resourceId: updatedSchedule.id,
          title,
          body,
          actorId,
          moments: [previousSchedule, updatedSchedule].map((s) => ({ date: s.date, time: s.time })),
          recipients: remainingUserIds.map((userId) => ({
            userId,
            dedupeKey: `sched_update_${updatedSchedule.id}_${userId}_${updateTimestamp}`,
          })),
        },
        // Several edits in a row become one notice.
        { coalesceKey: `sched_update_${updatedSchedule.id}` }
      );
    }
  }

  /**
   * Triggers schedule_comment notifications to participants (excluding comment author).
   * Displays safe member name, never exposing email, phone, or raw UID in notification copy.
   */
  async notifyScheduleComment(
    ministryId: string,
    schedule: ScheduleRecord,
    comment: ScheduleCommentRecord,
    authorId: string,
    authorName: string
  ): Promise<void> {
    const participantUserIds = await this.resolveParticipantUserIds(
      ministryId,
      schedule.participants || []
    );

    const recipientUserIds = await this.scheduleRecipients(
      ministryId,
      schedule,
      participantUserIds.filter((id) => id !== authorId)
    );
    if (recipientUserIds.length === 0) return;

    const safeAuthor = this.sanitizeAuthorDisplayName(authorName);
    const conversation = `Escala de ${formatDateBr(schedule.date)}`;
    const title = `${safeAuthor} · ${conversation}`;
    const body = `${safeAuthor} comentou na escala "${schedule.title}".`;

    await this.delivery.dispatch({
      comment: { id: comment.id, author: safeAuthor, conversation },
      ministryId,
      type: 'schedule_comment',
      pushType: 'schedule_comment',
      resourceId: schedule.id,
      title,
      body,
      recipients: recipientUserIds.map((userId) => ({
        userId,
        dedupeKey: `sched_comm_${schedule.id}_${comment.id}_${userId}`,
      })),
    });
  }

  /**
   * Triggers announcement notifications to active members (excluding announcement author).
   */
  async notifyAnnouncementCreated(
    ministryId: string,
    announcement: AnnouncementRecord,
    authorId: string
  ): Promise<void> {
    const memberUserIds = await this.resolveMinistryMemberUserIds(ministryId, authorId);
    if (memberUserIds.length === 0) return;

    const title = 'Novo comunicado';
    const body = announcement.title;

    await this.delivery.dispatch({
      ministryId,
      type: 'announcement',
      pushType: 'announcement',
      resourceId: announcement.id,
      title,
      body,
      recipients: memberUserIds.map((userId) => ({
        userId,
        dedupeKey: `announcement_${announcement.id}_${userId}`,
      })),
    });
  }

  /** A schedule that was still to happen and was deleted. Who was on it must be decided now. */
  async notifyScheduleCancelled(ministryId: string, schedule: ScheduleRecord, actorId?: string): Promise<void> {
    if (schedule.date < nowInFortaleza().date) return;
    const participants = await this.resolveParticipantUserIds(ministryId, schedule.participants || []);
    const userIds = await this.scheduleRecipients(ministryId, schedule, participants);

    await this.delivery.dispatch({
      ministryId,
      type: 'schedule_cancelled',
      pushType: 'schedule_cancelled',
      resourceId: schedule.id,
      title: `Escala cancelada: ${schedule.title}`,
      body: `A escala de ${formatDateBr(schedule.date)} foi cancelada.`,
      actorId,
      moments: [{ date: schedule.date, time: schedule.time }],
      recipients: userIds
        .filter((userId) => userId !== actorId)
        .map((userId) => ({ userId, dedupeKey: `sched_cancel_${schedule.id}_${userId}` })),
    });
  }

  /** Preparation events created or changed; who confirmed the schedule is read at send time. */
  async notifyPrepEvents(
    ministryId: string,
    schedule: ScheduleRecord,
    changed: PrepEventRecord[],
    actorId?: string
  ): Promise<void> {
    const today = nowInFortaleza().date;
    const upcoming = changed.filter((event) => event.date >= today);
    if (upcoming.length === 0) return;

    await this.delivery.dispatch(
      {
        ministryId,
        type: 'prep_event',
        pushType: 'schedule',
        resourceId: schedule.id,
        title: `Preparação: ${schedule.title}`,
        body: `Há novidades na preparação de "${schedule.title}". Veja data, horário e local.`,
        actorId,
        recipients: [],
        dedupePrefix: `prep_${schedule.id}_${schedule.updated_at}`,
        moments: upcoming.map((event) => ({ date: event.date, time: event.time })),
      },
      { coalesceKey: `prep_${schedule.id}` }
    );
  }

  /** A study of the current week goes out now; of a future week, on its Monday morning. */
  async notifyStudyPublished(study: DevotionalRecord): Promise<void> {
    if (addDays(study.week_start, 6) < nowInFortaleza().date) return;

    await this.delivery.dispatch(
      {
        ministryId: study.ministry_id,
        type: 'study_published',
        pushType: 'study',
        resourceId: study.id,
        title: 'Novo estudo da semana',
        body: study.title,
        actorId: study.created_by,
        recipients: [],
        dedupePrefix: `study_${study.id}`,
      },
      // 08:00 in Fortaleza, which has no daylight saving time.
      { notBefore: new Date(`${study.week_start}T08:00:00-03:00`) }
    );
  }
}
