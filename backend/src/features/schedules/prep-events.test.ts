import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { db } from '../../lib/firebase';
import { MinistryRepository } from '../../repositories/MinistryRepository';
import { ScheduleRepository } from '../../repositories/ScheduleRepository';
import scheduleRouter from './schedule.routes';
import { mergePrepEvents, PrepEventRecord } from './prep-events';
import { prepEventsSchema } from './schedule.types';

const event = (over: Partial<PrepEventRecord> = {}): PrepEventRecord => ({
  type: 'rehearsal',
  date: '2099-12-18',
  time: '19:30',
  location: 'Templo',
  updated_at: 'before',
  responses: { u1: { status: 'confirmed', updated_at: 'before' } },
  ...over,
});

describe('Preparation events', () => {
  let repo: ScheduleRepository;
  let store: any;

  const answer = (userId: string, confirmed = true, over: Record<string, string> = {}) =>
    repo.answerPrepEvent('s1', 'min-1', userId, 'rehearsal', {
      confirmed,
      date: '2099-12-18',
      time: '19:30',
      ...over,
    });

  beforeEach(() => {
    repo = new ScheduleRepository();
    store = {
      ministry_id: 'min-1',
      date: '2099-12-20',
      participants: [
        { id: 'u1', name: 'A', role: 'Voz', confirmed: true },
        { id: 'u2', name: 'B', role: 'Baixo' },
      ],
      prep_events: [event({ responses: {} })],
    };
    const docRef = {
      get: async () => ({ exists: true, id: 's1', data: () => structuredClone(store) }),
      update: async (patch: any) => {
        Object.assign(store, patch);
      },
    };
    (repo as any).schedulesCol = { doc: () => docRef };
    vi.spyOn(db, 'collection').mockImplementation((): any => ({
      where: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      get: async () => ({ empty: true, docs: [] }),
    }));
    vi.spyOn(db, 'runTransaction').mockImplementation(async (fn: any) =>
      fn({ get: (t: any) => t.get(), update: (ref: any, data: any) => ref.update(data) })
    );
  });

  afterEach(() => vi.restoreAllMocks());

  it('keeps answers when only the place changes and drops them when date or time changes', () => {
    const input = { type: 'rehearsal' as const, date: '2099-12-18', time: '19:30', location: 'Sala 2' };
    expect(mergePrepEvents([event()], [input], 'now')[0].responses).toHaveProperty('u1');
    expect(mergePrepEvents([event()], [{ ...input, time: '20:00' }], 'now')[0].responses).toEqual({});
    expect(mergePrepEvents([event()], [{ ...input, date: '2099-12-19' }], 'now')[0].responses).toEqual({});
    expect(mergePrepEvents([event()], [], 'now')).toEqual([]);
  });

  it('rejects repeated types, more than three events and impossible dates', () => {
    const one = { type: 'rehearsal', date: '2099-12-18', time: '19:30' };
    expect(prepEventsSchema.safeParse({ events: [one] }).success).toBe(true);
    expect(prepEventsSchema.safeParse({ events: [one, one] }).success).toBe(false);
    expect(prepEventsSchema.safeParse({ events: [{ ...one, date: '2099-02-30' }] }).success).toBe(false);
    expect(prepEventsSchema.safeParse({ events: [{ ...one, time: '25:00' }] }).success).toBe(false);
  });

  it('stores the answer under the session user only, with a timestamp', async () => {
    await answer('u1', false);
    expect(Object.keys(store.prep_events[0].responses)).toEqual(['u1']);
    expect(store.prep_events[0].responses.u1).toMatchObject({ status: 'declined' });
    expect(store.prep_events[0].responses.u1.updated_at).toBeTruthy();
  });

  it('refuses outsiders and people who have not confirmed the schedule', async () => {
    await expect(answer('intruder')).rejects.toMatchObject({ statusCode: 403 });
    await expect(answer('u2')).rejects.toMatchObject({ statusCode: 409 });
    expect(store.prep_events[0].responses).toEqual({});
  });

  it('refuses a past event, a rescheduled event and a schedule of another ministry', async () => {
    await expect(answer('u1', true, { time: '08:00' })).rejects.toMatchObject({ statusCode: 409 });
    store.prep_events = [event({ date: '2020-01-01', responses: {} })];
    await expect(answer('u1', true, { date: '2020-01-01' })).rejects.toMatchObject({ statusCode: 400 });
    store.ministry_id = 'min-2';
    await expect(answer('u1')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('withdraws event answers when the member leaves the schedule', async () => {
    await answer('u1');
    await repo.updateParticipantConfirmation('s1', 'min-1', 'u1', 'A', false);
    expect(store.prep_events[0].responses).toEqual({});
    expect(store.participants[0].confirmation_updated_at).toBeTruthy();
  });

  it('drops the answers of a participant removed by the admin and keeps confirmation when omitted', async () => {
    await answer('u1');
    await repo.updateSchedule('s1', 'min-1', { participants: [{ id: 'u1', name: 'A', role: 'Voz' }] });
    expect(store.participants[0].confirmed).toBe(true);
    expect(store.prep_events[0].responses).toHaveProperty('u1');

    await repo.updateSchedule('s1', 'min-1', { participants: [{ id: 'u2', name: 'B', role: 'Baixo' }] });
    expect(store.prep_events[0].responses).toEqual({});
  });

  it('does not let a stale edit form undo a confirmation or its event answers', async () => {
    await answer('u1');
    await repo.updateSchedule('s1', 'min-1', {
      participants: [{ id: 'u1', name: 'A', role: 'Voz', confirmed: false }],
    });
    expect(store.participants[0].confirmed).toBe(true);
    expect(store.prep_events[0].responses).toHaveProperty('u1');
  });

  it('only lets admins edit events, while any member may answer', async () => {
    vi.spyOn(MinistryRepository.prototype, 'getMinistryById').mockResolvedValue({ role: 'member' } as any);
    const guard = async (path: string) => {
      const layer: any = scheduleRouter.stack.find((l: any) => l.route?.path === path);
      const next = vi.fn();
      await layer.route.stack[0].handle({ user: { id: 'u1' }, params: { ministryId: 'min-1' } }, {}, next);
      return next.mock.calls[0][0];
    };
    expect(await guard('/:scheduleId/prep-events')).toMatchObject({ statusCode: 403 });
    expect(await guard('/:scheduleId/prep-events/:eventType/response')).toBeUndefined();
  });
});
