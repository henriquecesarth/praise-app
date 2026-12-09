import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DeleteObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import express from 'express';
import { CODEC_PROFILES } from '../src/features/ministry_audio/audio-codec';
import { getR2DevelopmentConfig } from '../src/features/ministry_audio/r2-development-config';
import type { Mp3StemManifest } from '../src/features/ministry_audio/mp3-stream-validator';
import {
  ActivityTracker, apiTimeoutMs, assertLiveIsolation, cleanupJournal, CommandGuard, createJournalFile, EXPECTED_STEPS, GuardViolation, lateWriteSweep,
  LIMITS, MODES, ministryIds, quiesceRun, RANGE_PART_BYTES, signedRequest, updateJournalFile, type Journal, type ModeTag,
  loadHarnessFixture,
} from '../src/scripts/m22c5d-r2-mp3-e2e-core';
import { runMp3Scenarios, type ScenarioEnv } from '../src/scripts/m22c5d-r2-mp3-e2e-scenarios';

// M22-C.5D-C0 — MP3 v2 homologation against the PRIVATE R2 DEVELOPMENT bucket. NOT executed without explicit authorization.
//
// ONE mode per invocation, chosen explicitly (--mode su | --mode rc). The first real run is `su` only; `rc` needs a separate
// authorization after `su` passed and its cleanup was confirmed. Without a valid mode the script prints usage and exits
// without any connection. `--plan` also connects to nothing.
//
// Guarded in code (src/scripts/m22c5d-r2-mp3-e2e-core.ts): isolation environment, exact bucket, exact synthetic keys of this
// run, the five object commands only (no listing), size/object/command/time budgets, signed-URL target, redirects, response
// size and timeout of the client's signed requests. Lives in scripts/, outside the publish build; it opens the MP3 profile
// only in this process's memory after the guard passed. The first failed check stops every later operation; cleanup of the
// journaled keys always runs.

const PLAN = [
  'S0 gate closed by default (no R2 command)',
  'S1 reserve v2, signed PUT audio/mpeg, streaming validation, promotion, receipts+facts, finalize x3 concurrent, reads, idempotent /complete',
  'S4 isolation: other ministry and plain member refused without any R2 command',
  'S2 (--mode rc only) injected CopyObject failure after full verification, resume without reading staging',
  'S3 malformed MP3 with matching SHA-256 rejected (422), nothing promoted, finalize refused',
  'S6 journaled exact-key cleanup, each key then proven absent',
];

const USAGE = 'Usage: m22c5d-r2-mp3-e2e.ts --plan | --mode su | --mode rc   (one mode per run; start with su; rc needs a separate authorization)';

function printPlan(): void {
  console.log('M22-C.5D-C0 plan (no connection is made):');
  for (const line of PLAN) console.log(`  - ${line}`);
  console.log(`  modes (one per run): ${Object.entries(MODES).map(([tag, m]) => `${tag}=${m.read}+${m.promotion} (${EXPECTED_STEPS[tag as ModeTag]} steps)`).join(', ')}; range part ${RANGE_PART_BYTES} B`);
  console.log(`  limits: ${JSON.stringify(LIMITS)}`);
}

class Blocked extends Error {}

