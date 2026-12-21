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

async function workout(t, finished = false, live = false) {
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
  if (live) await page.addInitScript(() => {
    window.EventSource = class {
      constructor() { window.stream = this }
      close() {}
    }
  })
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

test('Exercise images start hidden and the workout remembers the display choice', async (t) => {
  const { page, api, button } = await workout(t)
  const press = api.session.exercises[0]
  press.imageUrls = ['/press-setup.gif', '/press-finish.gif']
  api.session.exercises.push({ ...press, id: 2, exerciseId: 8, exerciseName: 'Row', imageUrls: [] })
  await page.route(/\/press-(setup|finish)\.gif$/, (route) => route.fulfill({
    contentType: 'image/gif',
    body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'),
  }))
  await page.reload()
  const images = page.getByRole('img', { name: /^Press, image/ })
  await button('Show images').waitFor()
  assert.equal(await images.count(), 0)
  await button('Show images').click()
  await images.first().waitFor()
  assert.equal(await images.count(), 2)
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.workout-exercise-images img'))
    .every((image) => image.naturalWidth > 0))
  await page.reload()
  await button('Hide images').click()
  assert.equal(await images.count(), 0)
  await page.reload()
  await button('Show images').waitFor()
  assert.equal(await images.count(), 0)
  assert.deepEqual(api.events, [])
})

test('The variant picker fits a narrow screen and submits the selected exercise', async (t) => {
  const { page, api, button } = await workout(t)
  await page.setViewportSize({ width: 320, height: 740 })
  const press = 'Barbell Incline Bench Press - Medium Grip'
  await page.route('**/api/overview', (route) => route.fulfill({ json: {
    activeProgram: { id: 1, name: 'Strength', nextWorkoutId: 1, workouts: [{
      id: 1, name: 'Push', exerciseCount: 1, variantSlots: [{ id: 12, variants: [
        { id: 2, exerciseId: 7, exerciseName: press },
        { id: 3, exerciseId: 8, exerciseName: 'Dumbbell Bench Press' },
      ] }],
    }] },
    programCount: 1, recentSessions: [],
  } }))
  let started
  await page.route('**/api/sessions', (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    started = route.request().postDataJSON()
    return route.fulfill({ json: api.session })
  })
  await page.goto('/')
  const select = page.getByRole('combobox', { name: press })
  await page.getByText('Choose exercise variants', { exact: true }).click()
  assert.equal(await select.inputValue(), '')
  const control = await select.boundingBox()
  const picker = await page.locator('.workout-variants').boundingBox()
  assert.ok(control.height >= 44 && control.x >= picker.x && control.x + control.width <= picker.x + picker.width)
  await select.selectOption('3')
  await button('Start Push').click()
  await page.waitForURL('/sessions/1')
  assert.deepEqual(started, { programWorkoutId: 1, variantSelections: { 12: { variantId: 3, exerciseId: 8 } } })
})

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
  await page.getByRole('dialog', { name: 'Rest for Press' }).getByRole('button', { name: 'Cancel' }).click()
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

