import { afterEach, describe, expect, it, vi } from 'vitest';
import app from '../../app';
import { authAdmin, db } from '../../lib/firebase';
import { AccountDeletionRepository } from '../../repositories/AccountDeletionRepository';
import { ProfileRepository } from '../../repositories/ProfileRepository';
import { ReportRepository } from '../../repositories/ReportRepository';
import { UserRepository } from '../../repositories/UserRepository';
import { ScheduleController } from '../schedules/schedule.controller';
import { ScheduleService } from '../schedules/schedule.service';
import { updateProfileSchema } from './auth.types';

afterEach(() => vi.restoreAllMocks());

const snapshot = (docs: Array<Record<string, any>>) => ({
  docs: docs.map(({ id, ...data }) => ({ id, ref: { id }, data: () => data })),
});

/** A repository whose collections are fakes; nothing reaches Firestore. */
function repositoryWith(options: {
  users?: Record<string, any>;
  members?: Array<Record<string, any>>;
  deleting?: () => boolean;
}) {
  const users = options.users ?? {};
  const updates: Array<[string, unknown]> = [];
  const userRef = (id: string) => ({
    id,
    get: async () => ({ id, exists: id in users, data: () => users[id] }),
    update: async (data: unknown) => { updates.push([`users/${id}`, data]); },
    create: async (data: unknown) => { updates.push([`users/${id}:create`, data]); },
    delete: async () => { updates.push([`users/${id}:delete`, null]); },
  });
  const repository = new ProfileRepository({ isDeletionPending: async () => options.deleting?.() ?? false });
  Object.assign(repository, {
    usersCol: { doc: userRef },
    membersCol: {
      where: (field: string, _op: string, value: string) => ({
        get: async () => snapshot((options.members ?? []).filter((m) => m[field] === value)),
      }),
    },
  });
  vi.spyOn(db, 'batch').mockReturnValue({
    update: (ref: { id: string }, data: unknown) => { updates.push([`ministry_members/${ref.id}`, data]); },
    commit: async () => {},
  } as any);
  vi.spyOn(db, 'getAll').mockImplementation(async (...refs: any[]) =>
    refs.map((ref) => ({ id: ref.id, data: () => users[ref.id] })) as any);
  return { repository, updates };
}

describe('display name validation', () => {
  it('trims and collapses spaces', () => {
    expect(updateProfileSchema.parse({ name: '  Ana   Souza  ' })).toEqual({ name: 'Ana Souza' });
  });

  it.each([
    'A',
    '   ',
    'x'.repeat(81),
    'ana@example.com',
    'Ana\nSouza',
    `Ana${String.fromCharCode(0x202e)}Souza`,
    String.fromCharCode(0x3164, 0x3164),
    String.fromCharCode(0x200d, 0x200d),
    '..',
  ])('rejects %j', (name) => {
    expect(updateProfileSchema.safeParse({ name }).success).toBe(false);
  });
});

