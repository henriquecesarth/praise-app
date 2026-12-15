import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { PreparationView } from './PreparationView';
import { ReportsView, periodRange } from './ReportsView';
import { SimpleMarkdown } from './SimpleMarkdown';

vi.mock('../api', () => ({ api: { getDevotionals: vi.fn(), getReport: vi.fn(), getPersonReport: vi.fn() } }));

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

  it('features the newest study whose week already started, as the Android app does', async () => {
    const ahead = { ...study('3', 'Adiantado'), weekStart: '2999-01-04' };
    vi.mocked(api.getDevotionals).mockResolvedValue({ items: [ahead, study('2', 'Atual')], nextCursor: null });
    render(<PreparationView groupId="min-1" isAdmin={false} />);
    expect(await screen.findByRole('heading', { level: 2, name: 'Atual' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 2, name: 'Adiantado' })).toBeNull();
    expect(screen.getByText('Adiantado')).toBeTruthy();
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

  it('gives writing and editing a study a screen of its own, and goes back to the list', async () => {
    const study = { id: 'd1', title: 'Salmo 23', body: 'Texto do estudo', bibleRef: '', linkUrl: '', weekStart: '2026-12-07', createdAt: '', updatedAt: '' };
    vi.mocked(api.getDevotionals).mockResolvedValue({ items: [study as any], nextCursor: null });
    render(<PreparationView groupId="min-1" isAdmin />);

    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(await screen.findByRole('heading', { name: 'Editar estudo' })).toBeTruthy();
    // Nothing of the list is on screen while editing.
    expect(screen.queryByRole('heading', { name: 'Estudos Bíblicos' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Publicar estudo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '← Voltar aos estudos' }));
    expect(await screen.findByRole('heading', { name: 'Estudos Bíblicos' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publicar estudo' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Publicar estudo' }));
    expect(await screen.findByRole('heading', { name: 'Novo estudo' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Estudos Bíblicos' })).toBeNull();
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
      confirmations: [{ id: 'm2', name: 'Bruno', noAccount: true, roles: ['Baixo'], schedule: none, rehearsal: none, run_through: none, alignment: none }],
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
        { id: 'u1', name: 'Ana', noAccount: false, roles: ['Vocal'], schedule: rate(3, 1, 4), rehearsal: rate(1, 1, 2), run_through: rate(0, 0, 0), alignment: rate(0, 0, 1) },
        { id: 'm2', name: 'Bruno', noAccount: true, roles: [], schedule: rate(0, 0, 4), rehearsal: rate(0, 0, 0), run_through: rate(0, 0, 0), alignment: rate(0, 0, 0) },
      ],
      participation: [{ name: 'Ana', total: 3, roles: [] }, { name: 'Bruno', total: 2, roles: [] }],
    });
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    expect(await screen.findByText('Compromisso da equipe')).toBeTruthy();
    expect(screen.getByText('Escalas no período').previousSibling?.textContent).toBe('4');
    expect(screen.getByText('Confirmação geral').previousSibling?.textContent).toBe('75%');
    expect(screen.getByText('Presença em ensaios').previousSibling?.textContent).toBe('50%');
    expect(screen.getByText('Pessoas escaladas').previousSibling?.textContent).toBe('2');
    expect(screen.getByRole('img', { name: 'Ana, Escala: Confirmou 3 · Recusou 1 · Sem resposta 0. 75% confirmaram.' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Ana, Reunião: Confirmou 0 · Recusou 0 · Sem resposta 1. 0% confirmaram.' })).toBeTruthy();
    expect(screen.getByText('Vocal')).toBeTruthy();
  });

  const withPeople = () => {
    vi.mocked(api.getReport).mockResolvedValue({
      ...emptyReport, totalSchedules: 4,
      confirmations: [
        { id: 'u1', name: 'Ana', noAccount: false, roles: ['Vocal'], schedule: rate(3, 1, 4), rehearsal: rate(1, 1, 2), run_through: rate(0, 0, 0), alignment: rate(0, 0, 1) },
        { id: 'm2', name: 'Bruno', noAccount: true, roles: ['Baixo'], schedule: rate(0, 0, 4), rehearsal: rate(0, 0, 0), run_through: rate(0, 0, 0), alignment: rate(0, 0, 0) },
      ],
      participation: [{ name: 'Ana', total: 3, roles: [] }],
    });
  };
  const sheet = (over: Record<string, unknown> = {}) => ({
    from: '2026-09-01', to: '2026-12-31', truncated: false,
    person: { id: 'u1', name: 'Ana', noAccount: false, roles: ['Vocal', 'Violão'] },
    timesScheduled: 3, schedule: rate(3, 1, 4), rehearsal: rate(1, 1, 2), run_through: rate(0, 0, 0), alignment: rate(0, 0, 1),
    history: [
      { scheduleId: 'a', title: 'Culto de domingo', date: '2026-12-06', roles: ['Vocal'], status: 'declined', events: [] },
      { scheduleId: 'b', title: 'Culto de domingo', date: '2026-12-13', roles: ['Vocal', 'Violão'], status: 'confirmed',
        events: [{ type: 'rehearsal', date: '2026-12-11', status: 'confirmed' }, { type: 'alignment', date: '2026-12-12', status: 'pending' }] },
    ],
    songs: [{ title: 'Grande é o Senhor', artist: 'Adhemar', count: 2 }],
    ...over,
  });

  it('shows the values in a balloon on hover and on keyboard focus, never printed, closed with Escape', async () => {
    withPeople();
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    const bar = await screen.findByRole('img', { name: /Ana, Escala/ });
    expect(bar.getAttribute('tabindex')).toBe('0');
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.mouseEnter(bar);
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toContain('Confirmou 3 · Recusou 1 · Sem resposta 0');
    expect(tip.textContent).toContain('75% confirmaram');
    expect(tip.className).toContain('no-print');
    expect(bar.getAttribute('aria-describedby')).toBe(tip.id);
    // The pointer may travel onto the balloon without closing it; leaving both closes it shortly after.
    fireEvent.mouseLeave(bar);
    fireEvent.mouseEnter(screen.getByRole('tooltip'));
    await new Promise((r) => setTimeout(r, 250));
    expect(screen.getByRole('tooltip')).toBeTruthy();
    fireEvent.mouseLeave(screen.getByRole('tooltip'));
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());

    // Escape dismisses it even when only the mouse is over the bar.
    fireEvent.mouseEnter(bar);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.focus(bar);
    expect(screen.getByRole('tooltip').textContent).toContain('75% confirmaram');
    fireEvent.keyDown(bar, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.focus(bar);
    fireEvent.blur(bar);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens a person sheet for the same period, with numbers, history and songs, and goes back', async () => {
    withPeople();
    vi.mocked(api.getPersonReport).mockResolvedValue(sheet() as any);
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir ficha de Ana' }));

    expect(await screen.findByRole('heading', { name: 'Ficha de Ana' })).toBeTruthy();
    expect(api.getPersonReport).toHaveBeenCalledWith('min-1', 'u1', '2026-09-01', '2026-12-31');
    expect(screen.getByText('Período: 01/09/2026 a 31/12/2026')).toBeTruthy();
    expect(screen.getByText('Vezes escalada').previousSibling?.textContent).toBe('3');
    expect(screen.getByText('Confirmação nas escalas').previousSibling?.textContent).toBe('75%');
    expect(screen.getByText('Presença em ensaios').previousSibling?.textContent).toBe('50%');
    expect(screen.getByText('Presença em reuniões').previousSibling?.textContent).toBe('0%');
    expect(screen.getByText('Vocal · Violão')).toBeTruthy();

    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('06/12/2026');
    expect(rows[0].textContent).toContain('Recusou');
    expect(rows[1].textContent).toContain('13/12/2026');
    expect(rows[1].textContent).toContain('Confirmou');
    expect(rows[1].textContent).toContain('Sem resposta');
    expect(screen.getByText('Grande é o Senhor')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '← Voltar aos relatórios' }));
    expect(await screen.findByText('Compromisso da equipe')).toBeTruthy();
    expect(api.getReport).toHaveBeenCalledTimes(1);
  });

  it('lets the leader minimize and expand the history, keeping the state exposed to screen readers', async () => {
    withPeople();
    vi.mocked(api.getPersonReport).mockResolvedValue(sheet() as any);
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir ficha de Ana' }));
    const toggle = await screen.findByRole('button', { name: /Histórico de escalas/ });
    const body = document.getElementById('lv-person-history')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe('lv-person-history');
    expect(body.className).not.toContain('closed');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(body.className).toContain('lv-report__fold--closed');
    expect(toggle.textContent).toContain('Expandir');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('prints only the sheet: the title carries name and period while printing, and is restored after', async () => {
    withPeople();
    vi.mocked(api.getPersonReport).mockResolvedValue(sheet() as any);
    document.title = 'LouvAIO';
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir ficha de Ana' }));
    await screen.findByText('Grande é o Senhor');
    // The team report is not rendered at all while the sheet is open.
    expect(screen.queryByText('Compromisso da equipe')).toBeNull();
    window.dispatchEvent(new Event('beforeprint'));
    expect(document.title).toBe('Ficha de Ana — 01/09/2026 a 31/12/2026');
    window.dispatchEvent(new Event('afterprint'));
    expect(document.title).toBe('LouvAIO');
  });

  it('gives a sheet to a person without an account, with no answer columns or rates', async () => {
    withPeople();
    vi.mocked(api.getPersonReport).mockResolvedValue(sheet({
      person: { id: 'm2', name: 'Bruno', noAccount: true, roles: ['Baixo'] },
      timesScheduled: 2,
      history: [{ scheduleId: 'a', title: 'Culto', date: '2026-12-06', roles: ['Baixo'], status: 'pending', events: [] }],
    }) as any);
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir ficha de Bruno' }));
    expect(await screen.findByRole('heading', { name: 'Ficha de Bruno' })).toBeTruthy();
    expect(screen.getByText(/não responde a convites/)).toBeTruthy();
    expect(screen.queryByText('Confirmação nas escalas')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Ensaio' })).toBeNull();
    expect(screen.queryByText('Sem resposta')).toBeNull();
    expect(screen.getByText('06/12/2026')).toBeTruthy();
  });

  it('shows the error of a person that is not found and lets the leader go back', async () => {
    withPeople();
    vi.mocked(api.getPersonReport).mockRejectedValue(new Error('Pessoa não encontrada neste ministério.'));
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir ficha de Ana' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Pessoa não encontrada neste ministério.');
    fireEvent.click(screen.getByRole('button', { name: '← Voltar aos relatórios' }));
    expect(await screen.findByText('Compromisso da equipe')).toBeTruthy();
  });

  it('keeps people without an account at the end of the list, in the order the API sent', async () => {
    withPeople();
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    const names = (await screen.findAllByRole('button', { name: /^Abrir ficha de/ })).map((b) => b.textContent);
    expect(names).toEqual(['Ana', 'Bruno']);
  });

  it('lets the leader retry after a failed request', async () => {
    vi.mocked(api.getReport).mockRejectedValueOnce(new Error('Falhou')).mockResolvedValue(emptyReport);
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText(/escalas até hoje/)).toBeTruthy();
  });

  it('asks for each period up to today, or 30 days ahead on request, within what the API accepts', async () => {
    vi.mocked(api.getReport).mockResolvedValue(emptyReport);
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    await screen.findByText(/escalas até hoje/);
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    expect(vi.mocked(api.getReport).mock.calls[0][2]).toBe(today);

    fireEvent.click(screen.getByRole('button', { name: '12 meses' }));
    await waitFor(() => expect(api.getReport).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('checkbox', { name: /incluir próximos 30 dias/i }));
    await screen.findByText(/inclui as escalas/);

    const [, from, to] = vi.mocked(api.getReport).mock.calls[2];
    expect((Date.parse(to) - Date.parse(from)) / 86_400_000).toBeLessThanOrEqual(366);
    expect((Date.parse(to) - Date.parse(today)) / 86_400_000).toBe(30);
    const span = (range: { from: string; to: string }) =>
      Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000);
    expect(span(periodRange(30))).toBe(30);
    expect(span(periodRange(30, true))).toBe(60);
  });

  it('shows a skeleton under the new title while the studies load', () => {
    vi.mocked(api.getDevotionals).mockReturnValue(new Promise(() => {}));
    render(<PreparationView groupId="min-1" isAdmin={false} />);
    expect(screen.getByRole('heading', { name: 'Estudos Bíblicos' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Carregando estudos' })).toBeTruthy();
  });
});
