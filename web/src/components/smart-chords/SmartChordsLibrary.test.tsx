import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SmartChordsLibrary } from './SmartChordsLibrary';
import { clickNew } from './chord-screens.test-helpers';

const renderLibrary = (over: Partial<Parameters<typeof SmartChordsLibrary>[0]> = {}) => {
  const props = {
    smartChords: [], artists: [], search: '', isLoading: false, relationsLoading: false, relationsError: null,
    onImport: vi.fn(), onRetry: vi.fn(), handleCreateNew: vi.fn(), handleSelectChord: vi.fn(), handleSearchChange: vi.fn(),
    ...over,
  };
  render(<SmartChordsLibrary {...props as Parameters<typeof SmartChordsLibrary>[0]} />);
  return props;
};

describe('SmartChordsLibrary header', () => {
  it('has search and a single "+ Nova" entry instead of separate Importar / Criar buttons', () => {
    renderLibrary();
    expect(screen.getByRole('button', { name: '+ Nova cifra' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Importar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Criar Cifra/i })).toBeNull();
  });
  it('"Criar cifra" and "Importar cifra" live inside the menu', () => {
    const props = renderLibrary();
    clickNew('Criar cifra');
    expect(props.handleCreateNew).toHaveBeenCalledOnce();
    clickNew('Importar cifra');
    expect(props.onImport).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('typing in the search is forwarded', () => {
    const props = renderLibrary();
    fireEvent.change(screen.getByLabelText('Buscar cifra'), { target: { value: 'sant' } });
    expect(props.handleSearchChange).toHaveBeenCalled();
  });
});
