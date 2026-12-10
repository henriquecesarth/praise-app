import { db } from '../../lib/firebase';
import { AppError } from '../../middleware/error-handler';
import { ScheduleRepository } from '../../repositories/ScheduleRepository';
import { isHiddenFrom } from '../schedules/schedule-visibility';
import type { NotificationJobRecord } from './notification.types';

export interface Audience {
  /** Who may still receive this job. */
  allowed: Set<string>;
  /** Local date and time of the schedule, when the job is about one. */
  event?: { date: string; time: string };
}

/**
 * Decides at send time who may still be told, because a job can wait for hours: the person must
 * be an active member and, for a schedule, still on it and still allowed to see it.
 * Query errors propagate, so the job is retried instead of silently reaching nobody.
 */
export async function resolveAudience(
  job: NotificationJobRecord,
  schedules: ScheduleRepository = new ScheduleRepository()
): Promise<Audience> {
  const [members, ministry] = await Promise.all([
    db.collection('ministry_members').where('ministry_id', '==', job.ministryId).get(),
    db.collection('ministries').doc(job.ministryId).get(),
  ]);

  const byMemberId = new Map<string, string>();
  const active = new Set<string>();
  const admins = new Set<string>();
  for (const doc of members.docs) {
    const data = doc.data();
    if (data.status === 'removed' || !data.user_id) continue;
    byMemberId.set(doc.id, data.user_id);
    active.add(data.user_id);
    if (data.role === 'admin') admins.add(data.user_id);
  }
  const ownerId = ministry.data()?.owner_user_id;
  if (ownerId) {
    active.add(ownerId);
    admins.add(ownerId);
  }

  if (job.pushType === 'announcement') {
    // Deleted while it waited: its title must not reach anyone's lock screen.
    const announcement = await db.collection('ministry_announcements').doc(job.resourceId).get();
    return { allowed: announcement.data()?.ministry_id === job.ministryId ? active : new Set() };
  }

  let schedule;
  try {
    schedule = await schedules.getScheduleById(job.resourceId, job.ministryId);
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 404) return { allowed: new Set() };
    throw err;
  }

  const visibleTo = isHiddenFrom(schedule, false) ? admins : active;
  const allowed = new Set<string>();
  for (const participant of schedule.participants ?? []) {
    const raw = participant as { id?: string; userId?: string; user_id?: string };
    const id = raw.userId || raw.user_id || raw.id || '';
    const userId = byMemberId.get(id) ?? id;
    if (visibleTo.has(userId)) allowed.add(userId);
  }
  return { allowed, event: { date: schedule.date, time: schedule.time } };
}
