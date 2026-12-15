import { useLiveUpdates } from '../live'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError } from '../api/auth'
import { fetchSessions, startSession, type SessionSummary } from '../api/sessions'
import { formatDateTime } from '../format'

export default function SessionsPage() {
  const navigate = useNavigate()
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)

  const { revision: live } = useLiveUpdates(['sessions', 'exercises', 'teams'])
  useEffect(() => {
    const controller = new AbortController()
    fetchSessions(controller.signal)
      .then(setSessions)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err))
      })
    return () => controller.abort()
  }, [live])

  async function startEmpty() {
    setStarting(true)
    try {
      const session = await startSession({ name: 'Workout' })
      navigate(`/sessions/${session.id}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start the workout. Try again.')
      setStarting(false)
    }
  }

  return (
    <main className="container container--narrow">
      <header className="page-header">
        <h1>History</h1>
        <button type="button" className="button button--primary button--small page-header-action" onClick={startEmpty} disabled={starting}>
          Start empty workout
        </button>
      </header>

      {error && <p className="error">{error}</p>}
      {sessions && sessions.length === 0 && (
        <div className="empty">
          <p>No workouts logged yet.</p>
          <p className="muted">
            Open a <Link to="/programs">program</Link> and select "Start workout", or start an empty workout.
          </p>
        </div>
      )}

      <ul className="list">
        {sessions?.map((session) => (
          <li key={session.id}>
            <Link to={`/sessions/${session.id}`} className="list-item">
              <span className="list-title">
                {session.name}
                {!session.finishedAt && <span className="badge badge--active">In progress</span>}
              </span>
              <span className="muted">
                {formatDateTime(session.startedAt)} · {session.exerciseCount}{' '}
                {session.exerciseCount === 1 ? 'exercise' : 'exercises'} · {session.completedSetCount}{' '}
                {session.completedSetCount === 1 ? 'set' : 'sets'}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  )
}
