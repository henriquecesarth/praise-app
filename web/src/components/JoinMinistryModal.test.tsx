import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../api';
import { JoinMinistryModal } from './JoinMinistryModal';

const join = async (error: unknown) => {
  vi.spyOn(api, 'joinMinistryByCode').mockRejectedValue(error);
  render(<JoinMinistryModal isOpen onClose={vi.fn()} onSuccess={vi.fn()} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ABC123' } });
  fireEvent.submit(screen.getByRole('textbox').closest('form')!);
};

describe('joining by invite code', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('tells whom to talk to when the plan has no room for another member', async () => {
    await join(new ApiError('Limite de membros do plano atingido (10/10).', 403, { code: 'PLAN_MEMBER_QUOTA_REACHED' }));
    expect(await screen.findByText(/limite de integrantes do plano atual\. Entre em contato com o líder/)).toBeTruthy();
  });

  it('keeps the server message for the other refusals', async () => {
    await join(new ApiError('Este código de convite expirou.', 400));
    expect(await screen.findByText('Este código de convite expirou.')).toBeTruthy();
  });
});
