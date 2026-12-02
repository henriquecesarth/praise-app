/**
 * Synthetic imported multitrack for device measurements: 8 MP3 tracks of about 600 s with the ffmpeg on PATH. Every
 * track has its own quiet tone and the SAME 5 ms click at each whole second, so that alignment between tracks can be
 * measured in decoded audio and heard. One track is mono and the lengths differ by up to 0.1 s.
 *   node scripts/m22f-multitrack-fixtures.mjs <outDir> [seconds]
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [outDir, secondsArg] = process.argv.slice(2);
if (!outDir) throw new Error('usage: node scripts/m22f-multitrack-fixtures.mjs <outDir> [seconds]');
const seconds = Number(secondsArg ?? 600);
const names = ['Voz', 'Bateria', 'Baixo', 'Violão', 'Guitarra', 'Teclado', 'Click', 'Guia'];
const rate = 44_100;
mkdirSync(outDir, { recursive: true });

const manifests = names.map((name, index) => {
  const id = `t${index + 1}`;
  const channels = index === 1 ? 1 : 2;
  const duration = seconds - (index === 2 ? 0.1 : 0);
  const signal = `0.02*sin(2*PI*${110 * (index + 1)}*t)+0.12*sin(2*PI*2000*t)*lt(mod(t\\,1)\\,0.005)*gte(t\\,1)`;
  const exprs = channels === 2 ? `${signal}|${signal}` : signal;
  const file = path.join(outDir, `${id}.mp3`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=${exprs}:s=${rate}:d=${duration}`,
    '-c:a', 'libmp3lame', '-b:a', channels === 2 ? '256k' : '128k', file]);
  const packets = Number(execFileSync('ffprobe', ['-v', 'error', '-count_packets', '-select_streams', 'a:0',
    '-show_entries', 'stream=nb_read_packets', '-of', 'default=nw=1:nk=1', file]).toString().trim());
  const bytes = readFileSync(file);
  const frames = packets * 1152;
  console.log(`${id} ${name}: ${bytes.length} bytes, ${frames} frames`);
  return {
    id, name, codec: 'mp3', sampleRate: rate, channels, frames, durationSeconds: frames / rate,
    sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
  };
});

writeFileSync(path.join(outDir, 'manifests.json'), JSON.stringify(manifests, null, 2));
