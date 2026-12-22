import './chord-screens.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';

interface Props {
  /** Accessible name of the trigger and of the opened surface. */
  label: string;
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
export function Popover({ label, trigger, variant = 'menu', align = 'end', triggerClassName = 'btn btn-secondary', triggerTestId, className = '', children, onOpenChange }: Props) {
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
      >
        {trigger}
      </button>
      {open && (
        <>
          {variant === 'sheet' && <div className="sc-pop__scrim" data-testid="sc-pop-scrim" onClick={close} />}
          <div className="sc-pop__panel" role={variant === 'menu' ? 'menu' : 'dialog'} aria-label={label}>
            {variant === 'sheet' && <div className="sc-pop__grab" aria-hidden="true" />}
            {typeof children === 'function' ? children(close) : children}
          </div>
        </>
      )}
    </div>
  );
}
