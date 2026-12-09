import { describe, expect, it, vi } from 'vitest';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../../middleware/auth';
import { MinistryController } from './ministry.controller';
import type { MinistryService } from './ministry.service';

const grant = { enabled: true, granted_by: 'ops@example.test', granted_at: '2026-01-01T00:00:00.000Z', reason: 'piloto' };
const raw = { id: 'm1', name: 'M', owner_user_id: 'o', role: 'admin', audio_library: grant };

function run(call: (controller: MinistryController, req: AuthenticatedRequest, res: Response) => Promise<void>, service: Partial<MinistryService>) {
  const json = vi.fn();
  const res = { status: vi.fn().mockReturnValue({ json }) } as unknown as Response;
  const req = { user: { id: 'u1' }, params: { ministryId: 'm1' }, body: {} } as unknown as AuthenticatedRequest;
  return call(new MinistryController(service as MinistryService), req, res).then(() => json.mock.calls[0]![0]);
}

describe('ministry responses never carry the audio library grant, only the boolean', () => {
  const expectPublic = (ministry: Record<string, unknown>) => {
    expect(ministry).not.toHaveProperty('audio_library');
    expect(ministry.audio_library_enabled).toBe(true);
    expect(JSON.stringify(ministry)).not.toContain('ops@example.test');
  };

  it('list', async () => {
    const body = await run((c, req, res) => c.getUserMinistries(req, res, vi.fn()), { getUserMinistries: async () => [raw as never] });
    expectPublic(body[0]);
  });

  it('get', async () => {
    expectPublic(await run((c, req, res) => c.getMinistryById(req, res, vi.fn()), { getMinistryById: async () => raw as never }));
  });

  it('update', async () => {
    expectPublic(await run((c, req, res) => c.updateMinistry(req, res, vi.fn()), { updateMinistry: async () => raw as never }));
  });

  it('join by invite code', async () => {
    const body = await run((c, req, res) => c.joinMinistryByCode(req, res, vi.fn()), {
      joinMinistryByCode: async () => ({ message: 'ok', ministry: raw, role: 'member' }) as never,
    });
    expect(body.role).toBe('member');
    expectPublic(body.ministry);
  });
});