test('Finish warns about blank exercises and lets the user finish anyway', async (t) => {
  const { page, api, button } = await workout(t)
  const press = api.session.exercises[0]
  Object.assign(press, { slotId: 40, variant: 0, selected: true })
  press.sets[0].targetReps = 6
  api.session.exercises.push(
    { ...press, id: 2, exerciseId: 8, exerciseName: 'Push-ups', variant: 1, selected: false,
      sets: [{ id: 21, reps: null, kg: null, completed: false }] },
    { ...press, id: 3, exerciseId: 9, exerciseName: 'Row', variant: null, slotId: null,
      sets: [{ id: 31, reps: null, kg: null, completed: false }, { id: 32, reps: 8, kg: 0, completed: true }] },
    { ...press, id: 4, exerciseId: 10, exerciseName: 'Curl', variant: null, slotId: null,
      sets: [{ id: 41, reps: null, kg: 5, completed: false }] },
    { ...press, id: 5, exerciseId: 11, exerciseName: 'Squat', variant: null, slotId: null,
      sets: [{ id: 51, reps: null, kg: null, completed: false }] },
  )
  await page.reload()
  const pressPanel = page.locator('section').filter({ has: button('Remove Press') })
  await pressPanel.getByRole('button', { name: 'Set 1 done', exact: true }).click()
  await pressPanel.getByLabel('Set 1 kg').fill('')
  await pressPanel.getByLabel('Set 1 reps').fill('')

  await button('Finish workout').click()
  const warning = page.getByRole('alert').filter({ hasText: 'You skipped these exercises.' })
  await warning.waitFor()
  assert.deepEqual(await warning.getByRole('listitem').allTextContents(), ['Press', 'Squat'])
  await button('Cancel').click()
  await warning.waitFor({ state: 'hidden' })
  assert.equal(new URL(page.url()).pathname, '/sessions/1')
  assert.equal(api.events.includes('finish'), false)

  await button('Finish workout').click()
  await button('Finish anyway').click()
  await page.waitForURL('/')
  assert.equal(api.events.at(-1), 'finish')
  assert.deepEqual(api.writes.at(-1).exercises.flatMap((exercise) => exercise.sets).filter((set) => [11, 51].includes(set.id)), [
    { id: 11, reps: null, kg: null, completed: false },
    { id: 51, reps: null, kg: null, completed: false },
  ])
})

