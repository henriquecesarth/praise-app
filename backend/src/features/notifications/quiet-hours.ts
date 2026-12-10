import { nowInFortaleza } from '../../lib/local-date';

/** No push from 21:00 to 08:00 in America/Fortaleza, which has no daylight saving time. */
const QUIET_FROM = 21 * 60;
const QUIET_TO = 8 * 60;
/** What happens before this time of the morning after cannot wait for the quiet hours to end. */
const URGENT_UNTIL = '12:00';
const MINUTE = 60_000;
const IMMINENT_MS = 2 * 60 * MINUTE;

const minutesOf = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** When the current quiet period ends, or null outside of it. */
export function quietEnd(now: Date): Date | null {
  const local = minutesOf(nowInFortaleza(now).time);
  if (local >= QUIET_TO && local < QUIET_FROM) return null;
  const wait = (QUIET_TO - local + 24 * 60) % (24 * 60);
  return new Date(Math.floor(now.getTime() / MINUTE) * MINUTE + wait * MINUTE);
}

/** True when something at `date` `time` (local) happens too soon for the notice to be held back. */
export function isUrgent(now: Date, date: string, time: string): boolean {
  const end = quietEnd(now);
  if (!end || !date) return false;
  const current = nowInFortaleza(now);
  const at = `${date}T${time || '23:59'}`;
  return at >= `${current.date}T${current.time}` && at <= `${nowInFortaleza(end).date}T${URGENT_UNTIL}`;
}

/** True when the moment is still ahead but so close that grouping edits would tell people too late. */
export function isImminent(now: Date, date: string, time: string): boolean {
  if (!date) return false;
  const current = nowInFortaleza(now);
  const limit = nowInFortaleza(new Date(now.getTime() + IMMINENT_MS));
  const at = `${date}T${time || '23:59'}`;
  return at >= `${current.date}T${current.time}` && at <= `${limit.date}T${limit.time}`;
}
