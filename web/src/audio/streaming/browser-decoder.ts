// The WebCodecs objects of the running browser behind the [DecoderFactory] of [TrackDecoder] (page and worker).
import type { AudioDecoderLike, DecoderFactory, DecodedAudioLike } from './track-decoder';

interface WebCodecsScope {
  AudioDecoder?: {
    new (init: { output: (data: DecodedAudioLike) => void; error: (error: unknown) => void }): AudioDecoderLike;
    isConfigSupported(config: { codec: string; sampleRate: number; numberOfChannels: number }): Promise<{ supported?: boolean }>;
  };
  EncodedAudioChunk?: new (init: { type: 'key'; timestamp: number; data: Uint8Array }) => unknown;
}

export const webCodecs = () => globalThis as unknown as WebCodecsScope;

export function browserDecoderFactory(): DecoderFactory {
  const { AudioDecoder, EncodedAudioChunk } = webCodecs();
  if (!AudioDecoder || !EncodedAudioChunk) throw new Error('Este navegador não decodifica MP3 por trechos.');
  return {
    create: (init) => new AudioDecoder(init),
    chunk: (init) => new EncodedAudioChunk(init),
  };
}
