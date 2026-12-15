import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { buildExerciseTimeline, progressionSeconds, VocalExercisePlayer } from './VocalExercisePlayer';

// The player loads the profile and the custom exercises on mount. Left to the real network, that work
// could end after the test environment was gone (GAP-023).
const show = async () => {
  render(<MemoryRouter><VocalExercisePlayer /></MemoryRouter>);
  await waitFor(() => expect(api.getCustomVocalExercises).toHaveBeenCalled());
};

describe('Aquecimento vocal card', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getMe').mockResolvedValue(null as never);
    vi.spyOn(api, 'getCustomVocalExercises').mockResolvedValue([]);
  });

  afterEach(() => vi.restoreAllMocks());

  it('shows the keyboard by default', async () => {
    await show();
    expect(screen.getByRole('button', { name: /Ocultar teclado/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('goes up to 300 BPM', async () => {
    await show();
    expect(screen.getByRole('slider', { name: 'Andamento BPM' })).toHaveAttribute('max', '300');
    expect(buildExerciseTimeline([60], [1], 300, 0, 0)[0].durationSeconds).toBeCloseTo(0.164);
    expect(() => buildExerciseTimeline([60], [1], 301, 0, 0)).toThrow(RangeError);
  });

  it('asks for nothing more after leaving while the profile still loads', async () => {
    let answer: (user: never) => void = () => {};
    vi.mocked(api.getMe).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const view = render(<MemoryRouter><VocalExercisePlayer /></MemoryRouter>);
    view.unmount();
    answer(null as never);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.getCustomVocalExercises).not.toHaveBeenCalled();
  });

  it('estimates the progression with one beat of breath between phrases', () => {
    expect(progressionSeconds([1, 1, 2], 3, 60)).toBe(14);
    expect(progressionSeconds([1], 0, 60)).toBe(0);
  });
});