test('Delete waits for a pending write and cancels queued edits', async (t) => {
  const { page, api, kg, button } = await workout(t)
  const gate = Promise.withResolvers()
  api.delay = gate.promise
  const saving = page.waitForRequest((r) => r.method() === 'PUT')
  await kg.fill('15')
  await saving
  await kg.fill('25')
  await button('Delete').click()
  await button('Delete workout').click()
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

test('Completing a set prompts for rest and starts it when a time is set', async (t) => {
  const { page, api, button, kg, reps } = await workout(t)
  await page.clock.setFixedTime(new Date())
  const picker = page.getByRole('dialog', { name: 'Rest for Press' })
  const timer = page.getByRole('timer')
  const done = button('Set 1 done')

  await done.click()
  await kg.fill('20')
  await reps.fill('')
  await done.click()
  await page.getByText('Enter the reps.').waitFor()
  assert.equal(await picker.count(), 0)
  assert.equal(await timer.count(), 0)

  await reps.fill('8')
  await done.click()
  await picker.getByRole('button', { name: 'Cancel' }).click()
  assert.equal(await done.getAttribute('aria-pressed'), 'true')
  assert.equal(await timer.count(), 0)

  await button('Add set').click()
  await button('Set 2 done').click()
  await picker.getByRole('spinbutton', { name: 'Minutes' }).press('ArrowUp')
  const saved = page.waitForResponse((response) => response.request().method() === 'PUT'
    && response.request().postDataJSON().exercises[0].restSeconds === 60)
  await picker.getByRole('button', { name: 'Done' }).click()
  await timer.getByText('Rest 1:00', { exact: true }).waitFor()
  assert.equal((await saved).ok(), true)
  assert.equal(api.writes.at(-1).exercises[0].sets[1].completed, true)

  await button('Stop').click()
  await button('Add set').click()
  await button('Set 3 done').click()
  await timer.getByText('Rest 1:00', { exact: true }).waitFor()
  assert.equal(await picker.count(), 0)
})

test('The active rest timer can subtract 15 seconds and completes at zero', async (t) => {
  const { page, button } = await workout(t)
  await page.clock.setFixedTime(new Date())
  await button('Rest for Press, 00:00').click()
  const seconds = page.getByRole('spinbutton', { name: 'Seconds' })
  await seconds.press('PageUp')
  await seconds.press('PageUp')
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()
  const timer = page.getByRole('timer')
  assert.equal(await timer.count(), 0)

  await button('Start rest').click()
  await timer.getByText('Rest 0:20', { exact: true }).waitFor()
  await button('-15 s').click()
  await timer.getByText('Rest 0:05', { exact: true }).waitFor()
  await button('+15 s').click()
  await timer.getByText('Rest 0:20', { exact: true }).waitFor()
  await button('-15 s').click()
  await button('-15 s').click()
  const complete = page.getByRole('dialog', { name: 'Rest complete' })
  await complete.getByText('0:00', { exact: true }).waitFor()
  assert.equal(await timer.count(), 0)
  assert.equal(await complete.getByRole('button', { name: '-15 s' }).count(), 0)
})

test('Rest continues after reload and opens a centered dialog on HTTP when it ends', async (t) => {
  const { page, button } = await workout(t)
  await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { value: false }))
  await page.reload()
  await button('Rest for Press, 00:00').click()
  await page.getByRole('spinbutton', { name: 'Seconds' }).getByText('02').click()
  await page.getByRole('dialog').getByText('Done').click()
  await button('Start rest').click()
  await page.getByText(/In-app alert only/).waitFor()
  await page.reload()
  const dialog = page.getByRole('dialog', { name: 'Rest complete' })
  await dialog.getByText('0:00', { exact: true }).waitFor()
  const box = await dialog.boundingBox()
  const { width, height } = page.viewportSize()
  assert.ok(Math.abs(box.x + box.width / 2 - width / 2) <= 1)
  assert.ok(Math.abs(box.y + box.height / 2 - height / 2) <= 1)
  assert.equal(await dialog.evaluate((element) => element.matches(':modal')), true)
  await dialog.getByRole('button', { name: '+15 s', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByRole('timer').waitFor()
  await button('Stop').click()
  assert.equal(await page.locator('.rest-timer').count(), 0)
})

test('Rest and team notifications stay independent when both use browser permission', async (t) => {
  const { page, button } = await workout(t)
  let browserKey = null
  let teamReads = 0
  const teamWrites = []
  await page.route('**/api/notifications/push', (route) => {
    const method = route.request().method()
    if (method === 'GET') {
      teamReads++
      return route.fulfill({ json: { publicKey: 'test-key', browserKey, enabled: !!browserKey } })
    }
    browserKey = method === 'PUT' ? route.request().postDataJSON().keys.p256dh : null
    teamWrites.push(method)
    return route.fulfill({ status: 204 })
  })
  await page.addInitScript(() => {
    window.permissionRequests = 0
    Object.defineProperty(Notification, 'permission', { get: () => localStorage.getItem('test-browser-permission') || 'default' })
    Notification.requestPermission = async () => {
      window.permissionRequests++
      localStorage.setItem('test-browser-permission', 'granted')
      return 'granted'
    }
    window.testNotifications = []
    const subscription = {
      toJSON: () => ({ endpoint: 'test-endpoint', keys: { p256dh: localStorage.getItem('device') } }),
      unsubscribe: async () => { localStorage.removeItem('device'); return true },
    }
    const registration = {
      pushManager: {
        getSubscription: async () => localStorage.getItem('device') ? subscription : null,
        subscribe: async () => { localStorage.setItem('device', 'device'); return subscription },
      },
      showNotification: async (title) => window.testNotifications.push(title),
    }
    navigator.serviceWorker.register = async () => registration
    Object.defineProperty(navigator.serviceWorker, 'ready', { get: () => Promise.resolve(registration) })
  })

  const rest = page.getByRole('switch', { name: 'Rest timer', exact: true })
  const team = page.getByRole('switch', { name: 'Team training times', exact: true })
  const teamOn = page.getByRole('switch', { name: 'Team training times', exact: true, checked: true })
  const teamOff = page.getByRole('switch', { name: 'Team training times', exact: true, checked: false })
  await page.goto('/notifications')
  await button('Allow notifications').waitFor()
  assert.equal(await page.getByRole('switch').count(), 0)
  assert.equal(await page.evaluate(() => window.permissionRequests), 0)
  assert.equal(teamReads, 0)
  await button('Allow notifications').click()
  await teamOff.waitFor()
  assert.equal(await rest.isChecked(), false)
  assert.deepEqual(teamWrites, [])
  await team.click()
  await teamOn.waitFor()
  assert.equal(await page.evaluate(() => window.permissionRequests), 1)
  assert.equal(await rest.isChecked(), false)
  await page.reload()
  await teamOn.waitFor()
  assert.equal(await button('Allow notifications').count(), 0)
  // The browser can lose its subscription while the server still has it.
  await page.evaluate(() => localStorage.removeItem('device'))
  await page.reload()
  await page.getByRole('alert').filter({ hasText: 'Turn on Team training times again' }).waitFor()
  await teamOff.waitFor()
  await team.click()
  await teamOn.waitFor()
  assert.equal(await rest.isChecked(), false)
  await page.evaluate(() => localStorage.setItem('device', 'changed'))
  await page.reload()
  await page.getByRole('alert').filter({ hasText: 'Turn on Team training times again' }).waitFor()
  await team.click()
  await teamOn.waitFor()
  await page.reload()
  await teamOn.waitFor()
  await page.clock.install()

  async function finishRest() {
    await page.goto('/sessions/1')
    await page.getByRole('button', { name: /^Rest for Press,/ }).click()
    await page.getByRole('spinbutton', { name: 'Seconds' }).getByText('02', { exact: true }).click()
    await page.getByRole('dialog').getByText('Done', { exact: true }).click()
    await button('Start rest').click()
    await page.clock.fastForward(2500)
    await page.getByRole('dialog', { name: 'Rest complete' }).getByRole('button', { name: 'Dismiss' }).click()
    return page.evaluate(() => window.testNotifications)
  }

  assert.deepEqual(await finishRest(), [])
  await page.getByRole('link', { name: 'Notifications', exact: true }).click()
  await rest.check()
  await team.click()
  await teamOff.waitFor()
  assert.equal(await rest.isChecked(), true)
  assert.deepEqual(teamWrites, ['PUT', 'PUT', 'PUT', 'DELETE'])
  assert.deepEqual(await finishRest(), ['Rest complete'])

  await page.getByRole('link', { name: 'Notifications', exact: true }).click()
  await team.click()
  await teamOn.waitFor()
  await rest.uncheck()
  assert.equal(await team.isChecked(), true)
  assert.deepEqual(teamWrites, ['PUT', 'PUT', 'PUT', 'DELETE', 'PUT'])
  assert.deepEqual(await finishRest(), [])

  // A browser that allowed rest notifications before this setting existed keeps them on.
  await page.evaluate(() => localStorage.removeItem('gym-tracker-rest-notifications'))
  await page.goto('/notifications')
  assert.equal(await rest.isChecked(), true)
})

test('Notification options stay hidden until browser permission is granted', async (t) => {
  const { page, button } = await workout(t)
  await page.addInitScript(() => {
    let permission = 'default'
    Object.defineProperty(Notification, 'permission', { get: () => permission })
    Notification.requestPermission = () => new Promise((resolve) => {
      window.replyToNotificationRequest = (value) => {
        permission = value
        resolve(value)
      }
    })
    window.allowNotificationsInSettings = () => {
      permission = 'granted'
      window.dispatchEvent(new Event('focus'))
    }
  })
  await page.goto('/notifications')
  await button('Allow notifications').click()
  await button('Waiting for browser…').waitFor()
  assert.equal(await button('Waiting for browser…').isDisabled(), true)
  assert.equal(await page.getByRole('switch').count(), 0)

  await page.evaluate(() => window.replyToNotificationRequest('default'))
  await button('Allow notifications').click()
  await button('Waiting for browser…').waitFor()
  await page.evaluate(() => window.replyToNotificationRequest('denied'))
  await page.getByRole('status').filter({ hasText: 'Allow notifications in your browser settings.' }).waitFor()
  assert.equal(await button('Allow notifications').count(), 0)
  assert.equal(await page.getByRole('switch').count(), 0)

  await page.evaluate(() => window.allowNotificationsInSettings())
  await page.getByRole('switch', { name: 'Rest timer', exact: true }).waitFor()
  await page.getByRole('switch', { name: 'Team training times', exact: true }).waitFor()
})

test('Rest timers schedule background alerts, update the deadline and cancel pending delivery', async (t) => {
  const { page, button } = await workout(t)
  const writes = []
  let restEnabled = true
  let scheduleGate
  await page.route('**/api/notifications/push/rest', (route) =>
    route.fulfill({ json: { publicKey: 'test-key', restEnabled } }))
  await page.route('**/api/notifications/push/rest/timers/*', async (route) => {
    const request = route.request()
    writes.push({ method: request.method(), id: new URL(request.url()).pathname.split('/').at(-1),
      body: request.postDataJSON() })
    if (request.method() === 'PUT') await scheduleGate
    return route.fulfill({ status: 204 })
  })
  await page.addInitScript(() => {
    localStorage.setItem('gym-tracker-rest-notifications', 'on')
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' })
    window.testNotifications = []
    const subscription = { toJSON: () => ({ endpoint: 'test-endpoint', keys: { p256dh: 'device' } }) }
    const registration = {
      pushManager: { getSubscription: async () => subscription },
      showNotification: async (title) => window.testNotifications.push(title),
    }
    navigator.serviceWorker.register = async () => registration
    Object.defineProperty(navigator.serviceWorker, 'ready', { get: () => Promise.resolve(registration) })
  })
  await page.goto('/notifications')
  await page.getByText('Alerts can arrive when the app is closed.', { exact: false }).waitFor()
  await page.goto('/sessions/1')
  await page.clock.install()
  await page.getByRole('button', { name: /^Rest for Press,/ }).click()
  await page.getByRole('spinbutton', { name: 'Seconds' }).getByText('30', { exact: true }).click()
  await page.getByRole('dialog').getByText('Done', { exact: true }).click()

  const scheduled = () => page.waitForFunction(() => JSON.parse(sessionStorage.getItem('rest-one'))?.pushScheduled)
  await button('Start rest').click()
  await scheduled()
  assert.equal(writes.length, 1)
  assert.equal(writes[0].method, 'PUT')
  assert.equal(writes[0].body.sessionId, 1)
  assert.ok(writes[0].body.delayMillis > 29_000)

  await button('-15 s').click()
  await scheduled()
  assert.equal(writes[1].id, writes[0].id)
  assert.ok(writes[1].body.delayMillis < 15_000)
  await button('+15 s').click()
  await scheduled()
  assert.equal(writes[2].method, 'DELETE')
  assert.equal(writes[2].id, writes[0].id)
  assert.equal(writes[3].method, 'PUT')
  assert.notEqual(writes[3].id, writes[0].id)
  const cancelled = page.waitForResponse((response) =>
    response.request().method() === 'DELETE' && response.url().endsWith(writes[3].id))
  await button('Stop').click()
  await cancelled

  await button('Start rest').click()
  await scheduled()
  const total = writes.length
  restEnabled = false
  const savedId = writes.at(-1).id
  const restored = page.waitForResponse((response) =>
    response.request().method() === 'PUT' && response.url().endsWith(savedId))
  await page.reload()
  await restored
  await scheduled()
  assert.equal(writes.length, total + 1)
  await page.clock.fastForward(31_000)
  await page.getByRole('dialog', { name: 'Rest complete' }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.testNotifications), [])

  const gate = Promise.withResolvers()
  scheduleGate = gate.promise
  const pending = page.waitForRequest((request) =>
    request.method() === 'PUT' && request.url().includes('/rest/timers/'))
  await page.getByRole('dialog', { name: 'Rest complete' }).getByRole('button', { name: '+15 s', exact: true }).click()
  const request = await pending
  await page.evaluate(() => {
    window.dispatchEvent(new StorageEvent('storage', {
      key: 'gym-tracker-rest-notifications', newValue: 'off',
    }))
  })
  const cancelledAfterOptOut = page.waitForResponse((response) =>
    response.request().method() === 'DELETE' && response.url() === request.url())
  gate.resolve()
  await cancelledAfterOptOut
  assert.equal(writes.at(-1).method, 'DELETE')
  assert.equal(writes.at(-1).id, new URL(request.url()).pathname.split('/').at(-1))
})

test('Rest plays three beeps on HTTP and can stop the sound early', async (t) => {
  const { page, button } = await workout(t)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'isSecureContext', { value: false })
    window.restBeepCount = 0
    window.restSoundStopped = false
    const ramp = AudioParam.prototype.linearRampToValueAtTime
    AudioParam.prototype.linearRampToValueAtTime = function (value, time) {
      if (value > 0) window.restBeepCount++
      return ramp.call(this, value, time)
    }
    const stop = OscillatorNode.prototype.stop
    OscillatorNode.prototype.stop = function (...args) {
      stop.apply(this, args)
      if (!args.length) window.restSoundStopped = true
    }
  })
  await page.reload()
  await page.clock.install()
  await button('Rest for Press, 00:00').click()
  await page.getByRole('spinbutton', { name: 'Seconds' }).getByText('05', { exact: true }).click()
  await page.getByRole('dialog').getByText('Done').click()

  await button('Start rest').click()
  await button('Stop').click()
  await page.clock.fastForward(6000)
  assert.equal(await page.evaluate(() => window.restBeepCount), 0)

  await button('Start rest').click()
  assert.equal(await page.evaluate(() => window.restBeepCount), 0)
  await page.clock.fastForward(6000)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await button('Stop sound').click()
  await page.getByText('Rest complete').waitFor()
  await button('Stop sound').waitFor({ state: 'hidden' })
  assert.deepEqual(await page.evaluate(() => [window.restBeepCount, window.restSoundStopped]), [3, true])

  await button('Dismiss').click()
  await button('Start rest').click()
  await page.reload()
  await page.getByRole('timer').click()
  await page.clock.fastForward(6000)
  await page.getByText('Rest complete').waitFor()
  await button('Stop sound').waitFor()
  await button('Stop sound').waitFor({ state: 'hidden' })
  assert.deepEqual(await page.evaluate(() => [window.restBeepCount, window.restSoundStopped]), [3, false])
  await page.keyboard.press('Escape')
  await page.getByRole('dialog', { name: 'Rest complete' }).waitFor({ state: 'hidden' })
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

