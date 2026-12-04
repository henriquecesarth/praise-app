import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const AUTH = 'http://127.0.0.1:9098/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-emulator-key';
const FIRESTORE = 'http://127.0.0.1:8186/v1/projects/demo-louvaio-unit/databases/(default)/documents';
const API = 'http://127.0.0.1:4315/api/v1';
const shots = process.env.SONG_MULTITRACK_SHOTS;

async function seed(request: APIRequestContext, path: string, values: Record<string, string>) {
  const fields = Object.fromEntries(Object.entries(values).map(([name, stringValue]) => [name, { stringValue }]));
  const response = await request.patch(`${FIRESTORE}/${path}`, { data: { fields } });
  expect(response.ok(), `emulator write to ${path.split('/')[0]}`).toBeTruthy();
}

async function createUser(request: APIRequestContext, label: string) {
  const email = `song-mt-${randomUUID()}@example.test`;
  const response = await request.post(AUTH, { data: { email, password: randomUUID(), returnSecureToken: true } });
  expect(response.ok(), 'Auth Emulator signup').toBeTruthy();
  const { localId, idToken } = await response.json() as { localId: string; idToken: string };
  await seed(request, `users/${localId}`, { email, name: label, created_at: new Date().toISOString() });
  return { uid: localId, token: idToken };
}

/** About 3 s of silent MPEG-1 Layer III (128 kbps, 44.1 kHz, stereo); `padding` makes each file distinct. */
function mp3(padding: number) {
  const frame = Buffer.alloc(417);
  frame.writeUInt32BE(0xfffb9000);
  return Buffer.concat([...Array.from({ length: 115 }, () => frame), Buffer.alloc(padding)]);
}

async function pageFor(browser: Browser, token: string) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  await context.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await context.addInitScript((value) => localStorage.setItem('praise_auth_token', value), token);
  return context.newPage();
}

test('importa uma multitrack a partir da música, ensaia por ela e vincula e desvincula pela Biblioteca', async ({ browser, request }) => {
  const admin = await createUser(request, 'Publicador do vínculo');
  const member = await createUser(request, 'Membro do vínculo');
  const ministryId = `song-mt-${randomUUID()}`;
  const timestamp = new Date().toISOString();
  await seed(request, `ministries/${ministryId}`, {
    name: 'Ministério de Teste', owner_user_id: admin.uid, subscription_status: 'active', created_at: timestamp, updated_at: timestamp,
  });
  await seed(request, `ministry_members/${randomUUID()}`, {
    ministry_id: ministryId, user_id: member.uid, role: 'member', status: 'active', joined_at: timestamp,
  });
  const created = await request.post(`${API}/ministries/${ministryId}/songs`, {
    headers: { authorization: `Bearer ${admin.token}` }, data: {
      title: 'Hino do Vínculo', artist: 'Coral', original_key: 'G',
      versions: [{ id: 'v-original', name: 'Original', key: 'G' }, { id: 'v-coro', name: 'Coro', key: 'A' }],
    },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const songId = (await created.json() as { data: { id: string } }).data.id;
  const songRoute = `/repertorio/${songId}`;

  const adminPage = await pageFor(browser, admin.token);
  await adminPage.goto(songRoute);
  await adminPage.getByRole('button', { name: 'Importar multitrack' }).click();
  await adminPage.getByTestId('audio-multitrack-files').setInputFiles([
    { name: 'Hino-vocals.mp3', mimeType: 'audio/mpeg', buffer: mp3(1) },
    { name: 'Hino-drums.mp3', mimeType: 'audio/mpeg', buffer: mp3(2) },
  ]);
  await adminPage.getByRole('radio', { name: 'Música inteira (todas as versões)' }).check();
  await adminPage.getByRole('checkbox', { name: 'Confirmo a publicação destas faixas no ministério' }).check();
  await adminPage.getByRole('button', { name: 'Publicar gravação' }).click();
  await expect(adminPage.getByText('Multitrack publicada nesta música.')).toBeVisible({ timeout: 30_000 });
  await expect(adminPage.getByRole('button', { name: 'Ensaiar com multitrack' })).toBeVisible();
  if (shots) await adminPage.screenshot({ path: `${shots}/web-song-admin.png` });

  const memberPage = await pageFor(browser, member.token);
  await memberPage.goto(songRoute);
  const rehearse = memberPage.getByRole('button', { name: 'Ensaiar com multitrack' });
  await expect(rehearse).toBeVisible();
  await expect(memberPage.getByRole('button', { name: 'Importar multitrack' })).toHaveCount(0);
  if (shots) await memberPage.screenshot({ path: `${shots}/web-song-member.png` });
  const choir = memberPage.getByRole('tab', { name: /Coro/ });
  await choir.click();
  await expect(choir).toHaveAttribute('aria-selected', 'true');
  await rehearse.click();
  await expect(memberPage.getByRole('region', { name: 'Reprodução da gravação' })).toContainText('Hino do Vínculo');
  await expect(memberPage.getByRole('button', { name: 'Vincular a uma música' })).toHaveCount(0);
  await memberPage.getByRole('button', { name: 'Voltar à música' }).click();
  await expect(memberPage).toHaveURL(new RegExp(`${songRoute}\\?.*v-coro`));
  await expect(choir).toHaveAttribute('aria-selected', 'true');
  await expect(rehearse).toBeVisible();
  // The browser's own back does not bounce into the mixer again.
  await memberPage.goForward();
  await expect(memberPage.getByRole('region', { name: 'Reprodução da gravação' })).toBeVisible();
  await memberPage.goBack();
  await expect(rehearse).toBeVisible();

  await adminPage.goto('/ministerio/biblioteca-audio');
  await adminPage.getByRole('button', { name: 'Vincular a uma música' }).click();
  const current = adminPage.getByTestId('audio-song-link-current');
  await expect(current).toContainText('Vinculada a Hino do Vínculo');
  await adminPage.getByRole('button', { name: 'Desvincular' }).click();
  await expect(current).toHaveText('Sem música vinculada.');
  await memberPage.reload();
  await expect(memberPage.getByTestId('song-detail-chord-sheet').or(memberPage.getByTestId('music-stand-bar')).first()).toBeVisible();
  await expect(rehearse).toHaveCount(0);

  await adminPage.getByRole('combobox', { name: 'Música' }).selectOption(songId);
  await adminPage.getByRole('button', { name: 'Salvar vínculo' }).click();
  await expect(current).toContainText('Vinculada a Hino do Vínculo (todas as versões)');
  if (shots) await adminPage.screenshot({ path: `${shots}/web-library-link.png`, fullPage: true });
  await memberPage.reload();
  await expect(rehearse).toBeVisible();
});
