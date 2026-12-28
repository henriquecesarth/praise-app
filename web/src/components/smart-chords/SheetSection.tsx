import type { ReactNode } from 'react';
import './chord-sheet.css';

/** Name of a part of the sheet (Verso 1, Refrão…): small caps, no brackets, with its annotation as a tag. */
export function SheetSection({ label, tag, children }: { label: string; tag?: string | null; children?: ReactNode }) {
  return (
    <p className="cs-sec" role="heading" aria-level={3} data-testid="sheet-section">
      <span>{label}</span>
      {tag ? <span className="cs-tag" data-testid="sheet-section-tag">{tag}</span> : null}
      {children}
    </p>
  );
}
