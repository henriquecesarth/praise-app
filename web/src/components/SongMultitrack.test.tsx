import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MinistryAudioLibraryView from './MinistryAudioLibraryView';
import SongMultitrack, { type SongMultitrackProps } from './SongMultitrack';
import { encodeStereoPcm16Wav } from '../audio/separation/demucs-onnx-separator';

const audio = vi.hoisted(() => ({
  list: vi.fn(), reserve: vi.fn(), getUpload: vi.fn(), uploadDirectStem: vi.fn(), finalize: vi.fn(), getPlayback: vi.fn(),
  getSongLink: vi.fn(), setSongLink: vi.fn(), removeSongLink: vi.fn(),
}));
const songs = vi.hoisted(() => ({ getSongs: vi.fn(), getSongById: vi.fn() }));
vi.mock('../api', () => ({ api: { ministryAudio: audio, ...songs }, getFriendlyErrorMessage: (error: Error) => error.message }));

const recording = (id: string, title: string) => ({ id, title, artist: 'Coral', version: 'Ao vivo', status: 'published' as const, updatedAt: 100 });
const page = (...items: ReturnType<typeof recording>[]) => ({ items, nextCursor: null });
const props: SongMultitrackProps = {
  ministryId: 'min-a', userId: 'user', isAdmin: false, song: { id: 'song-1', title: 'Hino', artist: 'Coral' },
  version: { id: 'v-a', name: 'Congregação' }, multipleVersions: true, onOpen: vi.fn(),
};
const rehearse = () => screen.findByRole('button', { name: 'Ensaiar com multitrack' });
/** The version on screen and the whole song are separate questions. */
const answer = (own: ReturnType<typeof recording>[], whole: ReturnType<typeof recording>[] = []) =>
  audio.list.mockImplementation((_ministry: string, filters: { versionId?: string }) => Promise.resolve(page(...(filters.versionId ? own : whole))));

function wavFile(name: string) {
  const wav = encodeStereoPcm16Wav({ sampleRate: 8000, left: new Float32Array(10), right: new Float32Array(10) });
  const file = new File([wav as Uint8Array<ArrayBuffer>], name);
  Object.defineProperty(file, 'arrayBuffer', { value: async () => wav.slice().buffer });
  return file;
}

