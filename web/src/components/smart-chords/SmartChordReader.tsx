import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Maximize2, Minimize2, Pause, Play } from 'lucide-react';
import { ChordPianoDiagramPanel } from './ChordPianoDiagram';
import { Popover } from './Popover';
import { lineNeighbours } from './lineNeighbours';
import type { HarmonyNeighbours } from '../../music/theory';
import {
  getReaderFontFamilyCss,
  getSectionLabel,
  hasBarProgression,
  isTablatureLine,
  parseBarProgressionLine,
  rawToVisual,
} from '../../utils/smart_chord';
import { transposeNotationChord } from '../../utils/smart_chord_notation';
import { groupWords, readerChordGap, useChordLeadPads } from '../../utils/chord_sheet_layout';
import { parseNotation } from '../../utils/smart_chord_notation';
import { extractMusicalInstructions } from '../../utils/smart_chord_annotation_semantics';
import { resolvePreferFlats, useChordSpelling } from '../../utils/chord_spelling';
import { ChordSpellingChips } from './ChordSpellingChips';
import { SheetSection } from './SheetSection';
import { Sheet, SheetCell, SheetLine, SheetLyric, SheetWord, sheetSizeStyle } from './ChordSheet';
import './chord-sheet.css';
import { useShowAnnotations } from '../../utils/annotation_visibility';
import { pageMax, pageTo, pageTop } from './pageScroll';
import { groupBarMeasures } from '../../utils/smart_chord';
import { useReaderBar } from './useReaderBar';
import { formatSpeed, speedToPxPerSec, useAutoScrollSpeed } from './autoScrollSpeed';
import { ScrollSpeedControl } from './ScrollSpeedControl';


export type AutoScrollState = 'stopped' | 'playing' | 'paused';

interface Props {
  title: string;
  selectedArtistName: string;
  /** Capo fret of the saved sheet; shown in the header only when above zero. */
  capo?: number | null;
  originalKey: string;
  currentKeyTransposed: string;
  content: string;
  semitones: number;
  sheetFontFamily: string;
  printFontSize: number;
  /** Existing tablature sizing contract; kept separate from reading zoom. */
  pdfFontSize: number;
  chordLineSpacingPx: number;
  setSemitones: Dispatch<SetStateAction<number>>;
  setPrintFontSize: Dispatch<SetStateAction<number>>;
  handleChordLineSpacingChange: (value: number) => Promise<void>;
  handleFontFamilyChange: (value: string) => void;
  isActive?: boolean;
  /** Identifies the sheet for its remembered auto-scroll speed (this device only). */
  speedKey?: string;
}

