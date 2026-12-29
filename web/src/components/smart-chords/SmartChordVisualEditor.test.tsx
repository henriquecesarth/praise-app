import { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SmartChordVisualEditor } from './SmartChordVisualEditor';
import { SmartChordEditor, EDITOR_MODE_STORAGE_KEY, persistEditorMode, readEditorMode } from './SmartChordEditor';

function Harness({ initial, originalKey = 'C', onChange }: { initial: string; originalKey?: string; onChange?: (value: string) => void }) {
  const [content, setContent] = useState(initial);
  return (
    <>
      <SmartChordVisualEditor content={content} originalKey={originalKey} onChange={value => { setContent(value); onChange?.(value); }} />
      <output data-testid="content">{content}</output>
    </>
  );
}
const content = () => screen.getByTestId('content').textContent;

/** Tapping a syllable selects its line; only then does the line show its note icon. */
const selectLine = (syllable: string) => fireEvent.click(screen.getByRole('button', { name: `Sílaba ${syllable}` }));

describe('SmartChordVisualEditor', () => {
  it('shows chords above their syllables and keeps section headers', () => {
    render(<Harness initial={'[Refrão]\nSan[C]to Se[G]nhor'} />);
    expect(screen.getByRole('heading', { name: 'Refrão' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Acorde C' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Acorde G' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sílaba to' })).toBeInTheDocument();
  });

  it('shows whole words: the syllables of a word share one word box', () => {
    render(<Harness initial="Contentes Vos" />);
    const word = screen.getByRole('button', { name: 'Sílaba Con' }).closest('.sc-ve-word') as HTMLElement;
    expect(word).not.toBeNull();
    expect(within(word).getByRole('button', { name: 'Sílaba ten' })).toBeInTheDocument();
    expect(within(word).getByRole('button', { name: 'Sílaba tes' })).toBeInTheDocument();
    expect(within(word).queryByRole('button', { name: 'Sílaba Vos' })).toBeNull();
  });

  it('keeps a chord that sits inside a syllable in the same word box', () => {
    render(<Harness initial="Cont[A4]entes" />);
    const word = screen.getByRole('button', { name: 'Sílaba Con' }).closest('.sc-ve-word') as HTMLElement;
    expect(within(word).getByRole('button', { name: 'Acorde A4' })).toBeInTheDocument();
    // The chord offset adds a boundary inside "ten", but the pieces stay in one word box.
    for (const piece of ['Con', 't', 'en', 'tes']) expect(within(word).getByRole('button', { name: `Sílaba ${piece}` })).toBeInTheDocument();
  });

  it('does not split a label such as "Intro:" into syllables', () => {
    render(<Harness initial={'Intro: [| C |]'} />);
    expect(screen.getByRole('button', { name: 'Rótulo Intro:' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sílaba In' })).toBeNull();
  });

  it('draws a bar progression inline, after its label, instead of as a chord over the label', () => {
    const { container } = render(<Harness initial={'Intro: [| G7M (D) | D |]'} />);
    const group = screen.getByRole('group', { name: 'Progressão | G7M (D) | D |' });
    expect(group).toHaveClass('sc-ve-bars');
    expect(group.textContent).toContain('G7M');
    expect(container.querySelector('.sc-ve-marks')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Acorde / })).toBeNull();
    // Label and progression are siblings in the flow of the same line.
    expect(group.parentElement).toBe(screen.getByRole('button', { name: 'Rótulo Intro:' }).closest('.sc-ve-line'));
  });

  it('keeps a gutter column per line, outside the flow of the lyric, and shows the note icon only on the selected line', () => {
    const { container } = render(<Harness initial={'[C]Santo Senhor\nDeus'} />);
    const gutters = container.querySelectorAll('.sc-ve-linerow > .sc-ve-gutter');
    expect(gutters).toHaveLength(2);
    gutters.forEach(gutter => expect(gutter.nextElementSibling).toHaveClass('sc-ve-line'));
    // Nothing selected: no note icon anywhere (nothing repeated per line).
    expect(container.querySelectorAll('button.sc-ve-note-add')).toHaveLength(0);
    selectLine('San');
    expect(container.querySelectorAll('button.sc-ve-note-add')).toHaveLength(1);
    expect(gutters[0].querySelector('button.sc-ve-note-add')).not.toBeNull();
    expect(gutters[1].querySelector('button.sc-ve-note-add')).toBeNull();
    expect(container.querySelector('.sc-ve-line .sc-ve-note-add')).toBeNull();
  });

  it('draws the chords in a layer over their own cell and sticks the end-of-line cell to the last word', () => {
    const { container } = render(<Harness initial={'[C]Santo Senhor'} />);
    const cell = screen.getByRole('button', { name: 'Sílaba San' }).closest('.sc-ve-cell');
    expect(cell).toHaveClass('has-marks');
    expect(cell!.querySelector(':scope > .sc-ve-marks')).not.toBeNull();
    const words = container.querySelectorAll('.sc-ve-word');
    expect(words[words.length - 1].querySelector('button[aria-label="Fim da linha"]')).not.toBeNull();
  });

  it('treats only known part names and bracketed lines as labels, never a short lyric ending in a colon', () => {
    const { unmount } = render(<Harness initial="Pré-refrão: [| C |]" />);
    expect(screen.getByRole('button', { name: 'Rótulo Pré-refrão:' })).toBeInTheDocument();
    unmount();
    const bracket = render(<Harness initial="{{2x}}[Refrão]" />);
    expect(screen.getByRole('button', { name: 'Rótulo [Refrão]' })).toBeInTheDocument();
    bracket.unmount();
    render(<Harness initial="Deus é fiel:" />);
    expect(screen.getByRole('button', { name: 'Sílaba fiel:' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Rótulo / })).toBeNull();
  });

  it('offers the line note as a discreet icon button, not a text button', () => {
    render(<Harness initial="Santo Senhor" />);
    expect(screen.queryByRole('button', { name: 'Adicionar anotação à linha 1' })).toBeNull();
    selectLine('San');
    const button = screen.getByRole('button', { name: 'Adicionar anotação à linha 1' });
    expect(button).toHaveTextContent('');
    expect(button.querySelector('svg')).not.toBeNull();
  });

  it('places a chord picked from the harmonic field of the key on the tapped syllable', () => {
    render(<Harness initial="Santo Senhor" originalKey="G" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sílaba Se' }));
    fireEvent.click(screen.getByRole('button', { name: 'Em (vi)' }));
    expect(content()).toBe('Santo [Em]Senhor');
  });

  it('adds a typed chord and refuses one the grammar rejects', () => {
    render(<Harness initial="Santo" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sílaba San' }));
    const input = screen.getByLabelText('Digitar acorde');
    fireEvent.change(input, { target: { value: 'banana' } });
    expect(screen.getByText('Acorde não reconhecido.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adicionar' })).toBeDisabled();
    fireEvent.change(input, { target: { value: 'Am7/G' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect(content()).toBe('[Am7/G]Santo');
  });

  it('moves the focused chord one syllable with the arrow keys (focus follows it) and removes it with the trash', () => {
    render(<Harness initial="[C]Santo Senhor" />);
    const arrow = (key: string) => fireEvent.keyDown(screen.getByRole('button', { name: 'Acorde C' }), { key });
    expect(screen.queryByRole('button', { name: '← sílaba' })).toBeNull();
    arrow('ArrowRight');
    expect(content()).toBe('San[C]to Senhor');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Acorde C' }));
    arrow('ArrowRight');
    expect(content()).toBe('Santo [C]Senhor');
    arrow('ArrowLeft');
    expect(content()).toBe('San[C]to Senhor');
    fireEvent.click(screen.getByRole('button', { name: 'Acorde C' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remover acorde' }));
    expect(content()).toBe('Santo Senhor');
  });

  it('a tap on another syllable keeps the picker open and moves it there', () => {
    render(<Harness initial="[C]Santo Senhor" />);
    fireEvent.click(screen.getByRole('button', { name: 'Acorde C' }));
    const other = screen.getByRole('button', { name: 'Sílaba Se' });
    fireEvent.pointerDown(other);
    expect(screen.getByRole('group', { name: 'Editar acorde C' })).toBeInTheDocument();
    fireEvent.click(other);
    expect(screen.getByRole('group', { name: 'Escolher acorde' })).toBeInTheDocument();
  });

  it('the picker has no footer; Esc, a tap outside and dragging the sheet down close it', () => {
    render(<Harness initial="[C]Santo Senhor" />);
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Acorde C' }));
    open();
    const picker = screen.getByRole('group', { name: 'Editar acorde C' });
    expect(within(picker).queryByRole('button', { name: 'Fechar' })).toBeNull();
    expect(within(picker).queryByRole('button', { name: 'Remover' })).toBeNull();
    fireEvent.keyDown(picker, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Editar acorde C' })).toBeNull();
    open();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('group', { name: 'Editar acorde C' })).toBeNull();
    open();
    const grab = document.querySelector('.sc-ve-picker .sc-pop__grab') as HTMLElement;
    // jsdom has no PointerEvent: a MouseEvent of the same type carries the coordinates.
    const pointer = (type: string, clientY: number) => fireEvent(grab, new MouseEvent(type, { bubbles: true, clientY }));
    pointer('pointerdown', 100);
    pointer('pointermove', 150);
    pointer('pointerup', 150);
    expect(screen.getByRole('group', { name: 'Editar acorde C' })).toBeInTheDocument(); // short drag springs back
    pointer('pointerdown', 100);
    pointer('pointermove', 220);
    pointer('pointerup', 220);
    expect(screen.queryByRole('group', { name: 'Editar acorde C' })).toBeNull();
  });

  // jsdom has no PointerEvent nor layout: events are MouseEvents of the pointer types and the cell under the finger is stubbed.
  const pointer = (target: Element, type: string, x = 0, y = 0, pointerType = 'mouse') => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    fireEvent(target, event);
  };
  const under = (cell: Element | null) => { document.elementFromPoint = () => cell as Element; };

  it('moves a chord by dragging it (mouse) onto another syllable of the same line, highlighting the target', () => {
    render(<Harness initial="[C]Santo Senhor" />);
    const chord = screen.getByRole('button', { name: 'Acorde C' });
    const target = screen.getByRole('button', { name: 'Sílaba nhor' }).closest('.sc-ve-cell') as HTMLElement;
    under(target);
    pointer(chord, 'pointerdown', 10, 10);
    pointer(chord, 'pointermove', 60, 12);
    expect(target).toHaveClass('is-drop');
    pointer(chord, 'pointerup', 60, 12);
    expect(content()).toBe('Santo Se[C]nhor');
    expect(target).not.toHaveClass('is-drop');
    // The click that follows a drag does not open the picker.
    fireEvent.click(screen.getByRole('button', { name: 'Acorde C' }));
    expect(screen.queryByRole('group', { name: /Editar acorde/ })).toBeNull();
  });

  it('a finger picks the chord up after holding it for 300ms; moving earlier is a scroll', () => {
    vi.useFakeTimers();
    try {
      render(<Harness initial="[C]Santo Senhor" />);
      const chord = screen.getByRole('button', { name: 'Acorde C' });
      const target = screen.getByRole('button', { name: 'Sílaba nhor' }).closest('.sc-ve-cell') as HTMLElement;
      under(target);
      // Moves before the hold: scroll, nothing is picked up.
      pointer(chord, 'pointerdown', 10, 10, 'touch');
      pointer(chord, 'pointermove', 10, 60, 'touch');
      act(() => { vi.advanceTimersByTime(400); });
      pointer(chord, 'pointerup', 10, 60, 'touch');
      expect(content()).toBe('[C]Santo Senhor');
      // Holds, then drags and releases over the target.
      pointer(chord, 'pointerdown', 10, 10, 'touch');
      act(() => { vi.advanceTimersByTime(300); });
      expect(document.querySelector('.sc-ve-ghost')).not.toBeNull();
      pointer(chord, 'pointermove', 60, 12, 'touch');
      expect(target).toHaveClass('is-drop');
      pointer(chord, 'pointerup', 60, 12, 'touch');
      expect(content()).toBe('Santo Se[C]nhor');
      expect(document.querySelector('.sc-ve-ghost')).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('keeps the page still only while a chord is picked up (touchmove is cancelled just then)', () => {
    vi.useFakeTimers();
    try {
      const { container } = render(<Harness initial="[C]Santo Senhor" />);
      const root = container.querySelector('.sc-ve') as HTMLElement;
      const chord = screen.getByRole('button', { name: 'Acorde C' });
      const move = () => { const event = new Event('touchmove', { bubbles: true, cancelable: true }); root.dispatchEvent(event); return event.defaultPrevented; };
      expect(move()).toBe(false); // nothing picked up: the page scrolls
      pointer(chord, 'pointerdown', 10, 10, 'touch');
      expect(move()).toBe(false); // still holding: a swipe is a scroll
      act(() => { vi.advanceTimersByTime(300); });
      expect(move()).toBe(true); // picked up: the page stays still
      const end = new Event('touchend', { bubbles: true });
      Object.defineProperty(end, 'touches', { value: [] });
      root.dispatchEvent(end); // the chord may be gone: the last finger frees the page
      expect(move()).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it('ignores a drop that lands on another line, and cancel leaves the chord where it was', () => {
    render(<Harness initial={'[C]Santo\nSenhor'} />);
    const chord = screen.getByRole('button', { name: 'Acorde C' });
    under(screen.getByRole('button', { name: 'Sílaba Se' }).closest('.sc-ve-cell'));
    pointer(chord, 'pointerdown', 10, 10);
    pointer(chord, 'pointermove', 40, 60);
    pointer(chord, 'pointerup', 40, 60);
    expect(content()).toBe('[C]Santo\nSenhor');
    pointer(chord, 'pointerdown', 10, 10);
    pointer(chord, 'pointermove', 40, 12);
    fireEvent(chord, new MouseEvent('pointercancel', { bubbles: true }));
    expect(document.querySelector('.sc-ve-ghost')).toBeNull();
    expect(content()).toBe('[C]Santo\nSenhor');
  });

  it('a chord held for 300ms and released where it was is a plain tap: it opens the picker', () => {
    vi.useFakeTimers();
    try {
      render(<Harness initial="[C]Santo Senhor" />);
      const chord = screen.getByRole('button', { name: 'Acorde C' });
      under(chord.closest('.sc-ve-cell'));
      pointer(chord, 'pointerdown', 10, 10, 'touch');
      act(() => { vi.advanceTimersByTime(350); });
      pointer(chord, 'pointerup', 10, 10, 'touch');
      fireEvent.click(chord);
      expect(screen.getByRole('group', { name: 'Editar acorde C' })).toBeInTheDocument();
      expect(content()).toBe('[C]Santo Senhor');
    } finally { vi.useRealTimers(); }
  });

  it('screen readers get "Mover acorde" actions in the picker (previous / next syllable)', () => {
    render(<Harness initial="[C]Santo Senhor" />);
    fireEvent.click(screen.getByRole('button', { name: 'Acorde C' }));
    const group = screen.getByRole('group', { name: 'Mover acorde' });
    fireEvent.click(within(group).getByRole('button', { name: 'Mover acorde para a sílaba seguinte' }));
    expect(content()).toBe('San[C]to Senhor');
    expect(screen.getByRole('group', { name: 'Editar acorde C' })).toBeInTheDocument(); // the picker follows the chord
    expect(screen.getByTestId('move-note')).toHaveTextContent(/Acorde C movido para a sílaba/);
    expect(document.activeElement).toBe(within(screen.getByRole('group', { name: 'Mover acorde' })).getByRole('button', { name: 'Mover acorde para a sílaba seguinte' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Mover acorde' })).getByRole('button', { name: 'Mover acorde para a sílaba anterior' }));
    expect(content()).toBe('[C]Santo Senhor');
  });

  it('undoes and redoes through the buttons and the keyboard', () => {
    render(<Harness initial="Santo" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sílaba San' }));
    fireEvent.click(screen.getByRole('button', { name: 'C (I)' }));
    expect(content()).toBe('[C]Santo');
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(content()).toBe('Santo');
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Refazer' }));
    expect(content()).toBe('[C]Santo');
    fireEvent.keyDown(screen.getByTestId('visual-editor'), { key: 'z', ctrlKey: true });
    expect(content()).toBe('Santo');
    fireEvent.keyDown(screen.getByTestId('visual-editor'), { key: 'y', ctrlKey: true });
    expect(content()).toBe('[C]Santo');
  });

  it('removes the chord of the focused syllable with Delete and moves focus with the arrows', () => {
    render(<Harness initial="[C]Santo Senhor" />);
    const first = screen.getByRole('button', { name: 'Sílaba San' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(screen.getByRole('button', { name: 'Sílaba to' })).toHaveFocus();
    fireEvent.keyDown(first, { key: 'Delete' });
    expect(content()).toBe('Santo Senhor');
  });

  it('closes the picker with Escape and keeps the text untouched', () => {
    render(<Harness initial="Santo" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sílaba San' }));
    fireEvent.keyDown(screen.getByRole('group', { name: 'Escolher acorde' }), { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Escolher acorde' })).toBeNull();
    expect(content()).toBe('Santo');
  });

  it('keeps annotations, CRLF endings and tablature exactly as they were', () => {
    const original = '{{2x}}[C]Santo\r\ne|---0---|\r\n';
    const onChange = vi.fn();
    render(<Harness initial={original} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Acorde C' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remover acorde' }));
    expect(onChange).toHaveBeenCalledWith('{{2x}}Santo\r\ne|---0---|\r\n');
  });

  it('replaces a chord by typing a new one', () => {
    render(<Harness initial={'[C]Santo'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Acorde C' }));
    fireEvent.change(screen.getByLabelText('Digitar acorde'), { target: { value: 'D' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trocar' }));
    expect(content()).toBe('[D]Santo');
  });

  it('tells the user when an edit cannot be applied, without changing the text, and clears the notice on the next selection', () => {
    // "[Refrão]" is not a section header here (annotation on the line), so a chord inside it would be lost on reload.
    render(<Harness initial={'{{2x}}[Refrão] [Salvador]'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sílaba frão]' }));
    fireEvent.click(screen.getByRole('button', { name: 'C (I)' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível aplicar');
    expect(content()).toBe('{{2x}}[Refrão] [Salvador]');
    fireEvent.click(screen.getByRole('button', { name: 'Sílaba [Re' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the right chord after a keyboard shift when the same chord repeats on the line', () => {
    render(<Harness initial="[C]a [C]b [C]c" />);
    fireEvent.keyDown(screen.getAllByRole('button', { name: 'Acorde C' })[0], { key: 'ArrowRight' });
    expect(content()).toBe('a [C][C]b [C]c');
    fireEvent.click(screen.getAllByRole('button', { name: 'Acorde C' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Remover acorde' }));
    expect(content()).toBe('a [C]b [C]c');
  });

  it('returns focus to the syllable after the picker closes', () => {
    render(<Harness initial="Santo" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sílaba San' }));
    fireEvent.click(screen.getByRole('button', { name: 'C (I)' }));
    expect(screen.getByRole('button', { name: 'Sílaba San' })).toHaveFocus();
  });

  it('removes a focused chord with Delete', () => {
    render(<Harness initial="[C]Santo" />);
    const chord = screen.getByRole('button', { name: 'Acorde C' });
    fireEvent.keyDown(chord, { key: 'Delete' });
    expect(content()).toBe('Santo');
  });

  it('edits only the chosen line of a CRLF song with blank lines and a bar progression', () => {
    const original = '[Intro]\r\n[| C | G |]\r\n\r\nSanto';
    const onChange = vi.fn();
    render(<Harness initial={original} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sílaba San' }));
    fireEvent.click(screen.getByRole('button', { name: 'C (I)' }));
    expect(onChange).toHaveBeenCalledWith('[Intro]\r\n[| C | G |]\r\n\r\n[C]Santo');
  });

  it('starts a fresh history when the content is replaced from outside', () => {
    const { rerender } = render(<SmartChordVisualEditor content="Santo" originalKey="C" onChange={() => undefined} />);
    rerender(<SmartChordVisualEditor content="Outra letra" originalKey="C" onChange={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeDisabled();
  });

  it('explains how to start when there is no text yet', () => {
    render(<Harness initial="" />);
    expect(screen.getByText(/modo Texto/)).toBeInTheDocument();
  });
});

describe('SmartChordEditor modes', () => {
  const props = {
    title: 'T', artistName: '', originalKey: 'C', songId: '', songVersionId: '', newSongTitle: '', content: '[C]Santo',
    handleTitleChange: () => undefined, setArtistName: () => undefined, setOriginalKey: () => undefined,
    setSongId: () => undefined, setSongVersionId: () => undefined, handleNewSongTitleChange: () => undefined,
    setContent: () => undefined, autoCreateSong: false, setAutoCreateSong: () => undefined,
    repertoireSongs: [], relationsLoading: false, linkLoading: false,
  };

  it('opens in Visual mode by default; the mode is controlled from outside (⋯ menu) and remembered', () => {
    window.localStorage.removeItem(EDITOR_MODE_STORAGE_KEY);
    expect(readEditorMode()).toBe('visual');
    const { rerender } = render(<SmartChordEditor {...props} />);
    expect(screen.getByTestId('visual-editor')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Conteúdo bracket da cifra' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Modo de edição' })).toBeNull();
    rerender(<SmartChordEditor {...props} mode="text" />);
    expect(screen.getByRole('textbox', { name: 'Conteúdo bracket da cifra' })).toHaveValue('[C]Santo');
    persistEditorMode('text');
    expect(window.localStorage.getItem(EDITOR_MODE_STORAGE_KEY)).toBe('text');
    expect(readEditorMode()).toBe('text');
    window.localStorage.removeItem(EDITOR_MODE_STORAGE_KEY);
  });

  it('collapses title, artist and key into a "Detalhes" row, open only when asked (new chord)', () => {
    const { rerender } = render(<SmartChordEditor {...props} detailsOpen={false} onDetailsOpenChange={() => undefined} />);
    expect(screen.getByTestId('chord-details-summary')).toHaveTextContent('Sem artista · Tom C');
    expect(screen.getByTestId('chord-details-summary').closest('details')).not.toHaveAttribute('open');
    rerender(<SmartChordEditor {...props} detailsOpen onDetailsOpenChange={() => undefined} />);
    expect(screen.getByTestId('chord-details-summary').closest('details')).toHaveAttribute('open');
  });

  it('honours a remembered Text mode', () => {
    window.localStorage.setItem(EDITOR_MODE_STORAGE_KEY, 'text');
    render(<SmartChordEditor {...props} />);
    expect(screen.getByRole('textbox', { name: 'Conteúdo bracket da cifra' })).toBeInTheDocument();
    window.localStorage.removeItem(EDITOR_MODE_STORAGE_KEY);
  });
});

describe('annotations', () => {
  it('adds a line annotation from a suggestion, saved as {{...}} at the start of the line', () => {
    render(<Harness initial={'Santo Senhor'} />);
    selectLine('San');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar anotação à linha 1' }));
    const picker = screen.getByRole('group', { name: 'Anotação da linha' });
    fireEvent.click(within(picker).getByRole('button', { name: 'Só voz' }));
    expect(screen.getByTestId('content').textContent).toBe('{{Só voz}}Santo Senhor');
    expect(screen.queryByRole('group', { name: 'Anotação da linha' })).toBeNull();
  });

  it('edits and removes an existing line annotation', () => {
    render(<Harness initial={'{{2x}}Santo Senhor'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Anotação da linha: 2x. Editar' }));
    const picker = screen.getByRole('group', { name: 'Anotação da linha' });
    fireEvent.change(within(picker).getByLabelText('Digitar anotação'), { target: { value: 'Entra a bateria' } });
    fireEvent.click(within(picker).getByRole('button', { name: 'Trocar' }));
    expect(screen.getByTestId('content').textContent).toBe('{{Entra a bateria}}Santo Senhor');

    fireEvent.click(screen.getByRole('button', { name: 'Anotação da linha: Entra a bateria. Editar' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Anotação da linha' })).getByRole('button', { name: 'Remover' }));
    expect(screen.getByTestId('content').textContent).toBe('Santo Senhor');
  });

  it('puts the annotation of a part on its own line below the header, which stays a plain header', () => {
    render(<Harness initial={'[Refrão]\nSanto Senhor'} />);
    selectLine('San');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar anotação à parte Refrão' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Anotação da parte' })).getByRole('button', { name: '2x' }));
    expect(screen.getByTestId('content').textContent).toBe('[Refrão]\n{{2x}}\nSanto Senhor');

    fireEvent.click(screen.getByRole('button', { name: 'Anotação da parte: 2x. Editar' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Anotação da parte' })).getByRole('button', { name: 'Remover' }));
    expect(screen.getByTestId('content').textContent).toBe('[Refrão]\nSanto Senhor');
  });

  it('annotates a part whose header is the last line and keeps CRLF', () => {
    render(<Harness initial={'Santo\r\n[Final]'} />);
    selectLine('San');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar anotação à parte Final' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Anotação da parte' })).getByRole('button', { name: 'Pausa' }));
    expect(screen.getByTestId('content').textContent).toBe('Santo\r\n[Final]\r\n{{Pausa}}');
  });

  it('refuses text that cannot be saved as an annotation and offers every suggestion', () => {
    render(<Harness initial={'Santo Senhor'} />);
    selectLine('San');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar anotação à linha 1' }));
    const picker = screen.getByRole('group', { name: 'Anotação da linha' });
    for (const name of ['2x', 'Só voz', 'Instrumental', 'Pausa', 'Ritardando', 'Sobe ½ tom']) {
      expect(within(picker).getByRole('button', { name })).toBeTruthy();
    }
    fireEvent.change(within(picker).getByLabelText('Digitar anotação'), { target: { value: 'a}}b' } });
    expect(within(picker).getByRole('button', { name: 'Adicionar' })).toBeDisabled();
    expect(screen.getByTestId('content').textContent).toBe('Santo Senhor');
  });

  it('does not take a lyric line with annotations around it for the annotation of the part', () => {
    render(<Harness initial={'[Refrão]\n{{Só voz}} Aleluia {{2x}}'} />);
    selectLine('A');
    expect(screen.getByRole('button', { name: 'Adicionar anotação à parte Refrão' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar anotação à parte Refrão' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Anotação da parte' })).getByRole('button', { name: 'Pausa' }));
    expect(screen.getByTestId('content').textContent).toBe('[Refrão]\n{{Pausa}}\n{{Só voz}} Aleluia {{2x}}');
  });
  it('undo takes back an annotation', () => {
    render(<Harness initial={'Santo Senhor'} />);
    selectLine('San');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar anotação à linha 1' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Anotação da linha' })).getByRole('button', { name: 'Pausa' }));
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(screen.getByTestId('content').textContent).toBe('Santo Senhor');
  });
});
describe('annotation from the syllable picker (tabs Acorde | Anotação)', () => {
  const openAnnotationTab = (syllable: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Sílaba ${syllable}` }));
    fireEvent.click(screen.getByRole('tab', { name: 'Anotação' }));
    return screen.getByRole('group', { name: 'Escolher acorde' });
  };

  it('opens on the Acorde tab and switches to Anotação', () => {
    render(<Harness initial="Santo Senhor" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sílaba Se' }));
    expect(screen.getByRole('tab', { name: 'Acorde' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Anotação' }));
    expect(screen.getByRole('tab', { name: 'Anotação' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('radio', { name: 'Aqui' })).toHaveAttribute('aria-checked', 'true');
  });

  it('here: puts the annotation inline at the syllable, shown as a label that can be tapped', () => {
    render(<Harness initial="Santo Senhor" />);
    const picker = openAnnotationTab('Se');
    fireEvent.click(within(picker).getByRole('button', { name: '2x' }));
    expect(content()).toBe('Santo {{2x}}Senhor');
    // The inline annotation is now editable without the Text mode.
    fireEvent.click(screen.getByRole('button', { name: 'Anotação: 2x. Editar' }));
    const edit = screen.getByRole('group', { name: 'Editar anotação 2x' });
    const input = within(edit).getByLabelText('Digitar anotação');
    fireEvent.change(input, { target: { value: 'Entra a bateria' } });
    fireEvent.click(within(edit).getByRole('button', { name: 'Trocar' }));
    expect(content()).toBe('Santo {{Entra a bateria}}Senhor');
    fireEvent.click(screen.getByRole('button', { name: 'Anotação: Entra a bateria. Editar' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Editar anotação Entra a bateria' })).getByRole('button', { name: 'Remover anotação' }));
    expect(content()).toBe('Santo Senhor');
  });

  it('line: writes the annotation at the start of the line', () => {
    render(<Harness initial="Santo Senhor" />);
    const picker = openAnnotationTab('Se');
    fireEvent.click(within(picker).getByRole('radio', { name: 'Linha' }));
    fireEvent.click(within(picker).getByRole('button', { name: 'Só voz' }));
    expect(content()).toBe('{{Só voz}}Santo Senhor');
  });

  it('part: writes the annotation below the section header, and is off when there is no header', () => {
    const { unmount } = render(<Harness initial="Santo Senhor" />);
    const noPart = openAnnotationTab('Se');
    expect(within(noPart).getByRole('radio', { name: 'Parte' })).toBeDisabled();
    unmount();
    render(<Harness initial={'[Refrão]\nSanto Senhor'} />);
    const picker = openAnnotationTab('Se');
    fireEvent.click(within(picker).getByRole('radio', { name: 'Parte' }));
    fireEvent.click(within(picker).getByRole('button', { name: 'Pausa' }));
    expect(content()).toBe('[Refrão]\n{{Pausa}}\nSanto Senhor');
  });

  it('keeps a chord and an annotation on the same syllable', () => {
    render(<Harness initial="Santo Se[G]nhor" />);
    const picker = openAnnotationTab('Se');
    fireEvent.click(within(picker).getByRole('button', { name: '2x' }));
    expect(content()).toBe('Santo {{2x}}Se[G]nhor');
    expect(screen.getByRole('button', { name: 'Acorde G' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anotação: 2x. Editar' })).toBeInTheDocument();
  });
});

describe('chord picker as a sheet', () => {
  it('puts typing on top, shows the 7 triads of the key and reveals sevenths only under "Mais acordes"', () => {
    render(<Harness initial="Santo Senhor" originalKey="G" />);
    selectLine('San');
    const input = screen.getByLabelText('Digitar acorde');
    const triads = screen.getByText('Tríades do tom').parentElement as HTMLElement;
    // typing field comes before the harmonic field in document order
    expect(input.compareDocumentPosition(triads) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(triads).getAllByRole('button')).toHaveLength(7);
    expect(screen.queryByText('Com sétima')).toBeNull();
    const more = screen.getByRole('button', { name: /Mais acordes/ });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(screen.getByRole('button', { name: /Menos acordes/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Com sétima')).toBeInTheDocument();
  });
});

describe('undo / redo', () => {
  it('render as icon buttons with tooltip and accessible name when the toolbar slot is provided', () => {
    const slot = document.createElement('span');
    document.body.appendChild(slot);
    render(<SmartChordVisualEditor content="Santo" originalKey="C" onChange={() => undefined} historySlot={slot} />);
    const undo = within(slot).getByRole('button', { name: 'Desfazer' });
    const redo = within(slot).getByRole('button', { name: 'Refazer' });
    expect(undo).toHaveAttribute('title', 'Desfazer');
    expect(redo).toHaveAttribute('title', 'Refazer');
    expect(undo).not.toHaveTextContent(/Desfazer/);
    expect(undo).toBeDisabled();
    slot.remove();
  });
});
