import { getJson, sendJson } from './client'

type PushSettings = { publicKey: string | null; enabled: boolean; browserKey: string | null }
const pushPath = '/api/notifications/push'

export function getPushSettings(signal: AbortSignal) {
  return getJson<PushSettings>(pushPath, signal)
}

export function savePushSubscription(subscription: PushSubscription) {
  return sendJson<void>('PUT', pushPath, subscription.toJSON())
}

export function removePushSubscription() {
  return sendJson<void>('DELETE', pushPath)
}

export async function notificationWorker() {
  await navigator.serviceWorker.register('/rest-worker.js')
  return navigator.serviceWorker.ready
}
