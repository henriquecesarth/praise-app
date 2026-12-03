// Mixer of an imported MP3 multitrack that plays while it decodes. Same surface as the six-stem Web Audio mixer, so the
// same panel drives both. Only the compressed files and a few seconds of PCM are kept.
import { framesToSeconds, clampFrame } from '../local-audio-transport';
import type {
  MixerController,
  MixerStemChannelSnapshot,
  SeparatedStemMixerInput,
  SixStemMixerSnapshot,
  SixStemMixerState,
  TargetAudioLibraryKind,
} from '../separation/six-stem-mixer';
import { captureMixerResume, type MixerResume } from '../separation/mixer-resume';
import type { MainToWorklet, WorkletStatus } from './protocol';

export interface StreamedTrackSpec {
  sampleRate: number;
  frames: number;
  sizeBytes: number;
  sha256: string;
  channels: 1 | 2;
}

export interface StreamingEngine {
  /** Hands the compressed file over; resolves with the samples it has once it was verified and indexed. */
  addTrack(index: number, bytes: Uint8Array, spec: StreamedTrackSpec): Promise<number>;
  send(message: Exclude<MainToWorklet, { type: 'attach' }>): void;
  listen(status: (status: WorkletStatus) => void, error: (message: string) => void): void;
  resume(): Promise<void>;
  close(): void;
}

export type StreamingEngineFactory = (sampleRate: number) => Promise<StreamingEngine>;

const DOWNLOADS = 3;
const PRIME_TIMEOUT_MS = 30_000;

interface Channel {
  id: string;
  labelPtBr: string;
  volume: number;
  muted: boolean;
  solo: boolean;
  byteLength: number;
  sha256: string;
}

const unit = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1);

export class StreamingMultitrackMixerController implements MixerController {
  private readonly listeners = new Set<(snapshot: SixStemMixerSnapshot) => void>();
  private state: SixStemMixerState = 'idle';
  private channels: Channel[] = [];
  private sampleRate = 44100;
  private totalFrames = 0;
  private offsetFrames = 0;
  private masterVolume = 1;
  private targetLibrary: TargetAudioLibraryKind = 'ministry_library';
  private error: { code: string; message: string } | null = null;
  private engine: StreamingEngine | null = null;
  private generation = 0;
  private actions = 0;
  private epoch = 0;
  private primed: (() => void) | null = null;
  private disposed = false;

  constructor(
    private readonly createEngine: StreamingEngineFactory,
    private readonly primeTimeoutMs = PRIME_TIMEOUT_MS,
    /** Called before the error is published when this player, and not a download, failed: the caller may use another. */
    private readonly onPlayerFailure: (resume: MixerResume) => void = () => {},
  ) {}

  private audible(channel: Channel): number {
    const anySolo = this.channels.some((c) => c.solo);
    return !channel.muted && (!anySolo || channel.solo) ? channel.volume : 0;
  }

  getSnapshot(): SixStemMixerSnapshot {
    const orderedStems: MixerStemChannelSnapshot[] = this.channels.map((c) => {
      const effectiveGain = this.audible(c);
      return {
        ...c, effectiveGain, isAudible: effectiveGain > 0 && this.masterVolume > 0, rms: 0, peak: 0, downloadUrl: null,
      };
    });
    const currentFrame = clampFrame(this.offsetFrames, this.totalFrames);
    return {
      state: this.state,
      sampleRate: this.sampleRate,
      totalFrames: this.totalFrames,
      currentFrame,
      durationSeconds: framesToSeconds(this.totalFrames, this.sampleRate),
      currentTimeSeconds: framesToSeconds(currentFrame, this.sampleRate),
      masterVolume: this.masterVolume,
      anySoloActive: this.channels.some((c) => c.solo),
      targetLibrary: this.targetLibrary,
      stems: Object.fromEntries(orderedStems.map((s) => [s.id, s])),
      orderedStems,
      // One sample position mixes every track: there is no per-track start that could drift.
      maxInterStemStartDriftSeconds: 0,
      scheduleDeadlineMissed: false,
      scheduleSpanSeconds: 0,
      activeSourceCount: this.state === 'playing' ? this.channels.length : 0,
      error: this.error ? { ...this.error } : null,
    };
  }

