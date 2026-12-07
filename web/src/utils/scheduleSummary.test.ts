import { describe, expect, it } from 'vitest';
import type { ScheduleItem } from '../components/CreateScheduleModal';
import {
  daysUntilLabel,
  findUserParticipant,
  formatLongScheduleDate,
  greetingFor,
  participantFunction,
  selectNextSchedule,
} from './scheduleSummary';

const now = new Date(2026, 11, 4, 10);

const schedule = (id: string, date: string, participants: ScheduleItem['participants'] = [], time = '18:00'): ScheduleItem => ({
  id, title: id, date, time, isVisible: true, colorPalette: '', clothingPieces: [],
  requireConfirmation: true, participants, songs: [], timeline: [],
});

describe('scheduleSummary', () => {
  it('prefere a próxima escala em que o usuário participa', () => {
    const next = selectNextSchedule([
      schedule('later', '2026-12-13', [{ id: 'u1', name: 'Marina', role: 'Violão' }]),
      schedule('ministry-first', '2026-12-06'),
      schedule('past', '2026-12-01', [{ id: 'u1', name: 'Marina', role: 'Violão' }]),
    ], 'u1', 'Marina', now);
    expect(next?.schedule.id).toBe('later');
    expect(next?.participant?.id).toBe('u1');
  });

  it('sem participação, devolve a próxima do ministério sem participante', () => {
    const next = selectNextSchedule([
      schedule('b', '2026-12-09'),
      schedule('a', '2026-12-06', [{ id: 'u2', name: 'Rafael', role: 'Voz' }]),
    ], 'u1', 'Marina', now);
    expect(next?.schedule.id).toBe('a');
    expect(next?.participant).toBeNull();
    expect(selectNextSchedule([], 'u1', 'Marina', now)).toBeNull();
  });

  it('não casa por substring nem por nome de outro userId', () => {
    const target = schedule('a', '2026-12-06', [
      { id: 'p1', name: 'Ana Paula', role: 'Voz' },
      { id: 'p2', name: 'Ana', role: 'Baixo', userId: 'outro' } as any,
    ]);
    expect(findUserParticipant(target, 'usr-1', 'Ana')).toBeNull();
  });

  it('formata datas, contagem e saudação', () => {
    expect(formatLongScheduleDate('2026-12-06', '18:00', now)).toBe('Domingo, 6 de dezembro · 18:00');
    expect(formatLongScheduleDate('2027-08-27', '19:30', now)).toBe('Sexta, 27 de agosto de 2027 · 19:30');
    expect(daysUntilLabel('2026-12-04', now)).toBe('Hoje');
    expect(daysUntilLabel('2026-12-05', now)).toBe('Amanhã');
    expect(daysUntilLabel('2026-12-06', now)).toBe('em 2 dias');
    expect(greetingFor(now)).toBe('Bom dia');
    expect(greetingFor(new Date(2026, 11, 4, 15))).toBe('Boa tarde');
    expect(greetingFor(new Date(2026, 11, 4, 23))).toBe('Boa noite');
  });

  it('ignora papéis de conta quando não há função atribuída', () => {
    expect(participantFunction({ id: 'p', name: 'Ana', role: 'admin' }, new Map())).toBe('');
    expect(participantFunction({ id: 'p', name: 'Ana', role: 'Voz' }, new Map())).toBe('Voz');
    expect(participantFunction({ id: 'p', name: 'Ana', role: 'Voz' }, new Map([['p', 'Teclado']]))).toBe('Teclado');
  });
});
