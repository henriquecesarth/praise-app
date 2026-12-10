import { describe, it, expect } from 'vitest';
import {
  UserNotification,
  notificationPath,
  notificationVideoUrl,
  withMinistry,
  withoutMinistry,
} from './notifications';

const item = (type: string, extra: Partial<UserNotification> = {}) =>
  ({
    id: 'n', ministry_id: 'm', type, resource_id: 'r1', title: '', body: '', created_at: '', read_at: null,
    ...extra,
  }) as UserNotification;

describe('destino de cada notificação', () => {
  it('segue a tabela de links da web', () => {
    for (const type of ['schedule_assigned', 'schedule_updated', 'schedule_comment', 'prep_event']) {
      expect(notificationPath(item(type))).toBe('/escalas/r1');
    }
    expect(notificationPath(item('schedule_cancelled'))).toBe('/escalas');
    expect(notificationPath(item('study_published'))).toBe('/preparacao');
    expect(notificationPath(item('study_reminder'))).toBe('/escalas/r1');
    expect(notificationPath(item('study_reminder', { data: { songId: 's1', versionId: 'v2' } })))
      .toBe('/repertorio/s1?version=v2&fromSchedule=r1');
    expect(notificationPath(item('announcement'))).toBe('/');
    expect(notificationPath(item('algo_novo'))).toBe('/');
  });

  it('leva e retira o ministério sem perder os outros parâmetros', () => {
    expect(withMinistry('/repertorio/s1?version=v2', 'min b')).toBe('/repertorio/s1?version=v2&ministerio=min%20b');
    expect(withoutMinistry('/repertorio/s1', '?version=v2&ministerio=m')).toBe('/repertorio/s1?version=v2');
    expect(withoutMinistry('/escalas', '?ministerio=m')).toBe('/escalas');
  });

  it('só oferece vídeo https do YouTube', () => {
    const video = (videoUrl: string) => notificationVideoUrl(item('study_reminder', { data: { videoUrl } }));
    expect(video('https://youtu.be/abc')).toBe('https://youtu.be/abc');
    expect(video('http://youtu.be/abc')).toBeNull();
    expect(video('https://youtube.com.evil.test/abc')).toBeNull();
    expect(video('javascript:alert(1)')).toBeNull();
  });
});
