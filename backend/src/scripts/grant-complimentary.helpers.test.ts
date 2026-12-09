import { describe, expect, it } from 'vitest';
import { isGrantDryRun, resolveGrantTarget, splitGrantArgs } from './grant-complimentary.helpers';

describe('grant-complimentary: dry-run e emulador de Auth', () => {
  it('qualquer valor não vazio de GRANT_DRY_RUN impede a escrita', () => {
    for (const value of ['1', 'true', 'yes', ' 1 ', '0']) expect(isGrantDryRun({ GRANT_DRY_RUN: value })).toBe(true);
    for (const value of [undefined, '', '  ']) expect(isGrantDryRun({ GRANT_DRY_RUN: value })).toBe(false);
  });

  it('aborta com o emulador de Auth ativo, mesmo com --allow-production', () => {
    const env = { FIREBASE_PROJECT_ID: 'louvaio-staging', FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' };
    expect(() => resolveGrantTarget(env, false)).toThrow(/emulador/);
    expect(() => resolveGrantTarget(env, true)).toThrow(/emulador/);
  });
});

describe('grant-complimentary: trava de ambiente', () => {
  it('libera o projeto louvaio-staging', () => {
    const t = resolveGrantTarget({ FIREBASE_PROJECT_ID: 'louvaio-staging' }, false);
    expect(t).toEqual({ projectId: 'louvaio-staging', isStaging: true });
  });

  it('aborta para qualquer outro projeto sem --allow-production', () => {
    expect(() => resolveGrantTarget({ FIREBASE_PROJECT_ID: 'outro-projeto' }, false)).toThrow(/Abortado/);
  });

  it('aborta quando o projeto não está definido', () => {
    expect(() => resolveGrantTarget({}, false)).toThrow(/Abortado/);
    expect(() => resolveGrantTarget({ FIREBASE_PROJECT_ID: '  ' }, false)).toThrow(/Abortado/);
  });

  it('só libera outro projeto com --allow-production explícito', () => {
    const t = resolveGrantTarget({ FIREBASE_PROJECT_ID: 'outro-projeto' }, true);
    expect(t).toEqual({ projectId: 'outro-projeto', isStaging: false });
  });

  it('aborta com emulador ativo, mesmo com allowProduction', () => {
    expect(() => resolveGrantTarget({ FIREBASE_PROJECT_ID: 'louvaio-staging', FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }, true)).toThrow(/emulador/);
  });

  it('separa a flag dos argumentos posicionais', () => {
    expect(splitGrantArgs(['m', 'premium', '--allow-production', 'a'])).toEqual({ positional: ['m', 'premium', 'a'], allowProduction: true });
    expect(splitGrantArgs(['m']).allowProduction).toBe(false);
  });
});
