import { statSync } from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LicensesView } from './LicensesView';
import { parseAppRoute } from '../routing';

describe('LicensesView', () => {
  it('shows the full chords-db MIT notice', () => {
    render(<LicensesView onNavigateHome={vi.fn()} />);
    expect(screen.getByText(/Copyright \(c\) 2016 David Rubert/)).toBeInTheDocument();
    expect(screen.getAllByText(/Permission is hereby granted/)).toHaveLength(2); // chords-db and the MP3 wrapper
    expect(screen.getAllByText(/WITHOUT WARRANTY OF ANY KIND/)).toHaveLength(2);
  });

  it('credits LAME under the LGPL and serves the licence, the exact source and the changes itself', () => {
    render(<LicensesView onNavigateHome={vi.fn()} />);
    expect(screen.getByText(/coberta pela GNU Library General Public/)).toBeInTheDocument();
    expect(screen.getByText(/Mark Taylor, Takehiro Tominaga/)).toBeInTheDocument();
    expect(screen.getByText(/Copyright \(c\) 2020-2024 arseneyr/)).toBeInTheDocument();
    for (const [name, file] of [
      ['Texto da licença LGPL 2.0', 'LGPL-2.0.txt'],
      ['Código-fonte da versão distribuída do LAME', 'lame-3.100-98db548-source.tar.gz'],
      ['Código de ligação e arquivos de compilação', 'wasm-media-encoders-0.7.0-build-source.tar.gz'],
      ['Modificações no código e como compilar', 'MODIFICACOES.txt'],
    ] as const) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', `/third-party/lame/${file}`);
      expect(statSync(path.join(__dirname, '../../public/third-party/lame', file)).size).toBeGreaterThan(500);
    }
  });

  it('is reachable at /licencas', () => {
    expect(parseAppRoute('/licencas')).toMatchObject({ isLicenses: true, isKnown: true });
  });
});
