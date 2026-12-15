import { useLiveUpdates } from '../live'
import { useEffect, useState } from 'react'
import { ApiError } from '../api/auth'
import { getPushSettings, notificationWorker, removePushSubscription, savePushSubscription } from '../api/notifications'

function isCurrent(subscription: PushSubscription, publicKey: string) {
  if (subscription.expirationTime != null && subscription.expirationTime <= Date.now()) return false
  const key = subscription.options?.applicationServerKey
  if (!key) return true
  const encoded = btoa(String.fromCharCode(...new Uint8Array(key)))
  return encoded.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') === publicKey
}

export default function TeamNotifications() {
  const [publicKey, setPublicKey] = useState<string | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const supported = window.isSecureContext && 'Notification' in window &&
    'serviceWorker' in navigator && 'PushManager' in window

  const { revision: live } = useLiveUpdates(['notifications'])
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const settings = await getPushSettings(controller.signal)
        if (controller.signal.aborted) return
        setPublicKey(settings.publicKey)
        setError('')
        if (settings.publicKey && supported) {
          const worker = await notificationWorker()
          const current = settings.enabled ? await worker.pushManager.getSubscription() : null
          if (controller.signal.aborted) return
          setRegistration(worker)
          if (settings.enabled && (Notification.permission !== 'granted' || !current ||
            !isCurrent(current, settings.publicKey) ||
            (settings.browserKey && current.toJSON().keys?.p256dh !== settings.browserKey))) {
            setEnabled(false)
            setError('This browser no longer has a valid subscription. Turn on Team training times again.')
            return
          }
        }
        setEnabled(settings.enabled)
      } catch {
        if (!controller.signal.aborted) setError('Could not load team notification settings. Reload this page to try again.')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => controller.abort()
  }, [live, supported])

  async function enable() {
    if (!registration || !publicKey) return
    setSaving(true)
    setError('')
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setError('Allow notifications in your browser settings, then try again.')
        return
      }
      const push = registration.pushManager
      const options = { userVisibleOnly: true, applicationServerKey: publicKey }
      let existing = await push.getSubscription()
      if (existing && !isCurrent(existing, publicKey)) {
        await existing.unsubscribe()
        existing = null
      }
      const subscription = existing ?? await push.subscribe(options)
      try {
        await savePushSubscription(subscription)
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 409 || !existing) throw err
        await existing.unsubscribe()
        await savePushSubscription(await push.subscribe(options))
      }
      setEnabled(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not enable team notifications. Try again.')
    } finally {
      setSaving(false)
    }
  }

  async function disable() {
    setSaving(true)
    setError('')
    try {
      await removePushSubscription()
      setEnabled(false)
      const subscription = await registration?.pushManager.getSubscription()
      await subscription?.unsubscribe()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update this browser’s subscription.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="panel" aria-labelledby="team-notifications">
      <label id="team-notifications" className="notification-switch">
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          disabled={loading || saving || (!enabled && !registration)}
          aria-describedby="team-notification-details"
          onChange={(event) => void (event.target.checked ? enable() : disable())}
        />
        Team training times
      </label>
      <p id="team-notification-details" className="muted">Get a notification when another team member proposes a training time.</p>
      {loading && <p role="status">Loading team notification settings…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!loading && !error && !publicKey && <p className="muted">Team notifications are unavailable on this server.</p>}
      {!loading && !error && publicKey && !supported && (
        <p className="muted">This browser cannot receive push notifications. On iPhone or iPad, add Gym Tracker to your Home Screen and open it there.</p>
      )}
    </section>
  )
}