describe('Multitrack na tela da música', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    audio.list.mockResolvedValue(page());
    songs.getSongs.mockResolvedValue({ songs: [], totalCount: 0 });
  });

  it('shows nothing to a member when the song version has no multitrack', async () => {
    const { container } = render(<SongMultitrack {...props} />);
    await waitFor(() => expect(audio.list).toHaveBeenCalledWith('min-a', expect.objectContaining({ songId: 'song-1', versionId: 'v-a' }), expect.any(AbortSignal)));
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });

  it('opens the only multitrack directly', async () => {
    const onOpen = vi.fn();
    answer([], [recording('only', 'Única')]);
    render(<SongMultitrack {...props} onOpen={onOpen} />);
    fireEvent.click(await rehearse());
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'only' }));
    expect(screen.queryByRole('list', { name: 'Multitracks da música' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importar multitrack' })).not.toBeInTheDocument();
  });

  it('lists the version first and then the whole song, identified', async () => {
    answer([recording('z', 'Zimbro'), recording('b', 'Baile')], [recording('a', 'Abertura')]);
    render(<SongMultitrack {...props} />);
    fireEvent.click(await rehearse());
    const options = [...screen.getByRole('list', { name: 'Multitracks da música' }).querySelectorAll('button')];
    expect(options.map((button) => button.querySelector('span')!.textContent)).toEqual(['Baile', 'Zimbro', 'Abertura']);
    expect(options.map((button) => button.textContent!.includes('Música inteira'))).toEqual([false, false, true]);
    expect(audio.list.mock.calls.map((call) => call[1].versionId)).toEqual(['v-a', undefined]);
  });

  it('shows once a recording relinked between the two questions', async () => {
    answer([recording('a', 'Abertura')], [recording('a', 'Abertura'), recording('b', 'Baile')]);
    render(<SongMultitrack {...props} />);
    fireEvent.click(await rehearse());
    expect(screen.getByRole('list', { name: 'Multitracks da música' }).querySelectorAll('button')).toHaveLength(2);
  });

  it('lists several by title and remembers the last choice on this device, per version', async () => {
    const onOpen = vi.fn();
    audio.list.mockResolvedValueOnce({ items: [recording('z', 'Zimbro')], nextCursor: 'next' })
      .mockResolvedValueOnce(page(recording('a', 'Abertura'))).mockResolvedValue(page());
    const first = render(<SongMultitrack {...props} onOpen={onOpen} />);
    fireEvent.click(await rehearse());
    const options = () => screen.getByRole('list', { name: 'Multitracks da música' }).querySelectorAll('button');
    expect([...options()].map((button) => button.textContent)).toEqual([
      expect.stringContaining('Abertura'), expect.stringContaining('Zimbro'),
    ]);
    expect(screen.queryByText(/Última escolha/)).not.toBeInTheDocument();
    fireEvent.click(options()[1]!);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'z' }));
    first.unmount();

    answer([recording('z', 'Zimbro'), recording('a', 'Abertura')]);
    const second = render(<SongMultitrack {...props} />);
    fireEvent.click(await rehearse());
    expect(options()[1]).toHaveTextContent('Última escolha');
    expect(options()[1]).toHaveFocus();
    second.rerender(<SongMultitrack {...props} version={{ id: 'v-b', name: 'Outra' }} />);
    fireEvent.click(await rehearse());
    expect(screen.queryByText(/Última escolha/)).not.toBeInTheDocument();
  });

  it('never shows the answer of the previous version or ministry', async () => {
    let resolveOld!: (value: unknown) => void;
    audio.list.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }));
    const view = render(<SongMultitrack {...props} />);
    const oldSignal = audio.list.mock.calls[0][2] as AbortSignal;
    view.rerender(<SongMultitrack {...props} ministryId="min-b" version={{ id: 'v-b', name: 'Outra' }} />);
    expect(oldSignal.aborted).toBe(true);
    await act(async () => { resolveOld(page(recording('old', 'Antiga'))); });
    expect(screen.queryByRole('button', { name: 'Ensaiar com multitrack' })).not.toBeInTheDocument();
  });

  it('hides a loaded multitrack as soon as the version changes', async () => {
    answer([recording('only', 'Única')]);
    const view = render(<SongMultitrack {...props} />);
    await rehearse();
    audio.list.mockImplementationOnce(() => new Promise(() => {}));
    view.rerender(<SongMultitrack {...props} version={{ id: 'v-b', name: 'Outra' }} />);
    expect(screen.queryByRole('button', { name: 'Ensaiar com multitrack' })).not.toBeInTheDocument();
  });

  it('reloads the version on screen when an import ends after the version changed', async () => {
    let finishReserve!: (value: unknown) => void;
    audio.reserve.mockImplementation(() => new Promise((resolve) => { finishReserve = resolve; }));
    audio.list.mockImplementation((_ministry: string, filters: { versionId: string }) =>
      Promise.resolve(page(recording(filters.versionId, filters.versionId))));
    const view = render(<SongMultitrack {...props} isAdmin />);
    fireEvent.click(await screen.findByRole('button', { name: 'Importar multitrack' }));
    fireEvent.change(screen.getByTestId('audio-multitrack-files'), { target: { files: [wavFile('a-vocals.wav'), wavFile('b-drums.wav')] } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Confirmo a publicação destas faixas no ministério' }));
    fireEvent.submit(screen.getByRole('form', { name: 'Publicar multitrack' }));
    await waitFor(() => expect(audio.reserve).toHaveBeenCalled());
    view.rerender(<SongMultitrack {...props} isAdmin version={{ id: 'v-b', name: 'Outra' }} />);
    await rehearse();
    await act(async () => { finishReserve({ id: 'up', status: 'published', uploadedStemIds: [], expiresAt: 1 }); });
    expect(await screen.findByText('Multitrack publicada nesta música.')).toBeInTheDocument();
    expect(await rehearse()).toBeInTheDocument();
    expect(audio.list.mock.calls.slice(-2).map((call) => call[1].versionId)).toEqual(['v-b', undefined]);
  });

  it.each([
    ['only this version', undefined, { songId: 'song-1', versionId: 'v-a' }],
    ['the whole song', 'Música inteira (todas as versões)', { songId: 'song-1' }],
  ])('lets an admin import from the song, linked to %s', async (_label, choice, link) => {
    audio.reserve.mockResolvedValue({ id: 'up', status: 'published', uploadedStemIds: [], expiresAt: 1 });
    render(<SongMultitrack {...props} isAdmin />);
    fireEvent.click(await screen.findByRole('button', { name: 'Importar multitrack' }));
    expect(screen.getByRole('textbox', { name: 'Título' })).toHaveValue('Hino');
    expect(screen.getByRole('textbox', { name: 'Versão' })).toHaveValue('Congregação');
    if (choice) fireEvent.click(screen.getByRole('radio', { name: choice }));
    fireEvent.change(screen.getByTestId('audio-multitrack-files'), { target: { files: [wavFile('a-vocals.wav'), wavFile('b-drums.wav')] } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Confirmo a publicação destas faixas no ministério' }));
    fireEvent.submit(screen.getByRole('form', { name: 'Publicar multitrack' }));
    await waitFor(() => expect(audio.reserve).toHaveBeenCalled());
    const input = audio.reserve.mock.calls[0][1];
    expect({ songId: input.songId, ...(input.versionId ? { versionId: input.versionId } : {}) }).toEqual(link);
    expect(await screen.findByText('Multitrack publicada nesta música.')).toBeInTheDocument();
  });
});

describe('Vínculo pela Biblioteca', () => {
  const song = { id: 'song-1', title: 'Hino', artist: 'Coral', versions: [{ id: 'v-a', name: 'Congregação' }, { id: 'v-b', name: 'Coro' }] };
  const view = (isAdmin: boolean) => (
    <MinistryAudioLibraryView ministryId="min-a" ministryName="Ministério A" userId="user" isAdmin={isAdmin} onBack={() => {}} />
  );

  beforeEach(() => {
    vi.resetAllMocks();
    audio.list.mockResolvedValue(page(recording('rec', 'Gravação A')));
    audio.getSongLink.mockResolvedValue({ songId: null, versionId: null });
    audio.setSongLink.mockResolvedValue({ songId: 'song-1', versionId: 'v-b' });
    audio.removeSongLink.mockResolvedValue({ songId: null, versionId: null });
    songs.getSongs.mockResolvedValue({ songs: [song], totalCount: 1 });
    songs.getSongById.mockResolvedValue(song);
  });

  it('is offered to admins only', async () => {
    render(view(false));
    await screen.findByText('Gravação A');
    expect(screen.queryByRole('button', { name: 'Vincular a uma música' })).not.toBeInTheDocument();
  });

  it('links a recording to a song version and unlinks it', async () => {
    render(view(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Vincular a uma música' }));
    expect(await screen.findByText('Sem música vinculada.')).toBeInTheDocument();
    await screen.findByRole('option', { name: 'Hino · Coral' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Música' }), { target: { value: 'song-1' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Versão' }), { target: { value: 'v-b' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar vínculo' }));
    expect(await screen.findByText('Vinculada a Hino (Coro).')).toBeInTheDocument();
    expect(audio.setSongLink).toHaveBeenCalledWith('min-a', 'rec', { songId: 'song-1', versionId: 'v-b' }, expect.any(AbortSignal));
    fireEvent.click(screen.getByRole('button', { name: 'Desvincular' }));
    expect(await screen.findByText('Sem música vinculada.')).toBeInTheDocument();
    expect(audio.removeSongLink).toHaveBeenCalledWith('min-a', 'rec', expect.any(AbortSignal));
  });

  it('reads the current link again when a save that interrupted the first read fails', async () => {
    audio.getSongLink.mockImplementationOnce(() => new Promise(() => {})).mockResolvedValue({ songId: null, versionId: null });
    audio.setSongLink.mockRejectedValue(new Error('falhou'));
    render(view(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Vincular a uma música' }));
    await screen.findByRole('option', { name: 'Hino · Coral' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Música' }), { target: { value: 'song-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar vínculo' }));
    expect(await screen.findByText('Sem música vinculada.')).toBeInTheDocument();
    expect(audio.getSongLink).toHaveBeenCalledTimes(2);
  });

  it('names a deleted song and still lets the admin unlink', async () => {
    audio.getSongLink.mockResolvedValue({ songId: 'gone', versionId: null });
    songs.getSongById.mockRejectedValue(new Error('Música não encontrada.'));
    render(view(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Vincular a uma música' }));
    expect(await screen.findByText('Vinculada a música indisponível (todas as versões).')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Desvincular' }));
    expect(await screen.findByText('Sem música vinculada.')).toBeInTheDocument();
  });

  it('opens the mixer of the recording chosen on a song screen and names the way back', async () => {
    audio.getPlayback.mockImplementation(() => new Promise(() => {}));
    render(<MinistryAudioLibraryView ministryId="min-a" ministryName="Ministério A" userId="user" isAdmin={false}
      openRecording={recording('chosen', 'Escolhida')} backLabel="Voltar à música" onBack={() => {}} />);
    expect(await screen.findByRole('region', { name: 'Reprodução da gravação' })).toHaveTextContent('Escolhida');
    expect(audio.getPlayback).toHaveBeenCalledWith('min-a', 'chosen', expect.any(AbortSignal));
    expect(screen.getByRole('button', { name: 'Voltar à música' })).toBeInTheDocument();
  });
});
