// Holds the compressed tracks and decodes them a few seconds ahead, sending PCM straight to the mixer worklet.
import { browserDecoderFactory } from './browser-decoder';
import { indexMp3Track } from './mp3-frame-index';
import type { DecodedBlock, MainToWorker, WorkerToMain, WorkletToWorker } from './protocol';
import { TrackDecoder } from './track-decoder';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<MainToWorker>) => void) | null;
  postMessage(message: WorkerToMain): void;
};

const decoders: TrackDecoder[] = [];
let mixer: MessagePort | null = null;

const emit = (block: DecodedBlock) => {
  mixer?.postMessage(block, block.right ? [block.left.buffer, block.right.buffer] : [block.left.buffer]);
};

const fail = (track: number, message: string) => scope.postMessage({ type: 'error', track, message });

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
}

/** The file must be the published one before a single frame of it reaches a decoder. */
async function addTrack(message: Extract<MainToWorker, { type: 'track' }>): Promise<void> {
  const { index: track, bytes, sampleRate, frames, sizeBytes, sha256, channels } = message;
  if (bytes.byteLength !== sizeBytes || await sha256Hex(bytes) !== sha256) {
    fail(track, 'não corresponde ao arquivo publicado');
    return;
  }
  const index = indexMp3Track(bytes, sampleRate, frames);
  if (index.channels !== channels) {
    fail(track, 'tem um número de canais diferente do publicado');
    return;
  }
  decoders[track] = new TrackDecoder(track, bytes, index, sampleRate, browserDecoderFactory(), emit, (why) => fail(track, why));
  scope.postMessage({ type: 'trackReady', index: track, audioSamples: index.audioSamples });
}

function command(message: WorkletToWorker): void {
  decoders.forEach((decoder, track) => {
    try {
      if (message.type === 'seek') decoder.seek(message.epoch, message.position);
      else decoder.advance(message.epoch, message.position);
    } catch {
      fail(track, 'não pôde ser decodificada neste navegador');
    }
  });
}

scope.onmessage = (event) => {
  const message = event.data;
  if (message.type === 'attach') {
    mixer = message.port;
    mixer.onmessage = (reply: MessageEvent<WorkletToWorker>) => command(reply.data);
    return;
  }
  void addTrack(message).catch((error: unknown) => {
    fail(message.index, error instanceof Error ? error.message : 'não pôde ser lida');
  });
};
