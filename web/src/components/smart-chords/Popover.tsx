import './chord-screens.css';
import { useDragToClose } from './useDragToClose';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';

interface Props {
  /** Accessible name of the trigger. Must start with the visible text of the trigger (WCAG 2.5.3). */
  label: string;
  /** Accessible name of the opened surface; defaults to `label`. */
  panelLabel?: string;
  trigger: ReactNode;
  /** `menu`: dropdown of actions. `popover`: dropdown with controls. `sheet`: bottom sheet on a phone, popover anchored to the trigger on a wide screen. */
  variant?: 'menu' | 'popover' | 'sheet';
  align?: 'start' | 'end' | 'center';
  triggerClassName?: string;
  triggerTestId?: string;
  className?: string;
  /** Receives `close`; menu items call it after acting. */
  children: ReactNode | ((close: () => void) => ReactNode);
  onOpenChange?: (open: boolean) => void;
}

/** One small disclosure used by every secondary control of the chord screens: Esc and outside tap close it. */
export function Popover({ label, panelLabel, trigger, variant = 'menu', align = 'end', triggerClassName = 'btn btn-secondary', triggerTestId, className = '', children, onOpenChange }: Props) {
  const [open, setOpenState] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const setOpen = (next: boolean) => { setOpenState(next); onOpenChange?.(next); };
  const close = () => { setOpen(false); button.current?.focus(); };

  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); close(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key); };
  });

  const panel = useRef<HTMLDivElement>(null);
  const drag = useDragToClose(panel, close);
  const items = () => Array.from(panel.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? []);

  // A menu hands the focus to its first entry when it opens, so the keyboard can drive it.
  useEffect(() => { if (open && variant === 'menu') items()[0]?.focus(); }, [open, variant]);

  /** Arrows, Home and End move between the entries; Tab leaves the menu and closes it. */
  const menuKeys = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (variant !== 'menu') return;
    const list = items();
    if (event.key === 'Tab') { setOpen(false); return; }
    if (list.length === 0) return;
    const at = list.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === 'ArrowDown') next = (at + 1) % list.length;
    else if (event.key === 'ArrowUp') next = at <= 0 ? list.length - 1 : at - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = list.length - 1;
    if (next < 0) return;
    event.preventDefault();
    list[next].focus();
  };

  return (
    <div ref={root} className={`sc-pop sc-pop--${variant} sc-pop--${align} ${className}`.trim()}>
      <button
        ref={button}
        type="button"
        className={triggerClassName}
        aria-label={label}
        aria-haspopup={variant === 'menu' ? 'menu' : 'dialog'}
        aria-expanded={open}
        data-testid={triggerTestId}
        onClick={() => setOpen(!open)}
        onKeyDown={event => { if (variant === 'menu' && !open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { event.preventDefault(); setOpen(true); } }}
      >
        {trigger}
      </button>
      {open && (
        <>
          {variant === 'sheet' && <div className="sc-pop__scrim" data-testid="sc-pop-scrim" onClick={close} />}
          <div ref={panel} className="sc-pop__panel" role={variant === 'menu' ? 'menu' : 'dialog'} aria-label={panelLabel ?? label} onKeyDown={menuKeys}>
            {variant === 'sheet' && <div className="sc-pop__grab" aria-hidden="true" {...drag} />}
            {typeof children === 'function' ? children(close) : children}
          </div>
        </>
      )}
    </div>
  );
}
