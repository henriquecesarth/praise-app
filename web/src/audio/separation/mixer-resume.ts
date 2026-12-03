// Where a listener was, so that another mixer of the same recording can take over: position, transport and mix.
import type { MixerController, SixStemMixerSnapshot } from './six-stem-mixer';

export interface MixerResume {
  frame: number;
  playing: boolean;
  master: number;
  tracks: Array<{ id: string; volume: number; muted: boolean; solo: boolean }>;
}

export function captureMixerResume(snapshot: SixStemMixerSnapshot): MixerResume {
  return {
    frame: snapshot.currentFrame,
    playing: snapshot.state === 'playing',
    master: snapshot.masterVolume,
    tracks: snapshot.orderedStems.map(({ id, volume, muted, solo }) => ({ id, volume, muted, solo })),
  };
}

/** The mixer must have just loaded the recording the state came from. The mix is restored before anything sounds. */
export async function applyMixerResume(mixer: MixerController, resume: MixerResume): Promise<void> {
  mixer.setMasterVolume(resume.master);
  for (const { id, volume, muted, solo } of resume.tracks) {
    const track = id as Parameters<MixerController['setStemVolume']>[0];
    mixer.setStemVolume(track, volume);
    if (mixer.getSnapshot().stems[track]?.muted === !muted) mixer.toggleStemMute(track);
    if (mixer.getSnapshot().stems[track]?.solo === !solo) mixer.toggleStemSolo(track);
  }
  mixer.seekFrame(resume.frame);
  if (resume.playing) await mixer.play();
}