test('Rest wheels save minutes and seconds, cap at one hour and allow cancel', async (t) => {
  const { page, api, button } = await workout(t)
  const minutes = page.getByRole('spinbutton', { name: 'Minutes' })
  const seconds = page.getByRole('spinbutton', { name: 'Seconds' })
  const done = page.getByRole('dialog').getByText('Done')
  await button('Rest for Press, 00:00').click()
  await minutes.press('ArrowUp')
  await seconds.evaluate((el) => { el.scrollTop = 30 * 44 })
  await seconds.locator('.selected').filter({ hasText: '30' }).waitFor()
  await done.click()
  await button('Rest for Press, 01:30').click()
  await page.waitForFunction(() => document.querySelectorAll('.rest-wheel')[1].scrollTop === 30 * 44)
  await minutes.press('End')
  await seconds.press('End')
  assert.equal(await seconds.getAttribute('aria-valuenow'), '0')
  await page.getByRole('dialog').getByText('Cancel').click()
  await button('Rest for Press, 01:30').waitFor()
  await button('Finish workout').click()
  await page.waitForURL('/')
  assert.equal(api.writes.at(-1).exercises[0].restSeconds, 90)
})

test('Drag both rest wheels and snap to the nearest row on release', async (t) => {
  const { page, button } = await workout(t)
  await button('Rest for Press, 00:00').click()
  async function drag(name, distance, expected) {
    const wheel = page.getByRole('spinbutton', { name })
    const box = await wheel.boundingBox()
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2 + 44
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y - distance, { steps: 6 })
    await page.mouse.up()
    assert.equal(await wheel.getAttribute('aria-valuenow'), String(expected))
    assert.equal(await wheel.evaluate((el) => el.scrollTop), expected * 44)
  }
  await drag('Minutes', 81, 2)
  await drag('Minutes', -47, 1)
  await drag('Seconds', 213, 5)
  await page.getByRole('dialog').getByText('Done').click()
  await button('Rest for Press, 01:05').waitFor()
})

