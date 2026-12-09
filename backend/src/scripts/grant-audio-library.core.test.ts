import { describe, expect, it } from 'vitest';
import { buildAudioLibraryGrant, parseAudioLibraryArgs } from './grant-audio-library.core';
import { isAudioLibraryEnabled, withPublicAudioLibrary } from '../features/ministry_audio/audio-library-access';

describe('grant-audio-library: argumentos', () => {
  it('exige ministério, autor e motivo', () => {
    expect(() => parseAudioLibraryArgs(['min_1', 'admin'])).toThrow(/Uso/);
    expect(() => parseAudioLibraryArgs(['min_1', ' ', 'motivo'])).toThrow(/grantedBy/);
    expect(() => parseAudioLibraryArgs(['min_1', 'admin', ' '])).toThrow(/reason/);
    expect(() => parseAudioLibraryArgs(['a/b', 'admin', 'motivo'])).toThrow(/ministryId/);
  });

  it('reconhece --revoke e --allow-production em qualquer posição', () => {
    expect(parseAudioLibraryArgs(['--revoke', 'min_1', 'admin', 'fim do piloto', '--allow-production'])).toEqual({
      ministryId: 'min_1', grantedBy: 'admin', reason: 'fim do piloto', revoke: true, allowProduction: true,
    });
  });

  it('monta o rastro com quem, quando e por quê', () => {
    const request = parseAudioLibraryArgs(['min_1', 'admin', 'piloto']);
    expect(buildAudioLibraryGrant(request, new Date('2026-12-09T10:00:00Z'))).toEqual({
      enabled: true, granted_by: 'admin', granted_at: '2026-12-09T10:00:00.000Z', reason: 'piloto',
    });
    expect(buildAudioLibraryGrant({ ...request, revoke: true }, new Date()).enabled).toBe(false);
  });
});

describe('habilitação da biblioteca: fail-closed', () => {
  it('só enabled === true habilita', () => {
    expect(isAudioLibraryEnabled({ audio_library: { enabled: true } })).toBe(true);
    for (const value of [undefined, null, false, 'true', 1, {}, { enabled: 'true' }, { enabled: false }]) {
      expect(isAudioLibraryEnabled({ audio_library: value })).toBe(false);
    }
    expect(isAudioLibraryEnabled(undefined)).toBe(false);
  });

  it('o cliente vê só o booleano, sem o rastro', () => {
    const publicView = withPublicAudioLibrary({ id: 'm', audio_library: { enabled: true, granted_by: 'x', reason: 'y' } });
    expect(publicView).toEqual({ id: 'm', audio_library_enabled: true });
  });
});
