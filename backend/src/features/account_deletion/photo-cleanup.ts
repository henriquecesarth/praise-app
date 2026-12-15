import { AccountDeletionRepository } from '../../repositories/AccountDeletionRepository';
import { AvatarStorage, getAvatarStorage } from '../avatars/avatar-storage';

/** Small enough for one scheduler tick: the removals run together, each with its own storage timeout. */
const BATCH = 20;
const MAX_WAIT_MS = 24 * 60 * 60_000;

type PhotoCleanupQueue = Pick<AccountDeletionRepository, 'findDuePhotoCleanups' | 'postponePhotoCleanup' | 'finishPhotoCleanup'>;

/** Removes the photos left behind by account deletions. It never gives up: the wait just stops growing. */
export async function retryPhotoCleanups(
  repository: PhotoCleanupQueue = new AccountDeletionRepository(),
  avatars: () => AvatarStorage | undefined = getAvatarStorage,
  now: Date = new Date()
): Promise<number> {
  const due = await repository.findDuePhotoCleanups(now, BATCH);
  if (due.length === 0) return 0;
  const storage = avatars();
  if (!storage) {
    console.warn(`Armazenamento de fotos indisponível: ${due.length} remoção(ões) de conta excluída aguardando.`);
    return 0;
  }

  // Settled, so one failed write to the queue does not leave the other removals unfinished.
  const results = await Promise.allSettled(
    due.map(async ({ userId, attempts }) => {
      try {
        await storage.delete(userId);
      } catch (error) {
        const wait = Math.min(2 ** Math.min(attempts, 20) * 60_000, MAX_WAIT_MS);
        console.warn(`Remoção de foto de conta excluída falhou (tentativa ${attempts + 1}):`, (error as Error).message);
        await repository.postponePhotoCleanup(userId, attempts + 1, new Date(now.getTime() + wait));
        return false;
      }
      await repository.finishPhotoCleanup(userId);
      return true;
    })
  );
  return results.filter((result) => result.status === 'fulfilled' && result.value).length;
}