/** Controlled reading surface; document edits and preference persistence stay in the workspace. */
export function SmartChordReader({
  title,
  selectedArtistName,
  capo,
  originalKey,
  currentKeyTransposed,
  content,
  semitones,
  sheetFontFamily,
  printFontSize,
  chordLineSpacingPx,
  setSemitones,
  setPrintFontSize,
  handleFontFamilyChange,
  isActive = true,
  speedKey,
}: Props) {
  const [chordSpelling, setChordSpelling] = useChordSpelling();
  const preferFlats = resolvePreferFlats(originalKey, semitones, chordSpelling);
  const rawLines = content ? content.split(/\r\n|\n|\r/) : [];
  const [showAnnotations, setShowAnnotations] = useShowAnnotations();
  const allInstructions = extractMusicalInstructions(parseNotation(content));
  const notationInstructions = showAnnotations ? allInstructions : [];
  const notationDocument = parseNotation(content);
  const activeFontFamilyCss = getReaderFontFamilyCss(sheetFontFamily);
  // Design: 17px lyric / 15px chords at 100% (reading size 13).
  const lyricPx = Math.round(printFontSize * 17 / 13);
  const chordPx = Math.round(lyricPx * 15 / 17);
  const zoomPercent = Math.round(printFontSize / 13 * 100);

  const readerContainerRef = useRef<HTMLDivElement | null>(null);
  // One layout rule for the chords over the lyric, shared with the visual editor, the PDF and the song screen.
  const pads = useChordLeadPads(readerContainerRef, readerChordGap(printFontSize));

  const [autoScrollState, setAutoScrollState] = useState<AutoScrollState>('stopped');
  const [scrollSpeed, setScrollSpeed] = useAutoScrollSpeed(speedKey);
  const [speedOpen, setSpeedOpen] = useState(false);
  // The loop reads these on every frame, so changing them never restarts it.
  const scrollSpeedRef = useRef(scrollSpeed);
  scrollSpeedRef.current = scrollSpeed;
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  });
  const [allowReducedMotionScroll, setAllowReducedMotionScroll] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [activePianoChord, setActivePianoChord] = useState<string | null>(null);
  const [pianoNeighbours, setPianoNeighbours] = useState<HarmonyNeighbours>({});
  const pianoTriggerRef = useRef<HTMLElement | null>(null);
  const savedScrollPosRef = useRef<{ windowY: number }>({ windowY: 0 });

  const scrollAccumulatorRef = useRef<number>(0);
  const lastProgrammaticScrollTopRef = useRef<number>(0);
  const lastTickTimeRef = useRef<number>(0);

  const reducedMotionBlocked = prefersReducedMotion && !allowReducedMotionScroll;
  const bar = useReaderBar(autoScrollState === 'playing', speedOpen);
  // The speed button leaves the bar when the scrolling stops; its open state must not outlive it.
  useEffect(() => { if (autoScrollState === 'stopped') setSpeedOpen(false); }, [autoScrollState]);
  const lyricPxRef = useRef(lyricPx);
  lyricPxRef.current = lyricPx;
  // Full screen is the page itself (documentElement), so its scroll stays the page's; the CSS hides the header meanwhile.
  useEffect(() => {
    if (isFullscreen) document.documentElement.dataset.readerFullscreen = 'true';
    else delete document.documentElement.dataset.readerFullscreen;
    return () => {
      delete document.documentElement.dataset.readerFullscreen;
      // Fullscreen belongs to the page now: leaving the reader (edit, back, another song) must not leave the app in it.
      if (document.fullscreenElement === document.documentElement && typeof document.exitFullscreen === 'function') void document.exitFullscreen().catch(() => undefined);
    };
  }, [isFullscreen]);

  // Listen to prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleMediaChange = (event: MediaQueryListEvent | MediaQueryList) => {
      const matches = Boolean(event.matches);
      setPrefersReducedMotion(matches);
      if (matches) {
        setAllowReducedMotionScroll(false);
        setAutoScrollState('stopped');
      }
    };
    handleMediaChange(mediaQuery);
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleMediaChange);
      return () => mediaQuery.removeEventListener('change', handleMediaChange);
    }
    return undefined;
  }, []);

  // Pause auto-scroll when screen/mode becomes inactive
  useEffect(() => {
    if (!isActive && autoScrollState === 'playing') {
      setAutoScrollState('paused');
    }
  }, [isActive, autoScrollState]);

  // Pause auto-scroll when document/tab is hidden or window loses focus
  useEffect(() => {
    const handleVisibilityOrBlur = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        setAutoScrollState((prev) => (prev === 'playing' ? 'paused' : prev));
      }
    };
    const handleWindowBlur = () => {
      setAutoScrollState((prev) => (prev === 'playing' ? 'paused' : prev));
    };

    document.addEventListener('visibilitychange', handleVisibilityOrBlur);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrBlur);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, []);

  // Sync fullscreen state with browser Fullscreen API
  useEffect(() => {
    const handleFullscreenChange = () => {
      const fsElement = document.fullscreenElement || (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement;
      if (!fsElement && isFullscreen && document.fullscreenEnabled) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, [isFullscreen]);

  // Auto-scroll moves the page itself (the reader has no scrolling box of its own).
  useEffect(() => {
    if (autoScrollState !== 'playing' || !isActive || reducedMotionBlocked) {
      return undefined;
    }

    scrollAccumulatorRef.current = pageTop();
    lastProgrammaticScrollTopRef.current = pageTop();
    lastTickTimeRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();

    let frameId = 0;
    const tick = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        setAutoScrollState('paused');
        return;
      }

      const maxScrollTop = pageMax();
      if (maxScrollTop <= 0) {
        setAutoScrollState('stopped');
        return;
      }

      // Respect manual user scroll position if it moved away from our last programmatic position
      if (Math.abs(pageTop() - lastProgrammaticScrollTopRef.current) > 1.5) {
        scrollAccumulatorRef.current = pageTop();
      }

      if (pageTop() >= maxScrollTop - 1) {
        pageTo(maxScrollTop);
        lastProgrammaticScrollTopRef.current = maxScrollTop;
        setAutoScrollState('stopped');
        return;
      }

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const rawDeltaSec = (now - lastTickTimeRef.current) / 1000;
      const dtSec = rawDeltaSec > 0 ? Math.min(0.25, rawDeltaSec) : 0.032;
      lastTickTimeRef.current = now;

      // Time-based, with the fraction kept in the accumulator: the same speed on 60 and 120 Hz screens, smooth at 0,25x.
      const speedPxPerSec = speedToPxPerSec(scrollSpeedRef.current, lyricPxRef.current);
      const nextPos = Math.min(maxScrollTop, scrollAccumulatorRef.current + speedPxPerSec * dtSec);

      scrollAccumulatorRef.current = nextPos;
      lastProgrammaticScrollTopRef.current = nextPos;
      pageTo(nextPos);

      if (nextPos >= maxScrollTop - 0.5) {
        pageTo(maxScrollTop);
        lastProgrammaticScrollTopRef.current = maxScrollTop;
        setAutoScrollState('stopped');
        return;
      }
      frameId = window.requestAnimationFrame(tick);
    };
    frameId = window.requestAnimationFrame(tick);

    return () => window.cancelAnimationFrame(frameId);
  }, [autoScrollState, isActive, reducedMotionBlocked]);

  const handleStartScroll = () => {
    if (reducedMotionBlocked) return;
    const maxScrollTop = pageMax();
    if (maxScrollTop > 0 && pageTop() >= maxScrollTop - 1) {
      pageTo(0);
    }
    scrollAccumulatorRef.current = pageTop();
    lastProgrammaticScrollTopRef.current = pageTop();
    setAutoScrollState('playing');
  };

  const handlePauseScroll = () => {
    setAutoScrollState('paused');
  };

  const handleResumeScroll = () => {
    if (reducedMotionBlocked) return;
    scrollAccumulatorRef.current = pageTop();
    lastProgrammaticScrollTopRef.current = pageTop();
    setAutoScrollState('playing');
  };

  const handleStopScroll = () => {
    setAutoScrollState('stopped');
  };

  // A scroll the user makes (wheel, touch, scrollbar, keys) takes over from the automatic one.
  const syncManualScrollPosition = () => {
    if (Math.abs(pageTop() - lastProgrammaticScrollTopRef.current) > 1.5) {
      scrollAccumulatorRef.current = pageTop();
      lastProgrammaticScrollTopRef.current = pageTop();
    }
    const maxScrollTop = pageMax();
    if (autoScrollState === 'playing' && maxScrollTop > 0 && pageTop() >= maxScrollTop - 1) {
      setAutoScrollState('stopped');
    }
  };
  useEffect(() => {
    window.addEventListener('scroll', syncManualScrollPosition, { passive: true });
    return () => window.removeEventListener('scroll', syncManualScrollPosition);
  });

  const handleToggleFullscreen = async () => {
    const container = document.documentElement;
    const nextState = !isFullscreen;

    if (nextState) {
      setIsFullscreen(true);
      if (container && typeof container.requestFullscreen === 'function') {
        try {
          await container.requestFullscreen();
        } catch {
          // Safe CSS fullscreen fallback remains active
        }
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        try {
          await document.exitFullscreen();
        } catch {
          // Ignore exit errors
        }
      }
    }
  };

  return (
    <div
      ref={readerContainerRef}
      data-testid="dedicated-chord-reader"
      data-reader-fullscreen={isFullscreen ? 'true' : 'false'}
      data-autoscroll-state={autoScrollState}
      className="glass-panel printable-area-container sc-reader"
      onKeyDown={(event) => {
        // Escape inside an open panel (Aa, speed) closes that panel first; the panel handles it.
        if (event.key === 'Escape' && !(event.target as Element | null)?.closest?.('.sc-pop__panel') && !(event.target as Element | null)?.closest?.('.sc-pop')?.querySelector('.sc-pop__panel')) {
          if (autoScrollState !== 'stopped') {
            event.stopPropagation();
            handleStopScroll();
          } else if (isFullscreen) {
            event.stopPropagation();
            void handleToggleFullscreen();
          }
        }
      }}
      style={{
        flex: 1.2,
        minWidth: '300px',
        padding: isFullscreen ? '16px 24px' : '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        backgroundColor: isFullscreen ? 'var(--bg-app)' : 'transparent',
      }}
    >
      {/* Floating reading bar: key, scroll, "Aa" (everything else), full screen. */}
      <div className={`no-print sc-float${bar.hidden ? ' is-hidden' : ''}`} role="toolbar" aria-label="Ferramentas de leitura" data-testid="reader-floating-bar" data-bar-hidden={bar.hidden ? 'true' : 'false'} {...bar.bind}>
        <span className="sc-float__group">
          <button type="button" className="sc-float__btn" aria-label="Transpor um semitom abaixo" onClick={() => setSemitones((prev) => prev - 1)}>−</button>
          <Popover
            label={`${currentKeyTransposed || originalKey}, tom atual; original ${originalKey}`}
            variant="popover"
            align="center"
            className="sc-pop--up"
            triggerClassName="sc-float__key"
            triggerTestId="reader-key-chip"
            trigger={<span data-testid="reader-semitones">{currentKeyTransposed || originalKey}</span>}
          >
            <div className="sc-key-panel" data-testid="reader-key-panel">
              <p className="sc-key-panel__info">Tom original <strong>{originalKey}</strong> · atual <strong>{currentKeyTransposed}</strong> · <span data-testid="key-panel-semitones">{semitones > 0 ? `+${semitones}` : semitones}</span></p>
              <button type="button" className="btn btn-secondary" disabled={semitones === 0} onClick={() => setSemitones(0)}>Voltar ao tom original</button>
            </div>
          </Popover>
          <button type="button" className="sc-float__btn" aria-label="Transpor um semitom acima" onClick={() => setSemitones((prev) => prev + 1)}>+</button>
        </span>
        {autoScrollState === 'stopped' && (
          <button type="button" className="sc-float__btn sc-float__play" data-testid="auto-scroll-start" aria-label="Iniciar rolagem" disabled={reducedMotionBlocked} onClick={handleStartScroll}>
            <Play size={22} aria-hidden="true" />
          </button>
        )}
        {autoScrollState === 'playing' && (
          <button type="button" className="sc-float__btn sc-float__play" data-testid="auto-scroll-pause" aria-label="Pausar rolagem" onClick={handlePauseScroll}>
            <Pause size={22} aria-hidden="true" />
          </button>
        )}
        {autoScrollState === 'paused' && (
          <button type="button" className="sc-float__btn sc-float__play" data-testid="auto-scroll-resume" aria-label="Retomar rolagem" disabled={reducedMotionBlocked} onClick={handleResumeScroll}>
            <Play size={22} aria-hidden="true" />
          </button>
        )}
        {autoScrollState !== 'stopped' && (
          <Popover
            label={`Velocidade ${formatSpeed(scrollSpeed)}`} panelLabel="Velocidade da rolagem"
            variant="popover"
            align="center"
            className="sc-pop--up sc-pop--speed"
            triggerClassName="sc-float__btn sc-float__speed"
            triggerTestId="reader-speed"
            trigger={<span>{formatSpeed(scrollSpeed)}</span>}
            onOpenChange={setSpeedOpen}
          >
            <div className="sc-speed-panel" data-testid="reader-speed-panel">
              <ScrollSpeedControl speed={scrollSpeed} onChange={setScrollSpeed} testId="reader-speed-control" />
            </div>
          </Popover>
        )}
        <Popover
          label="Aa: aparência e leitura" panelLabel="Aparência e leitura"
          variant="sheet"
          align="center"
          className="sc-pop--up"
          triggerClassName="sc-float__btn sc-float__aa"
          triggerTestId="reader-aa"
          trigger={<span>Aa</span>}
        >
          <div className="sc-aa" data-testid="reader-aa-panel">
            <h2 className="sc-aa__title">Leitura</h2>
            <div className="sc-row">
              <span>Tamanho da letra</span>
              <span className="sc-stepper">
                <button type="button" aria-label="Diminuir tamanho da fonte" className="sc-ab" onClick={() => setPrintFontSize((prev) => Math.max(10, prev - 1))}>A−</button>
                <span className="sc-stepper__value" data-testid="reader-font-size-value" title={`${printFontSize}px`}>{zoomPercent}%</span>
                <button type="button" aria-label="Aumentar tamanho da fonte" className="sc-ab" onClick={() => setPrintFontSize((prev) => Math.min(24, prev + 1))}>A+</button>
              </span>
            </div>
            <ChordSpellingChips value={chordSpelling} onChange={setChordSpelling} />
            <div className="sc-field">
              <p className="sc-field__label">Fonte</p>
              <div className="sc-chips" data-testid="reader-font-chips" data-value={sheetFontFamily}>
                {[['monospace', 'Padrão'], ['Courier New', 'Monoespaçada']].map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={sheetFontFamily === value} className={`sc-chip${sheetFontFamily === value ? ' is-on' : ''}`} onClick={() => handleFontFamilyChange(value)}>{label}</button>
                ))}
              </div>
              {sheetFontFamily !== 'monospace' && sheetFontFamily !== 'Courier New' && (
                <p className="sc-field__label" data-testid="reader-font-current" style={{ margin: '8px 0 0' }}>
                  Fonte salva: {sheetFontFamily}. Escolha uma das duas para trocar.
                </p>
              )}
            </div>
            {allInstructions.length > 0 && (
              <div className="sc-row">
                <span id="sc-annotations-label">Mostrar anotações</span>
                <button type="button" role="switch" className="sc-switch" aria-checked={showAnnotations} aria-labelledby="sc-annotations-label" data-testid="reader-annotations-toggle" onClick={() => setShowAnnotations(!showAnnotations)} />
              </div>
            )}
            <div className="sc-field" data-testid="auto-scroll-controls">
              <p className="sc-field__label">Velocidade da rolagem</p>
              <ScrollSpeedControl speed={scrollSpeed} onChange={setScrollSpeed} />
            </div>
            {autoScrollState !== 'stopped' && (
              <div className="sc-row">
                <span>Rolagem automática</span>
                <button type="button" data-testid="auto-scroll-stop" className="btn btn-secondary" aria-label="Parar rolagem" onClick={handleStopScroll}>Parar</button>
              </div>
            )}
            {prefersReducedMotion && (
              <div className="sc-row" data-testid="reduced-motion-notice">
                <span style={{ color: 'var(--status-warning-text)', fontWeight: 600 }}>Movimento reduzido ativo</span>
                <button
                  type="button"
                  data-testid="reduced-motion-toggle"
                  className="btn btn-secondary"
                  onClick={() => {
                    if (allowReducedMotionScroll) {
                      setAllowReducedMotionScroll(false);
                      setAutoScrollState('stopped');
                    } else {
                      setAllowReducedMotionScroll(true);
                    }
                  }}
                >
                  {allowReducedMotionScroll ? 'Desativar rolagem' : 'Permitir rolagem'}
                </button>
              </div>
            )}
          </div>
        </Popover>
        <button
          type="button"
          className="sc-float__btn"
          data-testid="reader-fullscreen-toggle"
          aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          aria-pressed={isFullscreen}
          onClick={() => void handleToggleFullscreen()}
        >
          {isFullscreen ? <Minimize2 size={20} aria-hidden="true" /> : <Maximize2 size={20} aria-hidden="true" />}
        </button>
      </div>

      {/* Rendered sheet box (scrollable reading surface + printable sheet) */}
      <div
        data-testid="reading-sheet-scroll"
        onClick={() => bar.show()}
        className="print-sheet-box smart-chords-reading-sheet sc-reader-sheet-pad"
        style={{ fontFamily: activeFontFamilyCss }}
      >
        <header className="cs-head">
          <h1 className="cs-title">{title || 'Nova Cifra'}</h1>
          <p className="cs-subtitle">
            <span>{selectedArtistName}</span>
            {capo != null && capo > 0 && <span data-testid="reader-capo"> · Capo {capo}ª casa</span>}
          </p>
        </header>

        {/* Sheet segments */}
        <Sheet data-testid="reading-lines" rowGap={chordLineSpacingPx} size={sheetSizeStyle(lyricPx, chordPx, activeFontFamilyCss)} className="cs-lines" style={{ display: 'flex', flexDirection: 'column', gap: `${chordLineSpacingPx}px` }}>
          {rawLines.map((lineText, lineIdx) => {
            const lineInstructions = notationInstructions.filter(item => item.line === lineIdx);
            const anchoredInstructions = notationInstructions.filter(item => item.placement === 'above-next-chord' && item.target?.line === lineIdx);
            const targetChordOrdinal = (item: typeof notationInstructions[number]) => {
              const targetIndex = item.target?.token;
              if (targetIndex === undefined) return -1;
              return notationDocument.lines[item.target!.line].tokens.slice(0, targetIndex).filter(token => token.kind === 'chord' || token.kind === 'optional_chord').length;
            };
            if (notationDocument.lines[lineIdx]?.kind === 'annotation') {
              const lineOnlyInstructions = lineInstructions.filter(item => item.placement !== 'above-next-chord' || !item.target);
              if (lineOnlyInstructions.length === 0) return null;
              return <div key={lineIdx} data-notation-annotation-line style={{ fontSize: `${printFontSize}px`, color: 'var(--chord-text)' }}>{lineOnlyInstructions.map((item, idx) => <span key={idx} data-notation-annotation data-annotation-kind={item.kind} data-annotation-placement={item.placement}>{item.displayText}</span>)}</div>;
            }
            const sectionLabel = getSectionLabel(lineText);
            if (sectionLabel) return <SheetSection key={lineIdx} label={sectionLabel} />;
            if (isTablatureLine(lineText) && !hasBarProgression(lineText)) {
              return (
                <div
                  key={lineIdx}
                  role="group"
                  data-musical-tablature
                  aria-label={lineText}
                  style={{
                    display: 'flex',
                    flexWrap: 'nowrap',
                    whiteSpace: 'pre',
                    overflowX: 'auto',
                    fontFamily: 'monospace, "Courier New", Courier',
                    fontSize: `${printFontSize}px`,
                    lineHeight: '1.4',
                    color: 'var(--text-primary)',
                    minHeight: '1.4em',
                    userSelect: 'text',
                    padding: '4px 8px',
                    borderRadius: 'var(--shape-control)',
                    backgroundColor: 'var(--bg-surface-subtle)',
                  }}
                >
                  {lineText}
                </div>
              );
            }
            if (hasBarProgression(lineText)) {
              const tokens = parseBarProgressionLine(lineText);
              return (
                <div
                  key={lineIdx}
                  role="group"
                  data-musical-progression
                  aria-label={lineText || 'Linha de compassos'}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    whiteSpace: 'pre',
                    alignItems: 'baseline',
                    // Wrapped rows are spaced like any other two lines of text, not like a chord over a lyric.
                    rowGap: '2px',
                    fontFamily: activeFontFamilyCss,
                    // The label and the bars are as large as the lyric; the chords as large as the chords over it (both follow A− / A+).
                    fontSize: `${lyricPx}px`,
                    lineHeight: '24px',
                    paddingTop: `${anchoredInstructions.length > 0 ? Math.round(lyricPx * 1.95) : 4}px`,
                  }}
                >
                  {groupBarMeasures(tokens).map((group, groupIdx) => (
                    // A line breaks before a bar line, never inside a measure.
                    <span key={`measure-${groupIdx}`} className="cs-meas" style={{ display: 'inline-flex', flexWrap: 'wrap', maxWidth: '100%', alignItems: 'baseline', whiteSpace: 'pre' }}>
                  {group.map(({ token, tokenIdx }) => {
                    if (token.type === 'chord') {
                      const targetAnnotations = anchoredInstructions.filter(item => targetChordOrdinal(item) === token.chordIndex);
                      const transposedChord = transposeNotationChord(token.value, semitones, preferFlats);
                      const barStyle = {
                        position: 'relative' as const,
                        cursor: 'pointer' as const,
                        userSelect: 'none' as const,
                        display: 'inline-flex',
                        alignItems: 'center',
                        minHeight: '24px',
                      };
                      const annotationsNodes = targetAnnotations.map((item, idx) => (
                        <span
                          key={`anchor-${idx}`}
                          data-notation-anchor
                          data-notation-annotation
                          data-annotation-placement="above-next-chord"
                          data-annotation-target-token={item.target?.token}
                          style={{ position: 'absolute', bottom: '100%', left: 0, whiteSpace: 'nowrap', fontSize: `${Math.round(printFontSize * item.fontScale)}px`, color: 'var(--chord-text)' }}
                        >
                          {item.displayText}
                        </span>
                      ));
                      return (
                        <button
                          key={tokenIdx}
                          type="button"
                          className="smart-chord-inline-btn chord-hit-target"
                          data-chord-cell-line={lineIdx}
                          data-chord-cell-bar={token.chordIndex}
                          aria-label={`Ver diagrama do acorde ${transposedChord}${targetAnnotations.length ? `; ${targetAnnotations.map(item => item.displayText).join(', ')}` : ''}`}
                          onClick={(e) => {
                            if (autoScrollState === 'playing') {
                              handlePauseScroll();
                            }
                            savedScrollPosRef.current = {
                                                            windowY: typeof window !== 'undefined' ? window.scrollY : 0,
                            };
                            setActivePianoChord(transposedChord);
                            const barChords = tokens.filter(item => item.type === 'chord');
                            setPianoNeighbours(lineNeighbours(
                              barChords.map(item => item.value),
                              barChords.indexOf(token),
                              chordText => transposeNotationChord(chordText, semitones, preferFlats),
                            ));
                            pianoTriggerRef.current = e.currentTarget;
                          }}
                          style={barStyle}
                        >
                          {annotationsNodes}
                          <span
                            className="has-chord chord-hit-label"
                            data-chord-display
                            data-bar-chord-idx={token.chordIndex}
                            style={{
                              color: 'var(--chord-text)',
                              fontWeight: 700,
                              fontSize: `${chordPx}px`,
                              padding: '0 1px',
                            }}
                          >
                            {transposedChord}
                          </span>
                        </button>
                      );
                    }

                    if (token.type === 'delimiter') {
                      return (
                        <span
                          key={tokenIdx}
                          style={{
                            color: token.value === '%' ? 'var(--chord-text)' : 'var(--text-muted)',
                            fontWeight: token.value === '%' ? 700 : 500,
                            userSelect: 'none',
                          }}
                        >
                          {token.value}
                        </span>
                      );
                    }

                    if (token.type === 'whitespace') {
                      return (
                        <span key={tokenIdx} style={{ whiteSpace: 'pre' }}>
                          {token.value}
                        </span>
                      );
                    }

                    if (token.type === 'bracket_open' || token.type === 'bracket_close') {
                      return null;
                    }

                    return (
                      <span key={tokenIdx} style={{ color: 'var(--text-primary)' }}>
                        {token.value}
                      </span>
                    );
                  })}
                    </span>
                  ))}
                  {lineInstructions.filter(item => item.placement !== 'above-next-chord' || !item.target).map((item, idx) => <span key={`instruction-${idx}`} data-notation-annotation data-annotation-kind={item.kind} data-annotation-placement={item.placement} data-annotation-target-line={item.target?.line} data-annotation-target-token={item.target?.token} style={{ fontSize: `${Math.round(printFontSize * item.fontScale)}px`, color: 'var(--chord-text)', marginInlineStart: 8 }}>{item.displayText}</span>)}
                </div>
              );
            }

            const visual = rawToVisual(lineText);
            const text = visual.cleanText;
            const visualChordIndexes = Object.keys(visual.chords).map(Number);

            if (!text && Object.keys(visual.chords).length === 0) {
              // Blank lines separate the parts; several in a row are shown as one.
              if (rawLines.slice(0, lineIdx).every(item => item.trim() === '') || rawLines[lineIdx - 1].trim() === '') return null;
              return <div key={lineIdx} className="cs-blank" aria-hidden="true" />;
            }

            const segments: Array<{ kind: 'cell'; charIdx: number; char: string } | { kind: 'run'; startIdx: number; text: string }> = [];
            let cursor = 0;
            while (cursor < text.length) {
              if (visual.chords[cursor] !== undefined) {
                segments.push({ kind: 'cell', charIdx: cursor, char: text[cursor] });
                cursor += 1;
              } else {
                const start = cursor;
                while (cursor < text.length && visual.chords[cursor] === undefined) {
                  cursor += 1;
                }
                const chunkText = text.slice(start, cursor);
                const tokens = chunkText.match(/\S+\s*|\s+/g) || [chunkText];
                let offset = 0;
                for (const token of tokens) {
                  segments.push({ kind: 'run', startIdx: start + offset, text: token });
                  offset += token.length;
                }
              }
            }

            const segmentNodes = segments.map((segment) => {
                  if (segment.kind === 'run') {
                    return (
                      <SheetCell
                        key={`run-${segment.startIdx}`}
                        aria-hidden="true"
                        cellKey={`${lineIdx}:${segment.startIdx}`}
                        className="smart-chord-lyric-run cs-lyric"
                        data-chord-text=""
                        style={{
                          whiteSpace: 'pre-wrap',
                          userSelect: 'text',
                        }}
                      >
                        {segment.text}
                      </SheetCell>
                    );
                  }

                  const { charIdx, char } = segment;
                  const hasChord = visual.chords[charIdx] !== undefined;
                                    const transposedChord = transposeNotationChord(visual.chords[charIdx] ?? '', semitones, preferFlats);
                  const chordOrdinal = visualChordIndexes.indexOf(charIdx);
                  const targetAnnotations = anchoredInstructions.filter(item => targetChordOrdinal(item) === chordOrdinal);
                  const padKey = `${lineIdx}:${charIdx}`;
                  const cellStyle = {
                    cursor: 'pointer' as const,
                    userSelect: 'none' as const,
                  };
                  const charNode = (
                    <SheetLyric aria-hidden="true" className={hasChord ? 'has-chord' : ''}>
                      {char === ' ' ? '\u00A0' : char}
                    </SheetLyric>
                  );

                  // Only a chord can be touched (it opens the piano); the lyric is plain text.
                  if (!hasChord) {
                    return <SheetCell key={charIdx} cellKey={padKey} pad={pads[padKey]}>{charNode}</SheetCell>;
                  }

                  return (
                    <SheetCell
                      as="button"
                      key={charIdx}
                      type="button"
                      className="smart-chord-char-btn"
                      cellKey={padKey}
                      pad={pads[padKey]}
                      tier={hasChord ? (
                        <span aria-hidden="true" className="cs-chord cs-chord--abs print-chord-span chord-hit-target" data-chord-display>
                          {targetAnnotations.map((item, idx) => <span key={`anchor-${idx}`} data-notation-anchor data-notation-annotation data-annotation-placement="above-next-chord" data-annotation-target-token={item.target?.token} style={{ position: 'absolute', bottom: '100%', left: 0, whiteSpace: 'nowrap', fontSize: `${Math.round(chordPx * item.fontScale)}px`, color: 'var(--chord-text)' }}>{item.displayText}</span>)}
                          <span className="chord-hit-label">{transposedChord}</span>
                        </span>
                      ) : undefined}
                      data-chord-cell-line={lineIdx}
                      data-chord-cell-char={charIdx}
                      aria-label={`Ver diagrama do acorde ${transposedChord} na linha ${lineIdx + 1}, posição ${charIdx + 1}${targetAnnotations.length ? `; ${targetAnnotations.map(item => item.displayText).join(', ')}` : ''}`}
                      onClick={(e) => {
                        if (autoScrollState === 'playing') {
                          handlePauseScroll();
                        }
                        savedScrollPosRef.current = {
                                                    windowY: typeof window !== 'undefined' ? window.scrollY : 0,
                        };
                        setActivePianoChord(transposedChord);
                        setPianoNeighbours(lineNeighbours(
                          visualChordIndexes.map(index => visual.chords[index]),
                          visualChordIndexes.indexOf(charIdx),
                          chordText => transposeNotationChord(chordText, semitones, preferFlats),
                        ));
                        pianoTriggerRef.current = e.currentTarget;
                      }}
                      style={cellStyle}
                    >
                      {charNode}
                    </SheetCell>
                  );
                });
            // The end of the line only exists when a chord sits there (it can be touched to open the piano).
            const endNode = (() => {
                  const hasExtraChord = visual.chords[text.length] !== undefined;
                  if (!hasExtraChord) return null;
                  const transposedExtra = transposeNotationChord(visual.chords[text.length], semitones, preferFlats);
                  const extraChordOrdinal = visualChordIndexes.indexOf(text.length);
                  const extraTargetAnnotations = anchoredInstructions.filter(item => targetChordOrdinal(item) === extraChordOrdinal);
                  return (
                    <SheetCell
                      as="button"
                      type="button"
                      className="smart-chord-end-btn"
                      cellKey={`${lineIdx}:${text.length}`}
                      pad={pads[`${lineIdx}:${text.length}`]}
                      tier={(
                        <span aria-hidden="true" className="cs-chord cs-chord--abs print-chord-span chord-hit-target" data-chord-display>
                          {extraTargetAnnotations.map((item, idx) => <span key={`anchor-${idx}`} data-notation-anchor data-notation-annotation data-annotation-placement="above-next-chord" data-annotation-target-token={item.target?.token} style={{ position: 'absolute', bottom: '100%', left: 0, whiteSpace: 'nowrap', fontSize: `${Math.round(chordPx * item.fontScale)}px`, color: 'var(--chord-text)' }}>{item.displayText}</span>)}
                          <span className="chord-hit-label">{transposedExtra}</span>
                        </span>
                      )}
                      data-chord-cell-line={lineIdx}
                      data-chord-cell-char={text.length}
                      aria-label={`Ver diagrama do acorde ${transposedExtra} ao final da linha ${lineIdx + 1}${extraTargetAnnotations.length ? `; ${extraTargetAnnotations.map(item => item.displayText).join(', ')}` : ''}`}
                      onClick={(e) => {
                        if (autoScrollState === 'playing') {
                          handlePauseScroll();
                        }
                        savedScrollPosRef.current = {
                                                    windowY: typeof window !== 'undefined' ? window.scrollY : 0,
                        };
                        setActivePianoChord(transposedExtra);
                        setPianoNeighbours(lineNeighbours(
                          visualChordIndexes.map(index => visual.chords[index]),
                          extraChordOrdinal,
                          chordText => transposeNotationChord(chordText, semitones, preferFlats),
                        ));
                        pianoTriggerRef.current = e.currentTarget;
                      }}
                      style={{ cursor: 'pointer', userSelect: 'none', minWidth: 4 }}
                    />
                  );
                })();

            return (
              <SheetLine
                key={lineIdx}
                role="group"
                data-musical-progression
                aria-label={lineText || 'Linha vazia'}
                style={{ paddingTop: anchoredInstructions.length > 0 ? `${chordPx + 5}px` : undefined }}
              >
                <span className="sr-only">
                  {anchoredInstructions.length ? `${anchoredInstructions.map(item => item.displayText).join(' ')} ` : ''}
                  {text}
                </span>
                {(() => {
                  const ends = segments.map(item => /\s$/.test(item.kind === 'run' ? item.text : item.char));
                  const words = groupWords(segmentNodes.map((node, index) => ({ node, ends: ends[index] })), item => item.ends);
                                  // The end-of-line cell sticks to the last word, even after trailing spaces, so it never wraps alone onto a row of its own.
                  return (
                    <>
                      {words.map((word, wordIndex) => (
                        <SheetWord key={`word-${wordIndex}`}>
                          {word.map(item => item.node)}
                          {wordIndex === words.length - 1 ? endNode : null}
                        </SheetWord>
                      ))}
                      {words.length === 0 ? endNode : null}
                    </>
                  );
                })()}

                {lineInstructions.filter(item => item.placement !== 'above-next-chord' || !item.target).map((item, idx) => <span key={`instruction-${idx}`} data-notation-annotation data-annotation-kind={item.kind} data-annotation-placement={item.placement} data-annotation-target-line={item.target?.line} data-annotation-target-token={item.target?.token} style={{ fontSize: `${Math.round(printFontSize * item.fontScale)}px`, color: 'var(--chord-text)', marginInlineStart: 8 }}>{item.displayText}</span>)}
              </SheetLine>
            );
          })}
        </Sheet>
      </div>

      <ChordPianoDiagramPanel
        chordSymbol={activePianoChord}
        keyContext={currentKeyTransposed}
        neighbours={pianoNeighbours}
        onClose={() => {
          setActivePianoChord(null);
          // Back to where the reader was: the page's own scroll.
          if (savedScrollPosRef.current.windowY !== 0 || pageTop() !== 0) pageTo(savedScrollPosRef.current.windowY);
        }}
        triggerRef={pianoTriggerRef}
      />
    </div>
  );
}
