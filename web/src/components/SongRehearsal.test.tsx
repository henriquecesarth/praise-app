import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SongRehearsal from './SongRehearsal';
import { MinistryPlaybackSession } from '../audio/ministry-playback-session';
import { prepareMinistryPlayback } from '../audio/ministry-playback';
import type { StreamingEngine } from '../audio/streaming/streaming-mixer-controller';
import type { MixerResume } from '../audio/separation/mixer-resume';

const audio = vi.hoisted(() => ({ list: vi.fn(), getPlayback: vi.fn(), downloadDirectStem: vi.fn() }));
const players = vi.hoisted(() => ({
  fail: null as ((message: string) => void) | null,
  report: null as ((position: number) => void) | null,
  closed: 0,
  created: [] as string[],
  fullMessages: [] as unknown[],
  loaders: [] as (() => Promise<unknown>)[],
}));

vi.mock('../api', () => {
  class ApiError extends Error { constructor(public statusCode: number) { super('recusado'); } }
  return { api: { ministryAudio: audio }, ApiError, getFriendlyErrorMessage: (error: Error) => error.message };
});
vi.mock('../audio/streaming/support', () => ({ supportsStreamingMp3: async () => true }));
vi.mock('../audio/ministry-audio-files', () => ({
  prepareMinistryMixerTracks: (_id: string, _response: unknown, load: (stem: unknown, track: unknown) => Promise<unknown>) => {
    players.loaders.push(() => load({ id: 't1', codec: 'mp3_cbr256', sizeBytes: 1 }, {}));
    return ['t1', 't2'].map((id) => ({
      id, labelPtBr: id === 't1' ? 'Click' : 'Voz', sampleRate: 44100, totalFrames: 4_410_000, wavBytes: async () => new Uint8Array(0),
      mp3: { read: async () => new Uint8Array(1), frames: 4_410_216, sizeBytes: 1, sha256: 'a'.repeat(64), channels: 2 },
    }));
  },
}));
vi.mock('./ministry-audio-mixer', async () => {
  const { StreamingMultitrackMixerController: Controller } = await import('../audio/streaming/streaming-mixer-controller');
  function mixer(kind: 'fast' | 'full', onFailure?: (resume: MixerResume) => void) {
    players.created.push(kind);
    let status: Parameters<StreamingEngine['listen']>[0] = () => {};
    let epoch = 0;
    const engine: StreamingEngine = {
      addTrack: async () => 4_410_000,
      send: (message) => {
        if (kind === 'full') players.fullMessages.push(message);
        if (message.type !== 'seek') return;
        epoch = message.epoch;
        queueMicrotask(() => status({ type: 'status', epoch, position: message.position, playing: false, buffering: false, primed: true, ended: false }));
      },
      listen: (onStatus, onError) => {
        status = onStatus;
        if (kind === 'fast') players.fail = onError;
        players.report = (position) => status({ type: 'status', epoch, position, playing: true, buffering: false, primed: false, ended: false });
      },
      resume: async () => {},
      close: () => { players.closed += 1; },
    };
    return new Controller(async () => engine, 1000, onFailure);
  }
  return {
    createStreamingLibraryMixer: (onFailure: (resume: MixerResume) => void) => mixer('fast', onFailure),
    createLibraryMixer: () => mixer('full'),
  };
});

const recording = (id: string, title: string) => ({ id, title, artist: 'Coral', version: 'Ao vivo', status: 'published' as const, updatedAt: 100 });
const grant = (id: string) => ({ transfer: 'direct', expiresAt: 1, tracks: [{ id: 't1', url: 'u', headers: {} }], manifest: { recordingId: id, model: { id: 'm', version: '1' }, stems: [] } });
const props = {
  ministryId: 'min-a', userId: 'user', isAdmin: false, song: { id: 'song-1', title: 'Hino', artist: 'Coral' },
  version: { id: 'v-a', name: 'Congregação' }, multipleVersions: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  Object.assign(players, { fail: null, report: null, closed: 0, created: [], fullMessages: [], loaders: [] });
  audio.list.mockImplementation((_ministry: string, filters: { versionId?: string }) =>
    Promise.resolve({ items: filters.versionId ? [recording('take-one', 'Gravação A')] : [], nextCursor: null }));
  audio.getPlayback.mockImplementation((_ministry: string, id: string) => Promise.resolve(grant(id)));
});
afterEach(() => { vi.unstubAllGlobals(); });

async function openSheet() {
  const view = render(<SongRehearsal {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Ensaiar com multitrack' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tocar' })).toBeEnabled());
  return view;
}

