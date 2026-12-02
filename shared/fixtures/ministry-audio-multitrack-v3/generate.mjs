// Regenerates real-cases.json with the ffmpeg on PATH: short synthetic tones in the shapes an imported multitrack can
// take. The expected facts come from ffprobe/ffmpeg, never from the validators under test.
//   node shared/fixtures/ministry-audio-multitrack-v3/generate.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'louvaio-v3-fixtures-'));
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
const tone = (rate, channels) => ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=${rate}:duration=0.3`, '-ac', String(channels)];
const probe = (path, entries) => execFileSync('ffprobe', ['-v', 'error', '-count_packets', '-select_streams', 'a:0',
  '-show_entries', entries, '-of', 'default=nw=1:nk=1', path]).toString().trim();
const tags = ['-metadata', 'title=Faixa', '-metadata', 'artist=Teste', '-write_id3v1', '1'];

const cases = [
  { name: 'mp3-cbr320-stereo-44100', file: 'a.mp3', rate: 44_100, channels: 2, args: ['-c:a', 'libmp3lame', '-b:a', '320k'] },
  { name: 'mp3-vbr-stereo-44100-id3', file: 'b.mp3', rate: 44_100, channels: 2, args: ['-c:a', 'libmp3lame', '-q:a', '4', ...tags] },
  { name: 'mp3-cbr128-mono-48000-no-info', file: 'c.mp3', rate: 48_000, channels: 1, args: ['-c:a', 'libmp3lame', '-b:a', '128k', '-write_xing', '0', '-id3v2_version', '0'] },
  { name: 'wav-stereo-44100-list-chunk', file: 'd.wav', rate: 44_100, channels: 2, args: ['-c:a', 'pcm_s16le', ...tags.slice(0, 4)] },
  { name: 'wav-stereo-48000-canonical', file: 'e.wav', rate: 48_000, channels: 2, args: ['-c:a', 'pcm_s16le', '-bitexact', '-map_metadata', '-1'] },
];

const result = cases.map(({ name, file, rate, channels, args }) => {
  const path = join(work, file);
  ffmpeg(...tone(rate, channels), ...args, path);
  const bytes = readFileSync(path);
  const mp3 = file.endsWith('.mp3');
  const frames = mp3 ? Number(probe(path, 'stream=nb_read_packets')) * 1152 : Number(probe(path, 'stream=duration_ts'));
  const base = {
    id: 't1', name: 'Voz', codec: mp3 ? 'mp3' : 'pcm_s16le', sampleRate: rate, channels, frames,
    durationSeconds: frames / rate, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  return { name, manifest: mp3 ? base : { ...base, dataOffset: bytes.indexOf('data') + 8 }, base64: bytes.toString('base64') };
});

writeFileSync(join(here, 'real-cases.json'), `${JSON.stringify(result, null, 1)}\n`);
rmSync(work, { recursive: true, force: true });
console.log(result.map(({ name, manifest }) => `${name}: ${manifest.sizeBytes} bytes, ${manifest.frames} frames`).join('\n'));
