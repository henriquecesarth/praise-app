import { describe, expect, it } from 'vitest';
import { MODULE_PATHS, parseAppRoute, pathForSchedule, pathForSong, shouldBootstrapSession } from './routing';

describe('application routes', () => {
  it('maps every main module to a stable URL', () => {
    expect(MODULE_PATHS).toEqual({
      dashboard: '/',
      schedules: '/escalas',
      repertoire: '/repertorio',
      cifrador: '/cifras',
      ministry: '/ministerio',
      vocal: '/exercicios-vocais',
      preparation: '/preparacao',
      reports: '/relatorios',
    });
    expect(parseAppRoute('/preparacao')).toMatchObject({ module: 'preparation', isKnown: true });
    expect(parseAppRoute('/relatorios')).toMatchObject({ module: 'reports', isKnown: true });
  });

  it('parses detail deep links and redirects legacy liturgies route to escalas', () => {
    expect(parseAppRoute('/repertorio/song%201')).toMatchObject({ module: 'repertoire', songId: 'song 1' });
    expect(parseAppRoute('/repertorio/song%201', '?version=ver-2&fromSchedule=sch-9')).toMatchObject({
      module: 'repertoire',
      songId: 'song 1',
      songVersionId: 'ver-2',
      fromScheduleId: 'sch-9',
    });
    expect(parseAppRoute('/escalas/schedule-1')).toMatchObject({ module: 'schedules', scheduleId: 'schedule-1' });
    expect(parseAppRoute('/liturgias')).toEqual({
      module: 'schedules',
      redirectTo: '/escalas',
      isKnown: true,
    });
    expect(parseAppRoute('/liturgias/legado-1')).toEqual({
      module: 'schedules',
      redirectTo: '/escalas',
      isKnown: true,
    });
    expect(parseAppRoute('/exercicios-vocais')).toMatchObject({ module: 'vocal', isKnown: true });
    expect(parseAppRoute('/pacotes-ensaio')).toEqual({
      module: 'dashboard',
      isRehearsalPackages: true,
      isKnown: true,
    });
    expect(pathForSong('song 1')).toBe('/repertorio/song%201');
    expect(pathForSong('song 1', { versionId: 'ver-2', fromScheduleId: 'sch-9' })).toBe(
      '/repertorio/song%201?version=ver-2&fromSchedule=sch-9'
    );
    expect(pathForSong('song 1', { versionId: 'ver-2', fromScheduleId: 'sch-9', slotIndex: 1 })).toBe(
      '/repertorio/song%201?version=ver-2&fromSchedule=sch-9&slot=1'
    );
    expect(parseAppRoute('/repertorio/song%201', '?version=ver-2&fromSchedule=sch-9&slot=2')).toMatchObject({
      module: 'repertoire',
      songId: 'song 1',
      songVersionId: 'ver-2',
      fromScheduleId: 'sch-9',
      scheduleSlot: 2,
    });
    expect(parseAppRoute('/repertorio/song%201', '?fromSchedule=sch-9&slot=-1').scheduleSlot).toBeUndefined();
    expect(parseAppRoute('/repertorio/song%201', '?fromSchedule=sch-9&slot=abc').scheduleSlot).toBeUndefined();
    expect(pathForSchedule('schedule/1')).toBe('/escalas/schedule%2F1');
  });

  it('marks unknown paths without treating them as a valid dashboard route', () => {
    expect(parseAppRoute('/nao-existe').isKnown).toBe(false);
  });

  it('requires session bootstrap for direct vocal access until the session is verified', () => {
    expect(shouldBootstrapSession(false)).toBe(true);
    expect(shouldBootstrapSession(true)).toBe(false);
  });
});
