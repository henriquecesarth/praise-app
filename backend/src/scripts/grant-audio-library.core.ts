import { splitGrantArgs } from './grant-complimentary.helpers';
import type { AudioLibraryGrant } from '../features/ministry_audio/audio-library-access';

export interface AudioLibraryGrantRequest {
  ministryId: string;
  grantedBy: string;
  reason: string;
  revoke: boolean;
  allowProduction: boolean;
}

export const GRANT_AUDIO_USAGE =
  'Uso: npx ts-node scripts/grant-audio-library.ts <ministryId> <grantedBy> <reason> [--revoke] [--allow-production]';

/** Parses and validates the CLI; throws with a user-facing message. Never touches the network. */
export function parseAudioLibraryArgs(argv: string[]): AudioLibraryGrantRequest {
  const { positional, allowProduction } = splitGrantArgs(argv);
  const revoke = positional.includes('--revoke');
  const args = positional.filter((arg) => arg !== '--revoke');
  if (args.length !== 3) throw new Error(GRANT_AUDIO_USAGE);
  const [ministryId, grantedBy, reason] = args.map((arg) => arg.trim());
  if (!ministryId || /[/\s]/.test(ministryId)) throw new Error('ministryId inválido.');
  if (!grantedBy) throw new Error('grantedBy é obrigatório (quem concede).');
  if (!reason) throw new Error('reason é obrigatório (motivo da concessão).');
  return { ministryId, grantedBy, reason, revoke, allowProduction };
}

export function buildAudioLibraryGrant(request: AudioLibraryGrantRequest, now: Date): AudioLibraryGrant {
  return {
    enabled: !request.revoke,
    granted_by: request.grantedBy,
    granted_at: now.toISOString(),
    reason: request.reason,
  };
}
