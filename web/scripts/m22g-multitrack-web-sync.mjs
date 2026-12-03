// Alignment of the streaming multitrack mixer in a real browser: the output of the mixer worklet, captured while playing,
// against the sum of every track decoded whole by `decodeAudioData`. A track shifted by one sample would not match.
// Same local scenario as m22g-multitrack-web-measure.mjs.
//   node scripts/m22g-multitrack-web-sync.mjs <fixturesDir> [--channel chrome|msedge]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const [fixtures, ...rest] = process.argv.slice(2);
if (!fixtures) throw new Error('usage: m22g-multitrack-web-sync.mjs <fixturesDir>');
const channel = rest[0] === '--channel' ? rest[1] : undefined;
const web = 'http://127.0.0.1:4176';
const manifests = JSON.parse(readFileSync(path.join(fixtures, 'manifests.json'), 'utf8'));
const rate = manifests[0].sampleRate;
const total = Math.max(...manifests.map((m) => m.frames));
const WINDOW = 2 * rate;
// From the start, around the clicks at 1, 300 and 599 s (unaligned seek targets), and into the end of the song.
const targets = [0, rate - 22_051, 300 * rate - 22_077, 599 * rate - 22_099, total - rate];

const signIn = await fetch('http://127.0.0.1:9098/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-local-key', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'e5-member@louvaio.test', password: 'E1-Local-Pass-123!', returnSecureToken: true }),
});
const token = (await signIn.json()).idToken;
if (!token) throw new Error('Auth emulator sign-in failed.');

const browser = await chromium.launch({ ...(channel ? { channel } : {}), args: ['--autoplay-policy=no-user-gesture-required'] });
let failed = false;
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.addInitScript((value) => {
    localStorage.setItem('praise_auth_token', value);
    const Original = window.AudioWorkletNode;
    window.AudioWorkletNode = class extends Original {
      constructor(audioContext, name, options) {
        super(audioContext, name, options);
        if (name === 'louvaio-multitrack-mixer') window.mixerNode = this;
      }
    };
  }, token);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/__reference/*', (route) => route.fulfill({
    body: readFileSync(path.join(fixtures, route.request().url().split('/').pop())), contentType: 'audio/mpeg',
  }));
  await page.goto(`${web}/ministerio/biblioteca-audio`);

  // The reference windows: every track decoded whole, one at a time, summed.
  const decoded = await page.evaluate(async ({ ids, sampleRate, starts, length }) => {
    window.reference = starts.map(() => [new Float32Array(length), new Float32Array(length)]);
    const lengths = [];
    for (const id of ids) {
      const bytes = await (await fetch(`/__reference/${id}.mp3`)).arrayBuffer();
      const audio = await new OfflineAudioContext(2, 1, sampleRate).decodeAudioData(bytes);
      lengths.push(audio.length);
      starts.forEach((start, w) => {
        for (let side = 0; side < 2; side += 1) {
          const source = audio.getChannelData(Math.min(side, audio.numberOfChannels - 1));
          const sum = window.reference[w][side];
          for (let i = 0; i < length && start + i < source.length; i += 1) sum[i] += source[start + i];
        }
      });
    }
    return lengths;
  }, { ids: manifests.map((m) => m.id), sampleRate: rate, starts: targets, length: WINDOW });
  console.log(`REFERENCE tracks=${decoded.length} samples=${decoded.join(',')}`);

  const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Multitrack Sintética', exact: true }) });
  await card.getByRole('button', { name: 'Abrir mixer' }).click();
  const status = (state) => page.locator(`[data-testid="m22b-mixer-status"][data-state="${state}"]`).waitFor({ timeout: 60_000 });
  await status('ready');
  const streaming = await page.evaluate(async () => {
    const node = window.mixerNode;
    if (!node) return false;
    const source = `registerProcessor('capture', class extends AudioWorkletProcessor {
      constructor() { super(); this.left = 0; this.port.onmessage = (e) => { this.left = e.data; this.l = new Float32Array(e.data); this.r = new Float32Array(e.data); this.at = 0; }; }
      process(inputs) {
        const input = inputs[0];
        if (this.at < this.left && input.length) {
          const n = Math.min(input[0].length, this.left - this.at);
          this.l.set(input[0].subarray(0, n), this.at); this.r.set(input[1].subarray(0, n), this.at); this.at += n;
          if (this.at >= this.left) this.port.postMessage([this.l, this.r]);
        }
        return true;
      }
    });`;
    await node.context.audioWorklet.addModule(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
    window.capture = new AudioWorkletNode(node.context, 'capture', { outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
    node.connect(window.capture);
    window.capture.connect(node.context.destination);
    return true;
  });
  if (!streaming) throw new Error('The streaming mixer was not used.');

  const slider = page.getByTestId('m22b-mixer-seek');
  for (const [w, target] of targets.entries()) {
    if (target > 0) await slider.fill(String(target));
    await page.waitForTimeout(1500); // the window of the new position is decoded while paused
    const length = WINDOW + rate; // room for the silence before the first rendered quantum
    await page.evaluate((samples) => {
      window.captured = new Promise((resolve) => { window.capture.port.onmessage = (e) => resolve(e.data); });
      window.capture.port.postMessage(samples);
    }, length);
    await page.getByTestId('m22b-mixer-play').click();
    const result = await page.evaluate(async ({ w, expected }) => {
      const [left, right] = await window.captured;
      const [refLeft, refRight] = window.reference[w];
      const first = (a, b) => a.findIndex((v, i) => v !== 0 || b[i] !== 0);
      const heard = first(left, right);
      const wanted = first(refLeft, refRight);
      const offset = heard - wanted;
      const n = Math.min(expected, refLeft.length, left.length - offset);
      let worst = 0;
      let at = -1;
      for (let i = 0; i < n; i += 1) {
        const d = Math.max(Math.abs(left[offset + i] - refLeft[i]), Math.abs(right[offset + i] - refRight[i]));
        if (d > worst) { worst = d; at = i; }
      }
      let peak = 0;
      for (let i = 0; i < n; i += 1) peak = Math.max(peak, Math.abs(refLeft[i]));
      return { offset, compared: n, worst, at, peak };
    }, { w, expected: Math.min(WINDOW, total - target - 600) });
    const ok = result.worst < 1e-4 && result.peak > 0.05;
    failed ||= !ok;
    console.log(`WINDOW from=${target} compared=${result.compared} maxDifference=${result.worst.toExponential(2)} at=${result.at} referencePeak=${result.peak.toFixed(3)} ${ok ? 'PASS' : 'FAIL'}`);
    if (target + WINDOW + rate >= total) {
      await status('ready');
      console.log(`END ${await page.getByTestId('m22b-mixer-position').textContent()}`);
    } else {
      await page.getByTestId('m22b-mixer-pause').click();
      const position = () => page.getByTestId('m22b-mixer-position').textContent();
      await page.waitForTimeout(300);
      const paused = await position();
      await page.waitForTimeout(700);
      if (await position() !== paused) { failed = true; console.log('PAUSE moved FAIL'); }
    }
  }
  console.log(`ERRORS ${errors.length ? errors.join(' | ') : 'none'} browser=${browser.version()}`);
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
