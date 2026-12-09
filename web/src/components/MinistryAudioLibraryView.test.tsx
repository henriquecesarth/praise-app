import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MinistryAudioLibraryView from './MinistryAudioLibraryView';
import { encodeStereoPcm16Wav } from '../audio/separation/demucs-onnx-separator';

const audio = vi.hoisted(() => ({
  list: vi.fn(), reserve: vi.fn(), getUpload: vi.fn(), uploadDirectStem: vi.fn(), finalize: vi.fn(), getPlayback: vi.fn(),
}));
vi.mock('../api', () => ({ api: { ministryAudio: audio }, getFriendlyErrorMessage: (error: Error) => error.message }));

const recording = { id: 'take-one', title: 'Gravação A', artist: 'Coral', version: 'Ao vivo', status: 'published', updatedAt: 100 };
const reserved = { id: recording.id, status: 'uploading', expiresAt: 100, uploadedStemIds: [], transfer: 'direct' };
const renderAdmin = () => render(<MinistryAudioLibraryView ministryId="min-a" ministryName="Ministério A" userId="user" isAdmin onBack={() => {}} />);

function wavFile(name: string, frames = 10, sampleRate = 8000) {
  const wav = encodeStereoPcm16Wav({ sampleRate, left: new Float32Array(frames), right: new Float32Array(frames) });
  const file = new File([wav as Uint8Array<ArrayBuffer>], name);
  Object.defineProperty(file, 'arrayBuffer', { value: async () => wav.slice().buffer });
  return file;
}

function completePublicationForm(files = [wavFile('Hino-vocals-G-120bpm.wav'), wavFile('Hino-drums-G-120bpm.wav'), wavFile('Hino-metronome-G-120bpm.wav')]) {
  fireEvent.click(screen.getByRole('button', { name: 'Nova gravação' }));
  for (const [name, value] of [['Título', 'Gravação A'], ['Artista', 'Coral'], ['Versão', 'Ao vivo']]) {
    fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
  }
  fireEvent.change(screen.getByTestId('audio-multitrack-files'), { target: { files } });
  const publish = screen.getByRole('button', { name: 'Publicar para o ministério' });
  expect(publish).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Confirmo a publicação destas faixas no ministério' }));
  expect(publish).toBeEnabled();
  // JSDOM has no native file picker, so the injected files do not satisfy its native validation.
  fireEvent.submit(screen.getByRole('form', { name: 'Publicar multitrack' }));
}

