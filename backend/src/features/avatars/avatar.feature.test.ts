import http from 'http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../../app';
import { db } from '../../lib/firebase';
import { AccountDeletionRepository } from '../../repositories/AccountDeletionRepository';
import { MinistryRepository } from '../../repositories/MinistryRepository';
import { ProfileRepository } from '../../repositories/ProfileRepository';
import { UserRepository } from '../../repositories/UserRepository';
import { AccountDeletionService } from '../account_deletion/account-deletion.service';
import { AuthService } from '../auth/auth.service';
import { AVATAR_MAX_BYTES, sanitizeAvatarJpeg } from './avatar-jpeg';
import { createAvatarStorage, MemoryAvatarStorage, R2AvatarStorage } from './avatar-storage';
import { AvatarService } from './avatar.service';

// The routes use this instead of whatever AVATAR_* a local .env might hold.
const routeStorage = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock('./avatar-storage', async (original) => ({
  ...(await original<typeof import('./avatar-storage')>()),
  getAvatarStorage: () => routeStorage.current,
}));

const segment = (marker: number, payload: number[]) => [0xff, marker, 0, payload.length + 2, ...payload];
const frame = (width: number, height: number, type = 0xc0) =>
  segment(type, [8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0]);
const SCAN = [...segment(0xda, [1, 1, 0, 0, 63, 0]), 0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56];

function jpeg(options: { width?: number; height?: number; extra?: number[]; trailer?: number[] } = {}) {
  const { width = 64, height = width, extra = [], trailer = [] } = options;
  return Buffer.from([0xff, 0xd8, ...extra, ...segment(0xdb, [0, 1]), ...frame(width, height), ...SCAN, 0xff, 0xd9, ...trailer]);
}

const progressive = (scans: number) =>
  Buffer.from([
    0xff, 0xd8, ...segment(0xdb, [0, 1]), ...frame(64, 64, 0xc2),
    ...Array.from({ length: scans }, () => [...segment(0xc4, [0, 1]), ...SCAN]).flat(),
    0xff, 0xd9,
  ]);

const EXIF = segment(0xe1, [...Buffer.from('Exif-GPS-position')]);
const COMMENT = segment(0xfe, [...Buffer.from('secret comment')]);

afterEach(() => vi.restoreAllMocks());

describe('avatar JPEG', () => {
  it('drops EXIF, comments and anything after the end of the picture', () => {
    const clean = sanitizeAvatarJpeg(jpeg({ extra: [...EXIF, ...COMMENT], trailer: [...Buffer.from('hidden')] }));

    expect(clean.equals(jpeg())).toBe(true);
    for (const leaked of ['Exif', 'secret', 'hidden']) expect(clean.includes(leaked)).toBe(false);
  });

  it('keeps every scan of a progressive picture', () => {
    expect(sanitizeAvatarJpeg(progressive(10)).equals(progressive(10))).toBe(true);
  });

  it.each([
    ['not a JPEG', Buffer.from('<svg onload=alert(1)>')],
    ['PNG', Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])],
    ['too wide', jpeg({ width: 513 })],
    ['not square', jpeg({ width: 64, height: 32 })],
    ['zero sized', jpeg({ width: 0 })],
    ['truncated', jpeg().subarray(0, 20)],
    ['without a picture', Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
    ['with a segment past the end', Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0xff, 0xff, 0x00])],
    ['too large', jpeg({ trailer: new Array(AVATAR_MAX_BYTES).fill(0) })],
    ['made of endless scans', progressive(33)],
  ])('rejects a file that is %s', (_label, bytes) => {
    expect(() => sanitizeAvatarJpeg(bytes as Buffer)).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});

describe('avatar storage configuration', () => {
  const r2 = {
    AVATAR_R2_ACCOUNT_ID: 'a'.repeat(32),
    AVATAR_R2_BUCKET: 'louvaio-profile-photos-staging',
    AVATAR_R2_ACCESS_KEY_ID: 'photo-key',
    AVATAR_R2_SECRET_ACCESS_KEY: 'photo-secret',
  };

  it('is off without configuration and accepts a complete one', () => {
    expect(createAvatarStorage({})).toBeUndefined();
    expect(createAvatarStorage(r2)).toBeInstanceOf(R2AvatarStorage);
  });

  it.each([
    ['partial', { AVATAR_R2_BUCKET: r2.AVATAR_R2_BUCKET }],
    ['the audio bucket', { ...r2, AVATAR_R2_BUCKET: 'louvaio-ministry-audio-dev' }],
    ['the audio credential', { ...r2, MINISTRY_AUDIO_R2_DEV_ACCESS_KEY_ID: 'photo-key' }],
  ])('refuses %s configuration', (_label, env) => {
    expect(() => createAvatarStorage(env)).toThrow(/AVATAR_R2/);
  });

  it('keeps the in-memory storage to local emulators', () => {
    const memory = { AVATAR_STORAGE_MEMORY: '1', LOUVAIO_LOCAL_EMULATORS: '1' };
    expect(createAvatarStorage(memory)).toBeInstanceOf(MemoryAvatarStorage);
    expect(createAvatarStorage({ ...memory, VERCEL: '1' })).toBeUndefined();
  });

  it('builds the object key from the account id, never a path', async () => {
    const send = vi.fn().mockResolvedValue({});
    await new R2AvatarStorage('bucket', { send } as any).delete('../x');
    expect(send.mock.calls[0]![0].input).toEqual({ Bucket: 'bucket', Key: 'avatars/..%2Fx.jpg' });
  });
});

