import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { MinistryPlaybackSession, PlaybackSessionSnapshot } from '../../audio/ministry-playback-session';
import type { MixerStemChannelSnapshot, SixStemMixerSnapshot } from '../../audio/separation/six-stem-mixer';
import './rehearsal.css';

export interface RehearsalViewProps {
  session: MinistryPlaybackSession;
  playback: PlaybackSessionSnapshot;
  onMinimize: () => void;
  onExpand: () => void;
  onFullscreen: () => void;
  onLeaveFullscreen: () => void;
  onEnd: () => void;
}

// Instrument colours of the studio theme, matched by the track name; other names cycle through the same palette.
const INSTRUMENTS: [RegExp, string][] = [
  [/voz|vocal|coro|back/i, 'vocals'], [/bateria|drum|percu/i, 'drums'], [/baixo|bass/i, 'bass'],
  [/viol[aã]o|acoustic/i, 'acoustic'], [/guitar/i, 'electric'], [/tecl|piano|key|pad/i, 'keys'],
  [/click|metr[oô]nomo/i, 'click'], [/guia|guide/i, 'guide'],
];
const PALETTE = ['vocals', 'drums', 'bass', 'acoustic', 'electric', 'keys'];

function trackColor(name: string, index: number): string {
  const found = INSTRUMENTS.find(([pattern]) => pattern.test(name));
  return `var(--inst-${found ? found[1] : PALETTE[index % PALETTE.length]})`;
}

