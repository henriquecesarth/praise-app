// Streaming validators for the tracks of an imported multitrack (manifest schemaVersion 3). The files are published
// exactly as the admin sent them, so nothing here depends on a particular encoder or DAW; what is checked is that the
// bytes are what the manifest says they are (container, rate, channels, length, size and SHA-256).
//
// WAV: RIFF/WAVE with a 16-bit stereo PCM `fmt ` chunk before `data`; any other chunk before or after is ignored.
// MP3: MPEG-1 Layer III, 44.1/48 kHz, CBR or VBR, mono or stereo. ID3v2 before the audio and ID3v1/APE after it are
// accepted; anything else outside the frames, a truncated frame or a wrong frame CRC is refused.

import { createHash } from 'node:crypto';
import type { FileHandle } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { AppError } from '../../middleware/error-handler';
import { MPEG_L3_SAMPLES_PER_FRAME } from './audio-codec';
import { mp3TrackSchema, wavTrackSchema, type Mp3Track, type WavTrack } from './ministry-audio.schema';
import type { VerifyStats } from './storage';

const MAX_LEADING_PADDING = 64 * 1024;
const MAX_TRAILER_BYTES = 1024 * 1024;
const BITRATES_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const PCM_GUID_TAIL = Buffer.from('000000001000800000aa00389b71', 'hex');

export class TrackValidationError extends Error {}

const refuse = (why: string): never => { throw new TrackValidationError(why); };

interface ByteValidator {
  write(chunk: Buffer): void;
  finish(): void;
}

/** Walks the RIFF chunks up to `data`, which must start exactly at the declared offset. */
function checkWavHeader(header: Buffer, track: WavTrack): void {
  if (header.toString('latin1', 0, 4) !== 'RIFF' || header.toString('latin1', 8, 12) !== 'WAVE' ||
      header.readUInt32LE(4) !== track.sizeBytes - 8) refuse('contêiner RIFF');
  let offset = 12;
  let format = false;
  while (offset + 8 <= header.length) {
    const id = header.toString('latin1', offset, offset + 4);
    const size = header.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'data') {
      if (!format || body !== track.dataOffset || size !== track.frames * 4) refuse('bloco data');
      return;
    }
    if (body + size > header.length) refuse('bloco antes do áudio');
    if (id === 'fmt ') {
      if (format || size < 16) refuse('bloco fmt');
      let tag = header.readUInt16LE(body);
      if (tag === 0xfffe) {
        if (size < 40 || header.readUInt16LE(body + 18) !== 16 ||
            !header.subarray(body + 26, body + 40).equals(PCM_GUID_TAIL)) refuse('formato estendido');
        tag = header.readUInt16LE(body + 24);
      }
      if (tag !== 1 || header.readUInt16LE(body + 2) !== 2 || header.readUInt32LE(body + 4) !== track.sampleRate ||
          header.readUInt32LE(body + 8) !== track.sampleRate * 4 || header.readUInt16LE(body + 12) !== 4 ||
          header.readUInt16LE(body + 14) !== 16) refuse('PCM diferente de 16 bits estéreo');
      format = true;
    }
    offset = body + size + (size & 1);
  }
  refuse('bloco data ausente');
}

function wavValidator(track: WavTrack): ByteValidator {
  const header = Buffer.alloc(track.dataOffset);
  let seen = 0;
  return {
    write(chunk) {
      if (seen < header.length) {
        chunk.copy(header, seen, 0, header.length - seen);
        if (seen + chunk.length >= header.length) checkWavHeader(header, track);
      }
      seen += chunk.length;
    },
    finish() {
      if (seen < header.length) refuse('arquivo truncado');
    },
  };
}

/** CRC-16 of an MPEG frame (polynomial 0x8005, MSB first), continued over the given range. */
export function mpegCrc16(crc: number, bytes: Uint8Array, start: number, end: number): number {
  let value = crc;
  for (let index = start; index < end; index += 1) {
    value ^= bytes[index]! << 8;
    for (let bit = 0; bit < 8; bit += 1) value = value & 0x8000 ? ((value << 1) ^ 0x8005) & 0xffff : (value << 1) & 0xffff;
  }
  return value;
}

