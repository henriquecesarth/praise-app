import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { notificationPath, UserNotification, withMinistry } from '../notifications';

const source = readFileSync(resolve(__dirname, '../../public/push-sw.js'), 'utf8');

function worker(windows: any[] = []) {
  const handlers: Record<string, (event: any) => void> = {};
  const self = {
    addEventListener: (name: string, handler: (event: any) => void) => { handlers[name] = handler; },
    registration: { showNotification: vi.fn(async () => {}), getNotifications: vi.fn(async (): Promise<any[]> => []) },
    clients: { matchAll: vi.fn(async () => windows), openWindow: vi.fn(async () => {}) },
  };
  new Function('self', source)(self);
  const run = async (name: string, event: object) => {
    let pending: Promise<unknown> = Promise.resolve();
    handlers[name]({ ...event, waitUntil: (p: Promise<unknown>) => { pending = p; } });
    await pending;
  };
  const push = (data: Record<string, string>) => run('push', { data: { json: () => ({ data }) } });
  const shownUrl = () => (self.registration.showNotification.mock.calls.at(-1) as any)[1].data.url as string;
  return { self, run, push, shownUrl };
}

describe('service worker de push', () => {
  it('leva ao mesmo lugar que a lista, com o ministério e o aviso', async () => {
    const cases: Array<[string, string, Record<string, string>]> = [
      ['schedule', 'schedule_updated', {}],
      ['schedule_comment', 'schedule_comment', {}],
      ['schedule_cancelled', 'schedule_cancelled', {}],
      ['study', 'study_published', {}],
      ['announcement', 'announcement', {}],
      ['schedule', 'study_reminder', { songId: 's1', versionId: 'v 2' }],
    ];
    for (const [pushType, listType, extra] of cases) {
      const { push, shownUrl } = worker();
      await push({ type: pushType, ministryId: 'min b', resourceId: 'r1', notificationId: 'n1', ...extra });
      const item = { type: listType, resource_id: 'r1', data: extra } as unknown as UserNotification;
      const expected = new URL(withMinistry(notificationPath(item), 'min b'), 'https://app.test');
      expected.searchParams.set('aviso', 'n1');
      const actual = new URL(shownUrl(), 'https://app.test');
      expect(actual.pathname).toBe(expected.pathname);
      expect(Object.fromEntries(actual.searchParams)).toEqual(Object.fromEntries(expected.searchParams));
    }
  });

  it('nada na mensagem leva para fora do site', async () => {
    const { push, shownUrl } = worker();
    await push({ type: 'schedule', resourceId: '//evil.test', songId: '' });
    expect(shownUrl()).toBe('/escalas/%2F%2Fevil.test');
  });

  describe('comentários de uma escala', () => {
    const comment = (body: string, sentAt: string) => ({
      type: 'schedule_comment', resourceId: 'r1', tag: 'schedule_comment:r1',
      title: 'Ana · Escala de 20/12/2026', body, sentAt,
    });

    it('substituem a mesma notificação, tocando de novo', async () => {
      const { self, push } = worker();
      await push(comment('Chego às 18h', '1000'));
      expect(self.registration.showNotification).toHaveBeenCalledWith(
        'Ana · Escala de 20/12/2026',
        expect.objectContaining({ body: 'Chego às 18h', tag: 'schedule_comment:r1', renotify: true }),
      );
    });

    it('um mais antigo, que chegou depois, não cobre o mais novo', async () => {
      const { self, push } = worker();
      self.registration.getNotifications.mockResolvedValue([
        { title: 'Bia · Escala de 20/12/2026', body: 'mais novo', data: { url: '/escalas/r1', sentAt: 2000 } },
      ]);
      await push(comment('mais antigo', '1000'));
      expect(self.registration.showNotification).toHaveBeenCalledWith(
        'Bia · Escala de 20/12/2026',
        expect.objectContaining({ body: 'mais novo' }),
      );
    });
  });

  it('mensagem ilegível ainda mostra um aviso', async () => {
    const { self, run } = worker();
    await run('push', { data: { json: () => { throw new Error('lixo'); } } });
    expect(self.registration.showNotification).toHaveBeenCalledWith('LouvAIO', expect.objectContaining({ data: { url: '/' } }));
  });

  it('o toque usa a janela aberta, sem recarregar; sem janela, abre uma', async () => {
    const open = { focused: false, postMessage: vi.fn(), focus: vi.fn(async () => {}) };
    const click = { notification: { close: vi.fn(), data: { url: '/escalas/r1' } } };

    const withWindow = worker([open]);
    await withWindow.run('notificationclick', click);
    expect(open.postMessage).toHaveBeenCalledWith({ type: 'louvaio:open', url: '/escalas/r1' });
    expect(withWindow.self.clients.openWindow).not.toHaveBeenCalled();

    const closed = worker();
    await closed.run('notificationclick', click);
    expect(closed.self.clients.openWindow).toHaveBeenCalledWith('/escalas/r1');
  });
});
