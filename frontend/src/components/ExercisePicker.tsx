import { useEffect, useRef, useState } from 'react'
import { fetchExercises, fetchMuscles, formatEnum, thumbnailUrl, type Exercise } from '../api/exercises'

interface ExercisePickerProps {
  open: boolean
  onPick: (exercise: Exercise) => void
  onClose: () => void
}

/**
 * A dialog to find an exercise in the catalog by name, primary muscle and secondary muscle.
 * The + button adds an exercise. A click on the row shows all the details of the exercise.
 */
export default function ExercisePicker({ open, onPick, onClose }: ExercisePickerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [primary, setPrimary] = useState('')
  const [secondary, setSecondary] = useState('')
  const [muscles, setMuscles] = useState<string[]>([])
  const [results, setResults] = useState<Exercise[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [detail, setDetail] = useState<Exercise | null>(null)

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
      fetchExercises(0, 30, controller.signal, query, { primary, secondary })
        .then((page) => {
          setResults(page.content)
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
  }, [open, query, primary, secondary])

  return (
    <dialog
      ref={dialogRef}
      className="picker"
      onClose={() => {
        setDetail(null)
        onClose()
      }}
      onCancel={(e) => {
        // Escape in the details goes back to the list, not out of the dialog
        if (detail) {
          e.preventDefault()
          setDetail(null)
        }
      }}
      aria-label="Add an exercise"
    >
      {detail && <ExerciseDetails exercise={detail} onBack={() => setDetail(null)} onAdd={() => onPick(detail)} />}
      {/* Hidden, not removed, so the search and the scroll position stay when the user goes back */}
      <div className="picker-browse" hidden={detail !== null}>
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
      <ul className={`picker-list${loading ? ' picker-list--loading' : ''}`}>
        {results.map((exercise) => (
          <li key={exercise.id} className="picker-row">
            <button type="button" className="picker-open" onClick={() => setDetail(exercise)}>
              {exercise.imageUrls[0] ? (
                <img className="picker-thumb" src={thumbnailUrl(exercise.imageUrls[0])} alt="" loading="lazy" />
              ) : (
                <span className="picker-thumb picker-thumb--empty" aria-hidden="true" />
              )}
              <span className="picker-text">
                <span>{exercise.name}</span>
                <span className="picker-meta">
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
        {!loading && !error && results.length === 0 && <li className="picker-empty">No exercises found.</li>}
      </ul>
      </div>
    </dialog>
  )
}

interface ExerciseDetailsProps {
  exercise: Exercise
  onBack: () => void
  onAdd: () => void
}

/** All the catalog data for one exercise: images, facts, muscles and the steps. */
function ExerciseDetails({ exercise, onBack, onAdd }: ExerciseDetailsProps) {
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
          <p className="muted">No images.</p>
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
