import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { fetchPrograms, type ProgramSummary } from '../api/programs'
import { formatDate } from '../format'

export default function ProgramsPage() {
  const [programs, setPrograms] = useState<ProgramSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetchPrograms(controller.signal)
      .then(setPrograms)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err))
      })
    return () => controller.abort()
  }, [])

  const archivedCount = programs?.filter((p) => p.archived).length ?? 0
  const visible = programs?.filter((p) => showArchived || !p.archived) ?? []

  return (
    <main className="container container--narrow">
      <header className="page-header">
        <h1>Programs</h1>
        <Link to="/programs/new" className="button button--primary button--small page-header-action">
          New program
        </Link>
      </header>

      {error && <p className="error">{error}</p>}
      {programs && programs.length === 0 && (
        <div className="empty">
          <p>You have no programs yet.</p>
          <p className="muted">A program is a list of workouts, for example "Push", "Pull" and "Legs".</p>
        </div>
      )}

      <ul className="list">
        {visible.map((program) => (
          <li key={program.id}>
            <Link to={`/programs/${program.id}`} className="list-item">
              <span className="list-title">
                {program.name}
                {program.archived && <span className="badge">Archived</span>}
              </span>
              <span className="muted">
                {program.workoutCount} {program.workoutCount === 1 ? 'workout' : 'workouts'} · edited{' '}
                {formatDate(program.updatedAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {archivedCount > 0 && (
        <button type="button" className="link-button" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? 'Hide archived programs' : `Show archived programs (${archivedCount})`}
        </button>
      )}
    </main>
  )
}
