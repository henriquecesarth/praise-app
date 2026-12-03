import {
  CANONICAL_STEM_IDS,
  STEM_DISPLAY_LABELS_PT_BR,
  computeSha256Hex,
  parseStrictWavDescriptor,
  encodeStereoPcm16Wav,
  type CanonicalStemId,
} from './separation/demucs-onnx-separator';
import { createBrowserMp3DecodeBackend, type Mp3DecodeBackend, type Mp3StemDecoder } from './mp3-stem-decoder';
import type { SeparatedStemMixerInput } from './separation/six-stem-mixer';
import {
  MAX_MINISTRY_AUDIO_SAMPLE_RATE,
  MAX_MINISTRY_AUDIO_SECONDS,
  MAX_MINISTRY_STEM_BYTES,
  MAX_MINISTRY_TRACKS,
  MAX_MINISTRY_WAV_TRACK_BYTES,
  MINISTRY_MP3_EXTRA_FRAMES,
  MIN_MINISTRY_AUDIO_SAMPLE_RATE,
  MIN_MINISTRY_TRACKS,
  type MinistryAudioManifestStem,
  type MinistryAudioPlayback,
  type MinistryAudioMp3Stem,
  type MinistryAudioPlaybackTrack,
  type MinistryAudioStem,
  type MinistryAudioTrack,
} from './ministry-audio-contract';

export type MinistryStemFiles = Partial<Record<CanonicalStemId, File>>;

export async function describeMinistryStemFiles(files: MinistryStemFiles, signal: AbortSignal): Promise<MinistryAudioStem[]> {
  const descriptors: MinistryAudioStem[] = [];
  for (const id of CANONICAL_STEM_IDS) {
    signal.throwIfAborted();
    const label = STEM_DISPLAY_LABELS_PT_BR[id];
    const file = files[id];
    if (!file) throw new Error(`Selecione o arquivo WAV da faixa ${label}.`);
    if (file.size <= 44 || file.size > MAX_MINISTRY_STEM_BYTES) throw new Error(`Tamanho inválido na faixa ${label}.`);

    const buffer = await file.arrayBuffer();
    signal.throwIfAborted();
    const bytes = new Uint8Array(buffer);
    let wav;
    try {
      wav = parseStrictWavDescriptor(bytes);
    } catch {
      throw new Error(`Arquivo WAV inválido na faixa ${label}.`);
    }
    const view = new DataView(buffer);
    if (wav.effectiveFormat !== 1 || wav.channels !== 2 || wav.bitsPerSample !== 16 ||
        wav.dataOffset !== 44 || wav.dataBytes + 44 !== bytes.byteLength ||
        view.getUint32(16, true) !== 16 || view.getUint16(20, true) !== 1 ||
        wav.sampleRate < MIN_MINISTRY_AUDIO_SAMPLE_RATE || wav.sampleRate > MAX_MINISTRY_AUDIO_SAMPLE_RATE) {
      throw new Error(`Use WAV PCM de 16 bits, estéreo, de 8 a 48 kHz na faixa ${label}.`);
    }
    const durationSeconds = wav.totalFrames / wav.sampleRate;
    if (durationSeconds <= 0 || durationSeconds > MAX_MINISTRY_AUDIO_SECONDS) {
      throw new Error(`A faixa ${label} precisa ter duração de até 10 minutos.`);
    }
    const first = descriptors[0];
    if (first && (wav.sampleRate !== first.sampleRate || wav.totalFrames !== first.frames)) {
      throw new Error('As seis faixas precisam ter a mesma duração e taxa de amostragem.');
    }
    const sha256 = await computeSha256Hex(bytes);
    signal.throwIfAborted();
    descriptors.push({ id, codec: 'pcm_s16le', sampleRate: wav.sampleRate, channels: 2, durationSeconds, frames: wav.totalFrames, sizeBytes: bytes.byteLength, sha256 });
  }
  return descriptors;
}