/** Profile data for the service, held in memory. */
function profiles(members: Record<string, string> = {}) {
  const versions = new Map<string, string>();
  const stored = new Set<string>();
  const repository = {
    ensureProfile: async () => {},
    setAvatarStored: async (userId: string, value: boolean) => {
      if (value) stored.add(userId);
      else stored.delete(userId);
      return true;
    },
    getAvatarVersion: async (userId: string) => versions.get(userId),
    setAvatarVersion: async (userId: string, version: string | null) => {
      if (version) versions.set(userId, version);
      else versions.delete(userId);
      return true;
    },
    findMemberUserId: async (ministryId: string, memberId: string) => members[`${ministryId}/${memberId}`],
  };
  return { repository: repository as unknown as ProfileRepository, versions, stored };
}

const alive = { isDeletionPending: async () => false };

describe('avatar service', () => {
  it('stores the cleaned picture, serves it and removes it', async () => {
    const storage = new MemoryAvatarStorage();
    const state = profiles();
    const service = new AvatarService(() => storage, state.repository, alive);

    const { avatar_version } = await service.save('u1', jpeg({ extra: EXIF }));
    const served = await service.read('u1');

    expect(served.body!.equals(jpeg())).toBe(true);
    expect(served.etag).toBe(`"${avatar_version}"`);
    expect(state.stored.has('u1')).toBe(true);

    await service.remove('u1');
    await expect(service.read('u1', served.etag)).rejects.toMatchObject({ statusCode: 404 });
    await expect(storage.get('u1')).resolves.toBeNull();
    expect(state.stored.has('u1')).toBe(false);
  });

  it('records that an object may exist before writing it, and keeps the record if deleting fails', async () => {
    const storage = new MemoryAvatarStorage();
    const state = profiles();
    const service = new AvatarService(() => storage, state.repository, alive);
    vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('R2 down'));

    await expect(service.save('u1', jpeg())).rejects.toThrow('R2 down');
    expect(state.stored.has('u1')).toBe(true);

    vi.spyOn(storage, 'delete').mockRejectedValueOnce(new Error('R2 down'));
    await expect(service.remove('u1')).rejects.toThrow('R2 down');
    expect(state.stored.has('u1')).toBe(true);
  });

  it('writes nothing for an invalid file or without storage', async () => {
    const storage = new MemoryAvatarStorage();
    const put = vi.spyOn(storage, 'put');
    const { repository, stored } = profiles();

    await expect(new AvatarService(() => storage, repository, alive).save('u1', {})).rejects.toMatchObject({ statusCode: 400 });
    await expect(new AvatarService(() => undefined, repository, alive).save('u1', jpeg())).rejects.toMatchObject({ statusCode: 503 });
    expect(put).not.toHaveBeenCalled();
    expect(stored.size).toBe(0);
  });

  it.each([
    ['the account is being deleted', { isDeletionPending: async () => true }, true],
    ['the profile vanished meanwhile', alive, false],
  ])('leaves no photo behind when %s', async (_label, deletions, saved) => {
    const storage = new MemoryAvatarStorage();
    const { repository } = profiles();
    repository.setAvatarVersion = async () => saved;

    await expect(new AvatarService(() => storage, repository, deletions).save('u1', jpeg())).rejects.toMatchObject({ statusCode: 404 });
    await expect(storage.get('u1')).resolves.toBeNull();
  });
});

