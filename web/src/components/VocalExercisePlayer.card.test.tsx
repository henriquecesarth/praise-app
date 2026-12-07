import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { buildExerciseTimeline, progressionSeconds, VocalExercisePlayer } from './VocalExercisePlayer';

describe('Aquecimento vocal card', () => {
  it('shows the keyboard by default', () => {
    render(<MemoryRouter><VocalExercisePlayer /></MemoryRouter>);
    expect(screen.getByRole('button', { name: /Ocultar teclado/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('goes up to 300 BPM', () => {
    render(<MemoryRouter><VocalExercisePlayer /></MemoryRouter>);
    expect(screen.getByRole('slider', { name: 'Andamento BPM' })).toHaveAttribute('max', '300');
    expect(buildExerciseTimeline([60], [1], 300, 0, 0)[0].durationSeconds).toBeCloseTo(0.164);
    expect(() => buildExerciseTimeline([60], [1], 301, 0, 0)).toThrow(RangeError);
  });

  it('estimates the progression with one beat of breath between phrases', () => {
    expect(progressionSeconds([1, 1, 2], 3, 60)).toBe(14);
    expect(progressionSeconds([1], 0, 60)).toBe(0);
  });
});
