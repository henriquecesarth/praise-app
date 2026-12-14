import { z } from 'zod';
import type { PushNotificationType } from '../push_notifications/push-notifications.types';
import { AppError } from '../../middleware/error-handler';

export type UserNotificationType =
  | 'schedule_assigned'
  | 'schedule_updated'
  | 'schedule_comment'
  | 'announcement'
  | 'schedule_cancelled'
  | 'prep_event'
  | 'study_published'
  | 'study_reminder';

export interface UserNotificationRecord {
  id: string;
  user_id: string;
  ministry_id: string;
  type: UserNotificationType;
  resource_id: string;
  title: string;
  body: string;
  data?: Record<string, any>;
  dedupe_key: string;
  created_at: string;
  read_at: string | null;
}

/** Server-side delivery state of one list item; never part of the API response. */
export type PushStatus = 'pending' | 'sending' | 'sent' | 'no_device' | 'failed' | 'muted';

/** One event to tell several people about, with the same text. */
export interface NotificationBatch {
  ministryId: string;
  type: UserNotificationType;
  pushType: PushNotificationType;
  resourceId: string;
  title: string;
  body: string;
  recipients: Array<{ userId: string; dedupeKey: string }>;
  /**
   * Set instead of `recipients` when they are only known at send time: whoever the audience rule
   * allows then, each deduplicated by `<prefix>_<userId>`.
   */
  dedupePrefix?: string;
  /**
   * A comment notice carries only who wrote and which schedule. The comment's text is read when the
   * push goes out, so it is never copied into the job or the in-app list, and a deleted one is not sent.
   */
  comment?: { id: string; author: string; conversation: string };
  /** Extra routing identifiers for the tap (a song, a video). */
  data?: Record<string, string>;
  /** Who caused it: never told, even when grouped with someone else's edit. */
  actorId?: string;
  /** Local date and time before and after a change; either can make it urgent. */
  moments?: Array<{ date: string; time: string }>;
}

export interface NotificationJobRecord extends NotificationBatch {
  id: string;
  status: 'pending' | 'done' | 'failed';
  send_at: string;
  attempts: number;
  version: number;
  created_at: string;
  expires_at: Date;
}

export const NOTIFICATION_CATEGORIES = [
  'schedules',
  'comments',
  'announcements',
  'preparation',
  'studies',
  'reminders',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export type NotificationPreferences = Record<NotificationCategory, boolean>;

export const CATEGORY_OF: Record<UserNotificationType, NotificationCategory> = {
  schedule_assigned: 'schedules',
  schedule_updated: 'schedules',
  schedule_cancelled: 'schedules',
  schedule_comment: 'comments',
  announcement: 'announcements',
  prep_event: 'preparation',
  study_published: 'studies',
  study_reminder: 'reminders',
};

export const updatePreferencesBodySchema = z
  .object(
    Object.fromEntries(NOTIFICATION_CATEGORIES.map((c) => [c, z.boolean().optional()])) as Record<
      NotificationCategory,
      z.ZodOptional<z.ZodBoolean>
    >
  )
  .strict();

export interface NotificationCursorData {
  id: string;
  c: string; // created_at
  u: string; // user_id
}

export function encodeNotificationCursor(data: NotificationCursorData): string {
  return Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
}

export function decodeNotificationCursor(
  token: string,
  expectedUserId: string
): NotificationCursorData {
  try {
    const raw = Buffer.from(token, 'base64url').toString('utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.id || !parsed.c || !parsed.u) {
      throw new Error('Formato de cursor inválido');
    }
    if (parsed.u !== expectedUserId) {
      throw new AppError(403, 'Acesso negado: cursor pertence a outro usuário.', {
        code: 'CROSS_USER_CURSOR_REJECTED',
      });
    }
    return parsed as NotificationCursorData;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(400, 'Token de cursor inválido.');
  }
}

export const listNotificationsQuerySchema = z.object({
  limit: z
    .string()
    .optional()
    .transform((val) => {
      if (!val) return 20;
      const parsed = parseInt(val, 10);
      if (isNaN(parsed) || parsed < 1) return 20;
      return Math.min(parsed, 50);
    }),
  cursor: z.string().trim().optional(),
});

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

export const notificationIdParamSchema = z.object({
  notificationId: z.string().trim().min(1, 'ID da notificação é obrigatório'),
});

export type NotificationIdParam = z.infer<typeof notificationIdParamSchema>;
