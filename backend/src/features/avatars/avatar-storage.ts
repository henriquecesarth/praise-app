import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3';

/** Where profile photos live. Keys are built by the server from the account id. */
export interface AvatarStorage {
  put(userId: string, jpeg: Buffer): Promise<void>;
  get(userId: string): Promise<Buffer | null>;
  delete(userId: string): Promise<void>;
}

const keyOf = (userId: string) => `avatars/${encodeURIComponent(userId)}.jpg`;
const TIMEOUT_MS = 10_000;

export class R2AvatarStorage implements AvatarStorage {
  constructor(
    private readonly bucket: string,
    private readonly client: Pick<S3Client, 'send'>
  ) {}

  async put(userId: string, jpeg: Buffer): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: keyOf(userId), Body: jpeg, ContentType: 'image/jpeg' }),
      { abortSignal: AbortSignal.timeout(TIMEOUT_MS) }
    );
  }

  async get(userId: string): Promise<Buffer | null> {
    try {
      const output = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: keyOf(userId) }), {
        abortSignal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return output.Body ? Buffer.from(await output.Body.transformToByteArray()) : null;
    } catch (error) {
      if (error instanceof S3ServiceException && error.name === 'NoSuchKey') return null;
      throw error;
    }
  }

  /** Succeeds when there is nothing to delete, so it can be repeated. */
  async delete(userId: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: keyOf(userId) }), {
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }
}

/** For local checks against the emulators only; contents vanish with the process. */
export class MemoryAvatarStorage implements AvatarStorage {
  private readonly objects = new Map<string, Buffer>();

  async put(userId: string, jpeg: Buffer): Promise<void> {
    this.objects.set(keyOf(userId), Buffer.from(jpeg));
  }

  async get(userId: string): Promise<Buffer | null> {
    return this.objects.get(keyOf(userId)) ?? null;
  }

  async delete(userId: string): Promise<void> {
    this.objects.delete(keyOf(userId));
  }
}

const BUCKET_NAME = /^louvaio-profile-photos-(staging|production)(-[a-z0-9]+)*$/;

let shared: { storage: AvatarStorage | undefined } | undefined;

/** One storage per process, built on first use. */
export function getAvatarStorage(): AvatarStorage | undefined {
  shared ??= { storage: createAvatarStorage(process.env) };
  return shared.storage;
}

/**
 * The storage configured for this process, or undefined when there is none (photos are then off).
 * A partial or wrong configuration throws: it must never fall back to another bucket.
 */
export function createAvatarStorage(env: NodeJS.ProcessEnv): AvatarStorage | undefined {
  if (env.AVATAR_STORAGE_MEMORY === '1' && env.LOUVAIO_LOCAL_EMULATORS === '1' && !env.VERCEL && !env.VERCEL_ENV) {
    return new MemoryAvatarStorage();
  }

  const accountId = env.AVATAR_R2_ACCOUNT_ID;
  const bucket = env.AVATAR_R2_BUCKET;
  const accessKeyId = env.AVATAR_R2_ACCESS_KEY_ID;
  const secretAccessKey = env.AVATAR_R2_SECRET_ACCESS_KEY;
  if (!accountId && !bucket && !accessKeyId && !secretAccessKey) return undefined;

  if (
    !accountId || !/^[a-f0-9]{32}$/.test(accountId) ||
    !bucket || !BUCKET_NAME.test(bucket) ||
    !accessKeyId || !secretAccessKey ||
    // The photo credential is its own: never the one that reaches the audio files.
    accessKeyId === env.MINISTRY_AUDIO_R2_DEV_ACCESS_KEY_ID
  ) {
    throw new Error('Profile photo storage (AVATAR_R2_*) is incomplete or invalid.');
  }

  return new R2AvatarStorage(
    bucket,
    new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      followRegionRedirects: false,
      credentials: { accessKeyId, secretAccessKey },
    })
  );
}
