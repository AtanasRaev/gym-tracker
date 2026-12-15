self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))

self.addEventListener('push', (event) => {
  const proposal = event.data?.json()
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
  if (!uuid.test(proposal?.teamId) || !uuid.test(proposal?.timeId) || !Number.isFinite(Date.parse(proposal.startsAt))) return

  const url = new URL('/teams/' + proposal.teamId, self.location.origin)
  url.searchParams.set('time', proposal.startsAt)
  event.waitUntil(self.registration.showNotification('New team training time', {
    body: 'Open Gym Tracker to see the proposed time.',
    tag: 'team-time-' + proposal.timeId,
    data: { path: url.pathname + url.search },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data
  const path = Number.isSafeInteger(data?.sessionId) ? '/sessions/' + data.sessionId : data?.path
  if (!path) return
  const url = new URL(path, self.location.origin)
  if (url.origin !== self.location.origin) return
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((pages) => {
    const page = pages.find((item) => item.url === url.href)
    return page ? page.focus() : self.clients.openWindow(url.href)
  }))
})
