self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))

self.addEventListener('push', (event) => {
  const proposal = event.data?.json()
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
  if (proposal?.type === 'rest' && Number.isSafeInteger(proposal.sessionId) && uuid.test(proposal.timerId)) {
    event.waitUntil(self.registration.showNotification('Rest complete', {
      body: 'Time for your next set.',
      tag: 'rest-' + proposal.timerId,
      data: { sessionId: proposal.sessionId },
    }))
    return
  }
  const startsAt = Date.parse(proposal?.startsAt)
  if (!uuid.test(proposal?.teamId) || !uuid.test(proposal?.timeId) || !Number.isFinite(startsAt)) return

  const url = new URL('/teams/' + proposal.teamId, self.location.origin)
  url.searchParams.set('time', proposal.startsAt)
  const day = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
  const when = `${day.format(startsAt)} at ${time.format(startsAt)}`
  const proposer = typeof proposal.proposedBy === 'string' ? proposal.proposedBy.trim() : ''
  event.waitUntil(self.registration.showNotification('New team training time', {
    body: proposer ? `${proposer} proposed ${when}` : when,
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
