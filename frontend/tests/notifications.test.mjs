import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

test('Team alerts show the proposer and local time and still accept older messages', async () => {
  const worker = await readFile(new URL('../public/rest-worker.js', import.meta.url), 'utf8')
  const messages = []
  let push
  const self = {
    location: { origin: 'https://gym.example' },
    addEventListener(name, handler) {
      if (name === 'push') push = handler
    },
    registration: {
      async showNotification(title, options) { messages.push(options.body) },
    },
  }
  runInNewContext(worker, { self, URL })

  const proposal = { teamId: crypto.randomUUID(), timeId: crypto.randomUUID(), startsAt: '2030-01-09T02:30:00Z' }
  const start = new Date(proposal.startsAt)
  const day = start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  const time = start.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  for (const message of [{ ...proposal, proposedBy: 'Alex' }, proposal]) {
    push({ data: { json: () => message }, waitUntil() {} })
  }
  assert.deepEqual(messages, [`Alex proposed ${day} at ${time}`, `${day} at ${time}`])
})

test('A rest push shows a notification without an open page and opens the workout', async () => {
  const worker = await readFile(new URL('../public/rest-worker.js', import.meta.url), 'utf8')
  const handlers = new Map()
  const messages = []
  const opened = []
  const self = {
    location: { origin: 'https://gym.example' },
    addEventListener(name, handler) { handlers.set(name, handler) },
    registration: {
      async showNotification(title, options) { messages.push({ title, options }) },
    },
    clients: {
      async matchAll() { return [] },
      async openWindow(url) { opened.push(url) },
    },
  }
  runInNewContext(worker, { self, URL })
  const timerId = crypto.randomUUID()
  let pending
  handlers.get('push')({
    data: { json: () => ({ type: 'rest', sessionId: 12, timerId }) },
    waitUntil(promise) { pending = promise },
  })
  await pending
  assert.equal(messages[0].title, 'Rest complete')
  assert.equal(messages[0].options.tag, 'rest-' + timerId)
  handlers.get('notificationclick')({
    notification: { data: messages[0].options.data, close() {} },
    waitUntil(promise) { pending = promise },
  })
  await pending
  assert.deepEqual(opened, ['https://gym.example/sessions/12'])
})
