import { useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

/** Props for the grab bar of a bottom sheet: dragging it down past 80px closes the sheet; a shorter drag springs back. */
export function useDragToClose(sheet: RefObject<HTMLElement | null>, onClose: () => void) {
  const start = useRef<number | null>(null);
  const distance = (event: ReactPointerEvent) => Math.max(0, event.clientY - (start.current ?? event.clientY));
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      start.current = event.clientY;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      if (start.current === null || !sheet.current) return;
      sheet.current.style.transform = `translateY(${distance(event)}px)`;
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
      if (start.current === null) return;
      const far = distance(event) > 80;
      start.current = null;
      if (sheet.current) sheet.current.style.transform = '';
      if (far) onClose();
    },
    onPointerCancel: () => {
      start.current = null;
      if (sheet.current) sheet.current.style.transform = '';
    },
  };
}
