import { useLiveUpdates } from '../live'
import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../api/auth'
import {
  deleteExercise,
  fetchEquipment,
  fetchExercises,
  fetchMuscles,
  cardImageUrl,
  formatEnum,
  thumbnailUrl,
  type Exercise,
  type ExerciseSource,
} from '../api/exercises'
import SkeletonImage from './SkeletonImage'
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
 * A dialog to find an exercise in the catalog by name, primary muscle, secondary muscle and equipment.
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
  const [equipment, setEquipment] = useState('')
  // The equipment of the exercises that the search and the other filters leave
  const [equipmentOptions, setEquipmentOptions] = useState<string[]>([])
  const [muscles, setMuscles] = useState<string[]>([])
  const [results, setResults] = useState<Exercise[]>([])
  // The last loaded page, and if there are more pages after it
  const [pageNumber, setPageNumber] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The search that the list shows. While it is not the current search, the list loads.
  const [shownSearch, setShownSearch] = useState<string | null>(null)
  const [view, setView] = useState<View>(LIST)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const activeFilters = [source, primary, secondary, equipment].filter(Boolean).length
  // Changes after a create, edit or delete, so that the list loads again
  const [reload, setReload] = useState(0)
  const search = JSON.stringify([query, primary, secondary, source, equipment, reload])
  const loading = shownSearch !== search

  const { revision: live } = useLiveUpdates(['exercises', 'teams'])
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
    const filters = { primary, secondary, source: source || undefined }
    const timer = setTimeout(() => {
      // Without the options, the equipment filter keeps its last options
      fetchEquipment(controller.signal, query, filters)
        .then(setEquipmentOptions)
        .catch(() => {})
      fetchExercises(0, PAGE_SIZE, controller.signal, query, { ...filters, equipment: equipment || undefined })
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
          if (!controller.signal.aborted) setShownSearch(search)
        })
    }, query.trim() ? 200 : 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [live, open, query, primary, secondary, source, equipment, search])

  /** Adds the exercise, and clears the search and the filters for the next exercise. */
  function pick(exercise: Exercise) {
    setQuery('')
    setPrimary('')
    setSecondary('')
    setSource('')
    setEquipment('')
    setFiltersOpen(false)
    onPick(exercise)
  }

  async function loadMore() {
    const next = pageNumber + 1
    setLoadingMore(true)
    try {
      const page = await fetchExercises(next, PAGE_SIZE, undefined, query, {
        primary,
        secondary,
        source: source || undefined,
        equipment: equipment || undefined,
      })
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
          onAdd={() => pick(view.exercise)}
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
      <div className="picker-toolbar">
        <button
          type="button"
          className={`button button--ghost${activeFilters > 0 ? ' picker-filter-toggle--active' : ''}`}
          aria-expanded={filtersOpen}
          aria-controls="picker-filters"
          disabled={muscles.length === 0}
          onClick={() => setFiltersOpen((v) => !v)}
        >
          Filters{activeFilters > 0 ? ` (${activeFilters})` : ''}
        </button>
        <button
          type="button"
          className="button button--ghost"
          onClick={() => setView({ kind: 'form', exercise: null, back: LIST })}
        >
          + Custom exercise
        </button>
      </div>
      {filtersOpen && muscles.length > 0 && (
        <div className="picker-filters" id="picker-filters">
          <label>
            <span>Show</span>
            <select value={source} onChange={(e) => setSource(e.target.value as ExerciseSource | '')}>
              <option value="">All exercises</option>
              <option value="CUSTOM">My custom</option>
              <option value="CATALOG">Catalog</option>
            </select>
          </label>
          <label>
            <span>Equipment</span>
            <select value={equipment} onChange={(e) => setEquipment(e.target.value)}>
              <option value="">Any</option>
              {/* The chosen value stays in the list, also when the other filters remove it */}
              {(equipment && !equipmentOptions.includes(equipment) ? [equipment, ...equipmentOptions] : equipmentOptions).map(
                (value) => (
                  <option key={value} value={value}>
                    {formatEnum(value)}
                  </option>
                ),
              )}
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
      {error && <p className="error">{error}</p>}
      <ul className="picker-list" aria-busy={loading || loadingMore}>
        {loading && <SkeletonCards count={6} />}
        {!loading && results.map((exercise) => (
          <li key={exercise.id} className="picker-card">
            <button type="button" className="picker-open" onClick={() => setView({ kind: 'details', exercise })}>
              {exercise.imageUrls[0] ? (
                <SkeletonImage
                  className="picker-image"
                  src={cardImageUrl(exercise.imageUrls[0])}
                  alt=""
                  loading="lazy"
                />
              ) : (
                <span className="picker-image picker-image--empty" aria-hidden="true">
                  {exercise.name.charAt(0)}
                </span>
              )}
              <span className="picker-text">
                <span className="picker-name">{exercise.name}</span>
                <span className="picker-meta">
                  {exercise.custom && <span className="tag tag--custom">Custom</span>}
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
              onClick={() => pick(exercise)}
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
        {loadingMore && <SkeletonCards count={4} />}
        {hasMore && !loading && !loadingMore && (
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

/** Grey cards in the shape of exercise cards, shown while the list loads. */
function SkeletonCards({ count }: { count: number }) {
  return Array.from({ length: count }, (_, i) => (
    <li key={`skeleton-${i}`} className="picker-card picker-card--skeleton" aria-hidden="true">
      <span className="picker-image skeleton" />
      <span className="picker-text">
        <span className="skeleton skeleton-line" />
        <span className="skeleton skeleton-line skeleton-line--short" />
      </span>
    </li>
  ))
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
              <SkeletonImage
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
