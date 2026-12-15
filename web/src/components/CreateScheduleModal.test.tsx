import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateScheduleModal } from './CreateScheduleModal';
import { ScheduleConflictCheckResponse } from '../types';

const {
  getGroupMembers,
  getRoles,
  getScheduleTemplates,
  getTeams,
  checkAvailabilityConflicts,
} = vi.hoisted(() => ({
  getGroupMembers: vi.fn(),
  getRoles: vi.fn(),
  getScheduleTemplates: vi.fn(),
  getTeams: vi.fn(),
  checkAvailabilityConflicts: vi.fn(),
}));

vi.mock('../api', () => ({
  api: {
    getGroupMembers,
    getRoles,
    getScheduleTemplates,
    getTeams,
    checkAvailabilityConflicts,
  },
}));

describe('CreateScheduleModal — Phase 6C Duration & Availability Conflicts', () => {
  const mockOnClose = vi.fn();
  const mockOnSave = vi.fn();

  const mockMembers = [
    { id: 'mem-1', userId: 'user-1', name: 'Alice Silva', roleIds: ['r-1'] },
    { id: 'mem-2', userId: 'user-2', name: 'Bob Souza', roleIds: ['r-2'] },
  ];

  const mockRoles = [
    { id: 'r-1', name: 'Ministro de Louvor', icon: '🎤' },
    { id: 'r-2', name: 'Violão', icon: '🎸' },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    getGroupMembers.mockResolvedValue(mockMembers);
    getRoles.mockResolvedValue(mockRoles);
    getScheduleTemplates.mockResolvedValue([]);
    getTeams.mockResolvedValue([]);
    checkAvailabilityConflicts.mockResolvedValue({
      scheduleWindow: {
        startsAt: '2026-09-20T19:00:00',
        endsAt: '2026-09-20T21:00:00',
        durationMinutes: 120,
        durationSource: 'explicit',
      },
      conflicts: [],
      unresolvedParticipantIds: [],
    } as ScheduleConflictCheckResponse);
  });

  describe('Data sugerida', () => {
    afterEach(() => vi.useRealTimers());

    it.each([
      ['2026-12-14T21:00:00-03:00', '2026-12-14'], // 00:00 UTC do dia 15
      ['2026-12-14T23:59:00-03:00', '2026-12-14'],
      ['2026-12-15T00:00:00-03:00', '2026-12-15'],
    ])('é o dia de Fortaleza, não o de UTC: %s', async (now, expected) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(now));
      const user = userEvent.setup();
      render(
        <CreateScheduleModal
          groupId="min-1"
          allSongs={[]}
          currentUserId="user-1"
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );
      await user.click(screen.getByRole('button', { name: /salvar escala/i }));
      expect(mockOnSave.mock.calls[0][0].date).toBe(expected);
    });
  });

  describe('E-mail do integrante para quem lidera', () => {
    it('mostra o e-mail recebido sob o nome e não o grava nos participantes', async () => {
      getGroupMembers.mockResolvedValue([{ ...mockMembers[0], email: 'alice@x.test', avatarVersion: undefined }]);
      const user = userEvent.setup();
      render(
        <CreateScheduleModal
          groupId="min-1"
          allSongs={[]}
          currentUserId="user-1"
          initialSchedule={{
            title: 'Culto',
            date: '2026-09-20',
            time: '19:00',
            participants: [{ id: 'user-1', name: 'Alice Silva', role: 'Vocal' }],
          }}
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );
      await user.click(screen.getByRole('tab', { name: /participantes/i }));
      expect(await screen.findByText('alice@x.test')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /salvar escala/i }));
      expect(mockOnSave).toHaveBeenCalled();
      expect(JSON.stringify(mockOnSave.mock.calls[0][0])).not.toContain('alice@x.test');
    });
  });

  describe('Aviso de escala privada', () => {
    const participants = (...ids: string[]) => ids.map((id) => ({ id, name: id, role: 'Vocal' }));
    const open = (isVisible: boolean, ...ids: string[]) =>
      render(
        <CreateScheduleModal
          groupId="min-1"
          allSongs={[]}
          currentUserId="user-1"
          initialSchedule={{ title: 'Culto', date: '2026-09-20', time: '19:00', isVisible, participants: participants(...ids) }}
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );

    beforeEach(() => {
      getGroupMembers.mockResolvedValue([
        { id: 'mem-1', userId: 'user-1', name: 'Líder', role: 'admin' },
        { id: 'mem-2', userId: 'user-2', name: 'Bob', role: 'member' },
        { id: 'mem-3', userId: 'user-3', name: 'Carla', role: 'member' },
        { id: 'mem-4', name: 'Sem conta', role: 'member', isManual: true },
      ]);
    });

    it('conta só quem tem conta e não é administrador, sem impedir o salvamento', async () => {
      const user = userEvent.setup();
      open(false, 'user-1', 'user-2', 'user-3', 'mem-4');

      expect(await screen.findByText(/2 participantes não são administradores/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /salvar escala/i }));
      expect(mockOnSave).toHaveBeenCalled();
    });

    it('não aparece em escala visível nem quando só há administradores', async () => {
      const visible = open(true, 'user-2');
      await waitFor(() => expect(getGroupMembers).toHaveBeenCalled());
      expect(screen.queryByText(/Escala privada/)).not.toBeInTheDocument();
      visible.unmount();

      open(false, 'user-1');
      await waitFor(() => expect(getGroupMembers).toHaveBeenCalledTimes(2));
      expect(screen.queryByText(/Escala privada/)).not.toBeInTheDocument();
    });
  });

  describe('1. Duration Selection & Persistence', () => {
    it('inicia com duração padrão de 120 minutos (2h) e passa no onSave', async () => {
      const user = userEvent.setup();
      render(
        <CreateScheduleModal
          groupId="min-1"
          allSongs={[]}
          currentUserId="user-1"
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );

      const saveBtn = screen.getByRole('button', { name: /salvar escala/i });
      expect(saveBtn).toBeInTheDocument();
      expect(saveBtn).not.toBeDisabled();

      await user.click(saveBtn);

      expect(mockOnSave).toHaveBeenCalledWith(
        expect.objectContaining({
          durationMinutes: 120,
        })
      );
    });

    it('permite selecionar presets de duração (ex: 1h = 60 min)', async () => {
      const user = userEvent.setup();
      render(
        <CreateScheduleModal
          groupId="min-1"
          allSongs={[]}
          currentUserId="user-1"
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );

      const btn1h = screen.getByRole('button', { name: '1h' });
      await user.click(btn1h);

      const saveBtn = screen.getByRole('button', { name: /salvar escala/i });
      await user.click(saveBtn);

      expect(mockOnSave).toHaveBeenCalledWith(
        expect.objectContaining({
          durationMinutes: 60,
        })
      );
    });

    it('permite configurar duração personalizada dentro dos limites (ex: 75 min)', async () => {
      const user = userEvent.setup();
      render(
        <CreateScheduleModal
          groupId="min-1"
          allSongs={[]}
          currentUserId="user-1"
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );

      const customBtn = screen.getByRole('button', { name: /personalizado/i });
      await user.click(customBtn);

      const input = screen.getByLabelText(/duração em minutos/i);
      expect(input).toBeInTheDocument();

      await user.clear(input);
      await user.type(input, '75');

      const saveBtn = screen.getByRole('button', { name: /salvar escala/i });
      await user.click(saveBtn);

      expect(mockOnSave).toHaveBeenCalledWith(
        expect.objectContaining({
          durationMinutes: 75,
        })
      );
    });
  });

  describe('2. Conflict Detection & Warning Integration (Non-Blocking & Privacy)', () => {
    it('dispara verificação de conflitos e exibe aviso sem bloquear salvamento quando há conflito', async () => {
      checkAvailabilityConflicts.mockResolvedValue({
        scheduleWindow: {
          startsAt: '2026-09-20T19:00:00',
          endsAt: '2026-09-20T21:00:00',
          durationMinutes: 120,
          durationSource: 'explicit',
        },
        conflicts: [
          {
            participantId: 'user-1',
            memberId: 'mem-1',
            hasConflict: true,
            unavailabilities: [
              {
                id: 'unavail-1',
                startsAt: '2026-09-20T18:00:00',
                endsAt: '2026-09-20T20:00:00',
                allDay: false,
              },
            ],
          },
        ],
        unresolvedParticipantIds: [],
      });

      const user = userEvent.setup();
      render(
        <CreateScheduleModal
          groupId="min-1"
          allSongs={[]}
          currentUserId="user-1"
          initialSchedule={{
            title: 'Culto Especial',
            date: '2026-09-20',
            time: '19:00',
            participants: [{ id: 'user-1', name: 'Alice Silva', role: 'Vocal' }],
          }}
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );

      // Aguarda o debounce de 300ms e a resposta da API
      await waitFor(() => {
        expect(checkAvailabilityConflicts).toHaveBeenCalledWith('min-1', expect.objectContaining({
          date: '2026-09-20',
          time: '19:00',
          durationMinutes: 120,
          participantIds: ['user-1'],
        }));
      });

      // Navega para aba de participantes
      const partTab = screen.getByRole('tab', { name: /participantes/i });
      await user.click(partTab);

      // Verifica que o banner de aviso é renderizado
      await waitFor(() => {
        expect(screen.getByTestId('conflict-warning-banner')).toBeInTheDocument();
      });
      expect(screen.getByTestId('conflict-badge-user-1')).toBeInTheDocument();
      expect(screen.getByText('Indisponível')).toBeInTheDocument();

      // INVARIANTE CRÍTICA: O botão "Salvar Escala" NUNCA é desabilitado por conflito!
      const saveBtn = screen.getByRole('button', { name: /salvar escala/i });
      expect(saveBtn).toBeInTheDocument();
      expect(saveBtn).not.toBeDisabled();

      // O salvamento pode ser concluído normalmente
      await user.click(saveBtn);
      expect(mockOnSave).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Culto Especial',
          date: '2026-09-20',
          time: '19:00',
        })
      );
    });

    it('exibe banner informativo de erro e mantém salvamento habilitado caso API falhe', async () => {
      checkAvailabilityConflicts.mockRejectedValue(new Error('Network error'));

      const user = userEvent.setup();
      render(
        <CreateScheduleModal
          groupId="min-1"
          allSongs={[]}
          currentUserId="user-1"
          initialSchedule={{
            title: 'Culto Teste',
            date: '2026-09-20',
            time: '19:00',
            participants: [{ id: 'user-1', name: 'Alice Silva', role: 'Vocal' }],
          }}
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );

      // Navega para aba de participantes
      const partTab = screen.getByRole('tab', { name: /participantes/i });
      await user.click(partTab);

      // Banner de erro não-bloqueante
      await waitFor(() => {
        expect(screen.getByTestId('conflict-error-banner')).toBeInTheDocument();
      });
      expect(screen.getByText(/Não foi possível verificar a disponibilidade/i)).toBeInTheDocument();

      // Salvar Escala continua habilitado
      const saveBtn = screen.getByRole('button', { name: /salvar escala/i });
      expect(saveBtn).not.toBeDisabled();
      await user.click(saveBtn);
      expect(mockOnSave).toHaveBeenCalled();
    });

    it('ignora respostas obsoletas de geração anterior (Race Safety)', async () => {
      let resolveFirst: any;
      const firstPromise = new Promise((resolve) => {
        resolveFirst = resolve;
      });

      checkAvailabilityConflicts
        .mockReturnValueOnce(firstPromise)
        .mockResolvedValueOnce({
          scheduleWindow: {
            startsAt: '2026-09-21T19:00:00',
            endsAt: '2026-09-21T21:00:00',
            durationMinutes: 120,
            durationSource: 'explicit',
          },
          conflicts: [],
          unresolvedParticipantIds: [],
        });

      const user = userEvent.setup();
      render(
        <CreateScheduleModal
          groupId="min-1"
          allSongs={[]}
          currentUserId="user-1"
          initialSchedule={{
            date: '2026-09-20',
            time: '19:00',
            participants: [{ id: 'user-1', name: 'Alice Silva', role: 'Vocal' }],
          }}
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );

      // Troca a data rapidamente, gerando uma nova geração
      const dateInput = screen.getByLabelText(/data \*/i);
      await user.clear(dateInput);
      await user.type(dateInput, '2026-09-21');

      // Agora resolve a primeira chamada com conflito antigo
      resolveFirst({
        scheduleWindow: {
          startsAt: '2026-09-20T19:00:00',
          endsAt: '2026-09-20T21:00:00',
          durationMinutes: 120,
          durationSource: 'explicit',
        },
        conflicts: [
          {
            participantId: 'user-1',
            memberId: 'mem-1',
            hasConflict: true,
            unavailabilities: [{ id: 'old-conflict', startsAt: '2026-09-20T19:00:00', endsAt: '2026-09-20T21:00:00', allDay: false }],
          },
        ],
        unresolvedParticipantIds: [],
      });

      // Navega para aba de participantes
      const partTab = screen.getByRole('tab', { name: /participantes/i });
      await user.click(partTab);

      // Não deve exibir o conflito da primeira resposta pois ela era da data anterior
      await waitFor(() => {
        expect(screen.queryByTestId('conflict-badge-user-1')).not.toBeInTheDocument();
      });
    });

    it('Phase B: não seleciona mapped[0] nem usa substring de ID quando criador não corresponde a nenhum membro', async () => {
      getGroupMembers.mockResolvedValue([
        { id: 'mem-10', userId: 'user-10', name: 'Carlos Dez', roleIds: [] },
        { id: 'mem-20', userId: 'user-20', name: 'Daniela Vinte', roleIds: [] },
      ]);

      const user = userEvent.setup();
      render(
        <CreateScheduleModal
          groupId="min-1"
          allSongs={[]}
          currentUserId="user-1"
          currentUserName="Criador Ausente"
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );

      await waitFor(() => {
        expect(getGroupMembers).toHaveBeenCalledWith('min-1');
      });

      const partTab = screen.getByRole('tab', { name: /participantes/i });
      expect(partTab).toHaveTextContent('Participantes (0)');
      await user.click(partTab);

      expect(screen.queryByRole('button', { name: /Remover participante Carlos Dez/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Remover participante Daniela Vinte/i })).not.toBeInTheDocument();
    });

    it('Phase B: seleciona membro manual sem userId pelo nome exato e descarta modelos/equipes obsoletos ao trocar groupId', async () => {
      let resolveTemplatesA!: (v: any[]) => void;
      let resolveTeamsA!: (v: any[]) => void;

      getGroupMembers.mockImplementation((gid: string) => {
        if (gid === 'min-a') {
          return Promise.resolve([{ id: 'mem-manual', name: 'Ana Silva', roleIds: [] }]);
        }
        return Promise.resolve([{ id: 'mem-b', userId: 'user-b', name: 'Bia Lima', roleIds: [] }]);
      });
      getScheduleTemplates.mockImplementation((gid: string) => {
        if (gid === 'min-a') return new Promise<any[]>((r) => { resolveTemplatesA = r; });
        return Promise.resolve([{ id: 'tpl-b', name: 'Modelo B', items: [] }]);
      });
      getTeams.mockImplementation((gid: string) => {
        if (gid === 'min-a') return new Promise<any[]>((r) => { resolveTeamsA = r; });
        return Promise.resolve([{ id: 'team-b', name: 'Equipe B', member_ids: [] }]);
      });

      const user = userEvent.setup();
      const { rerender } = render(
        <CreateScheduleModal
          groupId="min-a"
          allSongs={[]}
          currentUserId="user-1"
          currentUserName="Ana Silva"
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /participantes/i })).toHaveTextContent('Participantes (1)');
      });

      rerender(
        <CreateScheduleModal
          groupId="min-b"
          allSongs={[]}
          currentUserId="user-1"
          currentUserName="Ana Silva"
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );

      await waitFor(() => {
        expect(getScheduleTemplates).toHaveBeenCalledWith('min-b');
        expect(getTeams).toHaveBeenCalledWith('min-b');
      });

      resolveTemplatesA([{ id: 'tpl-a', name: 'Modelo Vazado A', items: [] }]);
      resolveTeamsA([{ id: 'team-a', name: 'Equipe Vazada A', member_ids: [] }]);

      await user.click(screen.getByRole('tab', { name: /Roteiro/i }));
      await user.click(screen.getByRole('button', { name: /Modelos/i }));
      expect(await screen.findByText('Modelo B')).toBeInTheDocument();
      expect(screen.queryByText('Modelo Vazado A')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Fechar modelos de roteiro/i }));
      await user.click(screen.getByRole('tab', { name: /participantes/i }));
      await user.click(screen.getByRole('button', { name: /Equipes/i }));
      expect(await screen.findByText('Equipe B')).toBeInTheDocument();
      expect(screen.queryByText('Equipe Vazada A')).not.toBeInTheDocument();
    });

    it('FASE 3: permite escolher a versão explícita de música multi-versão ao montar a escala', async () => {
      const user = userEvent.setup();
      render(
        <CreateScheduleModal
          groupId="min-1"
          allSongs={[
            {
              id: 'song-multi',
              title: 'Sublime Graça',
              artist: 'Coral',
              artistName: 'Coral',
              originalKey: 'C',
              versions: [
                { id: 'ver-1', name: 'Original', classificationIds: [], key: 'C', links: [] },
                { id: 'ver-2', name: 'Acústico', classificationIds: [], key: 'D', links: [] },
              ],
            },
          ]}
          currentUserId="user-1"
          onClose={mockOnClose}
          onSave={mockOnSave}
        />
      );

      await user.click(screen.getByRole('tab', { name: /Músicas/i }));
      await user.click(screen.getByRole('button', { name: /Adicionar Música/i }));
      await user.click(screen.getByText('Sublime Graça'));
      await user.click(screen.getByRole('button', { name: /Concluir \(1 selecionadas\)/i }));

      const select = screen.getByLabelText('Versão de Sublime Graça');
      await user.selectOptions(select, 'ver-2');

      await user.click(screen.getByRole('button', { name: /salvar escala/i }));
      expect(mockOnSave).toHaveBeenCalledWith(
        expect.objectContaining({
          songs: [
            expect.objectContaining({
              id: 'song-multi',
              versionId: 'ver-2',
              versionName: 'Acústico',
              originalKey: 'D',
            }),
          ],
        })
      );
    });
  });
});
