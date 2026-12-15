import { useEffect, useEffectEvent, useState } from 'react'

export const tabId = crypto.getRandomValues(new Uint32Array(4)).join('-')
const changes = new EventTarget()

export function connectUpdates() {
  const stream = new EventSource('/api/events?tab=' + tabId)
  function notify(path: string) {
    changes.dispatchEvent(new CustomEvent('change', { detail: path }))
  }
  stream.onmessage = event => notify(event.data)
  // Reconcile changes missed while the connection was down.
  let interrupted = false
  stream.onerror = () => { interrupted = true }
  stream.onopen = () => {
    if (interrupted) notify('')
    interrupted = false
  }
  return () => stream.close()
}

export function useLiveUpdates(topics: string[], editing = false) {
  const [revision, setRevision] = useState(0)
  const [conflict, setConflict] = useState(false)
  const changed = useEffectEvent((path: string) => {
    // Applying a suggestion can change a personal program, session or setting.
    const applied = path.startsWith('teams/') && path.endsWith('/apply')
    if (path && !applied && !topics.some(topic => path === topic || path.startsWith(topic + '/'))) return
    if (editing) setConflict(true)
    else setRevision(value => value + 1)
  })
  useEffect(() => {
    const listener = (event: Event) => changed((event as CustomEvent<string>).detail)
    changes.addEventListener('change', listener)
    return () => changes.removeEventListener('change', listener)
  }, [])
  return { revision, conflict, setConflict }
}
