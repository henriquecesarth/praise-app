import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '../../lib/firebase';
import { errorHandler } from '../../middleware/error-handler';
import { UserRepository } from '../../repositories/UserRepository';
import { createMinistryAudioRouter } from './ministry-audio.routes';
import type { StemStorage } from './storage';

describe('Audio library enablement per ministry, with the Firestore Emulator', { timeout: 60_000 }, () => {
  const users = new UserRepository();
  const storage: StemStorage = { put: vi.fn(), verify: vi.fn(), open: vi.fn(), remove: vi.fn() };
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    const app = express();
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    app.use(express.json());
    app.use('/api/v1/ministries/:ministryId/audio-library', createMinistryAudioRouter({ storage }));
    app.use(errorHandler);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
  });

  async function ministry(audioLibrary: unknown) {
    const ministryId = `gate-${randomUUID()}`;
    const adminId = `admin-${randomUUID()}`;
    const memberId = `member-${randomUUID()}`;
    const batch = db.batch();
    batch.set(db.collection('ministries').doc(ministryId), {
      name: 'Gate', owner_user_id: adminId, ...(audioLibrary === undefined ? {} : { audio_library: audioLibrary }),
    });
    batch.set(db.collection('ministry_members').doc(`${ministryId}_${memberId}`), { ministry_id: ministryId, user_id: memberId, role: 'member', status: 'active' });
    await batch.commit();
    return {
      ministryId,
      admin: users.generateAuthToken(adminId, 'admin@example.test'),
      member: users.generateAuthToken(memberId, 'member@example.test'),
    };
  }

  const get = (ministryId: string, token: string, path = '/') => fetch(`${origin}/api/v1/ministries/${ministryId}/audio-library${path}`, {
    signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${token}` },
  });

  it('denies admins and members of a ministry that was never enabled, with a stable code', async () => {
    const target = await ministry(undefined);
    for (const token of [target.admin, target.member]) {
      for (const path of ['/', '/songs']) {
        const response = await get(target.ministryId, token, path);
        expect(response.status).toBe(403);
        expect(JSON.stringify(await response.json())).toContain('AUDIO_LIBRARY_NOT_ENABLED');
      }
    }
  });

  it.each([
    ['revoked', { enabled: false, granted_by: 'ops', granted_at: '2026-01-01T00:00:00.000Z', reason: 'fim' }],
    ['malformed', { enabled: 'true' }],
    ['not an object', true],
  ])('stays closed when the grant is %s', async (_label, value) => {
    const target = await ministry(value);
    expect((await get(target.ministryId, target.admin)).status).toBe(403);
  });

  it('opens for the enabled ministry only, never for a neighbour', async () => {
    const enabled = await ministry({ enabled: true, granted_by: 'ops', granted_at: '2026-01-01T00:00:00.000Z', reason: 'piloto' });
    const closed = await ministry(undefined);
    expect((await get(enabled.ministryId, enabled.member)).status).toBe(200);
    expect((await get(enabled.ministryId, enabled.admin)).status).toBe(200);
    expect((await get(closed.ministryId, enabled.admin)).status).toBe(403);
  });
});
