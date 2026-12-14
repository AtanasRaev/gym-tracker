import { useEffect, useRef, useState, type ReactNode } from 'react'

import { RestContext } from './useRestTimer'

type Timer = { sessionId: number; end: number }
function permission() {
  if (!window.isSecureContext) return 'insecure'
  return 'Notification' in window ? Notification.permission : 'unsupported'
}

async function notify(sessionId: number) {
  if (permission() !== 'granted') return
  const options = { body: 'Time for your next set.', tag: 'rest', data: { sessionId } }
  if ('serviceWorker' in navigator) {
    await navigator.serviceWorker.register('/rest-worker.js')
    const registration = await navigator.serviceWorker.ready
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

export function RestProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const key = 'rest-' + userId
  const [timer, setTimer] = useState<Timer | null>(() => readTimer(key))
  const [access, setAccess] = useState(permission)
  const [remaining, setRemaining] = useState(0)
  const notified = useRef<number | null>(null)

  useEffect(() => {
    try {
      if (timer) sessionStorage.setItem(key, JSON.stringify(timer))
      else sessionStorage.removeItem(key)
    } catch {
      /* The timer also works without storage. */
    }
    if (!timer) return
    let interval: number | undefined
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((timer.end - Date.now()) / 1000))
      setRemaining(seconds)
      if (!seconds) {
        window.clearInterval(interval)
        if (notified.current === timer.end) return
        try {
          sessionStorage.removeItem(key)
        } catch {
          /* Storage is optional. */
        }
        notified.current = timer.end
        navigator.vibrate?.([150, 100, 150])
        void notify(timer.sessionId).catch(() => setAccess('unsupported'))
      }
    }
    interval = window.setInterval(tick, 500)
    tick()
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [timer, key])

  function start(sessionId: number, seconds: number) {
    setRemaining(seconds)
    setAccess(permission())
    setTimer({ sessionId, end: Date.now() + seconds * 1000 })
  }

  function stop(sessionId: number) {
    setTimer((current) => (current?.sessionId === sessionId ? null : current))
  }

  return (
    <RestContext.Provider value={{ start, stop }}>
      {timer && (
        <aside className="rest-timer">
          <div className="toolbar">
            {remaining ? (
              <strong role="timer">
                Rest {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
              </strong>
            ) : (
              <strong role="status">Rest complete</strong>
            )}
            <span className="spacer" />
            <button className="chip" onClick={() => start(timer.sessionId, remaining + 15)}>
              +15 s
            </button>
            <button className="chip" onClick={() => stop(timer.sessionId)}>
              {remaining ? 'Stop' : 'Dismiss'}
            </button>
          </div>
          {access === 'default' && (
            <button
              className="link-button"
              onClick={() =>
                void Notification.requestPermission()
                  .then(setAccess)
                  .catch(() => setAccess('unsupported'))
              }
            >
              Enable notifications
            </button>
          )}
          {access === 'insecure' && <small>In-app alert only. Open this site over HTTPS for notifications.</small>}
          {access === 'denied' && <small>Allow notifications in your browser settings for alerts outside the app.</small>}
          {access === 'unsupported' && <small>Keep this page open for the rest alert.</small>}
        </aside>
      )}
      {children}
    </RestContext.Provider>
  )
}
