import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { db } from '../../lib/firebase';
import { AppError } from '../../middleware/error-handler';
import { NotificationJobRepository } from '../../repositories/NotificationJobRepository';
import { NotificationRepository } from '../../repositories/NotificationRepository';
import { resolveAudience } from './notification-audience';
import { backoffMs, commentPreview, NotificationDelivery } from './notification-delivery.service';
import internalRoutes from './internal-notification.routes';
import { isUrgent, quietEnd } from './quiet-hours';
import type { NotificationBatch } from './notification.types';

/** Just enough Firestore for the two repositories, with transactions run one at a time. */
function fakeFirestore() {
  const collections = new Map<string, Map<string, any>>();
  const docsOf = (name: string) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name)!;
  };
  const refOf = (name: string, id: string) => ({ id, name });
  const snapOf = (ref: { id: string; name: string }) => {
    const data = docsOf(ref.name).get(ref.id);
    return { id: ref.id, ref, exists: data !== undefined, data: () => data && { ...data } };
  };
  const write = (ref: any, data: any) => docsOf(ref.name).set(ref.id, data);
  const merge = (ref: any, data: any) => write(ref, { ...docsOf(ref.name).get(ref.id), ...data });
  const query = (name: string, filters: Array<(d: any) => boolean> = [], max = Infinity): any => ({
    doc: (id: string) => ({ ...refOf(name, id), get: async () => snapOf(refOf(name, id)) }),
    where: (field: string, op: string, value: any) =>
      query(name, [...filters, (d) => (op === '<=' ? d[field] <= value : d[field] === value)], max),
    orderBy: () => query(name, filters, max),
    limit: (n: number) => query(name, filters, n),
    get: async () => ({
      docs: [...docsOf(name)]
        .filter(([, d]) => filters.every((f) => f(d)))
        .slice(0, max)
        .map(([id]) => snapOf(refOf(name, id))),
    }),
  });
  let queue: Promise<unknown> = Promise.resolve();
  vi.spyOn(db, 'collection').mockImplementation((name: string): any => query(name));
  vi.spyOn(db, 'getAll').mockImplementation((async (...refs: any[]) => refs.map(snapOf)) as any);
  vi.spyOn(db, 'batch').mockImplementation((): any => ({ update: merge, commit: async () => {} }));
  vi.spyOn(db, 'runTransaction').mockImplementation((fn: any) => {
    const run = queue.then(() =>
      fn({
        get: async (ref: any) => snapOf(ref),
        getAll: async (...refs: any[]) => refs.map(snapOf),
        set: write,
        update: merge,
      })
    );
    queue = run.catch(() => undefined);
    return run;
  });
  return { docsOf };
}

// 2099-12-10 12:00 and 22:00 in Fortaleza (UTC-3).
const NOON = new Date('2099-12-10T15:00:00.000Z');
const NIGHT = new Date('2099-12-11T01:00:00.000Z');
const MORNING = '2099-12-11T11:00:00.000Z';

const batch = (over: Partial<NotificationBatch> = {}): NotificationBatch => ({
  ministryId: 'min-1',
  type: 'schedule_assigned',
  pushType: 'schedule',
  resourceId: 's1',
  title: 'Nova escala',
  body: 'Você foi escalado(a).',
  recipients: [
    { userId: 'u1', dedupeKey: 'k-u1' },
    { userId: 'u2', dedupeKey: 'k-u2' },
  ],
  ...over,
});

