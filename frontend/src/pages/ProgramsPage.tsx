import { useLiveUpdates } from '../live'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../api/auth'
import { activateProgram, fetchPrograms, type ProgramSummary } from '../api/programs'
import { formatDate } from '../format'

export default function ProgramsPage() {
  const [programs, setPrograms] = useState<ProgramSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [busy, setBusy] = useState(false)

  async function activate(id: number) {
    setBusy(true)
    setError(null)
    try {
      await activateProgram(id)
      setPrograms((current) => current?.map((p) => ({ ...p, active: p.id === id })) ?? null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change the active program. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const { revision: live } = useLiveUpdates(['programs', 'exercises', 'teams'])
  useEffect(() => {
    const controller = new AbortController()
    fetchPrograms(controller.signal)
      .then(setPrograms)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err))
      })
    return () => controller.abort()
  }, [live])

  const archivedCount = programs?.filter((p) => p.archived).length ?? 0
  // The active program first, then the others in the order of the last edit
  const visible = (programs?.filter((p) => showArchived || !p.archived) ?? []).sort(
    (a, b) => Number(b.active) - Number(a.active),
  )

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
          <li key={program.id} className={`program-row${program.active ? ' program-row--active' : ''}`}>
            <Link to={`/programs/${program.id}`} className="list-item">
              <span className="list-title">
                {program.name}
                {program.active && <span className="badge badge--active">Active</span>}
                {program.archived && <span className="badge">Archived</span>}
              </span>
              <span className="muted">
                {program.workoutCount} {program.workoutCount === 1 ? 'workout' : 'workouts'} · edited{' '}
                {formatDate(program.updatedAt)}
              </span>
            </Link>
            {!program.active && !program.archived && (
              <button type="button" className="button button--ghost button--small program-row-action" disabled={busy}
                aria-label={`Make ${program.name} the active program`} onClick={() => activate(program.id)}>
                Make active
              </button>
            )}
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
