import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { db } from '../../lib/firebase';
import { ScheduleRepository } from '../../repositories/ScheduleRepository';
import { DevotionalController } from '../devotionals/devotional.controller';
import { ScheduleService } from '../schedules/schedule.service';
import { resolveAudience } from './notification-audience';
import { NotificationDelivery } from './notification-delivery.service';
import { planStudyReminders, safeVideoUrl, sweepStaleDevices } from './notification-planner';
import { NotificationService } from './notification.service';
import { updatePreferencesBodySchema } from './notification.types';

// Thursday 2099-12-10, 12:00 and Wednesday 22:00 in Fortaleza.
const THURSDAY_NOON = new Date('2099-12-10T15:00:00.000Z');

const docSnap = (id: string, data: any) => ({ id, exists: data !== undefined, data: () => data, ref: { id } });

/** Read-only collections keyed by name, honouring the filters these queries use. */
function stubCollections(content: Record<string, Record<string, any>>) {
  const written: Array<[string, any]> = [];
  const query = (name: string, filters: Array<(d: any) => boolean> = []): any => ({
    doc: (id: string) => ({
      get: async () => docSnap(id, content[name]?.[id]),
      set: async (data: any) => written.push([`${name}/${id}`, data]),
    }),
    where: (field: string, op: string, value: any) =>
      query(name, [
        ...filters,
        (d) =>
          op === '>=' ? d[field] >= value : op === '<=' ? d[field] <= value : op === '<' ? d[field] < value : d[field] === value,
      ]),
    orderBy: () => query(name, filters),
    limit: () => query(name, filters),
    startAfter: () => query(name, filters),
    get: async () => ({
      docs: Object.entries(content[name] ?? {})
        .filter(([, d]) => filters.every((f) => f(d)))
        .map(([id, d]) => docSnap(id, d)),
    }),
  });
  vi.spyOn(db, 'collection').mockImplementation((name: string): any => query(name));
  return written;
}

const members = {
  'm-admin': { ministry_id: 'min-1', user_id: 'admin', role: 'admin' },
  'm-yes': { ministry_id: 'min-1', user_id: 'yes', role: 'member' },
  'm-no': { ministry_id: 'min-1', user_id: 'no', role: 'member' },
  'm-pending': { ministry_id: 'min-1', user_id: 'pending', role: 'member' },
};

const schedule = (over: Record<string, unknown> = {}) => ({
  ministry_id: 'min-1',
  title: 'Culto de Domingo',
  date: '2099-12-13',
  time: '19:00',
  requireConfirmation: false,
  participants: [{ id: 'm-yes', confirmed: true }, { id: 'm-no', confirmed: false }, { id: 'm-pending' }],
  songs: [{ id: 'song-1' }],
  ...over,
});

const audienceOf = async (job: Record<string, unknown>) =>
  [...(await resolveAudience({ ministryId: 'min-1', resourceId: 's1', pushType: 'schedule', ...job } as any)).allowed].sort();

describe('who each new notice reaches', () => {
  afterEach(() => vi.restoreAllMocks());

  const withSchedule = (over: Record<string, unknown> = {}) =>
    stubCollections({
      ministry_members: members,
      ministries: { 'min-1': {} },
      schedules: { s1: schedule(over), s2: schedule({ date: '2099-12-30', participants: [{ id: 'm-admin' }] }) },
      devotionals: { study: { ministry_id: 'min-1', week_start: '2099-12-07' } },
    });

  it('preparação: só quem confirmou', async () => {
    withSchedule();

    expect(await audienceOf({ type: 'prep_event' })).toEqual(['yes']);
  });

  it('lembrete e estudo: sem exigência de confirmação, todos que não recusaram', async () => {
    withSchedule();

    expect(await audienceOf({ type: 'study_reminder' })).toEqual(['pending', 'yes']);
    expect(await audienceOf({ type: 'study_published', pushType: 'study', resourceId: 'study' })).toEqual(['pending', 'yes']);
  });

  it('com exigência de confirmação, só os confirmados', async () => {
    withSchedule({ requireConfirmation: true });

    expect(await audienceOf({ type: 'study_reminder' })).toEqual(['yes']);
  });

  it('escala privada não leva membro ao aviso de estudo', async () => {
    withSchedule({ isVisible: false });

    expect(await audienceOf({ type: 'study_published', pushType: 'study', resourceId: 'study' })).toEqual([]);
  });

  it('estudo de outro ministério ou apagado: ninguém', async () => {
    withSchedule();

    expect(await audienceOf({ type: 'study_published', pushType: 'study', resourceId: 'gone' })).toEqual([]);
  });
});

