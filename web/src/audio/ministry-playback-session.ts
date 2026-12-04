import { getFriendlyErrorMessage } from '../api';
import { createLibraryMixer, createStreamingLibraryMixer } from '../components/ministry-audio-mixer';
import type { MinistryAudioRecord } from './ministry-audio-contract';
import { prepareMinistryPlayback } from './ministry-playback';
import { applyMixerResume, type MixerResume } from './separation/mixer-resume';
import type { MixerController, MixerTrackId, SixStemMixerSnapshot } from './separation/six-stem-mixer';

export interface PlaybackSessionSnapshot {
  recording: MinistryAudioRecord | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  /** The fast player failed on this recording and the full-decode one took over. */
  fallback: boolean;
  mixer: SixStemMixerSnapshot | null;
}

const IDLE: PlaybackSessionSnapshot = { recording: null, status: 'idle', error: null, fallback: false, mixer: null };
const TICK_MS = 200;

/**
 * One playback for one screen. It owns the downloads and the engine, so the views over it (sheet, bar, full screen,
 * desktop) can come and go without touching the sound. Commands always reach the engine of the moment, also after the
 * fast player is replaced by the full-decode one.
 */
export class MinistryPlaybackSession {
  private snapshot = IDLE;
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private engine: MixerController | null = null;
  private unsubscribe: (() => void) | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private fullDecodeOnly = new Set<string>();
  private resume: { recordingId: string; resume: MixerResume } | null = null;

  constructor(private readonly ministryId: string) {}

  getSnapshot = (): PlaybackSessionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  async open(recording: MinistryAudioRecord): Promise<void> {
    this.release();
    if (this.resume?.recordingId !== recording.id) this.resume = null;
    const request = new AbortController();
    this.request = request;
    const { signal } = request;
    this.publish({ recording, status: 'loading', error: null, fallback: this.fullDecodeOnly.has(recording.id), mixer: null });
    try {
      const prepared = await prepareMinistryPlayback(this.ministryId, recording, signal, !this.fullDecodeOnly.has(recording.id));
      const engine: MixerController = prepared.streaming
        ? createStreamingLibraryMixer((resume) => {
          this.fullDecodeOnly.add(recording.id);
          this.resume = { recordingId: recording.id, resume };
        })
        : createLibraryMixer();
      this.engine = engine;
      this.unsubscribe = engine.subscribe((mixer) => {
        if (this.engine !== engine) return;
        if (mixer.state === 'error') {
          this.failed(recording, prepared.streaming, mixer.error?.message ?? 'Não foi possível reproduzir as faixas.');
        } else if (this.snapshot.status === 'ready') {
          this.apply(mixer);
        }
      });
      const pending = prepared.streaming ? null : this.resume?.resume ?? null;
      const loaded = await engine.loadStems(prepared.stems, prepared.metadata);
      if (this.engine !== engine || loaded.state !== 'ready') return;
      this.publish({ ...this.snapshot, status: 'ready', mixer: engine.getSnapshot() });
      if (!pending) return;
      await applyMixerResume(engine, pending);
      // Kept if playing failed here, so that a retry still starts from this position.
      if (this.engine === engine && engine.getSnapshot().state !== 'error') this.resume = null;
    } catch (reason) {
      if (signal.aborted) return;
      this.release();
      this.publish({ ...this.snapshot, status: 'error', error: getFriendlyErrorMessage(reason), mixer: null });
    }
  }

  /** Stops the sound and the downloads and forgets the recording. */
  close(): void {
    this.release();
    this.resume = null;
    this.publish(IDLE);
  }

  dispose(): void {
    this.close();
    this.listeners.clear();
  }

  play(): void { void this.engine?.play().then(() => this.sync()); }
  pause(): void { this.engine?.pause(); this.sync(); }
  seekFrame(frame: number): void { this.engine?.seekFrame(frame); this.sync(); }
  setStemVolume(id: MixerTrackId, volume: number): void { this.engine?.setStemVolume(id, volume); this.sync(); }
  toggleStemMute(id: MixerTrackId): void { this.engine?.toggleStemMute(id); this.sync(); }
  toggleStemSolo(id: MixerTrackId): void { this.engine?.toggleStemSolo(id); this.sync(); }
  setMasterVolume(volume: number): void { this.engine?.setMasterVolume(volume); this.sync(); }

  private failed(recording: MinistryAudioRecord, streaming: boolean, message: string): void {
    // The full-decode player checks the files again, so a corrupt one is still refused there.
    if (streaming && this.fullDecodeOnly.has(recording.id)) {
      void this.open(recording);
      return;
    }
    this.release();
    this.publish({ ...this.snapshot, status: 'error', error: message, mixer: null });
  }

  private sync(): void {
    if (this.engine && this.snapshot.status === 'ready') this.apply(this.engine.getSnapshot());
  }

  private apply(mixer: SixStemMixerSnapshot): void {
    this.publish({ ...this.snapshot, mixer });
  }

  private release(): void {
    this.request?.abort();
    this.request = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    const engine = this.engine;
    this.engine = null;
    engine?.dispose();
    this.tick(false);
  }

  /** The engines report changes of state, not the passing of time. */
  private tick(playing: boolean): void {
    if (playing && this.ticker === null) {
      this.ticker = setInterval(() => this.sync(), TICK_MS);
    } else if (!playing && this.ticker !== null) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
  }

  private publish(next: PlaybackSessionSnapshot): void {
    this.snapshot = next;
    this.tick(next.mixer?.state === 'playing');
    this.listeners.forEach((listener) => listener());
  }
}
