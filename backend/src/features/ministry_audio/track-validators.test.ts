import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import realCases from '../../../../shared/fixtures/ministry-audio-multitrack-v3/real-cases.json';
import { buildTrackManifest, requestHashOf } from './audio-manifest';
import { assertFinalKey, assertSealKeys } from './direct-storage';
import { selectUploadSchema, uploadV3Schema, type Mp3Track, type Track } from './ministry-audio.schema';
import { verifyStemBytes } from './stem-codec';
import { mpegCrc16, verifyTrack } from './track-validators';

const cases = realCases.map((entry) => ({ name: entry.name, manifest: entry.manifest as Track, bytes: Buffer.from(entry.base64, 'base64') }));
const byName = (name: string) => cases.find((entry) => entry.name === name)!;
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const chunked = (bytes: Buffer, size: number) =>
  Readable.from(Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) => bytes.subarray(i * size, (i + 1) * size)));
const redeclare = <T extends Track>(manifest: T, bytes: Buffer): T => ({ ...manifest, sizeBytes: bytes.length, sha256: sha(bytes) });
const check = (bytes: Buffer, manifest: Track, size = 4096) => verifyTrack(chunked(bytes, size), manifest, 422);

describe('multitrack validators (real ffmpeg bytes)', () => {
  it.each(cases)('accepts $name whatever the chunking', async ({ manifest, bytes }) => {
    for (const size of [1, 7, 997, bytes.length]) await expect(check(bytes, manifest, size)).resolves.toBeUndefined();
    await expect(verifyStemBytes(chunked(bytes, 512), manifest, 422)).resolves.toBeUndefined();
  });

  it.each(cases)('refuses $name with a changed byte, truncation or a wrong length', async ({ manifest, bytes }) => {
    const changed = Buffer.from(bytes);
    changed[changed.length - 200]! ^= 1;
    await expect(check(changed, manifest)).rejects.toMatchObject({ statusCode: 422 });
    const short = bytes.subarray(0, bytes.length - 300);
    await expect(check(short, redeclare(manifest, short))).rejects.toMatchObject({ statusCode: 422 });
    const frames = manifest.frames + 1152;
    await expect(check(bytes, { ...manifest, frames, durationSeconds: frames / manifest.sampleRate })).rejects.toBeTruthy();
  });

  it('refuses an MP3 whose rate or channel count differs from the declared one', async () => {
    const { manifest, bytes } = byName('mp3-cbr320-stereo-44100') as { manifest: Mp3Track; bytes: Buffer };
    await expect(check(bytes, { ...manifest, channels: 1 })).rejects.toMatchObject({ statusCode: 422 });
    await expect(check(bytes, { ...manifest, sampleRate: 48_000, durationSeconds: manifest.frames / 48_000 })).rejects.toBeTruthy();
  });

  it('refuses unknown bytes before the first frame or after the last one', async () => {
    const { manifest, bytes } = byName('mp3-cbr128-mono-48000-no-info');
    for (const dirty of [Buffer.concat([Buffer.from('junk-junk-junk'), bytes]), Buffer.concat([bytes, Buffer.from('junk-junk-junk')])]) {
      await expect(check(dirty, redeclare(manifest, dirty))).rejects.toMatchObject({ statusCode: 422 });
    }
    const padded = Buffer.concat([bytes, Buffer.alloc(100)]);
    await expect(check(padded, redeclare(manifest, padded))).resolves.toBeUndefined();
  });

  it('checks the CRC of a protected MPEG frame', async () => {
    const frame = Buffer.alloc(417); // MPEG-1 L3, 128 kbps, 44.1 kHz, stereo, protected
    frame.set([0xff, 0xfa, 0x90, 0x00]);
    frame.writeUInt16BE(mpegCrc16(mpegCrc16(0xffff, frame, 2, 4), frame, 6, 38), 4);
    const manifest = (bytes: Buffer): Mp3Track => ({
      id: 't1', name: 'Voz', codec: 'mp3', sampleRate: 44_100, channels: 2, frames: 1152,
      durationSeconds: 1152 / 44_100, sizeBytes: bytes.length, sha256: sha(bytes),
    });
    await expect(check(frame, manifest(frame))).resolves.toBeUndefined();
    const broken = Buffer.from(frame);
    broken[5]! ^= 1;
    await expect(check(broken, manifest(broken))).rejects.toMatchObject({ statusCode: 422 });
  });

  it('refuses a WAV that is not 16-bit stereo PCM or whose data offset is wrong', async () => {
    const { manifest, bytes } = byName('wav-stereo-48000-canonical');
    const bits = Buffer.from(bytes);
    bits.writeUInt16LE(24, 34);
    await expect(check(bits, redeclare(manifest, bits))).rejects.toMatchObject({ statusCode: 422 });
    await expect(check(bytes, { ...manifest, dataOffset: 46 } as Track)).rejects.toMatchObject({ statusCode: 422 });
  });
});

