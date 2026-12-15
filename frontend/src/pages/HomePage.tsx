import { useLiveUpdates } from '../live'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowUpRight, ChevronDown, Play, Plus, SlidersHorizontal } from 'lucide-react'
import Plates from '../components/Plates'
import { Link, useNavigate } from 'react-router'
import { ApiError } from '../api/auth'
import { fetchOverview, type Overview, type OverviewWorkout } from '../api/overview'
import { activateProgram, fetchPrograms, type ProgramSummary } from '../api/programs'
import { startSession, type SessionSummary, type VariantSelection } from '../api/sessions'
import { useAuth } from '../auth/AuthContext'
import { dayColor } from '../dayColors'
import { formatDateTime, formatDaysAgo } from '../format'

/**
 * The start page of a signed-in user: the workout in progress, the next day of the active
 * program with a start button, the other days of the program, and the last workouts.
 */
export default function HomePage() {
  const [today] = useState(() => new Date())
  const { user } = useAuth()
  const navigate = useNavigate()
  const [overview, setOverview] = useState<Overview | null>(null)
  // Only when the user has programs but none is active, to choose one
  const [programs, setPrograms] = useState<ProgramSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [workoutToStart, setWorkoutToStart] = useState<OverviewWorkout | null>(null)
  const skipConfirmation = useRef<HTMLDialogElement>(null)
  const [variantSelections, setVariantSelections] = useState<Record<number, Record<number, VariantSelection>>>({})
  const [reload, setReload] = useState(0)

  const { revision: live } = useLiveUpdates(['programs', 'sessions', 'exercises', 'teams'])
  useEffect(() => {
    const controller = new AbortController()
    fetchOverview(controller.signal)
      .then(async (data) => {
        setOverview(data)
        if (!data.activeProgram && data.programCount > 0) {
          setPrograms(await fetchPrograms(controller.signal))
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err))
      })
    return () => controller.abort()
  }, [live, reload])

  useEffect(() => {
    if (workoutToStart) skipConfirmation.current?.showModal()
  }, [workoutToStart])

  async function start(workoutId?: number) {
    setBusy(true)
    setError(null)
    try {
      const session = await startSession(
        workoutId ? { programWorkoutId: workoutId, variantSelections: variantSelections[workoutId] } : { name: 'Workout' },
      )
      navigate(`/sessions/${session.id}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start the workout. Try again.')
      setBusy(false)
    }
  }

  function selectVariant(workoutId: number, slotId: number, value?: VariantSelection) {
    setVariantSelections((current) => {
      const selections = { ...current[workoutId] }
      if (value) selections[slotId] = value
      else delete selections[slotId]
      return { ...current, [workoutId]: selections }
    })
  }

  async function activate(programId: number) {
    setBusy(true)
    setError(null)
    try {
      await activateProgram(programId)
      setPrograms(null)
      setReload((n) => n + 1)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change the active program. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!overview) {
    return <main className="container container--narrow">{error ? <p className="error">{error}</p> : <HomeSkeleton />}</main>
  }

  const program = overview.activeProgram
  const nextIndex = program ? program.workouts.findIndex((w) => w.id === program.nextWorkoutId) : -1
  const next = program && nextIndex >= 0 ? program.workouts[nextIndex] : null

  return (
    <main className="container container--narrow home">
      <header className="page-header">
        <div>
          <p className="eyebrow">{today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1>Hi{user ? `, ${user.firstName || user.username}` : ''}</h1>
        </div>
        <button className="button button--ghost page-header-action" disabled={busy} onClick={() => start()}>
          <Plus size={18} />
          Quick start
        </button>
      </header>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {overview.inProgress && <InProgressCard session={overview.inProgress} />}

      <div className="dashboard">
        <div>
          {program && next && (
            <section
              className="next-card"
              style={{ '--day-color': dayColor(nextIndex) } as CSSProperties}
              aria-labelledby="next-title"
            >
              <Plates />
              <p className="next-label">
                Next up · <Link to={`/programs/${program.id}`}>{program.name}</Link>
              </p>
              <div className="next-day">
                <div className="next-day-text">
                  <h2 id="next-title">{next.name}</h2>
                  <p className="muted">
                    Day {nextIndex + 1} of {program.workouts.length} · {exerciseCount(next)}
                  </p>
                  <p className="muted">{next.lastDoneAt ? `Last done: ${formatDaysAgo(next.lastDoneAt)}` : 'Not done yet'}</p>
                </div>
              </div>
              <VariantPicker
                workout={next}
                selections={variantSelections[next.id]}
                disabled={busy}
                onSelect={(slotId, value) => selectVariant(next.id, slotId, value)}
              />
              <button type="button" className="button next-start" disabled={busy} onClick={() => start(next.id)}>
                <Play size={18} fill="currentColor" /> Start {next.name}
              </button>
            </section>
          )}

          {program && program.workouts.length > 1 && (
            <section className="home-section" aria-labelledby="other-days-title">
              <h2 id="other-days-title" className="home-heading">
                Other training days
              </h2>
              <ul className="day-list">
                {program.workouts.map((workout, index) =>
                  workout.id === next?.id ? null : (
                    <li
                      key={workout.id}
                      className="day-row day-row--workout"
                      style={{ '--day-color': dayColor(index) } as CSSProperties}
                    >
                      <span className="day-number day-number--small" aria-hidden="true">
                        {index + 1}
                      </span>
                      <div className="day-row-text">
                        <strong>{workout.name}</strong>
                        <span className="muted">
                          {exerciseCount(workout)} · {workout.lastDoneAt ? formatDaysAgo(workout.lastDoneAt) : 'Not done yet'}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="button button--ghost day-row-start"
                        disabled={busy}
                        aria-label={`Start ${workout.name}`}
                        onClick={() => {
                          if (next) setWorkoutToStart(workout)
                          else void start(workout.id)
                        }}
                      >
                        Start <ArrowUpRight size={17} />
                      </button>
                      <VariantPicker
                        workout={workout}
                        selections={variantSelections[workout.id]}
                        disabled={busy}
                        onSelect={(slotId, value) => selectVariant(workout.id, slotId, value)}
                      />
                    </li>
                  ),
                )}
              </ul>
            </section>
          )}

          {program && program.workouts.length === 0 && (
            <div className="empty">
              <p>
                <strong>{program.name}</strong> has no workout days yet.
              </p>
              <p>
                <Link to={`/programs/${program.id}`}>Add the days</Link>
              </p>
            </div>
          )}

          {!program && overview.programCount === 0 && (
            <div className="empty home-empty">
              <p>
                <strong>Create your first training program</strong>
              </p>
              <p className="muted">Add your training days, for example Push, Pull and Legs. The app then shows the next day here.</p>
              <Link to="/programs/new" className="button button--primary">
                New program
              </Link>
            </div>
          )}

          {!program && overview.programCount > 0 && (
            <section className="home-section" aria-labelledby="choose-title">
              <h2 id="choose-title" className="home-heading">
                Choose your active program
              </h2>
              <p className="muted">The home page shows the next training day of the active program.</p>
              <ul className="day-list">
                {programs
                  ?.filter((p) => !p.archived)
                  .map((p) => (
                    <li key={p.id} className="day-row">
                      <div className="day-row-text">
                        <strong>{p.name}</strong>
                        <span className="muted">
                          {p.workoutCount} {p.workoutCount === 1 ? 'day' : 'days'}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="button button--ghost day-row-start"
                        disabled={busy}
                        aria-label={`Make ${p.name} active`}
                        onClick={() => activate(p.id)}
                      >
                        Make active
                      </button>
                    </li>
                  ))}
              </ul>
              {programs && programs.every((p) => p.archived) && (
                <p className="muted">
                  All your programs are archived. <Link to="/programs">Open the programs</Link> to restore one, or create a new one.
                </p>
              )}
            </section>
          )}
        </div>
        <section className="home-section recent" aria-labelledby="recent-title">
          <div className="home-heading-row">
            <h2 id="recent-title" className="home-heading">
              Recent workouts
            </h2>
            {overview.recentSessions.length > 0 && <Link to="/sessions">See all</Link>}
          </div>
          {overview.recentSessions.length === 0 ? (
            <p className="muted">No workouts yet. Your finished workouts show here.</p>
          ) : (
            <ul className="list">
              {overview.recentSessions.map((session) => (
                <li key={session.id}>
                  <Link to={`/sessions/${session.id}`} className="list-item">
                    <span className="list-title">
                      {session.name}
                      {!session.finishedAt && <span className="badge badge--active">In progress</span>}
                    </span>
                    <span className="muted">
                      {formatDaysAgo(session.startedAt)} · {session.completedSetCount}{' '}
                      {session.completedSetCount === 1 ? 'set' : 'sets'}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <dialog
        ref={skipConfirmation}
        className="workout-confirm"
        aria-labelledby="skip-workout-title"
        aria-describedby="skip-workout-detail"
        onClose={() => setWorkoutToStart(null)}
      >
        <h2 id="skip-workout-title">Skip the next workout?</h2>
        {next && workoutToStart && (
          <p id="skip-workout-detail">
            {next.name} is next in your program. Skip it and start {workoutToStart.name}?
          </p>
        )}
        <div className="save-bar-actions">
          <button type="button" className="button button--ghost" onClick={() => skipConfirmation.current?.close()}>
            Cancel
          </button>
          <button
            type="button"
            className="button button--primary"
            disabled={busy || !workoutToStart}
            onClick={() => {
              if (!workoutToStart) return
              skipConfirmation.current?.close()
              void start(workoutToStart.id)
            }}
          >
            Skip and start
          </button>
        </div>
      </dialog>
    </main>
  )
}

function VariantPicker({
  workout,
  selections,
  disabled,
  onSelect,
}: {
  workout: OverviewWorkout
  selections?: Record<number, VariantSelection>
  disabled: boolean
  onSelect: (slotId: number, value?: VariantSelection) => void
}) {
  if (!workout.variantSlots?.length) return null

  return (
    <details className="workout-variants">
      <summary>
        <SlidersHorizontal size={17} aria-hidden="true" />
        <span>Choose exercise variants</span>
        <ChevronDown className="workout-variants-chevron" size={17} aria-hidden="true" />
      </summary>
      <div className="workout-variant-fields">
        {workout.variantSlots.map((slot) => (
          <label key={slot.id}>
            <span>{slot.variants[0].exerciseName}</span>
            <select
              value={selections?.[slot.id]?.variantId ?? ''}
              disabled={disabled}
              onChange={(event) => {
                const variant = slot.variants.find((item) => item.id === Number(event.target.value))
                onSelect(slot.id, variant && { variantId: variant.id, exerciseId: variant.exerciseId })
              }}
            >
              <option value="">Automatic rotation</option>
              {slot.variants.map((variant, index) => (
                <option key={variant.id} value={variant.id}>
                  {'ABC'[index]} · {variant.exerciseName}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </details>
  )
}

function exerciseCount(workout: OverviewWorkout): string {
  return `${workout.exerciseCount} ${workout.exerciseCount === 1 ? 'exercise' : 'exercises'}`
}

function InProgressCard({ session }: { session: SessionSummary }) {
  return (
    <section className="in-progress-card" aria-label="Workout in progress">
      <div>
        <p className="next-label">Workout in progress</p>
        <h2>{session.name}</h2>
        <p className="muted">
          Started {formatDateTime(session.startedAt)} · {session.completedSetCount} {session.completedSetCount === 1 ? 'set' : 'sets'}{' '}
          done
        </p>
      </div>
      <Link to={`/sessions/${session.id}`} className="button button--primary">
        Continue
      </Link>
    </section>
  )
}

/** Grey shapes in the place of the next-day card and the day list, while the page loads. */
function HomeSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <span className="skeleton skeleton-line home-skeleton-title" />
      <div className="next-card next-card--skeleton">
        <span className="skeleton skeleton-line skeleton-line--short" />
        <span className="skeleton home-skeleton-block" />
        <span className="skeleton home-skeleton-button" />
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="day-row">
          <span className="skeleton skeleton-line" />
        </div>
      ))}
    </div>
  )
}
