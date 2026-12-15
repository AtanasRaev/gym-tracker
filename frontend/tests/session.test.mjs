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

test('Rest continues after reload and has an in-app alert on HTTP', async (t) => {
  const { page, button } = await workout(t)
  await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { value: false }))
  await page.reload()
  await button('Rest for Press, 00:00').click()
  await page.getByRole('spinbutton', { name: 'Seconds' }).getByText('02').click()
  await page.getByRole('dialog').getByText('Done').click()
  await button('Start rest').click()
  await page.getByText(/In-app alert only/).waitFor()
  await page.reload()
  await page.getByText('Rest complete').waitFor()
  await button('Dismiss').click()
  assert.equal(await page.locator('.rest-timer').count(), 0)
})

test('Rest and team notifications stay independent when both use browser permission', async (t) => {
  const { page, button } = await workout(t)
  let teamEnabled = false
  const teamWrites = []
  await page.route('**/api/notifications/push', (route) => {
    const method = route.request().method()
    if (method === 'GET') return route.fulfill({ json: { publicKey: 'test-key', enabled: teamEnabled } })
    teamEnabled = method === 'PUT'
    teamWrites.push(method)
    return route.fulfill({ status: 204 })
  })
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => localStorage.getItem('test-browser-permission') || 'default' })
    Notification.requestPermission = async () => {
      localStorage.setItem('test-browser-permission', 'granted')
      return 'granted'
    }
    window.testNotifications = []
    const subscription = { toJSON: () => ({ endpoint: 'test-endpoint' }), unsubscribe: async () => true }
    const registration = {
      pushManager: { getSubscription: async () => null, subscribe: async () => subscription },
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
  await team.click()
  await teamOn.waitFor()
  assert.equal(await rest.isChecked(), false)
  await page.reload()
  await teamOn.waitFor()
  assert.equal(await rest.isChecked(), false)
  await page.clock.install()

  async function finishRest() {
    await page.goto('/sessions/1')
    await page.getByRole('button', { name: /^Rest for Press,/ }).click()
    await page.getByRole('spinbutton', { name: 'Seconds' }).getByText('02', { exact: true }).click()
    await page.getByRole('dialog').getByText('Done', { exact: true }).click()
    await button('Start rest').click()
    await page.clock.fastForward(2500)
    await page.getByText('Rest complete', { exact: true }).waitFor()
    return page.evaluate(() => window.testNotifications)
  }

  assert.deepEqual(await finishRest(), [])
  await page.getByRole('link', { name: 'Notifications', exact: true }).click()
  await rest.check()
  await team.click()
  await teamOff.waitFor()
  assert.equal(await rest.isChecked(), true)
  assert.deepEqual(teamWrites, ['PUT', 'DELETE'])
  assert.deepEqual(await finishRest(), ['Rest complete'])

  await page.getByRole('link', { name: 'Notifications', exact: true }).click()
  await team.click()
  await teamOn.waitFor()
  await rest.uncheck()
  assert.equal(await team.isChecked(), true)
  assert.deepEqual(teamWrites, ['PUT', 'DELETE', 'PUT'])
  assert.deepEqual(await finishRest(), [])

  // A browser that allowed rest notifications before this setting existed keeps them on.
  await page.evaluate(() => localStorage.removeItem('gym-tracker-rest-notifications'))
  await page.goto('/notifications')
  assert.equal(await rest.isChecked(), true)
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
