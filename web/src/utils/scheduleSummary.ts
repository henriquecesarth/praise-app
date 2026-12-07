import type { ScheduleItem } from '../components/CreateScheduleModal';
import { formatTimePtBR } from './locale';

export type ScheduleParticipant = ScheduleItem['participants'][number];
export type PresenceStatus = 'confirmed' | 'declined' | 'pending';

const participantUserId = (participant: ScheduleParticipant): string | undefined =>
  (participant as any).userId ?? (participant as any).user_id;

/** Strict match: user id (or participant id), then exact name only when no other user id contradicts it. */
export function findUserParticipant(
  schedule: ScheduleItem,
  userId?: string,
  userName?: string,
): ScheduleParticipant | null {
  const participants = schedule.participants || [];
  const byId = userId
    ? participants.find((p) => participantUserId(p) === userId || p.id === userId)
    : undefined;
  if (byId) return byId;

  const name = userName?.toLowerCase().trim();
  if (!name) return null;
  return participants.find((p) => {
    const otherId = participantUserId(p);
    if (userId && otherId && otherId !== userId) return false;
    return Boolean(p.name) && p.name.toLowerCase().trim() === name;
  }) || null;
}

export function presenceStatus(participant: ScheduleParticipant): PresenceStatus {
  if (participant.confirmed === true) return 'confirmed';
  if (participant.confirmed === false) return 'declined';
  return 'pending';
}

const localDate = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
};

/** A schedule stays upcoming until the end of its own day, in local time. */
export function isUpcomingSchedule(date: string, now = new Date()): boolean {
  const end = localDate(date);
  end.setHours(23, 59, 59);
  return end >= now;
}

export const compareSchedules = (a: ScheduleItem, b: ScheduleItem) =>
  a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '');

/** The next schedule the user is on; otherwise the ministry's next one, without a participant. */
export function selectNextSchedule(
  schedules: ScheduleItem[],
  userId?: string,
  userName?: string,
  now = new Date(),
): { schedule: ScheduleItem; participant: ScheduleParticipant | null } | null {
  const upcoming = schedules.filter((s) => isUpcomingSchedule(s.date, now)).sort(compareSchedules);
  for (const schedule of upcoming) {
    const participant = findUserParticipant(schedule, userId, userName);
    if (participant) return { schedule, participant };
  }
  return upcoming.length > 0 ? { schedule: upcoming[0], participant: null } : null;
}

export function daysUntilLabel(date: string, now = new Date()): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((localDate(date).getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return 'Encerrada';
  if (days === 0) return 'Hoje';
  if (days === 1) return 'Amanhã';
  return `em ${days} dias`;
}

const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "Domingo, 6 de dezembro · 18:00"; the year appears only when it is not the current one. */
export function formatLongScheduleDate(date: string, time?: string, now = new Date()): string {
  const day = localDate(date);
  if (Number.isNaN(day.getTime())) return date;
  const year = day.getFullYear() === now.getFullYear() ? '' : ` de ${day.getFullYear()}`;
  const label = `${WEEKDAYS[day.getDay()]}, ${day.getDate()} de ${MONTHS[day.getMonth()]}${year}`;
  const clock = formatTimePtBR(time);
  return clock ? `${label} · ${clock}` : label;
}

export function dateBlock(date: string): { weekday: string; day: string; month: string } {
  const value = localDate(date);
  if (Number.isNaN(value.getTime())) return { weekday: '', day: '', month: '' };
  return {
    weekday: WEEKDAYS[value.getDay()].slice(0, 3),
    day: String(value.getDate()).padStart(2, '0'),
    month: MONTHS[value.getMonth()].slice(0, 3),
  };
}

export function greetingFor(now = new Date()): string {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** Stored participant roles that are account roles, not a musical function. */
const GENERIC_ROLES = new Set(['Líder / Administrador', 'admin', 'member', 'Integrante do Louvor']);

export function participantFunction(
  participant: ScheduleParticipant,
  functions: Map<string, string>,
): string {
  // A known member without a function stays empty: never a namesake's.
  const assigned = functions.get(participant.id)
    ?? functions.get((participant as any).userId)
    ?? functions.get((participant as any).user_id)
    ?? functions.get(participant.name.toLowerCase().trim());
  if (assigned) return assigned;
  return participant.role && !GENERIC_ROLES.has(participant.role) ? participant.role : '';
}
