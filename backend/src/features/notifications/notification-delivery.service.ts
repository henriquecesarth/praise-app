import { createHash } from 'crypto';
import { config } from '../../config/unifiedConfig';
import { NotificationJobRepository } from '../../repositories/NotificationJobRepository';
import { NotificationRepository } from '../../repositories/NotificationRepository';
import { PushNotificationService, PushOutcome } from '../push_notifications/push-notification.service';
import { Audience, resolveAudience } from './notification-audience';
import { isImminent, isUrgent, quietEnd } from './quiet-hours';
import type { NotificationBatch, NotificationJobRecord, PushStatus } from './notification.types';

const LEASE_MS = 60_000;
const COALESCE_MS = 5 * 60_000;
const STALE_MS = 24 * 60 * 60_000;
const MAX_ATTEMPTS = 5;
const TICK_LIMIT = 20;
const TICK_BUDGET_MS = 40_000;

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
    private readonly options: { schedulerEnabled?: boolean; now?: () => Date } = {}
  ) {}

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  /** Holding anything back is only safe when something will come back for it. */
  private get schedulerEnabled(): boolean {
    return this.options.schedulerEnabled ?? config.notificationsSchedulerEnabled;
  }

  /**
   * Queues one event and, unless it is waiting to be grouped with later edits, sends it now.
   * Never throws: a notification must not fail the change that caused it.
   */
  async dispatch(batch: NotificationBatch, options: { coalesceKey?: string } = {}): Promise<void> {
    if (batch.recipients.length === 0) return;
    try {
      const imminent = (batch.moments ?? []).some((m) => isImminent(this.now(), m.date, m.time));
      const coalesce = !!options.coalesceKey && this.schedulerEnabled && !imminent;
      const identity = coalesce
        ? `coalesce:${options.coalesceKey}`
        : batch.recipients.map((r) => r.dedupeKey).sort().join('|');
      const id = `job_${createHash('sha256').update(identity, 'utf8').digest('hex')}`;

      await this.jobs.enqueue(id, batch, { now: this.now(), delayMs: coalesce ? COALESCE_MS : 0, coalesce });
      if (!coalesce) await this.process(id);
    } catch (err) {
      console.warn('Falha não-bloqueante ao enfileirar notificação:', err);
    }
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
    const { allowed, event } = await this.audienceOf(job);

    // The in-app list is the record of truth: it is written even when the push has to wait.
    const userIds = job.recipients.filter((r) => allowed.has(r.userId));
    const ids = await this.inbox.createMany(
      userIds.map((r) => ({
        user_id: r.userId,
        ministry_id: job.ministryId,
        type: job.type,
        resource_id: job.resourceId,
        title: job.title,
        body: job.body,
        data: { type: job.pushType, ministryId: job.ministryId, resourceId: job.resourceId },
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

    const claimed = new Set(await this.inbox.claimPush(ids));
    const targets = userIds
      .map((r, i) => ({ userId: r.userId, notificationId: ids[i] }))
      .filter((target) => claimed.has(target.notificationId));

    let outcomes: Map<string, PushOutcome>;
    try {
      outcomes = await this.push.sendBatch(
        targets.map(({ userId, notificationId }) => ({
          userId,
          // A repeat replaces the one on the device; separate comments stay separate.
          tag: job.type === 'schedule_updated' ? `${job.type}:${job.resourceId}` : notificationId,
          payload: {
            title: job.title,
            body: job.body,
            data: { type: job.pushType, ministryId: job.ministryId, resourceId: job.resourceId, notificationId },
          },
        }))
      );
    } catch (err) {
      // `sendBatch` handles provider errors itself, so it only throws before anything was sent.
      await this.inbox.setPushStatus(new Map(targets.map((t) => [t.notificationId, 'pending' as const])));
      throw err;
    }

    const retry = job.attempts < MAX_ATTEMPTS;
    const statuses = new Map<string, PushStatus>(
      targets.map(({ userId, notificationId }) => {
        const outcome = outcomes.get(userId) ?? 'failed';
        return [notificationId, outcome === 'retry' ? (retry ? 'pending' : 'failed') : outcome];
      })
    );
    await this.inbox.setPushStatus(statuses);

    if ([...statuses.values()].includes('pending')) {
      await this.jobs.settle(job, { send_at: new Date(now.getTime() + backoffMs(job.attempts)).toISOString() });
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