test('A finger swipe scrolls the seconds wheel independently', async (t) => {
  const { page, button } = await workout(t)
  await button('Rest for Press, 00:00').click()
  const seconds = page.getByRole('spinbutton', { name: 'Seconds' })
  const box = await seconds.boundingBox()
  const client = await page.context().newCDPSession(page)
  const touch = (type, y) => client.send('Input.dispatchTouchEvent', {
    type, touchPoints: y == null ? [] : [{ x: box.x + box.width / 2, y: box.y + y }],
  })
  await touch('touchStart', 180)
  for (let y = 160; y >= 40; y -= 20) await touch('touchMove', y)
  await touch('touchEnd')
  await page.waitForFunction(() => document.querySelectorAll('.rest-wheel')[1].scrollTop >= 44)
  assert.equal(await page.getByRole('spinbutton', { name: 'Minutes' }).getAttribute('aria-valuenow'), '0')
})

for (const program of [false, true]) {
  test(`Superset choices preserve exercise order and variations in the ${program ? 'program' : 'session'}`, async (t) => {
    const { page, api, button } = await workout(t)
    const press = api.session.exercises[0]
    const alternate = { ...press, id: 2, exerciseId: 8, exerciseName: 'Push-ups', variant: 1, slotId: 40, selected: false }
    const row = { ...press, id: 3, exerciseId: 9, exerciseName: 'Row' }
    const curl = { ...press, id: 4, exerciseId: 10, exerciseName: 'Curl' }
    if (program) {
      const plan = { id: 1, name: 'Strength', workouts: [
        { id: 1, name: 'Upper', exercises: [{ ...press, alternates: [alternate] }, row, curl] },
      ] }
      await page.route('**/api/programs/1', (route) => route.fulfill({ json: plan }))
      await page.goto('/programs/1')
    } else {
      Object.assign(press, { slotId: 40, variant: 0, selected: true })
      api.session.exercises.push(alternate, row, curl)
      await page.reload()
    }
    await page.route('**/api/exercises**', (route) => route.fulfill({ json: {
      content: [{ id: 10, name: 'Curl', imageUrls: [], primaryMuscles: [] }], page: { totalPages: 1 },
    } }))
    await button('Superset').last().click()
    await button('Close').click()
    await button('Superset').first().click()
    await button('Cancel').click()
    await button('Superset').first().click()
    await button('Next exercise · Row').click()
    await button('Unlink superset · Row').click()
    await button('Superset').first().click()
    await button('Search for another exercise').click()
    await page.getByRole('searchbox').fill('Curl')
    const saved = page.waitForRequest((req) => req.method() === 'PUT' && req.postDataJSON().name)
    await button('Add Curl').click()
    await button('Unlink superset · Curl').waitFor()
    await button(program ? 'Save program' : 'Finish workout').click()
    const data = (await saved).postDataJSON()
    const exercises = program ? data.workouts[0].exercises : data.exercises
    assert.deepEqual(exercises.map((e) => e.exerciseId), program ? [7, 10, 9, 10] : [7, 8, 10, 9, 10])
    assert.deepEqual(exercises.filter((e) => e.supersetNext).map((e) => e.exerciseId), program ? [7] : [7, 8])
    assert.equal(exercises.at(-1).id, 4)
    assert.equal(exercises.at(-3).id, undefined)
    if (program) assert.equal(exercises[0].alternates[0].exerciseId, 8)
    else assert.equal(exercises.at(-1).sets[0].kg, 5)
  })
}

