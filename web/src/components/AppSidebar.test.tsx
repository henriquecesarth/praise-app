import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppSidebar } from './AppSidebar';

const group = {
  id: 'min-1', name: 'Água Viva', ownerUserId: 'u1', subscriptionStatus: 'active' as const,
  role: 'admin' as const, createdAt: '2026-01-01', updatedAt: '2026-01-01',
};

const props = () => ({
  open: true, onToggle: vi.fn(), user: { name: 'Marina Alves', email: 'marina@example.test' },
  groups: [group], activeGroup: group, current: 'dashboard' as const, onNavigate: vi.fn(),
  onSelectGroup: vi.fn(), onCreateGroup: vi.fn(), onJoinGroup: vi.fn(), onGenerateInvite: vi.fn(),
  onLogout: vi.fn(), onShowLicenses: vi.fn(),
});

describe('AppSidebar', () => {
  it('mantém as ações de ministério no menu do topo e a conta no rodapé', async () => {
    const user = userEvent.setup();
    const actions = props();
    render(<AppSidebar {...actions} userRole="admin" />);

    for (const [item, action] of [
      ['Criar Ministério', actions.onCreateGroup],
      ['Entrar com Código', actions.onJoinGroup],
      ['Gerar Convite', actions.onGenerateInvite],
    ] as const) {
      await user.click(screen.getByRole('button', { name: /Água Viva/ }));
      await user.click(screen.getByRole('menuitem', { name: item }));
      expect(action).toHaveBeenCalledOnce();
    }
    await user.click(screen.getByRole('button', { name: 'Sair da Conta' }));
    expect(actions.onLogout).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('link', { name: 'Licenças de terceiros' }));
    expect(actions.onShowLicenses).toHaveBeenCalledOnce();
    await user.click(screen.getByTestId('sidebar-rehearsal-packages-btn'));
    expect(actions.onNavigate).toHaveBeenCalledWith('packages');
  });

  it('não oferece convite a quem é só integrante', async () => {
    const user = userEvent.setup();
    render(<AppSidebar {...props()} userRole="member" />);
    await user.click(screen.getByRole('button', { name: /Água Viva/ }));
    expect(screen.getByRole('menuitem', { name: 'Entrar com Código' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Gerar Convite' })).not.toBeInTheDocument();
  });
});
