// Opening time and tab memory of the ministry mixer on a local scenario (Windows). Needs the Auth/Firestore emulators,
// backend/scripts/m22f-multitrack-open-server.ts and the web app (vite preview of a `--mode test` build).
//   node scripts/m22g-multitrack-web-measure.mjs [--runs 5] [--play 20] [--channel chrome|msedge] [--title <recording>]
// Memory is the private bytes of the tab's renderer process, sampled from outside the page. Every run uses a new browser.
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? fallback : args[at + 1];
};
const runs = Number(option('runs', 1));
const playSeconds = Number(option('play', 20));
const channel = option('channel', undefined);
const title = option('title', 'Multitrack Sintética');
const web = option('web', 'http://127.0.0.1:4176');
const AUTH = 'http://127.0.0.1:9098/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-local-key';

// The fixed member of the local emulator scenario.
const signIn = await fetch(AUTH, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'e5-member@louvaio.test', password: 'E1-Local-Pass-123!', returnSecureToken: true }),
});
const token = (await signIn.json()).idToken;
if (!token) throw new Error('Auth emulator sign-in failed.');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MB = (bytes) => Math.round(bytes / (1024 * 1024));

function sampler(pids) {
  const script = `$ids=@(${pids.join(',')}); while($true){ $o=[ordered]@{t=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()};` +
    ` Get-Process -Id $ids -ErrorAction SilentlyContinue | ForEach-Object { $o["p$($_.Id)"]=$_.PrivateMemorySize64 };` +
    ' [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); Start-Sleep -Milliseconds 150 }';
  const child = spawn('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]);
  const samples = [];
  let carry = '';
  child.stdout.on('data', (chunk) => {
    const lines = (carry + chunk).split(/\r?\n/);
    carry = lines.pop();
    for (const line of lines) if (line.startsWith('{')) samples.push(JSON.parse(line));
  });
  return { samples, stop: () => child.kill() };
}

async function liveAudioBuffers(session) {
  const prototype = await session.send('Runtime.evaluate', { expression: 'AudioBuffer.prototype' });
  const found = await session.send('Runtime.queryObjects', { prototypeObjectId: prototype.result.objectId });
  const summary = await session.send('Runtime.callFunctionOn', {
    objectId: found.objects.objectId, returnByValue: true,
    functionDeclaration: 'function () { return { count: this.length, bytes: this.reduce((n, b) => n + b.length * b.numberOfChannels * 4, 0) }; }',
  });
  await session.send('Runtime.releaseObject', { objectId: found.objects.objectId });
  return summary.result.value;
}

async function run(index) {
  const browser = await chromium.launch({ ...(channel ? { channel } : {}), args: ['--autoplay-policy=no-user-gesture-required'] });
  let memory;
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.addInitScript((value) => {
      localStorage.setItem('praise_auth_token', value);
      const marks = [];
      window.measureMarks = marks;
      const wrap = (proto, name) => {
        const original = proto[name];
        proto[name] = function (...input) {
          marks.push({ t: Date.now(), name: `${name}:start` });
          const result = original.apply(this, input);
          Promise.resolve(result).then(() => marks.push({ t: Date.now(), name: `${name}:end` }), () => {});
          return result;
        };
      };
      wrap(BaseAudioContext.prototype, 'decodeAudioData');
      wrap(BaseAudioContext.prototype, 'createBuffer');
    }, token);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${web}/ministerio/biblioteca-audio`);
    const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    await card.waitFor({ timeout: 30_000 });

    const browserSession = await browser.newBrowserCDPSession();
    const info = (await browserSession.send('SystemInfo.getProcessInfo')).processInfo;
    const renderers = info.filter((p) => p.type === 'renderer').map((p) => p.id);
    memory = sampler(info.map((p) => p.id));
    const session = await context.newCDPSession(page);
    await sleep(3000);

    const renderer = (sample) => Math.max(0, ...renderers.map((id) => sample[`p${id}`] ?? 0));
    const total = (sample) => Object.entries(sample).reduce((n, [key, value]) => key === 't' ? n : n + value, 0);
    const between = (from, to) => memory.samples.filter((s) => s.t >= from && s.t <= to);
    const peak = (from, to, of = renderer) => MB(Math.max(0, ...between(from, to).map(of)));
    const last = () => MB(renderer(memory.samples.at(-1)));

    const baseline = last();
    const clicked = Date.now();
    await card.getByRole('button', { name: 'Abrir mixer' }).click();
    await page.locator('[data-testid="m22b-mixer-status"][data-state="ready"]').waitFor({ timeout: 180_000 });
    const ready = Date.now();
    await sleep(2000);
    const readyMemory = last();

    const playFrom = Date.now();
    await page.getByTestId('m22b-mixer-play').click();
    await page.locator('[data-testid="m22b-mixer-status"][data-state="playing"]').waitFor({ timeout: 15_000 });
    await sleep(playSeconds * 1000);
    const playEnd = Date.now();
    const position = await page.getByTestId('m22b-mixer-position').textContent();

    await page.getByRole('button', { name: 'Fechar mixer' }).click();
    await sleep(5000);
    const closed = last();
    await session.send('HeapProfiler.collectGarbage');
    await sleep(3000);
    const closedAfterGc = last();
    const buffers = await liveAudioBuffers(session);

    const marks = await page.evaluate(() => window.measureMarks);
    const stages = marks.map((mark) => ({
      atMs: mark.t - clicked, stage: mark.name,
      tabMB: MB(renderer(memory.samples.find((s) => s.t >= mark.t) ?? memory.samples.at(-1))),
    }));
    return {
      run: index, openMs: ready - clicked, baselineMB: baseline, openPeakMB: peak(clicked, ready), readyMB: readyMemory,
      playPeakMB: peak(playFrom, playEnd), closedMB: closed, closedAfterGcMB: closedAfterGc,
      allProcessesPeakMB: peak(clicked, playEnd, total), liveAudioBuffersAfterClose: buffers, position, errors,
      version: browser.version(), stages: args.includes('--stages') ? stages : undefined,
    };
  } finally {
    memory?.stop();
    await browser.close();
  }
}

const results = [];
for (let index = 1; index <= runs; index += 1) {
  const result = await run(index);
  console.log(JSON.stringify(result));
  results.push(result);
}
const median = (key) => [...results.map((r) => r[key])].sort((a, b) => a - b)[Math.floor(results.length / 2)];
console.log(`MEDIAN openMs=${median('openMs')} openPeakMB=${median('openPeakMB')} readyMB=${median('readyMB')} playPeakMB=${median('playPeakMB')}`);
