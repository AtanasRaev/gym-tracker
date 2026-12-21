import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import { notificationWorker } from '../api/notifications'
import { newKey } from '../format'
import { useRestPush } from './useRestPush'
import { RestContext } from './useRestTimer'

type Timer = { id: string; sessionId: number; end: number; pushScheduled?: boolean }
const notificationPreference = 'gym-tracker-rest-notifications'

function timerId() {
  return crypto.randomUUID?.() ?? newKey()
}

function newTimer(sessionId: number, seconds: number): Timer {
  return { id: timerId(), sessionId, end: Date.now() + seconds * 1000 }
}

function permission(): NotificationPermission | 'insecure' | 'unsupported' {
  if (!window.isSecureContext) return 'insecure'
  return 'Notification' in window ? Notification.permission : 'unsupported'
}

function readNotificationPreference() {
  try {
    const saved = localStorage.getItem(notificationPreference)
    // Keep rest notifications on for browsers that already allowed them before this preference existed.
    return saved === null ? permission() === 'granted' : saved === 'on'
  } catch {
    return false
  }
}

async function notify(timer: Timer) {
  if (permission() !== 'granted') return
  const options = { body: 'Time for your next set.', tag: 'rest-' + timer.id, data: { sessionId: timer.sessionId } }
  if ('serviceWorker' in navigator) {
    const registration = await notificationWorker()
    await registration.showNotification('Rest complete', options)
  } else {
    new Notification('Rest complete', options)
  }
}

function readTimer(key: string): Timer | null {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    return Number.isFinite(data?.end) && Number.isInteger(data.sessionId)
      ? { ...data, id: data.id ?? timerId() }
      : null
  } catch {
    return null
  }
}

function secondsLeft(timer: Timer) {
  return Math.max(0, Math.ceil((timer.end - Date.now()) / 1000))
}

function prepareAudio(audio: AudioContext | null) {
  try {
    audio ??= new AudioContext()
    if (audio.state !== 'running') void audio.resume().catch(() => {})
    return audio
  } catch {
    return null
  }
}

function playRestSound(audio: AudioContext | null) {
  if (audio?.state !== 'running') return

  const start = audio.currentTime
  const beepDuration = 0.25
  const lastBeepStart = start + 2
  const tone = audio.createOscillator()
  const volume = audio.createGain()
  tone.frequency.value = 880
  for (const beepStart of [start, start + 1, lastBeepStart]) {
    volume.gain.setValueAtTime(0, beepStart)
    volume.gain.linearRampToValueAtTime(0.2, beepStart + 0.02)
    volume.gain.linearRampToValueAtTime(0, beepStart + beepDuration)
  }
  tone.connect(volume).connect(audio.destination)
  tone.onended = () => {
    tone.disconnect()
    volume.disconnect()
  }
  tone.start(start)
  tone.stop(lastBeepStart + beepDuration)
  return tone
}

function RestCompleteDialog({ onDismiss, onExtend, onStopSound, children }: {
  onDismiss: () => void
  onExtend: () => void
  onStopSound?: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className="workout-confirm rest-complete"
      aria-labelledby="rest-complete-title"
      aria-describedby="rest-complete-time"
      onCancel={(event) => {
        event.preventDefault()
        onDismiss()
      }}
    >
      <h2 id="rest-complete-title">Rest complete</h2>
      <div className="rest-complete-time" id="rest-complete-time"><time dateTime="PT0S">0:00</time></div>
      <div className="rest-complete-actions">
        {onStopSound && (
          <button type="button" className="button button--ghost" onClick={onStopSound}>Stop sound</button>
        )}
        <button type="button" className="button button--ghost" onClick={onExtend}>+15 s</button>
        <button type="button" className="button button--primary" onClick={onDismiss} autoFocus>Dismiss</button>
      </div>
      {children}
    </dialog>
  )
}

