// AudioWorklet shell of [MultitrackMixerCore]: messages in, one stereo mix out, position reports back.
import { MultitrackMixerCore } from './mixer-core';
import type { DecodedBlock, MainToWorklet, WorkletFault, WorkletStatus, WorkletToWorker } from './protocol';

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/** Render quanta between two reports (about 50 ms). */
const REPORT_EVERY = 16;

class MultitrackMixerProcessor extends AudioWorkletProcessor {
  private readonly core = new MultitrackMixerCore(sampleRate);
  private worker: MessagePort | null = null;
  private quanta = 0;
  private reportedPrimed = false;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<MainToWorklet>) => this.command(event.data);
  }

  private command(message: MainToWorklet): void {
    if (message.type === 'attach') {
      this.worker = message.port;
      this.worker.onmessage = (event: MessageEvent<DecodedBlock>) => {
        try {
          this.core.push(event.data);
        } catch (error) {
          this.core.playing = false;
          const fault: WorkletFault = { type: 'fault', message: error instanceof Error ? error.message : 'Falha no mixer.' };
          this.port.postMessage(fault);
          return;
        }
        if (!this.reportedPrimed && this.core.primed) this.report();
      };
      return;
    }
    if (message.type === 'tracks') this.core.setTracks(message.lengths, message.total);
    else if (message.type === 'gains') this.core.setGains(message.tracks, message.master);
    else if (message.type === 'play') {
      this.core.ended = false;
      this.core.playing = true;
      this.report();
    } else if (message.type === 'pause') {
      this.core.playing = false;
      this.core.buffering = false;
      this.report();
    } else if (message.type === 'seek') {
      this.core.seek(message.epoch, message.position);
      this.reportedPrimed = false;
      this.toWorker({ type: 'seek', epoch: this.core.epoch, position: this.core.position });
      this.report();
    }
  }

  private toWorker(message: WorkletToWorker): void {
    this.worker?.postMessage(message);
  }

  private report(): void {
    const { epoch, position, playing, buffering, primed, ended } = this.core;
    this.reportedPrimed = primed;
    const status: WorkletStatus = { type: 'status', epoch, position, playing, buffering, primed, ended };
    this.port.postMessage(status);
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [left, right] = outputs[0]!;
    const wasPlaying = this.core.playing;
    this.core.render(left!, right ?? new Float32Array(left!.length));
    if (wasPlaying && (!this.core.playing || ++this.quanta >= REPORT_EVERY)) {
      this.quanta = 0;
      this.toWorker({ type: 'consumed', epoch: this.core.epoch, position: this.core.position });
      this.report();
    }
    return true;
  }
}

registerProcessor('louvaio-multitrack-mixer', MultitrackMixerProcessor);
