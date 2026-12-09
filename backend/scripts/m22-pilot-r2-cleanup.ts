// Homologation only (not committed). Same rules as m22-e2-r2-cleanup.ts, also covering .mp3: removes ONLY the keys of
// the recordings listed in E2R2_INVENTORY and proves with HeadObject that they are gone. No listing, no wildcards.
import { readFileSync } from 'node:fs';
import { HeadObjectCommand } from '@aws-sdk/client-s3';
import { MAX_DIRECT_ATTEMPTS, STEM_IDS } from '../src/features/ministry_audio/ministry-audio.schema';
import { getR2DevelopmentConfig } from '../src/features/ministry_audio/r2-development-config';

async function run() {
  const file = process.env.E2R2_INVENTORY;
  if (process.env.M22C_R2_LIVE_TESTS !== '1' || process.env.VERCEL || process.env.NODE_ENV === 'production' || !file) {
    console.log('BLOCKED');
    process.exitCode = 2;
    return;
  }
  const inventory = JSON.parse(readFileSync(file, 'utf8')) as { runId: string; entries: { ministryId: string; recordingId: string }[] };
  if (!inventory.entries.length || !inventory.entries.every((e) => /^m22e2r2-[a-f0-9-]{36}-s[1-8]-[ab]$/.test(e.ministryId) &&
      /^[a-f0-9]{64}$/.test(e.recordingId) && e.ministryId.startsWith(`m22e2r2-${inventory.runId}-`))) {
    console.log('REFUSED');
    process.exitCode = 2;
    return;
  }
  const { R2StemStorage, createR2Client } = await import('../src/features/ministry_audio/r2-storage');
  const config = getR2DevelopmentConfig(process.env);
  const storage = new R2StemStorage(config);
  const client = createR2Client(config);
  const keys = inventory.entries.flatMap(({ ministryId, recordingId }) => STEM_IDS.flatMap((stem) => ['wav', 'mp3'].flatMap((ext) => [
    `objects/ministry-audio/${ministryId}/${recordingId}/${stem}.${ext}`,
    ...Array.from({ length: MAX_DIRECT_ATTEMPTS }, (_, i) => `staging/ministry-audio/${ministryId}/${recordingId}/${stem}/${i + 1}.${ext}`),
  ])));
  const exists = async (key: string): Promise<boolean> => {
    try {
      await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
      return true;
    } catch (error) {
      if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return false;
      throw error;
    }
  };
  let before = 0;
  let removeFailed = 0;
  let stillPresentOrUnverified = 0;
  for (const key of keys) {
    if (await exists(key).catch(() => false)) before++;
    await storage.remove(key).catch(() => { removeFailed++; });
  }
  for (const key of keys) if (await exists(key).catch(() => true)) stillPresentOrUnverified++;
  const ok = removeFailed === 0 && stillPresentOrUnverified === 0;
  console.log(`${ok ? 'PASS' : 'FAIL'} keys=${keys.length} presentBefore=${before} removeFailed=${removeFailed} stillPresentOrUnverified=${stillPresentOrUnverified}`);
  if (!ok) process.exitCode = 1;
}

void run().catch(() => {
  console.error('FAIL cleanup');
  process.exitCode = 1;
});
