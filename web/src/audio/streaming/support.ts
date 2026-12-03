// Whether this browser can play a multitrack MP3 while decoding it. Anything missing or different keeps the previous
// path (decode everything first), which works without meeting the memory and opening targets.
import { browserDecoderFactory, webCodecs } from './browser-decoder';
import { CLICK_FRAMES, CLICK_MP3_BASE64, CLICK_SAMPLE, CLICK_SAMPLE_RATE } from './calibration-fixture';
import { indexMp3Track, MP3_SAMPLES_PER_FRAME, type Mp3FrameIndex } from './mp3-frame-index';
import { TrackDecoder, type DecoderFactory } from './track-decoder';

const CALIBRATION_TIMEOUT_MS = 3000;
/** The fixture is repeated so that a window can be opened in the middle of a stream, with a full preroll. */
const COPIES = 3;
const FIXTURE_SAMPLES = CLICK_FRAMES;
const LAST_CLICK = (COPIES - 1) * FIXTURE_SAMPLES + CLICK_SAMPLE;
const WINDOW_START = LAST_CLICK - 4 * MP3_SAMPLES_PER_FRAME;

function clickStream(): { bytes: Uint8Array; index: Mp3FrameIndex } {
  const fixture = Uint8Array.from(atob(CLICK_MP3_BASE64), (value) => value.charCodeAt(0));
  const one = indexMp3Track(fixture, CLICK_SAMPLE_RATE, CLICK_FRAMES);
  const head = fixture.subarray(0, one.offsets[0]);
  const audio = fixture.subarray(one.offsets[0], one.offsets[one.frameCount]);
  const bytes = new Uint8Array(head.length + COPIES * audio.length);
  bytes.set(head);
  for (let copy = 0; copy < COPIES; copy += 1) bytes.set(audio, head.length + copy * audio.length);
  return { bytes, index: indexMp3Track(bytes, CLICK_SAMPLE_RATE, COPIES * CLICK_FRAMES) };
}

/**
 * Decodes the click fixture through the production [TrackDecoder]: whole, up to the check of the raw length at the end,
 * and again from a window in the middle. The click must land on its own sample and both runs must agree.
 */
export function calibrateDecoder(factory: DecoderFactory, timeoutMs = CALIBRATION_TIMEOUT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    let decoder: TrackDecoder | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const done = (value: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      decoder?.release();
      resolve(value);
    };
    try {
      const { bytes, index } = clickStream();
      const whole = new Float32Array(index.audioSamples);
      const again = new Float32Array(index.audioSamples);
      let target = whole;
      timer = setTimeout(() => done(false), timeoutMs);
      decoder = new TrackDecoder(0, bytes, index, CLICK_SAMPLE_RATE, factory, (block) => {
        target.set(block.left, block.start);
      }, () => done(false), () => {
        if (target === whole) {
          let peak = LAST_CLICK - MP3_SAMPLES_PER_FRAME;
          for (let i = peak; i < LAST_CLICK + MP3_SAMPLES_PER_FRAME; i += 1) {
            if (Math.abs(whole[i]!) > Math.abs(whole[peak]!)) peak = i;
          }
          if (Math.abs(peak - LAST_CLICK) > 1 || Math.abs(whole[peak]!) <= 0.5) {
            done(false);
            return;
          }
          target = again;
          // Outside the callback of the finished run, which is about to be replaced.
          queueMicrotask(() => {
            if (!settled) decoder!.seek(1, WINDOW_START);
          });
          return;
        }
        for (let i = WINDOW_START; i < index.audioSamples; i += 1) {
          if (Math.abs(again[i]! - whole[i]!) > 1e-3) {
            done(false);
            return;
          }
        }
        done(true);
      });
      decoder.seek(0, 0);
    } catch {
      done(false);
    }
  });
}

let calibration: Promise<boolean> | null = null;

export async function supportsStreamingMp3(sampleRate: number, channels: readonly number[]): Promise<boolean> {
  const { AudioDecoder } = webCodecs();
  if (!AudioDecoder || typeof Worker !== 'function' || typeof AudioWorkletNode !== 'function') return false;
  try {
    for (const numberOfChannels of new Set(channels)) {
      if (!(await AudioDecoder.isConfigSupported({ codec: 'mp3', sampleRate, numberOfChannels })).supported) return false;
    }
    calibration ??= calibrateDecoder(browserDecoderFactory());
    const verified = await calibration;
    if (!verified) calibration = null; // a transient failure may not repeat
    return verified;
  } catch {
    return false;
  }
}