describe('triggers', () => {
  let delivery: { dispatch: ReturnType<typeof vi.fn> };
  let service: NotificationService;
  const sent = () => delivery.dispatch.mock.calls[0];

  beforeEach(() => {
    delivery = { dispatch: vi.fn().mockResolvedValue(undefined) };
    service = new NotificationService({} as any, delivery as any);
    vi.spyOn(service, 'resolveParticipantUserIds').mockResolvedValue(['u1', 'actor']);
  });

  afterEach(() => vi.restoreAllMocks());

  it('cancelamento avisa quem estava na escala, menos o autor; escala passada, ninguém', async () => {
    await service.notifyScheduleCancelled('min-1', { ...schedule(), id: 's1', date: '2000-01-01' } as any, 'actor');
    expect(delivery.dispatch).not.toHaveBeenCalled();

    await service.notifyScheduleCancelled('min-1', { ...schedule(), id: 's1' } as any, 'actor');
    expect(sent()[0]).toMatchObject({
      type: 'schedule_cancelled',
      recipients: [{ userId: 'u1', dedupeKey: 'sched_cancel_s1_u1' }],
    });
  });

  it('preparação agrupa por escala e deixa os destinatários para o envio', async () => {
    const event = { type: 'rehearsal', date: '2099-12-12', time: '19:30' } as any;

    await service.notifyPrepEvents('min-1', { id: 's1', title: 'Culto', updated_at: 'v1' } as any, [event], 'actor');

    expect(sent()[0]).toMatchObject({ type: 'prep_event', recipients: [], dedupePrefix: 'prep_s1_v1', actorId: 'actor' });
    expect(sent()[1]).toEqual({ coalesceKey: 'prep_s1' });
  });

  it('estudo de semana futura espera a segunda às 08:00; de semana passada não avisa', async () => {
    const study = { id: 'd1', ministry_id: 'min-1', title: 'Salmo 23', created_by: 'admin' };

    await service.notifyStudyPublished({ ...study, week_start: '2000-01-03' } as any);
    expect(delivery.dispatch).not.toHaveBeenCalled();

    await service.notifyStudyPublished({ ...study, week_start: '2099-12-14' } as any);
    expect(sent()[0]).toMatchObject({ pushType: 'study', dedupePrefix: 'study_d1', actorId: 'admin' });
    expect(sent()[1].notBefore.toISOString()).toBe('2099-12-14T11:00:00.000Z');
  });

  it('só a preparação nova ou alterada gera aviso; falha no aviso não derruba a gravação', async () => {
    const repo = new ScheduleRepository();
    const notify = { notifyPrepEvents: vi.fn().mockRejectedValue(new Error('x')) };
    const scheduleService = new ScheduleService(repo, notify as any, { getName: vi.fn().mockResolvedValue(''), getMemberNames: vi.fn().mockResolvedValue(new Map()) });
    const events = (stamp: string) => ({ updated_at: 'now', prep_events: [{ type: 'rehearsal', updated_at: stamp }] }) as any;
    vi.spyOn(repo, 'replacePrepEvents').mockResolvedValueOnce(events('before')).mockResolvedValueOnce(events('now'));

    await scheduleService.replacePrepEvents('s1', 'min-1', [], 'actor');
    expect(notify.notifyPrepEvents).not.toHaveBeenCalled();

    await expect(scheduleService.replacePrepEvents('s1', 'min-1', [], 'actor')).resolves.toBeDefined();
    expect(notify.notifyPrepEvents).toHaveBeenCalledOnce();
  });

  it('publicar estudo avisa e responde mesmo se o aviso falhar', async () => {
    const created = { id: 'd1' };
    const notifications = { notifyStudyPublished: vi.fn().mockRejectedValue(new Error('x')) };
    const controller = new DevotionalController({ create: vi.fn().mockResolvedValue(created) } as any, notifications);
    const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() };
    const next = vi.fn();

    await controller.create({ params: { ministryId: 'min-1' }, user: { id: 'admin' }, body: {} } as any, res, next);

    expect(notifications.notifyStudyPublished).toHaveBeenCalledWith(created);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('study reminder planner', () => {
  let delivery: NotificationDelivery;
  let enqueue: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    enqueue = vi.fn().mockResolvedValue(null);
    delivery = { enqueue } as any;
  });

  afterEach(() => vi.restoreAllMocks());

  const content = {
    schedules: {
      s1: schedule(),
      empty: schedule({ songs: [] }),
      later: schedule({ date: '2099-12-30' }),
      past: schedule({ date: '2099-12-10', time: '09:00' }),
    },
    songs: { 'song-1': { ministry_id: 'min-1', youtube_url: 'https://youtu.be/abc' } },
  };

  it('na quinta ao meio-dia enfileira as escalas dos próximos 7 dias com música', async () => {
    const written = stubCollections(content);

    expect(await planStudyReminders(delivery, THURSDAY_NOON)).toBe(1);

    const [batch, options] = enqueue.mock.calls[0];
    expect(batch).toMatchObject({
      type: 'study_reminder',
      resourceId: 's1',
      dedupePrefix: 'reminder_2099-12-10',
      data: { songId: 'song-1', videoUrl: 'https://youtu.be/abc' },
    });
    expect(options).toEqual({ key: 'reminder_2099-12-10_s1' });
    expect(written[0][1]).toMatchObject({ done: true });
  });

  it('fora de terça e quinta, antes do meio-dia ou já concluído, não faz nada', async () => {
    stubCollections({ ...content, notification_planner: { 'reminders_2099-12-10': { done: true } } });

    expect(await planStudyReminders(delivery, THURSDAY_NOON)).toBe(0);
    expect(await planStudyReminders(delivery, new Date('2099-12-09T15:00:00.000Z'))).toBe(0); // quarta
    expect(await planStudyReminders(delivery, new Date('2099-12-10T14:59:00.000Z'))).toBe(0); // 11:59
    // The weekday and the hour are Fortaleza's, not the server's (UTC).
    expect(await planStudyReminders(delivery, new Date('2099-12-10T09:00:00-03:00'))).toBe(0); // 12:00 UTC    expect(enqueue).not.toHaveBeenCalled();
  });

  it('música de outro ministério não entra no link', async () => {
    stubCollections({ ...content, songs: { 'song-1': { ministry_id: 'min-2' } } });

    await planStudyReminders(delivery, THURSDAY_NOON);

    expect(enqueue.mock.calls[0][0].data).toEqual({});
  });

  it('uma escala com falha não segura as outras e o marcador avança', async () => {
    const written = stubCollections({ ...content, schedules: { bad: schedule(), s1: schedule() } });
    enqueue.mockRejectedValueOnce(new Error('x'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(await planStudyReminders(delivery, THURSDAY_NOON)).toBe(1);
    expect(written[0][1]).toMatchObject({ done: true, after: 's1' });
  });

  it('identificador que não é de documento não vira consulta nem vai no push', async () => {
    stubCollections({
      ...content,
      // The stored song exists: only the shape check keeps it from being looked up.
      songs: { ...content.songs, __x__: { ministry_id: 'min-1' } },
      schedules: {
        a: schedule({ songs: [{ id: '__x__' }] }),
        b: schedule({ songs: [{ id: 'song-1', versionId: 'https://evil.test' }] }),
      },
    });

    await planStudyReminders(delivery, THURSDAY_NOON);

    expect(enqueue.mock.calls[0][0].data).toEqual({});
    expect(enqueue.mock.calls[1][0].data).not.toHaveProperty('versionId');
  });

  it('página cheia fica em aberto para o próximo tick', async () => {
    const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`s${i}`, schedule()]));
    const written = stubCollections({ ...content, schedules: many });

    await planStudyReminders(delivery, THURSDAY_NOON);

    expect(written[0][1]).toMatchObject({ done: false, after: 's49' });
  });

  it('a varredura apaga só os aparelhos parados, uma vez por dia', async () => {
    const devices = { old: { last_seen_at: '2099-01-01' }, live: { last_seen_at: '2099-12-09' } };
    const written = stubCollections({ push_devices: devices });
    const batch = { delete: vi.fn(), commit: vi.fn() };
    vi.spyOn(db, 'batch').mockReturnValue(batch as any);

    expect(await sweepStaleDevices(THURSDAY_NOON)).toBe(1);
    expect(batch.delete.mock.calls).toEqual([[{ id: 'old' }]]);
    expect(written[0][0]).toBe('notification_planner/sweep_2099-12-10');

    stubCollections({ push_devices: devices, notification_planner: { 'sweep_2099-12-10': { done: true } } });
    expect(await sweepStaleDevices(THURSDAY_NOON)).toBe(0);
  });

  it('a varredura também apaga registros sem último uso, pela data de criação', async () => {
    const devices = {
      legacyOld: { created_at: '2098-01-01' },
      legacyNew: { created_at: '2099-12-09' },
      seenRecently: { created_at: '2098-01-01', last_seen_at: '2099-12-09' },
    };
    stubCollections({ push_devices: devices });
    const batch = { delete: vi.fn(), commit: vi.fn() };
    vi.spyOn(db, 'batch').mockReturnValue(batch as any);

    expect(await sweepStaleDevices(THURSDAY_NOON)).toBe(1);
    expect(batch.delete.mock.calls).toEqual([[{ id: 'legacyOld' }]]);
  });

  it('só aceita endereço do YouTube', () => {
    expect(safeVideoUrl('https://www.youtube.com/watch?v=1')).toContain('youtube.com');
    for (const bad of ['http://youtu.be/1', 'https://youtube.com.evil.test/1', 'javascript:alert(1)', '', undefined]) {
      expect(safeVideoUrl(bad)).toBeNull();
    }
  });
});

