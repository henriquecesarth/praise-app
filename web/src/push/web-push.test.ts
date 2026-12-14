import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  registerPushDevice: vi.fn(),
  unregisterPushDevice: vi.fn(),
  getToken: vi.fn(),
}));

vi.mock('../api', async (original) => ({
  // The real error class, so the status check is tested against the shape production throws.
  ApiError: (await original<typeof import('../api')>()).ApiError,
  api: { registerPushDevice: mocks.registerPushDevice, unregisterPushDevice: mocks.unregisterPushDevice },
}));
vi.mock('firebase/app', () => ({ initializeApp: () => ({}), getApps: () => [] }));
vi.mock('firebase/messaging', () => ({ getMessaging: () => ({}), getToken: mocks.getToken }));

import { ApiError } from '../api';
import { disableWebPush, enableWebPush, syncWebPush, webPushState } from './web-push';

const unsubscribe = vi.fn();
const close = vi.fn();
const registration = {
  waiting: null as unknown,
  pushManager: { getSubscription: async () => ({ unsubscribe }) },
  getNotifications: async () => [{ close }],
};
const notification = { permission: 'default', requestPermission: vi.fn() };

const allow = () => notification.requestPermission.mockImplementation(async () => {
  notification.permission = 'granted';
  return 'granted';
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  for (const name of ['API_KEY', 'PROJECT_ID', 'MESSAGING_SENDER_ID', 'APP_ID', 'VAPID_KEY']) {
    vi.stubEnv(`VITE_FIREBASE_${name}`, `test-${name}`);
  }
  notification.permission = 'default';
  registration.waiting = null;
  vi.stubGlobal('Notification', notification);
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => registration, ready: Promise.resolve(registration) },
  });
  mocks.getToken.mockResolvedValue('token-1-abcdefgh');
  mocks.registerPushDevice.mockResolvedValue(undefined);
  mocks.unregisterPushDevice.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
});

describe('Web Push', () => {
  it('só pede permissão quando mandam ativar, e registra o token como web', async () => {
    expect(webPushState('u1')).toBe('off');
    await syncWebPush('u1');
    expect(notification.requestPermission).not.toHaveBeenCalled();
    expect(mocks.registerPushDevice).not.toHaveBeenCalled();

    allow();
    expect(await enableWebPush('u1')).toBe('on');
    expect(mocks.registerPushDevice).toHaveBeenCalledWith('token-1-abcdefgh');
    expect(webPushState('u1')).toBe('on');
    expect(webPushState('outra-conta')).toBe('off');
  });

  it('recusado pelo navegador não registra nada', async () => {
    notification.requestPermission.mockResolvedValue('denied');
    expect(await enableWebPush('u1')).toBe('blocked');
    expect(mocks.getToken).not.toHaveBeenCalled();
  });

  it('com uma versão nova do app esperando, pede para atualizar antes', async () => {
    allow();
    registration.waiting = {};

    expect(await enableWebPush('u1')).toBe('update-needed');
    expect(mocks.registerPushDevice).not.toHaveBeenCalled();
  });

  it('sem configuração do Firebase a opção não existe', () => {
    vi.stubEnv('VITE_FIREBASE_VAPID_KEY', '');
    expect(webPushState('u1')).toBe('unavailable');
  });

  it('ao sair, remove o token no servidor e a inscrição do navegador', async () => {
    allow();
    await enableWebPush('u1');

    await disableWebPush();

    expect(mocks.unregisterPushDevice).toHaveBeenCalledWith('token-1-abcdefgh');
    expect(unsubscribe).toHaveBeenCalled();
    // As notificações já exibidas trazem texto de comentário.
    expect(close).toHaveBeenCalled();
    expect(webPushState('u1')).toBe('off');
  });

  it('mesmo sem servidor, a inscrição local é removida', async () => {
    allow();
    await enableWebPush('u1');
    mocks.unregisterPushDevice.mockRejectedValue(new Error('offline'));

    await disableWebPush();

    expect(unsubscribe).toHaveBeenCalled();
  });

  it('sair sem registro local ainda cancela a inscrição', async () => {
    await disableWebPush();

    expect(unsubscribe).toHaveBeenCalled();
    expect(mocks.unregisterPushDevice).not.toHaveBeenCalled();
  });

  it('sessão encerrada em outra aba enquanto o navegador pergunta: nada é registrado', async () => {
    localStorage.setItem('praise_auth_token', 'sessao-a');
    notification.requestPermission.mockImplementation(async () => {
      localStorage.setItem('praise_auth_token', 'sessao-b');
      notification.permission = 'granted';
      return 'granted';
    });

    expect(await enableWebPush('u1')).toBe('failed');
    expect(mocks.registerPushDevice).not.toHaveBeenCalled();
  });

  it('outra conta no mesmo navegador não herda os avisos', async () => {
    allow();
    await enableWebPush('u1');
    mocks.registerPushDevice.mockClear();

    await syncWebPush('u2');

    expect(unsubscribe).toHaveBeenCalled();
    expect(mocks.registerPushDevice).not.toHaveBeenCalled();
  });

  it('sair enquanto ativa não deixa o navegador inscrito', async () => {
    allow();
    mocks.getToken.mockImplementation(async () => {
      await disableWebPush();
      return 'token-1-abcdefgh';
    });

    expect(await enableWebPush('u1')).toBe('failed');
    expect(mocks.registerPushDevice).not.toHaveBeenCalled();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('token de outra conta é trocado por um novo', async () => {
    allow();
    mocks.registerPushDevice.mockRejectedValueOnce(new ApiError('conflito', 409));
    mocks.getToken.mockResolvedValueOnce('token-velho-abc').mockResolvedValue('token-novo-abcd');

    expect(await enableWebPush('u2')).toBe('on');
    expect(mocks.registerPushDevice).toHaveBeenLastCalledWith('token-novo-abcd');
  });

  it('a cada visita renova o registro e descarta o token antigo', async () => {
    allow();
    await enableWebPush('u1');
    mocks.getToken.mockResolvedValue('token-2-abcdefgh');

    await syncWebPush('u1');

    expect(mocks.registerPushDevice).toHaveBeenLastCalledWith('token-2-abcdefgh');
    expect(mocks.unregisterPushDevice).toHaveBeenCalledWith('token-1-abcdefgh');
  });
});
