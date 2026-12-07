import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BottomNav } from './BottomNav';

describe('BottomNav', () => {
  it('offers Início, Escalas, Repertório, Ensaio and the profile tab with an explicit active state', async () => {
    const onSelectModule = vi.fn();
    const user = userEvent.setup();
    render(
      <BottomNav
        currentModule="schedules"
        onSelectModule={onSelectModule}
        profileTab={<button type="button">Perfil</button>}
      />,
    );

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(
      ['Início', 'Escalas', 'Repertório', 'Ensaio', 'Perfil'],
    );
    expect(screen.getByRole('button', { name: 'Escalas' })).toHaveAttribute('aria-current', 'page');
    await user.click(screen.getByRole('button', { name: 'Ensaio' }));
    expect(onSelectModule).toHaveBeenCalledWith('vocal');
  });
});