  getDiagnostics(): { disposed: boolean } {
    return { disposed: this.disposed };
  }

  subscribe(listener: (snapshot: SixStemMixerSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    for (const listener of [...this.listeners]) listener(snapshot);
  }

  private release(): void {
    const waiting = this.primed;
    this.primed = null;
    waiting?.(); // the load that waits for it is stale by now
    const engine = this.engine;
    this.engine = null;
    engine?.close();
    this.totalFrames = 0;
    this.offsetFrames = 0;
  }

  private failed(message: string, player = true): SixStemMixerSnapshot {
    const resume = captureMixerResume(this.getSnapshot()); // before the position is released
    this.generation += 1;
    this.release();
    this.state = 'error';
    this.error = { code: 'INVALID_AUDIO', message };
    if (player) this.onPlayerFailure(resume);
    this.emit();
    return this.getSnapshot();
  }

  clear(): SixStemMixerSnapshot {
    if (this.disposed) return this.getSnapshot();
    this.generation += 1;
    this.release();
    this.channels = [];
    this.error = null;
    this.state = 'idle';
    this.emit();
    return this.getSnapshot();
  }

  async loadStems(stems: readonly SeparatedStemMixerInput[]): Promise<SixStemMixerSnapshot> {
    if (this.disposed) return this.getSnapshot();
    const generation = ++this.generation;
    const stale = () => generation !== this.generation || this.disposed;
    this.release();
    this.error = null;
    this.state = 'loading';
    const inputs = [...stems];
    const sampleRate = inputs[0]?.sampleRate ?? 0;
    const total = inputs[0]?.totalFrames ?? 0;
    this.channels = inputs.map((input) => ({
      id: input.id, labelPtBr: input.labelPtBr ?? input.id, volume: 1, muted: false, solo: false,
      byteLength: input.mp3?.sizeBytes ?? 0, sha256: input.mp3?.sha256 ?? '',
    }));
    this.emit();
    let downloadFailed = false;
    try {
      if (inputs.length < 2 || inputs.length > 10 || total <= 0 || inputs.some((input, i) =>
        input.id !== `t${i + 1}` || !input.mp3 || input.sampleRate !== sampleRate || input.totalFrames !== total)) {
        return this.failed('Dados de reprodução inválidos.', false);
      }
      const engine = await this.createEngine(sampleRate);
      if (stale()) {
        engine.close();
        return this.getSnapshot();
      }
      this.engine = engine;
      engine.listen((status) => {
        if (!stale()) this.status(status);
      }, (message) => {
        if (!stale()) this.failed(message);
      });

      const lengths = new Array<number>(inputs.length).fill(0);
      let next = 0;
      let abandoned = false;
      const download = async () => {
        while (next < inputs.length && !stale() && !abandoned) {
          const i = next++;
          const source = inputs[i]!.mp3!;
          const bytes = await source.read().catch((error: unknown) => {
            downloadFailed = true;
            throw error;
          });
          if (stale() || abandoned) return;
          lengths[i] = await engine.addTrack(i, bytes, {
            sampleRate, frames: source.frames, sizeBytes: source.sizeBytes, sha256: source.sha256, channels: source.channels,
          });
        }
      };
      try {
        await Promise.all(Array.from({ length: DOWNLOADS }, download));
      } catch (error) {
        abandoned = true;
        throw error;
      }
      if (stale()) return this.getSnapshot();

      this.sampleRate = sampleRate;
      this.totalFrames = total;
      engine.send({ type: 'tracks', lengths, total });
      this.sendGains();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const ready = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), this.primeTimeoutMs);
        this.primed = () => resolve(true);
      });
      this.seekEngine(0);
      const primed = await ready;
      clearTimeout(timer);
      if (stale()) return this.getSnapshot();
      if (!primed) return this.failed('A decodificação das faixas não começou a tempo.');
      this.state = 'ready';
      this.emit();
      return this.getSnapshot();
    } catch (error) {
      if (stale()) return this.getSnapshot();
      return this.failed(error instanceof Error ? error.message : 'Falha ao carregar faixas no mixer.', !downloadFailed);
    }
  }

  private status(status: WorkletStatus): void {
    if (status.epoch !== this.epoch) return;
    if (status.primed) {
      const resolve = this.primed;
      this.primed = null;
      resolve?.();
    }
    if (this.state === 'loading') return;
    if (status.ended && this.state === 'playing') {
      this.state = 'ready';
      this.seekEngine(0);
      this.emit();
      return;
    }
    this.offsetFrames = status.position;
  }

  private seekEngine(frame: number): void {
    this.epoch += 1;
    this.offsetFrames = frame;
    this.engine?.send({ type: 'seek', epoch: this.epoch, position: frame });
  }

  private sendGains(): void {
    this.engine?.send({ type: 'gains', tracks: this.channels.map((c) => this.audible(c)), master: this.masterVolume });
  }

  private get loaded(): boolean {
    return this.engine !== null && (this.state === 'ready' || this.state === 'playing' || this.state === 'paused');
  }

  async play(): Promise<SixStemMixerSnapshot> {
    if (!this.loaded || this.state === 'playing') return this.getSnapshot();
    const generation = this.generation;
    const action = ++this.actions;
    try {
      await this.engine!.resume();
    } catch {
      if (generation !== this.generation || action !== this.actions) return this.getSnapshot();
      return this.failed('Falha ao iniciar o áudio neste navegador.');
    }
    if (generation !== this.generation || action !== this.actions || !this.loaded) return this.getSnapshot();
    if (this.offsetFrames >= this.totalFrames) this.seekEngine(0);
    this.engine!.send({ type: 'play' });
    this.state = 'playing';
    this.emit();
    return this.getSnapshot();
  }

  pause(): SixStemMixerSnapshot {
    this.actions += 1;
    if (this.state !== 'playing') return this.getSnapshot();
    this.engine?.send({ type: 'pause' });
    this.state = 'paused';
    this.emit();
    return this.getSnapshot();
  }

  stop(): SixStemMixerSnapshot {
    this.actions += 1;
    if (!this.loaded) return this.getSnapshot();
    this.engine?.send({ type: 'pause' });
    this.state = 'ready';
    this.seekEngine(0);
    this.emit();
    return this.getSnapshot();
  }

  seekFrame(frame: number): SixStemMixerSnapshot {
    this.actions += 1;
    if (!this.loaded) return this.getSnapshot();
    this.seekEngine(clampFrame(frame, this.totalFrames));
    this.emit();
    return this.getSnapshot();
  }

  private change(id: string, apply: (channel: Channel) => void): SixStemMixerSnapshot {
    const channel = this.channels.find((c) => c.id === id);
    if (this.disposed || !channel) return this.getSnapshot();
    apply(channel);
    this.sendGains();
    this.emit();
    return this.getSnapshot();
  }

  setStemVolume(id: string, volume: number): SixStemMixerSnapshot {
    return this.change(id, (c) => { c.volume = unit(volume); });
  }

  toggleStemMute(id: string): SixStemMixerSnapshot {
    return this.change(id, (c) => { c.muted = !c.muted; });
  }

  toggleStemSolo(id: string): SixStemMixerSnapshot {
    return this.change(id, (c) => { c.solo = !c.solo; });
  }

  setMasterVolume(volume: number): SixStemMixerSnapshot {
    if (this.disposed) return this.getSnapshot();
    this.masterVolume = unit(volume);
    this.sendGains();
    this.emit();
    return this.getSnapshot();
  }

  setTargetLibrary(target: TargetAudioLibraryKind): SixStemMixerSnapshot {
    if (!this.disposed) {
      this.targetLibrary = target;
      this.emit();
    }
    return this.getSnapshot();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.generation += 1;
    this.release();
    this.channels = [];
    this.state = 'disposed';
    this.emit();
    this.listeners.clear();
  }
}
