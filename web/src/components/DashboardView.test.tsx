import { act, render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { DashboardView } from './DashboardView';
import { Ministry, Announcement } from '../types';

const {
  getMinistryMembers,
  getAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  confirmSchedulePresence,
} = vi.hoisted(() => ({
  confirmSchedulePresence: vi.fn(),
  getMinistryMembers: vi.fn(),
  getAnnouncements: vi.fn(),
  createAnnouncement: vi.fn(),
  updateAnnouncement: vi.fn(),
  deleteAnnouncement: vi.fn(),
}));

vi.mock('../api', () => ({
  api: {
    getMinistryMembers,
    getAnnouncements,
    createAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
    confirmSchedulePresence,
  },
}));

const mockMinistry: Ministry = {
  id: 'min-1',
  name: 'Ministério Central',
  ownerUserId: 'user-admin',
  subscriptionStatus: 'active',
  role: 'admin',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const mockAnnouncements: Announcement[] = [
  {
    id: 'ann-1',
    ministryId: 'min-1',
    title: 'Ensaio Geral',
    content: 'Ensaio nesta Quinta às 19h30 no templo principal.',
    author: 'Liderança de Louvor',
    important: true,
    createdBy: 'user-admin',
    createdAt: '2026-09-09T14:00:00.000Z',
    updatedAt: '2026-09-09T14:00:00.000Z',
  },
  {
    id: 'ann-2',
    ministryId: 'min-1',
    title: 'Vestimenta de Domingo',
    content: 'Paleta de tons pretos para o culto da noite.',
    author: 'Coordenação',
    important: false,
    createdBy: 'user-admin',
    createdAt: '2026-09-08T18:00:00.000Z',
    updatedAt: '2026-09-08T18:00:00.000Z',
  },
];

const defaultProps = {
  currentUser: { id: 'user-admin', email: 'admin@louvaio.test', name: 'Pastor Henrique' },
  ministries: [mockMinistry],
  activeMinistry: mockMinistry,
  schedules: [],
  userRole: 'admin' as const,
  onNavigateToRepertoire: vi.fn(),
  onNavigateToSchedules: vi.fn(),
  onSelectSchedule: vi.fn(),
};

describe('DashboardView - Persisted Announcements', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMinistryMembers.mockResolvedValue([]);
    getAnnouncements.mockResolvedValue(mockAnnouncements);
  });

  it('1. Renderiza avisos persistidos da API no carregamento', async () => {
    render(<DashboardView {...defaultProps} />);

    expect(screen.getByRole('heading', { name: 'Aviso da liderança' })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Ensaio Geral')).toBeInTheDocument();
      expect(screen.getByText('Vestimenta de Domingo')).toBeInTheDocument();
    });

    expect(screen.getByText(/Ensaio nesta Quinta às 19h30/i)).toBeInTheDocument();
    expect(screen.getByText('Importante')).toBeInTheDocument();
    expect(screen.getByText('Liderança de Louvor')).toBeInTheDocument();
    expect(getAnnouncements).toHaveBeenCalledWith('min-1');
  });

  it('2. Exibe estado vazio real com CTA para Administrador quando lista é vazia', async () => {
    getAnnouncements.mockResolvedValue([]);

    render(<DashboardView {...defaultProps} />);

    await waitFor(() => {
      expect(screen.getByText('Nenhum aviso no momento.')).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /Criar Primeiro Aviso/i })).toBeInTheDocument();
    expect(screen.queryByText('Ensaio Geral')).not.toBeInTheDocument();
  });

  it('3. Membro tem experiência estritamente somente-leitura (sem botões de criar, editar ou excluir)', async () => {
    getAnnouncements.mockResolvedValue(mockAnnouncements);

    const memberMinistry: Ministry = { ...mockMinistry, role: 'member' };
    render(
      <DashboardView
        {...defaultProps}
        activeMinistry={memberMinistry}
        userRole="member"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Ensaio Geral')).toBeInTheDocument();
    });

    // Membro não vê botão Novo Aviso no cabeçalho
    expect(screen.queryByRole('button', { name: /Criar novo aviso/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Novo Aviso/i })).not.toBeInTheDocument();

    // Membro não vê ações de editar ou excluir nos cards
    expect(screen.queryByRole('button', { name: /Editar aviso Ensaio Geral/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Excluir aviso Ensaio Geral/i })).not.toBeInTheDocument();
  });

  it('4. Membro em ministério sem avisos vê mensagem amigável sem botão de criar', async () => {
    getAnnouncements.mockResolvedValue([]);

    const memberMinistry: Ministry = { ...mockMinistry, role: 'member' };
    render(
      <DashboardView
        {...defaultProps}
        activeMinistry={memberMinistry}
        userRole="member"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Nenhum aviso no momento.')).toBeInTheDocument();
      expect(screen.getByText(/Fique atento para novidades e recados da equipe/i)).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: /Criar Primeiro Aviso/i })).not.toBeInTheDocument();
  });

  it('5. Exibe alerta de erro e permite tentar novamente sem colisão com empty state', async () => {
    getAnnouncements.mockRejectedValueOnce(new Error('Erro de conexão com o banco'));

    render(<DashboardView {...defaultProps} />);

    await waitFor(() => {
      expect(screen.getByText('Erro de conexão com o banco')).toBeInTheDocument();
    });

    // Não deve exibir texto de empty state durante erro
    expect(screen.queryByText('Nenhum aviso no momento.')).not.toBeInTheDocument();

    // Clicar em tentar novamente
    getAnnouncements.mockResolvedValueOnce(mockAnnouncements);
    const retryBtn = screen.getByRole('button', { name: /Tentar novamente/i });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByText('Ensaio Geral')).toBeInTheDocument();
    });
  });

  it('6. Administrador pode criar novo aviso com sucesso via modal', async () => {
    const user = userEvent.setup();
    const newAnnouncement: Announcement = {
      id: 'ann-new',
      ministryId: 'min-1',
      title: 'Aviso Novo Culto',
      content: 'Horário do culto antecipado para 18h.',
      author: 'Pastor Henrique',
      important: true,
      createdBy: 'user-admin',
      createdAt: '2026-09-09T16:00:00.000Z',
      updatedAt: '2026-09-09T16:00:00.000Z',
    };
    createAnnouncement.mockResolvedValue(newAnnouncement);

    render(<DashboardView {...defaultProps} />);

    await waitFor(() => {
      expect(screen.getByText('Ensaio Geral')).toBeInTheDocument();
    });

    const createBtn = screen.getByRole('button', { name: /Criar novo aviso/i });
    await user.click(createBtn);

    expect(screen.getByRole('heading', { name: 'Novo Aviso' })).toBeInTheDocument();

    const titleInput = screen.getByPlaceholderText(/Ex: Ensaio Geral/i);
    const contentInput = screen.getByPlaceholderText(/Escreva o recado para a equipe/i);
    const importantCheckbox = screen.getByLabelText(/Marcar como aviso importante/i);

    await user.clear(titleInput);
    await user.type(titleInput, 'Aviso Novo Culto');
    await user.clear(contentInput);
    await user.type(contentInput, 'Horário do culto antecipado para 18h.');
    await user.click(importantCheckbox);

    const submitBtn = screen.getByRole('button', { name: /Publicar Aviso/i });
    await user.click(submitBtn);

    await waitFor(() => {
      expect(createAnnouncement).toHaveBeenCalledWith('min-1', {
        title: 'Aviso Novo Culto',
        content: 'Horário do culto antecipado para 18h.',
        author: 'Pastor Henrique',
        important: true,
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Aviso Novo Culto')).toBeInTheDocument();
    });
  });

  it('7. Administrador pode editar aviso existente via modal', async () => {
    const user = userEvent.setup();
    const updatedAnnouncement: Announcement = {
      ...mockAnnouncements[0],
      title: 'Ensaio Geral Alterado',
      content: 'Novo local de ensaio.',
    };
    updateAnnouncement.mockResolvedValue(updatedAnnouncement);

    render(<DashboardView {...defaultProps} />);

    await waitFor(() => {
      expect(screen.getByText('Ensaio Geral')).toBeInTheDocument();
    });

    const editBtn = screen.getByRole('button', { name: /Editar aviso Ensaio Geral/i });
    await user.click(editBtn);

    expect(screen.getByRole('heading', { name: 'Editar Aviso' })).toBeInTheDocument();

    const titleInput = screen.getByDisplayValue('Ensaio Geral');
    await user.clear(titleInput);
    await user.type(titleInput, 'Ensaio Geral Alterado');

    const saveBtn = screen.getByRole('button', { name: /Salvar Alterações/i });
    await user.click(saveBtn);

    await waitFor(() => {
      expect(updateAnnouncement).toHaveBeenCalledWith(
        'min-1',
        'ann-1',
        expect.objectContaining({
          title: 'Ensaio Geral Alterado',
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Ensaio Geral Alterado')).toBeInTheDocument();
    });
  });

  it('8. Administrador pode excluir aviso com confirmação', async () => {
    const user = userEvent.setup();
    deleteAnnouncement.mockResolvedValue(undefined);

    render(<DashboardView {...defaultProps} />);

    await waitFor(() => {
      expect(screen.getByText('Ensaio Geral')).toBeInTheDocument();
    });

    const deleteBtn = screen.getByRole('button', { name: /Excluir aviso Ensaio Geral/i });
    await user.click(deleteBtn);

    expect(screen.getByRole('heading', { name: 'Excluir Aviso' })).toBeInTheDocument();
    expect(screen.getByText(/Tem certeza que deseja excluir o aviso/i)).toBeInTheDocument();

    const confirmDeleteBtn = screen.getByRole('button', { name: 'Excluir' });
    await user.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(deleteAnnouncement).toHaveBeenCalledWith('min-1', 'ann-1');
    });

    await waitFor(() => {
      expect(screen.queryByText('Ensaio Geral')).not.toBeInTheDocument();
    });
  });

  it('9. Fecha modal com tecla Escape', async () => {
    const user = userEvent.setup();
    render(<DashboardView {...defaultProps} />);

    await waitFor(() => {
      expect(screen.getByText('Ensaio Geral')).toBeInTheDocument();
    });

    const createBtn = screen.getByRole('button', { name: /Criar novo aviso/i });
    await user.click(createBtn);

    expect(screen.getByRole('heading', { name: 'Novo Aviso' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Novo Aviso' })).not.toBeInTheDocument();
    });
  });

  it('10. Phase B: descarta aniversariantes lentos do ministério A após troca para o ministério B', async () => {
    let resolveMembersA!: (v: any[]) => void;
    // Fixed clock (Date only, so waitFor keeps real timers): "today" as a birthday must also exist in the birth year,
    // which 29 February does not.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15, 12));
    onTestFinished(() => { vi.useRealTimers(); });
    const futureMonth = '06';
    const futureDay = '15';

    getMinistryMembers.mockImplementation((minId: string) => {
      if (minId === 'min-1') {
        return new Promise<any[]>((resolve) => { resolveMembersA = resolve; });
      }
      return Promise.resolve([
        { id: 'mb-b', userId: 'ub', name: 'Aniversariante B', birthDate: `1995-${futureMonth}-${futureDay}` },
      ]);
    });

    const { rerender } = render(<DashboardView {...defaultProps} />);

    await waitFor(() => {
      expect(getMinistryMembers).toHaveBeenCalledWith('min-1');
    });

    const ministryB: Ministry = {
      id: 'min-2',
      name: 'Ministério B',
      role: 'admin',
      ownerUserId: 'user-admin',
      subscriptionStatus: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    rerender(<DashboardView {...defaultProps} activeMinistry={ministryB} />);

    await waitFor(() => {
      expect(screen.getByText('Aniversariante B')).toBeInTheDocument();
    });

    await act(async () => {
      resolveMembersA([
        { id: 'mb-a', userId: 'ua', name: 'Aniversariante Vazado A', birthDate: `1992-${futureMonth}-${futureDay}` },
      ]);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByText('Aniversariante Vazado A')).not.toBeInTheDocument();
    expect(screen.getByText('Aniversariante B')).toBeInTheDocument();
  });

  it('11. Phase C (Blocker 2): exibe atalho de Exercícios vocais com ação quando callback é fornecido', async () => {
    const user = userEvent.setup();
    const onNavigateToVocal = vi.fn();

    render(<DashboardView {...defaultProps} onNavigateToVocal={onNavigateToVocal} />);

    const vocalButton = screen.getByRole('button', { name: /Exercícios vocais/i });
    expect(vocalButton).toBeInTheDocument();

    await user.click(vocalButton);
    expect(onNavigateToVocal).toHaveBeenCalledTimes(1);
  });
});

describe('DashboardView - próxima escala', () => {
  const schedule = (overrides: Record<string, unknown> = {}) => ({
    id: 'sch-1', title: 'Culto de Celebração', date: '2099-12-06', time: '18:00', isVisible: true,
    colorPalette: '', clothingPieces: [], requireConfirmation: true, timeline: [],
    participants: [
      { id: 'user-admin', name: 'Pastor Henrique', role: 'Violão' },
      { id: 'u2', name: 'Rafael', role: 'Voz', confirmed: true },
    ],
    songs: [{ id: 'song-1', title: 'Portas Abertas', artist: 'Banda Alvorada', originalKey: 'A', versionId: 'v1', versions: [] }],
    ...overrides,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    getMinistryMembers.mockResolvedValue([]);
    getAnnouncements.mockResolvedValue([]);
  });

  it('resume a escala, confirma a presença e abre a música com o contexto da escala', async () => {
    const user = userEvent.setup();
    const updated = schedule();
    confirmSchedulePresence.mockResolvedValue(updated);
    const onUpdateSchedule = vi.fn();
    const onSelectSong = vi.fn();
    render(
      <DashboardView {...defaultProps} schedules={[schedule()]} onUpdateSchedule={onUpdateSchedule} onSelectSong={onSelectSong} />,
    );

    expect(screen.getByText('Sua próxima escala')).toBeInTheDocument();
    expect(screen.getByText('1 de 2')).toBeInTheDocument();
    expect(screen.queryByText('com multitrack')).not.toBeInTheDocument();
    expect(screen.queryByText(/passagem de som/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Confirmar presença' }));
    expect(confirmSchedulePresence).toHaveBeenCalledWith('min-1', 'sch-1', true);
    await waitFor(() => expect(onUpdateSchedule).toHaveBeenCalledWith(updated));

    await user.click(screen.getByRole('button', { name: 'Abrir música Portas Abertas' }));
    expect(onSelectSong).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'song-1' }),
      { versionId: 'v1', scheduleId: 'sch-1' },
    );
  });

  it('não oferece confirmação a quem não está na escala', () => {
    render(
      <DashboardView
        {...defaultProps}
        schedules={[schedule({ participants: [{ id: 'u2', name: 'Rafael', role: 'Voz' }] })]}
        onUpdateSchedule={vi.fn()}
      />,
    );
    expect(screen.getByText('Próxima escala')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar presença' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Não poderei' })).not.toBeInTheDocument();
  });

  it('mostra "Nova escala" apenas ao administrador', async () => {
    const user = userEvent.setup();
    const onCreateSchedule = vi.fn();
    const { rerender } = render(<DashboardView {...defaultProps} onCreateSchedule={onCreateSchedule} />);
    await user.click(screen.getByRole('button', { name: 'Nova escala' }));
    expect(onCreateSchedule).toHaveBeenCalledOnce();

    rerender(<DashboardView {...defaultProps} userRole="member" onCreateSchedule={onCreateSchedule} />);
    expect(screen.queryByRole('button', { name: 'Nova escala' })).not.toBeInTheDocument();
  });
});
