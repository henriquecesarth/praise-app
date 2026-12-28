import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SmartChordReader } from './SmartChordReader';
import { SmartChordsWorkspace } from '../SmartChordsWorkspace';
import { closeAa, openAa } from './chord-screens.test-helpers';

const {
  getSmartChords,
  getArtists,
  getSongs,
  getSmartChordRepertoireLink,
  getMe,
  updateUserPreferences,
  updateSmartChord,
} = vi.hoisted(() => ({
  getSmartChords: vi.fn(),
  getArtists: vi.fn(),
  getSongs: vi.fn(),
  getSmartChordRepertoireLink: vi.fn(),
  getMe: vi.fn(),
  updateUserPreferences: vi.fn(),
  updateSmartChord: vi.fn(),
}));

vi.mock('../../api', () => ({
  api: {
    getSmartChords,
    getArtists,
    getSongs,
    getSmartChordRepertoireLink,
    getMe,
    updateUserPreferences,
    updateSmartChord,
  },
}));

vi.mock('html2pdf.js', () => ({
  default: vi.fn(() => ({
    set: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    toPdf: vi.fn().mockReturnThis(),
    get: vi.fn().mockResolvedValue({
      internal: { getNumberOfPages: () => 1 },
      output: () => new Blob(['pdf'], { type: 'application/pdf' }),
    }),
    save: vi.fn().mockResolvedValue(undefined),
  })),
}));

