import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { installMockApi, seedAuthenticatedSession } from './mock-api';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

// Update flow across two builds that follow each other. The builds are made by the caller (vite build --mode test) and given by env:
//   PWA_E2E_OLD  the build the installed app comes from before this change (service worker of the old design)
//   PWA_E2E_NEW  the build with the update checks and the notice
//   PWA_E2E_NEXT the build published after NEW (any change)
// The server mimics Vercel's cache headers and swaps which build it serves; no cache is ever cleared by the tests.
const OLD = process.env.PWA_E2E_OLD, NEW = process.env.PWA_E2E_NEW, NEXT = process.env.PWA_E2E_NEXT;
test.skip(!OLD || !NEW || !NEXT, 'set PWA_E2E_OLD, PWA_E2E_NEW and PWA_E2E_NEXT to the build folders');
test.describe.configure({ mode: 'serial' });

const types: Record<string, string> = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.wav': 'audio/wav', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };
let server: http.Server; let base: string; let current = ''; let delayRoot = 0;
const link = path.join(os.tmpdir(), `pwa-e2e-${process.pid}`);
const serve = (dir: string) => { fs.rmSync(link, { force: true }); fs.symlinkSync(dir, link); current = dir; };

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const root = fs.realpathSync(link);
    const url = new URL(req.url ?? '/', 'http://x');
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    const send = () => { res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'public, max-age=0, must-revalidate' }); res.end(fs.readFileSync(file)); };
    if (delayRoot && url.pathname === '/') setTimeout(send, delayRoot); else send();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
test.afterAll(async () => { server.close(); fs.rmSync(link, { force: true }); });

const entry = (page: Page) => page.evaluate(() => [...document.scripts].map(s => s.src.split('/').pop()).find(n => n?.startsWith('index-')) ?? '');
const buildOf = (dir: string) => /assets\/(index-[^"]+\.js)/.exec(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'))![1];
async function install(browser: Browser, dir: string, signedIn = false): Promise<{ context: BrowserContext; page: Page }> {
  serve(dir);
  const context = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  if (signedIn) { await seedAuthenticatedSession(page, 'light'); await installMockApi(page); }
  await page.goto(`${base}/cifras/x`);
  await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then(r => r?.active?.state === 'activated'));
  // a page opened before the worker took over stays uncontrolled; reload until the open page is controlled
  for (let attempt = 0; attempt < 4 && !(await page.evaluate(() => !!navigator.serviceWorker.controller)); attempt++) {
    await page.waitForTimeout(500);
    await page.reload();
  }
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  return { context, page };
}
const waiting = (page: Page) => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);

test('installed app of the old design is moved to the next build through its own notice, without clearing anything', async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await install(browser, OLD!, true); // the old design's notice lives inside the signed-in app
  expect(await entry(page)).toBe(buildOf(OLD!));
  serve(NEW!); // published
  await page.reload(); // any navigation lets the old worker find the new one
  await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then(r => !!r?.waiting));
  // the old app shows its own banner; accepting it activates the waiting worker and reloads
  await page.getByRole('button', { name: 'Atualizar' }).click();
  await page.waitForFunction((expected) => [...document.scripts].some(s => s.src.endsWith(expected)), buildOf(NEW!));
  await context.close();
});

test('new build: "/" is fetched from the network first, so a published build shows up on the next open', async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await install(browser, NEW!);
  serve(NEXT!);
  await page.goto(`${base}/`);
  expect(await entry(page)).toBe(buildOf(NEXT!)); // before: the precached (old) index.html
  await context.close();
});

test('the open app notices a new build when it returns to the foreground and offers it; the update happens only when asked', async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await install(browser, NEW!);
  await page.clock.install();
  serve(NEXT!);
  await page.clock.fastForward('06:00'); // past the minimum gap
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.getByTestId('pwa-update-notice')).toBeVisible({ timeout: 20_000 });
  expect(await entry(page)).toBe(buildOf(NEW!)); // nothing reloaded by itself
  await page.getByRole('button', { name: 'Atualizar' }).click();
  await page.waitForFunction((expected) => [...document.scripts].some(s => s.src.endsWith(expected)), buildOf(NEXT!));
  await context.close();
});