export function prepareMinistryMixerTracks(
  recordingId: string,
  playback: MinistryAudioPlayback,
  download: (stem: MinistryAudioManifestStem, track: MinistryAudioPlaybackTrack) => Promise<Uint8Array>,
  // mp3_cbr256 manifests are played only by a caller that injects an MP3 decoder. Imported MP3 tracks (v3) use the
  // browser decoder; `trackDecoder` replaces it in tests.
  options?: { mp3Decoder?: Mp3StemDecoder; trackDecoder?: Mp3DecodeBackend | null },
): MinistryMixerTrack[] {
  const { manifest, tracks } = playback;
  if (manifest.schemaVersion === 3) return prepareImportedTracks(recordingId, playback, download, options?.trackDecoder);
  if (options?.mp3Decoder && manifest.stems.length > 0 && manifest.stems.every((value) => value.codec === 'mp3_cbr256')) {
    return prepareMp3Tracks(recordingId, playback, download, options.mp3Decoder);
  }
  // v1 and v2 manifests with pcm_s16le stems share one reader. Anything else (including mixed codecs, or MP3 without a
  // decoder) is rejected, never guessed.
  if ((manifest.schemaVersion !== 1 && manifest.schemaVersion !== 2) || manifest.recordingId !== recordingId ||
      manifest.stems.length !== CANONICAL_STEM_IDS.length || tracks.length !== CANONICAL_STEM_IDS.length) {
    throw new Error('Dados de reprodução inválidos.');
  }

  return CANONICAL_STEM_IDS.map((id) => {
    const stem = manifest.stems.find((value) => value.id === id);
    const track = tracks.find((value) => value.id === id);
    if (!stem || !track || stem.codec !== 'pcm_s16le' || 'alignment' in stem || 'name' in stem || stem.channels !== 2 || !/^[a-f0-9]{64}$/.test(stem.sha256) ||
        !Number.isInteger(stem.sampleRate) || stem.sampleRate < MIN_MINISTRY_AUDIO_SAMPLE_RATE || stem.sampleRate > MAX_MINISTRY_AUDIO_SAMPLE_RATE ||
        !Number.isInteger(stem.frames) || stem.frames <= 0 || stem.frames > stem.sampleRate * MAX_MINISTRY_AUDIO_SECONDS ||
        stem.sizeBytes !== 44 + stem.frames * 4 ||
        !Number.isFinite(stem.durationSeconds) || Math.abs(stem.durationSeconds - stem.frames / stem.sampleRate) > 1e-8) {
      throw new Error('Dados de reprodução inválidos.');
    }
    const first = manifest.stems.find((value) => value.id === CANONICAL_STEM_IDS[0]);
    if (!first || stem.sampleRate !== first.sampleRate || stem.frames !== first.frames) {
      throw new Error('Dados de reprodução inválidos.');
    }
    return {
      id: stem.id,
      sampleRate: stem.sampleRate,
      totalFrames: stem.frames,
      byteLength: stem.sizeBytes,
      sha256: stem.sha256,
      wavBytes: () => download(stem, track),
    };
  });
}

export interface MinistryMixerTrack {
  id: string;
  labelPtBr?: string;
  sampleRate: number;
  totalFrames: number;
  byteLength?: number;
  sha256?: string;
  wavBytes: () => Promise<Uint8Array>;
  /** Imported MP3 only: the published file, for a mixer that plays while decoding. */
  mp3?: SeparatedStemMixerInput['mp3'];
}

/** One PCM16 stereo WAV of exactly `frames` frames: the samples given, completed with silence or cut at the end. */
function wavOfLength(sampleRate: number, frames: number, pcm: Uint8Array) {
  const wav = new Uint8Array(44 + frames * 4);
  const view = new DataView(wav.buffer);
  const tag = (offset: number, value: string) => { for (let i = 0; i < value.length; i += 1) wav[offset + i] = value.charCodeAt(i); };
  tag(0, 'RIFF'); view.setUint32(4, wav.byteLength - 8, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true);
  tag(36, 'data'); view.setUint32(40, frames * 4, true);
  wav.set(pcm.subarray(0, frames * 4), 44);
  return wav;
}