async function play() {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Tocar' })); });
  act(() => players.report!(441_000));
}

describe('Folha de ensaio', () => {
  it('keeps playing through the sheet, the minimal bar and full screen', async () => {
    await openSheet();
    expect(audio.getPlayback).toHaveBeenCalledWith('min-a', 'take-one', expect.any(AbortSignal));
    await play();
    fireEvent.click(screen.getByRole('button', { name: 'Mudo Click' }));
    expect(screen.getByRole('button', { name: 'Mudo Click' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Minimizar e voltar para a cifra' }));
    expect(screen.queryByTestId('rehearsal-sheet')).not.toBeInTheDocument();
    expect(screen.getByTestId('rehearsal-mini')).toHaveTextContent('2 faixas · click sem som');
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Faixas ↑' }));
    fireEvent.click(within(screen.getByTestId('rehearsal-sheet')).getByRole('button', { name: 'Tela cheia' }));
    expect(screen.getByTestId('rehearsal-full')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar para a cifra' }));
    expect(screen.getByTestId('rehearsal-sheet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument();
    expect(players.closed).toBe(0);
    expect(players.created).toEqual(['fast']);
    expect(audio.getPlayback).toHaveBeenCalledTimes(1);
  });

  it.each(['version', 'unmount', 'end'])('ends the playback on %s', async (way) => {
    const view = await openSheet();
    await play();
    const signal = audio.getPlayback.mock.calls[0]![2] as AbortSignal;
    if (way === 'version') await act(async () => { view.rerender(<SongRehearsal {...props} version={{ id: 'v-b', name: 'Coro' }} />); });
    if (way === 'unmount') view.unmount();
    if (way === 'end') fireEvent.click(screen.getByRole('button', { name: 'Encerrar ensaio' }));
    expect(players.closed).toBe(1);
    expect(signal.aborted).toBe(true);
    expect(screen.queryByTestId('rehearsal-sheet')).not.toBeInTheDocument();
  });

  it('shows tracks beside the chord sheet on wide screens', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    await openSheet();
    expect(screen.getByTestId('rehearsal-desktop')).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Volume geral' })).toBeInTheDocument();
    expect(screen.queryByTestId('rehearsal-sheet')).not.toBeInTheDocument();
  });
});

describe('Sessão de reprodução', () => {
  it('continues from the position on the full-decode player when the fast one fails', async () => {
    const session = new MinistryPlaybackSession('min-a');
    await act(() => session.open(recording('take-one', 'Gravação A')));
    await act(async () => { session.play(); });
    act(() => players.report!(1_323_000));
    await act(async () => { players.fail!('A decodificação parou.'); });
    await waitFor(() => expect(session.getSnapshot().mixer?.state).toBe('playing'));
    expect(players.created).toEqual(['fast', 'full']);
    expect(session.getSnapshot()).toMatchObject({ status: 'ready', fallback: true, mixer: { currentFrame: 1_323_000 } });
    expect(players.fullMessages).toContainEqual(expect.objectContaining({ type: 'seek', position: 1_323_000 }));
    session.toggleStemMute('t1');
    expect(session.getSnapshot().mixer?.orderedStems[0]?.muted).toBe(true);
    session.close();
    expect(session.getSnapshot().status).toBe('idle');
  });

  it('drops the late answer of a recording that was replaced', async () => {
    let late!: (value: unknown) => void;
    audio.getPlayback.mockImplementationOnce(() => new Promise((resolve) => { late = resolve; }));
    const session = new MinistryPlaybackSession('min-a');
    const first = session.open(recording('old', 'Antiga'));
    await session.open(recording('new', 'Nova'));
    await act(async () => { late(grant('old')); await first; });
    expect(session.getSnapshot().recording?.id).toBe('new');
    expect(players.created).toEqual(['fast']);
    session.close();
  });

  it('renews a refused download a bounded number of times', async () => {
    const { ApiError } = await import('../api');
    audio.downloadDirectStem.mockRejectedValue(new (ApiError as unknown as new (status: number) => Error)(403));
    await prepareMinistryPlayback('min-a', { id: 'take-one' }, new AbortController().signal, true);
    for (let attempt = 0; attempt < 6; attempt += 1) await expect(players.loaders[0]!()).rejects.toThrow('recusado');
    await expect(players.loaders[0]!()).rejects.toThrow('Autorização de reprodução inválida.');
    expect(audio.getPlayback).toHaveBeenCalledTimes(7);
  });
});
