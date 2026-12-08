import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { PrepEventsSection } from './PrepEvents';
import type { ScheduleItem } from './CreateScheduleModal';

vi.mock('../api', () => ({ api: { answerPrepEvent: vi.fn(), saveSchedulePrepEvents: vi.fn() } }));

const participant = (confirmed?: boolean) => ({ id: 'u1', name: 'Ana', role: 'Voz', confirmed });

const schedule = (confirmed?: boolean): ScheduleItem => ({
  id: 's1',
  title: 'Culto',
  date: '2099-12-20',
  time: '19:00',
  isVisible: true,
  colorPalette: '#000000',
  clothingPieces: [],
  requireConfirmation: true,
  participants: [participant(confirmed)],
  songs: [],
  timeline: [],
  prepEvents: [{ type: 'rehearsal', date: '2099-12-18', time: '19:30', location: 'Templo', responses: {} }],
});

const renderSection = (confirmed: boolean | undefined, isAdmin = false) =>
  render(
    <PrepEventsSection
      schedule={schedule(confirmed)}
      groupId="min-1"
      participant={participant(confirmed)}
      isAdmin={isAdmin}
      onUpdated={vi.fn()}
    />,
  );

describe('PrepEventsSection', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('asks for the schedule confirmation first and hides editing from members', () => {
    renderSection(undefined);
    expect(screen.getByText('Confirme a escala para responder aos eventos.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Vou: Ensaio' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar eventos' })).toBeNull();
  });

  it('answers with the date and time the member saw', async () => {
    renderSection(true);
    fireEvent.click(screen.getByRole('button', { name: 'Vou: Ensaio' }));
    await waitFor(() =>
      expect(api.answerPrepEvent).toHaveBeenCalledWith('min-1', 's1', 'rehearsal', {
        confirmed: true,
        date: '2099-12-18',
        time: '19:30',
      }),
    );
  });

  it('lets the admin edit the events', () => {
    renderSection(true, true);
    fireEvent.click(screen.getByRole('button', { name: 'Editar eventos' }));
    expect(screen.getByLabelText('Data: Ensaio')).toBeTruthy();
  });
});