/** Channels as 16-bit PCM written straight into a WAV of `frames` frames (mono is copied to both sides). */
function wavFromChannels(sampleRate: number, frames: number, left: Float32Array, right: Float32Array) {
  const wav = wavOfLength(sampleRate, frames, new Uint8Array(0));
  const view = new DataView(wav.buffer);
  const sample = (value: number) => Number.isFinite(value) ? Math.max(-32768, Math.min(32767, Math.round(value * 32768))) : 0;
  const count = Math.min(frames, left.length, right.length);
  for (let i = 0; i < count; i += 1) {
    view.setInt16(44 + i * 4, sample(left[i]!), true);
    view.setInt16(46 + i * 4, sample(right[i]!), true);
  }
  return wav;
}

/**
 * Imported multitracks (schemaVersion 3). Every track starts at frame 0 and is handed to the mixer as a WAV with the
 * length of the longest one. `sha256` is verified here, against the published bytes, and not repeated for the WAV.
 */
function prepareImportedTracks(
  recordingId: string,
  playback: MinistryAudioPlayback,
  download: (stem: MinistryAudioManifestStem, track: MinistryAudioPlaybackTrack) => Promise<Uint8Array>,
  injected: Mp3DecodeBackend | null | undefined,
): MinistryMixerTrack[] {
  const { manifest, tracks } = playback;
  const stems = manifest.stems as MinistryAudioTrack[];
  const invalid = () => new Error('Dados de reprodução inválidos.');
  if (manifest.recordingId !== recordingId || stems.length < MIN_MINISTRY_TRACKS || stems.length > MAX_MINISTRY_TRACKS ||
      tracks.length !== stems.length) throw invalid();
  const first = stems[0]!;
  stems.forEach((stem, index) => {
    const extra = stem.codec === 'mp3' ? MINISTRY_MP3_EXTRA_FRAMES : 0;
    if (stem.id !== `t${index + 1}` || typeof stem.name !== 'string' || !stem.name.trim() ||
        (stem.codec !== 'mp3' && stem.codec !== 'pcm_s16le') || stem.codec !== first.codec || stem.sampleRate !== first.sampleRate ||
        !Number.isInteger(stem.sampleRate) || stem.sampleRate < MIN_MINISTRY_AUDIO_SAMPLE_RATE || stem.sampleRate > MAX_MINISTRY_AUDIO_SAMPLE_RATE ||
        !Number.isInteger(stem.frames) || stem.frames <= 0 || stem.frames > stem.sampleRate * MAX_MINISTRY_AUDIO_SECONDS + extra ||
        !Number.isInteger(stem.sizeBytes) || stem.sizeBytes <= 0 || stem.sizeBytes > MAX_MINISTRY_WAV_TRACK_BYTES ||
        !/^[a-f0-9]{64}$/.test(stem.sha256) || !tracks.some((track) => track.id === stem.id) ||
        (stem.codec === 'pcm_s16le' && (!Number.isInteger(stem.dataOffset) || stem.dataOffset < 44 || stem.dataOffset + stem.frames * 4 > stem.sizeBytes))) {
      throw invalid();
    }
  });
  const length = Math.max(...stems.map((stem) => stem.frames));
  return stems.map((stem) => ({
    id: stem.id,
    labelPtBr: stem.name,
    sampleRate: stem.sampleRate,
    totalFrames: length,
    ...(stem.codec === 'mp3' && (stem.channels === 1 || stem.channels === 2) ? {
      mp3: {
        read: () => download(stem, tracks.find((track) => track.id === stem.id)!),
        frames: stem.frames, sizeBytes: stem.sizeBytes, sha256: stem.sha256, channels: stem.channels,
      },
    } : {}),
    wavBytes: async () => {
      const bytes = await download(stem, tracks.find((track) => track.id === stem.id)!);
      if (bytes.byteLength !== stem.sizeBytes || await computeSha256Hex(bytes) !== stem.sha256) {
        throw new Error(`A faixa “${stem.name}” não corresponde ao arquivo publicado.`);
      }
      if (stem.codec === 'pcm_s16le') return wavOfLength(stem.sampleRate, length, bytes.subarray(stem.dataOffset, stem.dataOffset + stem.frames * 4));
      const backend = injected === undefined ? createBrowserMp3DecodeBackend() : injected;
      if (!backend) throw new Error('Este navegador não consegue decodificar MP3. Use um navegador atualizado.');
      // decodeAudioData takes ownership of the buffer it receives.
      const decoded = await backend.decode(bytes.slice().buffer, stem.sampleRate);
      if (decoded.sampleRate !== stem.sampleRate || decoded.numberOfChannels < 1 || decoded.numberOfChannels > 2 ||
          Math.abs(decoded.length - stem.frames) > MINISTRY_MP3_EXTRA_FRAMES) {
        throw new Error(`Não foi possível decodificar a faixa “${stem.name}”.`);
      }
      const left = decoded.getChannelData(0);
      return wavFromChannels(stem.sampleRate, length, left, decoded.numberOfChannels === 2 ? decoded.getChannelData(1) : left);
    },
  }));
}

