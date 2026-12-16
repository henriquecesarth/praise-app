import type { ChordSpelling } from '../../utils/chord_spelling';

interface Props {
  value: ChordSpelling;
  onChange: (value: ChordSpelling) => void;
}

/** Chooses how transposed chords are written: by the key of the song, always sharps or always flats. */
export function ChordSpellingSelect({ value, onChange }: Props) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
      Grafia
      <select
        className="form-control"
        aria-label="Grafia dos acordes"
        data-testid="chord-spelling-select"
        value={value}
        onChange={event => onChange(event.target.value as ChordSpelling)}
        style={{ minHeight: '44px', width: 'auto', padding: '0 8px' }}
      >
        <option value="auto">Pelo tom</option>
        <option value="sharps">Sustenidos (♯)</option>
        <option value="flats">Bemóis (♭)</option>
      </select>
    </label>
  );
}
