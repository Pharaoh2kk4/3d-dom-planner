// Service worker «BMS Дом»: показывает уведомление о звонке, когда приложение закрыто.
// Сам он ничего не кэширует и страницами не управляет.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

async function closeCall(tag) {
  for (const note of await self.registration.getNotifications({ tag })) note.close();
}

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* не наше сообщение */ }
  const tag = 'bms-call-' + (data.call_id || 'x');
  event.waitUntil((async () => {
    if (data.type === 'cancel') {
      // Safari требует показывать уведомление на каждый push, поэтому «отбой» показываем на миг и убираем.
      await self.registration.showNotification('Звонок завершён', { tag, silent: true });
      await sleep(600);
      await closeCall(tag);
      return;
    }
    if (data.type === 'missed') {
      await closeCall(tag);
      await self.registration.showNotification('Пропущенный звонок', { body: data.from_name || '', tag: tag + '-missed', data: { url: '/bms-home' } });
      return;
    }
    await self.registration.showNotification('Звонок', {
      body: `${data.from_name || 'Устройство'} ${data.video ? 'звонит по видео' : 'звонит'}`,
      tag, renotify: true, requireInteraction: true, vibrate: [300, 150, 300, 150, 300],
      data: { url: '/bms-home' },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/bms-home';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (client.url.includes('/bms-home') && 'focus' in client) return client.focus();
    }
    return self.clients.openWindow(url);
  })());
});