type MpDownload = (stem: MinistryAudioMp3Stem, track: MinistryAudioPlaybackTrack) => Promise<Uint8Array>;

/**
 * MP3 path. Each track downloads the MP3, verifies it (size, ID3, SHA-256) and decodes it to
 * exactly `frames` canonical frames; the result is handed to the unchanged WAV mixer as a 16-bit WAV so the
 * mixer, its limits and every WAV v1 behavior are untouched. `sha256` is omitted on purpose: it describes the
 * MP3 bytes, which are verified here, not the derived WAV.
 */
function prepareMp3Tracks(recordingId: string, playback: MinistryAudioPlayback, download: MpDownload, decoder: Mp3StemDecoder) {
  const { manifest, tracks } = playback;
  if (manifest.schemaVersion !== 2 || manifest.recordingId !== recordingId ||
      manifest.stems.length !== CANONICAL_STEM_IDS.length || tracks.length !== CANONICAL_STEM_IDS.length) {
    throw new Error('Dados de reprodução inválidos.');
  }
  const first = manifest.stems.find((value) => value.id === CANONICAL_STEM_IDS[0]) as MinistryAudioMp3Stem | undefined;
  return CANONICAL_STEM_IDS.map((id) => {
    const stem = manifest.stems.find((value) => value.id === id) as MinistryAudioMp3Stem | undefined;
    const track = tracks.find((value) => value.id === id);
    if (!stem || !first || !track || stem.codec !== 'mp3_cbr256' || stem.channels !== 2 || stem.bitrateKbps !== 256 ||
        stem.sampleRate !== first.sampleRate || stem.frames !== first.frames ||
        stem.alignment.encoderDelayFrames !== first.alignment.encoderDelayFrames ||
        stem.alignment.paddingFrames !== first.alignment.paddingFrames ||
        stem.alignment.mpegAudioFrames !== first.alignment.mpegAudioFrames ||
        !Number.isFinite(stem.durationSeconds) || Math.abs(stem.durationSeconds - stem.frames / stem.sampleRate) > 1e-8) {
      throw new Error('Dados de reprodução inválidos.');
    }
    return {
      id: stem.id,
      sampleRate: stem.sampleRate,
      totalFrames: stem.frames,
      wavBytes: async () => {
        const pcm = await decoder.decodeStem(await download(stem, track), stem);
        return encodeStereoPcm16Wav({ sampleRate: pcm.sampleRate, left: pcm.left, right: pcm.right });
      },
    };
  });
}