describe('D2-A Dedicated Musical Reader & Auto-Scroll Engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    getArtists.mockResolvedValue([{ id: 'art-1', name: 'Gabriela Rocha' }]);
    getSongs.mockResolvedValue({ songs: [] });
    getSmartChordRepertoireLink.mockResolvedValue({ link: null });
    getMe.mockResolvedValue({ id: 'user-1', preferences: { chordFontFamily: 'monospace', chordLineSpacingPx: 0 } });
    updateUserPreferences.mockResolvedValue({ preferences: { chordLineSpacingPx: 4 } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // Heavy: it renders the whole workspace (~2.6 s alone), so it timed out at the default 5 s on a busy machine.
  it('opens an existing chord in Dedicated Reader mode (read) and new chords in Editor mode (edit)', async () => {
    getSmartChords.mockResolvedValue([
      {
        id: 'chord-1',
        userId: 'user-1',
        title: 'Lugar Secreto',
        artistId: 'art-1',
        artistName: 'Gabriela Rocha',
        originalKey: 'C',
        content: '[C]Tu és tudo o que eu [G]mais quero\n[Am]Meu fôlego, Tu és meu [F]pão',
        createdAt: '',
        updatedAt: '',
      },
    ]);

    const { container } = render(<SmartChordsWorkspace ministryId="min-1" currentUserId="user-1" />);

    const chordBtn = await screen.findByText('Lugar Secreto');
    fireEvent.click(chordBtn);

    const workspaceRoot = container.querySelector('.smart-chords-workspace');
    expect(workspaceRoot).toHaveAttribute('data-workspace-mode', 'read');
    // Reading: Edit is the only way in; there is no Save and no Visualizar switch.
    expect(screen.getByRole('button', { name: 'Editar cifra' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Visualizar' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Salvar cifra/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Concluir' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Editar cifra' }));
    expect(workspaceRoot).toHaveAttribute('data-workspace-mode', 'edit');
    expect(screen.queryByRole('button', { name: 'Editar cifra' })).toBeNull();

    // Concluir without changes goes back to the reader and writes nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Concluir' }));
    await waitFor(() => expect(workspaceRoot).toHaveAttribute('data-workspace-mode', 'read'));
    expect(updateSmartChord).not.toHaveBeenCalled();

    // With changes it saves and then goes back to the reader.
    fireEvent.click(screen.getByRole('button', { name: 'Editar cifra' }));
    fireEvent.change(screen.getByLabelText(/Título/i), { target: { value: 'Lugar Secreto (Ao Vivo)' } });
    updateSmartChord.mockResolvedValueOnce({ id: 'chord-1', title: 'Lugar Secreto (Ao Vivo)', artistName: 'Gabriela Rocha', originalKey: 'C', content: '[C]Tu és tudo o que eu [G]mais quero\n[Am]Meu fôlego, Tu és meu [F]pão', createdAt: '', updatedAt: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Concluir' }));
    await waitFor(() => expect(workspaceRoot).toHaveAttribute('data-workspace-mode', 'read'));
    expect(updateSmartChord).toHaveBeenCalledOnce();
    expect(screen.getAllByText('Lugar Secreto (Ao Vivo)').length).toBeGreaterThanOrEqual(1);
  }, 20_000);

  it('Concluir keeps the editor open, with the typed text, when saving fails', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    getSmartChords.mockResolvedValue([{ id: 'chord-2', title: 'Falha ao salvar', artistName: 'A', originalKey: 'C', content: '[C]Letra', createdAt: '', updatedAt: '' }]);
    updateSmartChord.mockRejectedValueOnce(new Error('Sem conexão'));
    const { container } = render(<SmartChordsWorkspace ministryId="min-1" currentUserId="user-1" />);
    fireEvent.click(await screen.findByText('Falha ao salvar'));
    fireEvent.click(screen.getByRole('button', { name: 'Editar cifra' }));
    fireEvent.change(screen.getByLabelText(/Título/i), { target: { value: 'Falha ao salvar 2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Concluir' }));
    await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Sem conexão'));
    expect(container.querySelector('.smart-chords-workspace')).toHaveAttribute('data-workspace-mode', 'edit');
    expect(screen.getByLabelText(/Título/i)).toHaveValue('Falha ao salvar 2');
    expect(screen.getByRole('status')).toHaveTextContent('Alterações não salvas');
    alertSpy.mockRestore();
  }, 20_000);

  it('operates auto-scroll over the rendered container, respects manual scroll, adjusts speed, and stops at bottom', () => {
    vi.useFakeTimers();

    render(
      <SmartChordReader
        title="Bondade de Deus"
        selectedArtistName="Isaías Saad"
        originalKey="G"
        currentKeyTransposed="G"
        content={'[G]Te amo Deus, Tua [C]graça nunca falha\n'.repeat(25)}
        semitones={0}
        sheetFontFamily="monospace"
        printFontSize={14}
        pdfFontSize={12}
        chordLineSpacingPx={0}
        editingCell={null}
        setEditingCell={vi.fn()}
        setEditingChordValue={vi.fn()}
        setSemitones={vi.fn()}
        setPrintFontSize={vi.fn()}
        handleChordLineSpacingChange={vi.fn().mockResolvedValue(undefined)}
        handleFontFamilyChange={vi.fn()}
        renderInlineEditor={() => null}
        isActive={true}
      />
    );

    const scrollSheet = screen.getByTestId('reading-sheet-scroll');
    Object.defineProperty(scrollSheet, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(scrollSheet, 'clientHeight', { configurable: true, value: 300 });
    scrollSheet.scrollTop = 0;

    // Start auto-scroll
    fireEvent.click(screen.getByTestId('auto-scroll-start'));
    expect(screen.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-autoscroll-state', 'playing');

    act(() => {
      vi.advanceTimersByTime(320);
    });
    const posAfterFirstAdvance = scrollSheet.scrollTop;
    expect(posAfterFirstAdvance).toBeGreaterThan(0);

    // Pause and verify scrollTop stops advancing
    fireEvent.click(screen.getByTestId('auto-scroll-pause'));
    expect(screen.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-autoscroll-state', 'paused');
    act(() => {
      vi.advanceTimersByTime(320);
    });
    expect(scrollSheet.scrollTop).toBe(posAfterFirstAdvance);

    // Resume and increase speed
    openAa();
    expect(screen.getByTestId('auto-scroll-speed-medium')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('auto-scroll-speed-fast'));
    expect(screen.getByTestId('auto-scroll-speed-fast')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('auto-scroll-speed-medium')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByTestId('auto-scroll-resume'));
    expect(screen.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-autoscroll-state', 'playing');

    // Manual scroll jump should be respected without snapping back
    scrollSheet.scrollTop = 500;
    fireEvent.scroll(scrollSheet);
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(scrollSheet.scrollTop).toBeGreaterThan(500);

    // Advance until bottom (maxScrollTop = 1000 - 300 = 700) and verify predictable stop
    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(scrollSheet.scrollTop).toBe(700);
    expect(screen.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-autoscroll-state', 'stopped');
  });

  it('automatically pauses auto-scroll when the screen or document becomes inactive', () => {
    vi.useFakeTimers();

    const { rerender } = render(
      <SmartChordReader
        title="Santo Espírito"
        selectedArtistName="Laura Souguellis"
        originalKey="E"
        currentKeyTransposed="E"
        content="[E]Não há nada igual\n[A]Não há nada melhor"
        semitones={0}
        sheetFontFamily="monospace"
        printFontSize={14}
        pdfFontSize={12}
        chordLineSpacingPx={0}
        editingCell={null}
        setEditingCell={vi.fn()}
        setEditingChordValue={vi.fn()}
        setSemitones={vi.fn()}
        setPrintFontSize={vi.fn()}
        handleChordLineSpacingChange={vi.fn().mockResolvedValue(undefined)}
        handleFontFamilyChange={vi.fn()}
        renderInlineEditor={() => null}
        isActive={true}
      />
    );

    const scrollSheet = screen.getByTestId('reading-sheet-scroll');
    Object.defineProperty(scrollSheet, 'scrollHeight', { configurable: true, value: 900 });
    Object.defineProperty(scrollSheet, 'clientHeight', { configurable: true, value: 300 });

    fireEvent.click(screen.getByTestId('auto-scroll-start'));
    expect(screen.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-autoscroll-state', 'playing');

    // Deactivate reader (e.g. switched to edit mode or modal opened)
    rerender(
      <SmartChordReader
        title="Santo Espírito"
        selectedArtistName="Laura Souguellis"
        originalKey="E"
        currentKeyTransposed="E"
        content="[E]Não há nada igual\n[A]Não há nada melhor"
        semitones={0}
        sheetFontFamily="monospace"
        printFontSize={14}
        pdfFontSize={12}
        chordLineSpacingPx={0}
        editingCell={null}
        setEditingCell={vi.fn()}
        setEditingChordValue={vi.fn()}
        setSemitones={vi.fn()}
        setPrintFontSize={vi.fn()}
        handleChordLineSpacingChange={vi.fn().mockResolvedValue(undefined)}
        handleFontFamilyChange={vi.fn()}
        renderInlineEditor={() => null}
        isActive={false}
      />
    );

    expect(screen.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-autoscroll-state', 'paused');
  });

  it('respects prefers-reduced-motion and allows toggling fullscreen mode', () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      render(
        <SmartChordReader
          title="Hosana"
          selectedArtistName="Gabriela Rocha"
          originalKey="Bm"
          currentKeyTransposed="Bm"
          content="[Bm]Eu vejo o Rei da [D]glória"
          semitones={0}
          sheetFontFamily="monospace"
          printFontSize={14}
          pdfFontSize={12}
          chordLineSpacingPx={0}
          editingCell={null}
          setEditingCell={vi.fn()}
          setEditingChordValue={vi.fn()}
          setSemitones={vi.fn()}
          setPrintFontSize={vi.fn()}
          handleChordLineSpacingChange={vi.fn().mockResolvedValue(undefined)}
          handleFontFamilyChange={vi.fn()}
          renderInlineEditor={() => null}
          isActive={true}
        />
      );

      openAa();
      expect(screen.getByTestId('reduced-motion-notice')).toBeInTheDocument();
      expect(screen.getByTestId('auto-scroll-start')).toBeDisabled();

      // Explicit user opt-in enables start, and opt-out immediately stops it
      fireEvent.click(screen.getByTestId('reduced-motion-toggle'));
      expect(screen.getByTestId('auto-scroll-start')).not.toBeDisabled();

      // Fullscreen toggle
      const fsBtn = screen.getByTestId('reader-fullscreen-toggle');
      expect(fsBtn).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(fsBtn);
      expect(fsBtn).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-reader-fullscreen', 'true');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('supports "Piano ao tocar" mode toggle to directly open ChordPianoDiagram without opening inline editor, pauses autoscroll and returns focus', () => {
    const setEditingCell = vi.fn();
    const setEditingChordValue = vi.fn();

    render(
      <SmartChordReader
        title="Hosana"
        selectedArtistName="Gabriela Rocha"
        originalKey="G"
        currentKeyTransposed="G"
        content="[G]Glória nas [C]alturas"
        semitones={0}
        sheetFontFamily="monospace"
        printFontSize={14}
        pdfFontSize={12}
        chordLineSpacingPx={0}
        editingCell={null}
        setEditingCell={setEditingCell}
        setEditingChordValue={setEditingChordValue}
        setSemitones={vi.fn()}
        setPrintFontSize={vi.fn()}
        handleChordLineSpacingChange={vi.fn().mockResolvedValue(undefined)}
        handleFontFamilyChange={vi.fn()}
        renderInlineEditor={() => null}
        isActive={true}
      />
    );

    openAa();
    const toggleBtn = screen.getByTestId('reader-piano-on-tap-toggle');
    expect(toggleBtn).toBeInTheDocument();
    expect(toggleBtn).toHaveAttribute('aria-checked', 'false');
    closeAa();

    // 1. With toggle OFF (default), clicking chord button opens inline editing
    const chordButtons = screen.getAllByRole('button', { name: /Editar acorde/i });
    fireEvent.click(chordButtons[0]);
    expect(setEditingCell).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    setEditingCell.mockClear();

    // Edit mode keeps natural targets, so neighbouring characters stay tappable
    expect(document.querySelectorAll('.chord-hit-target')).toHaveLength(0);

    // 2. Enable "Piano ao tocar" toggle
    openAa();
    fireEvent.click(screen.getByTestId('reader-piano-on-tap-toggle'));
    expect(screen.getByTestId('reader-piano-on-tap-toggle')).toHaveAttribute('aria-checked', 'true');
    closeAa();
    expect(document.querySelectorAll('.chord-hit-target')).toHaveLength(2);

    // aria-label updates to "Ver diagrama do acorde ..." when pianoOnTap is true
    const pianoChordButtons = screen.getAllByRole('button', { name: /Ver diagrama do acorde/i });
    expect(pianoChordButtons.length).toBeGreaterThan(0);

    // Clicking chord button now opens ChordPianoDiagram directly (no inline editing)
    pianoChordButtons[0].focus();
    fireEvent.click(pianoChordButtons[0]);
    expect(setEditingCell).not.toHaveBeenCalled();

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'G' })).toBeInTheDocument();
    expect(within(dialog).getByTestId('chord-piano-live-region')).toHaveTextContent('Acorde G');
    // The analysis key is the key on screen, with no selection needed.
    expect(within(dialog).getByTestId('harmony-key-picker-btn')).toHaveTextContent('Tom de análise: G');

    // Close dialog
    const closeBtn = within(dialog).getByTestId('chord-piano-close-btn');
    fireEvent.click(closeBtn);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['lyric line', '[C]Um [C/B]dois [Am]tres'],
    ['bar progression', '[ C | C/B | Am ]'],
  ])('reads a passing bass from the neighbouring chords of a %s', (_label, content) => {
    render(
      <SmartChordReader
        title="Passagem"
        selectedArtistName="Artista"
        originalKey="C"
        currentKeyTransposed="C"
        content={content}
        semitones={0}
        sheetFontFamily="monospace"
        printFontSize={14}
        pdfFontSize={12}
        chordLineSpacingPx={0}
        editingCell={null}
        setEditingCell={vi.fn()}
        setEditingChordValue={vi.fn()}
        setSemitones={vi.fn()}
        setPrintFontSize={vi.fn()}
        handleChordLineSpacingChange={vi.fn().mockResolvedValue(undefined)}
        handleFontFamilyChange={vi.fn()}
        renderInlineEditor={() => null}
        isActive={true}
      />
    );

    openAa();
    fireEvent.click(screen.getByTestId('reader-piano-on-tap-toggle'));
    fireEvent.click(screen.getByRole('button', { name: /Ver diagrama do acorde C\/B/ }));
    fireEvent.click(screen.getByTestId('harmony-key-picker-btn'));
    fireEvent.click(screen.getByTestId('harmony-key-option-C'));

    expect(screen.getByTestId('harmony-readings')).toHaveTextContent('I com baixo de passagem');
  });

  it('preserves offline reading for previously cached chords when navigator.onLine is false', async () => {
    const cachedChords = [
      {
        id: 'offline-1',
        userId: 'user-1',
        title: 'A Casa É Sua (Offline)',
        artistId: 'art-1',
        artistName: 'Casa Worship',
        originalKey: 'C',
        content: '[C]Essa casa é [G]sua casa',
        createdAt: '',
        updatedAt: '',
      },
    ];
    localStorage.setItem('louvaio_offline_smart_chords:user-1:min-1', JSON.stringify(cachedChords));
    getSmartChords.mockRejectedValue(new Error('Network offline'));

    const originalOnLine = Object.getOwnPropertyDescriptor(window.navigator, 'onLine');
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });

    try {
      render(<SmartChordsWorkspace ministryId="min-1" currentUserId="user-1" />);
      await waitFor(() => {
        expect(screen.getByText('A Casa É Sua (Offline)')).toBeInTheDocument();
      });
    } finally {
      if (originalOnLine) {
        Object.defineProperty(window.navigator, 'onLine', originalOnLine);
      } else {
        Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
      }
    }
  });
});
