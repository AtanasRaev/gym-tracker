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
