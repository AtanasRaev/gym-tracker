import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/auth'
import {
  deleteExercise,
  fetchExercises,
  fetchMuscles,
  formatEnum,
  thumbnailUrl,
  type Exercise,
  type ExerciseSource,
} from '../api/exercises'
import ExerciseForm from './ExerciseForm'

interface ExercisePickerProps {
  open: boolean
  onPick: (exercise: Exercise) => void
  onClose: () => void
}

/** What the dialog shows: the list, the details of one exercise, or the custom exercise form. */
type View =
  | { kind: 'list' }
  | { kind: 'details'; exercise: Exercise }
  | { kind: 'form'; exercise: Exercise | null; back: View }

const LIST: View = { kind: 'list' }

/**
 * A dialog to find an exercise in the catalog by name, primary muscle and secondary muscle.
 * The + button adds an exercise. A click on the row shows all the details of the exercise.
 * The user can also create, edit and delete their own custom exercises here.
 */
const PAGE_SIZE = 30

export default function ExercisePicker({ open, onPick, onClose }: ExercisePickerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [primary, setPrimary] = useState('')
  const [secondary, setSecondary] = useState('')
  const [source, setSource] = useState<ExerciseSource | ''>('')
  const [muscles, setMuscles] = useState<string[]>([])
  const [results, setResults] = useState<Exercise[]>([])
  // The last loaded page, and if there are more pages after it
  const [pageNumber, setPageNumber] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [view, setView] = useState<View>(LIST)
  // Changes after a create, edit or delete, so that the list loads again
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  // Load the muscle filter once. Without it, the picker still works with the name search.
  useEffect(() => {
    if (!open || muscles.length > 0) return
    const controller = new AbortController()
    fetchMuscles(controller.signal)
      .then(setMuscles)
      .catch(() => {})
    return () => controller.abort()
  }, [open, muscles.length])

  // Search after the user stops typing for a moment
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setLoading(true)
      fetchExercises(0, PAGE_SIZE, controller.signal, query, { primary, secondary, source: source || undefined })
        .then((page) => {
          setResults(page.content)
          setPageNumber(0)
          setHasMore(page.page.totalPages > 1)
          setError(null)
        })
        .catch(() => {
          if (!controller.signal.aborted) setError('Could not load exercises. Try again.')
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [open, query, primary, secondary, source, reload])

  async function loadMore() {
    const next = pageNumber + 1
    setLoadingMore(true)
    try {
      const page = await fetchExercises(next, PAGE_SIZE, undefined, query, { primary, secondary, source: source || undefined })
      // Skip a row that is already in the list, if the data changed between the two pages
      setResults((current) => [...current, ...page.content.filter((e) => !current.some((c) => c.id === e.id))])
      setPageNumber(next)
      setHasMore(next + 1 < page.page.totalPages)
    } catch {
      setError('Could not load more exercises. Try again.')
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="picker"
      onClose={() => {
        setView(LIST)
        onClose()
      }}
      onCancel={(e) => {
        // Escape in the details or the form goes back one step, not out of the dialog
        if (view.kind !== 'list') {
          e.preventDefault()
          setView(view.kind === 'form' ? view.back : LIST)
        }
      }}
      aria-label="Add an exercise"
    >
      {view.kind === 'details' && (
        <ExerciseDetails
          exercise={view.exercise}
          onBack={() => setView(LIST)}
          onAdd={() => onPick(view.exercise)}
          onEdit={() => setView({ kind: 'form', exercise: view.exercise, back: view })}
          onDeleted={() => {
            setReload((n) => n + 1)
            setView(LIST)
          }}
        />
      )}
      {view.kind === 'form' && (
        <ExerciseForm
          exercise={view.exercise}
          initialName={query.trim()}
          muscles={muscles}
          onCancel={() => setView(view.back)}
          onSaved={(saved) => {
            setReload((n) => n + 1)
            setView({ kind: 'details', exercise: saved })
          }}
        />
      )}
      {/* Hidden, not removed, so the search and the scroll position stay when the user goes back */}
      <div className="picker-browse" hidden={view.kind !== 'list'}>
      <div className="picker-header">
        <input
          type="search"
          placeholder="Search exercises"
          aria-label="Search exercises"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
        <button type="button" className="button button--ghost" onClick={onClose}>
          Close
        </button>
      </div>
      {muscles.length > 0 && (
        <div className="picker-filters">
          <label>
            <span>Show</span>
            <select value={source} onChange={(e) => setSource(e.target.value as ExerciseSource | '')}>
              <option value="">All exercises</option>
              <option value="CUSTOM">My custom</option>
              <option value="CATALOG">Catalog</option>
            </select>
          </label>
          <label>
            <span>Primary muscle</span>
            <select value={primary} onChange={(e) => setPrimary(e.target.value)}>
              <option value="">Any</option>
              {muscles.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Secondary muscle</span>
            <select value={secondary} onChange={(e) => setSecondary(e.target.value)}>
              <option value="">Any</option>
              {muscles.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="picker-create">
        <button
          type="button"
          className="button button--ghost"
          onClick={() => setView({ kind: 'form', exercise: null, back: LIST })}
        >
          + Create custom exercise
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      <ul className={`picker-list${loading ? ' picker-list--loading' : ''}`}>
        {results.map((exercise) => (
          <li key={exercise.id} className="picker-row">
            <button type="button" className="picker-open" onClick={() => setView({ kind: 'details', exercise })}>
              {exercise.imageUrls[0] ? (
                <img className="picker-thumb" src={thumbnailUrl(exercise.imageUrls[0])} alt="" loading="lazy" />
              ) : (
                <span className="picker-thumb picker-thumb--empty" aria-hidden="true" />
              )}
              <span className="picker-text">
                <span>{exercise.name}</span>
                <span className="picker-meta">
                  {exercise.custom && <span className="tag tag--custom">Custom</span>}
                  {exercise.category && <span className="tag">{formatEnum(exercise.category)}</span>}
                  {exercise.primaryMuscles.length > 0 && (
                    <span className="picker-muscles">{exercise.primaryMuscles.join(', ')}</span>
                  )}
                </span>
              </span>
            </button>
            <button
              type="button"
              className="picker-add"
              aria-label={`Add ${exercise.name}`}
              title="Add"
              onClick={() => onPick(exercise)}
            >
              +
            </button>
          </li>
        ))}
        {!loading && !error && results.length === 0 && (
          <li className="picker-empty">
            <p>No exercises found.</p>
            {query.trim() && (
              <button
                type="button"
                className="button"
                onClick={() => setView({ kind: 'form', exercise: null, back: LIST })}
              >
                Create “{query.trim()}”
              </button>
            )}
          </li>
        )}
        {hasMore && !loading && (
          <li className="picker-more">
            <button type="button" className="button button--ghost" disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? 'Loading…' : 'Show more'}
            </button>
          </li>
        )}
      </ul>
      </div>
    </dialog>
  )
}

interface ExerciseDetailsProps {
  exercise: Exercise
  onBack: () => void
  onAdd: () => void
  onEdit: () => void
  onDeleted: () => void
}

/** All the catalog data for one exercise: images, facts, muscles and the steps. */
function ExerciseDetails({ exercise, onBack, onAdd, onEdit, onDeleted }: ExerciseDetailsProps) {
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  async function remove() {
    if (!window.confirm(`Delete “${exercise.name}”? You cannot undo this.`)) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteExercise(exercise.id)
      onDeleted()
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Could not delete. Try again.')
      setDeleting(false)
    }
  }

  const facts = (
    [
      ['Category', exercise.category],
      ['Level', exercise.level],
      ['Equipment', exercise.equipment],
      ['Force', exercise.force],
      ['Mechanic', exercise.mechanic],
    ] as const
  ).flatMap(([label, value]) => (value ? [{ label, value }] : []))
  const steps = (exercise.instructions ?? '')
    .split('\n')
    .map((step) => step.trim())
    .filter((step) => step.length > 0)

  return (
    <div className="picker-details">
      <div className="picker-header">
        <button type="button" className="button button--ghost" onClick={onBack} autoFocus>
          ← Back
        </button>
        <button type="button" className="button" onClick={onAdd}>
          Add exercise
        </button>
      </div>
      <div className="details-body">
        <h2>{exercise.name}</h2>
        {exercise.custom && (
          <div className="details-custom">
            <span className="tag tag--custom">Custom · only you can see it</span>
            <button type="button" className="button button--ghost" onClick={onEdit}>
              Edit
            </button>
            <button type="button" className="button button--ghost button--danger" onClick={remove} disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        )}
        {deleteError && <p className="error">{deleteError}</p>}
        {exercise.imageUrls.length > 0 ? (
          <div className="details-images">
            {exercise.imageUrls.map((url, i) => (
              <img
                key={url}
                src={thumbnailUrl(url, 480, false)}
                alt={`${exercise.name}, image ${i + 1} of ${exercise.imageUrls.length}`}
              />
            ))}
          </div>
        ) : (
          !exercise.custom && <p className="muted">No images.</p>
        )}
        {facts.length > 0 && (
          <dl className="details-facts">
            {facts.map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{formatEnum(value)}</dd>
              </div>
            ))}
          </dl>
        )}
        <dl className="details-facts details-muscles">
          <div>
            <dt>Primary muscles</dt>
            <dd>{exercise.primaryMuscles.join(', ') || '—'}</dd>
          </div>
          <div>
            <dt>Secondary muscles</dt>
            <dd>{exercise.secondaryMuscles.join(', ') || '—'}</dd>
          </div>
        </dl>
        <h3>Instructions</h3>
        {steps.length > 0 ? (
          <ol className="details-steps">
            {steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        ) : (
          <p className="muted">No instructions.</p>
        )}
      </div>
    </div>
  )
}
