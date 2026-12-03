// Messages of the streaming multitrack mixer. Main thread ⇄ worklet (the node port), main thread ⇄ decode worker, and a
// direct channel decode worker ⇄ worklet. Seeks travel main → worklet → worker, so the worklet always knows an epoch
// before any audio of that epoch can arrive.

export type MainToWorklet =
  | { type: 'attach'; port: MessagePort }
  /** Mix samples each track has audio for, and the length of the mix. */
  | { type: 'tracks'; lengths: number[]; total: number }
  | { type: 'seek'; epoch: number; position: number }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'gains'; tracks: number[]; master: number };

export interface WorkletStatus {
  type: 'status';
  epoch: number;
  /** Next mix sample to be heard. */
  position: number;
  playing: boolean;
  buffering: boolean;
  /** Every track has about a second decoded from the position (or reaches its end before that). */
  primed: boolean;
  ended: boolean;
}

export interface WorkletFault {
  type: 'fault';
  message: string;
}

export type WorkletToWorker =
  | { type: 'seek'; epoch: number; position: number }
  | { type: 'consumed'; epoch: number; position: number };

/** Contiguous decoded audio of one track from mix sample `start`. A mono track sends no `right`. */
export interface DecodedBlock {
  type: 'block';
  epoch: number;
  track: number;
  start: number;
  left: Float32Array;
  right: Float32Array | null;
}

export type MainToWorker =
  | { type: 'attach'; port: MessagePort }
  | { type: 'track'; index: number; bytes: Uint8Array; sampleRate: number; frames: number; sizeBytes: number; sha256: string; channels: 1 | 2 };

export type WorkerToMain =
  | { type: 'trackReady'; index: number; audioSamples: number }
  | { type: 'error'; track: number; message: string };
