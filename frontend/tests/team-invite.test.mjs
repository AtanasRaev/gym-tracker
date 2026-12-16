import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { preview } from 'vite'

const code = 'a4324f34-9295-4fad-8a8b-bfbf0829a887'
const invitePath = `/teams/join/${code}`
const team = { id: '18a09fdb-71ef-435a-8bb9-b5c8d8a09f11', name: 'Morning gym', members: [] }

let browser, server
before(async () => {
  server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  browser = await chromium.launch()
})
after(async () => {
  await browser?.close()
  await server?.close()
})

async function openInvite(t, signedIn = true) {
  const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0], viewport: { width: 375, height: 740 } })
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const user = { id: 'friend', username: 'friend', email: 'friend@test.local' }
  const joins = []
  await page.route('**/auth/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/auth/csrf') return route.fulfill({ json: { token: 'test' } })
    if (path === '/auth/login' || path === '/auth/register') signedIn = true
    return signedIn ? route.fulfill({ json: user }) : route.fulfill({ status: 401 })
  })
  await page.route('**/api/**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/overview') return route.fulfill({ json: { recentSessions: [], programCount: 0 } })
    if (path === '/api/teams/join') {
      joins.push(request.postDataJSON())
      return route.fulfill({ json: team })
    }
    if (path === `/api/teams/${team.id}`) return route.fulfill({ json: team })
    return route.fulfill({ json: [] })
  })
  await page.goto(invitePath)
  return { page, joins, join: page.getByRole('button', { name: 'Join team', exact: true }) }
}

test('Teams reopens a pending invitation after a visit to Home and a reload', async (t) => {
  const { page, joins, join } = await openInvite(t)
  await join.waitFor()
  const nav = page.getByRole('navigation')
  await nav.getByRole('link', { name: 'Home', exact: true }).click()
  await nav.getByRole('link', { name: 'Teams', exact: true }).click()
  await page.reload()
  await page.getByRole('link', { name: 'Open invitation' }).click()
  await join.waitFor()
  assert.deepEqual(joins, [])
  await join.click()
  await page.waitForURL(`/teams/${team.id}`)
  assert.deepEqual(joins, [{ inviteCode: code }])
  await nav.getByRole('link', { name: 'Teams', exact: true }).click()
  await page.getByRole('heading', { name: 'Teams', exact: true }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Open invitation' }).count(), 0)
})

test('Signing up from the header keeps the invitation', async (t) => {
  const { page, joins, join } = await openInvite(t, false)
  await page.locator('.site-account').getByRole('link', { name: 'Sign up' }).click()
  await page.getByLabel('Username', { exact: true }).fill('friend')
  await page.getByLabel('Email', { exact: true }).fill('friend@test.local')
  await page.getByLabel('Password', { exact: true }).fill('test-password')
  await page.getByLabel('Confirm password', { exact: true }).fill('test-password')
  await page.getByRole('button', { name: 'Sign up', exact: true }).click()
  await page.waitForURL(invitePath)
  await join.waitFor()
  assert.deepEqual(joins, [])
})

test('Signing in from the invitation returns to Join team', async (t) => {
  const { page, joins, join } = await openInvite(t, false)
  await page.getByRole('heading', { name: 'Team invitation' }).waitFor()
  await page.getByRole('main').getByRole('link', { name: 'Sign in', exact: true }).click()
  await page.getByLabel('Email', { exact: true }).fill('friend@test.local')
  await page.getByLabel('Password', { exact: true }).fill('test-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL(invitePath)
  await join.click()
  await page.waitForURL(`/teams/${team.id}`)
  assert.deepEqual(joins, [{ inviteCode: code }])
})

test('Dismissing a pending invitation clears the reminder and the original link still opens', async (t) => {
  const { page, joins, join } = await openInvite(t)
  await page.getByRole('link', { name: 'Back to teams' }).click()
  await page.getByRole('button', { name: 'Dismiss' }).click()
  await page.reload()
  await page.getByRole('heading', { name: 'Teams', exact: true }).waitFor()
  assert.equal(await page.getByRole('link', { name: 'Open invitation' }).count(), 0)
  await page.goto(invitePath)
  await join.waitFor()
  assert.deepEqual(joins, [])
})