export function RestProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const key = 'rest-' + userId
  const [timer, setTimer] = useState<Timer | null>(() => readTimer(key))
  const [access, setAccess] = useState(permission)
  const [notificationsEnabled, setNotificationsEnabled] = useState(readNotificationPreference)
  const push = useRestPush(userId, access)
  const [requestingPermission, setRequestingPermission] = useState(false)
  const [deliveryFailed, setDeliveryFailed] = useState(false)
  const [scheduling, setScheduling] = useState(false)
  const [remaining, setRemaining] = useState(() => timer ? secondsLeft(timer) : 0)
  const [soundPlaying, setSoundPlaying] = useState(false)
  const notified = useRef<number | null>(null)
  const audio = useRef<AudioContext | null>(null)
  const activeSound = useRef<{ sessionId: number; tone: OscillatorNode } | null>(null)
  const pushRequest = useRef<{ id: string; end: number; result: Promise<boolean> } | null>(null)
  const notifyRestComplete = useEffectEvent(async (completed: Timer) => {
    if (!notificationsEnabled || completed.pushScheduled) return
    const request = pushRequest.current
    if (request?.id === completed.id && request.end === completed.end && await request.result) return
    await notify(completed).catch(() => setDeliveryFailed(true))
  })

  function schedulePush(next: Timer) {
    if (access !== 'granted' || push.available === false || next.pushScheduled) return
    const current = pushRequest.current
    if (current?.id === next.id && current.end === next.end) return
    const result = push.schedule(next, () =>
      pushRequest.current?.id === next.id && pushRequest.current.end === next.end).catch(() => false)
    pushRequest.current = { id: next.id, end: next.end, result }
    setScheduling(true)
    void result.then((scheduled) => {
      if (pushRequest.current?.result !== result) return
      setScheduling(false)
      setTimer((active) => {
        if (active?.id !== next.id || active.end !== next.end || !scheduled) return active
        return { ...active, pushScheduled: true }
      })
      if (!scheduled) setDeliveryFailed(true)
    })
  }

  const restorePush = useEffectEvent(() => {
    if (!timer || timer.end <= Date.now() || !notificationsEnabled) return
    // The browser can restore a timer after sign-out removed its subscription.
    if (timer.pushScheduled && push.enrolled === false && pushRequest.current?.id !== timer.id) {
      const next = { ...timer, pushScheduled: false }
      setTimer(next)
      schedulePush(next)
    } else {
      schedulePush(timer)
    }
  })

  useEffect(() => {
    if (push.available === true) restorePush()
  }, [push.available, push.enrolled, notificationsEnabled])

  const cancelFromOtherTab = useEffectEvent(() => {
    cancelPush()
    setTimer((current) => current && { ...current, pushScheduled: false })
  })

  useEffect(() => {
    try {
      // Save the initial choice before the browser grants permission.
      if (localStorage.getItem(notificationPreference) === null) {
        localStorage.setItem(notificationPreference, notificationsEnabled ? 'on' : 'off')
      }
    } catch {
      /* Keep the preference in this tab when storage is unavailable. */
    }
    function syncPreference(event: StorageEvent) {
      if (event.key !== notificationPreference) return
      const enabled = event.newValue === 'on'
      setNotificationsEnabled(enabled)
      if (!enabled) cancelFromOtherTab()
    }
    function syncPermission() {
      setAccess(permission())
    }
    window.addEventListener('storage', syncPreference)
    window.addEventListener('focus', syncPermission)
    return () => {
      window.removeEventListener('storage', syncPreference)
      window.removeEventListener('focus', syncPermission)
    }
  }, [notificationsEnabled])

  useEffect(() => () => {
    const context = audio.current
    audio.current = null
    activeSound.current = null
    void context?.close().catch(() => {})
  }, [])

  useEffect(() => {
    try {
      if (timer && timer.end > Date.now()) sessionStorage.setItem(key, JSON.stringify(timer))
      else sessionStorage.removeItem(key)
    } catch {
      /* The timer also works without storage. */
    }
    if (!timer) return

    // A timer restored after reload can enable sound on the next click.
    const enableSound = () => {
      audio.current = prepareAudio(audio.current)
    }
    if (!audio.current) document.addEventListener('click', enableSound, { once: true, capture: true })

    let interval: number | undefined
    const tick = () => {
      const seconds = secondsLeft(timer)
      setRemaining(seconds)
      if (!seconds) {
        window.clearInterval(interval)
        document.removeEventListener('click', enableSound, true)
        if (notified.current === timer.end) return
        try {
          sessionStorage.removeItem(key)
        } catch {
          /* Storage is optional. */
        }
        notified.current = timer.end
        navigator.vibrate?.([150, 100, 150])
        void notifyRestComplete(timer)
        const tone = playRestSound(audio.current)
        if (tone) {
          activeSound.current = { sessionId: timer.sessionId, tone }
          setSoundPlaying(true)
          tone.addEventListener('ended', () => {
            if (activeSound.current?.tone !== tone) return
            activeSound.current = null
            setSoundPlaying(false)
          }, { once: true })
        }
      }
    }
    interval = window.setInterval(tick, 500)
    tick()
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', tick)
      document.removeEventListener('click', enableSound, true)
    }
  }, [timer, key])

  async function requestNotificationAccess() {
    const current = permission()
    setAccess(current)
    if (current !== 'default') return current === 'granted'

    setRequestingPermission(true)
    try {
      const result = await Notification.requestPermission()
      setAccess(result)
      return result === 'granted'
    } catch {
      setAccess('unsupported')
      return false
    } finally {
      setRequestingPermission(false)
    }
  }

  async function setRestNotifications(enabled: boolean) {
    if (enabled && !(await requestNotificationAccess())) return
    setNotificationsEnabled(enabled)
    try {
      localStorage.setItem(notificationPreference, enabled ? 'on' : 'off')
    } catch {
      /* Keep the preference in this tab when storage is unavailable. */
    }
    if (enabled) {
      if (timer && timer.end > Date.now()) schedulePush(timer)
      else void push.prepare().catch(() => setDeliveryFailed(true))
    } else {
      if (push.available === true || timer?.pushScheduled || pushRequest.current) {
        void push.disable().catch(() => setDeliveryFailed(true))
      }
      pushRequest.current = null
      setScheduling(false)
      setTimer((current) => current && { ...current, pushScheduled: false })
    }
  }

  function stopSound() {
    const sound = activeSound.current
    if (!sound) return

    activeSound.current = null
    sound.tone.stop()
    setSoundPlaying(false)
  }

  function start(sessionId: number, seconds: number) {
    cancelPush()
    stopSound()
    audio.current = prepareAudio(audio.current)
    setRemaining(seconds)
    setAccess(permission())
    setDeliveryFailed(false)
    const next = newTimer(sessionId, seconds)
    setTimer(next)
    if (notificationsEnabled) schedulePush(next)
  }

  function cancelPush() {
    if (timer && (timer.pushScheduled || pushRequest.current?.id === timer.id ||
      (notificationsEnabled && access === 'granted' && push.available !== false))) {
      void push.cancel(timer.id).catch(() => setDeliveryFailed(true))
    }
    pushRequest.current = null
    setScheduling(false)
  }

  function stop(sessionId: number) {
    if (activeSound.current?.sessionId === sessionId) stopSound()
    if (timer?.sessionId === sessionId) {
      cancelPush()
      setTimer(null)
    }
  }

  const notificationHelp = (
    <>
      {!notificationsEnabled && (access === 'default' || access === 'granted') && (
        <button
          type="button"
          className="link-button"
          disabled={requestingPermission}
          onClick={() => void setRestNotifications(true)}
        >
          Enable rest notifications
        </button>
      )}
      {access === 'insecure' && <small>In-app alert only. Open this site over HTTPS for notifications.</small>}
      {access === 'denied' && <small>Allow notifications in your browser settings for alerts outside the app.</small>}
      {scheduling && <small role="status">Setting background alert…</small>}
      {(access === 'unsupported' || deliveryFailed ||
        (access === 'granted' && notificationsEnabled && push.available === false)) &&
        <small>Keep this page open for the rest alert.</small>}
    </>
  )

  return (
    <RestContext.Provider value={{
      start,
      stop,
      notifications: {
        enabled: notificationsEnabled,
        access,
        backgroundAvailable: push.available,
        requesting: requestingPermission,
        requestAccess: requestNotificationAccess,
        setEnabled: setRestNotifications,
      },
    }}>
      {timer && remaining > 0 && (
        <aside className="rest-timer">
          <div className="toolbar">
            <strong role="timer">
              Rest {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
            </strong>
            <span className="spacer" />
            <button type="button" className="chip" onClick={() => {
              const next = { ...timer, end: timer.end - 15_000, pushScheduled: false }
              setTimer(next)
              if (notificationsEnabled) schedulePush(next)
            }}>
              -15 s
            </button>
            <button className="chip" onClick={() => start(timer.sessionId, remaining + 15)}>
              +15 s
            </button>
            <button className="chip" onClick={() => stop(timer.sessionId)}>Stop</button>
          </div>
          {notificationHelp}
        </aside>
      )}
      {timer && remaining === 0 && (
        <RestCompleteDialog
          onDismiss={() => stop(timer.sessionId)}
          onExtend={() => start(timer.sessionId, 15)}
          onStopSound={soundPlaying ? stopSound : undefined}
        >
          {notificationHelp}
        </RestCompleteDialog>
      )}
      {children}
    </RestContext.Provider>
  )
}
