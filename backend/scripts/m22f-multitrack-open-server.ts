/**
 * Local scenario for measuring an imported multitrack on the tablet. Boots the REAL Express app on loopback with the
 * Firebase Auth/Firestore EMULATORS and the signed-object simulator (no external service) and publishes the tracks of
 * E5_TRACKS_DIR (output of scripts/m22f-multitrack-fixtures.mjs) through the real direct-transfer API. The member, the
 * password and the ministry are fixed, so that the APK can be built before the emulators start.
 *
 *   NODE_ENV=test LOUVAIO_LOCAL_EMULATORS=1 MINISTRY_AUDIO_EMULATOR=1 MINISTRY_AUDIO_DIRECT_SIMULATOR=1
 *   FIREBASE_PROJECT_ID=demo-louvaio FIRESTORE_EMULATOR_HOST=127.0.0.1:<p> FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:<p>
 *   E5_TRACKS_DIR=<dir> [E1_PORT=3107] npx --no-install tsx scripts/m22f-multitrack-open-server.ts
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
  const tracksDir = process.env.E5_TRACKS_DIR;
  if (!tracksDir) throw new Error('E5_TRACKS_DIR is required.');
  const port = Number(process.env.E1_PORT ?? 3107);
  const origin = `http://127.0.0.1:${port}`;
  const tracks = JSON.parse(readFileSync(path.join(tracksDir, 'manifests.json'), 'utf8')) as Array<{ id: string; sizeBytes: number; frames: number }>;
  process.env.MINISTRY_AUDIO_DIRECT_SIMULATOR_ORIGIN = origin; // read when the app is imported

  // The simulator keeps at most 64 MiB by default; this scenario holds one long multitrack (staged and sealed). Lifted
  // for this process only, before the app builds its instance.
  const { SimulatedDirectStemStorage } = await import('../src/features/ministry_audio/simulated-direct-storage');
  type Upload = (this: { maxFixtureBytes: number }, ...args: unknown[]) => Promise<void>;
  const prototype = SimulatedDirectStemStorage.prototype as unknown as { upload: Upload };
  const upload0 = prototype.upload;
  prototype.upload = function upload(this: { maxFixtureBytes: number }, ...args: unknown[]) {
    this.maxFixtureBytes = 512 * 1024 * 1024;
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
  batch.set(db.collection('ministries').doc(MINISTRY), { name: 'Ministério E1 A', owner_user_id: adminId });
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

  const upload = await api<{ id: string }>('/uploads', {
    schemaVersion: 3, idempotencyKey: randomUUID(), confirmed: true, title: 'Multitrack Sintética', artist: 'Sinais Sintéticos',
    version: '8 faixas', stems: tracks,
  });
  for (const track of tracks) {
    const grant = await api<{ url: string; headers: Record<string, string>; attempt: number }>(`/uploads/${upload.id}/stems/${track.id}/upload-url`);
    if (!grant.url.startsWith(`${origin}/`)) throw new Error('Seed target is not the local simulator.');
    const put = await fetch(grant.url, { method: 'PUT', headers: grant.headers, body: new Uint8Array(readFileSync(path.join(tracksDir, `${track.id}.mp3`))) });
    if (!put.ok) throw new Error(`Seed PUT failed: ${put.status}`);
    await api(`/uploads/${upload.id}/stems/${track.id}/complete`, { attempt: grant.attempt });
  }
  await api(`/uploads/${upload.id}/finalize`);
  console.log(`E5_READY ${origin} recording=${upload.id}`);
}

main().catch((error) => {
  console.error('E5_FAILED', error instanceof Error ? error.message : 'unknown');
  process.exit(1);
});