/** Exactly `--plan`, or exactly `--mode su|rc`. Anything else is not a run. */
export function parseArgs(argv: readonly string[]): { plan: true } | { mode: ModeTag } | undefined {
  if (argv.length === 1 && argv[0] === '--plan') return { plan: true };
  if (argv.length === 2 && argv[0] === '--mode' && (argv[1] === 'su' || argv[1] === 'rc')) return { mode: argv[1] };
  return undefined;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    console.log(USAGE);
    return 2;
  }
  if ('plan' in args) {
    printPlan();
    return 0;
  }
  const mode = args.mode;
  let bucket: string;
  let config: ReturnType<typeof getR2DevelopmentConfig>;
  try {
    config = getR2DevelopmentConfig(process.env);
    bucket = config.bucket;
    assertLiveIsolation(process.env, bucket);
  } catch {
    throw new Blocked('BLOCKED — the isolation guard or the development bucket configuration was not satisfied. Nothing was contacted.');
  }

  const journalPath = process.env.M22C5D_JOURNAL ?? join(tmpdir(), `m22c5d-r2-${randomUUID()}.journal.json`);
  const run = randomUUID();
  const journal: Journal = { format: 'louvaio.m22c5d-r2-journal', version: 1, runId: run, bucket, entries: [] };
  try {
    // Exclusive creation: an existing file (a previous run's journal) is never touched.
    await createJournalFile(journalPath, journal);
  } catch {
    throw new Blocked('BLOCKED — the journal could not be created exclusively as a new *.journal.json file. Nothing was contacted.');
  }

  // Loaded only after the guard: these read the emulator and project variables at import time.
  const { db } = await import('../src/lib/firebase');
  const { UserRepository } = await import('../src/repositories/UserRepository');
  const { errorHandler } = await import('../src/middleware/error-handler');
  const { createMinistryAudioRouter } = await import('../src/features/ministry_audio/ministry-audio.routes');
  const { R2StemStorage, createR2Client } = await import('../src/features/ministry_audio/r2-storage');
  const users = new UserRepository();

  // Optional M22S3_FIXTURE=web-lame uploads a stem made by the real Web encoder instead of the ffmpeg fixture (same validation).
  const fixture = loadHarnessFixture();
  console.log(`Fixture: ${fixture.source} (${fixture.bytes.length} bytes)`);

  const ids = ministryIds(run);
  console.log(`RUN ${run}  mode=${mode}  bucket-class=development  journal=${journalPath}`);

  const profile = CODEC_PROFILES.mp3_cbr256 as { serverByteValidation: boolean };
  const original = S3Client.prototype.send;
  const deadline = Date.now() + LIMITS.maxRunMs;
  let failures = 0;
  let cleanupFailures = 0;

  const ministries = { a: ids[mode], b: ids[`${mode}x` as 'sux' | 'rcx'] };
  const guard = new CommandGuard(bucket, [ministries.a, ministries.b]);
  (S3Client.prototype as { send: unknown }).send = guard.wrap(original as never);
  const app = express();
  const requests = new ActivityTracker();
  const signed = new ActivityTracker();
  const server: Server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    app.use(requests.middleware());
    app.use(express.json());
    app.use('/api/v1/ministries/:ministryId/audio-library', createMinistryAudioRouter({
      storage: {
        put: async () => { throw new Error('proxy write is not used'); }, verify: async () => { throw new Error('proxy verify is not used'); },
        open: async () => { throw new Error('proxy read is not used'); }, remove: async () => { throw new Error('proxy delete is not used'); },
      },
      directStorage: new R2StemStorage({ ...config, promotion: MODES[mode].promotion, reader: MODES[mode].read, rangePartBytes: RANGE_PART_BYTES, rangeConcurrency: 3 }),
      legacyPublication: true, // the scenarios publish six-stem recordings
    }));
    app.use(errorHandler);

    const adminA = `m22c5d-admin-${randomUUID()}`, memberA = `m22c5d-member-${randomUUID()}`, adminB = `m22c5d-admin-${randomUUID()}`;
    const tokens = {
      adminA: users.generateAuthToken(adminA, 'a@example.test'),
      memberA: users.generateAuthToken(memberA, 'm@example.test'),
      adminB: users.generateAuthToken(adminB, 'b@example.test'),
    };
    const batch = db.batch();
    batch.set(db.collection('ministries').doc(ministries.a), { name: 'C0 A', owner_user_id: adminA, audio_library: { enabled: true, granted_by: 'test', granted_at: '2026-01-01T00:00:00.000Z', reason: 'test' } });
    batch.set(db.collection('ministries').doc(ministries.b), { name: 'C0 B', owner_user_id: adminB, audio_library: { enabled: true, granted_by: 'test', granted_at: '2026-01-01T00:00:00.000Z', reason: 'test' } });
    batch.set(db.collection('ministry_members').doc(`${ministries.a}_${memberA}`), { ministry_id: ministries.a, user_id: memberA, role: 'member', status: 'active' });
    await batch.commit();

    const target = { accountId: config.accountId, bucket, ministries: [ministries.a, ministries.b] };
    const scenarioEnv: ScenarioEnv = {
      mode, ministries, tokens, guard, journal, fixture,
      idempotencyKey: () => randomUUID(),
      setCodec: (open) => { profile.serverByteValidation = open; },
      persistJournal: () => updateJournalFile(journalPath, journal),
      api: async (tenant, path, method, token, body) => {
        return fetch(`${origin}/api/v1/ministries/${tenant}/audio-library${path}`, {
          method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
          body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(apiTimeoutMs(Date.now(), deadline)),
        });
      },
      put: (grant, bytes) => signed.track(async () => (await signedRequest(grant, 'PUT', bytes, target)).status),
      get: (grant) => signed.track(() => signedRequest(grant, 'GET', undefined, target)),
      doc: async (tenant, id) => (await db.collection('ministries').doc(tenant).collection('audio_recordings').doc(id).get()).data(),
    };

    console.log(`--- mode ${mode} (${MODES[mode].read} + ${MODES[mode].promotion})`);
    try {
      const report = await runMp3Scenarios(scenarioEnv);
      for (const step of report.steps) console.log(`${step.pass ? 'PASS' : 'FAIL'}  ${step.scenario}: ${step.step}`);
      const complete = report.steps.length === EXPECTED_STEPS[mode];
      if (!report.ok) console.log('ABORTED  the first failed check stopped every later operation');
      else if (!complete) console.log(`FAIL  expected ${EXPECTED_STEPS[mode]} steps, got ${report.steps.length}`);
      failures += report.failed.length + (report.failed.length === 0 && !complete ? 1 : 0);
    } catch (error) {
      failures += 1;
      console.log(`FAIL  run aborted (${error instanceof GuardViolation ? error.message : 'unexpected error'})`);
    } finally {
      profile.serverByteValidation = false;
      console.log(`R2 commands: ${JSON.stringify(guard.counters)}`);
      // Quiescence is PROVEN before any cleanup command: the run guard is frozen (no new R2 command can leave the process,
      // so a request the client abandoned can only fail from now on), new work is refused, and every command and request
      // already started must have settled. Closing sockets is not accepted as proof.
      server.close();
      const quiet = await quiesceRun(guard, [requests, signed]);
      server.closeAllConnections();
      if (!quiet.quiescent) {
        cleanupFailures += 1;
        console.log(`FAIL  NOT QUIESCENT: ${quiet.pendingCommands} R2 command(s) and ${quiet.pendingWork} request(s) still pending after ${LIMITS.quiesceMs} ms. Cleanup was NOT started and nothing new was begun.`);
        console.log(`Journal preserved. Wait several minutes (an abandoned request may still be applied by R2 late; a second cleanup may be needed), then run: M22C5D_JOURNAL=${journalPath} npx --no-install tsx scripts/m22c5d-r2-mp3-cleanup.ts`);
      } else {
        // S6 — cleanup over the journaled keys only, through its own client and its own budgets (the run guard stays frozen).
        try {
          const client = createR2Client(config);
          guard.authorizeCleanup(client, new CommandGuard(bucket, [ministries.a, ministries.b]));
          const exists = async (key: string) => {
            try { await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key })); return true; }
            catch (error) { if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return false; throw error; }
          };
          const outcome = await cleanupJournal(journal, async (key) => { await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })); }, exists);
          let late = 0;
          try { late = outcome.failed === 0 ? await lateWriteSweep(journal, exists) : 0; } catch { late = -1; }
          const clean = outcome.stillPresent === 0 && outcome.failed === 0 && outcome.removed === outcome.attempted && late === 0;
          if (late !== 0) console.log('A late write (or an unverifiable sweep) needs a second cleanup: wait a few minutes, then run the standalone cleanup with the same journal.');
          console.log(`${clean ? 'PASS' : 'FAIL'}  S6 cleanup: ${outcome.removed}/${outcome.attempted} keys absent, ${outcome.stillPresent} still present, ${outcome.failed} errors, ${late} late writes`);
          if (!clean) cleanupFailures += 1;
        } catch {
          cleanupFailures += 1;
          console.log('FAIL  S6 cleanup could not run');
        }
      }
    }
  } finally {
    // The guarded `send` stays installed for the rest of the process and is frozen: a request the client abandoned can
    // keep running in the service, and must never fall back to an unguarded client. Nothing here restores the original.
    guard.freeze();
    server.close();
    server.closeAllConnections();
  }

  const ok = failures === 0 && cleanupFailures === 0;
  console.log(`${ok ? 'PASS' : 'FAIL'}  M22-C.5D-C0 mode ${mode} (${failures} failing steps, ${cleanupFailures} cleanup problems)`);
  if (cleanupFailures) console.log(`Re-run cleanup with: M22C5D_JOURNAL=${journalPath} npx --no-install tsx scripts/m22c5d-r2-mp3-cleanup.ts`);
  return ok ? 0 : 1;
}

if (require.main === module) {
  void main().then((code) => { process.exitCode = code; }, (error: unknown) => {
    console.error(error instanceof Blocked ? error.message : 'FAIL — M22-C.5D-C0 did not complete. No signed URLs or secrets are printed.');
    process.exitCode = error instanceof Blocked ? 2 : 1;
  });
}