test('Back and Continue keep workout controls usable when browser prompts are suppressed', async (t) => {
  const { page, api, button, kg } = await workout(t)
  let started = false
  await page.addInitScript(() => { window.confirm = () => false })
  await page.route('**/api/overview', (route) => route.fulfill({ json: {
    activeProgram: { id: 1, name: 'Strength', nextWorkoutId: 2, workouts: [{ id: 2, name: 'Push', exerciseCount: 1 }] },
    programCount: 1, recentSessions: [],
    inProgress: started ? { ...api.session, completedSetCount: 0 } : null,
  } }))
  await page.route('**/api/sessions', (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    started = true
    return route.fulfill({ json: api.session })
  })
  await page.goto('/')
  await button('Start Push').first().click()
  await kg.waitFor()
  await page.goBack()
  await page.getByRole('link', { name: 'Continue' }).click()
  await button('Delete').click()
  await button('Cancel').click()
  assert.deepEqual(api.events, [])
  await button('Add set').click()
  await page.getByLabel('Set 2 reps').waitFor()
  await button('Rest for Press, 00:00').click()
  await button('Cancel').click()
  await button('Remove Press').click()
  await page.keyboard.press('Escape')
  assert.equal(await kg.inputValue(), '5')
  await button('Remove Press').click()
  await button('Remove exercise').click()
  await page.getByText('Add an exercise to start logging.').waitFor()
  await button('Delete').click()
  await button('Delete workout').click()
  await page.waitForURL('/sessions')
  assert.equal(api.events.filter((e) => e === 'delete').length, 1)
})