describe('quiet hours and backoff', () => {
  it('é silencioso das 21:00 às 08:00 em Fortaleza', () => {
    expect(quietEnd(new Date('2099-12-10T23:59:00.000Z'))).toBeNull(); // 20:59
    expect(quietEnd(new Date('2099-12-11T00:00:00.000Z'))?.toISOString()).toBe(MORNING); // 21:00
    expect(quietEnd(new Date('2099-12-11T10:59:30.000Z'))?.toISOString()).toBe(MORNING); // 07:59
    expect(quietEnd(new Date(MORNING))).toBeNull(); // 08:00
  });

  it.each([
    ['23:10, já no dia seguinte em UTC', '2099-12-10T23:10:00-03:00', '2099-12-11T11:00:00.000Z'],
    ['00:05, depois da virada local', '2099-12-11T00:05:00-03:00', '2099-12-11T11:00:00.000Z'],
    ['05:00, que são 08:00 em UTC', '2099-12-11T05:00:00-03:00', '2099-12-11T11:00:00.000Z'],
    ['virada do ano', '2099-12-31T23:30:00-03:00', '2100-01-01T11:00:00.000Z'],
  ])('o silêncio termina às 08:00 locais: %s', (_, when, end) => {
    expect(quietEnd(new Date(when))?.toISOString()).toBe(end);
  });

  it('o que acontece até o meio-dia seguinte não espera', () => {
    expect(isUrgent(NIGHT, '2099-12-11', '09:00')).toBe(true);
    expect(isUrgent(NIGHT, '2099-12-10', '23:00')).toBe(true);
    expect(isUrgent(NIGHT, '2099-12-11', '19:00')).toBe(false);
    expect(isUrgent(NIGHT, '2099-12-10', '19:00')).toBe(false); // já passou
    expect(isUrgent(NOON, '2099-12-10', '19:00')).toBe(false); // fora do silêncio
  });

  it('o backoff começa em um minuto, dobra e leva variação', () => {
    expect([1, 2, 3].map((n) => backoffMs(n, 0))).toEqual([60_000, 120_000, 240_000]);
    expect(backoffMs(1, 1)).toBe(75_000);
  });
});

