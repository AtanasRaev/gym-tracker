import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/auth'
import { cancelRestPush, disableRestPush, getRestPushSettings, isCurrent, notificationWorker, scheduleRestPush } from '../api/notifications'

type PushSetup = { registration: ServiceWorkerRegistration; publicKey: string; restEnabled: boolean }
type RestPushTimer = { id: string; sessionId: number; end: number }

let writes = Promise.resolve()

export function waitForRestPushWrites() {
  return writes
}

function enqueue<T>(write: () => Promise<T>) {
  const result = writes.then(write)
  writes = result.then(() => {}, () => {})
  return result
}

async function subscriptionFor({ registration, publicKey }: PushSetup) {
  const push = registration.pushManager
  let subscription = await push.getSubscription()
  if (subscription && !isCurrent(subscription, publicKey)) {
    await subscription.unsubscribe()
    subscription = null
  }
  return subscription ?? push.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
}

export function useRestPush(userId: string, access: string) {
  const supported = userId !== 'guest' && access === 'granted' && 'serviceWorker' in navigator && 'PushManager' in window
  const [status, setStatus] = useState<{ available: boolean; enrolled: boolean } | null>(null)
  const setup = useRef<Promise<PushSetup | null>>(Promise.resolve(null))

  useEffect(() => {
    if (!supported) {
      setup.current = Promise.resolve(null)
      return
    }
    const controller = new AbortController()
    setup.current = (async () => {
      try {
        const settings = await getRestPushSettings(controller.signal)
        if (!settings.publicKey || controller.signal.aborted) return null
        const registration = await notificationWorker()
        const subscription = settings.restEnabled ? await registration.pushManager.getSubscription() : null
        const restEnabled = !!subscription && isCurrent(subscription, settings.publicKey) &&
          (!settings.browserKey || subscription.toJSON().keys?.p256dh === settings.browserKey)
        return controller.signal.aborted ? null : { registration, publicKey: settings.publicKey, restEnabled }
      } catch {
        return null
      }
    })()
    void setup.current.then((value) => {
      if (!controller.signal.aborted) setStatus({ available: value !== null, enrolled: value?.restEnabled === true })
    })
    return () => controller.abort()
  }, [supported, userId])

  // Subscribe from the user's action while the browser permits it.
  async function prepare() {
    const current = await setup.current
    if (current) await subscriptionFor(current)
  }

  function schedule(timer: RestPushTimer, wanted: () => boolean) {
    const candidate = setup.current.then(async (current) => current && {
      current, subscription: await subscriptionFor(current),
    }).catch(() => null)

    return enqueue(async () => {
      const prepared = await candidate
      if (!prepared || !wanted()) return false
      const delay = Math.max(0, timer.end - Date.now())
      try {
        await scheduleRestPush(timer.id, timer.sessionId, delay, prepared.subscription)
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 409) throw error
        if (!wanted()) return false
        await prepared.subscription.unsubscribe()
        const subscription = await subscriptionFor(prepared.current)
        await scheduleRestPush(timer.id, timer.sessionId, Math.max(0, timer.end - Date.now()), subscription)
      }
      setStatus({ available: true, enrolled: true })
      return true
    })
  }

  function cancel(timerId: string) {
    return enqueue(() => cancelRestPush(timerId))
  }

  function disable() {
    return enqueue(async () => {
      await disableRestPush()
      setStatus((current) => current && { ...current, enrolled: false })
    })
  }

  return { available: supported ? status?.available ?? null : false, enrolled: status?.enrolled, prepare, schedule, cancel, disable }
}
