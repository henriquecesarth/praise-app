// The audio objects of the streaming mixer in the browser: one AudioContext, the mixer worklet and the decode worker.
import mixerWorkletUrl from './multitrack-mixer.worklet.ts?worker&url';
import type { MainToWorker, MainToWorklet, WorkerToMain, WorkletFault, WorkletStatus } from './protocol';
import type { StreamingEngine } from './streaming-mixer-controller';

const FAILED = 'Não foi possível iniciar o player de áudio neste navegador.';

export async function createBrowserStreamingEngine(sampleRate: number): Promise<StreamingEngine> {
  const context = new AudioContext({ sampleRate });
  let worker: Worker | null = null;
  try {
    if (context.sampleRate !== sampleRate) throw new Error(FAILED);
    await context.audioWorklet.addModule(mixerWorkletUrl);
    const node = new AudioWorkletNode(context, 'louvaio-multitrack-mixer', { numberOfInputs: 0, outputChannelCount: [2] });
    node.connect(context.destination);
    worker = new Worker(new URL('./mp3-decode.worker.ts', import.meta.url), { type: 'module' });
    const decoding = worker;
    const channel = new MessageChannel();
    const toWorklet = (message: MainToWorklet, transfer: Transferable[] = []) => node.port.postMessage(message, transfer);
    const toWorker = (message: MainToWorker, transfer: Transferable[]) => decoding.postMessage(message, transfer);
    toWorklet({ type: 'attach', port: channel.port1 }, [channel.port1]);
    toWorker({ type: 'attach', port: channel.port2 }, [channel.port2]);

    const waiting = new Map<number, (audioSamples: number) => void>();
    let onStatus: (status: WorkletStatus) => void = () => {};
    let onError: (message: string) => void = () => {};
    let failure: string | null = null;
    const rejections = new Set<(error: Error) => void>();
    const fail = (message: string) => {
      failure ??= message;
      for (const reject of rejections) reject(new Error(message));
      rejections.clear();
      onError(failure);
    };
    node.port.onmessage = (event: MessageEvent<WorkletStatus | WorkletFault>) => {
      if (event.data.type === 'fault') fail(event.data.message);
      else onStatus(event.data);
    };
    node.onprocessorerror = () => fail('O mixer de áudio parou de responder.');
    decoding.onerror = () => fail('A decodificação de áudio parou de responder.');
    decoding.onmessage = (event: MessageEvent<WorkerToMain>) => {
      const message = event.data;
      if (message.type === 'error') fail(`A faixa ${message.track + 1} ${message.message}.`);
      else waiting.get(message.index)?.(message.audioSamples);
    };

    return {
      addTrack(index, bytes, spec) {
        return new Promise<number>((resolve, reject) => {
          if (failure) {
            reject(new Error(failure));
            return;
          }
          rejections.add(reject);
          waiting.set(index, (audioSamples) => {
            waiting.delete(index);
            rejections.delete(reject);
            resolve(audioSamples);
          });
          const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
          toWorker({ type: 'track', index, bytes: whole, ...spec }, [whole.buffer]);
        });
      },
      send: (message) => toWorklet(message),
      listen(status, error) {
        onStatus = status;
        onError = error;
        if (failure) error(failure);
      },
      resume: () => context.resume(),
      close() {
        onStatus = () => {};
        onError = () => {};
        for (const reject of rejections) reject(new Error('O player foi fechado.'));
        rejections.clear();
        waiting.clear();
        decoding.terminate();
        node.port.onmessage = null;
        node.disconnect();
        void context.close().catch(() => {});
      },
    };
  } catch (error) {
    worker?.terminate();
    void context.close().catch(() => {});
    throw error instanceof Error && error.message === FAILED ? error : new Error(FAILED);
  }
}
