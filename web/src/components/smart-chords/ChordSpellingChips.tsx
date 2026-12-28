import type { ChordSpelling } from '../../utils/chord_spelling';

interface Props {
  value: ChordSpelling;
  onChange: (value: ChordSpelling) => void;
}

const OPTIONS: Array<{ value: ChordSpelling; label: string }> = [
  { value: 'auto', label: 'Pelo tom' },
  { value: 'sharps', label: 'Sustenidos ♯' },
  { value: 'flats', label: 'Bemóis ♭' },
];

/** How transposed chords are written (by the key of the song, always sharps, always flats), as one-tap chips. */
export function ChordSpellingChips({ value, onChange }: Props) {
  return (
    <div className="sc-field" data-testid="chord-spelling-chips">
      <p className="sc-field__label" id="sc-spelling-label">Grafia dos acordes</p>
      <div className="sc-chips" role="radiogroup" aria-labelledby="sc-spelling-label">
        {OPTIONS.map(option => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            tabIndex={value === option.value ? 0 : -1}
            onKeyDown={event => {
              const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
              if (!step) return;
              event.preventDefault();
              const next = OPTIONS[(OPTIONS.indexOf(option) + step + OPTIONS.length) % OPTIONS.length];
              onChange(next.value);
              (event.currentTarget.parentElement?.querySelectorAll('button')[OPTIONS.indexOf(next)] as HTMLElement | undefined)?.focus();
            }}
            className={`sc-chip${value === option.value ? ' is-on' : ''}`}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
