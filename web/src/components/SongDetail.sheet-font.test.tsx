import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SongDetail } from './SongDetail';
import { SmartChordEditor } from './smart-chords/SmartChordEditor';
import { api } from '../api';
import type { SmartChord, Song } from '../types';

vi.mock('../api', () => ({
  api: {
    getMe: vi.fn(),
    updateUserPreferences: vi.fn(),
    getMySmartChordsForSong: vi.fn(),
    getSmartChords: vi.fn(),
    setSmartChordRepertoireLink: vi.fn(),
    removeSmartChordRepertoireLink: vi.fn(),
    getMyPendingSmartChordsForSong: vi.fn(),
  },
}));

const song: Song = {
  id: 'song-font', ministryId: 'min-1', title: 'Manhã de Graça', artist: 'Coletivo Água Viva',
  originalKey: 'G', bpm: 72, duration: '00:04:35',
  versions: [{ id: 'v1', name: 'Original', key: 'G', bpm: 72, duration: '00:04:35', classificationIds: [], links: [] }],
};

const chord: SmartChord = {
  id: 'chord-font', userId: 'user-1', artistId: 'a', songId: 'song-font', title: 'Cifra', originalKey: 'G',
  content: '[Verso]\n[G]Manhã de [D/F#]graça\n| G | C |', createdAt: '2026-11-09', updatedAt: '2026-11-09',
};

function renderSong(chordFontFamily: string) {
  return render(<SongDetail song={song} ministryId="min-1" classifications={[]} onBack={vi.fn()} chordFontFamily={chordFontFamily} />);
}

describe('song page chord sheet typography', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('praise_auth_token', 'token-user-1');
    vi.clearAllMocks();
    vi.mocked(api.getMe).mockResolvedValue({ id: 'user-1', preferences: {} } as any);
    vi.mocked(api.getMySmartChordsForSong).mockResolvedValue([chord]);
    vi.mocked(api.getMyPendingSmartChordsForSong).mockResolvedValue([]);
    vi.mocked(api.getSmartChords).mockResolvedValue([]);
  });
  afterEach(cleanup);

  it('draws the default monospace preference in JetBrains Mono without saving anything', async () => {
    renderSong('monospace');
    const sheet = await screen.findByTestId('song-detail-chord-sheet');
    expect(sheet.style.fontFamily).toBe('"JetBrains Mono", monospace, "Courier New", Courier');
    expect(api.updateUserPreferences).not.toHaveBeenCalled();
  });

  it('keeps a chosen font', async () => {
    renderSong('Georgia');
    const sheet = await screen.findByTestId('song-detail-chord-sheet');
    expect(sheet.style.fontFamily).toBe('Georgia, serif');
    expect(sheet.innerHTML).not.toContain('JetBrains');
    expect(api.updateUserPreferences).not.toHaveBeenCalled();
  });

  it('shows BPM and short duration in the header and the section name as a label', async () => {
    renderSong('monospace');
    const sheet = await screen.findByTestId('song-detail-chord-sheet');
    expect(screen.getByTestId('song-detail-header-bpm')).toHaveTextContent('72 BPM');
    expect(screen.getByTestId('song-detail-header-duration')).toHaveTextContent(/^4:35$/);
    await waitFor(() => expect(sheet.querySelector('[data-section-label]')).toHaveTextContent(/^Verso$/));
    expect(sheet).not.toHaveTextContent('[Verso]');
  });
});

describe('raw chord editor typography', () => {
  it('stays monospaced: it never takes the sheet font preference', () => {
    const noop = vi.fn();
    render(
      <SmartChordEditor
        title="Cifra" artistName="" originalKey="G" songId="" songVersionId="" newSongTitle="" content="[G]Graça"
        autoCreateSong={false} repertoireSongs={[]} relationsLoading={false} linkLoading={false}
        handleTitleChange={noop} setArtistName={noop} setOriginalKey={noop} setSongId={noop} setSongVersionId={noop}
        handleNewSongTitleChange={noop} setContent={noop} setAutoCreateSong={noop}
        initialMode="text"
      />,
    );
    expect(screen.getByRole('textbox', { name: 'Conteúdo bracket da cifra' }).style.fontFamily).toBe('var(--font-mono, monospace)');
    cleanup();
  });
});
