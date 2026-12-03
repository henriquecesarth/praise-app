// Decodes one indexed MP3 track in windows, a few seconds ahead of the playback position, with a WebCodecs AudioDecoder.
// The raw output of the decoder is counted sample by sample: a window opened at frame k starts at raw sample k × 1152.
import { MP3_SAMPLES_PER_FRAME, type Mp3FrameIndex } from './mp3-frame-index';
import type { DecodedBlock } from './protocol';

/** Frames decoded before a window so that the bit reservoir and the filter bank are warm; their output is discarded. */
export const PREROLL_FRAMES = 10;
const AHEAD_SECONDS = 3;
const BLOCK_SAMPLES = 4 * MP3_SAMPLES_PER_FRAME;
const MAX_QUEUED_CHUNKS = 48;

export interface DecodedAudioLike {
  readonly numberOfFrames: number;
  readonly numberOfChannels: number;
  copyTo(destination: Float32Array, options: { planeIndex: number; format: 'f32-planar' }): void;
  close(): void;
}

export interface AudioDecoderLike {
  readonly decodeQueueSize: number;
  configure(config: { codec: string; sampleRate: number; numberOfChannels: number }): void;
  decode(chunk: unknown): void;
  flush(): Promise<void>;
  close(): void;
  ondequeue?: (() => void) | null;
}

export interface DecoderFactory {
  create(init: { output: (data: DecodedAudioLike) => void; error: (error: unknown) => void }): AudioDecoderLike;
  chunk(init: { type: 'key'; timestamp: number; data: Uint8Array }): unknown;
}

export class TrackDecoder {
  private decoder: AudioDecoderLike | null = null;
  private epoch = -1;
  private position = 0;
  private consumed = 0;
  private nextFrame = 0;
  /** Raw sample index of the next sample the decoder will return. */
  private raw = 0;
  private flushing = false;
  private pendingStart = 0;
  private pendingLength = 0;
  private pendingLeft = new Float32Array(0);
  private pendingRight = new Float32Array(0);

  constructor(
    private readonly track: number,
    private readonly bytes: Uint8Array,
    private readonly index: Mp3FrameIndex,
    private readonly sampleRate: number,
    private readonly factory: DecoderFactory,
    private readonly emit: (block: DecodedBlock) => void,
    private readonly fail: (message: string) => void,
    /** The track was decoded to its last frame and the raw output had exactly the expected length. */
    private readonly ended: () => void = () => {},
  ) {}

  seek(epoch: number, position: number): void {
    this.release();
    this.epoch = epoch;
    this.position = Math.min(position, this.index.audioSamples);
    this.consumed = this.position;
    this.pendingStart = this.position;
    this.resetPending();
    this.flushing = false;
    if (this.position >= this.index.audioSamples) return;
    const target = Math.floor((this.position + this.index.skipSamples) / MP3_SAMPLES_PER_FRAME);
    this.nextFrame = Math.max(0, target - PREROLL_FRAMES);
    this.raw = this.nextFrame * MP3_SAMPLES_PER_FRAME;
    // Outputs and errors of a closed decoder are ignored: each seek has its own.
    const own: AudioDecoderLike = this.factory.create({
      output: (data) => {
        try {
          if (this.decoder === own) this.receive(data);
        } finally {
          data.close();
        }
      },
      error: () => {
        if (this.decoder === own) this.fail('O navegador não conseguiu decodificar o áudio.');
      },
    });
    this.decoder = own;
    own.configure({ codec: 'mp3', sampleRate: this.sampleRate, numberOfChannels: this.index.channels });
    own.ondequeue = () => this.pump();
    this.pump();
  }

  advance(epoch: number, consumed: number): void {
    if (epoch !== this.epoch) return;
    this.consumed = consumed;
    this.pump();
  }

  release(): void {
    const current = this.decoder;
    this.decoder = null;
    if (!current) return;
    current.ondequeue = null;
    try {
      current.close();
    } catch {
      // Already closed by its own error.
    }
  }

  private resetPending(): void {
    this.pendingLength = 0;
    this.pendingLeft = new Float32Array(BLOCK_SAMPLES);
    this.pendingRight = new Float32Array(this.index.channels === 2 ? BLOCK_SAMPLES : 0);
  }

  private pump(): void {
    const decoder = this.decoder;
    if (!decoder || this.flushing) return;
    const until = this.consumed + AHEAD_SECONDS * this.sampleRate + this.index.skipSamples;
    while (this.nextFrame < this.index.frameCount && this.nextFrame * MP3_SAMPLES_PER_FRAME < until
        && decoder.decodeQueueSize < MAX_QUEUED_CHUNKS) {
      const i = this.nextFrame;
      decoder.decode(this.factory.chunk({
        type: 'key',
        timestamp: Math.round((i * MP3_SAMPLES_PER_FRAME * 1e6) / this.sampleRate),
        data: this.bytes.subarray(this.index.offsets[i]!, this.index.offsets[i + 1]!),
      }));
      this.nextFrame += 1;
    }
    if (this.nextFrame === this.index.frameCount) {
      this.flushing = true;
      decoder.flush().then(() => {
        if (this.decoder !== decoder) return;
        if (this.raw !== this.index.frameCount * MP3_SAMPLES_PER_FRAME) {
          this.fail('A decodificação deste navegador diverge do arquivo.');
          return;
        }
        this.send();
        this.ended();
      }, () => {
        if (this.decoder === decoder) this.fail('O navegador não conseguiu decodificar o áudio.');
      });
    }
  }

  private receive(data: DecodedAudioLike): void {
    const start = this.raw;
    const count = data.numberOfFrames;
    this.raw += count;
    if (data.numberOfChannels !== this.index.channels) {
      this.fail('A decodificação deste navegador diverge do arquivo.');
      return;
    }
    const first = this.position + this.index.skipSamples;
    const last = this.index.audioSamples + this.index.skipSamples;
    const from = Math.max(start, first);
    const to = Math.min(start + count, last);
    if (to <= from) return;
    const planes: Float32Array[] = [];
    for (let plane = 0; plane < this.index.channels; plane += 1) {
      const samples = new Float32Array(count);
      data.copyTo(samples, { planeIndex: plane, format: 'f32-planar' });
      planes.push(samples.subarray(from - start, to - start));
    }
    let taken = 0;
    const length = to - from;
    while (taken < length) {
      const n = Math.min(length - taken, BLOCK_SAMPLES - this.pendingLength);
      this.pendingLeft.set(planes[0]!.subarray(taken, taken + n), this.pendingLength);
      if (this.index.channels === 2) this.pendingRight.set(planes[1]!.subarray(taken, taken + n), this.pendingLength);
      this.pendingLength += n;
      taken += n;
      if (this.pendingLength === BLOCK_SAMPLES) this.send();
    }
    if (this.pendingStart + this.pendingLength >= this.index.audioSamples) this.send();
  }

  private send(): void {
    if (this.pendingLength === 0) return;
    const block: DecodedBlock = {
      type: 'block', epoch: this.epoch, track: this.track, start: this.pendingStart,
      left: this.pendingLeft.subarray(0, this.pendingLength),
      right: this.index.channels === 2 ? this.pendingRight.subarray(0, this.pendingLength) : null,
    };
    this.pendingStart += this.pendingLength;
    this.resetPending();
    this.emit(block);
  }
}
