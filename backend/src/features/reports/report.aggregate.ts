import { PREP_EVENT_TYPES, PrepEventType } from '../schedules/prep-events';
import type { ScheduleRecord } from '../../repositories/ScheduleRepository';

export interface ReportMember {
  id: string;
  user_id?: string | null;
  name?: string | null;
  status?: string;
}

export interface ReportSong {
  title?: string;
  artist?: string;
  classification?: string;
}

/** `total - confirmed - declined` is "sem resposta". */
export interface Rate {
  confirmed: number;
  declined: number;
  total: number;
}

/** `id` is the stable person key (account id, member document id or the guest id) used by the person report. */
type ConfirmationRow = { id: string; name: string; noAccount: boolean; schedule: Rate } & Record<PrepEventType, Rate>;
type ConfirmationAccumulator = ConfirmationRow & { roleCounts: Map<string, number> };

const emptyRate = (): Rate => ({ confirmed: 0, declined: 0, total: 0 });

const GENERIC_ROLES = new Set(['líder / administrador', 'admin', 'member', 'integrante', 'integrante do louvor']);
const TOP = 15;

/** "🎸 Violão • 🎤 Vocal" → ["Violão", "Vocal"]. Permission labels are not musical functions. */
export function musicalRoles(role: unknown): string[] {
  if (typeof role !== 'string') return [];
  return role
    .split('•')
    .map((part) => part.replace(/^[^\p{L}\p{N}]+/u, '').trim())
    .filter((part) => part && !GENERIC_ROLES.has(part.toLowerCase()));
}

const ranked = (counts: Map<string, number>, limit = TOP) =>
  [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));

const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

export const songIdOf = (song: any): string => String(song?.id || song?.songId || song?.song_id || '').trim();

/** The library record wins over what the schedule saved; a song without a title is not counted. */
export function resolveSong(raw: any, found: ReportSong | undefined) {
  const title = found?.title || raw?.title;
  if (!title) return null;
  const artist = found?.artist || raw?.artistName || (typeof raw?.artist === 'string' ? raw.artist : '');
  return { title: String(title), artist: String(artist || ''), classification: found?.classification };
}

/** Who a schedule participant is, resolved against this ministry's members only. */
export function createIdentifier(members: ReportMember[], ownerUserId: string) {
  const byDocId = new Map(members.map((m) => [m.id, m]));
  const byUserId = new Map<string, ReportMember>();
  // An active link wins over an old removed one of the same account.
  const rank = (m: ReportMember) => (m.status === 'removed' ? 0 : 1);
  for (const member of [...members].sort((a, b) => rank(a) - rank(b))) {
    if (member.user_id) byUserId.set(member.user_id, member);
  }

  return (p: any) => {
    const ids: string[] = [p.id, p.userId, p.user_id].filter((v): v is string => typeof v === 'string' && v !== '');
    const member =
      ids.map((id) => byUserId.get(id)).find(Boolean) ?? ids.map((id) => byDocId.get(id)).find(Boolean);
    const account = member?.user_id || (ids.includes(ownerUserId) ? ownerUserId : null);
    return {
      key: account || member?.id || p.id,
      name: member?.name || p.name || 'Integrante',
      noAccount: !account,
      removed: member?.status === 'removed',
    };
  };
}

/** Presence is only measured where it was asked for. */
export const wasAsked = (schedule: ScheduleRecord, p: any): boolean =>
  Boolean(schedule.requireConfirmation) || (schedule.prep_events ?? []).length > 0 || typeof p.confirmed === 'boolean';

type Counters = { schedule: Rate } & Record<PrepEventType, Rate>;

/** Adds one participation to a person's counters. Events are only asked of whoever confirmed the schedule. */
export function tally(row: Counters, p: any, events: NonNullable<ScheduleRecord['prep_events']>) {
  row.schedule.total += 1;
  if (p.confirmed === false) row.schedule.declined += 1;
  if (p.confirmed !== true) return;
  row.schedule.confirmed += 1;
  for (const event of events) {
    if (!PREP_EVENT_TYPES.includes(event.type)) continue;
    row[event.type].total += 1;
    const answer = event.responses?.[p.id]?.status;
    if (answer === 'confirmed') row[event.type].confirmed += 1;
    if (answer === 'declined') row[event.type].declined += 1;
  }
}

export const newCounters = (): Counters => ({
  schedule: emptyRate(),
  rehearsal: emptyRate(),
  run_through: emptyRate(),
  alignment: emptyRate(),
});

export function buildReport(input: {
  schedules: ScheduleRecord[];
  members: ReportMember[];
  ownerUserId: string;
  songs: Map<string, ReportSong>;
}) {
  const identify = createIdentifier(input.members, input.ownerUserId);

  const confirmations = new Map<string, ConfirmationAccumulator>();
  const participation = new Map<string, { name: string; total: number; roles: Map<string, number> }>();
  const roles = new Map<string, Map<string, number>>();
  const songs = new Map<string, number>();
  const artists = new Map<string, number>();
  const classifications = new Map<string, number>();

  for (const schedule of input.schedules) {
    const events = schedule.prep_events ?? [];
    // One person counts once per schedule even if listed twice (the first entry wins); the person sheet does the same.
    const counted = new Set<string>();
    for (const p of schedule.participants ?? []) {
      const person = identify(p);
      if (counted.has(person.key)) continue;
      counted.add(person.key);

      if (wasAsked(schedule, p) && !person.removed) {
        const row = confirmations.get(person.key) ?? {
          id: person.key,
          name: person.name,
          noAccount: person.noAccount,
          ...newCounters(),
          roleCounts: new Map<string, number>(),
        };
        confirmations.set(person.key, row);
        for (const role of musicalRoles(p.role)) add(row.roleCounts, role);
        tally(row, p, events);
      }

      if (p.confirmed === false) continue;
      const entry = participation.get(person.key) ?? { name: person.name, total: 0, roles: new Map() };
      participation.set(person.key, entry);
      entry.total += 1;
      for (const role of musicalRoles(p.role)) {
        add(entry.roles, role);
        const people = roles.get(role) ?? new Map<string, number>();
        roles.set(role, people);
        add(people, person.name);
      }
    }

    for (const raw of schedule.songs ?? []) {
      const song = resolveSong(raw, input.songs.get(songIdOf(raw)));
      if (!song) continue;
      add(songs, song.artist ? `${song.title}\u0000${song.artist}` : song.title);
      if (song.artist) add(artists, song.artist);
      if (song.classification) add(classifications, song.classification);
    }
  }

  const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, 'pt-BR');

  return {
    totalSchedules: input.schedules.length,
    // People without an account never answer, so they close the list.
    confirmations: [...confirmations.values()]
      .map(({ roleCounts, ...row }) => ({ ...row, roles: ranked(roleCounts, 2).map((r) => r.name) }))
      .sort((a, b) => Number(a.noAccount) - Number(b.noAccount) || byName(a, b)),
    participation: [...participation.values()]
      .sort((a, b) => b.total - a.total || byName(a, b))
      .map((e) => ({ name: e.name, total: e.total, roles: ranked(e.roles) })),
    roles: [...roles.entries()]
      .map(([role, people]) => ({ role, people: ranked(people, 5) }))
      .sort((a, b) => a.role.localeCompare(b.role, 'pt-BR')),
    songs: ranked(songs).map(({ name, count }) => {
      const [title, artist = ''] = name.split('\u0000');
      return { title, artist, count };
    }),
    artists: ranked(artists),
    classifications: ranked(classifications),
  };
}
