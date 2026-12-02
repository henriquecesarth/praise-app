import {
  MAX_MINISTRY_AUDIO_SAMPLE_RATE,
  MAX_MINISTRY_AUDIO_SECONDS,
  MINISTRY_MP3_EXTRA_FRAMES,
} from '../audio/ministry-audio-contract';
import { SixStemWebAudioMixerController } from '../audio/separation/six-stem-mixer';

const MAX_LIBRARY_FRAMES = MAX_MINISTRY_AUDIO_SECONDS * MAX_MINISTRY_AUDIO_SAMPLE_RATE + MINISTRY_MP3_EXTRA_FRAMES;

/** An imported MP3 song of exactly 600 s decodes to a few frames more, so the mixer allows them; the manifest is checked per track. */
export const LIBRARY_MIXER_LIMITS = {
  seconds: MAX_MINISTRY_AUDIO_SECONDS + 1,
  frames: MAX_LIBRARY_FRAMES,
  wavBytes: 44 + MAX_LIBRARY_FRAMES * 4,
};

/** The mixer of the ministry library (playback only, no WAV downloads), shared by the library and the local preview. */
export const createLibraryMixer = () => new SixStemWebAudioMixerController({
  limits: LIBRARY_MIXER_LIMITS,
  enableWavDownloads: false,
});
