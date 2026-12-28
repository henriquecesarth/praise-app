import type { CSSProperties, ElementType, HTMLAttributes, ReactNode } from 'react';
import './chord-sheet.css';

/**
 * The one set of pieces that draws a chord sheet, used by the reader and by the visual editor, so that both look
 * the same (design "Cifras"): a line is a row of cells; a cell is the chord tier over its syllable. What a cell does
 * when touched (edit a chord, open the piano, select a syllable) is up to the caller; how it looks is decided here
 * and in chord-sheet.css. The layout contract (`data-chord-line|word|cell|key|text|tier`) is the one of
 * `utils/chord_sheet_layout.ts`.
 */

/** Sizes of the sheet; the reader derives them from its zoom. Everything inside follows these two variables. */
export function sheetSizeStyle(lyricPx: number, chordPx: number, fontFamily?: string): CSSProperties {
  return { '--cs-lyric': `${lyricPx}px`, '--cs-chord': `${chordPx}px`, ...(fontFamily ? { fontFamily } : {}) } as CSSProperties;
}

interface SheetProps extends HTMLAttributes<HTMLDivElement> { size?: CSSProperties; rowGap?: number }

/** The sheet itself: no card, content straight on the page. */
export function Sheet({ size, rowGap, className, style, children, ...rest }: SheetProps) {
  const gap = rowGap === undefined ? undefined : ({ '--cs-gap': `${rowGap}px` } as CSSProperties);
  return <div {...rest} className={`cs-sheet${className ? ` ${className}` : ''}`} style={{ ...size, ...gap, ...style }}>{children}</div>;
}

/** One line of lyric with its chords. */
export function SheetLine({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={`cs-ln${className ? ` ${className}` : ''}`} data-chord-line="">{children}</div>;
}

/** A word stays whole: its cells sit side by side and the line wraps between words. */
export function SheetWord({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={`cs-word${className ? ` ${className}` : ''}`} data-chord-word="">{children}</span>;
}

interface CellProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  cellKey: string;
  /** From `useChordLeadPads`: positive = space opened before the cell; negative = inside a word, the chord alone moves right by `-pad`. */
  pad?: number;
  /** The chord(s) and notes over the lyric; rendered in the tier, which never widens the lyric. */
  tier?: ReactNode;
  tierClassName?: string;
  type?: 'button';
}

/** A cell: the chord tier over its syllable. */
export function SheetCell({ as: Tag = 'span', cellKey, pad, tier, tierClassName, className, style, children, ...rest }: CellProps) {
  return (
    <Tag
      {...rest}
      data-chord-cell=""
      data-chord-key={cellKey}
      className={`cs-cell${tier ? ' has-tier' : ''}${className ? ` ${className}` : ''}`}
      style={pad && pad > 0 ? { marginLeft: pad, ...style } : style}
    >
      {tier ? <SheetTier className={tierClassName} shift={pad && pad < 0 ? -pad : undefined}>{tier}</SheetTier> : null}
      {children}
    </Tag>
  );
}

/** The row of chords above a syllable. */
export function SheetTier({ className, shift, children }: { className?: string; shift?: number; children: ReactNode }) {
  return <span className={`cs-tier${className ? ` ${className}` : ''}`} data-chord-tier="" style={shift ? { marginLeft: shift } : undefined}>{children}</span>;
}

/** The lyric of a cell. */
export function SheetLyric({ className, children, ...rest }: HTMLAttributes<HTMLSpanElement>) {
  return <span {...rest} className={`cs-lyric${className ? ` ${className}` : ''}`} data-chord-text="">{children}</span>;
}

/** The look of a chord: 15px bold in the accent colour. */
export const SHEET_CHORD_CLASS = 'cs-chord';
