import { describe, expect, it } from 'vitest';
import { CHORD_FONT_FAMILIES, getFontFamilyCss, getSectionLabel, getSheetFontFamilyCss } from './smart_chord';

describe('chord sheet font on the song page', () => {
  it('uses JetBrains Mono for the default monospace preference, keeping its fallbacks', () => {
    for (const stored of ['monospace', 'Padrão (monoespaçada)', '', 'Comic Sans']) {
      expect(getSheetFontFamilyCss(stored)).toBe('"JetBrains Mono", monospace, "Courier New", Courier');
    }
  });

  it('keeps every other option exactly as before', () => {
    const others = CHORD_FONT_FAMILIES.filter((font) => font.value !== 'monospace');
    expect(others.map((font) => font.value)).toEqual(['Arial', 'Times New Roman', 'Georgia', 'Verdana', 'Courier New']);
    for (const font of others) {
      expect(getSheetFontFamilyCss(font.value)).toBe(getFontFamilyCss(font.value));
      expect(getSheetFontFamilyCss(font.value)).not.toContain('JetBrains');
    }
  });

  it('does not change the options, their values or the PDF font', () => {
    expect(CHORD_FONT_FAMILIES.map((font) => font.value)).toEqual(['monospace', 'Arial', 'Times New Roman', 'Georgia', 'Verdana', 'Courier New']);
    expect(getFontFamilyCss('monospace')).toBe('monospace, "Courier New", Courier');
  });
});

describe('section names in the chord sheet', () => {
  it('recognises a line that is only a section name', () => {
    expect(getSectionLabel('[Verso]')).toBe('Verso');
    expect(getSectionLabel('  [Refrão 2] ')).toBe('Refrão 2');
    expect(getSectionLabel('[intro]')).toBe('intro');
  });

  it('leaves chords, lyrics and unknown tags alone', () => {
    for (const line of ['[G]', '[C]Tua bondade', '[Verso] [G]', '[Solo de guitarra]', 'Refrão', '| G | D |']) {
      expect(getSectionLabel(line)).toBeNull();
    }
  });
});
