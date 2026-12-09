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

type ConfirmationRow = { name: string; noAccount: boolean; schedule: Rate } & Record<PrepEventType, Rate>;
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

export function buildReport(input: {
  schedules: ScheduleRecord[];
  members: ReportMember[];
  ownerUserId: string;
  songs: Map<string, ReportSong>;
}) {
  const byDocId = new Map(input.members.map((m) => [m.id, m]));
  const byUserId = new Map<string, ReportMember>();
  // An active link wins over an old removed one of the same account.
  const rank = (m: ReportMember) => (m.status === 'removed' ? 0 : 1);
  for (const member of [...input.members].sort((a, b) => rank(a) - rank(b))) {
    if (member.user_id) byUserId.set(member.user_id, member);
  }

  const identify = (p: any) => {
    const ids: string[] = [p.id, p.userId, p.user_id].filter((v): v is string => typeof v === 'string' && v !== '');
    const member =
      ids.map((id) => byUserId.get(id)).find(Boolean) ?? ids.map((id) => byDocId.get(id)).find(Boolean);
    const account = member?.user_id || (ids.includes(input.ownerUserId) ? input.ownerUserId : null);
    return {
      key: account || member?.id || p.id,
      name: member?.name || p.name || 'Integrante',
      noAccount: !account,
      removed: member?.status === 'removed',
    };
  };

  const confirmations = new Map<string, ConfirmationAccumulator>();
  const participation = new Map<string, { name: string; total: number; roles: Map<string, number> }>();
  const roles = new Map<string, Map<string, number>>();
  const songs = new Map<string, number>();
  const artists = new Map<string, number>();
  const classifications = new Map<string, number>();

  for (const schedule of input.schedules) {
    const events = schedule.prep_events ?? [];
    for (const p of schedule.participants ?? []) {
      const person = identify(p);

      // Presence is only measured where it was asked for.
      const asked = schedule.requireConfirmation || events.length > 0 || typeof p.confirmed === 'boolean';
      if (asked && !person.removed) {
        const row = confirmations.get(person.key) ?? {
          name: person.name,
          noAccount: person.noAccount,
          schedule: emptyRate(),
          rehearsal: emptyRate(),
          run_through: emptyRate(),
          alignment: emptyRate(),
          roleCounts: new Map<string, number>(),
        };
        confirmations.set(person.key, row);
        for (const role of musicalRoles(p.role)) add(row.roleCounts, role);
        row.schedule.total += 1;
        if (p.confirmed === false) row.schedule.declined += 1;
        if (p.confirmed === true) {
          row.schedule.confirmed += 1;
          // Events are only asked of whoever confirmed the schedule.
          for (const event of events) {
            if (!PREP_EVENT_TYPES.includes(event.type)) continue;
            row[event.type].total += 1;
            const answer = event.responses?.[p.id]?.status;
            if (answer === 'confirmed') row[event.type].confirmed += 1;
            if (answer === 'declined') row[event.type].declined += 1;
          }
        }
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
      const found = input.songs.get(songIdOf(raw));
      const title = found?.title || raw?.title;
      if (!title) continue;
      const artist = found?.artist || raw?.artistName || (typeof raw?.artist === 'string' ? raw.artist : '');
      add(songs, artist ? `${title}\u0000${artist}` : title);
      if (artist) add(artists, artist);
      if (found?.classification) add(classifications, found.classification);
    }
  }

  const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, 'pt-BR');

  return {
    totalSchedules: input.schedules.length,
    confirmations: [...confirmations.values()]
      .map(({ roleCounts, ...row }) => ({ ...row, roles: ranked(roleCounts, 2).map((r) => r.name) }))
      .sort(byName),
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
