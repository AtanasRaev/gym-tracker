import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import { notificationWorker } from '../api/notifications'
import { RestContext } from './useRestTimer'

type Timer = { sessionId: number; end: number }
const notificationPreference = 'gym-tracker-rest-notifications'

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

async function notify(sessionId: number) {
  if (permission() !== 'granted') return
  const options = { body: 'Time for your next set.', tag: 'rest', data: { sessionId } }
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
    return Number.isFinite(data?.end) && Number.isInteger(data.sessionId) ? data : null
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
  const [requestingPermission, setRequestingPermission] = useState(false)
  const [deliveryFailed, setDeliveryFailed] = useState(false)
  const [remaining, setRemaining] = useState(() => timer ? secondsLeft(timer) : 0)
  const [soundPlaying, setSoundPlaying] = useState(false)
  const notified = useRef<number | null>(null)
  const audio = useRef<AudioContext | null>(null)
  const activeSound = useRef<{ sessionId: number; tone: OscillatorNode } | null>(null)
  const notifyRestComplete = useEffectEvent((sessionId: number) => {
    if (notificationsEnabled) void notify(sessionId).catch(() => setDeliveryFailed(true))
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
      if (event.key === notificationPreference) setNotificationsEnabled(event.newValue === 'on')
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
      if (timer) sessionStorage.setItem(key, JSON.stringify(timer))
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
        notifyRestComplete(timer.sessionId)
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
  }

  function stopSound() {
    const sound = activeSound.current
    if (!sound) return

    activeSound.current = null
    sound.tone.stop()
    setSoundPlaying(false)
  }

  function start(sessionId: number, seconds: number) {
    stopSound()
    audio.current = prepareAudio(audio.current)
    setRemaining(seconds)
    setAccess(permission())
    setDeliveryFailed(false)
    setTimer({ sessionId, end: Date.now() + seconds * 1000 })
  }

  function stop(sessionId: number) {
    if (activeSound.current?.sessionId === sessionId) stopSound()
    setTimer((current) => (current?.sessionId === sessionId ? null : current))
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
      {(access === 'unsupported' || deliveryFailed) && <small>Keep this page open for the rest alert.</small>}
    </>
  )

  return (
    <RestContext.Provider value={{
      start,
      stop,
      notifications: {
        enabled: notificationsEnabled,
        access,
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
              setTimer((current) => current && { ...current, end: current.end - 15_000 })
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
