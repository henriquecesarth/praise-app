// Reads the files of an imported multitrack without converting them, and describes each one for the v3 reservation.
// The rules mirror the backend validators (track-validators.ts); shared/fixtures/ministry-audio-multitrack-v3 keeps
// both sides in step.

import {
  MAX_MINISTRY_AUDIO_SAMPLE_RATE,
  MAX_MINISTRY_AUDIO_SECONDS,
  MAX_MINISTRY_MP3_TRACK_BYTES,
  MAX_MINISTRY_WAV_TRACK_BYTES,
  MAX_MINISTRY_TRACKS,
  MAX_MINISTRY_TRACK_NAME_LENGTH,
  MAX_MINISTRY_TRACK_SKEW_SECONDS,
  MAX_MINISTRY_WAV_EXTRA_BYTES,
  MINISTRY_MP3_EXTRA_FRAMES,
  MIN_MINISTRY_AUDIO_SAMPLE_RATE,
  MIN_MINISTRY_TRACKS,
  type MinistryAudioTrack,
} from './ministry-audio-contract';
import { trackNameKey } from './multitrack-names';
import { looksLikeMp3, looksLikeWav } from './original-mp3-import';
import { computeSha256Hex, parseStrictWavDescriptor } from './separation/demucs-onnx-separator';

const BITRATES_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MAX_LEADING_PADDING = 64 * 1024;

export interface MultitrackFile {
  name: string;
  file: File;
}

type Format = { codec: 'pcm_s16le'; sampleRate: number; channels: 2; frames: number; dataOffset: number }
  | { codec: 'mp3'; sampleRate: number; channels: 1 | 2; frames: number };

const text = (bytes: Uint8Array, offset: number, length: number) => String.fromCharCode(...bytes.subarray(offset, offset + length));

/** Frames of audio of an MPEG-1 Layer III file: every frame except an Info/Xing/VBRI header frame, times 1152. */
export function inspectTrackMp3(bytes: Uint8Array): Extract<Format, { codec: 'mp3' }> {
  const fail = (why: string): never => { throw new Error(why); };
  let at = 0;
  if (text(bytes, 0, 3) === 'ID3' && bytes.length > 10) {
    const size = bytes.subarray(6, 10);
    if (size.some((byte) => (byte & 0x80) !== 0)) fail('as informações ID3 estão corrompidas');
    at = 10 + ((size[0]! << 21) | (size[1]! << 14) | (size[2]! << 7) | size[3]!) + ((bytes[5]! & 0x10) !== 0 ? 10 : 0);
    if (at >= bytes.length) fail('as informações ID3 estão corrompidas');
  }
  const padded = at;
  while (at < bytes.length && at - padded < MAX_LEADING_PADDING && bytes[at] === 0) at += 1;

  let sampleRate = 0;
  let channels: 1 | 2 = 2;
  let frames = 0;
  let audio = 0;
  while (at + 4 <= bytes.length && bytes[at] === 0xff && (bytes[at + 1]! & 0xe0) === 0xe0) {
    const b1 = bytes[at + 1]!;
    const b2 = bytes[at + 2]!;
    if (((b1 >> 3) & 3) !== 3 || ((b1 >> 1) & 3) !== 1) fail('não é um MP3 MPEG-1 Layer III');
    const bitrate = BITRATES_KBPS[b2 >> 4] ?? 0;
    const rate = [44_100, 48_000][(b2 >> 2) & 3] ?? 0;
    if (!rate) fail('a taxa de amostragem precisa ser 44,1 ou 48 kHz');
    if (!bitrate) fail('o bitrate não é suportado');
    const count: 1 | 2 = (bytes[at + 3]! >> 6) === 3 ? 1 : 2;
    if (frames === 0) { sampleRate = rate; channels = count; } else if (rate !== sampleRate || count !== channels) fail('o formato muda no meio do arquivo');
    const length = Math.floor((144 * bitrate * 1000) / rate) + ((b2 >> 1) & 1);
    if (at + length > bytes.length) fail('o último quadro está incompleto');
    const side = count === 1 ? 17 : 32;
    const header = frames === 0 &&
      (['Xing', 'Info'].includes(text(bytes, at + 4 + side, 4)) || ['Xing', 'Info'].includes(text(bytes, at + 6 + side, 4)) || text(bytes, at + 36, 4) === 'VBRI');
    frames += 1;
    if (!header) audio += 1;
    at += length;
  }
  if (!audio) fail('nenhum quadro de áudio MP3 foi encontrado');

  // After the audio: zero padding, an APE tag and an ID3v1 tag (optionally extended).
  const tail = bytes.subarray(at);
  let end = tail.length;
  const startsAt = (offset: number, magic: string) => offset >= 0 && text(tail, offset, magic.length) === magic;
  if (startsAt(end - 128, 'TAG')) {
    end -= 128;
    if (startsAt(end - 227, 'TAG+')) end -= 227;
  }
  if (startsAt(end - 32, 'APETAGEX')) {
    const footer = new DataView(tail.buffer, tail.byteOffset + end - 32, 32);
    const length = footer.getUint32(12, true) + ((footer.getUint32(20, true) >>> 31) !== 0 ? 32 : 0);
    if (length >= 32 && length <= end) end -= length;
  }
  if (tail.subarray(0, end).some((byte) => byte !== 0)) fail('há dados desconhecidos depois do áudio');
  return { codec: 'mp3', sampleRate, channels, frames: audio * 1152 };
}

