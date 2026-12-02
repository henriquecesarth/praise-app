import { describe, expect, it } from 'vitest';
import { MINISTRY_MP3_EXTRA_FRAMES } from '../audio/ministry-audio-contract';
import { LIBRARY_MIXER_LIMITS } from './ministry-audio-mixer';

describe('library mixer limits', () => {
  it.each([44_100, 48_000])('accept the longest published MP3 track at %i Hz', (sampleRate) => {
    const frames = sampleRate * 600 + MINISTRY_MP3_EXTRA_FRAMES;
    expect(frames).toBeLessThanOrEqual(Math.min(sampleRate * LIBRARY_MIXER_LIMITS.seconds, LIBRARY_MIXER_LIMITS.frames));
    expect(44 + frames * 4).toBeLessThanOrEqual(LIBRARY_MIXER_LIMITS.wavBytes);
  });
});
