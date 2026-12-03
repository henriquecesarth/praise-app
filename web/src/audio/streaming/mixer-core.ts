// The mix of the streaming multitrack player, run inside the AudioWorklet. One sample position drives every track, so
// tracks cannot drift apart: a sample is only rendered when all of them have it (or have already ended).
import type { DecodedBlock } from './protocol';

const RAMP_SECONDS = 0.005;
const PRIMED_SECONDS = 1;

interface Track {
  length: number;
  blocks: DecodedBlock[];
  /** First mix sample not yet received. */
  end: number;
  gain: number;
  target: number;
}

export class MultitrackMixerCore {
  private tracks: Track[] = [];
  private total = 0;
  private master = 1;
  private masterTarget = 1;
  private readonly step: number;
  private readonly primedSamples: number;
  position = 0;
  epoch = 0;
  playing = false;
  buffering = false;
  ended = false;

  constructor(sampleRate: number) {
    this.step = 1 / Math.max(1, Math.round(sampleRate * RAMP_SECONDS));
    this.primedSamples = Math.round(sampleRate * PRIMED_SECONDS);
  }

  setTracks(lengths: readonly number[], total: number): void {
    this.tracks = lengths.map((length, i) => ({
      length, blocks: [], end: 0, gain: this.tracks[i]?.gain ?? 1, target: this.tracks[i]?.target ?? 1,
    }));
    this.total = total;
    this.position = 0;
  }

  setGains(gains: readonly number[], master: number): void {
    gains.forEach((value, i) => {
      const track = this.tracks[i];
      if (!track) return;
      track.target = value;
      if (!this.playing) track.gain = value;
    });
    this.masterTarget = master;
    if (!this.playing) this.master = master;
  }

  seek(epoch: number, position: number): void {
    this.epoch = epoch;
    this.position = Math.max(0, Math.min(this.total, Math.floor(position)));
    this.ended = false;
    this.buffering = false;
    for (const track of this.tracks) {
      track.blocks = [];
      track.end = this.position;
    }
  }

  /** Blocks of an older seek are dropped. A hole in a track is a defect of the producer and is reported. */
  push(block: DecodedBlock): void {
    if (block.epoch !== this.epoch) return;
    const track = this.tracks[block.track];
    if (!track) return;
    if (block.start !== track.end) throw new Error(`Faixa ${block.track + 1} fora de sequência.`);
    track.blocks.push(block);
    track.end += block.left.length;
  }

  private has(samples: number): boolean {
    return this.tracks.every((track) => track.end >= Math.min(this.position + samples, track.length));
  }

  get primed(): boolean {
    return this.tracks.length > 0 && this.has(this.primedSamples);
  }

  /** Fills one render quantum; silence while paused, finished or waiting for a track. */
  render(left: Float32Array, right: Float32Array): void {
    left.fill(0);
    right.fill(0);
    if (!this.playing || this.tracks.length === 0) return;
    const count = Math.min(left.length, this.total - this.position);
    if (count > 0) {
      if (!this.has(count)) {
        this.buffering = true;
        return;
      }
      this.buffering = false;
      for (const track of this.tracks) this.add(track, left, right, count);
      for (let i = 0; i < count; i += 1) {
        this.master = this.approach(this.master, this.masterTarget);
        left[i]! *= this.master;
        right[i]! *= this.master;
      }
      this.position += count;
    }
    if (this.position >= this.total) {
      this.playing = false;
      this.ended = true;
    }
  }

  private approach(value: number, target: number): number {
    if (value === target) return value;
    return value < target ? Math.min(target, value + this.step) : Math.max(target, value - this.step);
  }

  private add(track: Track, left: Float32Array, right: Float32Array, count: number): void {
    while (track.blocks.length > 0 && track.blocks[0]!.start + track.blocks[0]!.left.length <= this.position) track.blocks.shift();
    let done = 0;
    let index = 0;
    const available = Math.max(0, Math.min(count, track.length - this.position));
    while (done < available) {
      const block = track.blocks[index]!;
      const from = this.position + done - block.start;
      const n = Math.min(available - done, block.left.length - from);
      const blockRight = block.right ?? block.left;
      for (let i = 0; i < n; i += 1) {
        track.gain = this.approach(track.gain, track.target);
        left[done + i]! += block.left[from + i]! * track.gain;
        right[done + i]! += blockRight[from + i]! * track.gain;
      }
      done += n;
      index += 1;
    }
    for (let i = done; i < count; i += 1) track.gain = this.approach(track.gain, track.target);
  }
}
