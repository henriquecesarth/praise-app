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

  it('lets the admin edit the events and collapses the fields of an unchecked one', () => {
    renderSection(true, true);
    fireEvent.click(screen.getByRole('button', { name: 'Editar eventos' }));
    expect(screen.getByLabelText('Data: Ensaio')).toBeTruthy();
    expect(screen.queryByLabelText('Data: Repasse / Passagem de som')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ensaio' }));
    expect(screen.queryByLabelText('Data: Ensaio')).toBeNull();
  });

  it('shows an answered event in one line and reopens the choice on request', () => {
    const answered = schedule(true);
    answered.prepEvents![0].responses = { u1: { status: 'confirmed', updatedAt: '' } } as any;
    render(
      <PrepEventsSection schedule={answered} groupId="min-1" participant={participant(true)} isAdmin onUpdated={vi.fn()} />,
    );
    expect(screen.getByRole('listitem').textContent).toContain('Ensaio · ');
    expect(screen.getByRole('listitem').textContent).toContain('Templo');
    expect(screen.queryByRole('button', { name: 'Vou: Ensaio' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Alterar resposta: Ensaio' }));
    expect(screen.getByRole('button', { name: 'Vou: Ensaio' })).toBeTruthy();
    // Giving up keeps the answer and closes the choice.
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar alteração: Ensaio' }));
    expect(screen.queryByRole('button', { name: 'Vou: Ensaio' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Alterar resposta: Ensaio' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Respostas de Ensaio/ }));
    expect(screen.getByText('Vão: Ana')).toBeTruthy();
  });
});
