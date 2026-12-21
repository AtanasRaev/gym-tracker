import { getJson, sendJson } from './client'

type PushSettings = { publicKey: string | null; enabled: boolean; browserKey: string | null; restEnabled: boolean }
const pushPath = '/api/notifications/push'
const restPath = pushPath + '/rest'

export function getPushSettings(signal: AbortSignal) {
  return getJson<PushSettings>(pushPath, signal)
}

export function savePushSubscription(subscription: PushSubscription) {
  return sendJson<void>('PUT', pushPath, subscription.toJSON())
}

export function removePushSubscription() {
  return sendJson<void>('DELETE', pushPath)
}

export function getRestPushSettings(signal: AbortSignal) {
  return getJson<PushSettings>(restPath, signal)
}

export function scheduleRestPush(timerId: string, sessionId: number, delayMillis: number, subscription: PushSubscription) {
  return sendJson<void>('PUT', restPath + '/timers/' + timerId, {
    sessionId, delayMillis, subscription: subscription.toJSON(),
  }, true)
}

export function cancelRestPush(timerId: string) {
  return sendJson<void>('DELETE', restPath + '/timers/' + timerId, undefined, true)
}

export function disableRestPush() {
  return sendJson<void>('DELETE', restPath, undefined, true)
}

export function isCurrent(subscription: PushSubscription, publicKey: string) {
  if (subscription.expirationTime != null && subscription.expirationTime <= Date.now()) return false
  const key = subscription.options?.applicationServerKey
  if (!key) return true
  const encoded = btoa(String.fromCharCode(...new Uint8Array(key)))
  return encoded.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') === publicKey
}

export async function notificationWorker() {
  await navigator.serviceWorker.register('/rest-worker.js')
  return navigator.serviceWorker.ready
}
