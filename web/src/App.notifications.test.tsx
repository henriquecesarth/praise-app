import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import App from './App';

const mocks = vi.hoisted(() => ({
  getMe: vi.fn(),
  getMyGroups: vi.fn(),
  getMinistrySubscription: vi.fn(),
  getCounts: vi.fn(),
  getClassifications: vi.fn(),
  getSchedules: vi.fn(),
  getSongs: vi.fn(),
  getFolders: vi.fn(),
  getArtists: vi.fn(),
  getSmartChords: vi.fn(),
  getAnnouncements: vi.fn(),
  listNotifications: vi.fn(),
  getUnreadNotificationCount: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  getNotificationPreferences: vi.fn(),
  updateNotificationPreferences: vi.fn(),
}));

vi.mock('./api', () => ({ api: mocks, isMinistryAudioLoopbackApi: () => false }));

const group = (id: string, name: string) => ({ id, name, role: 'member', ownerUserId: 'other' });

const Where = () => {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
};

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Where />
    </MemoryRouter>,
  );

const where = () => screen.getByTestId('where').textContent;

describe('Notificações na web', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('praise_auth_token', 'token');
    mocks.getMe.mockResolvedValue({ id: 'u1', name: 'Ana', email: 'ana@test.invalid' });
    mocks.getMyGroups.mockResolvedValue([group('min-a', 'Alfa'), group('min-b', 'Beta')]);
    mocks.getMinistrySubscription.mockResolvedValue({
      subscription: { accessMode: 'normal', administrativelySuspended: false },
      overLimitDetails: [],
    });
    mocks.getCounts.mockResolvedValue({ songs: 0, folders: 0, artists: 0 });
    mocks.getClassifications.mockResolvedValue([]);
    mocks.getSchedules.mockResolvedValue([]);
    mocks.getAnnouncements.mockResolvedValue([]);
    mocks.getUnreadNotificationCount.mockResolvedValue(2);
    mocks.markNotificationRead.mockResolvedValue(undefined);
    mocks.listNotifications.mockResolvedValue({
      items: [{
        id: 'n1', ministry_id: 'min-b', type: 'schedule_comment', resource_id: 's9',
        title: 'Novo comentário', body: 'Culto de domingo', created_at: '2099-01-01T12:00:00Z', read_at: null,
      }],
      nextCursor: null,
    });
  });

  it('abre a escala no ministério do aviso e marca como lida', async () => {
    const user = userEvent.setup();
    open('/notificacoes');

    await user.click(await screen.findByRole('button', { name: /Novo comentário/ }));

    await waitFor(() => expect(where()).toBe('/escalas/s9'));
    expect(mocks.markNotificationRead).toHaveBeenCalledWith('n1');
    await waitFor(() => expect(mocks.getSchedules).toHaveBeenLastCalledWith('min-b'));
  });

  it('link direto troca para o ministério do link', async () => {
    open('/escalas/s9?ministerio=min-b');

    await waitFor(() => expect(where()).toBe('/escalas/s9'));
    await waitFor(() => expect(mocks.getSchedules).toHaveBeenLastCalledWith('min-b'));
  });

  it('não diz "escala não encontrada" antes de a lista do ministério chegar', async () => {
    const user = userEvent.setup();
    let deliver: (list: unknown[]) => void = () => {};
    mocks.getSchedules.mockImplementation((id: string) =>
      id === 'min-b' ? new Promise((resolve) => { deliver = resolve; }) : Promise.resolve([]));
    open('/notificacoes');

    await user.click(await screen.findByRole('button', { name: /Novo comentário/ }));
    await waitFor(() => expect(mocks.getSchedules).toHaveBeenLastCalledWith('min-b'));
    expect(screen.queryByText('Escala não encontrada neste ministério.')).not.toBeInTheDocument();

    // Once it arrives without that schedule, the message is the right one.
    deliver([]);
    expect(await screen.findByText('Escala não encontrada neste ministério.')).toBeInTheDocument();
  });

  it('toque num push com o app aberto navega, marca como lido e ignora endereço externo', async () => {
    const worker = new EventTarget();
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: worker });
    try {
      open('/');
      await screen.findAllByRole('button', { name: 'Notificações, 2 não lidas' });
      const tap = (url: string) =>
        act(() => { worker.dispatchEvent(new MessageEvent('message', { data: { type: 'louvaio:open', url } })); });

      tap('//evil.test/x');
      tap('https://evil.test/x');
      expect(where()).toBe('/');

      tap('/escalas/s9?ministerio=min-b&aviso=n7');
      await waitFor(() => expect(where()).toBe('/escalas/s9'));
      expect(mocks.markNotificationRead).toHaveBeenCalledWith('n7');
    } finally {
      delete (navigator as { serviceWorker?: unknown }).serviceWorker;
    }
  });

  it('link de ministério alheio não troca o contexto', async () => {
    open('/escalas/s9?ministerio=min-z');

    await waitFor(() => expect(where()).toBe('/'));
    expect(await screen.findByText('Você não participa do ministério deste aviso.')).toBeInTheDocument();
    expect(mocks.getSchedules).not.toHaveBeenCalledWith('min-z');
  });

  it('o sino mostra as não lidas e leva à lista', async () => {
    const user = userEvent.setup();
    open('/');

    const bells = await screen.findAllByRole('button', { name: 'Notificações, 2 não lidas' });
    await user.click(bells[0]);

    await waitFor(() => expect(where()).toBe('/notificacoes'));
    expect(await screen.findByText('Culto de domingo')).toBeInTheDocument();
  });

  it('preferência que não salva volta ao valor anterior', async () => {
    const user = userEvent.setup();
    mocks.getNotificationPreferences.mockResolvedValue({
      schedules: true, comments: true, announcements: true, preparation: true, studies: true, reminders: true,
    });
    mocks.updateNotificationPreferences.mockRejectedValue(new Error('falhou'));
    open('/notificacoes/preferencias');

    const box = await screen.findByRole('checkbox', { name: /Comentários/ });
    await user.click(box);

    expect(await screen.findByText('Não foi possível salvar.')).toBeInTheDocument();
    expect(box).toBeChecked();
    expect(mocks.updateNotificationPreferences).toHaveBeenCalledWith({ comments: false });
  });
});