test('A session event updates a clean workout and keeps unsaved edits', async (t) => {
  const { page, api, kg } = await workout(t, false, true)
  await kg.waitFor()
  api.session.name = 'New workout'
  const notify = () => page.evaluate(() => window.stream.onmessage({ data: 'sessions/1' }))
  await notify()
  await page.waitForFunction(() => document.querySelector('[aria-label="Workout name"]').value === 'New workout')
  api.fail = true
  await kg.fill('15')
  await notify()
  await page.getByText(/Your draft is still open/).waitFor()
  assert.equal(await kg.inputValue(), '15')
})

async function teamPage(t) {
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0], viewport: { width: 320, height: 740 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  await page.route('**/auth/**', route => route.fulfill({ json: { token: 'test', username: 'test', id: 'one' } }))
  await page.route('**/api/**', route => route.fulfill({ json: [] }))
  return page
}

test('Team attendance keeps the schedule visible and supports cancellation', async (t) => {
  const page = await teamPage(t)
  const me = { id: 'one', username: 'test' }
  const time = { id: 'slot', startsAt: new Date().toISOString(), proposedBy: 'Alex', attendees: [] }
  const writes = []
  await page.route('**/api/teams/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/attendance')) {
      const method = route.request().method()
      writes.push(method)
      time.attendees = method === 'PUT' ? [me] : []
      return route.fulfill({ status: 204 })
    }
    if (path.endsWith('/times')) return route.fulfill({ json: [time] })
    if (path.endsWith('/club')) return route.fulfill({ json: {
      id: 'club', name: 'Strength club', members: [me], ownerId: me.id, inviteCode: 'code',
    } })
    return route.fulfill({ json: [] })
  })
  await page.goto('/teams/club')
  const slot = await page.locator('.team-time').first().elementHandle()
  await page.locator('.team-time button').first().click()
  await page.locator('.team-time').getByText('test', { exact: true }).waitFor()
  assert.equal(await slot.evaluate(node => node.isConnected), true)
  await page.getByText('You’re going').waitFor()
  await page.getByRole('button', { name: /Cancel attendance/ }).click()
  await page.getByRole('button', { name: /Join session/ }).waitFor()
  assert.deepEqual(writes, ['PUT', 'DELETE'])
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
})

