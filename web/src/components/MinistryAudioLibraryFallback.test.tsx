import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MinistryAudioLibraryView from './MinistryAudioLibraryView';
import { StreamingMultitrackMixerController, type StreamingEngine } from '../audio/streaming/streaming-mixer-controller';
import type { MixerResume } from '../audio/separation/mixer-resume';

// The streaming player fails in the middle of the song: the other player takes over where the listener was.
const audio = vi.hoisted(() => ({ list: vi.fn(), getPlayback: vi.fn() }));
const players = vi.hoisted(() => ({
  fail: null as ((message: string) => void) | null,
  report: null as ((position: number) => void) | null,
  full: [] as unknown[],
}));

vi.mock('../api', () => ({ api: { ministryAudio: audio }, ApiError: class extends Error {}, getFriendlyErrorMessage: (error: Error) => error.message }));
vi.mock('../audio/streaming/support', () => ({ supportsStreamingMp3: async () => true }));
vi.mock('../audio/ministry-audio-files', () => ({
  prepareMinistryMixerTracks: () => ['t1', 't2'].map((id) => ({
    id, labelPtBr: id === 't1' ? 'Click' : 'Voz', sampleRate: 44100, totalFrames: 441_000, wavBytes: async () => new Uint8Array(0),
    mp3: { read: async () => new Uint8Array(1), frames: 441_216, sizeBytes: 1, sha256: 'a'.repeat(64), channels: 2 },
  })),
}));
vi.mock('./ministry-audio-mixer', () => ({
  createStreamingLibraryMixer: (onPlayerFailure: (resume: MixerResume) => void) => {
    let status: Parameters<StreamingEngine['listen']>[0] = () => {};
    let epoch = 0;
    const engine: StreamingEngine = {
      addTrack: async () => 441_000,
      send: (message) => {
        if (message.type !== 'seek') return;
        epoch = message.epoch;
        queueMicrotask(() => status({ type: 'status', epoch, position: message.position, playing: false, buffering: false, primed: true, ended: false }));
      },
      listen: (onStatus, onError) => {
        status = onStatus;
        players.fail = onError;
        players.report = (position) => status({ type: 'status', epoch, position, playing: true, buffering: false, primed: false, ended: false });
      },
      resume: async () => {},
      close: () => {},
    };
    return new StreamingMultitrackMixerController(async () => engine, 1000, onPlayerFailure);
  },
  createLibraryMixer: () => {
    // The surface of the full-decode player; its audio is covered by its own tests.
    const calls: unknown[] = players.full;
    const mixer = new StreamingMultitrackMixerController(async () => ({
      addTrack: async () => 441_000,
      send: (message) => { calls.push(message); if (message.type === 'seek') queueMicrotask(() => report(message.epoch, message.position)); },
      listen: (onStatus) => { report = (e, position) => onStatus({ type: 'status', epoch: e, position, playing: false, buffering: false, primed: true, ended: false }); },
      resume: async () => {},
      close: () => {},
    }));
    let report: (epoch: number, position: number) => void = () => {};
    return mixer;
  },
}));

const recording = { id: 'take-one', title: 'Gravação A', artist: 'Coral', version: 'Ao vivo', status: 'published', updatedAt: 100 };
const state = () => screen.getByTestId('m22b-mixer-status').getAttribute('data-state');

describe('Biblioteca Ministerial: queda para o player compatível', () => {
  beforeEach(() => {
    players.full.length = 0;
    audio.list.mockResolvedValue({ items: [recording], nextCursor: null });
    audio.getPlayback.mockResolvedValue({ transfer: 'direct', expiresAt: 1, tracks: [], manifest: { recordingId: recording.id, model: { id: 'm', version: '1' }, stems: [] } });
  });

  async function openAndPlay() {
    render(<MinistryAudioLibraryView ministryId="min-a" ministryName="A" userId="user" isAdmin={false} onBack={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir mixer' }));
    await waitFor(() => expect(state()).toBe('ready'));
    expect(screen.queryByTestId('ministry-audio-fallback-notice')).not.toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByTestId('m22b-mixer-play')); });
    act(() => players.report!(132_300));
  }

  it('warns discreetly and continues from the position, playing, with the same mix', async () => {
    await openAndPlay();
    await act(async () => { players.fail!('A decodificação de áudio parou de responder.'); });
    expect(await screen.findByTestId('ministry-audio-fallback-notice')).toHaveTextContent('player compatível');
    await waitFor(() => expect(state()).toBe('playing'));
    expect(screen.getByTestId('m22b-mixer-position')).toHaveTextContent('frame 132300/');
    expect(players.full).toContainEqual(expect.objectContaining({ type: 'seek', position: 132_300 }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(audio.getPlayback).toHaveBeenCalledTimes(2);
  });

  it('starts from the beginning again once the listener closes the recording', async () => {
    await openAndPlay();
    await act(async () => { players.fail!('falhou'); });
    await waitFor(() => expect(state()).toBe('playing'));
    fireEvent.click(screen.getByRole('button', { name: 'Fechar mixer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Abrir mixer' }));
    await waitFor(() => expect(state()).toBe('ready'));
    expect(screen.getByTestId('m22b-mixer-position')).toHaveTextContent('frame 0/');
    expect(screen.getByTestId('ministry-audio-fallback-notice')).toBeInTheDocument();
  });
});