describe('PATCH /api/v1/auth/me', () => {
  it('validates the body and renames the signed-in account only', async () => {
    vi.spyOn(UserRepository.prototype, 'verifyToken').mockResolvedValue({ uid: 'u1' });
    vi.spyOn(UserRepository.prototype, 'findById').mockResolvedValue({ id: 'u1', email: 'u1@x.test', name: 'Ana' });
    vi.spyOn(AccountDeletionRepository.prototype, 'isDeletionPending').mockResolvedValue(false);
    const updateName = vi.spyOn(ProfileRepository.prototype, 'updateName').mockResolvedValue();
    const server = app.listen(0);
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/v1/auth/me`;
    const send = (body: unknown, headers: Record<string, string> = { authorization: 'Bearer token' }) =>
      fetch(url, {
        method: 'PATCH',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    try {
      expect((await send({ name: 'Ana' }, {})).status).toBe(401);
      expect((await send({ name: 'Ana', userId: 'victim' })).status).toBe(400);
      expect((await send({ name: 'a@b.com' })).status).toBe(400);
      expect(updateName).not.toHaveBeenCalled();

      const response = await send({ name: '  Ana  ' });
      expect(response.status).toBe(200);
      expect(updateName).toHaveBeenCalledWith('u1', 'Ana');
      expect(JSON.stringify(await response.json())).toContain('u1@x.test');
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe('ProfileRepository.updateName', () => {
  it('writes the profile, the active memberships and the Auth display name', async () => {
    const updateUser = vi.spyOn(authAdmin, 'updateUser').mockResolvedValue({} as any);
    const { repository, updates } = repositoryWith({
      users: { u1: { name: 'Antigo' } },
      members: [
        { id: 'm1', user_id: 'u1' },
        { id: 'm2', user_id: 'u1', status: 'removed' },
        { id: 'm3', user_id: 'u2' },
      ],
    });

    await repository.updateName('u1', 'Novo');

    expect(updates).toEqual([['users/u1', { name: 'Novo' }], ['ministry_members/m1', { name: 'Novo' }]]);
    expect(updateUser).toHaveBeenCalledWith('u1', { displayName: 'Novo' });
  });
});

describe('a profile document that does not exist yet', () => {
  const account = () => {
    vi.spyOn(authAdmin, 'getUser').mockResolvedValue({ uid: 'u1', email: 'u1@x.test', displayName: 'Ana Auth' } as any);
    return vi.spyOn(authAdmin, 'updateUser').mockResolvedValue({} as any);
  };

  it('is created for an existing account', async () => {
    account();
    const { repository, updates } = repositoryWith({});

    await repository.updateName('u1', 'Novo');

    expect(updates).toEqual([['users/u1:create', expect.objectContaining({ id: 'u1', email: 'u1@x.test', name: 'Novo' })]]);
  });

  it('is removed again when the account is being deleted', async () => {
    const updateUser = account();
    const { repository, updates } = repositoryWith({ deleting: () => true });

    await expect(repository.updateName('u1', 'Novo')).rejects.toMatchObject({ statusCode: 403 });

    expect(updates.map(([what]) => what)).toEqual(['users/u1:create', 'users/u1:delete']);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('is not created for an account that does not exist', async () => {
    vi.spyOn(authAdmin, 'getUser').mockRejectedValue({ code: 'auth/user-not-found' });
    const { repository, updates } = repositoryWith({});

    await expect(repository.updateName('gone', 'Novo')).rejects.toMatchObject({ statusCode: 404 });
    expect(updates).toEqual([]);
  });

  it('still names comments, from the Auth display name', async () => {
    account();
    const { repository } = repositoryWith({});

    await expect(repository.getName('u1')).resolves.toBe('Ana Auth');
  });
});

describe('ProfileRepository.getMemberNames', () => {
  it('serves only active, linked members of the ministry that were asked for', async () => {
    const { repository } = repositoryWith({
      users: { u1: { name: 'Ana Nova' }, u2: { name: 'Removido' }, u3: { name: 'Outro ministério' } },
      members: [
        { id: 'm1', ministry_id: 'min', user_id: 'u1' },
        { id: 'm2', ministry_id: 'min', user_id: 'u2', status: 'removed' },
        { id: 'm3', ministry_id: 'other', user_id: 'u3' },
        { id: 'm4', ministry_id: 'min', name: 'Manual' },
      ],
    });

    const names = await repository.getMemberNames('min', ['m1', 'm2', 'm3', 'u3', 'm4']);

    expect([...names]).toEqual([['m1', 'Ana Nova'], ['u1', 'Ana Nova']]);
  });
});

describe('reports', () => {
  it('show the profile name of active accounts, including someone who came back', async () => {
    const rows = [
      { id: 'm1', user_id: 'u1', name: 'Nome antigo' },
      { id: 'm2', user_id: 'u2', name: 'Saiu', status: 'removed' },
      { id: 'm3', name: 'Manual' },
    ];
    vi.spyOn(db, 'collection').mockImplementation((): any => ({
      where: () => ({ limit: () => ({ get: async () => snapshot(rows) }) }),
      doc: () => ({ get: async () => ({ data: () => ({ owner_user_id: 'u1' }) }) }),
    }));
    const getNamesByUserId = vi.fn(async () => new Map([['u1', 'Nome novo']]));

    const { members } = await new ReportRepository({ getNamesByUserId }).getMembers('min');

    expect(members.map((m) => m.name)).toEqual(['Nome novo', 'Saiu', 'Manual']);
    expect(getNamesByUserId).toHaveBeenCalledWith(['u1']);
  });
});

describe('current names on schedules and comments', () => {
  const schedule = {
    id: 's1',
    ministry_id: 'min',
    isVisible: true,
    updated_at: 't',
    prep_events: [],
    participants: [
      { id: 'm1', name: 'Nome antigo', role: 'Vocal' },
      { id: 'manual', name: 'Visitante', role: 'Baixo' },
    ],
  };
  const names = new Map([['m1', 'Nome novo'], ['u1', 'Nome novo']]);
  const stored = async () => schedule;
  const serviceWith = (getMemberNames: any, getName: any = vi.fn(), overrides: Record<string, unknown> = {}) =>
    new ScheduleService(
      {
        getSchedulesByMinistry: async () => [schedule],
        getScheduleById: stored,
        createSchedule: stored,
        updateSchedule: stored,
        updateParticipantConfirmation: stored,
        replacePrepEvents: stored,
        answerPrepEvent: stored,
        getScheduleComments: async () => [
          { id: 'c1', user_id: 'u1', user_name: 'Um integrante' },
          { id: 'c2', user_id: 'left', user_name: 'Quem saiu' },
        ],
        ...overrides,
      } as any,
      {
        resolveParticipantUserIds: async () => [],
        notifyScheduleAssigned: async () => {},
        notifyScheduleUpdated: async () => {},
      } as any,
      { getMemberNames, getName }
    );

  it('replaces the stored copy and leaves people without an account alone', async () => {
    const service = serviceWith(async () => names);

    const [listed] = await service.listSchedules('min', false);
    const one = await service.getScheduleById('s1', 'min', false);

    for (const result of [listed!, one]) {
      expect(result.participants.map((p) => p.name)).toEqual(['Nome novo', 'Visitante']);
    }
    expect(schedule.participants[0]!.name).toBe('Nome antigo');
  });

  it('serves the current name on every write that returns a schedule', async () => {
    const service = serviceWith(async () => names);

    const answers = [
      await service.createSchedule('min', 'adm', {}),
      await service.updateSchedule('s1', 'min', {}),
      await service.updateConfirmation('s1', 'min', 'u1', 'x', true, false),
      await service.replacePrepEvents('s1', 'min', []),
      await service.answerPrepEvent('s1', 'min', 'u1', 'rehearsal' as any, { confirmed: true, date: 'd', time: 't' }, false),
    ];

    for (const answer of answers) expect(answer.participants[0]!.name).toBe('Nome novo');
  });

  it('keeps a private schedule hidden from members without reading any name', async () => {
    const getMemberNames = vi.fn(async () => names);
    const hidden = { ...schedule, isVisible: false };
    const service = serviceWith(getMemberNames, vi.fn(), {
      getSchedulesByMinistry: async () => [hidden],
      getScheduleById: async () => hidden,
    });

    await expect(service.getScheduleById('s1', 'min', false)).rejects.toMatchObject({ statusCode: 404 });
    await expect(service.listSchedules('min', false)).resolves.toEqual([]);
    expect(getMemberNames).not.toHaveBeenCalled();
  });

  it('names comment authors from their profile', async () => {
    const service = serviceWith(async () => names);

    const comments = await service.getScheduleComments('s1', 'min', { userId: 'adm', isAdmin: true });

    expect(comments.map((c) => c.user_name)).toEqual(['Nome novo', 'Quem saiu']);
  });

  it('serves the stored names when the current ones cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const service = serviceWith(async () => { throw new Error('firestore down'); });

    const one = await service.getScheduleById('s1', 'min', false);

    expect(one.participants[0]!.name).toBe('Nome antigo');
  });

  it('stamps a new comment with the profile name, never an e-mail', async () => {
    const authorOf = (name: string) => serviceWith(vi.fn(), async () => name).getAuthorName('u1');

    await expect(authorOf('Ana Souza')).resolves.toBe('Ana Souza');
    await expect(authorOf('ana@example.com')).resolves.toBe('Um integrante');
    await expect(authorOf('')).resolves.toBe('Um integrante');
  });

  it('the comment route ignores any name carried by the request', async () => {
    const addScheduleComment = vi.fn().mockResolvedValue({ id: 'c1' });
    const getAuthorName = vi.fn().mockResolvedValue('Ana Souza');
    const controller = new ScheduleController({ addScheduleComment, getAuthorName } as any);
    const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() };
    const req: any = {
      params: { ministryId: 'min', scheduleId: 's1' },
      body: { content: 'oi', user_name: 'Outra pessoa' },
      user: { id: 'u1', name: 'Forjado' },
      ministryRole: 'member',
    };

    await controller.addScheduleComment(req, res, vi.fn());

    expect(getAuthorName).toHaveBeenCalledWith('u1');
    expect(addScheduleComment).toHaveBeenCalledWith('min', 's1', 'u1', 'Ana Souza', 'oi', false);
  });
});
