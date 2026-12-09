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
import { requestHashOf } from './audio-manifest';
import { createMinistryAudioRouter } from './ministry-audio.routes';
import type { Track } from './ministry-audio.schema';
import { SimulatedDirectStemStorage } from './simulated-direct-storage';
import type { StemStorage } from './storage';

const objectRoute = '/api/local/ministry-audio-objects';
const entry = realCases.find((candidate) => candidate.name === 'mp3-cbr320-stereo-44100')!;
const bytes = Buffer.from(entry.base64, 'base64');
const tracks = ['Voz', 'Click'].map((name, index) => ({ ...(entry.manifest as Track), id: `t${index + 1}` as Track['id'], name }));

type Page = { items: Array<Record<string, unknown> & { id: string }>; nextCursor: string | null };
type Link = { songId: string | null; versionId: string | null };
type Team = { ministryId: string; adminToken: string; memberToken: string };

async function readJson<T>(response: Response, status = 200): Promise<T> {
  const body = await response.text();
  expect(response.status, body).toBe(status);
  return JSON.parse(body) as T;
}

describe('Ministry audio recordings linked to songs, with the Firestore Emulator', { timeout: 60_000 }, () => {
  const users = new UserRepository();
  const legacyStorage: StemStorage = { put: vi.fn(), verify: vi.fn(), open: vi.fn(), remove: vi.fn() };
  let server: Server;
  let origin: string;
  let a: Team;
  let b: Team;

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

  async function team(label: string): Promise<Team> {
    const ministryId = `audio-link-${label}-${randomUUID()}`;
    const adminId = `admin-${randomUUID()}`;
    const memberId = `member-${randomUUID()}`;
    const batch = db.batch();
    batch.set(db.collection('ministries').doc(ministryId), { name: `Song link ${label}`, owner_user_id: adminId, audio_library: { enabled: true, granted_by: 'test', granted_at: '2026-01-01T00:00:00.000Z', reason: 'test' } });
    batch.set(db.collection('ministry_members').doc(`${ministryId}_${memberId}`), { ministry_id: ministryId, user_id: memberId, role: 'member', status: 'active' });
    await batch.commit();
    return {
      ministryId,
      adminToken: users.generateAuthToken(adminId, 'admin@example.test'),
      memberToken: users.generateAuthToken(memberId, 'member@example.test'),
    };
  }

  beforeEach(async () => {
    a = await team('a');
    b = await team('b');
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
  });

  async function song(owner: Team, versionIds: string[] = []) {
    const ref = db.collection('songs').doc(`song-${randomUUID()}`);
    await ref.set({ ministry_id: owner.ministryId, title: 'Canção', versions: versionIds.map((id) => ({ id, name: id })) });
    return ref.id;
  }

  const call = (owner: Team, path: string, method = 'GET', token = owner.adminToken, body?: unknown) => fetch(
    `${origin}/api/v1/ministries/${owner.ministryId}/audio-library${path}`, {
      method, signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const reservation = (title: string, link: Record<string, string> = {}, idempotencyKey: string = randomUUID()) => ({
    schemaVersion: 3, idempotencyKey, confirmed: true, title, artist: 'Coral', version: 'Ao vivo', stems: tracks, ...link,
  });

  async function publish(owner: Team, title: string, link: Record<string, string> = {}) {
    const { id } = await readJson<{ id: string }>(await call(owner, '/uploads', 'POST', owner.adminToken, reservation(title, link)));
    for (const track of tracks) {
      const signed = await readJson<{ url: string; headers: Record<string, string>; attempt: number }>(
        await call(owner, `/uploads/${id}/stems/${track.id}/upload-url`, 'POST'));
      expect((await fetch(signed.url, { method: 'PUT', headers: signed.headers, body: new Uint8Array(bytes) })).status).toBe(200);
      await readJson(await call(owner, `/uploads/${id}/stems/${track.id}/complete`, 'POST', owner.adminToken, { attempt: signed.attempt }));
    }
    await readJson(await call(owner, `/uploads/${id}/finalize`, 'POST'));
    return id;
  }

  const ofSong = async (owner: Team, songId: string, versionId?: string, token = owner.memberToken) => {
    const page = await readJson<Page>(await call(owner, `/?songId=${songId}${versionId ? `&versionId=${versionId}` : ''}`, 'GET', token));
    return page.items.map((item) => item.id).sort();
  };
  const stored = async (owner: Team, id: string) =>
    (await db.collection('ministries').doc(owner.ministryId).collection('audio_recordings').doc(id).get()).data()!;

  it('lets only an admin read or change a link, while members list the song', async () => {
    const songId = await song(a, ['v-a']);
    const id = await publish(a, 'Base');
    for (const token of [a.memberToken, b.adminToken]) {
      expect((await call(a, `/${id}/link`, 'GET', token)).status).toBe(403);
      expect((await call(a, `/${id}/link`, 'PUT', token, { songId })).status).toBe(403);
      expect((await call(a, `/${id}/link`, 'DELETE', token)).status).toBe(403);
    }
    expect((await stored(a, id)).songId).toBeUndefined();
    expect(await readJson<Link>(await call(a, `/${id}/link`))).toEqual({ songId: null, versionId: null });

    expect(await readJson<Link>(await call(a, `/${id}/link`, 'PUT', a.adminToken, { songId }))).toEqual({ songId, versionId: null });
    expect(await readJson<Link>(await call(a, `/${id}/link`, 'PUT', a.adminToken, { songId }))).toEqual({ songId, versionId: null });
    const page = await readJson<Page>(await call(a, `/?songId=${songId}`, 'GET', a.memberToken));
    expect(page.items.map((item) => Object.keys(item).sort())).toEqual([['artist', 'id', 'status', 'title', 'updatedAt', 'version']]);
    expect((await call(a, `/?songId=${songId}`, 'GET', b.memberToken)).status).toBe(403);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect(await readJson<Link>(await call(a, `/${id}/link`, 'DELETE'))).toEqual({ songId: null, versionId: null });
    }
    expect(await ofSong(a, songId)).toEqual([]);
    const record = await stored(a, id);
    expect('songId' in record || 'versionId' in record).toBe(false);
    // Still in the library after unlinking.
    expect((await readJson<Page>(await call(a, '/', 'GET', a.memberToken))).items.map((item) => item.id)).toContain(id);
  });

  it('never crosses ministries', async () => {
    const songA = await song(a);
    const songB = await song(b);
    const idA = await publish(a, 'Da equipe A');
    await readJson(await call(a, `/${idA}/link`, 'PUT', a.adminToken, { songId: songB }), 404);
    await readJson(await call(a, '/uploads', 'POST', a.adminToken, reservation('Intrusa', { songId: songB })), 404);
    await readJson(await call(a, `/?songId=${songB}`, 'GET', a.memberToken), 404);
    // The other ministry cannot reach this recording through its own route.
    await readJson(await call(b, `/${idA}/link`, 'PUT', b.adminToken, { songId: songB }), 404);
    await readJson(await call(b, `/${idA}/link`, 'GET', b.adminToken), 404);
    await readJson(await call(b, `/${idA}/link`, 'DELETE', b.adminToken), 404);
    // Even a foreign record claiming this song stays out of this ministry's list.
    await db.collection('ministries').doc(b.ministryId).collection('audio_recordings').doc(idA)
      .set({ ...(await stored(a, idA)), ministryId: b.ministryId, songId: songA, versionId: null });
    expect(await ofSong(a, songA)).toEqual([]);
    expect((await db.collection('ministries').doc(a.ministryId).collection('audio_recordings').get()).size).toBe(1);
  });

  it('answers exactly one version or the whole song, never another version', async () => {
    const songId = await song(a, ['v-a', 'v-b']);
    const other = await song(a, ['v-z']);
    const whole = await publish(a, 'Música inteira', { songId });
    const own = await publish(a, 'Versão A', { songId, versionId: 'v-a' });
    expect(await ofSong(a, songId, 'v-a')).toEqual([own]);
    expect(await ofSong(a, songId, 'v-b')).toEqual([]);
    expect(await ofSong(a, songId)).toEqual([whole]);
    expect(await ofSong(a, other, 'v-z')).toEqual([]);
    await readJson(await call(a, `/?songId=${songId}&versionId=v-z`, 'GET', a.memberToken), 404);
    await readJson(await call(a, `/${own}/link`, 'PUT', a.adminToken, { songId, versionId: 'v-z' }), 404);

    await readJson(await call(a, `/${own}/link`, 'PUT', a.adminToken, { songId, versionId: 'v-b' }));
    expect(await ofSong(a, songId, 'v-b')).toEqual([own]);
    expect(await ofSong(a, songId, 'v-a')).toEqual([]);
  });

  it('keeps the recording in the library when its song or version is deleted, and lets an admin relink it', async () => {
    const songId = await song(a, ['v-a', 'v-b']);
    const whole = await publish(a, 'Música inteira', { songId });
    const own = await publish(a, 'Versão B', { songId, versionId: 'v-b' });
    const library = async () => (await readJson<Page>(await call(a, '/', 'GET', a.memberToken))).items.map((item) => item.id).sort();

    await db.collection('songs').doc(songId).update({ versions: [{ id: 'v-a', name: 'v-a' }] });
    await readJson(await call(a, `/?songId=${songId}&versionId=v-b`, 'GET', a.memberToken), 404);
    expect(await ofSong(a, songId, 'v-a')).toEqual([]);
    expect(await ofSong(a, songId)).toEqual([whole]);

    await db.collection('songs').doc(songId).delete();
    await readJson(await call(a, `/?songId=${songId}`, 'GET', a.memberToken), 404);
    expect(await library()).toEqual([own, whole].sort());
    await readJson(await call(a, `/${own}/playback`, 'GET', a.memberToken));
    expect(await readJson<Link>(await call(a, `/${own}/link`))).toEqual({ songId, versionId: 'v-b' });
    await readJson(await call(a, `/${own}/link`, 'PUT', a.adminToken, { songId }), 404);

    const replacement = await song(a);
    await readJson(await call(a, `/${own}/link`, 'PUT', a.adminToken, { songId: replacement }));
    expect(await ofSong(a, replacement)).toEqual([own]);
    expect(await readJson<Link>(await call(a, `/${whole}/link`, 'DELETE'))).toEqual({ songId: null, versionId: null });
    expect(await library()).toEqual([own, whole].sort());
  });

  it('resolves the synthetic version of a song without versions', async () => {
    const songId = await song(a);
    const id = await publish(a, 'Antiga', { songId, versionId: 'v1' });
    expect((await stored(a, id)).versionId).toBe(`${songId}_v1`);
    expect(await ofSong(a, songId, `${songId}_v1`)).toEqual([id]);
    expect(await ofSong(a, songId, 'v1')).toEqual([id]);
  });

  it('links only published recordings and hides archived ones from the song', async () => {
    const songId = await song(a);
    const pending = await readJson<{ id: string }>(await call(a, '/uploads', 'POST', a.adminToken, reservation('Pendente', { songId })));
    await readJson(await call(a, `/${pending.id}/link`, 'PUT', a.adminToken, { songId }), 404);
    expect(await ofSong(a, songId)).toEqual([]);

    const id = await publish(a, 'Arquivar', { songId });
    expect(await ofSong(a, songId)).toEqual([id]);
    await readJson(await call(a, `/${id}/archive`, 'POST'));
    expect(await ofSong(a, songId)).toEqual([]);
    await readJson(await call(a, `/${id}/link`, 'PUT', a.adminToken, { songId }), 404);
  });

  it('keeps the link in the reservation identity without changing unlinked hashes', async () => {
    const songId = await song(a, ['v-a']);
    const key = randomUUID();
    const first = await readJson<{ id: string }>(await call(a, '/uploads', 'POST', a.adminToken, reservation('Chave', { songId }, key)));
    expect(await readJson(await call(a, '/uploads', 'POST', a.adminToken, reservation('Chave', { songId }, key)))).toMatchObject({ id: first.id });
    await readJson(await call(a, '/uploads', 'POST', a.adminToken, reservation('Chave', {}, key)), 409);
    await readJson(await call(a, '/uploads', 'POST', a.adminToken, reservation('Chave', { songId, versionId: 'v-a' }, key)), 409);
    await readJson(await call(a, '/uploads', 'POST', a.adminToken, reservation('Sem música', { versionId: 'v-a' })), 400);
    await readJson(await call(a, `/?versionId=v-a`, 'GET', a.memberToken), 400);
    await readJson(await call(a, `/?songId=${songId}&q=coral`, 'GET', a.memberToken), 400);

    const plain = await readJson<{ id: string }>(await call(a, '/uploads', 'POST', a.adminToken, reservation('Sem música')));
    const record = await stored(a, plain.id);
    expect(record.requestHash).toBe(requestHashOf({ title: 'Sem música', artist: 'Coral', version: 'Ao vivo' }, record.manifest));
    expect('songId' in record || 'versionId' in record).toBe(false);
  });

  it('lists the songs that have a multitrack, to members of that ministry only', async () => {
    type Songs = { items: Array<Record<string, unknown>>; truncated: boolean };
    const listed = async () => (await readJson<Songs>(await call(a, '/songs', 'GET', a.memberToken)));
    const songId = await song(a, ['v-a', 'v-b']);
    await song(a); // No multitrack: never listed.
    await publish(a, 'Sem música');
    expect(await listed()).toEqual({ items: [], truncated: false });

    const own = await publish(a, 'Versão B', { songId, versionId: 'v-b' });
    expect((await listed()).items).toEqual([{ songId, versionId: 'v-b', title: 'Canção', artist: '', count: 1 }]);
    await publish(a, 'Versão A', { songId, versionId: 'v-a' });
    // The first version of the song that has one, counting only what that version shows.
    expect((await listed()).items).toEqual([{ songId, versionId: 'v-a', title: 'Canção', artist: '', count: 1 }]);
    const whole = await publish(a, 'Música inteira', { songId });
    expect((await listed()).items).toEqual([{ songId, versionId: null, title: 'Canção', artist: '', count: 1 }]);
    // A version the song no longer has hides its recordings.
    await db.collection('songs').doc(songId).update({ versions: [{ id: 'v-b', name: 'v-b' }] });
    await readJson(await call(a, `/${whole}/link`, 'DELETE'));
    expect((await listed()).items).toEqual([{ songId, versionId: 'v-b', title: 'Canção', artist: '', count: 1 }]);
    await readJson(await call(a, `/${whole}/link`, 'PUT', a.adminToken, { songId }));

    expect((await call(a, '/songs', 'GET', b.memberToken)).status).toBe(403);
    // A record claiming a song of another ministry lists nothing.
    const foreign = await song(b);
    const recordings = db.collection('ministries').doc(a.ministryId).collection('audio_recordings');
    for (const doc of (await recordings.get()).docs) await doc.ref.update({ songId: foreign, versionId: null });
    await recordings.doc(own).update({ songId });
    await readJson(await call(a, `/${own}/archive`, 'POST'));
    expect((await listed()).items).toEqual([]);
  });

  it('pages the recordings of a song without being blocked by archived ones', async () => {
    const songId = await song(a);
    const ids = [await publish(a, 'Um', { songId }), await publish(a, 'Dois', { songId })].sort();
    const archived = await stored(a, ids[0]!);
    const batch = db.batch();
    for (let index = 0; index < 40; index += 1) {
      const id = index.toString(16).padStart(64, '0');
      batch.set(db.collection('ministries').doc(a.ministryId).collection('audio_recordings').doc(id), { ...archived, id, status: 'archived' });
    }
    await batch.commit();
    const first = await readJson<Page>(await call(a, `/?songId=${songId}&limit=1`, 'GET', a.memberToken));
    expect(first.items.map((item) => item.id)).toEqual([ids[0]]);
    const second = await readJson<Page>(await call(a, `/?songId=${songId}&limit=1&cursor=${first.nextCursor}`, 'GET', a.memberToken));
    expect(second.items.map((item) => item.id)).toEqual([ids[1]]);
    expect(second.nextCursor).toBeNull();
    const other = await song(a);
    await readJson(await call(a, `/?songId=${other}&limit=1&cursor=${first.nextCursor}`, 'GET', a.memberToken), 400);
  });
});
