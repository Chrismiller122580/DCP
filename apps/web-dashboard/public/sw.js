self.addEventListener('push', (event) => {
  let data = { title: 'DCP', body: '' };
  try { data = event.data ? event.data.json() : data; } catch {}
  event.waitUntil(self.registration.showNotification(data.title || 'DCP', {
    body: data.body || '',
    icon: '/brand/cropped-dcp-icon-192x192.png',
    data: { url: data.url || '/admin' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/admin';
  event.waitUntil(clients.openWindow(url));
});
