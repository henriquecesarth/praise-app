import { db } from '../lib/firebase';
import type { NotificationBatch, NotificationJobRecord } from '../features/notifications/notification.types';

/** A coalesced job is never pushed further than this from its first event. */
const MAX_COALESCE_MS = 30 * 60_000;
const JOB_TTL_MS = 7 * 24 * 60 * 60_000;

const toDoc = ({ ministryId, type, pushType, resourceId, title, body, actorId, dedupePrefix, data, comment }: NotificationBatch) => ({
  comment: comment ?? null,
  ministry_id: ministryId,
  type,
  push_type: pushType,
  resource_id: resourceId,
  title,
  body,
  actor_id: actorId ?? null,
  dedupe_prefix: dedupePrefix ?? null,
  data: data ?? {},
});

const toRecord = (data: any): NotificationJobRecord => ({
  id: data.id,
  ministryId: data.ministry_id,
  type: data.type,
  pushType: data.push_type,
  resourceId: data.resource_id,
  title: data.title,
  body: data.body,
  actorId: data.actor_id ?? undefined,
  dedupePrefix: data.dedupe_prefix ?? undefined,
  data: data.data ?? {},
  comment: data.comment ?? undefined,
  moments: data.moments ?? [],
  recipients: data.recipients.map((r: any) => ({ userId: r.user_id, dedupeKey: r.dedupe_key })),
  status: data.status,
  send_at: data.send_at,
  attempts: data.attempts,
  version: data.version,
  created_at: data.created_at,
  expires_at: data.expires_at,
});

/**
 * The send queue. `send_at` is both the due time and the lease: claiming a job moves it forward,
 * so a run that dies simply lets it become due again. `version` guards every write after a claim.
 */
export class NotificationJobRepository {
  private readonly col = db.collection('notification_jobs');

  async enqueue(
    id: string,
    batch: NotificationBatch,
    options: { now: Date; delayMs: number; coalesce: boolean }
  ): Promise<void> {
    const ref = this.col.doc(id);
    const nowIso = options.now.toISOString();

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists ? toRecord(snap.data()) : null;

      // The same event again: whatever happened to the first one stands.
      if (current && !options.coalesce) return;

      const open = current?.status === 'pending' ? current : null;
      // For a notice scheduled ahead this is when it becomes due, so waiting does not make it stale.
      const createdAt = open?.created_at ?? new Date(options.now.getTime() + (options.coalesce ? 0 : options.delayMs)).toISOString();
      const recipients = new Map((open?.recipients ?? []).map((r) => [r.userId, r]));
      if (batch.actorId) recipients.delete(batch.actorId);
      for (const recipient of batch.recipients) recipients.set(recipient.userId, recipient);
      const sendAt = Math.min(
        options.now.getTime() + options.delayMs,
        Date.parse(createdAt) + (options.coalesce ? MAX_COALESCE_MS : options.delayMs)
      );

      tx.set(ref, {
        ...toDoc(batch),
        recipients: [...recipients.values()].map((r) => ({ user_id: r.userId, dedupe_key: r.dedupeKey })),
        // The first one is where people still think it is; the last one is where it went.
        moments: [...(open?.moments ?? []), ...(batch.moments ?? [])].slice(-10),
        id,
        status: 'pending',
        send_at: new Date(sendAt).toISOString(),
        attempts: 0,
        version: (current?.version ?? 0) + 1,
        created_at: createdAt,
        expires_at: new Date(options.now.getTime() + options.delayMs + JOB_TTL_MS),
      });
    });
  }

  /** Takes a due job for `leaseMs`; null when it is not due, finished or already taken. */
  async claim(id: string, now: Date, leaseMs: number): Promise<NotificationJobRecord | null> {
    const ref = this.col.doc(id);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const job = snap.exists ? toRecord(snap.data()) : null;
      if (!job || job.status !== 'pending' || job.send_at > now.toISOString()) return null;

      const taken = {
        send_at: new Date(now.getTime() + leaseMs).toISOString(),
        attempts: job.attempts + 1,
        version: job.version + 1,
      };
      tx.update(ref, taken);
      return { ...job, ...taken };
    });
  }

  /** Writes the outcome of a claimed job, unless a newer event changed it in the meantime. */
  async settle(
    job: NotificationJobRecord,
    changes: Partial<Pick<NotificationJobRecord, 'status' | 'send_at' | 'attempts'>>
  ): Promise<void> {
    const ref = this.col.doc(job.id);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.data()?.version !== job.version) return;
      tx.update(ref, changes);
    });
  }

  async listDueIds(now: Date, limit: number): Promise<string[]> {
    const snap = await this.col
      .where('status', '==', 'pending')
      .where('send_at', '<=', now.toISOString())
      .orderBy('send_at')
      .limit(limit)
      .get();
    return snap.docs.map((doc) => doc.id);
  }
}
