import { describe, it, expect, vi, afterEach } from 'vitest';
import { retryPhotoCleanups } from './photo-cleanup';
import { MemoryAvatarStorage } from '../avatars/avatar-storage';

const NOW = new Date('2026-12-14T12:00:00.000Z');

const queueOf = (due: Array<{ userId: string; attempts: number }>) => ({
  findDuePhotoCleanups: vi.fn(async () => due),
  postponePhotoCleanup: vi.fn(async () => {}),
  finishPhotoCleanup: vi.fn(async () => {}),
});

describe('retry of photos left by account deletions', () => {
  afterEach(() => vi.restoreAllMocks());

  it('removes the photo and drops the entry, and postpones only the one that failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = new MemoryAvatarStorage();
    vi.spyOn(storage, 'delete').mockImplementation(async (id) => {
      if (id === 'bad') throw new Error('R2 down');
    });
    const queue = queueOf([{ userId: 'ok', attempts: 0 }, { userId: 'bad', attempts: 3 }]);

    await expect(retryPhotoCleanups(queue, () => storage, NOW)).resolves.toBe(1);

    expect(queue.finishPhotoCleanup.mock.calls).toEqual([['ok']]);
    expect(queue.postponePhotoCleanup.mock.calls).toEqual([['bad', 4, new Date('2026-12-14T12:08:00.000Z')]]);
  });

  it('keeps trying once a day after many failures', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = new MemoryAvatarStorage();
    vi.spyOn(storage, 'delete').mockRejectedValue(new Error('R2 down'));
    const queue = queueOf([{ userId: 'u1', attempts: 500 }]);

    await retryPhotoCleanups(queue, () => storage, NOW);

    expect(queue.postponePhotoCleanup).toHaveBeenCalledWith('u1', 501, new Date('2026-12-15T12:00:00.000Z'));
  });

  it('leaves the queue as it is while there is no storage, and does not touch it with nothing due', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const queue = queueOf([{ userId: 'u1', attempts: 0 }]);
    await expect(retryPhotoCleanups(queue, () => undefined, NOW)).resolves.toBe(0);
    expect(queue.finishPhotoCleanup).not.toHaveBeenCalled();
    expect(queue.postponePhotoCleanup).not.toHaveBeenCalled();

    const storage = vi.fn();
    await retryPhotoCleanups(queueOf([]), storage, NOW);
    expect(storage).not.toHaveBeenCalled();
  });
});