describe('avatar routes', () => {
  let server: http.Server;
  let base: string;
  let state = profiles();

  beforeAll(() => {
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });
  beforeEach(() => {
    routeStorage.current = new MemoryAvatarStorage();
    state = profiles({ 'min/m2': 'u2' });
    vi.spyOn(UserRepository.prototype, 'verifyToken').mockImplementation(async (token) => ({ uid: token }));
    vi.spyOn(AccountDeletionRepository.prototype, 'isDeletionPending').mockResolvedValue(false);
    vi.spyOn(MinistryRepository.prototype, 'getMinistryById').mockImplementation(async (ministryId, userId) => {
      if (ministryId === 'min' && (userId === 'u1' || userId === 'u2')) return { role: 'member' } as any;
      const { AppError } = await import('../../middleware/error-handler');
      throw new AppError(403, 'Acesso negado.');
    });
    for (const method of ['ensureProfile', 'setAvatarStored', 'getAvatarVersion', 'setAvatarVersion', 'findMemberUserId'] as const) {
      vi.spyOn(ProfileRepository.prototype, method).mockImplementation((state.repository as any)[method]);
    }
  });

  const as = (uid: string, path: string, init: RequestInit = {}) =>
    fetch(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${uid}`, ...(init.headers ?? {}) } });
  const upload = (uid: string, body: Buffer, type = 'image/jpeg') =>
    as(uid, '/auth/me/avatar', { method: 'PUT', headers: { 'content-type': type }, body: new Uint8Array(body) });

  it('requires a session on every avatar route', async () => {
    for (const [method, path] of [['GET', '/auth/me/avatar'], ['PUT', '/auth/me/avatar'], ['DELETE', '/auth/me/avatar'], ['GET', '/ministries/min/members/m2/avatar']]) {
      expect((await fetch(`${base}${path}`, { method })).status).toBe(401);
    }
  });

  it('uploads, lets a fellow member read with private caching and revalidation, and removes', async () => {
    expect((await upload('u2', jpeg({ extra: EXIF }))).status).toBe(200);

    const read = await as('u1', '/ministries/min/members/m2/avatar');
    expect(read.status).toBe(200);
    expect(Buffer.from(await read.arrayBuffer()).equals(jpeg())).toBe(true);
    expect(read.headers.get('content-type')).toBe('image/jpeg');
    expect(read.headers.get('cache-control')).toBe('private, no-cache');
    expect(read.headers.get('x-content-type-options')).toBe('nosniff');

    const etag = read.headers.get('etag')!;
    const again = await as('u1', '/ministries/min/members/m2/avatar', { headers: { 'if-none-match': etag } });
    expect(again.status).toBe(304);
    expect((await as('u2', '/auth/me/avatar')).status).toBe(200);

    expect((await as('u2', '/auth/me/avatar', { method: 'DELETE' })).status).toBe(204);
    expect((await as('u1', '/ministries/min/members/m2/avatar', { headers: { 'if-none-match': etag } })).status).toBe(404);
  });

  it('answers 404 alike for a target that is not an active member and for one without a photo', async () => {
    const unknown = await as('u1', '/ministries/min/members/removed/avatar');
    const empty = await as('u1', '/ministries/min/members/m2/avatar');

    expect([unknown.status, empty.status]).toEqual([404, 404]);
    expect(await unknown.json()).toEqual(await empty.json());
  });

  it('denies a person outside the ministry before looking the photo up', async () => {
    const response = await as('stranger', '/ministries/min/members/m2/avatar');

    expect(response.status).toBe(403);
    expect(ProfileRepository.prototype.findMemberUserId).not.toHaveBeenCalled();
  });

  it('refuses oversized and non-JPEG uploads, and answers 503 without storage', async () => {
    expect((await upload('u1', Buffer.alloc(AVATAR_MAX_BYTES + 1))).status).toBe(413);
    expect((await upload('u1', Buffer.from('{}'), 'application/json')).status).toBe(400);
    expect((await upload('u1', jpeg(), 'image/png')).status).toBe(400);

    routeStorage.current = undefined;
    expect((await upload('u1', jpeg())).status).toBe(503);
  });
});

describe('photo version in profile data', () => {
  it('is served with the own profile', async () => {
    const service = new AuthService({ findById: async () => ({ id: 'u1', email: 'e', name: 'Ana', avatar_version: 'v1' }) } as any);
    await expect(service.getMe('u1')).resolves.toMatchObject({ avatar_version: 'v1' });
  });

  it.each(['admin', 'u2', 'peer'])('reaches the member list and detail as seen by %s, and only for accounts with a photo', async (viewer) => {
    const rows = [
      { id: 'a', ministry_id: 'min', user_id: 'admin', role: 'admin' },
      { id: 'm2', ministry_id: 'min', user_id: 'u2' },
      { id: 'p', ministry_id: 'min', user_id: 'peer' },
      { id: 'manual', ministry_id: 'min', is_manual: true, name: 'Manual' },
    ];
    const docOf = (row: (typeof rows)[number] | undefined, id: string) => ({ id, exists: Boolean(row), data: () => row });
    const users: Record<string, unknown> = { u2: { name: 'Dois', avatar_version: 'v2' } };
    const usersCol = { doc: (id: string) => ({ id, get: async () => ({ id, exists: id in users, data: () => users[id] }) }) };
    vi.spyOn(db, 'collection').mockReturnValue(usersCol as any);
    vi.spyOn(db, 'getAll').mockImplementation(async (...refs: any[]) =>
      Promise.all(refs.map((ref) => ref.get())) as any);
    const query = (filters: Array<[string, unknown]>): any => ({
      where: (field: string, _op: string, value: unknown) => query([...filters, [field, value]]),
      limit: () => query(filters),
      get: async () => {
        const found = rows.filter((row: any) => filters.every(([field, value]) => row[field] === value));
        return { empty: found.length === 0, docs: found.map((row) => docOf(row, row.id)) };
      },
    });
    const repository = new MinistryRepository();
    Object.assign(repository, {
      usersCol,
      membersCol: { ...query([]), doc: (id: string) => ({ get: async () => docOf(rows.find((r) => r.id === id), id) }) },
      ministriesCol: { doc: () => ({ get: async () => ({ exists: true, data: () => ({ owner_user_id: 'admin' }) }) }) },
    });

    const list = await repository.getMinistryMembers('min', viewer);
    const one = await repository.getMinistryMemberById('min', 'm2', viewer);

    expect(list.map((m) => [m.id, m.avatar_version])).toEqual([['a', undefined], ['m2', 'v2'], ['p', undefined], ['manual', undefined]]);
    expect(one.avatar_version).toBe('v2');
  });
});

describe('finding the account behind a member', () => {
  const rows = [
    { id: 'm1', ministry_id: 'min', user_id: 'u1' },
    { id: 'm2', ministry_id: 'other', user_id: 'u2' },
    { id: 'm3', ministry_id: 'min', user_id: 'u3', status: 'removed' },
    { id: 'm4', ministry_id: 'min' },
  ];
  const repository = new ProfileRepository(alive);
  Object.assign(repository, {
    membersCol: {
      doc: (id: string) => ({ get: async () => ({ data: () => rows.find((r) => r.id === id) }) }),
      where: (_field: string, _op: string, value: string) => ({
        get: async () => ({ docs: rows.filter((r) => r.user_id === value).map((r) => ({ data: () => r })) }),
      }),
    },
  });

  it.each([
    ['m1', 'u1'],
    ['u1', 'u1'],
    ['m2', undefined],
    ['u2', undefined],
    ['m3', undefined],
    ['u3', undefined],
    ['m4', undefined],
  ])('%s resolves to %s within the ministry', async (memberId, expected) => {
    await expect(repository.findMemberUserId('min', memberId)).resolves.toBe(expected);
  });
});

describe('account deletion', () => {
  const run = (storage: (() => MemoryAvatarStorage | undefined), hasPhoto: boolean) => {
    const steps: string[] = [];
    const repository = {
      createManifest: async () => ({ member_ids: [] }),
      saveJob: async () => {},
      hasProfilePhoto: async () => hasPhoto,
      deletePersonalData: async () => { steps.push('profile'); },
      queuePhotoCleanup: async () => { steps.push('queued'); },
      detachMemberships: async () => {},
      cleanFutureSchedulesAndAnonymizeHistorical: async () => {},
      anonymizeHistoricalSharedContent: async () => {},
      anonymizeBillingReferences: async () => {},
      anonymizeWhatsAppReferences: async () => {},
    } as unknown as AccountDeletionRepository;
    const service = new AccountDeletionService(repository, storage);
    const job = { id: 'j', user_id: 'u1', status: 'cleanup_in_progress', checkpoints: { auth_deleted: true } };
    return { steps, done: (service as any).runDeletionSaga(job) as Promise<unknown> };
  };
  const working = () => {
    const storage = new MemoryAvatarStorage();
    return { storage, remove: vi.spyOn(storage, 'delete') };
  };

  it('deletes the photo before the profile document', async () => {
    const { storage, remove } = working();
    const { steps, done } = run(() => storage, true);
    remove.mockImplementation(async () => { steps.push('photo'); });
    await done;
    expect(steps).toEqual(['photo', 'profile']);
  });

  it.each([
    ['unavailable', () => undefined],
    ['failing', () => {
      const { storage, remove } = working();
      remove.mockRejectedValue(new Error('R2 down'));
      return storage;
    }],
    ['misconfigured', () => { throw new Error('AVATAR_R2_* incomplete'); }],
  ])('deletes the account and queues the photo when storage is %s', async (_label, storage) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { steps, done } = run(storage, true);
    await done;
    expect(steps).toEqual(['queued', 'profile']);
  });

  it('does not touch the storage for an account that never had a photo', async () => {
    const storage = vi.fn(() => { throw new Error('misconfigured'); });
    const { steps, done } = run(storage, false);
    await done;
    expect(steps).toEqual(['profile']);
    expect(storage).not.toHaveBeenCalled();
  });
});
