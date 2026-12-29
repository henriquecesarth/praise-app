import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdateNotice } from './UpdateNotice';
import { PWA_STALE_EVENT, PWA_UPDATE_EVENT } from '../pwa';
import { registerUpdateBlocker, resetUpdateGuardForTests } from '../utils/update_guard';

const announce = (updateSW = vi.fn().mockResolvedValue(undefined)) => {
  act(() => { window.dispatchEvent(new CustomEvent(PWA_UPDATE_EVENT, { detail: { updateSW } })); });
  return updateSW;
};

describe('UpdateNotice', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); resetUpdateGuardForTests(); });

  it('stays out of sight until a new version is announced, then offers it without reloading by itself', () => {
    render(<UpdateNotice pollMs={100} />);
    expect(screen.queryByTestId('pwa-update-notice')).toBeNull();
    const updateSW = announce();
    expect(screen.getByTestId('pwa-update-notice')).toHaveTextContent('Nova versão disponível');
    expect(updateSW).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(updateSW).toHaveBeenCalledWith(true);
  });

  it('is postponed while something is busy and appears as soon as it ends', () => {
    let busy = true;
    registerUpdateBlocker(() => busy);
    render(<UpdateNotice pollMs={100} />);
    announce();
    expect(screen.queryByTestId('pwa-update-notice')).toBeNull();
    busy = false;
    act(() => { vi.advanceTimersByTime(150); });
    expect(screen.getByTestId('pwa-update-notice')).toBeInTheDocument();
  });

  it('checks again when "Atualizar" is tapped: busy by then means no update and a hint', () => {
    let busy = false;
    registerUpdateBlocker(() => busy);
    render(<UpdateNotice pollMs={10_000} />);
    const updateSW = announce();
    busy = true; // started editing after the notice appeared, before the poll noticed
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(updateSW).not.toHaveBeenCalled();
  });

  it('a lazy screen that failed to load (stale files) turns the same notice on and reloads only when asked', () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
    render(<UpdateNotice pollMs={100} />);
    act(() => { window.dispatchEvent(new CustomEvent(PWA_STALE_EVENT)); });
    expect(screen.getByTestId('pwa-update-notice')).toHaveTextContent('Uma tela não carregou');
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('can be dismissed, and a new announcement brings it back', () => {
    render(<UpdateNotice pollMs={100} />);
    announce();
    fireEvent.click(screen.getByRole('button', { name: 'Dispensar aviso de atualização' }));
    expect(screen.queryByTestId('pwa-update-notice')).toBeNull();
    announce();
    expect(screen.getByTestId('pwa-update-notice')).toBeInTheDocument();
  });
});
