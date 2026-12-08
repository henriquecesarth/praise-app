import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { PreparationView } from './PreparationView';
import { ReportsView } from './ReportsView';
import { SimpleMarkdown } from './SimpleMarkdown';
import { songsToStudy } from './StudyThisWeek';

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

  it('highlights the newest study and keeps publishing for leaders only', async () => {
    vi.mocked(api.getDevotionals).mockResolvedValue({ items: [study('2', 'Novo'), study('1', 'Antigo')], nextCursor: null });
    render(<PreparationView groupId="min-1" isAdmin={false} />);
    expect(await screen.findByRole('heading', { name: 'Novo' })).toBeTruthy();
    expect(screen.getByText('Estudos anteriores')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publicar estudo' })).toBeNull();
  });

  it('marks people without account and warns about a truncated report', async () => {
    const rate = { confirmed: 0, total: 0 };
    vi.mocked(api.getReport).mockResolvedValue({
      from: '2026-09-01', to: '2026-12-31', truncated: true, totalSchedules: 500,
      confirmations: [{ name: 'Bruno', noAccount: true, schedule: rate, rehearsal: rate, run_through: rate, alignment: rate }],
      participation: [], roles: [], songs: [], artists: [], classifications: [],
    });
    render(<ReportsView groupId="min-1" ministryName="Louvor" />);
    expect(await screen.findByText('sem conta')).toBeTruthy();
    expect(screen.getByText(/Relatório truncado/)).toBeTruthy();
  });

  it('lists each song once, only from the person’s schedules of the next seven days', () => {
    const schedule = (id: string, date: string, confirmed?: boolean) => ({
      id, date, time: '19:00', title: id, participants: [{ id: 'u1', name: 'Ana', role: '', confirmed }],
      songs: [{ id: 'song-1', title: 'A' }, { id: `only-${id}`, title: 'B' }],
    }) as any;
    const now = new Date(2026, 11, 8, 12, 0);
    const result = songsToStudy(
      [schedule('soon', '2026-12-13'), schedule('later', '2026-12-30'), schedule('declined', '2026-12-10', false)],
      'u1', 'Ana', now,
    );
    expect(result.map((r) => r.song.id)).toEqual(['song-1', 'only-soon']);
  });
});