function mp3Validator(track: Mp3Track): ByteValidator {
  let carry: Buffer = Buffer.alloc(0);
  let skip = 0;
  let padding = 0;
  let framesSeen = 0;
  let audioFrames = 0;
  let trailer: Buffer[] | null = null;
  let trailerBytes = 0;

  const addTrailer = (bytes: Buffer) => {
    trailerBytes += bytes.length;
    if (trailerBytes > MAX_TRAILER_BYTES) refuse('bytes demais após o áudio');
    (trailer ??= []).push(Buffer.from(bytes));
  };

  /** Returns the bytes consumed, or 0 when more input is needed. */
  const step = (buffer: Buffer, at: number): number => {
    const available = buffer.length - at;
    if (framesSeen === 0) {
      if (available < 10) return 0;
      if (buffer.toString('latin1', at, at + 3) === 'ID3') {
        const size = buffer.subarray(at + 6, at + 10);
        if (size.some((byte) => (byte & 0x80) !== 0)) refuse('tag ID3v2');
        const footer = (buffer[at + 5]! & 0x10) !== 0 ? 10 : 0;
        const length = 10 + ((size[0]! << 21) | (size[1]! << 14) | (size[2]! << 7) | size[3]!) + footer;
        if (length <= available) return length;
        skip = length - available;
        return available;
      }
      if (buffer[at] === 0) {
        padding += 1;
        if (padding > MAX_LEADING_PADDING) refuse('preenchimento antes do áudio');
        return 1;
      }
    }
    if (available < 4) return 0;
    const b1 = buffer[at + 1]!;
    const b2 = buffer[at + 2]!;
    const b3 = buffer[at + 3]!;
    if (buffer[at] !== 0xff || (b1 & 0xe0) !== 0xe0) {
      if (framesSeen === 0) refuse('bytes antes do primeiro frame MPEG');
      addTrailer(buffer.subarray(at));
      return available;
    }
    if (((b1 >> 3) & 3) !== 3 || ((b1 >> 1) & 3) !== 1) refuse('não é MPEG-1 Layer III');
    const bitrate = BITRATES_KBPS[b2 >> 4] ?? 0;
    const rate = [44_100, 48_000][(b2 >> 2) & 3] ?? 0;
    if (bitrate === 0) refuse('bitrate não suportado');
    if (rate !== track.sampleRate) refuse('taxa de amostragem');
    const mono = (b3 >> 6) === 3;
    if ((mono ? 1 : 2) !== track.channels) refuse('quantidade de canais');
    const length = Math.floor((144 * bitrate * 1000) / rate) + ((b2 >> 1) & 1);
    if (available < length) return 0;
    const frame = buffer.subarray(at, at + length);
    const sideInfo = mono ? 17 : 32;
    if ((b1 & 1) === 0) {
      const crc = mpegCrc16(mpegCrc16(0xffff, frame, 2, 4), frame, 6, 6 + sideInfo);
      if (frame.readUInt16BE(4) !== crc) refuse('CRC de frame MPEG');
    }
    const tagAt = (offset: number) => frame.toString('latin1', offset, offset + 4);
    // An Info/Xing/VBRI first frame carries no audio and is not part of the track's timeline.
    const information = framesSeen === 0 &&
      (['Xing', 'Info'].includes(tagAt(4 + sideInfo)) || ['Xing', 'Info'].includes(tagAt(6 + sideInfo)) || tagAt(36) === 'VBRI');
    framesSeen += 1;
    if (!information) audioFrames += 1;
    return length;
  };

  return {
    write(whole) {
      let chunk = whole;
      if (skip > 0) {
        const skipped = Math.min(skip, chunk.length);
        skip -= skipped;
        chunk = chunk.subarray(skipped);
      }
      if (trailer) {
        addTrailer(chunk);
        return;
      }
      const buffer = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      let at = 0;
      while (at < buffer.length) {
        const used = step(buffer, at);
        if (used === 0) break;
        at += used;
      }
      carry = Buffer.from(buffer.subarray(at));
    },
    finish() {
      if (skip > 0) refuse('tag ID3v2 truncada');
      if (carry.length) {
        if (framesSeen === 0 || carry[0] === 0xff) refuse('frame MPEG truncado');
        addTrailer(carry);
      }
      checkTrailer(Buffer.concat(trailer ?? []));
      if (audioFrames === 0 || audioFrames * MPEG_L3_SAMPLES_PER_FRAME !== track.frames) refuse('quantidade de frames MPEG');
    },
  };
}

/** Accepted after the last frame: zero padding, an APE tag and an ID3v1 tag (optionally extended), in that order. */
function checkTrailer(bytes: Buffer): void {
  let end = bytes.length;
  const startsAt = (offset: number, magic: string) => offset >= 0 && bytes.toString('latin1', offset, offset + magic.length) === magic;
  if (startsAt(end - 128, 'TAG')) {
    end -= 128;
    if (startsAt(end - 227, 'TAG+')) end -= 227;
  }
  if (startsAt(end - 32, 'APETAGEX')) {
    const footer = end - 32;
    const length = bytes.readUInt32LE(footer + 12) + ((bytes.readUInt32LE(footer + 20) >>> 31) !== 0 ? 32 : 0);
    if (length >= 32 && length <= end) end -= length;
  }
  if (bytes.subarray(0, end).some((byte) => byte !== 0)) refuse('bytes desconhecidos após o áudio');
}

/** Same contract as `verifyWav`: `destination` receives bytes before the final checks, so discard it on failure. */
export async function verifyTrack(
  source: Readable,
  expected: WavTrack | Mp3Track,
  status: 409 | 422,
  destination?: FileHandle,
  stats?: VerifyStats,
): Promise<void> {
  const invalid = () => new AppError(status, `O stem ${expected.codec === 'mp3' ? 'MP3' : 'WAV'} não corresponde ao manifesto de áudio.`);
  if (!(expected.codec === 'mp3' ? mp3TrackSchema : wavTrackSchema).safeParse(expected).success) throw invalid();
  const hash = createHash('sha256');
  let sizeBytes = 0;
  let mark = stats ? performance.now() : 0;
  const lap = (field: keyof VerifyStats) => {
    if (!stats) return;
    const now = performance.now();
    stats[field] += now - mark;
    mark = now;
  };
  try {
    const validator = expected.codec === 'mp3' ? mp3Validator(expected) : wavValidator(expected);
    for await (const chunk of source.iterator({ destroyOnReturn: false })) {
      lap('waitMs');
      if (!Buffer.isBuffer(chunk) || sizeBytes + chunk.length > expected.sizeBytes) refuse('tamanho');
      sizeBytes += chunk.length;
      validator.write(chunk);
      hash.update(chunk);
      lap('hashMs');
      await destination?.writeFile(chunk);
      if (destination) lap('writeMs');
    }
    if (sizeBytes !== expected.sizeBytes) refuse('tamanho');
    validator.finish();
    if (hash.digest('hex') !== expected.sha256) refuse('SHA-256');
  } catch (error) {
    if (!(error instanceof TrackValidationError)) throw error;
    const failure = invalid();
    // Non-enumerable so it can never be serialized into an HTTP response.
    Object.defineProperty(failure, 'cause', { value: error, enumerable: false });
    throw failure;
  }
}
