import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

let browser, server
before(async () => {
  server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  browser = await chromium.launch()
})
after(async () => {
  await browser?.close()
  await server?.close()
})

async function workout(t, finished = false) {
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0], viewport: { width: 375, height: 740 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const now = new Date().toISOString()
  const session = {
    id: 1,
    name: 'Upper body',
    startedAt: now,
    finishedAt: finished ? now : null,
    exercises: [
      {
        id: 1,
        exerciseId: 7,
        exerciseName: 'Press',
        settings: [],
        variant: null,
        sets: [{ id: 11, reps: 6, kg: 5, completed: true }],
      },
    ],
  }
  const writes = []
  const events = []
  const api = { session, events, writes, fail: false, delay: null }
  await page.route('**/auth/**', (route) => route.fulfill({ json: { token: 'test', username: 'test', id: 'one' } }))
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/overview') return route.fulfill({ json: { recentSessions: [], programCount: 0 } })
    if (path === '/api/sessions') return route.fulfill({ json: [] })
    if (request.method() === 'PUT') {
      events.push('put')
      const data = request.postDataJSON()
      writes.push(data)
      await api.delay
      if (api.fail) return route.fulfill({ status: 500, json: { detail: 'Save failed' } })
      session.exercises[0].sets = data.exercises[0].sets.map((set, i) => ({ ...set, id: set.id ?? 11 + i }))
      events.push('saved')
    }
    if (request.method() === 'DELETE') {
      events.push('delete')
      return route.fulfill({ status: 204 })
    }
    if (path.endsWith('/finish')) events.push('finish')
    return route.fulfill({ json: session })
  })
  await page.goto('/sessions/1')
  const button = (name) => page.getByRole('button', { name, exact: true })
  return { page, api, button, kg: page.getByLabel('Set 1 kg'), reps: page.getByLabel('Set 1 reps') }
}

test('Finish waits for the current write and saves later edits with the assigned IDs', async (t) => {
  const { page, api, kg, button } = await workout(t)
  const gate = Promise.withResolvers()
  api.delay = gate.promise
  const saving = page.waitForRequest((r) => r.method() === 'PUT')
  await kg.fill('15')
  await button('Add set').click()
  await saving
  await kg.fill('25,5')
  await page.getByLabel('Set 2 reps').fill('12')
  await button('Set 2 done').click()
  await button('Finish workout').click()
  gate.resolve()
  await page.waitForURL('/')
  assert.deepEqual(api.events, ['put', 'saved', 'put', 'saved', 'finish'])
  const sets = api.writes[1].exercises[0].sets
  assert.equal(sets[0].kg, 25.5)
  assert.equal(sets[1].id, 12)
  assert.equal(sets[1].reps, 12)
})

for (const action of ['Done', 'History']) {
  test(action + ' saves the latest edit before navigation', async (t) => {
    const { page, api, kg, button } = await workout(t, action === 'Done')
    await kg.fill('20')
    if (action === 'Done') await button(action).click()
    else await page.getByRole('link', { name: action }).click()
    await page.waitForURL('/sessions')
    assert.deepEqual(api.events, ['put', 'saved'])
    assert.equal(api.session.exercises[0].sets[0].kg, 20)
  })
}

test('Failed save leaves the workout open for retry', async (t) => {
  const { page, api, kg, button } = await workout(t)
  api.fail = true
  await kg.fill('40')
  await button('Finish workout').click()
  await button('Retry save').waitFor()
  assert.deepEqual(api.events, ['put'])
  api.fail = false
  await button('Retry save').click()
  await button('Finish workout').click()
  await page.waitForURL('/')
  assert.deepEqual(api.events, ['put', 'put', 'saved', 'finish'])
})

for (const count of [true, false]) {
  test('Review bodyweight sets with count = ' + count, async (t) => {
    const { page, api, kg, reps, button } = await workout(t)
    await button('Set 1 done').click()
    await kg.fill('')
    await reps.fill('14')
    await button('Finish workout').click()
    await button(count ? 'Count and finish' : 'Keep unchecked').click()
    await page.waitForURL('/')
    const entry = api.session.exercises[0].sets[0]
    assert.equal(entry.completed, count)
    assert.equal(entry.kg, count ? 0 : null)
    assert.equal(entry.reps, 14)
  })
}

test('Delete waits for a pending write and cancels queued edits', async (t) => {
  const { page, api, kg, button } = await workout(t)
  const gate = Promise.withResolvers()
  api.delay = gate.promise
  const saving = page.waitForRequest((r) => r.method() === 'PUT')
  await kg.fill('15')
  await saving
  await kg.fill('25')
  page.once('dialog', (dialog) => dialog.accept())
  await button('Delete').click()
  gate.resolve()
  await page.waitForURL('/sessions')
  assert.deepEqual(api.events, ['put', 'saved', 'delete'])
})

test('A missing workout opens History after sign-in', async (t) => {
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0] })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.route('**/auth/**', (route) =>
    route.request().url().endsWith('/me')
      ? route.fulfill({ status: 401 })
      : route.fulfill({ json: { id: 'one', username: 'test', token: 'test' } }),
  )
  await page.route('**/api/sessions/999', (route) => route.fulfill({ status: 404, json: { detail: 'Session not found.' } }))
  await page.route('**/api/sessions', (route) => route.fulfill({ json: [] }))
  await page.goto('/sessions/999')
  await page.getByLabel('Email').fill('test@example.com')
  await page.getByLabel('Password', { exact: true }).fill('example-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL('/sessions')
  await page.getByText('No workouts logged yet.').waitFor()
})

test('Rest continues after reload and has an in-app alert on HTTP', async (t) => {
  const { page, button } = await workout(t)
  await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { value: false }))
  await page.reload()
  await page.getByLabel('Rest seconds for Press').fill('2')
  await button('Start rest').click()
  await page.getByText(/In-app alert only/).waitFor()
  await page.reload()
  await page.getByText('Rest complete').waitFor()
  await button('Dismiss').click()
  assert.equal(await page.locator('.rest-timer').count(), 0)
})

test('Viewing another variation in History does not change rotation', async (t) => {
  const { page, api, button } = await workout(t, true)
  const original = api.session.exercises[0]
  Object.assign(original, { slotId: 40, variant: 0, selected: true })
  api.session.exercises.push({
    ...original,
    id: 2,
    variant: 1,
    exerciseName: 'Push-ups',
    exerciseId: 8,
    selected: false,
    sets: [{ id: 12, kg: 0, reps: 12, completed: true }],
  })
  await page.reload()
  await button('B · Push-ups (1)').click()
  assert.equal(await page.getByLabel('Set 1 reps').inputValue(), '12')
  await button('Done').click()
  await page.waitForURL('/sessions')
  assert.deepEqual(api.events, [])
})