function clock(seconds: number): string {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

const playing = (mixer: SixStemMixerSnapshot | null) => mixer?.state === 'playing';

function silentSummary(mixer: SixStemMixerSnapshot): string {
  const total = `${mixer.orderedStems.length} faixas`;
  const silent = mixer.orderedStems.filter((track) => !track.isAudible).map((track) => track.labelPtBr.toLowerCase());
  if (!silent.length) return total;
  const names = silent.length > 3 ? `${silent.length} sem som`
    : `${silent.length > 1 ? `${silent.slice(0, -1).join(', ')} e ${silent.at(-1)}` : silent[0]} sem som`;
  return `${total} · ${names}`;
}

function PlayButton({ session, mixer, size }: { session: MinistryPlaybackSession; mixer: SixStemMixerSnapshot | null; size: 'small' | 'large' }) {
  const active = playing(mixer);
  return (
    <button
      type="button" className={`rehearsal-play rehearsal-play-${size}`} aria-label={active ? 'Pausar' : 'Tocar'}
      disabled={!mixer} onClick={() => (active ? session.pause() : session.play())}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor">
        {active ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5.5v13l11-6.5z" />}
      </svg>
    </button>
  );
}

function Transport({ session, mixer, skips = false }: { session: MinistryPlaybackSession; mixer: SixStemMixerSnapshot; skips?: boolean }) {
  const end = Math.max(1, mixer.totalFrames);
  const skip = (seconds: number) => session.seekFrame(
    Math.min(end, Math.max(0, mixer.currentFrame + seconds * mixer.sampleRate)),
  );
  return (
    <div className="rehearsal-transport">
      <div className="rehearsal-transport-buttons">
        {skips && <button type="button" className="rehearsal-button" aria-label="Voltar 10 segundos" onClick={() => skip(-10)}>−10</button>}
        <PlayButton session={session} mixer={mixer} size="large" />
        {skips && <button type="button" className="rehearsal-button" aria-label="Avançar 10 segundos" onClick={() => skip(10)}>+10</button>}
      </div>
      <input
        type="range" className="rehearsal-range" aria-label="Posição da música" min={0} max={end} step={1}
        value={Math.min(mixer.currentFrame, end)} aria-valuetext={`${clock(mixer.currentTimeSeconds)} de ${clock(mixer.durationSeconds)}`}
        onChange={(event) => session.seekFrame(Number(event.target.value))}
      />
      <p className="rehearsal-times" data-testid="rehearsal-time">
        <span>{clock(mixer.currentTimeSeconds)}</span><span>{clock(mixer.durationSeconds)}</span>
      </p>
    </div>
  );
}

function Track({ session, track, index, words }: { session: MinistryPlaybackSession; track: MixerStemChannelSnapshot; index: number; words: boolean }) {
  const name = track.labelPtBr;
  return (
    <li className="rehearsal-track" data-silent={track.isAudible ? undefined : 'true'} style={{ '--track': trackColor(name, index) } as CSSProperties}>
      <span className="rehearsal-dot" aria-hidden="true" />
      <span className="rehearsal-track-name">{name}</span>
      {words && <span className="rehearsal-track-level">{Math.round(track.volume * 100)}%</span>}
      <input
        type="range" className="rehearsal-range" aria-label={`Volume da faixa ${name}`} min={0} max={1} step={0.01}
        value={track.volume} onChange={(event) => session.setStemVolume(track.id, Number(event.target.value))}
      />
      <button type="button" className="rehearsal-toggle" aria-label={`Mudo ${name}`} aria-pressed={track.muted} onClick={() => session.toggleStemMute(track.id)}>
        {words ? 'Mudo' : 'M'}
      </button>
      <button type="button" className="rehearsal-toggle" aria-label={`Solo ${name}`} aria-pressed={track.solo} onClick={() => session.toggleStemSolo(track.id)}>
        {words ? 'Solo' : 'S'}
      </button>
    </li>
  );
}

/** Loading, failure and the fallback notice are the same in every view; the tracks only exist once the audio is ready. */
function Body({ session, playback, children }: { session: MinistryPlaybackSession; playback: PlaybackSessionSnapshot; children: (mixer: SixStemMixerSnapshot) => ReactNode }) {
  return (
    <>
      {playback.fallback && (
        <p className="rehearsal-note" role="status">O player rápido falhou neste navegador. Usando o player compatível, que demora mais para abrir.</p>
      )}
      {playback.status === 'loading' && <p className="rehearsal-note" role="status">Carregando as faixas…</p>}
      {playback.status === 'error' && (
        <div className="rehearsal-error" role="alert">
          <span>{playback.error}</span>
          <button type="button" className="rehearsal-button" onClick={() => { if (playback.recording) void session.open(playback.recording); }}>
            Tentar reprodução novamente
          </button>
        </div>
      )}
      {playback.mixer?.error && <p className="rehearsal-error" role="alert">{playback.mixer.error.message}</p>}
      {playback.mixer && children(playback.mixer)}
    </>
  );
}

function Tracks({ session, mixer, words = false }: { session: MinistryPlaybackSession; mixer: SixStemMixerSnapshot; words?: boolean }) {
  return (
    <ul className={`rehearsal-tracks${words ? ' rehearsal-tracks-grid' : ''}`} aria-label="Faixas">
      {mixer.orderedStems.map((track, index) => <Track key={track.id} session={session} track={track} index={index} words={words} />)}
    </ul>
  );
}

export function RehearsalSheet({ session, playback, onMinimize, onFullscreen, onEnd }: RehearsalViewProps) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  return createPortal(
    <section
      className="rehearsal rehearsal-sheet no-print" role="dialog" aria-label="Folha de ensaio" data-testid="rehearsal-sheet"
      onKeyDown={(event) => { if (event.key === 'Escape') onMinimize(); }}
    >
      <header className="rehearsal-header">
        <div className="rehearsal-heading">
          <h2 ref={title} tabIndex={-1}>Faixas</h2>
          <p>{playback.recording?.title}</p>
        </div>
        <button type="button" className="rehearsal-button" onClick={onFullscreen}>Tela cheia</button>
        <button type="button" className="rehearsal-button" aria-label="Minimizar e voltar para a cifra" onClick={onMinimize}>↓</button>
      </header>
      <div className="rehearsal-scroll">
        <Body session={session} playback={playback}>
          {(mixer) => <><Transport session={session} mixer={mixer} /><Tracks session={session} mixer={mixer} /></>}
        </Body>
        <button type="button" className="rehearsal-link" onClick={onEnd}>Encerrar ensaio</button>
      </div>
    </section>,
    document.body,
  );
}

export function RehearsalMiniBar({ session, playback, onExpand }: RehearsalViewProps) {
  const mixer = playback.mixer;
  const progress = mixer && mixer.totalFrames > 0 ? Math.min(1, mixer.currentFrame / mixer.totalFrames) : 0;
  return createPortal(
    <section className="rehearsal rehearsal-mini no-print" aria-label="Player do ensaio" data-testid="rehearsal-mini">
      <PlayButton session={session} mixer={mixer} size="small" />
      <p className="rehearsal-mini-text">
        <strong data-testid="rehearsal-mini-time">{mixer ? `${clock(mixer.currentTimeSeconds)} / ${clock(mixer.durationSeconds)}` : playback.recording?.title}</strong>
        <span>{mixer ? silentSummary(mixer) : playback.status === 'error' ? 'Falha na reprodução' : 'Carregando as faixas…'}</span>
      </p>
      <button type="button" className="rehearsal-button" onClick={onExpand}>Faixas ↑</button>
      <span className="rehearsal-progress" style={{ width: `${progress * 100}%` }} aria-hidden="true" />
    </section>,
    document.body,
  );
}

export function RehearsalFullscreen({ session, playback, onLeaveFullscreen }: RehearsalViewProps) {
  const root = useRef<HTMLElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const leave = useRef(onLeaveFullscreen);
  leave.current = onLeaveFullscreen;
  useEffect(() => {
    const element = root.current!;
    back.current?.focus();
    // The browser's own full screen is a bonus: the overlay already covers the page where it is refused.
    let entered = false;
    const changed = () => {
      if (document.fullscreenElement === element) entered = true;
      else if (entered) leave.current();
    };
    document.addEventListener('fullscreenchange', changed);
    void element.requestFullscreen?.()?.catch(() => {});
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      if (document.fullscreenElement === element) void document.exitFullscreen?.()?.catch(() => {});
    };
  }, []);
  return createPortal(
    <section
      ref={root} className="rehearsal rehearsal-full no-print" role="dialog" aria-modal="true" aria-label="Ensaio em tela cheia"
      data-testid="rehearsal-full" onKeyDown={(event) => { if (event.key === 'Escape') onLeaveFullscreen(); }}
    >
      <header className="rehearsal-header">
        <button ref={back} type="button" className="rehearsal-button" aria-label="Voltar para a cifra" onClick={onLeaveFullscreen}>←</button>
        <div className="rehearsal-heading">
          <h2>{playback.recording?.title}</h2>
          <p>Multitrack{playback.mixer ? ` · ${playback.mixer.orderedStems.length} faixas` : ''}</p>
        </div>
        <button type="button" className="rehearsal-button" onClick={onLeaveFullscreen}>Cifra</button>
      </header>
      <div className="rehearsal-scroll">
        <Body session={session} playback={playback}>
          {(mixer) => <><Transport session={session} mixer={mixer} skips /><Tracks session={session} mixer={mixer} /></>}
        </Body>
      </div>
    </section>,
    document.body,
  );
}

