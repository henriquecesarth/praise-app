import { db } from '../../lib/firebase';
import { addDays, nowInFortaleza } from '../../lib/local-date';
import { songIdOf } from '../reports/report.aggregate';
import { PUSH_DEVICE_STALE_THRESHOLD_DAYS } from '../push_notifications/push-notifications.types';
import { NotificationDelivery } from './notification-delivery.service';

/** Study reminders: Tuesdays and Thursdays from noon, local time. */
const REMINDER_DAYS = new Set([2, 4]);
const REMINDER_FROM = '12:00';
const REMINDER_UNTIL = '18:00';
/** Small enough to plan and still send within one run of the function. */
const SCHEDULE_PAGE = 50;
const SWEEP_LIMIT = 200;
const SWEEP_LEGACY_PAGES = 5;
const VIDEO_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);

/** Ids stored inside a schedule are free text: only something shaped like an id is used or sent. */
const isId = (value: string): boolean => /^[A-Za-z0-9_-]{1,128}$/.test(value) && !/^__.*__$/.test(value);

const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay();

/** `youtube_url` accepts any address; only a real YouTube one may travel in a notification. */
export function safeVideoUrl(value: unknown): string | null {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' && VIDEO_HOSTS.has(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

/** With a single song the tap can open it directly. */
async function songRoute(ministryId: string, songs: any[]): Promise<Record<string, string>> {
  const songId = songs.length === 1 ? songIdOf(songs[0]) : '';
  if (!isId(songId)) return {};
  const song = (await db.collection('songs').doc(songId).get()).data();
  if (song?.ministry_id !== ministryId) return {};
  const versionId = String(songs[0]?.versionId || songs[0]?.version_id || '').trim();
  const videoUrl = safeVideoUrl(song.youtube_url);
  return { songId, ...(isId(versionId) ? { versionId } : {}), ...(videoUrl ? { videoUrl } : {}) };
}

/**
 * Queues one reminder job per upcoming schedule that has songs, one page of schedules per tick.
 * A person on several of them gets a single reminder a day: the dedupe key is the day and the person.
 */
export async function planStudyReminders(delivery: NotificationDelivery, now: Date = new Date()): Promise<number> {
  const { date, time } = nowInFortaleza(now);
  if (!REMINDER_DAYS.has(weekdayOf(date)) || time < REMINDER_FROM || time >= REMINDER_UNTIL) return 0;

  const marker = db.collection('notification_planner').doc(`reminders_${date}`);
  const progress = (await marker.get()).data() as { done?: boolean; after?: string } | undefined;
  if (progress?.done) return 0;

  let query = db
    .collection('schedules')
    .where('date', '>=', date)
    .where('date', '<=', addDays(date, 6))
    .orderBy('date')
    .limit(SCHEDULE_PAGE);
  if (progress?.after) {
    const last = await db.collection('schedules').doc(progress.after).get();
    if (last.exists) query = query.startAfter(last);
  }
  const page = (await query.get()).docs;

  let queued = 0;
  for (const doc of page) {
    const schedule = doc.data();
    if (!schedule.songs?.length || !schedule.participants?.length) continue;
    if (schedule.date === date && schedule.time <= time) continue;
    // One schedule with bad data must not hold back the reminders of every ministry.
    try {
      const [, month, day] = String(schedule.date).split('-');
      await delivery.enqueue(
        {
          ministryId: schedule.ministry_id,
          type: 'study_reminder',
          pushType: 'schedule',
          resourceId: doc.id,
          title: 'Lembrete de estudo',
          body: `Prepare as músicas de "${schedule.title}" (${day}/${month}).`,
          recipients: [],
          dedupePrefix: `reminder_${date}`,
          data: await songRoute(schedule.ministry_id, schedule.songs),
        },
        { key: `reminder_${date}_${doc.id}` }
      );
      queued++;
    } catch (err) {
      console.warn(`Falha ao planejar o lembrete da escala ${doc.id}:`, err);
    }
  }

  await marker.set({
    done: page.length < SCHEDULE_PAGE,
    after: page.length ? page[page.length - 1].id : null,
    expires_at: new Date(now.getTime() + 7 * 24 * 60 * 60_000),
  });
  return queued;
}

/** Once a day, drops device registrations that no longer receive anything (unused for 60 days). */
export async function sweepStaleDevices(now: Date = new Date()): Promise<number> {
  const marker = db.collection('notification_planner').doc(`sweep_${nowInFortaleza(now).date}`);
  if ((await marker.get()).exists) return 0;

  const cutoff = new Date(now.getTime() - PUSH_DEVICE_STALE_THRESHOLD_DAYS * 24 * 60 * 60_000).toISOString();
  const stale = (await db.collection('push_devices').where('last_seen_at', '<', cutoff).limit(SWEEP_LIMIT).get()).docs;

  // Registrations with no `last_seen_at` (the field is optional) are invisible to the query above:
  // judge them by creation date. Bounded to a few pages per day (oldest first): with more than
  // SWEEP_LEGACY_PAGES * SWEEP_LIMIT old devices that are still active, newer legacy rows wait.
  let after: unknown = null;
  for (let page = 0; page < SWEEP_LEGACY_PAGES && stale.length < SWEEP_LIMIT; page++) {
    let query = db.collection('push_devices').where('created_at', '<', cutoff).orderBy('created_at');
    if (after !== null) query = query.startAfter(after);
    const found = (await query.limit(SWEEP_LIMIT).get()).docs;
    for (const doc of found) {
      if (!doc.data().last_seen_at && stale.length < SWEEP_LIMIT) stale.push(doc);
    }
    if (found.length < SWEEP_LIMIT) break;
    after = found[found.length - 1].data().created_at;
  }

  const batch = db.batch();
  stale.forEach((doc) => batch.delete(doc.ref));
  if (stale.length > 0) await batch.commit();

  await marker.set({ done: true, expires_at: new Date(now.getTime() + 7 * 24 * 60 * 60_000) });
  return stale.length;
}
