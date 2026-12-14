import { messagingAdmin } from '../../lib/firebase';
import { PushDeviceRepository } from '../../repositories/PushDeviceRepository';
import { PushDeviceRecord, PushNotificationPayload, FCM_BATCH_SIZE } from './push-notifications.types';

/** `retry`: the provider said to try again and no device of this person got it. */
export type PushOutcome = 'sent' | 'retry' | 'failed' | 'no_device';

export interface PushItem {
  userId: string;
  payload: PushNotificationPayload;
  /** Android replaces a notification that has the same tag. */
  tag?: string;
  /** A message in a conversation: devices that can, stack them in one notification per tag. */
  chat?: { sender: string; conversation: string; sentAt: string };
}

/** Only these say the token is gone. `invalid-argument` can be our payload, so it keeps the token. */
const DEAD_TOKEN_CODES = new Set([
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered',
]);

const RETRYABLE_CODES = new Set([
  'messaging/message-rate-exceeded',
  'messaging/device-message-rate-exceeded',
  'messaging/server-unavailable',
  'messaging/internal-error',
]);

export class PushNotificationService {
  constructor(
    private readonly pushDeviceRepo: PushDeviceRepository = new PushDeviceRepository(),
    private readonly messagingClient: any = messagingAdmin
  ) {}

  /**
   * Sends each person their message on every active device, up to 500 messages per provider call.
   * Dead tokens are removed. Returns one outcome per person.
   */
  async sendBatch(items: PushItem[], options?: { now?: Date }): Promise<Map<string, PushOutcome>> {
    const outcomes = new Map<string, PushOutcome>(items.map((item) => [item.userId, 'no_device']));
    if (items.length === 0) return outcomes;

    const devices = await this.pushDeviceRepo.getDevicesByUserIds([...outcomes.keys()], { now: options?.now });
    const byUser = new Map(items.map((item) => [item.userId, item]));
    const sends: Array<{ device: PushDeviceRecord; message: Record<string, unknown> }> = [];
    for (const device of devices) {
      const item = byUser.get(device.user_id);
      if (!item) continue;
      const { title, body, data } = item.payload;
      const own = { ...data, title, body, ...(item.tag ? { tag: item.tag } : {}), ...item.chat };
      let message: Record<string, unknown>;
      if (device.platform === 'web') {
        // Data only: the web service worker builds the notification, so it is not shown twice.
        message = { token: device.fcm_token, data: own };
      } else if (item.chat && device.platform === 'android' && device.chat_messages) {
        // Data only: the app builds the conversation notification. High priority, or Doze holds it.
        message = { token: device.fcm_token, data: { ...own, format: 'chat' }, android: { priority: 'high' } };
      } else {
        // Apps that cannot build it get the system notification; private keeps it off a locked screen.
        const android = { ...(item.tag ? { tag: item.tag } : {}), ...(item.chat ? { visibility: 'private' } : {}) };
        message = {
          token: device.fcm_token,
          notification: { title, body },
          data,
          ...(Object.keys(android).length ? { android: { notification: android } } : {}),
        };
      }
      sends.push({ device, message });
    }

    const record = (userId: string, outcome: PushOutcome) => {
      const rank = { no_device: 0, failed: 1, retry: 2, sent: 3 };
      if (rank[outcome] > rank[outcomes.get(userId)!]) outcomes.set(userId, outcome);
    };
    const outcomeOf = (code: string | undefined): PushOutcome =>
      code && RETRYABLE_CODES.has(code) ? 'retry' : 'failed';

    for (let i = 0; i < sends.length; i += FCM_BATCH_SIZE) {
      const chunk = sends.slice(i, i + FCM_BATCH_SIZE);
      let responses: Array<{ success: boolean; error?: { code?: string } }>;
      try {
        responses = (await this.messagingClient.sendEach(chunk.map((s) => s.message))).responses;
      } catch (err) {
        const code = (err as { code?: string }).code;
        for (const { device } of chunk) record(device.user_id, outcomeOf(code));
        continue;
      }

      for (let j = 0; j < chunk.length; j++) {
        const { device } = chunk[j];
        const response = responses[j];
        if (response?.success) {
          record(device.user_id, 'sent');
          continue;
        }
        const code = response?.error?.code;
        record(device.user_id, outcomeOf(code));
        if (code && DEAD_TOKEN_CODES.has(code)) {
          try {
            await this.pushDeviceRepo.deleteDeviceById(device.id);
          } catch {
            // Non-fatal cleanup failure
          }
        }
      }
    }

    return outcomes;
  }
}