describe('preferences and the in-app list', () => {
  afterEach(() => vi.restoreAllMocks());

  const deliver = async (type: 'announcement' | 'study_reminder') => {
    const inbox = {
      createMany: vi.fn(async (items: any[]) => items.map((i) => i.dedupe_key)),
      claimPush: vi.fn(async (ids: string[]) => ids),
      setPushStatus: vi.fn(),
    };
    const push = { sendBatch: vi.fn(async (items: any[]) => new Map(items.map((i) => [i.userId, 'sent']))) };
    const job = {
      id: 'j',
      ministryId: 'min-1',
      type,
      pushType: 'announcement',
      resourceId: 'r',
      title: 't',
      body: 'b',
      recipients: [{ userId: 'on', dedupeKey: 'k-on' }, { userId: 'off', dedupeKey: 'k-off' }],
      attempts: 1,
      created_at: THURSDAY_NOON.toISOString(),
    };
    const delivery = new NotificationDelivery(
      { claim: vi.fn().mockResolvedValue(job), settle: vi.fn() } as any,
      inbox as any,
      push as any,
      async () => ({ allowed: new Set(['on', 'off']) }),
      { now: () => THURSDAY_NOON, schedulerEnabled: true },
      { getMany: async () => new Map([['off', { announcements: false, reminders: false }]]) } as any
    );
    await delivery.process('j');
    return {
      listed: inbox.createMany.mock.calls[0][0].map((i: any) => i.user_id),
      pushed: push.sendBatch.mock.calls[0][0].map((i: any) => i.userId),
      statuses: inbox.setPushStatus.mock.calls.flatMap((c: any[]) => [...c[0]]),
    };
  };

  it('categoria desligada corta o push, não a lista', async () => {
    const result = await deliver('announcement');

    expect(result.listed).toEqual(['on', 'off']);
    expect(result.pushed).toEqual(['on']);
    expect(result.statuses).toContainEqual(['k-off', 'muted']);
  });

  it('o estado "muted" só é gravado depois do envio, inclusive quando o envio falha', async () => {
    const order: string[] = [];
    const written: Array<[string, string]> = [];
    const inbox = {
      createMany: vi.fn(async (items: any[]) => items.map((i) => i.dedupe_key)),
      claimPush: vi.fn(async (ids: string[]) => ids),
      setPushStatus: vi.fn(async (statuses: Map<string, string>) => {
        order.push('status');
        written.push(...statuses);
      }),
    };
    const push = {
      sendBatch: vi.fn(async () => {
        order.push('send');
        throw new Error('x');
      }),
    };
    const job = {
      id: 'j',
      type: 'announcement',
      recipients: [{ userId: 'on', dedupeKey: 'k-on' }, { userId: 'off', dedupeKey: 'k-off' }],
      attempts: 1,
      created_at: THURSDAY_NOON.toISOString(),
    };
    const delivery = new NotificationDelivery(
      { claim: vi.fn().mockResolvedValue(job), settle: vi.fn() } as any,
      inbox as any,
      push as any,
      async () => ({ allowed: new Set(['on', 'off']) }),
      { now: () => THURSDAY_NOON, schedulerEnabled: true },
      { getMany: async () => new Map([['off', { announcements: false }]]) } as any
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(await delivery.process('j')).toBe('retry');
    expect(order).toEqual(['send', 'status']);
    expect(written).toEqual([['k-on', 'pending'], ['k-off', 'muted']]);
  });

  it.each([
    ['no mesmo dia, já no silêncio', '2099-12-11T01:00:00.000Z'],
    ['em outro dia', '2099-12-11T12:00:00.000Z'],
  ])('lembrete atrasado %s é descartado sem entrar na lista', async (_, when) => {
    const settle = vi.fn();
    const inbox = { createMany: vi.fn() };
    const job = { id: 'j', type: 'study_reminder', created_at: THURSDAY_NOON.toISOString(), attempts: 1 };
    const delivery = new NotificationDelivery(
      { claim: vi.fn().mockResolvedValue(job), settle } as any,
      inbox as any,
      {} as any,
      vi.fn(),
      { now: () => new Date(when), schedulerEnabled: true },
      {} as any
    );

    expect(await delivery.process('j')).toBe('skipped');
    expect(inbox.createMany).not.toHaveBeenCalled();
    expect(settle).toHaveBeenCalledWith(job, { status: 'done' });
  });

  it('lembrete desligado nem entra na lista', async () => {
    expect((await deliver('study_reminder')).listed).toEqual(['on']);
  });

  it('o corpo de preferências aceita só as categorias conhecidas', () => {
    expect(updatePreferencesBodySchema.safeParse({ reminders: false }).success).toBe(true);
    expect(updatePreferencesBodySchema.safeParse({ userId: 'outro' }).success).toBe(false);
    expect(updatePreferencesBodySchema.safeParse({ reminders: 'não' }).success).toBe(false);
  });

  it('a lista e a contagem ignoram ministérios dos quais a pessoa saiu', async () => {
    stubCollections({
      ministry_members: {
        a: { user_id: 'u1', ministry_id: 'min-1' },
        b: { user_id: 'u1', ministry_id: 'min-left', status: 'removed' },
      },
      ministries: { 'min-own': { owner_user_id: 'u1' } },
    });
    const repo = {
      getNotificationsByUser: vi.fn().mockResolvedValue({
        items: [{ ministry_id: 'min-1' }, { ministry_id: 'min-left' }, { ministry_id: 'min-own' }],
        nextCursor: 'c',
      }),
      getUnreadCount: vi.fn().mockResolvedValue(3),
    };
    const service = new NotificationService(repo as any, {} as any);

    const page = await service.listUserNotifications('u1', { limit: 20 });
    await service.getUnreadCount('u1');

    expect(page.items.map((i) => i.ministry_id)).toEqual(['min-1', 'min-own']);
    expect(repo.getNotificationsByUser).toHaveBeenCalledTimes(1);
    expect(page.nextCursor).toBe('c');
    expect(repo.getUnreadCount).toHaveBeenCalledWith('u1', ['min-1', 'min-own']);
  });

  it('página só com itens escondidos não vira fim da lista', async () => {
    stubCollections({ ministry_members: { a: { user_id: 'u1', ministry_id: 'min-1' } } });
    const repo = {
      getNotificationsByUser: vi
        .fn()
        .mockResolvedValueOnce({ items: [{ ministry_id: 'min-left' }], nextCursor: 'c1' })
        .mockResolvedValueOnce({ items: [{ ministry_id: 'min-1' }], nextCursor: null }),
    };

    const page = await new NotificationService(repo as any, {} as any).listUserNotifications('u1', { limit: 1 });

    expect(page.items).toHaveLength(1);
    expect(repo.getNotificationsByUser).toHaveBeenLastCalledWith('u1', { limit: 1, cursor: 'c1' });
  });
});
