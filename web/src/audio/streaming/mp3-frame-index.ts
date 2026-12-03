// Frame index of one MP3 track of an imported multitrack, built before any audio is decoded. It mirrors the server
// contract (backend `track-validators.ts`) and the Android `ImportedMp3Indexer`: MPEG-1 Layer III, 44.1/48 kHz, CBR or
// VBR, mono or stereo; ID3v2 and zero padding before the audio, a tag after it. An Info/Xing/VBRI frame is not audio.
import { MINISTRY_MP3_EXTRA_FRAMES } from '../ministry-audio-contract';

export const MP3_SAMPLES_PER_FRAME = 1152;
/** Samples a Layer III decoder adds before the first encoded sample; WebCodecs returns them (raw output). */
export const MP3_DECODER_DELAY = 529;

const MAX_LEADING_PADDING = 64 * 1024;
const MAX_TRAILER_BYTES = 1024 * 1024;
const BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const TAG_WRITERS = ['LAME', 'Lavc', 'Lavf'];

export interface Mp3FrameIndex {
  channels: 1 | 2;
  /** Audio frames of the stream. */
  frameCount: number;
  /** Byte offset of every audio frame, plus the end of the last one. */
  offsets: Uint32Array;
  /** Raw decoder samples to drop before the first sample of the mix: the tag delay plus the decoder delay. */
  skipSamples: number;
  /** Mix samples this track has audio for; the rest of the mix is silence. */
  audioSamples: number;
}

export class Mp3IndexError extends Error {}

const invalid = (why: string) => new Mp3IndexError(`MP3 inválido: ${why}.`);

const text = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));

/** `frames` is the manifest value: MPEG audio frames × 1152. */
export function indexMp3Track(bytes: Uint8Array, sampleRate: number, frames: number): Mp3FrameIndex {
  if (sampleRate !== 44100 && sampleRate !== 48000) throw invalid('taxa');
  if (!Number.isInteger(frames) || frames <= 0 || frames % MP3_SAMPLES_PER_FRAME !== 0) throw invalid('duração');
  const count = frames / MP3_SAMPLES_PER_FRAME;
  const size = bytes.length;

  let at = 0;
  let padding = 0;
  while (at + 10 <= size) {
    if (text(bytes, at, 3) === 'ID3') {
      if (bytes.subarray(at + 6, at + 10).some((value) => value & 0x80)) throw invalid('tag ID3v2');
      const footer = bytes[at + 5]! & 0x10 ? 10 : 0;
      const length = 10 + ((bytes[at + 6]! << 21) | (bytes[at + 7]! << 14) | (bytes[at + 8]! << 7) | bytes[at + 9]!) + footer;
      if (at + length > size) throw invalid('tag ID3v2 truncada');
      at += length;
    } else if (bytes[at] === 0) {
      if (++padding > MAX_LEADING_PADDING) throw invalid('preenchimento antes do áudio');
      at += 1;
    } else break;
  }

  const offsets = new Uint32Array(count + 1);
  let audio = 0;
  let seen = 0;
  let channels: 0 | 1 | 2 = 0;
  let delay = 0;
  let trim = 0;
  while (at + 4 <= size) {
    const b1 = bytes[at + 1]!;
    if (bytes[at] !== 0xff || (b1 & 0xe0) !== 0xe0) break;
    if (((b1 >> 3) & 3) !== 3 || ((b1 >> 1) & 3) !== 1) throw invalid('não é MPEG-1 Layer III');
    const b2 = bytes[at + 2]!;
    const bitrate = BITRATES[b2 >> 4]!;
    const rate = ((b2 >> 2) & 3) === 0 ? 44100 : ((b2 >> 2) & 3) === 1 ? 48000 : 0;
    if (!bitrate) throw invalid('bitrate');
    if (rate !== sampleRate) throw invalid('taxa');
    const own = bytes[at + 3]! >> 6 === 3 ? 1 : 2;
    if (channels !== 0 && own !== channels) throw invalid('canais');
    channels = own;
    const length = Math.floor((144 * bitrate * 1000) / rate) + ((b2 >> 1) & 1);
    if (at + length > size) throw invalid('frame truncado');
    const side = own === 1 ? 17 : 32;
    const tagAt = seen === 0 ? [4 + side, 6 + side].find((o) => ['Xing', 'Info'].includes(text(bytes, at + o, 4))) : undefined;
    if (seen === 0 && (tagAt !== undefined || text(bytes, at + 36, 4) === 'VBRI')) {
      if (tagAt !== undefined) {
        const flags = bytes[at + tagAt + 7]!;
        let field = tagAt + 8;
        if (flags & 1) field += 4;
        if (flags & 2) field += 4;
        if (flags & 4) field += 100;
        if (flags & 8) field += 4;
        if (field + 24 <= length && TAG_WRITERS.includes(text(bytes, at + field, 4))) {
          delay = (bytes[at + field + 21]! << 4) | (bytes[at + field + 22]! >> 4);
          trim = ((bytes[at + field + 22]! & 0x0f) << 8) | bytes[at + field + 23]!;
        }
      }
    } else {
      if (audio >= count) throw invalid('contagem de frames');
      offsets[audio] = at;
      audio += 1;
      offsets[audio] = at + length;
    }
    at += length;
    seen += 1;
  }
  if (audio === 0) throw invalid('sem frames');
  if (size - at >= 1 && size - at <= 3 && bytes[at] === 0xff) throw invalid('frame truncado');
  if (size - at > MAX_TRAILER_BYTES) throw invalid('bytes demais após o áudio');
  if (audio !== count) throw invalid('contagem de frames');

  const total = count * MP3_SAMPLES_PER_FRAME;
  const skipSamples = delay + MP3_DECODER_DELAY;
  // The same length the platform keeps (total − delay − padding), never beyond what the raw output holds after the skip.
  const audioSamples = Math.min(total - delay - trim, total - skipSamples);
  if (delay + trim > MINISTRY_MP3_EXTRA_FRAMES || audioSamples <= 0) throw invalid('duração');
  return { channels: channels as 1 | 2, frameCount: count, offsets, skipSamples, audioSamples };
}
