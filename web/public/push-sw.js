// Web Push handlers, loaded by the generated service worker (see vite.config.ts).
// The server sends data only; the paths mirror notificationPath() in src/notifications.ts.
(() => {
  const text = (value) => (typeof value === 'string' ? value : '');

  const pathFor = (data) => {
    const id = encodeURIComponent(text(data.resourceId));
    if (data.type === 'announcement') return '/';
    if (data.type === 'study') return '/preparacao';
    if (data.type === 'schedule_cancelled') return '/escalas';
    if (data.type !== 'schedule' && data.type !== 'schedule_comment') return '/';
    if (text(data.songId)) {
      const query = new URLSearchParams();
      if (text(data.versionId)) query.set('version', data.versionId);
      if (id) query.set('fromSchedule', data.resourceId);
      const suffix = query.toString();
      return `/repertorio/${encodeURIComponent(data.songId)}${suffix ? `?${suffix}` : ''}`;
    }
    return id ? `/escalas/${id}` : '/escalas';
  };

  // Always a path of this site: nothing in the message can send the browser elsewhere.
  const urlFor = (data) => {
    const path = pathFor(data);
    const query = new URLSearchParams();
    if (text(data.ministryId)) query.set('ministerio', data.ministryId);
    if (text(data.notificationId)) query.set('aviso', data.notificationId);
    const suffix = query.toString();
    return suffix ? `${path}${path.includes('?') ? '&' : '?'}${suffix}` : path;
  };

  self.addEventListener('push', (event) => {
    let data = {};
    try {
      data = event.data.json().data || {};
    } catch {
      // A push must always show something, or the browser shows its own warning.
    }
    event.waitUntil(show(data));
  });

  // A schedule's comments share one notification, so a new one has to ring again, and one held
  // for the morning must not cover a newer one that arrived first.
  const show = async (data) => {
    const tag = text(data.tag) || text(data.notificationId) || undefined;
    const sentAt = Number(data.sentAt) || 0;
    let shown = {
      title: text(data.title) || 'LouvAIO',
      body: text(data.body),
      data: { url: urlFor(data), ...(sentAt ? { sentAt } : {}) },
    };
    if (tag && sentAt) {
      // A push must show something even if the shown ones cannot be listed.
      const [current] = await self.registration.getNotifications({ tag }).catch(() => []);
      if (current && current.data && current.data.sentAt > sentAt) {
        shown = { title: current.title, body: current.body, data: current.data };
      }
    }
    await self.registration.showNotification(shown.title, {
      body: shown.body,
      tag,
      renotify: Boolean(tag && sentAt),
      icon: '/branding/pwa/icon-192.png',
      data: shown.data,
    });
  };

  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = (event.notification.data && event.notification.data.url) || '/';
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
        const open = windows.find((client) => client.focused) || windows[0];
        // An open app navigates by itself: no reload, so playback and unsaved work survive.
        if (!open) return self.clients.openWindow(url);
        open.postMessage({ type: 'louvaio:open', url });
        return open.focus();
      }),
    );
  });
})();
