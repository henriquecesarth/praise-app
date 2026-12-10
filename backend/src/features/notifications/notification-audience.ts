import { db } from '../../lib/firebase';
import { AppError } from '../../middleware/error-handler';
import { addDays } from '../../lib/local-date';
import { ScheduleRecord, ScheduleRepository } from '../../repositories/ScheduleRepository';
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
 *
 * Preparation goes to who confirmed the schedule. A study or a study reminder also reaches, when the
 * schedule does not ask for confirmation, everyone on it who did not decline.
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

  /** The members of one schedule that this kind of notice is for. */
  const onSchedule = (schedule: ScheduleRecord): string[] => {
    const visibleTo = isHiddenFrom(schedule, false) ? admins : active;
    const counts = (confirmed: boolean | undefined): boolean => {
      if (job.type === 'prep_event') return confirmed === true;
      if (job.type === 'study_published' || job.type === 'study_reminder') {
        return schedule.requireConfirmation ? confirmed === true : confirmed !== false;
      }
      return true;
    };
    return (schedule.participants ?? []).flatMap((participant) => {
      const raw = participant as { id?: string; userId?: string; user_id?: string; confirmed?: boolean };
      const id = raw.userId || raw.user_id || raw.id || '';
      const userId = byMemberId.get(id) ?? id;
      return visibleTo.has(userId) && counts(raw.confirmed) ? [userId] : [];
    });
  };

  if (job.pushType === 'study') {
    const study = (await db.collection('devotionals').doc(job.resourceId).get()).data();
    if (study?.ministry_id !== job.ministryId) return { allowed: new Set() };
    const week = await schedules.getSchedulesBetween(job.ministryId, study.week_start, addDays(study.week_start, 6));
    return { allowed: new Set(week.flatMap(onSchedule)) };
  }

  // The schedule is gone, so who was on it was decided when it was deleted.
  if (job.type === 'schedule_cancelled') return { allowed: active };

  let schedule;
  try {
    schedule = await schedules.getScheduleById(job.resourceId, job.ministryId);
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 404) return { allowed: new Set() };
    throw err;
  }

  return { allowed: new Set(onSchedule(schedule)), event: { date: schedule.date, time: schedule.time } };
}