test('pending work postpones the notice and updating in one tab never reloads another', async ({ browser }) => {
  test.setTimeout(150_000);
  const { context, page: a } = await install(browser, NEW!);
  const b = await context.newPage();
  await b.goto(`${base}/cifras/x`);
  await b.waitForFunction(() => !!navigator.serviceWorker.controller);
  // tab A: a form with typed changes
  await a.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<form id="pending" style="position:fixed;top:0;left:0;z-index:99999"><input id="f" aria-label="campo"></form>'); (window as unknown as { __stay: number }).__stay = 1; });
  await a.getByLabel('campo').fill('mudança não salva');
  serve(NEXT!);
  for (const p of [a, b]) {
    await p.clock.install();
    await p.clock.fastForward('06:00');
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  }
  await expect(b.getByTestId('pwa-update-notice')).toBeVisible({ timeout: 20_000 });
  await expect(a.getByTestId('pwa-update-notice')).toHaveCount(0); // postponed: it has pending changes
  await b.getByRole('button', { name: 'Atualizar' }).click();
  await b.waitForFunction((expected) => [...document.scripts].some(s => s.src.endsWith(expected)), buildOf(NEXT!));
  await a.waitForTimeout(1500);
  expect(await a.evaluate(() => (window as unknown as { __stay?: number }).__stay)).toBe(1); // tab A was not reloaded
  expect(await a.getByLabel('campo').inputValue()).toBe('mudança não salva');
  // once the form is submitted/removed the notice shows in A
  await a.evaluate(() => document.getElementById('pending')!.remove());
  await expect(a.getByTestId('pwa-update-notice')).toBeVisible({ timeout: 10_000 });
  await context.close();
});

test('slow network: "/" gives up after ~3 s and opens from what the device has; offline still opens the app', async ({ browser }) => {
  test.setTimeout(120_000);
  const { context, page } = await install(browser, NEW!);
  delayRoot = 8000; // cold: nothing fetched from "/" before
  const started = Date.now();
  await page.goto(`${base}/`);
  const took = Date.now() - started;
  delayRoot = 0;
  expect(took).toBeLessThan(6000);
  expect(await page.locator('#root').count()).toBe(1);
  await context.setOffline(true);
  await page.goto(`${base}/`);
  expect(await page.locator('#root').count()).toBe(1); // the shell, offline
  await page.goto(`${base}/cifras/x`);
  await expect(page.locator('body')).toContainText(/offline|sem conexão/i);
  await context.setOffline(false);
  await context.close();
});

test('a lazy screen that cannot load after a deploy (preload error) offers the update; no blank page, no reload loop', async ({ browser }) => {
  test.setTimeout(60_000);
  const { context, page } = await install(browser, NEW!);
  const navigations: string[] = [];
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations.push(frame.url()); });
  await page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError')));
  await expect(page.getByTestId('pwa-update-notice')).toContainText('Uma tela não carregou');
  await page.waitForTimeout(3000);
  expect(navigations).toHaveLength(0);
  await context.close();
});

test('only real sound postpones the notice: an idle running AudioContext does not, a playing oscillator does', async ({ browser }) => {
  test.setTimeout(90_000);
  const { context, page } = await install(browser, NEW!);
  await page.evaluate(async () => {
    const w = window as unknown as { __ctx: AudioContext; __osc?: OscillatorNode };
    w.__ctx = new AudioContext();
    await w.__ctx.resume();
  });
  expect(await page.evaluate(() => (window as unknown as { __ctx: AudioContext }).__ctx.state)).toBe('running');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('praise:pwa-stale')));
  await expect(page.getByTestId('pwa-update-notice')).toBeVisible({ timeout: 5000 }); // running but silent
  await page.evaluate(() => {
    const w = window as unknown as { __ctx: AudioContext; __osc?: OscillatorNode };
    const osc = w.__ctx.createOscillator();
    osc.connect(w.__ctx.destination);
    osc.start();
    w.__osc = osc;
  });
  await expect(page.getByTestId('pwa-update-notice')).toHaveCount(0, { timeout: 5000 }); // sound is playing
  await page.evaluate(() => (window as unknown as { __osc: OscillatorNode }).__osc.stop());
  await expect(page.getByTestId('pwa-update-notice')).toBeVisible({ timeout: 8000 }); // and back when it ends
  await context.close();
});
