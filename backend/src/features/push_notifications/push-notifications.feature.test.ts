import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import crypto from 'crypto';
import { PushDeviceRepository } from '../../repositories/PushDeviceRepository';
import { PushDeviceController } from './push-device.controller';
import { PushNotificationService } from './push-notification.service';
import { PushDeviceRecord, RegisterPushDeviceInput } from './push-notifications.types';
import { AppError } from '../../middleware/error-handler';

describe('Push Notifications Backend Feature Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('1. PushDeviceRepository Unit & Security Logic', () => {
    let repo: PushDeviceRepository;

    beforeEach(() => {
      repo = new PushDeviceRepository();
    });

    it('generates deterministic device document ID from FCM token SHA-256', () => {
      const token = 'test-fcm-token-1234567890abcdef';
      const expectedHash = crypto.createHash('sha256').update(token).digest('hex');
      const docId = PushDeviceRepository.generateDeviceId(token);
      expect(docId).toBe(`dev_${expectedHash}`);
      expect(PushDeviceRepository.generateDeviceId(token)).toBe(docId);
    });

    it('redacts tokens safely for logs without leaking secret values', () => {
      expect(PushDeviceRepository.redactToken('')).toBe('***');
      expect(PushDeviceRepository.redactToken('short')).toBe('***');
      expect(PushDeviceRepository.redactToken('fcm_token_abcdef123456')).toBe('fcm_to...3456');
    });

    it('upsertDevice creates a new record when token does not exist', async () => {
      const mockSet = vi.fn().mockResolvedValue(undefined);
      const mockGet = vi.fn().mockResolvedValue({
        exists: false,
        data: () => undefined,
      });

      const mockDoc = vi.fn().mockReturnValue({
        get: mockGet,
        set: mockSet,
      });

      (repo as any).collection = {
        doc: mockDoc,
      };

      const input: RegisterPushDeviceInput = {
        fcm_token: 'valid-fcm-token-alpha',
        platform: 'android',
        app_version: '1.1.0',
        device_model: 'Lenovo TB-X606F',
      };

      const result = await repo.upsertDevice('user-1', input);

      expect(result.user_id).toBe('user-1');
      expect(result.fcm_token).toBe('valid-fcm-token-alpha');
      expect(result.platform).toBe('android');
      expect(result.app_version).toBe('1.1.0');
      expect(mockSet).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: 'user-1',
          platform: 'android',
        })
      );
    });

    it('upsertDevice rejects cross-user token registration with 409 PUSH_TOKEN_CONFLICT', async () => {
      const existingData: PushDeviceRecord = {
        id: 'dev_123',
        user_id: 'user-original-owner',
        fcm_token: 'shared-fcm-token',
        platform: 'android',
        created_at: '2026-09-01T10:00:00Z',
        updated_at: '2026-09-01T10:00:00Z',
        last_seen_at: '2026-09-01T10:00:00Z',
      };

      const mockSet = vi.fn();
      const mockGet = vi.fn().mockResolvedValue({
        exists: true,
        data: () => existingData,
      });

      (repo as any).collection = {
        doc: vi.fn().mockReturnValue({
          get: mockGet,
          set: mockSet,
        }),
      };

      await expect(
        repo.upsertDevice('user-attacker', {
          fcm_token: 'shared-fcm-token',
          platform: 'android',
        })
      ).rejects.toMatchObject({
        statusCode: 409,
        details: 'PUSH_TOKEN_CONFLICT',
      });

      expect(mockSet).not.toHaveBeenCalled();
    });

    it('upsertDevice updates last_seen_at and metadata when token is re-registered by same user', async () => {
      const existingData: PushDeviceRecord = {
        id: 'dev_123',
        user_id: 'user-owner',
        fcm_token: 'my-fcm-token',
        platform: 'android',
        created_at: '2026-08-01T10:00:00Z',
        updated_at: '2026-08-01T10:00:00Z',
        last_seen_at: '2026-08-01T10:00:00Z',
      };

      const mockSet = vi.fn().mockResolvedValue(undefined);
      const mockGet = vi.fn().mockResolvedValue({
        exists: true,
        data: () => existingData,
      });

      (repo as any).collection = {
        doc: vi.fn().mockReturnValue({
          get: mockGet,
          set: mockSet,
        }),
      };

      const result = await repo.upsertDevice('user-owner', {
        fcm_token: 'my-fcm-token',
        platform: 'android',
        app_version: '1.2.0',
      });

      expect(result.user_id).toBe('user-owner');
      expect(result.created_at).toBe('2026-08-01T10:00:00Z');
      expect(mockSet).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: 'user-owner',
          app_version: '1.2.0',
        }),
        { merge: true }
      );
    });

    it('keeps chat_messages only while the app registering says it has it', async () => {
      const stored = { user_id: 'user-owner', fcm_token: 'my-fcm-token', platform: 'android', chat_messages: true };
      (repo as any).collection = {
        doc: vi.fn().mockReturnValue({
          get: vi.fn().mockResolvedValue({ exists: true, data: () => stored }),
          set: vi.fn().mockResolvedValue(undefined),
        }),
      };
      const register = (extra: Partial<RegisterPushDeviceInput>) =>
        repo.upsertDevice('user-owner', { fcm_token: 'my-fcm-token', platform: 'android', ...extra });

      expect((await register({ chat_messages: true })).chat_messages).toBe(true);
      // An older app on the same token cannot build the conversation notification.
      expect((await register({})).chat_messages).toBe(false);
    });

    it('deleteDeviceByToken returns false when document does not exist', async () => {
      (repo as any).collection = {
        doc: vi.fn().mockReturnValue({
          get: vi.fn().mockResolvedValue({ exists: false }),
        }),
      };

      const deleted = await repo.deleteDeviceByToken('user-1', 'non-existent-token');
      expect(deleted).toBe(false);
    });

    it('deleteDeviceByToken prevents cross-user deletion (fails closed)', async () => {
      const mockDelete = vi.fn();
      (repo as any).collection = {
        doc: vi.fn().mockReturnValue({
          get: vi.fn().mockResolvedValue({
            exists: true,
            data: () => ({ user_id: 'victim-user', fcm_token: 'victim-token' }),
          }),
          delete: mockDelete,
        }),
      };

      const deleted = await repo.deleteDeviceByToken('attacker-user', 'victim-token');
      expect(deleted).toBe(false);
      expect(mockDelete).not.toHaveBeenCalled();
    });

    it('deleteDeviceByToken succeeds when token belongs to authenticated user', async () => {
      const mockDelete = vi.fn().mockResolvedValue(undefined);
      (repo as any).collection = {
        doc: vi.fn().mockReturnValue({
          get: vi.fn().mockResolvedValue({
            exists: true,
            data: () => ({ user_id: 'user-1', fcm_token: 'user-token' }),
          }),
          delete: mockDelete,
        }),
      };

      const deleted = await repo.deleteDeviceByToken('user-1', 'user-token');
      expect(deleted).toBe(true);
      expect(mockDelete).toHaveBeenCalled();
    });

    it('getDevicesByUserId queries push_devices filtered by user_id and can filter active lease', async () => {
      const now = new Date('2026-09-30T12:00:00Z');
      const mockDocs = [
        {
          data: () => ({
            id: 'd1',
            user_id: 'user-1',
            fcm_token: 't1',
            last_seen_at: '2026-09-29T12:00:00Z',
          }),
        },
        {
          data: () => ({
            id: 'd2',
            user_id: 'user-1',
            fcm_token: 't2',
            last_seen_at: '2026-06-01T12:00:00Z', // stale (> 60 days)
          }),
        },
      ];

      (repo as any).collection = {
        where: vi.fn().mockReturnValue({
          get: vi.fn().mockResolvedValue({ docs: mockDocs }),
        }),
      };

      const allDevices = await repo.getDevicesByUserId('user-1');
      expect(allDevices).toHaveLength(2);

      const activeDevices = await repo.getDevicesByUserId('user-1', { onlyActive: true, now });
      expect(activeDevices).toHaveLength(1);
      expect(activeDevices[0].fcm_token).toBe('t1');
    });
  });

  describe('2. PushDeviceController & Endpoint Security', () => {
    let controller: PushDeviceController;
    let mockRepo: PushDeviceRepository;

    beforeEach(() => {
      mockRepo = new PushDeviceRepository();
      controller = new PushDeviceController(mockRepo);
    });

    it('registerDevice rejects unauthenticated requests with 401', async () => {
      const req: any = { user: undefined, body: {} };
      const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      await controller.registerDevice(req, res, next);

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({ statusCode: 401, message: 'Autenticação necessária.' })
      );
    });

    it('registerDevice derives user ID strictly from authenticated context, ignoring body overrides', async () => {
      const req: any = {
        user: { id: 'auth-user-id' },
        body: {
          user_id: 'attacker-injected-id',
          fcm_token: 'my-fcm-token',
          platform: 'android',
        },
      };
      const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      const upsertSpy = vi.spyOn(mockRepo, 'upsertDevice').mockResolvedValue({
        id: 'dev_mock_id',
        user_id: 'auth-user-id',
        fcm_token: 'my-fcm-token',
        platform: 'android',
        created_at: '2026-09-30T10:00:00Z',
        updated_at: '2026-09-30T10:00:00Z',
        last_seen_at: '2026-09-30T10:00:00Z',
      });

      await controller.registerDevice(req, res, next);

      expect(upsertSpy).toHaveBeenCalledWith('auth-user-id', req.body);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          device: expect.objectContaining({ id: 'dev_mock_id' }),
        })
      );
    });

    it('unregisterDevice rejects missing body token with 400', async () => {
      const req: any = {
        user: { id: 'auth-user-id' },
        params: {},
        body: {},
      };
      const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      await controller.unregisterDevice(req, res, next);

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({ statusCode: 400, message: 'Token FCM não informado.' })
      );
    });

    it('unregisterDevice returns 404 when device not found or belongs to another user', async () => {
      const req: any = {
        user: { id: 'auth-user-id' },
        body: { fcm_token: 'victim-token' },
      };
      const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      vi.spyOn(mockRepo, 'deleteDeviceByToken').mockResolvedValue(false);

      await controller.unregisterDevice(req, res, next);

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 404,
          message: 'Dispositivo não encontrado ou não pertence ao usuário.',
        })
      );
    });

    it('unregisterDevice unregisters successfully via body token (fcmToken or fcm_token)', async () => {
      const req: any = {
        user: { id: 'auth-user-id' },
        body: { fcmToken: 'my-token' },
      };
      const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() };
      const next = vi.fn();

      const deleteSpy = vi.spyOn(mockRepo, 'deleteDeviceByToken').mockResolvedValue(true);

      await controller.unregisterDevice(req, res, next);

      expect(deleteSpy).toHaveBeenCalledWith('auth-user-id', 'my-token');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, message: 'Dispositivo desvinculado com sucesso.' })
      );
    });
  });

  describe('3. PushNotificationService batch sends and dead token pruning', () => {
    let service: PushNotificationService;
    let mockRepo: PushDeviceRepository;
    let mockMessaging: any;

    const device = (id: string, userId = 'user-1'): PushDeviceRecord => ({
      id,
      user_id: userId,
      fcm_token: `token-${id}`,
      platform: 'android',
      created_at: '',
      updated_at: '',
      last_seen_at: new Date().toISOString(),
    });
    const item = (userId: string, tag?: string) => ({
      userId,
      tag,
      payload: { title: 'Alerta', body: 'Teste', data: { type: 'schedule' as const, notificationId: `n-${userId}` } },
    });
    const withDevices = (devices: PushDeviceRecord[]) =>
      vi.spyOn(mockRepo, 'getDevicesByUserIds').mockResolvedValue(devices);
    const answers = (...codes: Array<string | null>) =>
      mockMessaging.sendEach.mockResolvedValue({
        responses: codes.map((code) => (code ? { success: false, error: { code } } : { success: true })),
      });

    beforeEach(() => {
      mockRepo = new PushDeviceRepository();
      mockMessaging = { sendEach: vi.fn() };
      service = new PushNotificationService(mockRepo, mockMessaging);
    });

    it('does not call the provider for people without devices', async () => {
      withDevices([]);

      expect(await service.sendBatch([item('user-1')])).toEqual(new Map([['user-1', 'no_device']]));
      expect(mockMessaging.sendEach).not.toHaveBeenCalled();
    });

    it('sends each person their own message on every device', async () => {
      withDevices([device('phone'), device('tablet'), device('other', 'user-2')]);
      answers(null, null, null);

      await service.sendBatch([item('user-1', 'tag-1'), item('user-2')]);

      const messages = mockMessaging.sendEach.mock.calls[0][0];
      expect(messages.map((m: any) => [m.token, m.data.notificationId])).toEqual([
        ['token-phone', 'n-user-1'],
        ['token-tablet', 'n-user-1'],
        ['token-other', 'n-user-2'],
      ]);
      expect(messages[0].android).toEqual({ notification: { tag: 'tag-1' } });
      expect(messages[2]).not.toHaveProperty('android');
    });

    it('sends a browser the text as data only, so only its service worker shows it', async () => {
      withDevices([{ ...device('browser'), platform: 'web' }, device('phone')]);
      answers(null, null);

      await service.sendBatch([item('user-1', 'tag-1')]);

      const [web, android] = mockMessaging.sendEach.mock.calls[0][0];
      expect(web).toEqual({
        token: 'token-browser',
        data: { type: 'schedule', notificationId: 'n-user-1', title: 'Alerta', body: 'Teste', tag: 'tag-1' },
      });
      expect(android.notification).toEqual({ title: 'Alerta', body: 'Teste' });
    });

    it('sends a conversation message as data to the app that builds it, and private to the others', async () => {
      withDevices([
        { ...device('new-app'), chat_messages: true },
        device('old-app'),
        { ...device('browser'), platform: 'web' },
      ]);
      answers(null, null, null);
      const chat = { sender: 'Ana', conversation: 'Escala de 20/12/2026', sentAt: '1' };

      await service.sendBatch([{ ...item('user-1', 'schedule_comment:s1'), chat }]);

      const [fresh, old, web] = mockMessaging.sendEach.mock.calls[0][0];
      const own = {
        type: 'schedule', notificationId: 'n-user-1', title: 'Alerta', body: 'Teste', tag: 'schedule_comment:s1', ...chat,
      };
      // No `notification` block, or Android would draw its own instead of calling the app.
      expect(fresh).toEqual({ token: 'token-new-app', data: { ...own, format: 'chat' }, android: { priority: 'high' } });
      expect(old.notification).toEqual({ title: 'Alerta', body: 'Teste' });
      expect(old.android).toEqual({ notification: { tag: 'schedule_comment:s1', visibility: 'private' } });
      expect(web).toEqual({ token: 'token-browser', data: own });
    });

    it('splits sends above the 500 message limit', async () => {
      withDevices(Array.from({ length: 505 }, (_v, i) => device(`d${i}`)));
      mockMessaging.sendEach.mockImplementation(async (messages: any[]) => ({
        responses: messages.map(() => ({ success: true })),
      }));

      await service.sendBatch([item('user-1')]);

      expect(mockMessaging.sendEach.mock.calls.map((call: any[]) => call[0].length)).toEqual([500, 5]);
    });

    it('removes only tokens the provider reports as gone', async () => {
      withDevices([device('gone'), device('bad-payload'), device('busy')]);
      const remove = vi.spyOn(mockRepo, 'deleteDeviceById').mockResolvedValue(undefined);
      answers(
        'messaging/registration-token-not-registered',
        'messaging/invalid-argument',
        'messaging/server-unavailable'
      );

      await service.sendBatch([item('user-1')]);

      expect(remove.mock.calls).toEqual([['gone']]);
    });

    it('asks for a retry only when no device of the person got it', async () => {
      withDevices([device('a'), device('b'), device('c', 'user-2'), device('d', 'user-3')]);
      answers(null, 'messaging/message-rate-exceeded', 'messaging/message-rate-exceeded', 'messaging/invalid-argument');

      const outcomes = await service.sendBatch([item('user-1'), item('user-2'), item('user-3')]);

      expect([...outcomes]).toEqual([['user-1', 'sent'], ['user-2', 'retry'], ['user-3', 'failed']]);
    });

    it.each([
      ['seconds', '120', 120_000],
      ['an HTTP date', 'Mon, 14 Dec 2026 12:05:00 GMT', 300_000],
      ['more than the cap', '86400', 3_600_000],
    ])('passes on the Retry-After of a 429 given as %s', async (_label, header, expected) => {
      withDevices([device('a')]);
      mockMessaging.sendEach.mockResolvedValue({
        responses: [{
          success: false,
          error: { code: 'messaging/message-rate-exceeded', httpResponse: { headers: { 'retry-after': header } } },
        }],
      });
      const onRetryAfter = vi.fn();

      await service.sendBatch([item('user-1')], { now: new Date('2026-12-14T12:00:00.000Z'), onRetryAfter });

      expect(onRetryAfter.mock.calls).toEqual([[expected]]);
    });

    it('ignores an unusable Retry-After and the one of a final error', async () => {
      withDevices([device('a'), device('b', 'user-2')]);
      mockMessaging.sendEach.mockResolvedValue({
        responses: [
          { success: false, error: { code: 'messaging/message-rate-exceeded', httpResponse: { headers: { 'retry-after': 'soon' } } } },
          { success: false, error: { code: 'messaging/invalid-argument', httpResponse: { headers: { 'retry-after': '60' } } } },
        ],
      });
      const onRetryAfter = vi.fn();

      await service.sendBatch([item('user-1'), item('user-2')], { onRetryAfter });

      expect(onRetryAfter).not.toHaveBeenCalled();
    });

    it('treats an unexplained client exception as final and keeps the registrations', async () => {
      withDevices([device('a')]);
      const remove = vi.spyOn(mockRepo, 'deleteDeviceById');
      mockMessaging.sendEach.mockRejectedValue(new Error('socket hang up'));

      expect(await service.sendBatch([item('user-1')])).toEqual(new Map([['user-1', 'failed']]));
      expect(remove).not.toHaveBeenCalled();
    });
  });

  describe('4. Concurrent Token Registration Transaction Safety (M02)', () => {
    it('serializes concurrent same-token upsertDevice calls across users via Firestore transaction and allows only one winner', async () => {
      const store = new Map<string, PushDeviceRecord>();
      let txChain = Promise.resolve();

      const mockFirestore = {
        runTransaction: vi.fn(async <T>(fn: (tx: FirebaseFirestore.Transaction) => Promise<T>): Promise<T> => {
          const prev = txChain;
          let release!: () => void;
          txChain = new Promise<void>((resolve) => {
            release = resolve;
          });
          await prev;
          try {
            const tx = {
              get: vi.fn(async (ref: { id: string }) => {
                await new Promise((r) => setTimeout(r, 15));
                const existing = store.get(ref.id);
                return existing
                  ? { exists: true, data: () => ({ ...existing }) }
                  : { exists: false, data: () => undefined };
              }),
              set: vi.fn((ref: { id: string }, data: PushDeviceRecord, opts?: { merge?: boolean }) => {
                const current = store.get(ref.id);
                store.set(ref.id, opts?.merge && current ? { ...current, ...data } : { ...data });
              }),
            } as unknown as FirebaseFirestore.Transaction;
            return await fn(tx);
          } finally {
            release();
          }
        }),
      };

      const repo = new PushDeviceRepository();
      (repo as any).collection = {
        firestore: mockFirestore,
        doc: (id: string) => ({ id }),
      };

      const sharedToken = 'fcm-shared-race-token-123456';
      const [userAResult, userBResult] = await Promise.allSettled([
        repo.upsertDevice('user-a', { fcm_token: sharedToken, platform: 'android' }),
        repo.upsertDevice('user-b', { fcm_token: sharedToken, platform: 'ios' }),
      ]);

      expect(mockFirestore.runTransaction).toHaveBeenCalledTimes(2);
      const fulfilled = [userAResult, userBResult].filter((r) => r.status === 'fulfilled');
      const rejected = [userAResult, userBResult].filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected'
      );

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0].reason as any).statusCode).toBe(409);
      expect((rejected[0].reason as any).details).toBe('PUSH_TOKEN_CONFLICT');
    });
  });
});
