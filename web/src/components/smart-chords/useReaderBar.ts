import { useCallback, useEffect, useRef, useState, type FocusEvent } from 'react';
import { pageTop } from './pageScroll';

/** Scrolling down more than this hides the bar; up more than the second value brings it back. */
const HIDE_AFTER_DOWN_PX = 12;
const SHOW_AFTER_UP_PX = 6;
/** Near the top of the page the bar is always there. */
const ALWAYS_SHOWN_ABOVE_PX = 60;
/** While the page scrolls by itself, a mouse move or a tap shows the bar for this long. */
const IDLE_HIDE_MS = 2500;

/**
 * Visibility of the reader's bottom bar: it steps aside while the page scrolls down or scrolls by itself, and comes
 * back when scrolling up, tapping the lyric or moving the mouse. It never hides while keyboard focus is in it.
 * `show` is for the lyric's tap handler; `bind` goes on the bar.
 */
export function useReaderBar(autoScrolling: boolean, held = false) {
  const [hidden, setHidden] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);
  const lastY = useRef(0);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const playing = useRef(autoScrolling);
  playing.current = autoScrolling;
  // A panel opened from the bar (the speed) keeps it where it is.
  const holding = useRef(held);
  holding.current = held;

  // Keyboard focus in the bar keeps it there; a bar that was merely tapped or clicked does not (its focused button may even be gone).
  const hide = useCallback(() => {
    const active = document.activeElement;
    const bar = barRef.current;
    if (holding.current) return;
    if (bar && active && bar.contains(active) && active.matches(':focus-visible')) return;
    setHidden(true);
  }, []);
  useEffect(() => { if (held) { clearTimeout(idleTimer.current); setHidden(false); } else if (playing.current) idleTimer.current = setTimeout(hide, IDLE_HIDE_MS); }, [held, hide]);
  const armIdle = useCallback(() => {
    clearTimeout(idleTimer.current);
    if (playing.current) idleTimer.current = setTimeout(hide, IDLE_HIDE_MS);
  }, [hide]);
  const show = useCallback(() => { setHidden(false); armIdle(); }, [armIdle]);

  // Scrolling by itself: out of the way; stopped or paused: back.
  useEffect(() => {
    clearTimeout(idleTimer.current);
    if (autoScrolling) hide(); else setHidden(false);
    return () => clearTimeout(idleTimer.current);
  }, [autoScrolling, hide]);

  useEffect(() => {
    lastY.current = pageTop();
    const onScroll = () => {
      const y = pageTop();
      const delta = y - lastY.current;
      lastY.current = y;
      if (playing.current) { if (delta < -SHOW_AFTER_UP_PX) show(); return; } // the scrolling is the page's own; only the user (up, tap, mouse) brings the bar back
      if (y <= ALWAYS_SHOWN_ABOVE_PX) { setHidden(false); return; }
      if (delta > HIDE_AFTER_DOWN_PX) hide();
      else if (delta < -SHOW_AFTER_UP_PX) setHidden(false);
    };
    // Browsers fire a motionless mouse move after a scroll; only a real move counts.
    const onMouse = (event: PointerEvent) => { if (event.pointerType === 'mouse' && (event.movementX !== 0 || event.movementY !== 0)) show(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointermove', onMouse, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onMouse);
    };
  }, [show, hide]);

  const bind = {
    ref: barRef,
    onFocus: (event: FocusEvent) => { if (event.target.matches(':focus-visible')) setHidden(false); },
  };
  return { hidden, show, bind };
}
