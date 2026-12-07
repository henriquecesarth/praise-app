import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { LoginPage } from './LoginPage';

vi.mock('../api', () => ({ api: { login: vi.fn(), signUp: vi.fn() } }));

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('alterna para o cadastro pelo link, envia o nome e volta ao login', async () => {
    const user = userEvent.setup();
    const onLoginSuccess = vi.fn();
    vi.mocked(api.signUp).mockResolvedValue({ token: 't', user: { id: '1', email: 'a@b.test', name: 'Ana' } } as never);
    render(<LoginPage onLoginSuccess={onLoginSuccess} />);

    expect(screen.queryByLabelText(/Seu Nome/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Criar conta' }));
    await user.type(screen.getByLabelText(/Seu Nome/), 'Ana');
    await user.type(screen.getByLabelText('E-mail'), 'a@b.test');
    await user.type(screen.getByLabelText('Senha'), 'senha123');
    await user.click(screen.getByRole('button', { name: 'Cadastrar Meu Ministério' }));

    expect(api.signUp).toHaveBeenCalledWith('Ana', 'a@b.test', 'senha123');
    expect(api.login).not.toHaveBeenCalled();
    expect(onLoginSuccess).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Entrar na conta' }));
    expect(screen.queryByLabelText(/Seu Nome/)).not.toBeInTheDocument();
  });

  it('mostra o erro da API, limpa ao trocar de modo e mantém mostrar senha', async () => {
    const user = userEvent.setup();
    vi.mocked(api.login).mockRejectedValue(new Error('Credenciais inválidas'));
    render(<LoginPage onLoginSuccess={vi.fn()} />);

    const password = screen.getByLabelText('Senha');
    await user.click(screen.getByRole('button', { name: 'Mostrar senha' }));
    expect(password).toHaveAttribute('type', 'text');

    await user.type(screen.getByLabelText('E-mail'), 'a@b.test');
    await user.type(password, 'errada1');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Credenciais inválidas');

    await user.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
