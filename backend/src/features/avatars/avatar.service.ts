import { createHash } from 'node:crypto';
import { AppError } from '../../middleware/error-handler';
import { AccountDeletionRepository } from '../../repositories/AccountDeletionRepository';
import { ProfileRepository } from '../../repositories/ProfileRepository';
import { sanitizeAvatarJpeg } from './avatar-jpeg';
import { AvatarStorage, getAvatarStorage } from './avatar-storage';

const versionOf = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex').slice(0, 32);
const noPhoto = () => new AppError(404, 'Foto não encontrada.');

export class AvatarService {
  constructor(
    private readonly storage: () => AvatarStorage | undefined = getAvatarStorage,
    private readonly profiles: ProfileRepository = new ProfileRepository(),
    private readonly deletions: Pick<AccountDeletionRepository, 'isDeletionPending'> = new AccountDeletionRepository()
  ) {}

  async save(userId: string, upload: unknown): Promise<{ avatar_version: string }> {
    if (!Buffer.isBuffer(upload)) {
      throw new AppError(400, 'Envie a foto como image/jpeg.', { code: 'AVATAR_INVALID' });
    }
    const jpeg = sanitizeAvatarJpeg(upload);
    const storage = this.requireStorage();
    const version = versionOf(jpeg);

    await this.profiles.ensureProfile(userId);
    if (!(await this.profiles.setAvatarStored(userId, true))) {
      throw new AppError(404, 'Perfil de usuário não encontrado.');
    }
    await storage.put(userId, jpeg);
    const saved = await this.profiles.setAvatarVersion(userId, version);
    // Checked after writing, so a deletion that started meanwhile leaves no photo behind.
    if (!saved || (await this.deletions.isDeletionPending(userId))) {
      await storage.delete(userId);
      throw new AppError(404, 'Perfil de usuário não encontrado.');
    }
    return { avatar_version: version };
  }

  async remove(userId: string): Promise<void> {
    const storage = this.requireStorage();
    // Hidden first: the photo stops being served even if deleting the object fails.
    await this.profiles.setAvatarVersion(userId, null);
    await storage.delete(userId);
    await this.profiles.setAvatarStored(userId, false);
  }

  /** `body` is null when the caller already holds the current picture. */
  async read(userId: string, ifNoneMatch?: string): Promise<{ etag: string; body: Buffer | null }> {
    const version = await this.profiles.getAvatarVersion(userId);
    const storage = this.storage();
    if (!version || !storage) throw noPhoto();
    if (ifNoneMatch === `"${version}"`) return { etag: ifNoneMatch, body: null };

    const body = await storage.get(userId);
    if (!body) throw noPhoto();
    return { etag: `"${versionOf(body)}"`, body };
  }

  /** The caller's own membership in the ministry is checked by the route. */
  async readMember(ministryId: string, memberId: string, ifNoneMatch?: string) {
    const userId = await this.profiles.findMemberUserId(ministryId, memberId);
    if (!userId) throw noPhoto();
    return this.read(userId, ifNoneMatch);
  }

  private requireStorage(): AvatarStorage {
    const storage = this.storage();
    if (!storage) {
      throw new AppError(503, 'O envio de fotos ainda não está disponível.', { code: 'AVATAR_STORAGE_UNAVAILABLE' });
    }
    return storage;
  }
}
