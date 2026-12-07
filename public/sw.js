// Service worker di Indispensapp: rende il sito installabile e riceverà le notifiche push.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))

self.addEventListener('push', e => {
  let m = { title: 'Indispensapp', body: 'Qualcosa in dispensa ti reclama 👀', link: './' }
  try { m = { ...m, ...e.data.json() } } catch { /* testo semplice */ }
  e.waitUntil(self.registration.showNotification(m.title, { body: m.body, icon: 'icon-192.png', badge: 'icon-192.png', data: { link: m.link }, tag: m.tag }))
})

self.addEventListener('notificationclick', e => {
  e.notification.close()
  const link = (e.notification.data && e.notification.data.link) || './'
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) { c.navigate(link); return c.focus() } }
    return self.clients.openWindow(link)
  }))
})
