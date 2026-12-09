import { resolveFirebaseEnvironment } from '../config/firebase-environment';

export const STAGING_PROJECT_ID = 'louvaio-staging';

type Env = Record<string, string | undefined>;

export interface GrantTarget {
  projectId: string;
  isStaging: boolean;
}

/**
 * Fail-closed: resolve o projeto Firebase efetivo (mesma regra do servidor) e só
 * libera `louvaio-staging`. Qualquer outro projeto exige --allow-production.
 * Emulador ligado também aborta: a escrita não iria para o projeto impresso.
 */
export function resolveGrantTarget(env: Env, allowProduction: boolean): GrantTarget {
  if (env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Abortado: emulador do Firebase ativo; a concessão não iria para o projeto informado.');
  }
  let projectId: string | undefined;
  try {
    projectId = resolveFirebaseEnvironment(env).projectId;
  } catch (err) {
    throw new Error(`Abortado: identidade Firebase inválida (${err instanceof Error ? err.message : 'erro'}).`);
  }
  if (!projectId?.trim()) {
    throw new Error('Abortado: projeto Firebase efetivo não identificado.');
  }
  const isStaging = projectId === STAGING_PROJECT_ID;
  if (!isStaging && !allowProduction) {
    throw new Error(
      `Abortado: projeto Firebase efetivo "${projectId}" não é "${STAGING_PROJECT_ID}". Use --allow-production somente se for intencional.`
    );
  }
  return { projectId, isStaging };
}

/** Fail-closed: qualquer valor não vazio em GRANT_DRY_RUN (1, true, yes...) impede a escrita. */
export function isGrantDryRun(env: Env): boolean {
  return Boolean(env.GRANT_DRY_RUN?.trim());
}

/** Separa a flag --allow-production dos argumentos posicionais. */
export function splitGrantArgs(argv: string[]): { positional: string[]; allowProduction: boolean } {
  const allowProduction = argv.includes('--allow-production');
  return { positional: argv.filter((a) => a !== '--allow-production'), allowProduction };
}
