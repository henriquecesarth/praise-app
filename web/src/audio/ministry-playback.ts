import { api, ApiError } from '../api';
import type { MinistryAudioRecord } from './ministry-audio-contract';
import { prepareMinistryMixerTracks } from './ministry-audio-files';
import { Mp3StemDecoder } from './mp3-stem-decoder';
import type { SeparatedMixerMetadata, SeparatedStemMixerInput } from './separation/six-stem-mixer';
import { supportsStreamingMp3 } from './streaming/support';

export interface PreparedMinistryPlayback {
  stems: SeparatedStemMixerInput[];
  metadata: SeparatedMixerMetadata;
  /** True when the imported MP3 tracks can play while they decode in this browser. */
  streaming: boolean;
}

/**
 * Asks for a playback authorization and builds the mixer inputs of one recording, for the library and the song screen.
 * Every download, now or later, stops with `signal`; a refused direct download renews the authorization, a bounded number
 * of times.
 */
export async function prepareMinistryPlayback(
  ministryId: string,
  recording: Pick<MinistryAudioRecord, 'id'>,
  signal: AbortSignal,
  allowStreaming: boolean,
): Promise<PreparedMinistryPlayback> {
  const response = await api.ministryAudio.getPlayback(ministryId, recording.id, signal);
  signal.throwIfAborted();
  let activeGrant = response;
  // Bounds extra grants when failures are not caused by expiry (CORS misconfiguration, captive portal).
  let renewals = 0;
  async function renewPlayback() {
    // One per stem: a 600 s WAV stem (~115 MB) can outlive the grant on a slow link.
    if (renewals >= maxRenewals) throw new Error('Autorização de reprodução inválida.');
    renewals += 1;
    const next = await api.ministryAudio.getPlayback(ministryId, recording.id, signal);
    signal.throwIfAborted();
    if (next.transfer !== 'direct' || next.manifest.recordingId !== recording.id ||
        !Number.isSafeInteger(next.expiresAt)) {
      throw new Error('Autorização de reprodução inválida.');
    }
    activeGrant = next;
  }
  // Recordings published before MP3 stay in WAV and use the unchanged path.
  const mp3 = response.manifest?.stems?.some((stem) => stem.codec === 'mp3_cbr256') ?? false;
  // One renewal per stem: imported multitracks may have more than six.
  const maxRenewals = Math.max(6, response.manifest?.stems?.length ?? 0);
  const prepared = prepareMinistryMixerTracks(recording.id, response, async (stem, track) => {
    if (response.transfer !== 'direct') {
      if (stem.codec !== 'pcm_s16le') throw new Error('Dados de reprodução inválidos.'); // MP3 is direct only
      return api.ministryAudio.downloadStem(ministryId, recording.id, stem.id, track.url, stem.sizeBytes, signal);
    }
    const download = () => {
      const signed = activeGrant.tracks.find(({ id }) => id === stem.id);
      if (!signed) throw new Error('Autorização de reprodução inválida.');
      return api.ministryAudio.downloadDirectStem(signed.url, signed.headers, stem.sizeBytes, signal,
        stem.codec === 'pcm_s16le' ? 'audio/wav' : 'audio/mpeg');
    };
    if (!Number.isSafeInteger(activeGrant.expiresAt)) throw new Error('Autorização de reprodução inválida.');
    // The device clock is not trusted for expiry; an expired GET is renewed on 401/403.
    try {
      return await download();
    } catch (reason) {
      if (!(reason instanceof ApiError) || (reason.statusCode !== 0 && reason.statusCode !== 401 && reason.statusCode !== 403)) throw reason;
      await renewPlayback();
      return download();
    }
  }, mp3 ? { mp3Decoder: new Mp3StemDecoder() } : undefined);
  // Direct playback fetches and decodes each WAV before moving on to the next.
  const stems = response.transfer === 'direct' ? prepared : await Promise.all(prepared.map(async (stem) => ({
    ...stem, wavBytes: await stem.wavBytes(),
  })));
  // Imported MP3 multitracks play while they decode where the browser can; everything else keeps the full-decode mixer.
  const compressed = response.transfer === 'direct' ? prepared.map((stem) => 'mp3' in stem ? stem.mp3 : undefined) : [];
  const streaming = allowStreaming
    && compressed.length > 0 && compressed.every((source) => source !== undefined)
    && await supportsStreamingMp3(prepared[0]!.sampleRate, compressed.map((source) => source!.channels));
  signal.throwIfAborted();
  return { stems, streaming, metadata: { modelId: response.manifest.model.id, modelVersion: response.manifest.model.version } };
}