/** Wide screens: tracks and transport beside the chord sheet, which stays the one of the song screen. */
export function RehearsalDesktop({ session, playback, onFullscreen, onEnd }: RehearsalViewProps) {
  return (
    <section className="rehearsal rehearsal-desktop no-print" aria-label="Ensaio com multitrack" data-testid="rehearsal-desktop">
      <header className="rehearsal-header">
        <div className="rehearsal-heading">
          <h2>{playback.recording?.title}</h2>
          <p>Multitrack{playback.mixer ? ` · ${playback.mixer.orderedStems.length} faixas` : ''}</p>
        </div>
        <button type="button" className="rehearsal-button" onClick={onFullscreen}>Tela cheia</button>
        <button type="button" className="rehearsal-button" onClick={onEnd}>Encerrar ensaio</button>
      </header>
      <Body session={session} playback={playback}>
        {(mixer) => (
          <>
            <Transport session={session} mixer={mixer} skips />
            <label className="rehearsal-master">
              Volume geral
              <input type="range" className="rehearsal-range" min={0} max={1} step={0.01} value={mixer.masterVolume} onChange={(event) => session.setMasterVolume(Number(event.target.value))} />
            </label>
            <Tracks session={session} mixer={mixer} words />
          </>
        )}
      </Body>
    </section>
  );
}
