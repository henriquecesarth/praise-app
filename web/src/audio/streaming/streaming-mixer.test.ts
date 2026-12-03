import { describe, expect, it } from 'vitest';
import { indexMp3Track, MP3_SAMPLES_PER_FRAME } from './mp3-frame-index';
import { MultitrackMixerCore } from './mixer-core';
import type { DecodedBlock, WorkletStatus } from './protocol';
import { PREROLL_FRAMES, TrackDecoder, type DecodedAudioLike, type DecoderFactory } from './track-decoder';
import { StreamingMultitrackMixerController, type StreamingEngine } from './streaming-mixer-controller';
import { calibrateDecoder } from './support';
import { applyMixerResume } from '../separation/mixer-resume';
import { CLICK_FRAMES, CLICK_MP3_BASE64, CLICK_SAMPLE, CLICK_SAMPLE_RATE } from './calibration-fixture';

// ---- synthetic MPEG-1 Layer III frames (headers only; a fake decoder supplies the samples) ----

function frame(mono: boolean, tag?: { delay: number; padding: number; writer: string }) {
  const bytes = new Uint8Array(417); // 128 kb/s, 44.1 kHz, no padding bit
  bytes.set([0xff, 0xfb, 0x90, mono ? 0xc0 : 0x00]);
  if (tag) {
    const at = 4 + (mono ? 17 : 32);
    bytes.set([...'Info'].map((c) => c.charCodeAt(0)), at);
    const field = at + 8; // flags 0
    bytes.set([...tag.writer.padEnd(9, ' ')].map((c) => c.charCodeAt(0)), field);
    bytes[field + 21] = tag.delay >> 4;
    bytes[field + 22] = ((tag.delay & 0x0f) << 4) | (tag.padding >> 8);
    bytes[field + 23] = tag.padding & 0xff;
  }
  return bytes;
}

function file(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => { out.set(p, at); return at + p.length; }, 0);
  return out;
}

const stream = (count: number, mono = false, tag?: { delay: number; padding: number; writer: string }) =>
  file(...(tag ? [frame(mono, tag)] : []), ...Array.from({ length: count }, () => frame(mono)));

describe('indexMp3Track', () => {
  it('skips ID3v2, padding and the Info frame and trims the tag delay plus the decoder delay', () => {
    const id3 = new Uint8Array(10 + 20);
    id3.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 20]);
    const trailer = new Uint8Array(128);
    trailer.set([0x54, 0x41, 0x47]);
    const bytes = file(id3, new Uint8Array(5), stream(20, false, { delay: 576, padding: 1000, writer: 'LAME3.100' }), trailer);
    const index = indexMp3Track(bytes, 44100, 20 * 1152);
    expect(index).toMatchObject({ channels: 2, frameCount: 20, skipSamples: 576 + 529, audioSamples: 20 * 1152 - 576 - 1000 });
    expect(index.offsets[0]).toBe(30 + 5 + 417);
    expect(index.offsets[20]).toBe(bytes.length - 128);
  });

  it('keeps only what the raw output holds without a tag, or with an unknown writer', () => {
    expect(indexMp3Track(stream(10, true), 44100, 10 * 1152)).toMatchObject({ channels: 1, skipSamples: 529, audioSamples: 10 * 1152 - 529 });
    expect(indexMp3Track(stream(10, false, { delay: 576, padding: 700, writer: 'Other' }), 44100, 10 * 1152))
      .toMatchObject({ skipSamples: 529, audioSamples: 10 * 1152 - 529 });
  });

  it.each([
    ['a wrong frame count', () => indexMp3Track(stream(10), 44100, 11 * 1152)],
    ['a wrong rate', () => indexMp3Track(stream(10), 48000, 10 * 1152)],
    ['mixed channel modes', () => indexMp3Track(file(frame(false), frame(true)), 44100, 2 * 1152)],
    ['a truncated frame', () => indexMp3Track(stream(2).subarray(0, 500), 44100, 2 * 1152)],
    ['not an MP3', () => indexMp3Track(new Uint8Array(64).fill(7), 44100, 1152)],
  ])('refuses %s', (_, run) => {
    expect(run).toThrow(/MP3 inválido/);
  });
});

