import './chord-sheet.css';

/** Name of a part of the sheet (Verso 1, Refrão…): small caps, no brackets. A level-2 heading under the page title. */
export function SheetSection({ label }: { label: string }) {
  return (
    <p className="cs-sec" role="heading" aria-level={2} data-testid="sheet-section">
      <span>{label}</span>
    </p>
  );
}
