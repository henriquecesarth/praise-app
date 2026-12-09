import { describe, it, expect, vi, afterEach } from 'vitest';
import { MinistryRepository } from '../../repositories/MinistryRepository';
import { ReportRepository, REPORT_SCHEDULE_LIMIT } from '../../repositories/ReportRepository';
import { db } from '../../lib/firebase';
import reportRouter from './report.routes';
import { buildReport, musicalRoles } from './report.aggregate';
import { buildPersonReport } from './report.person';
import { getPersonReport } from './report.service';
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

  it('answers 403 to members on the person report too', async () => {
    vi.spyOn(MinistryRepository.prototype, 'getMinistryById').mockResolvedValue({ role: 'member' } as any);
    const layer: any = reportRouter.stack.find((l: any) => l.route?.path === '/people/:personId');
    const next = vi.fn();
    await layer.route.stack[0].handle({ user: { id: 'u9' }, params: { ministryId: 'min-1', personId: 'u1' } }, {}, next);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
  });

  it('lists people without an account last, each with the key the person report takes', () => {
    const { confirmations } = report([schedule()]);
    expect(confirmations.map((r) => [r.name, r.id, r.noAccount])).toEqual([
      ['Ana', 'u1', false],
      ['Bruno', 'm2', true],
    ]);
    const mixed = buildReport({
      schedules: [
        schedule({
          participants: [
            { id: 'g1', name: 'Zélia', role: 'Baixo', confirmed: true },
            { id: 'sem-conta-1', name: 'Abel', role: 'Teclado' },
            { id: 'u1', userId: 'u1', name: 'Ana', role: 'Vocal', confirmed: true },
          ],
        }),
      ],
      members,
      ownerUserId: 'u1',
      songs: new Map(),
    });
    // Zélia and Abel are name-only guests; an account holder comes first even when the name sorts later.
    expect(mixed.confirmations.map((r) => r.name)).toEqual(['Ana', 'Abel', 'Zélia']);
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

  describe('person report', () => {
    const day = (date: string, over: Record<string, unknown> = {}) =>
      schedule({
        id: `s-${date}`,
        title: `Culto ${date}`,
        date,
        time: '19:00',
        requireConfirmation: true,
        participants: [
          { id: 'u1', userId: 'u1', name: 'Ana', role: '🎤 Vocal • 🎸 Violão', confirmed: true },
          { id: 'm2', userId: 'm2', name: 'Bruno', role: 'Baixo' },
        ],
        prep_events: [
          { type: 'rehearsal', date, responses: { u1: { status: 'confirmed' } } },
          { type: 'alignment', date, responses: { u1: { status: 'declined' } } },
        ],
        ...over,
      });
    const person = (personId: string, schedules: any[]) =>
      buildPersonReport({
        personId,
        schedules,
        members,
        ownerUserId: 'u1',
        songs: new Map([['s1', { title: 'Grande é o Senhor', artist: 'Adhemar', classification: 'Adoração' }]]),
      });

    it('gives the numbers, the chronological history with each item status and the songs played', () => {
      const result = person('u1', [
        day('2026-12-20'),
        day('2026-12-06', { participants: [{ id: 'u1', userId: 'u1', name: 'Ana', role: 'Vocal', confirmed: false }], songs: [{ id: 's1' }] }),
        day('2026-12-13', { songs: [{ id: 's1' }, { id: 's1', title: 'x' }] }),
      ]);
      expect(result.person).toEqual({ id: 'u1', name: 'Ana', noAccount: false, roles: ['Vocal', 'Violão'] });
      expect(result.history.map((h) => h.date)).toEqual(['2026-12-06', '2026-12-13', '2026-12-20']);
      expect(result.history[0]).toMatchObject({ status: 'declined', events: [], roles: ['Vocal'] });
      expect(result.history[1]).toMatchObject({
        status: 'confirmed',
        events: [
          { type: 'rehearsal', status: 'confirmed' },
          { type: 'alignment', status: 'declined' },
        ],
      });
      expect(result.schedule).toEqual({ confirmed: 2, declined: 1, total: 3 });
      expect(result.rehearsal).toEqual({ confirmed: 2, declined: 0, total: 2 });
      expect(result.alignment).toEqual({ confirmed: 0, declined: 2, total: 2 });
      expect(result.run_through).toEqual({ confirmed: 0, declined: 0, total: 0 });
      // The declined schedule is neither "scheduled" nor played.
      expect(result.timesScheduled).toBe(2);
      // 1 song on 20/12 and 2 on 13/12; the 06/12 song (declined) does not count.
      expect(result.songs).toEqual([{ title: 'Grande é o Senhor', artist: 'Adhemar', count: 3 }]);
    });

    it('counts a person once per schedule even when listed twice, and agrees with the team report', () => {
      const twice = day('2026-12-20', {
        participants: [
          { id: 'u1', userId: 'u1', name: 'Ana', role: 'Vocal', confirmed: true },
          { id: 'u1', userId: 'u1', name: 'Ana', role: 'Vocal', confirmed: true },
        ],
      });
      const team = report([twice]);
      const row = team.confirmations.find((r: any) => r.id === 'u1');
      const sheet = person('u1', [twice]);
      expect(sheet.timesScheduled).toBe(1);
      expect(sheet.history).toHaveLength(1);
      expect(team.participation.find((p: any) => p.name === 'Ana')?.total).toBe(1);
      expect(row?.schedule).toEqual(sheet.schedule);
      expect(row?.rehearsal).toEqual(sheet.rehearsal);
      expect(row?.alignment).toEqual(sheet.alignment);
    });

    it('takes the member document id of someone with an account as that account', () => {
      const result = person('m1', [day('2026-12-20')]);
      expect(result.person.id).toBe('u1');
      expect(result.history).toHaveLength(1);
      expect(result.person.noAccount).toBe(false);
    });

    it('gives a sheet to a person without an account, with no answers counted', () => {
      const result = person('m2', [day('2026-12-06'), day('2026-12-13')]);
      expect(result.person).toMatchObject({ id: 'm2', name: 'Bruno', noAccount: true, roles: ['Baixo'] });
      expect(result.history.map((h) => h.status)).toEqual(['pending', 'pending']);
      expect(result.timesScheduled).toBe(2);
    });

    it('says "not asked" where the schedule did not ask for confirmation', () => {
      const plain = day('2026-12-06', { requireConfirmation: false, prep_events: [], participants: [{ id: 'm2', userId: 'm2', name: 'Bruno', role: 'Baixo' }] });
      const result = person('m2', [plain]);
      expect(result.history[0].status).toBe('not_asked');
      expect(result.schedule.total).toBe(0);
    });

    it('answers 404 for a key of another ministry, a removed person or an unknown one (anti-IDOR)', async () => {
      const repository: any = {
        getSchedules: async () => ({ schedules: [day('2026-12-06')], truncated: false }),
        getMembers: async () => ({ members, ownerUserId: 'u1' }),
        getSongs: async () => new Map(),
      };
      // u-other is a real account, but of another ministry: it matches nothing here.
      for (const key of ['u-other', 'm-other', 'u3', '', 'x'.repeat(201)]) {
        await expect(getPersonReport('min-1', key, '2026-12-01', '2026-12-31', repository)).rejects.toMatchObject({ statusCode: 404 });
      }
      // A member with no participation in the period still has a (zeroed) sheet.
      const quiet = await getPersonReport('min-1', 'm2', '2026-01-01', '2026-01-02', { ...repository, getSchedules: async () => ({ schedules: [], truncated: false }) });
      expect(quiet.person).toMatchObject({ name: 'Bruno', noAccount: true });
      expect(quiet.history).toEqual([]);
      // Only this ministry's data is read.
      const seen = vi.fn(async () => ({ schedules: [], truncated: false }));
      await getPersonReport('min-1', 'u1', '2026-01-01', '2026-01-02', { ...repository, getSchedules: seen });
      expect(seen).toHaveBeenCalledWith('min-1', '2026-01-01', '2026-01-02');
    });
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
