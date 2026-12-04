import { useEffect, useState, useSyncExternalStore } from 'react';
import type { MinistryAudioRecord } from '../audio/ministry-audio-contract';
import { MinistryPlaybackSession } from '../audio/ministry-playback-session';
import { RehearsalDesktop, RehearsalFullscreen, RehearsalMiniBar, RehearsalSheet, type RehearsalViewProps } from './rehearsal/RehearsalViews';
import SongMultitrack, { type SongMultitrackProps } from './SongMultitrack';

const WIDE = '(min-width: 1024px)';

function useWideScreen(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia?.(WIDE);
      media?.addEventListener('change', changed);
      return () => media?.removeEventListener('change', changed);
    },
    () => window.matchMedia?.(WIDE).matches ?? false,
  );
}

/**
 * The song screen's multitracks and their one playback. The sheet, the minimal bar, full screen and the desktop layout
 * are views over the same session: moving between them never touches the sound. Leaving the song (unmount) or changing
 * its version ends it; another song, ministry or user remounts this whole component.
 */
export default function SongRehearsal(props: Omit<SongMultitrackProps, 'onOpen' | 'onFullscreen'>) {
  const [session] = useState(() => new MinistryPlaybackSession(props.ministryId));
  const playback = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [view, setView] = useState<'open' | 'mini' | 'full'>('open');
  const wide = useWideScreen();

  useEffect(() => () => session.close(), [session, props.version.id]);

  function load(recording: MinistryAudioRecord) {
    const now = session.getSnapshot();
    if (now.recording?.id !== recording.id || now.status === 'error') void session.open(recording);
  }

  const viewProps: RehearsalViewProps = {
    session,
    playback,
    onMinimize: () => setView('mini'),
    onExpand: () => setView('open'),
    onFullscreen: () => setView('full'),
    onLeaveFullscreen: () => setView('open'),
    onEnd: () => { session.close(); setView('open'); },
  };

  return (
    <div className="min-w-0" data-testid="song-multitrack-area">
      <SongMultitrack
        {...props}
        onOpen={(recording) => { load(recording); setView('open'); }}
        onFullscreen={(recording) => { load(recording); setView('full'); }}
      />
      {playback.recording && (view === 'full' ? <RehearsalFullscreen {...viewProps} />
        : wide ? <RehearsalDesktop {...viewProps} />
          : view === 'mini' ? <RehearsalMiniBar {...viewProps} />
            : <RehearsalSheet {...viewProps} />)}
    </div>
  );
}
