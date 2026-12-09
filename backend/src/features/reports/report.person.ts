import { AppError } from '../../middleware/error-handler';
import { PREP_EVENT_TYPES, PrepEventType } from '../schedules/prep-events';
import type { ScheduleRecord } from '../../repositories/ScheduleRepository';
import {
  ReportMember,
  ReportSong,
  createIdentifier,
  musicalRoles,
  newCounters,
  resolveSong,
  songIdOf,
  tally,
  wasAsked,
} from './report.aggregate';

/** `not_asked`: the schedule did not ask this person to confirm anything. */
export type ItemStatus = 'confirmed' | 'declined' | 'pending' | 'not_asked';

const statusOf = (value: unknown): ItemStatus =>
  value === 'confirmed' || value === 'declined' ? value : 'pending';

const ranking = (counts: Map<string, number>, limit: number) =>
  [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR')).slice(0, limit);

/**
 * One person's sheet for the same period as the team report. `personId` is the key the team report gives
 * each row. It is only ever matched against this ministry's own schedules and members, so a key that
 * belongs to another ministry finds nothing and answers 404.
 */
export function buildPersonReport(input: {
  personId: string;
  schedules: ScheduleRecord[];
  members: ReportMember[];
  ownerUserId: string;
  songs: Map<string, ReportSong>;
}) {
  const identify = createIdentifier(input.members, input.ownerUserId);
  // A member document id of someone with an account stands for the account (the key the team report uses).
  const linked = input.members.find((m) => m.status !== 'removed' && m.id === input.personId && m.user_id);
  const personId = linked?.user_id ?? input.personId;
  const counters = newCounters();
  const roleCounts = new Map<string, number>();
  const songCounts = new Map<string, number>();
  const history: Array<{
    scheduleId: string;
    title: string;
    date: string;
    roles: string[];
    status: ItemStatus;
    events: Array<{ type: PrepEventType; date: string; status: ItemStatus }>;
  }> = [];
  let identity: { name: string; noAccount: boolean } | null = null;
  let timesScheduled = 0;

  const chronological = [...input.schedules].sort(
    (a, b) => String(a.date).localeCompare(String(b.date)) || String(a.time ?? '').localeCompare(String(b.time ?? ''))
  );

  for (const schedule of chronological) {
    const events = schedule.prep_events ?? [];
    const p = (schedule.participants ?? []).find((candidate) => {
      const person = identify(candidate);
      return person.key === personId && !person.removed;
    });
    if (!p) continue;

    const person = identify(p);
    identity = { name: person.name, noAccount: person.noAccount };
    const roles = musicalRoles(p.role);
    for (const role of roles) roleCounts.set(role, (roleCounts.get(role) ?? 0) + 1);

    const asked = wasAsked(schedule, p);
    if (asked) tally(counters, p, events);

    history.push({
      scheduleId: schedule.id,
      title: schedule.title ?? '',
      date: schedule.date,
      roles,
      status: asked ? (p.confirmed === true ? 'confirmed' : p.confirmed === false ? 'declined' : 'pending') : 'not_asked',
      events:
        p.confirmed === true
          ? events
              .filter((event) => PREP_EVENT_TYPES.includes(event.type))
              .map((event) => ({ type: event.type, date: event.date, status: statusOf(event.responses?.[p.id]?.status) }))
          : [],
    });

    // A declined schedule is not played.
    if (p.confirmed === false) continue;
    timesScheduled += 1;
    for (const raw of schedule.songs ?? []) {
      const song = resolveSong(raw, input.songs.get(songIdOf(raw)));
      if (!song) continue;
      const key = song.artist ? `${song.title}\u0000${song.artist}` : song.title;
      songCounts.set(key, (songCounts.get(key) ?? 0) + 1);
    }
  }

  if (!identity) {
    // No participation in the period: still a person of this ministry if an active member (or its owner).
    const member = input.members.find(
      (m) => m.status !== 'removed' && (m.id === personId || m.user_id === personId || m.id === input.personId)
    );
    if (!member && input.ownerUserId !== personId) {
      throw new AppError(404, 'Pessoa não encontrada neste ministério.');
    }
    identity = { name: member?.name || 'Integrante', noAccount: !(member?.user_id || input.ownerUserId === personId) };
  }

  return {
    person: {
      id: personId,
      name: identity.name,
      noAccount: identity.noAccount,
      roles: ranking(roleCounts, 5).map(([role]) => role),
    },
    timesScheduled,
    ...counters,
    history,
    songs: ranking(songCounts, 15).map(([key, count]) => {
      const [title, artist = ''] = key.split('\u0000');
      return { title, artist, count };
    }),
  };
}
