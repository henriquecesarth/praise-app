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

/** About 30 s of silent MPEG-1 Layer III (128 kbps, 44.1 kHz, stereo); `padding` makes each file distinct. */
function mp3(padding: number) {
  const frame = Buffer.alloc(417);
  frame.writeUInt32BE(0xfffb9000);
  return Buffer.concat([...Array.from({ length: 1150 }, () => frame), Buffer.alloc(padding)]);
}

async function pageFor(browser: Browser, token: string) {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  await context.route('**/*', (route) => (new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort()));
  await context.addInitScript((value) => localStorage.setItem('praise_auth_token', value), token);
  // Keeps every audio context the page creates, to prove that leaving the song closes them.
  await context.addInitScript(() => {
    const created: AudioContext[] = [];
    const Native = window.AudioContext;
    Object.assign(window, { audioContexts: created, AudioContext: class extends Native {
      constructor(options?: AudioContextOptions) { super(options); created.push(this); }
    } });
  });
  return context.newPage();
}

test('importa uma multitrack a partir da música, ensaia na própria tela e vincula e desvincula pela Biblioteca', async ({ browser, request }) => {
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
  await adminPage.getByRole('button', { name: 'Publicar para o ministério' }).click();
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
  const sheet = memberPage.getByTestId('rehearsal-sheet');
  await expect(sheet).toContainText('Hino do Vínculo');
  await expect(sheet.getByRole('button', { name: 'Tocar' })).toBeEnabled({ timeout: 30_000 });
  await sheet.getByRole('button', { name: 'Tocar' }).click();
  await expect(sheet.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Mudo Bateria' }).click();
  if (shots) await memberPage.screenshot({ path: `${shots}/web-sheet.png` });

  await sheet.getByRole('button', { name: 'Minimizar e voltar para a cifra' }).click();
  const bar = memberPage.getByTestId('rehearsal-mini');
  await expect(bar).toContainText('2 faixas · bateria sem som');
  const time = memberPage.getByTestId('rehearsal-mini-time');
  const seconds = async () => { const [m, s] = (await time.textContent())!.split(' / ')[0]!.split(':').map(Number); return m! * 60 + s!; };
  const before = await seconds();
  await expect.poll(seconds).toBeGreaterThan(before);
  if (shots) await memberPage.screenshot({ path: `${shots}/web-mini.png` });

  await bar.getByRole('button', { name: 'Faixas ↑' }).click();
  await sheet.getByRole('button', { name: 'Tela cheia' }).click();
  const full = memberPage.getByTestId('rehearsal-full');
  await expect(full.getByRole('button', { name: 'Pausar' })).toBeVisible();
  if (shots) await memberPage.screenshot({ path: `${shots}/web-full.png` });
  await full.getByRole('button', { name: 'Voltar para a cifra' }).click();
  await expect(sheet.getByRole('button', { name: 'Pausar' })).toBeVisible();

  await memberPage.setViewportSize({ width: 1440, height: 900 });
  const desktop = memberPage.getByTestId('rehearsal-desktop');
  await expect(desktop.getByRole('button', { name: 'Pausar' })).toBeVisible();
  const left = (await desktop.boundingBox())!;
  const chords = (await memberPage.locator('.song-detail-layout').boundingBox())!;
  expect(chords.x).toBeGreaterThanOrEqual(left.x + left.width);
  if (shots) await memberPage.screenshot({ path: `${shots}/web-desktop.png` });
  await memberPage.setViewportSize({ width: 390, height: 844 });
  await expect(sheet.getByRole('button', { name: 'Pausar' })).toBeVisible();

  const contexts = () => memberPage.evaluate(() => (window as unknown as { audioContexts: AudioContext[] }).audioContexts.map((context) => context.state));
  expect(await contexts()).toContain('running');
  await sheet.getByRole('button', { name: 'Minimizar e voltar para a cifra' }).click();
  await memberPage.getByRole('button', { name: 'Voltar para músicas' }).click();
  await expect(bar).toHaveCount(0);
  await expect.poll(async () => (await contexts()).every((state) => state === 'closed')).toBe(true);
  await memberPage.goto(songRoute);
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
