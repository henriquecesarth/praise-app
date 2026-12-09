import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { PreparationView } from './PreparationView';
import { ReportsView, periodRange } from './ReportsView';
import { SimpleMarkdown } from './SimpleMarkdown';

vi.mock('../api', () => ({ api: { getDevotionals: vi.fn(), getReport: vi.fn() } }));

const study = (id: string, title: string) => ({
  id, title, body: 'Texto', bibleRef: '', linkUrl: '', weekStart: '2026-12-07',
});

describe('Preparação and reports', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders the markdown subset and shows authored HTML as plain text', () => {
    const { container } = render(<SimpleMarkdown text={'# Tema\n**forte** e *leve*\n- um\n- dois\n<img src=x onerror=alert(1)>'} />);
    expect(container.querySelector('h3')?.textContent).toBe('Tema');
    expect(container.querySelector('strong')?.textContent).toBe('forte');
    expect(container.querySelector('em')?.textContent).toBe('leve');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img');
  });

  it('renders quotes, two heading levels and nested bold/italic written by the editor', () => {
    const { container } = render(
      <SimpleMarkdown text={'## Subtítulo\n\n> Lâmpada para os meus pés\n> e luz para o meu caminho\n\n***ambos*** e **forte com *leve* dentro** e \\*literal\\* e a\\_b'} />,
    );
    expect(container.querySelector('h4')?.textContent).toBe('Subtítulo');
    expect(container.querySelector('blockquote')?.textContent).toBe('Lâmpada para os meus pés e luz para o meu caminho');
    expect(container.querySelector('strong > em')?.textContent).toBe('ambos');
    expect(container.querySelector('strong em')?.textContent).toBeTruthy();
    expect(container.textContent).toContain('*literal*');
    expect(container.textContent).toContain('a_b');
  });

  it('links only http and https addresses, opening them safely, and shows the rest as text', () => {
    const { container } = render(
      <SimpleMarkdown text={'[Bíblia](https://biblia.com/x) e [**forte**](http://a.com) e [perigo](javascript:alert(1)) e [mail](mailto:a@b.com) e [x](data:text/html,x)'} />,
    );
    const links = Array.from(container.querySelectorAll('a'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://biblia.com/x', 'http://a.com/']);
    links.forEach((a) => {
      expect(a.getAttribute('rel')).toBe('noopener noreferrer');
      expect(a.getAttribute('target')).toBe('_blank');
    });
    expect(container.querySelector('a strong')?.textContent).toBe('forte');
    expect(container.textContent).toContain('perigo e mail e x');
    expect(container.textContent).not.toMatch(/\]\(/);
    expect(container.innerHTML).not.toMatch(/href="(javascript|mailto|data):/i);
  });

  it('highlights the newest study and keeps publishing for leaders only', async () => {
    vi.mocked(api.getDevotionals).mockResolvedValue({ items: [study('2', 'Novo'), study('1', 'Antigo')], nextCursor: null });
    render(<PreparationView groupId="min-1" isAdmin={false} />);
    expect(await screen.findByRole('heading', { name: 'Novo' })).toBeTruthy();
    expect(screen.getByText('Estudos anteriores')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publicar estudo' })).toBeNull();
  });

  it('opens the visual editor for leaders and refuses to save a study without text', async () => {
    vi.mocked(api.getDevotionals).mockResolvedValue({ items: [], nextCursor: null });
    const create = vi.fn();
    (api as any).createDevotional = create;
    render(<PreparationView groupId="min-1" isAdmin />);
    fireEvent.click(await screen.findByRole('button', { name: 'Publicar estudo' }));
    expect(await screen.findByRole('textbox', { name: 'Texto' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Negrito' })).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Título' }), { target: { value: 'Salmo 23' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar estudo' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Escreva o texto do estudo.');
    expect(create).not.toHaveBeenCalled();
  });

  const rate = (confirmed: number, declined: number, total: number) => ({ confirmed, declined, total });
  const emptyReport = {
    from: '2026-09-01', to: '2026-12-31', truncated: false, totalSchedules: 0,
    confirmations: [], participation: [], roles: [], songs: [], artists: [], classifications: [],
  };

  it('marks people without account and warns about a truncated report', async () => {
    const none = rate(0, 0, 0);
    vi.mocked(api.getReport).mockResolvedValue({
      ...emptyReport, truncated: true, totalSchedules: 500,
      confirmations: [{ name: 'Bruno', noAccount: true, roles: ['Baixo'], schedule: none, rehearsal: none, run_through: none, alignment: none }],
    });
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    expect(await screen.findByText('sem conta')).toBeTruthy();
    expect(screen.getByText(/Relatório truncado/)).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('shows the four headline numbers and a stacked bar per type for people with an account', async () => {
    vi.mocked(api.getReport).mockResolvedValue({
      ...emptyReport, totalSchedules: 4,
      confirmations: [
        { name: 'Ana', noAccount: false, roles: ['Vocal'], schedule: rate(3, 1, 4), rehearsal: rate(1, 1, 2), run_through: rate(0, 0, 0), alignment: rate(0, 0, 1) },
        { name: 'Bruno', noAccount: true, roles: [], schedule: rate(0, 0, 4), rehearsal: rate(0, 0, 0), run_through: rate(0, 0, 0), alignment: rate(0, 0, 0) },
      ],
      participation: [{ name: 'Ana', total: 3, roles: [] }, { name: 'Bruno', total: 2, roles: [] }],
    });
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    expect(await screen.findByText('Compromisso da equipe')).toBeTruthy();
    expect(screen.getByText('Escalas no período').previousSibling?.textContent).toBe('4');
    expect(screen.getByText('Confirmação geral').previousSibling?.textContent).toBe('75%');
    expect(screen.getByText('Presença em ensaios').previousSibling?.textContent).toBe('50%');
    expect(screen.getByText('Pessoas escaladas').previousSibling?.textContent).toBe('2');
    expect(screen.getByRole('img', { name: 'Ana, Escala: 3 confirmou, 1 recusou, 0 sem resposta' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Ana, Reunião: 0 confirmou, 0 recusou, 1 sem resposta' })).toBeTruthy();
    expect(screen.getByText('Vocal')).toBeTruthy();
  });

  it('lets the leader retry after a failed request', async () => {
    vi.mocked(api.getReport).mockRejectedValueOnce(new Error('Falhou')).mockResolvedValue(emptyReport);
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText(/inclui as escalas/)).toBeTruthy();
  });

  it('asks for each period up to 30 days ahead and never beyond what the API accepts', async () => {
    vi.mocked(api.getReport).mockResolvedValue(emptyReport);
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    await screen.findByText(/inclui as escalas/);
    fireEvent.click(screen.getByRole('button', { name: '12 meses' }));
    await waitFor(() => expect(api.getReport).toHaveBeenCalledTimes(2));
    const [, from, to] = vi.mocked(api.getReport).mock.calls[1];
    expect((Date.parse(to) - Date.parse(from)) / 86_400_000).toBeLessThanOrEqual(366);
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    expect((Date.parse(to) - Date.parse(today)) / 86_400_000).toBe(30);
    const short = periodRange(30);
    expect(Math.round((Date.parse(short.to) - Date.parse(short.from)) / 86_400_000)).toBe(60);
  });

  it('shows a skeleton under the new title while the studies load', () => {
    vi.mocked(api.getDevotionals).mockReturnValue(new Promise(() => {}));
    render(<PreparationView groupId="min-1" isAdmin={false} />);
    expect(screen.getByRole('heading', { name: 'Estudos Bíblicos' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Carregando estudos' })).toBeTruthy();
  });
});