// ---- a decoder whose raw sample n has the value n, so every trimmed sample can be located ----

function countingFactory(channels: number, fed: number[] = []): DecoderFactory {
  return {
    create({ output }) {
      let raw = -1;
      let closed = false;
      const queue: Array<() => void> = [];
      return {
        decodeQueueSize: 0,
        configure: () => {},
        decode: (chunk) => {
          const index = chunk as number;
          fed.push(index);
          if (raw < 0) raw = index * MP3_SAMPLES_PER_FRAME;
          const start = raw;
          raw += MP3_SAMPLES_PER_FRAME;
          queue.push(() => output({
            numberOfFrames: MP3_SAMPLES_PER_FRAME,
            numberOfChannels: channels,
            copyTo: (destination, { planeIndex }) => {
              for (let i = 0; i < destination.length; i += 1) destination[i] = (planeIndex ? -1 : 1) * (start + i);
            },
            close: () => {},
          } satisfies DecodedAudioLike));
          queueMicrotask(() => { if (!closed) queue.shift()?.(); });
        },
        flush: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
        close: () => { closed = true; },
      };
    },
    chunk: ({ timestamp }) => Math.round((timestamp * 44100) / 1e6 / MP3_SAMPLES_PER_FRAME),
  };
}

/** A decoder of the calibration stream: silence but for a click at sample 4410 of each repeated copy (11 frames). */
function clickFactory(fault: { extraFrameAtEnd?: boolean; dropFirstFrameMidStream?: boolean } = {}): DecoderFactory {
  const delay = indexMp3Track(Uint8Array.from(atob(CLICK_MP3_BASE64), (v) => v.charCodeAt(0)), CLICK_SAMPLE_RATE, CLICK_FRAMES).skipSamples;
  return {
    create({ output }) {
      let raw = -1;
      let skip = false;
      const emit = (start: number) => output({
        numberOfFrames: MP3_SAMPLES_PER_FRAME,
        numberOfChannels: 1,
        copyTo: (destination) => {
          for (let i = 0; i < destination.length; i += 1) {
            destination[i] = (start + i - delay) % CLICK_FRAMES === CLICK_SAMPLE ? 0.9 : 0;
          }
        },
        close: () => {},
      });
      return {
        decodeQueueSize: 0,
        configure: () => {},
        decode: (chunk) => {
          if (raw < 0) {
            raw = (chunk as number) * MP3_SAMPLES_PER_FRAME;
            skip = Boolean(fault.dropFirstFrameMidStream) && raw > 0;
          }
          if (skip) {
            skip = false;
            return;
          }
          emit(raw);
          raw += MP3_SAMPLES_PER_FRAME;
        },
        flush: async () => { if (fault.extraFrameAtEnd) emit(raw); },
        close: () => {},
      };
    },
    chunk: ({ timestamp }) => Math.round((timestamp * 44100) / 1e6 / MP3_SAMPLES_PER_FRAME),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('TrackDecoder', () => {
  const index = indexMp3Track(stream(300, false, { delay: 576, padding: 1000, writer: 'LAME3.100' }), 44100, 300 * 1152);
  const bytes = stream(300, false, { delay: 576, padding: 1000, writer: 'LAME3.100' });

  function run() {
    const blocks: DecodedBlock[] = [];
    const failures: string[] = [];
    const fed: number[] = [];
    const decoder = new TrackDecoder(0, bytes, index, 44100, countingFactory(2, fed), (b) => blocks.push(b), (m) => failures.push(m));
    return { decoder, blocks, failures, fed };
  }

  function check(blocks: DecodedBlock[], from: number) {
    let at = from;
    for (const block of blocks) {
      expect(block.start).toBe(at);
      for (const i of [0, block.left.length - 1]) {
        expect(block.left[i]).toBe(at + i + index.skipSamples);
        expect(block.right![i]).toBe(-(at + i + index.skipSamples));
      }
      at += block.left.length;
    }
    return at;
  }

  it('decodes a few seconds ahead, continues as the position advances and ends on the last sample', async () => {
    const { decoder, blocks, failures } = run();
    decoder.seek(1, 0);
    await settle();
    const first = check(blocks, 0);
    expect(first).toBeGreaterThanOrEqual(2.8 * 44100);
    expect(first).toBeLessThan(4 * 44100);
    for (let consumed = 44100; consumed < index.audioSamples + 44100; consumed += 44100) {
      decoder.advance(1, Math.min(consumed, index.audioSamples));
      await settle();
    }
    expect(check(blocks, 0)).toBe(index.audioSamples);
    expect(failures).toEqual([]);
  });

  it('opens a window with preroll after a seek and gives exactly the target sample first', async () => {
    const { decoder, blocks, fed } = run();
    decoder.seek(1, 0);
    await settle();
    blocks.length = 0;
    fed.length = 0;
    decoder.seek(2, 200_000);
    await settle();
    expect(fed[0]).toBe(Math.floor((200_000 + index.skipSamples) / 1152) - PREROLL_FRAMES);
    expect(blocks.every((b) => b.epoch === 2)).toBe(true);
    check(blocks, 200_000);
    decoder.advance(1, index.audioSamples); // an older epoch moves nothing
    decoder.seek(3, index.audioSamples + 10);
    blocks.length = 0;
    await settle();
    expect(blocks).toEqual([]);
  });

  it('calibration fails closed when the decoder does not put the click where it belongs', async () => {
    await expect(calibrateDecoder(countingFactory(1), 200)).resolves.toBe(false);
  });

  it('calibration accepts a decoder that is right whole and from a window, and no other', async () => {
    await expect(calibrateDecoder(clickFactory(), 500)).resolves.toBe(true);
    await expect(calibrateDecoder(clickFactory({ extraFrameAtEnd: true }), 500)).resolves.toBe(false);
    await expect(calibrateDecoder(clickFactory({ dropFirstFrameMidStream: true }), 500)).resolves.toBe(false);
  });
});

// ---- mixer core ----

const block = (track: number, start: number, length: number, value: number, epoch = 1): DecodedBlock =>
  ({ type: 'block', epoch, track, start, left: new Float32Array(length).fill(value), right: null });

describe('MultitrackMixerCore', () => {
  function core() {
    const mixer = new MultitrackMixerCore(1000);
    mixer.setTracks([3000, 1500], 3000);
    mixer.seek(1, 0);
    return mixer;
  }
  const render = (mixer: MultitrackMixerCore) => {
    const left = new Float32Array(128);
    const right = new Float32Array(128);
    mixer.render(left, right);
    return left;
  };

  it('holds the position in silence until every track has the samples', () => {
    const mixer = core();
    mixer.playing = true;
    mixer.push(block(0, 0, 3000, 0.25));
    expect(render(mixer)[0]).toBe(0);
    expect([mixer.position, mixer.buffering]).toEqual([0, true]);
    mixer.push(block(1, 0, 1500, 0.5));
    const out = render(mixer);
    expect([out[0], out[127], mixer.position, mixer.buffering]).toEqual([0.75, 0.75, 128, false]);
  });

  it('plays a shorter track as silence after its end and stops at the end of the mix', () => {
    const mixer = core();
    mixer.push(block(0, 0, 3000, 0.25));
    mixer.push(block(1, 0, 1500, 0.5));
    expect(mixer.primed).toBe(true);
    mixer.playing = true;
    let last = new Float32Array(0);
    while (mixer.playing) last = render(mixer);
    expect([mixer.position, mixer.ended]).toEqual([3000, true]);
    expect(last[0]).toBe(0.25);
  });

  it('drops blocks of an older seek and refuses a hole', () => {
    const mixer = core();
    mixer.seek(2, 100);
    mixer.push(block(0, 0, 50, 1, 1));
    expect(() => mixer.push(block(0, 200, 50, 1, 2))).toThrow(/fora de sequência/);
    mixer.push(block(0, 100, 50, 1, 2));
  });

  it('ramps gains while playing and applies them at once while paused', () => {
    const mixer = core();
    mixer.push(block(0, 0, 3000, 1));
    mixer.push(block(1, 0, 1500, 0));
    mixer.setGains([0.5, 1], 1);
    mixer.playing = true;
    expect(render(mixer)[0]).toBe(0.5);
    mixer.setGains([0, 1], 1);
    const out = render(mixer);
    expect(out[0]).toBeCloseTo(0.3, 5);
    expect(out[5]).toBe(0);
  });
});

// ---- controller ----

function fakeEngine() {
  const sent: Array<Parameters<StreamingEngine['send']>[0]> = [];
  let status: (value: WorkletStatus) => void = () => {};
  let error: (message: string) => void = () => {};
  const engine = {
    closed: false,
    sent,
    added: [] as number[],
    addTrack: async (index: number) => { engine.added.push(index); return 90_000; },
    send(message: Parameters<StreamingEngine['send']>[0]) {
      sent.push(message);
      if (message.type === 'seek') queueMicrotask(() => engine.report({ epoch: message.epoch, position: message.position, primed: true }));
    },
    report(value: Partial<WorkletStatus>) {
      status({ type: 'status', epoch: 0, position: 0, playing: false, buffering: false, primed: false, ended: false, ...value });
    },
    fail: (message: string) => error(message),
    listen(onStatus: typeof status, onError: typeof error) { status = onStatus; error = onError; },
    resume: async () => {},
    close() { engine.closed = true; },
  };
  return engine;
}

const inputs = (count = 3) => Array.from({ length: count }, (_, i) => ({
  id: `t${i + 1}`, labelPtBr: `Faixa ${i + 1}`, sampleRate: 44100, totalFrames: 100_000,
  wavBytes: async () => new Uint8Array(0),
  mp3: { read: async () => new Uint8Array([i]), frames: 100_224, sizeBytes: 1, sha256: 'a'.repeat(64), channels: 2 as const },
}));

describe('StreamingMultitrackMixerController', () => {
  it('opens, plays, seeks, ends and releases the engine', async () => {
    const engine = fakeEngine();
    const mixer = new StreamingMultitrackMixerController(async () => engine);
    const loaded = await mixer.loadStems(inputs());
    expect(loaded.state).toBe('ready');
    expect(loaded.orderedStems.map((s) => s.labelPtBr)).toEqual(['Faixa 1', 'Faixa 2', 'Faixa 3']);
    expect(engine.added.sort()).toEqual([0, 1, 2]);
    expect(engine.sent.find((m) => m.type === 'tracks')).toEqual({ type: 'tracks', lengths: [90_000, 90_000, 90_000], total: 100_000 });

    mixer.toggleStemSolo('t2');
    expect(engine.sent.at(-1)).toEqual({ type: 'gains', tracks: [0, 1, 0], master: 1 });
    await mixer.play();
    const epoch = (engine.sent.filter((m) => m.type === 'seek').at(-1) as { epoch: number }).epoch;
    engine.report({ epoch, position: 4410, playing: true });
    expect(mixer.getSnapshot().currentFrame).toBe(4410);
    mixer.seekFrame(50_000);
    engine.report({ epoch, position: 5000, playing: true }); // stale: from before the seek
    expect(mixer.getSnapshot()).toMatchObject({ state: 'playing', currentFrame: 50_000 });
    engine.report({ epoch: epoch + 1, position: 100_000, ended: true });
    expect(mixer.getSnapshot()).toMatchObject({ state: 'ready', currentFrame: 0 });
    mixer.dispose();
    expect(engine.closed).toBe(true);
    expect(mixer.getSnapshot().state).toBe('disposed');
  });

  it('reports an engine failure and closes it', async () => {
    const engine = fakeEngine();
    const mixer = new StreamingMultitrackMixerController(async () => engine);
    await mixer.loadStems(inputs());
    engine.fail('A faixa 2 não corresponde ao arquivo publicado.');
    expect(mixer.getSnapshot()).toMatchObject({ state: 'error', error: { message: 'A faixa 2 não corresponde ao arquivo publicado.' } });
    expect(engine.closed).toBe(true);
  });

  it('releases an engine that arrives after the mixer was closed, without downloading', async () => {
    const engine = fakeEngine();
    let open: (value: StreamingEngine) => void = () => {};
    const mixer = new StreamingMultitrackMixerController(() => new Promise<StreamingEngine>((resolve) => { open = resolve; }));
    const loading = mixer.loadStems(inputs());
    mixer.dispose();
    open(engine);
    await loading;
    expect([engine.closed, engine.added]).toEqual([true, []]);
  });

  it('tells the caller when the player failed, but not when a download did', async () => {
    let failures = 0;
    const count = () => { failures += 1; };
    const engine = fakeEngine();
    const mixer = new StreamingMultitrackMixerController(async () => engine, 1000, count);
    const broken = inputs();
    broken[1]!.mp3.read = async () => { throw new Error('Falha de rede.'); };
    expect((await mixer.loadStems(broken)).state).toBe('error');
    expect(failures).toBe(0);
    await mixer.loadStems(inputs());
    engine.fail('A decodificação de áudio parou de responder.');
    expect(failures).toBe(1);
    const missing = new StreamingMultitrackMixerController(async () => { throw new Error('sem áudio'); }, 1000, count);
    await missing.loadStems(inputs());
    expect(failures).toBe(2);
  });

  it('hands over where the listener was when the player fails while playing', async () => {
    const engine = fakeEngine();
    const resumes: unknown[] = [];
    const mixer = new StreamingMultitrackMixerController(async () => engine, 1000, (resume) => resumes.push(resume));
    await mixer.loadStems(inputs());
    mixer.toggleStemMute('t3');
    mixer.setStemVolume('t2', 0.5);
    mixer.setMasterVolume(0.8);
    await mixer.play();
    const epoch = (engine.sent.filter((m) => m.type === 'seek').at(-1) as { epoch: number }).epoch;
    engine.report({ epoch, position: 44_100, playing: true });
    engine.fail('A decodificação de áudio parou de responder.');
    expect(resumes).toEqual([{
      frame: 44_100, playing: true, master: 0.8,
      tracks: [
        { id: 't1', volume: 1, muted: false, solo: false },
        { id: 't2', volume: 0.5, muted: false, solo: false },
        { id: 't3', volume: 1, muted: true, solo: false },
      ],
    }]);
  });

  it('restores the mix and the position on the next player and stays paused if the listener was paused', async () => {
    const engine = fakeEngine();
    const mixer = new StreamingMultitrackMixerController(async () => engine);
    await mixer.loadStems(inputs());
    await applyMixerResume(mixer, {
      frame: 30_000, playing: false, master: 0.6,
      tracks: [
        { id: 't1', volume: 0.25, muted: false, solo: true },
        { id: 't2', volume: 1, muted: true, solo: false },
        { id: 't3', volume: 1, muted: false, solo: false },
      ],
    });
    const snapshot = mixer.getSnapshot();
    expect(snapshot).toMatchObject({ state: 'ready', currentFrame: 30_000, masterVolume: 0.6 });
    expect(snapshot.orderedStems.map((s) => [s.volume, s.muted, s.solo])).toEqual([
      [0.25, false, true], [1, true, false], [1, false, false],
    ]);
    expect(engine.sent.some((m) => m.type === 'play')).toBe(false);
    expect(engine.sent.filter((m) => m.type === 'gains').at(-1)).toEqual({ type: 'gains', tracks: [0.25, 0, 0], master: 0.6 });
  });

  it('ends a load that waits for the first samples as soon as the player fails', async () => {
    const engine = fakeEngine();
    engine.send = () => {};
    const mixer = new StreamingMultitrackMixerController(async () => engine, 60_000);
    const loading = mixer.loadStems(inputs());
    await settle();
    engine.fail('O mixer de áudio parou de responder.');
    expect((await loading).state).toBe('error');
  });

  it('gives up when the decoding never starts', async () => {
    const engine = fakeEngine();
    engine.send = () => {};
    const mixer = new StreamingMultitrackMixerController(async () => engine, 10);
    expect((await mixer.loadStems(inputs())).state).toBe('error');
    expect(engine.closed).toBe(true);
  });
});