describe('NotificationDelivery', () => {
  let store: ReturnType<typeof fakeFirestore>;
  let now: Date;
  let scheduler: boolean;
  let allowed: Set<string>;
  let event: { date: string; time: string } | undefined;
  let push: { sendBatch: ReturnType<typeof vi.fn> };
  let delivery: NotificationDelivery;

  const inbox = () => [...store.docsOf('user_notifications').values()];
  const job = () => [...store.docsOf('notification_jobs').values()][0];
  const pushed = () => push.sendBatch.mock.calls.flatMap((call) => call[0].map((i: any) => i.userId));
  const answer = (outcomes: Record<string, string>) =>
    push.sendBatch.mockImplementation(async (items: any[]) =>
      new Map(items.map((i) => [i.userId, outcomes[i.userId] ?? 'sent']))
    );

  beforeEach(() => {
    store = fakeFirestore();
    now = NOON;
    scheduler = true;
    allowed = new Set(['u1', 'u2']);
    event = { date: '2099-12-20', time: '19:00' };
    push = { sendBatch: vi.fn() };
    answer({});
    delivery = new NotificationDelivery(
      new NotificationJobRepository(),
      new NotificationRepository(),
      push as any,
      async () => ({ allowed, event }),
      { now: () => now, get schedulerEnabled() { return scheduler; } }
    );
  });

  afterEach(() => vi.restoreAllMocks());

  it('grava a lista, envia um único lote e não repete o mesmo evento', async () => {
    await delivery.dispatch(batch());
    await delivery.dispatch(batch());

    expect(push.sendBatch).toHaveBeenCalledTimes(1);
    expect(inbox().map((n) => [n.user_id, n.push_status])).toEqual([['u1', 'sent'], ['u2', 'sent']]);
    expect(inbox()[0].data).toEqual({ type: 'schedule', ministryId: 'min-1', resourceId: 's1' });
    expect(job().status).toBe('done');
    const [{ payload }] = push.sendBatch.mock.calls[0][0];
    expect(payload.data.notificationId).toBe(inbox()[0].id);
  });

  it('quem deixou de poder receber não ganha item nem push', async () => {
    allowed = new Set(['u2']);

    await delivery.dispatch(batch());

    expect(inbox().map((n) => n.user_id)).toEqual(['u2']);
    expect(pushed()).toEqual(['u2']);
  });

  it('no silêncio grava a lista e só envia às 08:00', async () => {
    now = NIGHT;
    await delivery.dispatch(batch());

    expect(inbox()).toHaveLength(2);
    expect(push.sendBatch).not.toHaveBeenCalled();
    expect(job()).toMatchObject({ status: 'pending', send_at: MORNING });
    expect(await delivery.runDue()).toMatchObject({ sent: 0 });

    now = new Date(MORNING);
    expect(await delivery.runDue()).toMatchObject({ sent: 1 });
    expect(pushed()).toEqual(['u1', 'u2']);
  });

  it('edição depois das 23:00 não sai às 05:00, só às 08:00 de Fortaleza', async () => {
    now = new Date('2099-12-10T23:10:00-03:00');
    await delivery.dispatch(batch({ type: 'schedule_updated' }), { coalesceKey: 'sched_update_s1' });
    now = new Date('2099-12-10T23:20:00-03:00');
    expect(await delivery.runDue()).toMatchObject({ deferred: 1 });

    now = new Date('2099-12-11T05:00:00-03:00');
    expect(await delivery.runDue()).toMatchObject({ sent: 0, deferred: 0 });
    expect(push.sendBatch).not.toHaveBeenCalled();

    now = new Date('2099-12-11T08:00:00-03:00');
    expect(await delivery.runDue()).toMatchObject({ sent: 1 });
  });

  it('aviso marcado para dias depois ainda é enviado e não expira antes', async () => {
    const notBefore = new Date('2099-12-21T11:00:00.000Z');

    await delivery.dispatch(batch(), { notBefore });
    expect(push.sendBatch).not.toHaveBeenCalled();
    expect(job().expires_at.getTime()).toBeGreaterThan(notBefore.getTime());

    now = notBefore;
    expect(await delivery.runDue()).toMatchObject({ sent: 1 });
    expect(pushed()).toEqual(['u1', 'u2']);
  });

  it('o urgente sai durante o silêncio; o comentário espera', async () => {
    now = NIGHT;
    event = { date: '2099-12-11', time: '09:00' };

    await delivery.dispatch(batch());
    expect(pushed()).toEqual(['u1', 'u2']);

    push.sendBatch.mockClear();
    await delivery.dispatch(batch({ type: 'schedule_comment', recipients: [{ userId: 'u1', dedupeKey: 'c1' }] }));
    expect(push.sendBatch).not.toHaveBeenCalled();
  });

  describe('comentário', () => {
    const comment = { id: 'c1', author: 'Ana', conversation: 'Escala de 20/12/2099' };
    const commentBatch = () =>
      batch({
        type: 'schedule_comment',
        pushType: 'schedule_comment',
        title: 'Ana · Escala de 20/12/2099',
        body: 'Ana comentou na escala "Culto".',
        recipients: [{ userId: 'u1', dedupeKey: 'c1-u1' }],
        comment,
      });
    let text: string | null;
    const deliveryWithText = () =>
      new NotificationDelivery(
        new NotificationJobRepository(),
        new NotificationRepository(),
        push as any,
        async () => ({ allowed, event }),
        { now: () => now, schedulerEnabled: true },
        undefined,
        async () => text
      );
    const sent = () => push.sendBatch.mock.calls[0][0][0];

    beforeEach(() => {
      text = 'Chego  às 18h\npara passar o som';
    });

    it('o texto vai só no push, em uma linha, agrupado por escala', async () => {
      await deliveryWithText().dispatch(commentBatch());

      expect(sent().tag).toBe('schedule_comment:s1');
      expect(sent().payload).toMatchObject({
        title: 'Ana · Escala de 20/12/2099',
        body: 'Chego às 18h para passar o som',
      });
      expect(sent().chat).toEqual({ sender: 'Ana', conversation: 'Escala de 20/12/2099', sentAt: String(NOON.getTime()) });
      // Nem a lista do app nem o job guardam o texto.
      expect(inbox()[0].body).toBe('Ana comentou na escala "Culto".');
      expect(JSON.stringify([...inbox(), job()])).not.toContain('passar o som');
    });

    it('espera o fim do silêncio e usa o texto daquela hora', async () => {
      now = NIGHT;
      await deliveryWithText().dispatch(commentBatch());
      expect(push.sendBatch).not.toHaveBeenCalled();

      now = new Date(MORNING);
      expect(await deliveryWithText().runDue()).toMatchObject({ sent: 1 });
      expect(sent().payload.body).toBe('Chego às 18h para passar o som');
    });

    it('comentário apagado enquanto esperava não sai', async () => {
      now = NIGHT;
      await deliveryWithText().dispatch(commentBatch());
      text = null;
      now = new Date(MORNING);

      expect(await deliveryWithText().runDue()).toMatchObject({ skipped: 1 });
      expect(push.sendBatch).not.toHaveBeenCalled();
      expect(job().status).toBe('done');
    });

    it.each([
      ['do mesmo ministério e escala', { ministry_id: 'min-1', schedule_id: 's1' }, true],
      ['de outro ministério', { ministry_id: 'min-2', schedule_id: 's1' }, false],
      ['de outra escala', { ministry_id: 'min-1', schedule_id: 's2' }, false],
      ['que não existe mais', null, false],
    ])('o leitor de verdade só entrega um comentário %s', async (_, owner, goes) => {
      if (owner) store.docsOf('schedule_comments').set('c1', { ...owner, content: 'segredo' });

      await delivery.dispatch(commentBatch());

      expect(push.sendBatch).toHaveBeenCalledTimes(goes ? 1 : 0);
      if (goes) expect(sent().payload.body).toBe('segredo');
    });

    it('corta em 120 caracteres sem partir um emoji', () => {
      expect(commentPreview('a'.repeat(120))).toBe('a'.repeat(120));
      expect(commentPreview('🎵'.repeat(121))).toBe(`${'🎵'.repeat(119)}…`);
    });
  });

  it('sem agendador nada fica retido', async () => {
    scheduler = false;
    now = NIGHT;

    await delivery.dispatch(batch(), { coalesceKey: 'sched_update_s1' });

    expect(pushed()).toEqual(['u1', 'u2']);
  });

  it('agrupa edições seguidas em um aviso por pessoa, com teto de 30 minutos', async () => {
    const edit = (version: string) =>
      delivery.dispatch(
        batch({ type: 'schedule_updated', recipients: [{ userId: 'u1', dedupeKey: `k-${version}` }] }),
        { coalesceKey: 'sched_update_s1' }
      );

    await edit('v1');
    now = new Date(NOON.getTime() + 3 * 60_000);
    await edit('v2');
    expect(push.sendBatch).not.toHaveBeenCalled();
    expect(job().send_at).toBe(new Date(NOON.getTime() + 8 * 60_000).toISOString());

    now = new Date(NOON.getTime() + 29 * 60_000);
    await edit('v3');
    expect(job().send_at).toBe(new Date(NOON.getTime() + 30 * 60_000).toISOString());

    now = new Date(NOON.getTime() + 30 * 60_000);
    await delivery.runDue();
    expect(pushed()).toEqual(['u1']);
    expect(inbox().map((n) => n.dedupe_key)).toEqual(['k-v3']);
  });

  it('reenvia só quem o provedor mandou tentar de novo, e desiste na quinta vez', async () => {
    answer({ u2: 'retry' });
    await delivery.dispatch(batch());

    expect(job()).toMatchObject({ status: 'pending', attempts: 1 });
    expect(Date.parse(job().send_at) - NOON.getTime()).toBeGreaterThanOrEqual(60_000);

    for (let attempt = 2; attempt <= 5; attempt++) {
      now = new Date(job().send_at);
      await delivery.runDue();
    }

    expect(pushed()).toEqual(['u1', 'u2', 'u2', 'u2', 'u2', 'u2']);
    expect(job().status).toBe('done');
    expect(inbox().map((n) => n.push_status)).toEqual(['sent', 'failed']);
  });

  it('espera o que o provedor pediu quando é mais do que o nosso recuo', async () => {
    push.sendBatch.mockImplementation(async (items: any[], options: any) => {
      options.onRetryAfter(10 * 60_000);
      return new Map(items.map((i) => [i.userId, 'retry']));
    });
    await delivery.dispatch(batch());

    expect(Date.parse(job().send_at) - NOON.getTime()).toBe(10 * 60_000);
  });

  it('falha antes do envio reagenda o job em vez de perder o aviso', async () => {
    let calls = 0;
    const flaky = new NotificationDelivery(
      new NotificationJobRepository(),
      new NotificationRepository(),
      push as any,
      async () => {
        if (calls++ === 0) throw new Error('Firestore indisponível');
        return { allowed };
      },
      { now: () => now, schedulerEnabled: true }
    );

    await flaky.dispatch(batch());
    expect(push.sendBatch).not.toHaveBeenCalled();

    now = new Date(job().send_at);
    await flaky.runDue();
    expect(pushed()).toEqual(['u1', 'u2']);
  });

  it('falha ao buscar os aparelhos, antes do envio, é tentada de novo', async () => {
    push.sendBatch.mockRejectedValueOnce(new Error('consulta de tokens falhou'));

    await delivery.dispatch(batch());
    expect(inbox().map((n) => n.push_status)).toEqual(['pending', 'pending']);

    now = new Date(job().send_at);
    await delivery.runDue();
    expect(inbox().map((n) => n.push_status)).toEqual(['sent', 'sent']);
  });

  it('mudança em cima da hora não espera o agrupamento', async () => {
    await delivery.dispatch(
      batch({ type: 'schedule_updated', moments: [{ date: '2099-12-10', time: '13:00' }] }),
      { coalesceKey: 'sched_update_s1' }
    );

    expect(pushed()).toEqual(['u1', 'u2']);
  });

  it('o horário antigo também torna a mudança urgente no silêncio', async () => {
    now = NIGHT;

    await delivery.dispatch(
      batch({
        type: 'schedule_updated',
        moments: [{ date: '2099-12-11', time: '07:00' }, { date: '2099-12-20', time: '19:00' }],
      })
    );

    expect(pushed()).toEqual(['u1', 'u2']);
  });

  it('quem editou por último não é avisado pelo agrupamento', async () => {
    const edit = (userId: string, actorId: string) =>
      delivery.dispatch(
        batch({ type: 'schedule_updated', actorId, recipients: [{ userId, dedupeKey: `k-${actorId}` }] }),
        { coalesceKey: 'sched_update_s1' }
      );

    await edit('u2', 'u1');
    await edit('u1', 'u2');
    now = new Date(NOON.getTime() + 5 * 60_000);
    await delivery.runDue();

    expect(pushed()).toEqual(['u1']);
  });

  it('o tick passa de uma página de jobs na mesma execução', async () => {
    now = NIGHT;
    for (let i = 0; i < 45; i++) {
      await delivery.dispatch(batch({ recipients: [{ userId: 'u1', dedupeKey: `k${i}` }] }));
    }

    now = new Date(MORNING);

    expect(await delivery.runDue()).toMatchObject({ sent: 45 });
  });

  it('falha no segundo bloco da reserva devolve o primeiro', async () => {
    const repo = new NotificationRepository();
    const items = Array.from({ length: 401 }, (_v, i) => ({
      user_id: `u${i}`,
      ministry_id: 'min-1',
      type: 'announcement' as const,
      resource_id: 'a1',
      title: 't',
      body: 'b',
      dedupe_key: `k${i}`,
    }));
    const ids = await repo.createMany(items);
    const real = vi.mocked(db.runTransaction).getMockImplementation()!;
    vi.mocked(db.runTransaction)
      .mockImplementationOnce(real)
      .mockImplementationOnce(async () => {
        throw new Error('contenção');
      });

    await expect(repo.claimPush(ids)).rejects.toThrow('contenção');

    expect(inbox().every((n) => n.push_status === 'pending')).toBe(true);
  });

  it('dois executores não pegam o mesmo job', async () => {
    const jobs = new NotificationJobRepository();
    await jobs.enqueue('job_x', batch(), { now: NOON, delayMs: 0, coalesce: false });

    const claims = await Promise.all([jobs.claim('job_x', NOON, 60_000), jobs.claim('job_x', NOON, 60_000)]);

    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it('um evento novo durante o envio não é marcado como concluído', async () => {
    const jobs = new NotificationJobRepository();
    await jobs.enqueue('job_x', batch(), { now: NOON, delayMs: 0, coalesce: true });
    const claimed = await jobs.claim('job_x', NOON, 60_000);
    await jobs.enqueue('job_x', batch(), { now: NOON, delayMs: 0, coalesce: true });

    await jobs.settle(claimed!, { status: 'done' });

    expect(job().status).toBe('pending');
  });
});

describe('resolveAudience', () => {
  const schedules = (isVisible: boolean) =>
    ({
      getScheduleById: async (id: string) => {
        if (id !== 's1') throw new AppError(404, 'Escala não encontrada.');
        return {
          isVisible,
          date: '2099-12-20',
          time: '19:00',
          participants: [{ id: 'mem-admin' }, { id: 'u-member' }, { id: 'mem-removed' }],
        };
      },
    }) as any;
  const job = (over: Record<string, unknown> = {}) =>
    ({ ministryId: 'min-1', resourceId: 's1', pushType: 'schedule', ...over }) as any;

  beforeEach(() => {
    const store = fakeFirestore();
    const members = store.docsOf('ministry_members');
    members.set('mem-admin', { ministry_id: 'min-1', user_id: 'u-admin', role: 'admin' });
    members.set('mem-member', { ministry_id: 'min-1', user_id: 'u-member', role: 'member' });
    members.set('mem-removed', { ministry_id: 'min-1', user_id: 'u-gone', role: 'member', status: 'removed' });
    members.set('mem-other', { ministry_id: 'min-2', user_id: 'u-other', role: 'admin' });
    vi.spyOn(db, 'collection').mockImplementationOnce((): any => ({
      where: () => ({
        get: async () => ({
          docs: [...members].filter(([, d]) => d.ministry_id === 'min-1').map(([id, d]) => ({ id, data: () => d })),
        }),
      }),
    }));
    vi.spyOn(db, 'collection').mockImplementationOnce((): any => ({
      doc: () => ({ get: async () => ({ data: () => ({ owner_user_id: 'u-owner' }) }) }),
    }));
  });

  afterEach(() => vi.restoreAllMocks());

  it('comunicado apagado enquanto esperava: ninguém', async () => {
    const announcement = (data: unknown) =>
      vi.mocked(db.collection).mockImplementationOnce((): any => ({ doc: () => ({ get: async () => ({ data: () => data }) }) }));
    const forAnnouncement = () => resolveAudience(job({ pushType: 'announcement', resourceId: 'a1' }), schedules(true));

    announcement(undefined);
    expect((await forAnnouncement()).allowed.size).toBe(0);
  });

  it('limita a quem está ativo no ministério e na escala', async () => {
    const { allowed } = await resolveAudience(job(), schedules(true));

    expect([...allowed].sort()).toEqual(['u-admin', 'u-member']);
  });

  it('escala privada: só admins', async () => {
    expect([...(await resolveAudience(job(), schedules(false))).allowed]).toEqual(['u-admin']);
  });

  it('escala apagada: ninguém', async () => {
    expect((await resolveAudience(job({ resourceId: 'gone' }), schedules(true))).allowed.size).toBe(0);
  });
});

describe('GET /internal/notifications/tick', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('exige o segredo do cron', async () => {
    vi.stubEnv('CRON_SECRET', 'segredo-de-teste');
    const handler = (internalRoutes as any).stack.find((l: any) => l.route?.path === '/notifications/tick').route.stack[0].handle;

    for (const authorization of [undefined, 'Bearer errado']) {
      const next = vi.fn();
      await handler({ headers: { authorization } }, {}, next);
      expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
    }
  });
});
