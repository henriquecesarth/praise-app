// Homologation only (not committed). Measures the R2 development bucket from this machine and from a Vercel PREVIEW probe
// with the same presigned URLs. Creates its own test objects under probe/r2-latency/<runId>/ and removes them.
// env: PROBE_JS (probe.js path), PROBE_DIR (linked dir), PROBE_DEPLOYMENT (preview URL), PROBE_OUT (result file).
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getR2DevelopmentConfig } from '../src/features/ministry_audio/r2-development-config';

type Result = { ms: number; reused: boolean; bytes: number; status?: number; error?: string };
type Answer = { region: string; invocation: number; idleBeforeMs: number | null; bursts: Result[][] };

async function main() {
  const { PROBE_JS, PROBE_DIR, PROBE_DEPLOYMENT, PROBE_OUT } = process.env;
  if (!PROBE_JS || !PROBE_DIR || !PROBE_DEPLOYMENT || !PROBE_OUT || process.env.NODE_ENV === 'production' || process.env.VERCEL) throw new Error('BLOCKED');
  const { createR2Client } = await import('../src/features/ministry_audio/r2-storage');
  const config = getR2DevelopmentConfig(process.env);
  const client = createR2Client(config);
  const prefix = `probe/r2-latency/${randomUUID()}`;
  const small = Array.from({ length: 6 }, (_, i) => `${prefix}/${i}`);
  const big = `${prefix}/big`;
  const local = require(PROBE_JS) as { run: (body: unknown) => Promise<Answer> };
  const heads = async () => Promise.all(small.map(async (Key) => ({ method: 'HEAD', url: await getSignedUrl(client, new HeadObjectCommand({ Bucket: config.bucket, Key }), { expiresIn: 300 }) })));
  const gets = async () => [{ method: 'GET', url: await getSignedUrl(client, new GetObjectCommand({ Bucket: config.bucket, Key: big }), { expiresIn: 300 }) }];

  const remote = (body: unknown): Answer | { failed: string } => {
    const file = join(PROBE_DIR, 'body.json');
    writeFileSync(file, JSON.stringify(body));
    const out = spawnSync(`vercel curl /api/probe --deployment ${PROBE_DEPLOYMENT} -- --silent --max-time 70 --request POST --header "content-type: application/json" --data @body.json`,
      { cwd: PROBE_DIR, shell: true, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
    writeFileSync(file, '{}'); // the URLs do not stay on disk
    const start = out.stdout?.indexOf('{"region"') ?? -1;
    if (start < 0) return { failed: `exit ${out.status}: ${(out.stdout || out.stderr || '').replace(/https?:\/\/\S+/g, '<url>').slice(0, 200)}` };
    return JSON.parse(out.stdout.slice(start, out.stdout.lastIndexOf('}') + 1)) as Answer;
  };

  const report: Record<string, unknown>[] = [];
  const summarize = (where: string, phase: string, answer: Answer | { failed: string }) => {
    if ('failed' in answer) { report.push({ where, phase, failed: answer.failed }); console.log(where, phase, 'FAILED', answer.failed); return; }
    const all = answer.bursts.flat();
    const times = all.filter((r) => r.status === 200).map((r) => r.ms).sort((a, b) => a - b);
    const q = (p: number) => times.length ? times[Math.min(times.length - 1, Math.floor(p * times.length))] : null;
    const failures = all.filter((r) => r.status !== 200).map((r) => `${r.error ?? r.status}@${r.ms}ms${r.reused ? ' reused' : ''}`);
    const burstsFailed = answer.bursts.filter((b) => b.some((r) => r.status !== 200)).length;
    const line = { where, phase, region: answer.region, idleBeforeMs: answer.idleBeforeMs, bursts: answer.bursts.length, burstsFailed, requests: all.length,
      reused: all.filter((r) => r.reused).length, p50: q(0.5), p95: q(0.95), max: q(1), bytes: all.reduce((s, r) => s + r.bytes, 0), failures };
    report.push(line);
    console.log(JSON.stringify(line));
  };
  const both = async (phase: string, make: () => Promise<{ method: string; url: string }[]>, extra: Record<string, number>) => {
    summarize('vercel-preview', phase, remote({ targets: await make(), ...extra }));
    summarize('this-pc', phase, await local.run({ targets: await make(), ...extra }));
  };

  try {
    for (const Key of small) await client.send(new PutObjectCommand({ Bucket: config.bucket, Key, Body: randomBytes(1024) }));
    await client.send(new PutObjectCommand({ Bucket: config.bucket, Key: big, Body: randomBytes(15_870_745) }));
    await both('head-6x50-back-to-back', heads, { rounds: 50 });
    await both('head-6x2-gap-20s', heads, { rounds: 2, gapMs: 20_000 });
    for (let i = 1; i <= 5; i++) {
      await new Promise((r) => setTimeout(r, 90_000));
      await both(`head-6-after-90s-idle-${i}`, heads, { rounds: 1 });
    }
    await both('get-16MB-x5', gets, { rounds: 5, timeoutMs: 30_000 });
  } finally {
    let left = 0;
    for (const Key of [...small, big]) {
      await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key })).catch(() => {});
      await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key })).then(() => { left++; }, (e) => { if (e?.$metadata?.httpStatusCode !== 404) left++; });
    }
    console.log(`cleanup ${left === 0 ? 'PASS' : 'FAIL'} objects=7 leftOrUnverified=${left} prefix=${prefix}`);
    writeFileSync(PROBE_OUT, JSON.stringify(report, null, 1));
  }
}

void main().catch((error) => { console.error('FAIL', String(error?.message ?? error).replace(/https?:\/\/\S+/g, '<url>')); process.exitCode = 1; });
