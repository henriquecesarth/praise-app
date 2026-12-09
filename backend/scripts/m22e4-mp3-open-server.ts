/**
 * Local scenario for measuring how long the tablet takes to open one long MP3 recording (plan 2026-12-01, step 2a).
 * Boots the REAL Express app on loopback with the Firebase Auth/Firestore EMULATORS and the signed-object simulator
 * (no external service) and publishes the six MP3 stems of E4_STEMS_DIR (output of m22s3/encode-long-fixtures.ts)
 * through the real direct-transfer API.
 *
 *   NODE_ENV=test LOUVAIO_LOCAL_EMULATORS=1 MINISTRY_AUDIO_EMULATOR=1 MINISTRY_AUDIO_DIRECT_SIMULATOR=1
 *   FIREBASE_PROJECT_ID=demo-louvaio FIRESTORE_EMULATOR_HOST=127.0.0.1:<p> FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:<p>
 *   E4_STEMS_DIR=<dir> E4_STATE_FILE=<path> [E1_PORT=3107] npx --no-install tsx scripts/m22e4-mp3-open-server.ts
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ministryAudioSimulatorEnabled } from '../src/features/ministry_audio/ministry-audio.routes';

const PASSWORD = 'E1-Local-Pass-123!';

async function main() {
  if (!ministryAudioSimulatorEnabled(process.env) || process.env.MINISTRY_AUDIO_DIRECT_SIMULATOR !== '1' ||
      process.env.MINISTRY_AUDIO_R2_DEV === '1') {
    throw new Error('Isolation guard failed.');
  }
  const stemsDir = process.env.E4_STEMS_DIR;
  const stateFile = process.env.E4_STATE_FILE;
  if (!stemsDir || !stateFile) throw new Error('E4_STEMS_DIR and E4_STATE_FILE are required.');
  const port = Number(process.env.E1_PORT ?? 3107);
  const origin = `http://127.0.0.1:${port}`;
  const manifests = JSON.parse(readFileSync(path.join(stemsDir, 'manifests.json'), 'utf8')) as Array<{ id: string; sizeBytes: number; frames: number }>;

  // The simulator keeps at most 64 MiB by default; this scenario holds one long recording (staged and sealed). Lifted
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

  const runId = randomUUID();
  const users = new UserRepository();
  const admin = { email: `e4-admin-${runId.slice(0, 8)}@louvaio.test`, name: 'E1 Admin' };
  const member = { email: `e4-member-${runId.slice(0, 8)}@louvaio.test`, name: 'E1 Membro' };
  const adminId = (await users.createUser({ ...admin, password: PASSWORD })).id;
  const memberId = (await users.createUser({ ...member, password: PASSWORD })).id;
  const ministry = `m22e4-${runId}`;
  const batch = db.batch();
  batch.set(db.collection('ministries').doc(ministry), { name: 'Ministério E1 A', owner_user_id: adminId, audio_library: { enabled: true, granted_by: 'test', granted_at: '2026-01-01T00:00:00.000Z', reason: 'test' } });
  for (const [id, role] of [[adminId, 'admin'], [memberId, 'member']] as const) {
    batch.set(db.collection('ministry_members').doc(`${ministry}_${id}`), { ministry_id: ministry, user_id: id, role, status: 'active' });
  }
  await batch.commit();

  const signIn = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-local-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: admin.email, password: PASSWORD, returnSecureToken: true }),
  });
  const token = ((await signIn.json()) as { idToken?: string }).idToken;
  if (!token) throw new Error('Auth emulator sign-in failed.');
  const api = async <T>(suffix: string, body?: unknown): Promise<T> => {
    const response = await fetch(`${origin}/api/v1/ministries/${ministry}/audio-library${suffix}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Seed request failed: ${suffix.split('/').pop()} ${response.status} ${text.slice(0, 300)}`);
    return JSON.parse(text) as T;
  };

  const upload = await api<{ id: string }>('/uploads', {
    schemaVersion: 2, idempotencyKey: randomUUID(), confirmed: true, title: 'Gravação MP3 Longa', artist: 'Sinais Sintéticos',
    version: 'E4', model: { id: 'htdemucs_6s', version: '1.0.0' }, stems: manifests,
  });
  for (const stem of manifests) {
    const grant = await api<{ url: string; headers: Record<string, string>; attempt: number }>(`/uploads/${upload.id}/stems/${stem.id}/upload-url`);
    if (!grant.url.startsWith(`${origin}/`)) throw new Error('Seed target is not the local simulator.');
    const put = await fetch(grant.url, { method: 'PUT', headers: grant.headers, body: new Uint8Array(readFileSync(path.join(stemsDir, `${stem.id}.mp3`))) });
    if (!put.ok) throw new Error(`Seed PUT failed: ${put.status}`);
    await api(`/uploads/${upload.id}/stems/${stem.id}/complete`, { attempt: grant.attempt });
  }
  await api(`/uploads/${upload.id}/finalize`);

  writeFileSync(stateFile, JSON.stringify({
    port, password: PASSWORD, memberEmail: member.email, ministry, recordingId: upload.id,
    totalBytes: manifests.reduce((sum, s) => sum + s.sizeBytes, 0), frames: manifests[0]!.frames,
  }, null, 2));
  console.log(`E4_READY ${origin}`);
}

main().catch((error) => {
  console.error('E4_FAILED', error instanceof Error ? error.message : 'unknown');
  process.exit(1);
});
