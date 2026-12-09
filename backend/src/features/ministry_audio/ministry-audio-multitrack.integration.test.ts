import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import realCases from '../../../../shared/fixtures/ministry-audio-multitrack-v3/real-cases.json';
import { db } from '../../lib/firebase';
import { errorHandler } from '../../middleware/error-handler';
import { UserRepository } from '../../repositories/UserRepository';
import { createMinistryAudioRouter } from './ministry-audio.routes';
import type { AudioManifest, Track } from './ministry-audio.schema';
import { SimulatedDirectStemStorage } from './simulated-direct-storage';
import type { StemStorage } from './storage';

const objectRoute = '/api/local/ministry-audio-objects';
const NAMES = ['Voz', 'Bateria', 'Baixo', 'Violão', 'Guitarra', 'Teclado', 'Click', 'Guia'];

function tracksOf(caseName: string, count: number) {
  const entry = realCases.find((candidate) => candidate.name === caseName)!;
  const bytes = Buffer.from(entry.base64, 'base64');
  return Array.from({ length: count }, (_, index) => ({
    bytes, manifest: { ...(entry.manifest as Track), id: `t${index + 1}` as Track['id'], name: NAMES[index]! },
  }));
}

type SignedRequest = { url: string; headers: Record<string, string> };
type Upload = { id: string; status: string; uploadedStemIds: string[] };
type Playback = { manifest: AudioManifest; tracks: Array<SignedRequest & { id: string }> };
type Fixture = ReturnType<typeof tracksOf>[number];

async function readJson<T>(response: Response, status = 200): Promise<T> {
  const body = await response.text();
  expect(response.status, body).toBe(status);
  return JSON.parse(body) as T;
}

describe('Ministry audio imported multitracks (schemaVersion 3) with the Firestore Emulator', { timeout: 30_000 }, () => {
  const users = new UserRepository();
  const legacyStorage: StemStorage = { put: vi.fn(), verify: vi.fn(), open: vi.fn(), remove: vi.fn() };
  let server: Server;
  let origin: string;
  let ministryId: string;
  let adminToken: string;
  let memberToken: string;
  let outsiderToken: string;

  beforeAll(async () => {
    const app = express();
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const storage = new SimulatedDirectStemStorage(origin);
    app.use(objectRoute, storage.router);
    app.use(express.json());
    app.use('/api/v1/ministries/:ministryId/audio-library', createMinistryAudioRouter({ storage: legacyStorage, directStorage: storage }));
    app.use(errorHandler);
  });

  beforeEach(async () => {
    ministryId = `audio-multitrack-${randomUUID()}`;
    const adminId = `admin-${randomUUID()}`;
    const memberId = `member-${randomUUID()}`;
    adminToken = users.generateAuthToken(adminId, 'admin@example.test');
    memberToken = users.generateAuthToken(memberId, 'member@example.test');
    outsiderToken = users.generateAuthToken(`outsider-${randomUUID()}`, 'outsider@example.test');
    const batch = db.batch();
    batch.set(db.collection('ministries').doc(ministryId), { name: 'Multitrack integration', owner_user_id: adminId, audio_library: { enabled: true, granted_by: 'test', granted_at: '2026-01-01T00:00:00.000Z', reason: 'test' } });
    batch.set(db.collection('ministry_members').doc(`${ministryId}_${memberId}`), { ministry_id: ministryId, user_id: memberId, role: 'member', status: 'active' });
    await batch.commit();
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
  });

  const api = (path: string, method = 'GET', token = adminToken, body?: unknown) => fetch(
    `${origin}/api/v1/ministries/${ministryId}/audio-library${path}`, {
      method, signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const object = (request: SignedRequest, method: 'GET' | 'PUT', bytes?: Buffer) => fetch(request.url, {
    method, headers: request.headers, body: bytes && new Uint8Array(bytes), signal: AbortSignal.timeout(5_000),
  });
  const reservation = (fixtures: Fixture[]) => ({
    schemaVersion: 3, idempotencyKey: randomUUID(), confirmed: true, title: 'Multitrack', artist: 'Coral', version: 'Ao vivo',
    stems: fixtures.map(({ manifest }) => manifest),
  });
  const reserve = async (fixtures: Fixture[]) => readJson<Upload>(await api('/uploads', 'POST', adminToken, reservation(fixtures)));
  async function seal(id: string, { manifest, bytes }: Fixture, status = 200) {
    const signed = await readJson<SignedRequest & { attempt: number }>(await api(`/uploads/${id}/stems/${manifest.id}/upload-url`, 'POST'));
    expect((await object(signed, 'PUT', bytes)).status).toBe(200);
    return readJson<Upload>(await api(`/uploads/${id}/stems/${manifest.id}/complete`, 'POST', adminToken, { attempt: signed.attempt }), status);
  }

  it.each([
    ['mp3-vbr-stereo-44100-id3', 8, 'audio/mpeg'],
    ['wav-stereo-44100-list-chunk', 2, 'audio/wav'],
  ])('publishes %s with %i named tracks and serves them byte for byte to a member', async (name, count, mime) => {
    const fixtures = tracksOf(name, count);
    const { id } = await reserve(fixtures);
    for (const fixture of fixtures.slice(0, -1)) await seal(id, fixture);
    await readJson(await api(`/uploads/${id}/finalize`, 'POST'), 409);
    const done = await seal(id, fixtures.at(-1)!);
    expect(done.uploadedStemIds).toEqual(fixtures.map(({ manifest }) => manifest.id));
    expect(await readJson<{ status: string }>(await api(`/uploads/${id}/finalize`, 'POST'))).toMatchObject({ status: 'published' });

    const playback = await readJson<Playback>(await api(`/${id}/playback`, 'GET', memberToken));
    expect(playback.manifest.schemaVersion).toBe(3);
    expect(playback.manifest.stems).toEqual(fixtures.map(({ manifest }) => manifest));
    expect(playback.tracks.map((track) => track.id)).toEqual(fixtures.map(({ manifest }) => manifest.id));
    for (const [index, track] of playback.tracks.entries()) {
      const response = await object(track, 'GET');
      expect(response.headers.get('content-type')).toBe(mime);
      expect(Buffer.from(await response.arrayBuffer())).toEqual(fixtures[index]!.bytes);
    }
    expect((await api(`/${id}/playback`, 'GET', outsiderToken)).status).toBe(403);
  });

  it('keeps writes with the admin and refuses ids the manifest does not list', async () => {
    const fixtures = tracksOf('mp3-cbr320-stereo-44100', 2);
    await readJson(await api('/uploads', 'POST', memberToken, reservation(fixtures)), 403);
    const { id } = await reserve(fixtures);
    for (const unlisted of ['t3', 'vocals']) {
      await readJson(await api(`/uploads/${id}/stems/${unlisted}/upload-url`, 'POST'), 404);
    }
    await readJson(await api(`/uploads/${id}/stems/t11/upload-url`, 'POST'), 400);
    const stored = (await db.collection('ministries').doc(ministryId).collection('audio_recordings').doc(id).get()).data()!;
    expect(stored.directAttempts).toBeUndefined();
  });

  it('does not seal bytes that differ from the declared track', async () => {
    const [first, second] = tracksOf('mp3-cbr128-mono-48000-no-info', 2);
    const { id } = await reserve([first!, second!]);
    const tampered = Buffer.from(first!.bytes);
    tampered[tampered.length - 1]! ^= 1;
    await seal(id, { manifest: first!.manifest, bytes: tampered }, 422);
    await seal(id, first!);
  });
});
