// Homologation only (not committed): the same server as m22-e2-r2-server.ts with the MP3 codec opened IN MEMORY for
// this process. audio-codec.ts is not changed. The wrapped server keeps its own isolation guard.
import { CODEC_PROFILES } from '../src/features/ministry_audio/audio-codec';

if (process.env.NODE_ENV !== 'test' || process.env.LOUVAIO_LOCAL_EMULATORS !== '1' || process.env.VERCEL) {
  throw new Error('Isolation guard failed.');
}
(CODEC_PROFILES.mp3_cbr256 as { serverByteValidation: boolean }).serverByteValidation = true;
void import('./m22-e2-r2-server');