export function inspectTrackWav(bytes: Uint8Array): Extract<Format, { codec: 'pcm_s16le' }> {
  let wav;
  try {
    wav = parseStrictWavDescriptor(bytes);
  } catch {
    throw new Error('o WAV é inválido; exporte em MP3 ou WAV de 16 bits estéreo');
  }
  if (wav.effectiveFormat !== 1 || wav.channels !== 2 || wav.bitsPerSample !== 16) {
    throw new Error('o WAV precisa ser PCM de 16 bits estéreo; exporte de novo ou use MP3');
  }
  if (wav.sampleRate < MIN_MINISTRY_AUDIO_SAMPLE_RATE || wav.sampleRate > MAX_MINISTRY_AUDIO_SAMPLE_RATE) {
    throw new Error('a taxa de amostragem precisa estar entre 8 e 48 kHz');
  }
  const trailing = bytes.byteLength - wav.dataOffset - wav.totalFrames * 4;
  if (wav.dataBytes !== wav.totalFrames * 4 || wav.dataOffset % 2 !== 0 || wav.dataOffset > MAX_MINISTRY_WAV_EXTRA_BYTES ||
      trailing < 0 || trailing > MAX_MINISTRY_WAV_EXTRA_BYTES || new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true) !== bytes.byteLength - 8) {
    throw new Error('a estrutura do WAV não é suportada; exporte de novo ou use MP3');
  }
  return { codec: 'pcm_s16le', sampleRate: wav.sampleRate, channels: 2, frames: wav.totalFrames, dataOffset: wav.dataOffset };
}

const formatSeconds = (seconds: number) => `${seconds.toFixed(2).replace('.', ',')} s`;
const formatName = (codec: MinistryAudioTrack['codec']) => codec === 'mp3' ? 'MP3' : 'WAV';

export function validateTrackNames(names: readonly string[]) {
  if (names.length < MIN_MINISTRY_TRACKS || names.length > MAX_MINISTRY_TRACKS) {
    throw new Error(`Escolha de ${MIN_MINISTRY_TRACKS} a ${MAX_MINISTRY_TRACKS} arquivos de áudio.`);
  }
  const used = new Set<string>();
  names.forEach((raw, index) => {
    const name = raw.trim();
    if (!name) throw new Error(`Dê um nome à faixa ${index + 1}.`);
    if (name.length > MAX_MINISTRY_TRACK_NAME_LENGTH || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name)) {
      throw new Error(`O nome da faixa ${index + 1} precisa ter até ${MAX_MINISTRY_TRACK_NAME_LENGTH} caracteres simples.`);
    }
    if (used.has(trackNameKey(name))) throw new Error(`Há duas faixas com o nome “${name}”. Use nomes diferentes.`);
    used.add(trackNameKey(name));
  });
}

export type TrackFileInfo = Pick<Format, 'codec' | 'sampleRate' | 'frames'>;

/** Format and length of one file for the preview of the import, without hashing it; null when it cannot be read. */
export async function inspectTrackFile(file: File): Promise<TrackFileInfo | null> {
  if (file.size < 48 || file.size > MAX_MINISTRY_WAV_TRACK_BYTES) return null;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (looksLikeWav(bytes)) return inspectTrackWav(bytes);
    if ((looksLikeMp3(bytes) || bytes[0] === 0) && bytes.byteLength <= MAX_MINISTRY_MP3_TRACK_BYTES) return inspectTrackMp3(bytes);
    return null;
  } catch {
    return null;
  }
}

