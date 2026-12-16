import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChordSpellingSelect } from './ChordSpellingSelect';

describe('ChordSpellingSelect', () => {
  it('offers the key-based, sharp and flat spellings and reports the choice', () => {
    const onChange = vi.fn();
    render(<ChordSpellingSelect value="auto" onChange={onChange} />);
    const select = screen.getByRole('combobox', { name: 'Grafia dos acordes' }) as HTMLSelectElement;
    expect(Array.from(select.options).map(option => option.value)).toEqual(['auto', 'sharps', 'flats']);
    expect(select.value).toBe('auto');
    fireEvent.change(select, { target: { value: 'flats' } });
    expect(onChange).toHaveBeenCalledWith('flats');
  });
});
