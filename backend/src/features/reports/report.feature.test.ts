import { describe, it, expect, vi, afterEach } from 'vitest';
import { MinistryRepository } from '../../repositories/MinistryRepository';
import { ReportRepository, REPORT_SCHEDULE_LIMIT } from '../../repositories/ReportRepository';
import { db } from '../../lib/firebase';
import reportRouter from './report.routes';
import { buildReport, musicalRoles } from './report.aggregate';
import { reportQuerySchema } from './report.types';

const members = [
  { id: 'm1', user_id: 'u1', name: 'Ana', status: 'active' },
  { id: 'm2', user_id: null, name: 'Bruno', status: 'active' },
  { id: 'm3', user_id: 'u3', name: 'Caio', status: 'removed' },
];

const schedule = (over: Record<string, unknown> = {}): any => ({
  requireConfirmation: true,
  participants: [
    { id: 'u1', userId: 'u1', name: 'Ana', role: '🎤 Vocal • 🎸 Violão', confirmed: true },
    // The web sends the member document id as userId when there is no account.
    { id: 'm2', userId: 'm2', name: 'Bruno', role: 'Integrante do Louvor' },
    { id: 'u3', userId: 'u3', name: 'Caio', role: 'Baixo', confirmed: true },
  ],
  prep_events: [{ type: 'rehearsal', responses: { u1: { status: 'confirmed' }, u3: { status: 'confirmed' }, ghost: { status: 'confirmed' } } }],
  songs: [{ id: 's1', title: 'Antigo título' }],
  ...over,
});

const report = (schedules: any[]) =>
  buildReport({
    schedules,
    members,
    ownerUserId: 'u1',
    songs: new Map([['s1', { title: 'Grande é o Senhor', artist: 'Adhemar', classification: 'Adoração' }]]),
  });

describe('Leader reports', () => {
  afterEach(() => vi.restoreAllMocks());

  it('answers 403 to members', async () => {
    vi.spyOn(MinistryRepository.prototype, 'getMinistryById').mockResolvedValue({ role: 'member' } as any);
    const layer: any = reportRouter.stack.find((l: any) => l.route?.path === '/');
    const next = vi.fn();
    await layer.route.stack[0].handle({ user: { id: 'u9' }, params: { ministryId: 'min-1' } }, {}, next);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
  });

  it('limits the period to twelve months', () => {
    expect(reportQuerySchema.safeParse({ from: '2026-01-01', to: '2026-12-31' }).success).toBe(true);
    expect(reportQuerySchema.safeParse({ from: '2025-01-01', to: '2026-12-31' }).success).toBe(false);
    expect(reportQuerySchema.safeParse({ from: '2026-02-01', to: '2026-01-01' }).success).toBe(false);
  });

  it('counts confirmations per person, marking who has no account and ignoring removed people', () => {
    const { confirmations } = report([schedule(), schedule({ prep_events: [] })]);
    expect(confirmations.map((r) => r.name)).toEqual(['Ana', 'Bruno']);
    expect(confirmations[0]).toMatchObject({
      noAccount: false,
      schedule: { confirmed: 2, total: 2 },
      rehearsal: { confirmed: 1, total: 1 },
    });
    expect(confirmations[1]).toMatchObject({ noAccount: true, rehearsal: { confirmed: 0, total: 0 } });
  });

  it('separates declined from unanswered, for the schedule and for each event, and lists the functions', () => {
    const { confirmations } = report([
      schedule({
        participants: [
          { id: 'u1', userId: 'u1', name: 'Ana', role: '🎤 Vocal • 🎸 Violão', confirmed: true },
          { id: 'm2', userId: 'm2', name: 'Bruno', role: 'Baixo', confirmed: false },
        ],
        prep_events: [{ type: 'rehearsal', responses: { u1: { status: 'declined' } } }, { type: 'run_through', responses: {} }],
      }),
    ]);
    expect(confirmations[0]).toMatchObject({
      roles: ['Violão', 'Vocal'],
      schedule: { confirmed: 1, declined: 0, total: 1 },
      rehearsal: { confirmed: 0, declined: 1, total: 1 },
      run_through: { confirmed: 0, declined: 0, total: 1 },
    });
    expect(confirmations[1]).toMatchObject({ roles: ['Baixo'], schedule: { confirmed: 0, declined: 1, total: 1 } });
    expect(confirmations[1].rehearsal).toEqual({ confirmed: 0, declined: 0, total: 0 });
  });

  it('ranks participation, functions, songs, artists and classifications', () => {
    const result = report([schedule()]);
    expect(result.participation[0]).toMatchObject({ total: 1 });
    expect(result.roles.map((r) => r.role)).toEqual(['Baixo', 'Violão', 'Vocal']);
    expect(result.songs).toEqual([{ title: 'Grande é o Senhor', artist: 'Adhemar', count: 1 }]);
    expect(result.artists).toEqual([{ name: 'Adhemar', count: 1 }]);
    expect(result.classifications).toEqual([{ name: 'Adoração', count: 1 }]);
    expect(musicalRoles('admin')).toEqual([]);
  });

  it('tolerates schedules without events, songs or confirmation timestamps', () => {
    expect(() => report([{ participants: undefined, songs: undefined }])).not.toThrow();
  });

  it('flags a truncated period and never resolves a song of another ministry', async () => {
    const docs = Array.from({ length: REPORT_SCHEDULE_LIMIT + 1 }, (_, i) => ({ id: `s${i}`, data: () => ({}) }));
    const query: any = { get: async () => ({ docs }) };
    for (const method of ['where', 'orderBy', 'limit']) query[method] = () => query;
    vi.spyOn(db, 'collection').mockImplementation((): any => ({ ...query, doc: (id: string) => ({ id }) }));
    vi.spyOn(db, 'getAll').mockResolvedValue([{ id: 's1', data: () => ({ ministry_id: 'min-2', title: 'Alheia' }) }] as any);

    const repository = new ReportRepository();
    const result = await repository.getSchedules('min-1', '2026-01-01', '2026-12-31');
    expect(result.truncated).toBe(true);
    expect(result.schedules).toHaveLength(REPORT_SCHEDULE_LIMIT);
    expect((await repository.getSongs('min-1', ['s1'])).size).toBe(0);
  });
});