/**
 * Preview line of a set of tracks: only when every file was read and they share format, sample rate and length
 * (same tolerance as the publication, which still validates everything again).
 */
export function summarizeTracks(infos: readonly (TrackFileInfo | null)[]) {
  if (infos.length < MIN_MINISTRY_TRACKS || infos.length > MAX_MINISTRY_TRACKS) return null;
  const read = infos.filter((info): info is TrackFileInfo => info !== null);
  const first = read[0];
  if (!first || read.length !== infos.length) return null;
  if (read.some((info) => info.codec !== first.codec || info.sampleRate !== first.sampleRate)) return null;
  const frames = read.map((info) => info.frames);
  const longest = Math.max(...frames);
  if (longest - Math.min(...frames) > Math.floor(MAX_MINISTRY_TRACK_SKEW_SECONDS * first.sampleRate)) return null;
  const extra = first.codec === 'mp3' ? MINISTRY_MP3_EXTRA_FRAMES : 0;
  if (longest > first.sampleRate * MAX_MINISTRY_AUDIO_SECONDS + extra) return null;
  const seconds = Math.round(longest / first.sampleRate);
  return {
    count: read.length,
    format: formatName(first.codec),
    duration: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`,
  };
}

/** Describes the tracks in the given order, one file at a time, and refuses a set that would not play together. */
export async function describeMultitrackFiles(entries: readonly MultitrackFile[], signal: AbortSignal): Promise<MinistryAudioTrack[]> {
  validateTrackNames(entries.map((entry) => entry.name));
  const tracks: MinistryAudioTrack[] = [];
  for (const [index, entry] of entries.entries()) {
    signal.throwIfAborted();
    const name = entry.name.trim();
    const fail = (why: string): never => { throw new Error(`Faixa “${name}” (${entry.file.name}): ${why}.`); };
    if (entry.file.size < 48 || entry.file.size > MAX_MINISTRY_WAV_TRACK_BYTES) fail('o tamanho do arquivo não é aceito');
    const bytes = new Uint8Array(await entry.file.arrayBuffer());
    signal.throwIfAborted();
    let format: Format;
    try {
      if (looksLikeWav(bytes)) format = inspectTrackWav(bytes);
      else if (looksLikeMp3(bytes) || bytes[0] === 0) format = inspectTrackMp3(bytes);
      else throw new Error('o arquivo não é MP3 nem WAV');
    } catch (reason) {
      return fail(reason instanceof Error ? reason.message : 'o arquivo não pôde ser lido');
    }
    if (format.codec === 'mp3' && bytes.byteLength > MAX_MINISTRY_MP3_TRACK_BYTES) fail('o MP3 passa de 32 MB');
    const extra = format.codec === 'mp3' ? MINISTRY_MP3_EXTRA_FRAMES : 0;
    if (format.frames > format.sampleRate * MAX_MINISTRY_AUDIO_SECONDS + extra) fail(`a duração passa de ${MAX_MINISTRY_AUDIO_SECONDS} s (10 minutos)`);
    const first = tracks[0];
    if (first && first.codec !== format.codec) {
      fail(`o formato é ${formatName(format.codec)}, mas a faixa “${first.name}” é ${formatName(first.codec)}. Use o mesmo formato em todas`);
    }
    if (first && first.sampleRate !== format.sampleRate) {
      fail(`a taxa de amostragem é ${format.sampleRate} Hz, mas a da faixa “${first.name}” é ${first.sampleRate} Hz`);
    }
    const sha256 = await computeSha256Hex(bytes);
    signal.throwIfAborted();
    tracks.push({
      id: `t${index + 1}`, name, ...format,
      durationSeconds: format.frames / format.sampleRate, sizeBytes: bytes.byteLength, sha256,
    });
  }
  const longest = tracks.reduce((a, b) => b.frames > a.frames ? b : a);
  const shortest = tracks.reduce((a, b) => b.frames < a.frames ? b : a);
  if (longest.frames - shortest.frames > Math.floor(MAX_MINISTRY_TRACK_SKEW_SECONDS * longest.sampleRate)) {
    throw new Error(`As durações não batem: “${shortest.name}” tem ${formatSeconds(shortest.durationSeconds)} e “${longest.name}” tem ${formatSeconds(longest.durationSeconds)}. A diferença máxima é de ${formatSeconds(MAX_MINISTRY_TRACK_SKEW_SECONDS)}.`);
  }
  return tracks;
}