test('Team schedule starts today, including after midnight and on an old notification link', async (t) => {
  const page = await teamPage(t)
  const button = name => page.getByRole('button', { name, exact: true })
  await page.clock.install({ time: new Date(2026, 11, 31, 23, 59, 45) })
  await page.route('**/api/teams/**', route => route.fulfill({
    json: route.request().url().endsWith('/club') ? { id: 'club', name: 'Club', members: [] } : [],
  }))
  const dates = page.locator('.team-dates strong')
  async function checkDays(expected) {
    await dates.last().waitFor()
    assert.deepEqual(await dates.allTextContents(), expected.map(String))
  }
  await page.goto('/teams/club')
  await checkDays([31, 1, 2, 3, 4, 5, 6])
  assert.ok(await button('Previous week').isDisabled())
  await page.clock.fastForward(16000)
  await page.locator('.team-dates [aria-current=date] strong').getByText('1', { exact: true }).waitFor()
  await checkDays([1, 2, 3, 4, 5, 6, 7])
  await page.locator('.team-dates button').nth(2).click()
  await button('Propose time').click()
  await page.getByRole('form', { name: /Jan 3/ }).waitFor()
  await button('Cancel').click()
  await button('Next week').click()
  await checkDays([8, 9, 10, 11, 12, 13, 14])
  await button('Previous week').click()
  await checkDays([1, 2, 3, 4, 5, 6, 7])
  await page.goto('/teams/club?time=2026-12-01T10:00')
  await checkDays([1, 2, 3, 4, 5, 6, 7])
  await page.goto('/teams/club?time=2027-01-10T10:00')
  await checkDays([8, 9, 10, 11, 12, 13, 14])
  assert.equal(await page.locator('.team-dates [aria-pressed=true] strong').textContent(), '10')
})
