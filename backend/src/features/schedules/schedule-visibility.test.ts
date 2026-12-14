import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { db } from '../../lib/firebase';
import { MinistryRepository } from '../../repositories/MinistryRepository';
import { ScheduleRepository, ScheduleRecord } from '../../repositories/ScheduleRepository';
import { NotificationService } from '../notifications/notification.service';
import reportRouter from '../reports/report.routes';
import { ScheduleController } from './schedule.controller';
import { ScheduleService } from './schedule.service';
import { updateScheduleSchema } from './schedule.types';

const schedule = (over: Partial<ScheduleRecord> = {}) =>
  ({
    id: 's1',
    ministry_id: 'min-1',
    title: 'Reunião da liderança',
    date: '2099-12-20',
    time: '19:00',
    isVisible: false,
    participants: [
      { id: 'u-member', name: 'A', role: 'Voz', confirmed: true },
      { id: 'u-admin', name: 'B', role: 'Baixo', confirmed: true },
    ],
    prep_events: [{ type: 'rehearsal', date: '2099-12-18', time: '19:30', location: '', updated_at: 'x', responses: {} }],
    ...over,
  }) as unknown as ScheduleRecord;

const notFound = { statusCode: 404, message: 'Escala não encontrada.' };

describe('Private schedules (isVisible: false)', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('reads and self-service answers', () => {
    let repo: ScheduleRepository;
    let service: ScheduleService;
    let store: any;
    let writes: number;

    beforeEach(() => {
      writes = 0;
      store = schedule();
      repo = new ScheduleRepository();
      service = new ScheduleService(repo, {} as any, { getName: vi.fn().mockResolvedValue(''), getMemberNames: vi.fn().mockResolvedValue(new Map()) });
      const docRef = {
        get: async () => ({ exists: true, id: 's1', data: () => structuredClone(store) }),
        update: async (patch: any) => {
          writes++;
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

    it('lista: o membro não recebe a privada; registro antigo sem o campo segue visível', async () => {
      vi.spyOn(repo, 'getSchedulesByMinistry').mockResolvedValue([
        schedule(),
        schedule({ id: 'pub', isVisible: true }),
        schedule({ id: 'legacy', isVisible: undefined as any }),
      ]);

      expect((await service.listSchedules('min-1', false)).map((s) => s.id)).toEqual(['pub', 'legacy']);
      expect((await service.listSchedules('min-1', true)).map((s) => s.id)).toEqual(['s1', 'pub', 'legacy']);
    });

    it('detalhe: 404 para o membro, mesmo escalado; admin lê; outro ministério segue 404', async () => {
      await expect(service.getScheduleById('s1', 'min-1', false)).rejects.toMatchObject(notFound);
      await expect(service.getScheduleById('s1', 'min-1', true)).resolves.toMatchObject({ id: 's1' });
      await expect(service.getScheduleById('s1', 'min-2', true)).rejects.toMatchObject(notFound);
    });

    it('confirmação e resposta de preparação: 404 sem gravar para o membro', async () => {
      const answer = { confirmed: true, date: '2099-12-18', time: '19:30' };

      await expect(service.updateConfirmation('s1', 'min-1', 'u-member', 'A', false, false)).rejects.toMatchObject(notFound);
      await expect(service.answerPrepEvent('s1', 'min-1', 'u-member', 'rehearsal', answer, false)).rejects.toMatchObject(notFound);
      // Not on the schedule: still 404, never the 403 that would reveal it exists.
      await expect(service.updateConfirmation('s1', 'min-1', 'u-other', 'C', true, false)).rejects.toMatchObject(notFound);
      expect(writes).toBe(0);

      await service.updateConfirmation('s1', 'min-1', 'u-admin', 'B', true, true);
      await service.answerPrepEvent('s1', 'min-1', 'u-admin', 'rehearsal', answer, true);
      expect(writes).toBe(2);
    });

    it.each([
      ['21:00, quando o UTC já virou o dia', '2099-12-20T21:00:00-03:00'],
      ['23:59', '2099-12-20T23:59:00-03:00'],
    ])('confirma e recusa a escala de hoje às %s (Fortaleza)', async (_, now) => {
      vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] });
      try {
        await service.updateConfirmation('s1', 'min-1', 'u-admin', 'B', true, true);
        await service.updateConfirmation('s1', 'min-1', 'u-admin', 'B', false, true);
        expect(writes).toBe(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('depois da meia-noite local a escala da véspera já passou', async () => {
      vi.useFakeTimers({ now: new Date('2099-12-21T00:00:00-03:00'), toFake: ['Date'] });
      try {
        await expect(service.updateConfirmation('s1', 'min-1', 'u-admin', 'B', true, true))
          .rejects.toMatchObject({ statusCode: 400 });
        expect(writes).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('comentários: o membro escalado não lê nem escreve', async () => {
      const read = vi.spyOn(repo, 'getScheduleComments').mockResolvedValue([]);
      const write = vi.spyOn(repo, 'addScheduleComment');

      await expect(service.getScheduleComments('s1', 'min-1', { userId: 'u-member', isAdmin: false })).rejects.toMatchObject(notFound);
      await expect(service.addScheduleComment('min-1', 's1', 'u-member', 'A', 'oi', false)).rejects.toMatchObject(notFound);
      expect(read).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();

      await expect(service.getScheduleComments('s1', 'min-1', { userId: 'u-admin', isAdmin: true })).resolves.toEqual([]);
    });
  });

  it('o controller deriva o papel da rota, nunca do pedido', async () => {
    const stub = {
      listSchedules: vi.fn().mockResolvedValue([]),
      getScheduleById: vi.fn().mockResolvedValue({}),
      updateConfirmation: vi.fn().mockResolvedValue({}),
      answerPrepEvent: vi.fn().mockResolvedValue({}),
    };
    vi.spyOn(db, 'collection').mockImplementation((): any => ({
      doc: () => ({ get: async () => ({ exists: false }) }),
    }));
    const controller = new ScheduleController(stub as any);
    const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() };

    for (const [ministryRole, isAdmin] of [['member', false], ['admin', true]] as const) {
      const req: any = {
        params: { ministryId: 'min-1', scheduleId: 's1', eventType: 'rehearsal' },
        query: { isAdmin: 'true' },
        body: { confirmed: true, isAdmin: true, ministryRole: 'admin' },
        user: { id: 'u1' },
        ministryRole,
      };
      await controller.listSchedules(req, res, vi.fn());
      await controller.getScheduleById(req, res, vi.fn());
      await controller.updateConfirmation(req, res, vi.fn());
      await controller.answerPrepEvent(req, res, vi.fn());

      for (const method of Object.values(stub)) {
        expect(method.mock.lastCall?.at(-1)).toBe(isAdmin);
      }
    }
  });

  it('edição parcial não publica uma privada nem troca a duração', () => {
    const parsed = updateScheduleSchema.parse({ notes: 'nova' });

    expect(parsed).toEqual({ notes: 'nova' });
    expect(updateScheduleSchema.safeParse({ durationMinutes: 5 }).success).toBe(false);
  });

  it('relatórios e ficha são negados ao membro', async () => {
    vi.spyOn(MinistryRepository.prototype, 'getMinistryById').mockResolvedValue({ role: 'member' } as any);

    for (const path of ['/', '/people/:personId']) {
      const layer = (reportRouter as any).stack.find((l: any) => l.route?.path === path);
      const next = vi.fn();
      await layer.route.stack[0].handle({ params: { ministryId: 'min-1' }, user: { id: 'u1' } }, {}, next);
      expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    }
  });

  describe('notifications', () => {
    let sent: Array<{ userId: string; type: string; dedupeKey: string }>;
    let service: NotificationService;
    const delivery = {
      dispatch: vi.fn(async (batch: any) => {
        for (const r of batch.recipients) sent.push({ userId: r.userId, type: batch.type, dedupeKey: r.dedupeKey });
      }),
    };
    const told = () => sent.map(({ userId, type }) => ({ userId, type }));

    beforeEach(() => {
      sent = [];
      service = new NotificationService({} as any, delivery as any, {
        getAdminUserIds: vi.fn().mockResolvedValue(new Set(['u-admin'])),
      } as any);
      vi.spyOn(service, 'resolveParticipantUserIds').mockImplementation(async (_m, participants) =>
        participants.map((p) => p.id)
      );
    });

    it('escala privada avisa somente admins: criação, alteração e comentário', async () => {
      await service.notifyScheduleAssigned('min-1', schedule(), ['u-member', 'u-admin']);
      await service.notifyScheduleUpdated('min-1', schedule(), schedule({ time: '20:00' }));
      await service.notifyScheduleComment('min-1', schedule(), { id: 'c1' } as any, 'u-author', 'Líder');

      expect(sent.map((s) => s.userId)).toEqual(['u-admin', 'u-admin', 'u-admin']);
    });

    it('escala que vira privada não avisa o membro da alteração', async () => {
      await service.notifyScheduleUpdated('min-1', schedule({ isVisible: true }), schedule({ time: '20:00' }));

      expect(told()).toEqual([{ userId: 'u-admin', type: 'schedule_updated' }]);
    });

    it('publicar uma privada avisa como nova escala quem ainda não sabia', async () => {
      await service.notifyScheduleUpdated('min-1', schedule(), schedule({ isVisible: true }));

      expect(told()).toEqual([{ userId: 'u-member', type: 'schedule_assigned' }]);
    });

    it('republicar usa outra ocorrência de deduplicação, para a data nova chegar', async () => {
      const participants = [{ id: 'u-member', name: 'A', role: 'Voz', assigned_at: 'a0' }];

      await service.notifyScheduleAssigned('min-1', schedule({ isVisible: true, participants }), ['u-member']);
      await service.notifyScheduleUpdated(
        'min-1',
        schedule({ participants }),
        schedule({ isVisible: true, participants, time: '20:00', updated_at: 'u1' })
      );

      expect(sent.map((s) => s.dedupeKey)).toEqual(['sched_assign_s1_u-member_a0', 'sched_assign_s1_u-member_published_u1']);
    });

    it('sem a lista de admins, uma privada não avisa ninguém', async () => {
      const failing = new NotificationService({} as any, delivery as any, {
        getAdminUserIds: vi.fn().mockRejectedValue(new Error('indisponível')),
      } as any);

      await expect(failing.notifyScheduleAssigned('min-1', schedule(), ['u-member'])).rejects.toThrow();
      expect(sent).toEqual([]);
    });
  });
});
