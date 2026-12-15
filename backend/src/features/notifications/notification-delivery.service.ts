import { createHash } from 'crypto';
import { config } from '../../config/unifiedConfig';
import { nowInFortaleza } from '../../lib/local-date';
import { NotificationJobRepository } from '../../repositories/NotificationJobRepository';
import { NotificationPreferenceRepository } from '../../repositories/NotificationPreferenceRepository';
import { NotificationRepository } from '../../repositories/NotificationRepository';
import { ScheduleRepository } from '../../repositories/ScheduleRepository';
import { PushNotificationService, PushOutcome } from '../push_notifications/push-notification.service';
import { Audience, resolveAudience } from './notification-audience';
import { isImminent, isUrgent, quietEnd } from './quiet-hours';
import { CATEGORY_OF, NotificationBatch, NotificationJobRecord, PushStatus } from './notification.types';

const LEASE_MS = 60_000;
const COALESCE_MS = 5 * 60_000;
const STALE_MS = 24 * 60 * 60_000;
const MAX_ATTEMPTS = 5;
const TICK_LIMIT = 20;
const TICK_BUDGET_MS = 40_000;
const PREVIEW_CHARS = 120;

/** One line of at most `PREVIEW_CHARS` characters, never cutting an emoji in half. */
export const commentPreview = (content: string): string => {
  const chars = [...content.replace(/\s+/g, ' ').trim()];
  return chars.length <= PREVIEW_CHARS ? chars.join('') : `${chars.slice(0, PREVIEW_CHARS - 1).join('').trimEnd()}…`;
};

const readComment = async (job: NotificationJobRecord): Promise<string | null> =>
  (await new ScheduleRepository().findScheduleComment(job.ministryId, job.resourceId, job.comment!.id))?.content ?? null;

export interface DispatchOptions {
  /** Edits with the same key inside a few minutes become one notice. */
  coalesceKey?: string;
  /** Job identity, when the dedupe keys of two different jobs can coincide. */
  key?: string;
  notBefore?: Date;
}

export type JobResult = 'sent' | 'deferred' | 'retry' | 'failed' | 'skipped';

/** Exponential from one minute (FCM asks for at least that after a 429), with jitter. */
export const backoffMs = (attempts: number, random: number = Math.random()): number =>
  Math.round(60_000 * 2 ** Math.max(0, attempts - 1) * (1 + random / 4));

export class NotificationDelivery {
  constructor(
    private readonly jobs: NotificationJobRepository = new NotificationJobRepository(),
    private readonly inbox: NotificationRepository = new NotificationRepository(),
    private readonly push: PushNotificationService = new PushNotificationService(),
    private readonly audienceOf: (job: NotificationJobRecord) => Promise<Audience> = resolveAudience,
    private readonly options: { schedulerEnabled?: boolean; now?: () => Date } = {},
    private readonly preferences: NotificationPreferenceRepository = new NotificationPreferenceRepository(),
    private readonly commentTextOf: (job: NotificationJobRecord) => Promise<string | null> = readComment
  ) {}

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  /** Holding anything back is only safe when something will come back for it. */
  private get schedulerEnabled(): boolean {
    return this.options.schedulerEnabled ?? config.notificationsSchedulerEnabled;
  }

  /**
   * Queues one event and, unless it has to wait, sends it now.
   * Never throws: a notification must not fail the change that caused it.
   */
  async dispatch(batch: NotificationBatch, options: DispatchOptions = {}): Promise<void> {
    try {
      const id = await this.enqueue(batch, options);
      if (id) await this.process(id);
    } catch (err) {
      console.warn('Falha não-bloqueante ao enfileirar notificação:', err);
    }
  }

  /** Stores the job and returns its id when it is due right away. */
  async enqueue(batch: NotificationBatch, options: DispatchOptions = {}): Promise<string | null> {
    if (batch.recipients.length === 0 && !batch.dedupePrefix) return null;
    const now = this.now();
    const imminent = (batch.moments ?? []).some((m) => isImminent(now, m.date, m.time));
    const coalesce = !!options.coalesceKey && this.schedulerEnabled && !imminent;
    const wait = this.schedulerEnabled && options.notBefore ? options.notBefore.getTime() - now.getTime() : 0;
    const identity = coalesce
      ? `coalesce:${options.coalesceKey}`
      : (options.key ?? batch.dedupePrefix ?? batch.recipients.map((r) => r.dedupeKey).sort().join('|'));
    const id = `job_${createHash('sha256').update(identity, 'utf8').digest('hex')}`;
    const delayMs = coalesce ? COALESCE_MS : Math.max(0, wait);

    await this.jobs.enqueue(id, batch, { now, delayMs, coalesce });
    return delayMs > 0 ? null : id;
  }
  async process(id: string): Promise<JobResult> {
    const now = this.now();
    const job = await this.jobs.claim(id, now, LEASE_MS);
    if (!job) return 'skipped';

    try {
      return await this.send(job, now);
    } catch (err) {
      console.warn(`Falha no envio do job de notificação ${id}:`, err);
      if (job.attempts >= MAX_ATTEMPTS) {
        await this.jobs.settle(job, { status: 'failed' });
        return 'failed';
      }
      await this.jobs.settle(job, { send_at: new Date(now.getTime() + backoffMs(job.attempts)).toISOString() });
      return 'retry';
    }
  }

