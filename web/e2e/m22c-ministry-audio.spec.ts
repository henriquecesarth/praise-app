import { expect, test, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const AUTH = 'http://127.0.0.1:9098/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-emulator-key';
const FIRESTORE = 'http://127.0.0.1:8186/v1/projects/demo-louvaio-unit/databases/(default)/documents';
const audioRoute = '/ministerio/biblioteca-audio';
const trackIds = ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'];
// File names in the shape of an exported multitrack, in the order the form sorts them, with the suggested names.
const exported = [
  ['acoustic guitar', 'Violão'], ['bass', 'Baixo'], ['drums', 'Bateria'], ['guide', 'Guia'],
  ['guitar', 'Guitarra'], ['metronome', 'Click'], ['piano', 'Piano'], ['vocals', 'Voz'],
] as const;
const directPath = '/api/local/ministry-audio-objects/';

async function seed(request: APIRequestContext, path: string, values: Record<string, string>) {
  const fields = Object.fromEntries(Object.entries(values).map(([name, stringValue]) => [name, { stringValue }]));
  const response = await request.patch(`${FIRESTORE}/${path}`, { data: { fields } });
  expect(response.ok(), `emulator write to ${path.split('/')[0]}`).toBeTruthy();
}

async function createUser(request: APIRequestContext, label: string) {
  const email = `m22c-${randomUUID()}@example.test`;
  const response = await request.post(AUTH, {
    data: { email, password: randomUUID(), returnSecureToken: true },
  });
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

test('administrador publica uma multitrack de oito MP3 e outro membro a reproduz com um início comum', async ({ browser, request }) => {
  const admin = await createUser(request, 'Publicador M22-C');
  const member = await createUser(request, 'Membro M22-C');
  const ministryId = `m22c-${randomUUID()}`;
  const timestamp = new Date().toISOString();
  await seed(request, `ministries/${ministryId}`, {
    name: 'Ministério de Teste', owner_user_id: admin.uid, subscription_status: 'active',
    created_at: timestamp, updated_at: timestamp,
  });
  await seed(request, `ministry_members/${randomUUID()}`, {
    ministry_id: ministryId, user_id: member.uid, role: 'member', status: 'active', joined_at: timestamp,
  });

  const modelRequests: string[] = [];
  const controlRequests: Array<{ path: string; authenticated: boolean }> = [];
  const objectRequests: Array<{ method: string; signed: boolean; authenticated: boolean; cookies: boolean; conditional: boolean }> = [];
  const pageFor = async (token: string) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (url.pathname.startsWith(directPath) && (method === 'PUT' || method === 'GET')) {
        const headers = await route.request().allHeaders();
        objectRequests.push({
          method,
          signed: Boolean(url.search),
          authenticated: 'authorization' in headers,
          cookies: 'cookie' in headers,
          conditional: method === 'PUT' ? headers['if-none-match'] === '*' : /^".*"$/.test(headers['if-match'] ?? ''),
        });
      } else if (/\/audio-library\/(?:.*\/)?(?:upload-url|complete|playback)$/.test(url.pathname)) {
        controlRequests.push({ path: url.pathname, authenticated: Boolean((await route.request().allHeaders()).authorization?.startsWith('Bearer ')) });
      }
      if (/\.(?:onnx|wasm)(?:$|\?)/.test(url.pathname) || url.pathname.includes('demucs-separation.worker')) {
        modelRequests.push(url.pathname);
        await route.abort();
      } else if (url.hostname !== '127.0.0.1') {
        await route.abort();
      } else {
        await route.continue();
      }
    });
    await context.addInitScript((value) => {
      localStorage.setItem('praise_auth_token', value);
      const starts: number[] = [];
      (window as Window & { audioStarts?: number[] }).audioStarts = starts;
      const original = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
        starts.push(when ?? 0);
        original.call(this, when, offset, duration);
      };
      // The imported MP3 multitrack plays from one worklet node, which receives every track.
      const mixers: number[] = [];
      (window as Window & { mixerTracks?: number[] }).mixerTracks = mixers;
      const Worklet = window.AudioWorkletNode;
      window.AudioWorkletNode = class extends Worklet {
        constructor(audioContext: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
          super(audioContext, name, options);
          if (name !== 'louvaio-multitrack-mixer') return;
          const index = mixers.push(0) - 1;
          const post = this.port.postMessage.bind(this.port);
          this.port.postMessage = ((message: { type?: string; lengths?: number[] }, transfer?: Transferable[]) => {
            if (message.type === 'tracks') mixers[index] = message.lengths?.length ?? 0;
            post(message, transfer ?? []);
          }) as MessagePort['postMessage'];
        }
      };
    }, token);
    return { context, page: await context.newPage() };
  };

  const title = 'Gravação armazenada M22-C';
  const publisher = await pageFor(admin.token);
  try {
    const { page } = publisher;
    await page.goto(`http://127.0.0.1:4176${audioRoute}`);
    await page.getByRole('button', { name: 'Nova gravação' }).click();
    await page.getByLabel('Título', { exact: true }).fill(title);
    await page.getByLabel('Artista', { exact: true }).fill('Banda de teste');
    await page.getByLabel('Versão', { exact: true }).fill('Ensaio');
    await expect(page.getByRole('button', { name: 'Separar uma música localmente' })).toHaveCount(0);
    await page.getByTestId('audio-multitrack-files').setInputFiles(exported.map(([instrument], index) => ({
      name: `Hino-${instrument}-G major-120bpm-440hz.mp3`, mimeType: 'audio/mpeg', buffer: mp3(index + 1),
    })));
    for (const [index, [, name]] of exported.entries()) await expect(page.getByTestId(`audio-track-name-${index}`)).toHaveValue(name);
    const publish = page.getByRole('button', { name: 'Publicar para o ministério' });
    await expect(publish).toBeDisabled();
    await page.getByRole('checkbox', { name: 'Confirmo a publicação destas faixas no ministério' }).check();
    await publish.click();
    await expect(page.getByText(title, { exact: true })).toBeVisible({ timeout: 30_000 });
  } finally {
    await publisher.context.close();
  }

  const listener = await pageFor(member.token);
  try {
    const { page } = listener;
    await page.goto(`http://127.0.0.1:4176${audioRoute}`);
    await expect(page.getByText(title, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nova gravação' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Abrir mixer' }).click();
    await expect(page.getByTestId('m22b-mixer-status')).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
    for (const [index, id] of trackIds.entries()) await expect(page.getByTestId(`m22b-stem-channel-${id}`)).toContainText(exported[index]![1]);
    expect(controlRequests.filter(({ path }) => path.endsWith('/upload-url'))).toHaveLength(8);
    expect(controlRequests.filter(({ path }) => path.endsWith('/complete'))).toHaveLength(16);
    expect(controlRequests.filter(({ path }) => path.endsWith('/playback'))).toHaveLength(1);
    expect(controlRequests.every(({ authenticated }) => authenticated)).toBe(true);
    expect(objectRequests.map(({ method }) => method)).toEqual([...Array(8).fill('PUT'), ...Array(8).fill('GET')]);
    expect(objectRequests.every(({ authenticated, cookies, conditional, signed }) => !authenticated && !cookies && conditional && signed)).toBe(true);
    await page.getByTestId('m22b-mixer-play').click();
    await expect(page.getByTestId('m22b-mixer-status')).toHaveAttribute('data-state', 'playing');
    await expect(page.getByTestId('m22b-mixer-position')).not.toContainText('(frame 0/');
    // One common start: a single mixer node holds the eight tracks and no per-track source is started.
    expect(await page.evaluate(() => (window as Window & { mixerTracks?: number[] }).mixerTracks)).toEqual([8]);
    expect(await page.evaluate(() => (window as Window & { audioStarts?: number[] }).audioStarts)).toEqual([]);
    expect(modelRequests).toEqual([]);
  } finally {
    await listener.context.close();
  }
});
