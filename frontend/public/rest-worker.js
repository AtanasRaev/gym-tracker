self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL('/sessions/' + event.notification.data.sessionId, self.location.origin)
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((pages) => {
    const page = pages.find((item) => item.url === url.href)
    return page ? page.focus() : self.clients.openWindow(url.href)
  }))
})
