import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SchedulesView } from './SchedulesView';
import type { ScheduleItem } from './CreateScheduleModal';

const { getGroupMembers, getRoles } = vi.hoisted(() => ({ getGroupMembers: vi.fn(), getRoles: vi.fn() }));
vi.mock('../api', () => ({ api: { getGroupMembers, getRoles } }));

const schedule = (id: string, title: string, date: string, overrides: Partial<ScheduleItem> = {}): ScheduleItem => ({
  id, title, date, time: '18:00', isVisible: true, colorPalette: '', clothingPieces: [],
  requireConfirmation: true, participants: [], songs: [], timeline: [], ...overrides,
});

const schedules = [
  schedule('b', 'Culto de Oração', '2099-12-09', {
    participants: [{ id: 'u1', name: 'Marina', role: 'Violão' }],
    isVisible: false,
  }),
  schedule('a', 'Culto de Celebração', '2099-12-06', {
    participants: [{ id: 'u1', name: 'Marina', role: 'Violão', confirmed: true }],
  }),
  schedule('c', 'Culto Antigo', '2000-01-02'),
];

const props = {
  groupId: 'min-1', allSongs: [], schedules, currentUserId: 'u1', currentUserName: 'Marina',
  onCreateSchedule: vi.fn(), onSelectSchedule: vi.fn(),
};

describe('SchedulesView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getGroupMembers.mockResolvedValue([]);
    getRoles.mockResolvedValue([]);
  });

  it('lista as próximas em ordem de data, com status e função do usuário', async () => {
    const user = userEvent.setup();
    render(<SchedulesView {...props} userRole="member" />);

    const cards = screen.getAllByRole('button', { name: /Abrir escala/ });
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('Culto de Celebração');
    expect(cards[0]).toHaveTextContent('Confirmado');
    expect(cards[0]).toHaveTextContent('18:00 · Violão');
    expect(cards[1]).toHaveTextContent('Pendente');
    expect(cards[1]).toHaveTextContent('Privado');
    expect(screen.queryByRole('button', { name: 'Criar Escala' })).not.toBeInTheDocument();

    expect(screen.getByRole('tab', { name: 'Próximas (2)' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Passadas (1)' }));
    expect(screen.getByRole('button', { name: /Abrir escala Culto Antigo/ })).toBeInTheDocument();
    expect(screen.queryByText('Culto de Oração')).not.toBeInTheDocument();
  });

  it('mostra o total de confirmados só em escala que pede confirmação', () => {
    const team = [
      { id: 'u1', name: 'Marina', role: 'Violão', confirmed: true },
      { id: 'u2', name: 'Pedro', role: 'Bateria' },
    ];
    render(<SchedulesView {...props} userRole="member" schedules={[
      schedule('d', 'Com confirmação', '2099-12-01', { participants: team }),
      schedule('e', 'Sem confirmação', '2099-12-02', { participants: team, requireConfirmation: false }),
    ]} />);

    const [asked, notAsked] = screen.getAllByRole('button', { name: /Abrir escala/ });
    expect(asked).toHaveTextContent('1/2 confirmados');
    expect(notAsked).not.toHaveTextContent('confirmados');
  });

  it('só o administrador vê o botão de criar', async () => {
    const user = userEvent.setup();
    render(<SchedulesView {...props} userRole="admin" />);
    await user.click(screen.getByRole('button', { name: 'Criar Escala' }));
    expect(props.onCreateSchedule).toHaveBeenCalledOnce();
  });
});
