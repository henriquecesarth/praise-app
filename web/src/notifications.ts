import { pathForSchedule, pathForSong } from './routing';

export type UserNotificationType =
  | 'schedule_assigned'
  | 'schedule_updated'
  | 'schedule_comment'
  | 'announcement'
  | 'schedule_cancelled'
  | 'prep_event'
  | 'study_published'
  | 'study_reminder';

export interface UserNotification {
  id: string;
  ministry_id: string;
  type: UserNotificationType;
  resource_id: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  created_at: string;
  read_at: string | null;
}

export type NotificationCategory =
  | 'schedules'
  | 'comments'
  | 'announcements'
  | 'preparation'
  | 'studies'
  | 'reminders';

export type NotificationPreferences = Record<NotificationCategory, boolean>;

/** Query parameter that says which ministry a link belongs to. */
export const MINISTRY_PARAM = 'ministerio';

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** Where a notification leads. Unknown types go home. */
export function notificationPath(item: UserNotification): string {
  switch (item.type) {
    case 'schedule_assigned':
    case 'schedule_updated':
    case 'schedule_comment':
    case 'prep_event':
      return item.resource_id ? pathForSchedule(item.resource_id) : '/escalas';
    case 'schedule_cancelled':
      return '/escalas';
    case 'study_published':
      return '/preparacao';
    case 'study_reminder': {
      const songId = text(item.data?.songId);
      if (songId) {
        return pathForSong(songId, {
          versionId: text(item.data?.versionId),
          fromScheduleId: item.resource_id,
        });
      }
      return item.resource_id ? pathForSchedule(item.resource_id) : '/escalas';
    }
    default:
      return '/';
  }
}

export function withMinistry(path: string, ministryId: string): string {
  if (!ministryId) return path;
  return `${path}${path.includes('?') ? '&' : '?'}${MINISTRY_PARAM}=${encodeURIComponent(ministryId)}`;
}

/** Set by a tapped push, so the item it came from counts as read. */
export const NOTIFICATION_PARAM = 'aviso';

export function withoutMinistry(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete(MINISTRY_PARAM);
  params.delete(NOTIFICATION_PARAM);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

const VIDEO_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);

/** Only an https YouTube address is offered as a link. */
export function notificationVideoUrl(item: UserNotification): string | null {
  try {
    const url = new URL(text(item.data?.videoUrl));
    return url.protocol === 'https:' && VIDEO_HOSTS.has(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}
