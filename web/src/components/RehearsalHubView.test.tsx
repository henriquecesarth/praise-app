import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { parseAppRoute } from '../routing';
import RehearsalHubView from './RehearsalHubView';
import { AppSidebar } from './AppSidebar';

const song = { songId: 's1', versionId: 'v-a', title: 'Canção', artist: 'Coral', count: 2 };

function view(which: 'hub' | 'songs', handlers: Partial<Parameters<typeof RehearsalHubView>[0]> = {}) {
  return render(
    <RehearsalHubView
      view={which} ministryId="m1" ministryName="Ministério" headerActions={null}
      onOpenExercises={vi.fn()} onOpenSongs={vi.fn()} onOpenSong={vi.fn()} onBack={vi.fn()} {...handlers}
    />,
  );
}

describe('Ensaio tab', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('offers the vocal exercises or the songs with multitrack', () => {
    const onOpenExercises = vi.fn();
    const onOpenSongs = vi.fn();
    view('hub', { onOpenExercises, onOpenSongs });
    fireEvent.click(screen.getByRole('button', { name: /Exercícios vocais/ }));
    fireEvent.click(screen.getByRole('button', { name: /Músicas com multitrack/ }));
    expect(onOpenExercises).toHaveBeenCalledOnce();
    expect(onOpenSongs).toHaveBeenCalledOnce();
    expect(parseAppRoute('/ensaio')).toMatchObject({ module: 'vocal', rehearsalView: 'hub' });
    expect(parseAppRoute('/ensaio/multitracks')).toMatchObject({ module: 'vocal', rehearsalView: 'songs' });
  });

  it('lists the songs of the ministry and opens one', async () => {
    const list = vi.spyOn(api.ministryAudio, 'listSongs').mockResolvedValue({ items: [song], truncated: false });
    const onOpenSong = vi.fn();
    view('songs', { onOpenSong });
    fireEvent.click(await screen.findByRole('button', { name: /Canção.*Coral · 2 multitracks/ }));
    expect(onOpenSong).toHaveBeenCalledWith(song);
    expect(list).toHaveBeenCalledWith('m1', expect.any(AbortSignal));
  });

  it('says when there is none, and lets a failed request be repeated', async () => {
    vi.spyOn(api.ministryAudio, 'listSongs')
      .mockRejectedValueOnce(new Error('falhou'))
      .mockResolvedValue({ items: [], truncated: false });
    view('songs');
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Nenhuma música com multitrack ainda.')).toBeTruthy();
  });

  it('offers no local rehearsal packages when the product flag is off', () => {
    vi.stubEnv('VITE_LOCAL_REHEARSAL_PACKAGES', '0');
    render(
      <AppSidebar
        open onToggle={vi.fn()} user={{ name: 'Ana', email: 'ana@example.test' }} groups={[]} activeGroup={null}
        userRole="member" current="dashboard" onNavigate={vi.fn()} onSelectGroup={vi.fn()} onCreateGroup={vi.fn()}
        onJoinGroup={vi.fn()} onGenerateInvite={vi.fn()} onLogout={vi.fn()} onShowLicenses={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Ensaio' })).toBeTruthy();
    expect(screen.queryByText('Pacotes de ensaio')).toBeNull();
  });
});