  private async send(job: NotificationJobRecord, now: Date): Promise<JobResult> {
    // A reminder that missed its time is worth nothing at night or on another day.
    const missed =
      job.type === 'study_reminder' &&
      this.schedulerEnabled &&
      (!!quietEnd(now) || nowInFortaleza(now).date !== nowInFortaleza(new Date(job.created_at)).date);
    if (missed) {
      await this.jobs.settle(job, { status: 'done' });
      return 'skipped';
    }

    const { allowed, event } = await this.audienceOf(job);

    // The in-app list is the record of truth: it is written even when the push has to wait.
    const intended = job.dedupePrefix
      ? [...allowed].map((userId) => ({ userId, dedupeKey: `${job.dedupePrefix}_${userId}` }))
      : job.recipients.filter((r) => allowed.has(r.userId));
    const eligible = intended.filter((r) => !job.dedupePrefix || r.userId !== job.actorId);
    const prefs = await this.preferences.getMany(eligible.map((r) => r.userId));
    const wants = (userId: string) => prefs.get(userId)?.[CATEGORY_OF[job.type]] !== false;
    // Turning a category off stops the push, not the list. A reminder switched off is not even listed.
    const userIds = job.type === 'study_reminder' ? eligible.filter((r) => wants(r.userId)) : eligible;
    const ids = await this.inbox.createMany(
      userIds.map((r) => ({
        user_id: r.userId,
        ministry_id: job.ministryId,
        type: job.type,
        resource_id: job.resourceId,
        title: job.title,
        body: job.body,
        data: { ...job.data, type: job.pushType, ministryId: job.ministryId, resourceId: job.resourceId },
        dedupe_key: r.dedupeKey,
      }))
    );

    if (now.getTime() - Date.parse(job.created_at) > STALE_MS) {
      await this.jobs.settle(job, { status: 'done' });
      return 'skipped';
    }

    const urgent =
      job.type !== 'schedule_comment' &&
      [...(job.moments ?? []), ...(event ? [event] : [])].some((m) => isUrgent(now, m.date, m.time));
    const quietUntil = this.schedulerEnabled && !urgent ? quietEnd(now) : null;
    if (quietUntil) {
      await this.jobs.settle(job, { send_at: quietUntil.toISOString(), attempts: 0 });
      return 'deferred';
    }

    // Read before the push is claimed, so a failed read is simply retried.
    const preview = job.comment ? await this.commentTextOf(job) : null;
    if (job.comment && preview === null) {
      await this.jobs.settle(job, { status: 'done' });
      return 'skipped';
    }
    const chat = job.comment
      ? {
          sender: job.comment.author,
          conversation: job.comment.conversation,
          sentAt: String(Date.parse(job.created_at)),
        }
      : null;

    const claimed = new Set(await this.inbox.claimPush(ids));
    const mine = userIds
      .map((r, i) => ({ userId: r.userId, notificationId: ids[i] }))
      .filter((target) => claimed.has(target.notificationId));
    const targets = mine.filter((target) => wants(target.userId));
    const muted = mine
      .filter((target) => !wants(target.userId))
      .map((target): [string, PushStatus] => [target.notificationId, 'muted']);

    let outcomes: Map<string, PushOutcome>;
    // The provider may ask for a longer pause than our own backoff.
    let askedToWaitMs = 0;
    try {
      outcomes = await this.push.sendBatch(
        targets.map(({ userId, notificationId }) => ({
          userId,
          // A repeat replaces the one on the device. Comments of a schedule share one notification.
          tag:
            job.type === 'schedule_updated' || job.type === 'schedule_comment'
              ? `${job.type}:${job.resourceId}`
              : notificationId,
          ...(chat ? { chat } : {}),
          payload: {
            title: job.title,
            body: preview === null ? job.body : commentPreview(preview),
            data: { ...job.data, type: job.pushType, ministryId: job.ministryId, resourceId: job.resourceId, notificationId },
          },
        })),
        { onRetryAfter: (ms) => { askedToWaitMs = Math.max(askedToWaitMs, ms); } }
      );
    } catch (err) {
      // `sendBatch` handles provider errors itself, so it only throws before anything was sent.
      const released = targets.map((t): [string, PushStatus] => [t.notificationId, 'pending']);
      await this.inbox.setPushStatus(new Map([...released, ...muted]));
      throw err;
    }

    const retry = job.attempts < MAX_ATTEMPTS;
    const statuses = new Map<string, PushStatus>(
      targets.map(({ userId, notificationId }) => {
        const outcome = outcomes.get(userId) ?? 'failed';
        return [notificationId, outcome === 'retry' ? (retry ? 'pending' : 'failed') : outcome];
      })
    );
    await this.inbox.setPushStatus(new Map([...statuses, ...muted]));

    if ([...statuses.values()].includes('pending')) {
      const waitMs = Math.max(backoffMs(job.attempts), askedToWaitMs);
      await this.jobs.settle(job, { send_at: new Date(now.getTime() + waitMs).toISOString() });
      return 'retry';
    }
    await this.jobs.settle(job, { status: 'done' });
    return 'sent';
  }

  /** The scheduler's entry point: due jobs, as many as fit in the time budget. */
  async runDue(): Promise<Record<JobResult, number>> {
    const startedAt = Date.now();
    const summary: Record<JobResult, number> = { sent: 0, deferred: 0, retry: 0, failed: 0, skipped: 0 };
    const seen = new Set<string>();
    const inBudget = () => Date.now() - startedAt <= TICK_BUDGET_MS;
    // Page after page while there is time: after the quiet hours everything is due at once.
    while (inBudget()) {
      const ids = (await this.jobs.listDueIds(this.now(), TICK_LIMIT)).filter((id) => !seen.has(id));
      if (ids.length === 0) break;
      for (const id of ids) {
        if (!inBudget()) break;
        seen.add(id);
        try {
          summary[await this.process(id)]++;
        } catch (err) {
          console.warn(`Falha ao processar o job de notificação ${id}:`, err);
          summary.failed++;
        }
      }
    }
    return summary;
  }
}