const track = (index: number, patch: Partial<Mp3Track> = {}): Mp3Track => ({
  id: `t${index + 1}` as Mp3Track['id'], name: `Faixa ${index + 1}`, codec: 'mp3', sampleRate: 44_100, channels: 2,
  frames: 1152 * 1000, durationSeconds: (1152 * 1000) / 44_100, sizeBytes: 500_000, sha256: 'a'.repeat(64), ...patch,
});
const tracks = (count: number) => Array.from({ length: count }, (_, index) => track(index));
const body = (stems: unknown[]) => ({ schemaVersion: 3, title: 'Música', artist: '', version: 'v1', idempotencyKey: 'k'.repeat(16), confirmed: true, stems });
const sized = (index: number, mpeg: number, sampleRate: 44_100 | 48_000 = 44_100) =>
  track(index, { frames: 1152 * mpeg, durationSeconds: (1152 * mpeg) / sampleRate, sampleRate, sizeBytes: 30_000_000 });

describe('upload schema v3', () => {
  const accepts = (stems: unknown[]) => uploadV3Schema.safeParse(body(stems)).success;

  it('takes 2 to 10 tracks', () => {
    expect([1, 2, 10, 11].map((count) => accepts(tracks(count)))).toEqual([false, true, true, false]);
    expect(selectUploadSchema(body(tracks(2)))).toBe(uploadV3Schema);
  });

  it('requires positional ids and distinct, clean names', () => {
    expect(accepts([track(1), track(0)])).toBe(false);
    expect(accepts([track(0, { name: 'Voz' }), track(1, { name: ' voz ' })])).toBe(false);
    expect(accepts([track(0, { name: '  ' }), track(1)])).toBe(false);
    expect(accepts([track(0, { name: 'a‮b' }), track(1)])).toBe(false);
    expect(accepts([track(0, { name: 'x'.repeat(41) }), track(1)])).toBe(false);
  });

  it('requires one format and one sample rate', () => {
    const wav = byName('wav-stereo-44100-list-chunk').manifest;
    expect(accepts([track(0), { ...wav, id: 't2', name: 'Baixo' }])).toBe(false);
    expect(accepts([sized(0, 1000), sized(1, 1089, 48_000)])).toBe(false);
  });

  it('allows up to 0.2 s of difference and 600 s of length', () => {
    // 0.2 s at 44.1 kHz is 8820 frames: seven MPEG frames fit, eight do not.
    expect(accepts([sized(0, 1000), sized(1, 1007)])).toBe(true);
    expect(accepts([sized(0, 1000), sized(1, 1008)])).toBe(false);
    const limit = Math.floor((600 * 44_100 + 4 * 1152) / 1152);
    expect(accepts([sized(0, limit), sized(1, limit)])).toBe(true);
    expect(accepts([sized(0, limit + 1), sized(1, limit + 1)])).toBe(false);
  });

  it('takes a 600 s WAV at 48 kHz that carries extra chunks, within the allowed bytes', () => {
    const frames = 48_000 * 600;
    const extra = 1024 * 1024;
    const wav = (id: 't1' | 't2', dataOffset: number, trailing: number) => ({
      id, name: id, codec: 'pcm_s16le', sampleRate: 48_000, channels: 2, frames, durationSeconds: 600,
      dataOffset, sizeBytes: dataOffset + frames * 4 + trailing, sha256: 'a'.repeat(64),
    });
    expect(accepts([wav('t1', 80, 26), wav('t2', extra, extra)])).toBe(true);
    expect(accepts([wav('t1', 80, 26), wav('t2', 80, extra + 2)])).toBe(false);
  });

  it('writes a schemaVersion 3 manifest whose hash ignores the client key order', () => {
    const parsed = uploadV3Schema.parse(body(tracks(3)));
    const manifest = buildTrackManifest('r'.repeat(64), 'v1', parsed.stems);
    expect(manifest).toMatchObject({ schemaVersion: 3, model: { id: 'imported' } });
    const shuffled = parsed.stems.map((stem) => Object.fromEntries(Object.entries(stem).reverse()) as Track);
    expect(requestHashOf(parsed, buildTrackManifest('r'.repeat(64), 'v1', shuffled))).toBe(requestHashOf(parsed, manifest));
  });

  it('binds storage keys to the track id', () => {
    const base = `ministry-audio/min/${'a'.repeat(64)}/t8`;
    expect(() => assertSealKeys(`staging/${base}/1.mp3`, `objects/${base}.mp3`, 't8', 'mp3')).not.toThrow();
    expect(() => assertFinalKey(`objects/ministry-audio/min/${'a'.repeat(64)}/t11.mp3`, undefined, 'mp3')).toThrow();
  });
});
