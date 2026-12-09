/**
 * Local scenario for measuring and listening to imported multitracks. Boots the REAL Express app on loopback with the
 * Firebase Auth/Firestore EMULATORS and the signed-object simulator (no external service). Optionally publishes, through
 * the real direct-transfer API, the tracks of E5_TRACKS_DIR (output of scripts/m22f-multitrack-fixtures.mjs) and the
 * former six-stem recordings of E5_LEGACY_DIR. The member, the password and the ministry are fixed, so that the APK can
 * be built before the emulators start.
 *
 *   NODE_ENV=test LOUVAIO_LOCAL_EMULATORS=1 MINISTRY_AUDIO_EMULATOR=1 MINISTRY_AUDIO_DIRECT_SIMULATOR=1
 *   FIREBASE_PROJECT_ID=demo-louvaio FIRESTORE_EMULATOR_HOST=127.0.0.1:<p> FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:<p>
 *   [E5_TRACKS_DIR=<dir>] [E5_WAV_TRACKS_DIR=<dir>] [E5_LEGACY_DIR=<dir>] [CORS_ORIGIN=<web>] [E1_PORT=3107]
 *   npx --no-install tsx scripts/m22f-multitrack-open-server.ts
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ministryAudioSimulatorEnabled } from '../src/features/ministry_audio/ministry-audio.routes';

const PASSWORD = 'E1-Local-Pass-123!';
const MEMBER = 'e5-member@louvaio.test';
const ADMIN = 'e5-admin@louvaio.test';
const MINISTRY = 'm22f-multitrack';

async function main() {
  if (!ministryAudioSimulatorEnabled(process.env) || process.env.MINISTRY_AUDIO_DIRECT_SIMULATOR !== '1' ||
      process.env.MINISTRY_AUDIO_R2_DEV === '1') {
    throw new Error('Isolation guard failed.');
  }
  const tracksDir = process.env.E5_TRACKS_DIR; // absent: the multitracks are published by hand in the web app
  const legacyDir = process.env.E5_LEGACY_DIR; // optional: v1/ (WAV) and v2/ (MP3) six-stem folders with manifests.json
  const wavTracksDir = process.env.E5_WAV_TRACKS_DIR; // optional: an imported WAV multitrack (t<n>.wav, manifests.json)
  const port = Number(process.env.E1_PORT ?? 3107);
  const origin = `http://127.0.0.1:${port}`;
  const read = (dir: string) => JSON.parse(readFileSync(path.join(dir, 'manifests.json'), 'utf8')) as Array<{ id: string; sizeBytes: number; frames: number }>;
  process.env.MINISTRY_AUDIO_DIRECT_SIMULATOR_ORIGIN = origin; // read when the app is imported
  if (legacyDir) process.env.MINISTRY_AUDIO_LEGACY_PUBLICATION = '1'; // seeds recordings of the former six-stem formats

  // The web login form signs in by password through Google's endpoint. In this process that call goes to the Auth
  // emulator instead, with a placeholder key: nothing leaves the machine.
  process.env.FIREBASE_WEB_API_KEY = 'fake-local-key';
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => realFetch(typeof input === 'string'
    ? input.replace('https://identitytoolkit.googleapis.com/', `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/`)
    : input, init);

  // The simulator keeps at most 64 MiB by default; this scenario holds long multitracks (staged and sealed). Lifted
  // for this process only, before the app builds its instance.
  const { SimulatedDirectStemStorage } = await import('../src/features/ministry_audio/simulated-direct-storage');
  type Upload = (this: { maxFixtureBytes: number }, ...args: unknown[]) => Promise<void>;
  const prototype = SimulatedDirectStemStorage.prototype as unknown as { upload: Upload };
  const upload0 = prototype.upload;
  prototype.upload = function upload(this: { maxFixtureBytes: number }, ...args: unknown[]) {
    this.maxFixtureBytes = 2 * 1024 * 1024 * 1024;
    return upload0.apply(this, args);
  };
  const { default: app } = await import('../src/app');
  const { db } = await import('../src/lib/firebase');
  const { UserRepository } = await import('../src/repositories/UserRepository');
  const server = app.listen(port, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));

  const users = new UserRepository();
  const adminId = (await users.createUser({ email: ADMIN, name: 'E1 Admin', password: PASSWORD })).id;
  const memberId = (await users.createUser({ email: MEMBER, name: 'E1 Membro', password: PASSWORD })).id;
  const batch = db.batch();
  batch.set(db.collection('ministries').doc(MINISTRY), { name: 'Ministério E1 A', owner_user_id: adminId, audio_library: { enabled: true, granted_by: 'test', granted_at: '2026-01-01T00:00:00.000Z', reason: 'test' } });
  for (const [id, role] of [[adminId, 'admin'], [memberId, 'member']] as const) {
    batch.set(db.collection('ministry_members').doc(`${MINISTRY}_${id}`), { ministry_id: MINISTRY, user_id: id, role, status: 'active' });
  }
  await batch.commit();

  const signIn = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-local-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: ADMIN, password: PASSWORD, returnSecureToken: true }),
  });
  const token = ((await signIn.json()) as { idToken?: string }).idToken;
  if (!token) throw new Error('Auth emulator sign-in failed.');
  const api = async <T>(suffix: string, body?: unknown): Promise<T> => {
    const response = await fetch(`${origin}/api/v1/ministries/${MINISTRY}/audio-library${suffix}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Seed request failed: ${suffix.split('/').pop()} ${response.status} ${text.slice(0, 300)}`);
    return JSON.parse(text) as T;
  };

  const publish = async (dir: string, extension: 'mp3' | 'wav', body: Record<string, unknown>) => {
    const stems = read(dir);
    const upload = await api<{ id: string }>('/uploads', { ...body, idempotencyKey: randomUUID(), confirmed: true, artist: 'Sinais Sintéticos', stems });
    for (const stem of stems) {
      const grant = await api<{ url: string; headers: Record<string, string>; attempt: number }>(`/uploads/${upload.id}/stems/${stem.id}/upload-url`);
      if (!grant.url.startsWith(`${origin}/`)) throw new Error('Seed target is not the local simulator.');
      const put = await fetch(grant.url, { method: 'PUT', headers: grant.headers, body: new Uint8Array(readFileSync(path.join(dir, `${stem.id}.${extension}`))) });
      if (!put.ok) throw new Error(`Seed PUT failed: ${put.status}`);
      await api(`/uploads/${upload.id}/stems/${stem.id}/complete`, { attempt: grant.attempt });
    }
    await api(`/uploads/${upload.id}/finalize`);
    console.log(`E5_SEEDED ${String(body.title)} recording=${upload.id}`);
  };

  if (tracksDir) await publish(tracksDir, 'mp3', { schemaVersion: 3, title: 'Multitrack Sintética', version: '8 faixas' });
  if (wavTracksDir) await publish(wavTracksDir, 'wav', { schemaVersion: 3, title: 'Multitrack WAV', version: 'wav' });
  if (legacyDir) {
    const model = { id: 'htdemucs_6s', version: '1.0.0' };
    await publish(path.join(legacyDir, 'v1'), 'wav', { title: 'Gravação Antiga WAV', version: 'v1', model });
    await publish(path.join(legacyDir, 'v2'), 'mp3', { schemaVersion: 2, title: 'Gravação Antiga MP3', version: 'v2', model });
  }
  console.log(`E5_READY ${origin}`);
}

main().catch((error) => {
  console.error('E5_FAILED', error instanceof Error ? error.message : 'unknown');
  process.exit(1);
});