describe('Biblioteca Ministerial', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
    audio.list.mockResolvedValue({ items: [], nextCursor: null });
  });

  it('shows listing and playback for members, with publishing and management restricted in the interface', async () => {
    audio.list.mockResolvedValueOnce({ items: [recording], nextCursor: null });
    render(<MinistryAudioLibraryView ministryId="min-a" ministryName="Ministério A" userId="user" isAdmin={false} onBack={() => {}} />);
    expect(await screen.findByText('Gravação A')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir mixer' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nova gravação' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar metadados' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Arquivar gravação' })).not.toBeInTheDocument();
  });

  it('aborts old scope reads and playback and ignores late results', async () => {
    audio.list.mockResolvedValueOnce({ items: [recording], nextCursor: 'next' });
    let resolveList!: (value: unknown) => void;
    let resolvePlayback!: (value: unknown) => void;
    audio.list.mockImplementationOnce(() => new Promise((resolve) => { resolveList = resolve; }));
    audio.getPlayback.mockImplementationOnce(() => new Promise((resolve) => { resolvePlayback = resolve; }));
    const { rerender } = render(<MinistryAudioLibraryView key="A" ministryId="min-a" ministryName="Ministério A" userId="user" isAdmin onBack={() => {}} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Abrir mixer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    const listSignal = audio.list.mock.calls[1][2] as AbortSignal;
    const playbackSignal = audio.getPlayback.mock.calls[0][2] as AbortSignal;

    rerender(<MinistryAudioLibraryView key="B" ministryId="min-b" ministryName="Ministério B" userId="user" isAdmin onBack={() => {}} />);
    expect(listSignal.aborted).toBe(true);
    expect(playbackSignal.aborted).toBe(true);
    await act(async () => {
      resolveList({ items: [{ ...recording, title: 'Resposta antiga' }], nextCursor: null });
      resolvePlayback({});
    });
    expect(screen.queryByText('Resposta antiga')).not.toBeInTheDocument();
    expect(screen.queryByText('Gravação A')).not.toBeInTheDocument();
  });

  it('requires confirmation and resumes only missing tracks after an interrupted upload', async () => {
    audio.reserve.mockResolvedValueOnce(reserved);
    audio.uploadDirectStem.mockResolvedValueOnce({ ...reserved, uploadedStemIds: ['t1'] }).mockRejectedValueOnce(new Error('Conexão interrompida'));
    audio.getUpload.mockResolvedValueOnce({ ...reserved, uploadedStemIds: ['t1', 't2'] });
    audio.uploadDirectStem.mockResolvedValue({ ...reserved, uploadedStemIds: ['t1', 't2', 't3'] });
    audio.finalize.mockResolvedValueOnce(recording);
    renderAdmin();
    completePublicationForm();

    expect(await screen.findByText('Conexão interrompida')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retomar publicação' }));
    await waitFor(() => expect(audio.finalize).toHaveBeenCalledTimes(1));
    expect(audio.reserve).toHaveBeenCalledTimes(1);
    expect(audio.reserve.mock.calls[0][1]).toMatchObject({
      schemaVersion: 3, confirmed: true,
      // Sorted by file name, with the names suggested from the exported files.
      stems: [
        { id: 't1', name: 'Bateria', codec: 'pcm_s16le', sampleRate: 8000, frames: 10, sizeBytes: 84, dataOffset: 44 },
        { id: 't2', name: 'Click' },
        { id: 't3', name: 'Voz' },
      ],
    });
    expect(audio.reserve.mock.calls[0][1]).not.toHaveProperty('model');
    expect(audio.uploadDirectStem.mock.calls.map((call) => call[2])).toEqual(['t1', 't2', 't3']);
  });

  it('refuses tracks that would not play together before anything is written', async () => {
    renderAdmin();
    completePublicationForm([wavFile('a-vocals.wav', 8000), wavFile('b-drums.wav', 8000 + 1601)]);
    expect(await screen.findByRole('alert')).toHaveTextContent('As durações não batem: “Voz” tem 1,00 s e “Bateria” tem 1,20 s');
    expect(audio.reserve).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remover faixa 2' }));
    fireEvent.change(screen.getByTestId('audio-multitrack-files'), { target: { files: [wavFile('b-drums.wav', 8000, 16000)] } });
    fireEvent.submit(screen.getByRole('form', { name: 'Publicar multitrack' }));
    expect(await screen.findByText(/a taxa de amostragem é 16000 Hz/)).toBeInTheDocument();
    expect(audio.reserve).not.toHaveBeenCalled();
  });

  const trackNames = () => screen.getAllByTestId(/^audio-track-name-/).map((input) => (input as HTMLInputElement).value);
  const addTracks = async (files: File[]) => {
    renderAdmin();
    await screen.findByRole('search');
    fireEvent.click(screen.getByRole('button', { name: 'Nova gravação' }));
    fireEvent.change(screen.getByTestId('audio-multitrack-files'), { target: { files } });
  };

  const dropZone = () => screen.getByTestId('audio-multitrack-dropzone');
  const dropOnZone = (files: File[]) => fireEvent.drop(dropZone(), { dataTransfer: { files, types: ['Files'] } });

  it('accepts several dropped files, ignores what is not MP3 or WAV and refuses a drop with nothing usable', async () => {
    await addTracks([]);
    dropOnZone([wavFile('b-drums.wav'), wavFile('a-vocals.wav'), new File(['x'], 'capa.png')]);
    expect(trackNames()).toEqual(['Voz', 'Bateria']);
    expect(screen.getByRole('alert')).toHaveTextContent('Arquivos que não são MP3 ou WAV foram ignorados.');
    dropOnZone([new File(['x'], 'nota.txt')]);
    expect(screen.getByRole('alert')).toHaveTextContent('Solte apenas arquivos MP3 ou WAV.');
    expect(trackNames()).toEqual(['Voz', 'Bateria']);
  });

  it('highlights the drop target only while files are dragged over it', async () => {
    await addTracks([]);
    fireEvent.dragOver(dropZone(), { dataTransfer: { types: ['Files'] } });
    expect(dropZone()).toHaveClass('lv-import__add--over');
    fireEvent.dragLeave(dropZone());
    expect(dropZone()).not.toHaveClass('lv-import__add--over');
  });

  it('shows each track status while sending, warns before leaving the page and stops warning afterwards', async () => {
    let finishSecond!: (value: unknown) => void;
    audio.reserve.mockResolvedValueOnce(reserved);
    audio.uploadDirectStem
      .mockResolvedValueOnce({ ...reserved, uploadedStemIds: ['t1'] })
      .mockImplementationOnce(() => new Promise((resolve) => { finishSecond = resolve; }));
    audio.finalize.mockResolvedValueOnce(recording);
    renderAdmin();
    completePublicationForm([wavFile('a-vocals.wav'), wavFile('b-drums.wav'), wavFile('c-bass.wav')]);

    const sends = await screen.findByTestId('audio-multitrack-sends');
    await waitFor(() => expect([...sends.querySelectorAll('li')].map((li) => li.getAttribute('data-status'))).toEqual(['done', 'sending', 'pending']));
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    // A file dropped mid-upload is claimed (the browser must not open it over the page) and ignored.
    expect(fireEvent.drop(dropZone(), { dataTransfer: { files: [wavFile('d-extra.wav')], types: ['Files'] } })).toBe(false);
    expect(trackNames()).toEqual(['Voz', 'Bateria', 'Baixo']);

    audio.uploadDirectStem.mockResolvedValueOnce({ ...reserved, uploadedStemIds: ['t1', 't2', 't3'] });
    await act(async () => { finishSecond({ ...reserved, uploadedStemIds: ['t1', 't2'] }); });
    await waitFor(() => expect(audio.finalize).toHaveBeenCalledTimes(1));
    const after = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it('marks the failing track and puts the cancelled one back to waiting', async () => {
    audio.reserve.mockResolvedValueOnce(reserved);
    audio.uploadDirectStem.mockResolvedValueOnce({ ...reserved, uploadedStemIds: ['t1'] }).mockRejectedValueOnce(new Error('Conexão interrompida'));
    renderAdmin();
    completePublicationForm();
    expect(await screen.findByText('Conexão interrompida')).toBeInTheDocument();
    const statuses = [...screen.getByTestId('audio-multitrack-sends').querySelectorAll('li')].map((li) => li.getAttribute('data-status'));
    expect(statuses).toEqual(['done', 'failed', 'pending']);
  });

  it('reorders tracks by dragging, in the same way as Subir and Descer', async () => {
    await addTracks([wavFile('a-vocals.wav'), wavFile('b-drums.wav'), wavFile('c-bass.wav')]);
    expect(trackNames()).toEqual(['Voz', 'Bateria', 'Baixo']);

    const items = () => screen.getByRole('list', { name: 'Faixas da gravação' }).querySelectorAll('li');
    fireEvent.dragStart(screen.getByTestId('audio-track-handle-2'));
    fireEvent.dragOver(items()[0]!);
    fireEvent.drop(items()[0]!);
    expect(trackNames()).toEqual(['Baixo', 'Voz', 'Bateria']);

    fireEvent.click(screen.getByRole('button', { name: 'Descer faixa 1' }));
    expect(trackNames()).toEqual(['Voz', 'Baixo', 'Bateria']);
  });

  it('publishes the files in the order chosen on screen and locks the order afterwards', async () => {
    audio.reserve.mockResolvedValueOnce(reserved);
    audio.uploadDirectStem.mockRejectedValueOnce(new Error('Conexão interrompida'));
    const files = [wavFile('a-vocals.wav', 10), wavFile('b-drums.wav', 12)];
    await addTracks(files);
    fireEvent.change(screen.getByRole('textbox', { name: 'Título' }), { target: { value: 'Gravação A' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Versão' }), { target: { value: 'Ao vivo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Descer faixa 1' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Confirmo a publicação destas faixas no ministério' }));
    fireEvent.submit(screen.getByRole('form', { name: 'Publicar multitrack' }));

    expect(await screen.findByText('Conexão interrompida')).toBeInTheDocument();
    expect(audio.reserve.mock.calls[0][1].stems).toMatchObject([{ id: 't1', name: 'Bateria', frames: 12 }, { id: 't2', name: 'Voz', frames: 10 }]);
    expect(audio.uploadDirectStem.mock.calls[0]![3]).toBe(files[1]);

    expect(screen.getByTestId('audio-track-handle-0')).toHaveAttribute('draggable', 'false');
    const items = screen.getByRole('list', { name: 'Faixas da gravação' }).querySelectorAll('li');
    fireEvent.dragStart(screen.getByTestId('audio-track-handle-1'));
    fireEvent.drop(items[0]!);
    expect(trackNames()).toEqual(['Bateria', 'Voz']);
    expect(screen.getByRole('button', { name: 'Descer faixa 1' })).toBeDisabled();
  });

  it('summarizes format, duration and size only when the tracks would play together', async () => {
    await addTracks([wavFile('a-vocals.wav', 8000 * 65), wavFile('b-drums.wav', 8000 * 65)]);
    expect(await screen.findByTestId('audio-multitrack-summary')).toHaveTextContent('2 faixas WAV · 1:05 · mesma duração');
    expect(screen.getByTestId('audio-multitrack-summary')).toHaveTextContent('MiB');

    fireEvent.change(screen.getByTestId('audio-multitrack-files'), { target: { files: [wavFile('c-bass.wav', 8000)] } });
    await waitFor(() => expect(screen.queryByTestId('audio-multitrack-summary')).not.toBeInTheDocument());
  });

  it('does not offer the discontinued browser separation', async () => {
    renderAdmin();
    await screen.findByRole('search');
    expect(screen.queryByRole('button', { name: 'Separar uma música localmente' })).not.toBeInTheDocument();
  });

  it('preserves only the recovery key across reload and cancels the old transfer', async () => {
    audio.reserve.mockResolvedValueOnce(reserved).mockResolvedValueOnce({ ...reserved, uploadedStemIds: ['t1'] });
    let resolveOldUpload!: (value: unknown) => void;
    audio.uploadDirectStem.mockImplementationOnce(() => new Promise((resolve) => { resolveOldUpload = resolve; }));
    audio.uploadDirectStem.mockResolvedValue({ ...reserved, uploadedStemIds: ['t1'] });
    audio.finalize.mockResolvedValueOnce(recording);
    const initial = renderAdmin();
    completePublicationForm();
    await waitFor(() => expect(audio.uploadDirectStem).toHaveBeenCalledTimes(1));

    const uploadSignal = audio.uploadDirectStem.mock.calls[0][4] as AbortSignal;
    const initialKey = audio.reserve.mock.calls[0][1].idempotencyKey;
    expect(sessionStorage.getItem('louvaio:ministry-audio:user:min-a')).toMatch(new RegExp(`^[a-f0-9]{64}:${initialKey}$`));
    initial.unmount();
    expect(uploadSignal.aborted).toBe(true);
    await act(async () => resolveOldUpload({ ...reserved, uploadedStemIds: ['t1'] }));
    expect(audio.uploadDirectStem).toHaveBeenCalledTimes(1);
    expect(audio.finalize).not.toHaveBeenCalled();

    renderAdmin();
    completePublicationForm();
    await waitFor(() => expect(screen.getByText('Gravação publicada.')).toBeInTheDocument());
    expect(audio.reserve.mock.calls[1][1].idempotencyKey).toBe(initialKey);
    expect(audio.uploadDirectStem.mock.calls.map((call) => call[2])).toEqual(['t1', 't2', 't3']);
    expect(sessionStorage.getItem('louvaio:ministry-audio:user:min-a')).toBeNull();
  });
});
