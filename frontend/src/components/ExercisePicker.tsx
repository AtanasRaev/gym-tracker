import { useEffect, useRef, useState } from 'react'
import { fetchExercises, fetchMuscles, formatEnum, thumbnailUrl, type Exercise } from '../api/exercises'

interface ExercisePickerProps {
  open: boolean
  onPick: (exercise: Exercise) => void
  onClose: () => void
}

/** A dialog to find an exercise in the catalog by name and primary muscle. */
export default function ExercisePicker({ open, onPick, onClose }: ExercisePickerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [muscle, setMuscle] = useState<string | null>(null)
  const [muscles, setMuscles] = useState<string[]>([])
  const [results, setResults] = useState<Exercise[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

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
      fetchExercises(0, 30, controller.signal, query, muscle ?? undefined)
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
  }, [open, query, muscle])

  return (
    <dialog ref={dialogRef} className="picker" onClose={onClose} aria-label="Add an exercise">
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
        <div className="picker-filters" role="group" aria-label="Filter by muscle">
          <button
            type="button"
            className={`chip${muscle === null ? ' chip--active' : ''}`}
            aria-pressed={muscle === null}
            onClick={() => setMuscle(null)}
          >
            All
          </button>
          {muscles.map((name) => (
            <button
              key={name}
              type="button"
              className={`chip${muscle === name ? ' chip--active' : ''}`}
              aria-pressed={muscle === name}
              onClick={() => setMuscle(muscle === name ? null : name)}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <ul className={`picker-list${loading ? ' picker-list--loading' : ''}`}>
        {results.map((exercise) => (
          <li key={exercise.id}>
            <button type="button" onClick={() => onPick(exercise)}>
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
          </li>
        ))}
        {!loading && !error && results.length === 0 && <li className="picker-empty">No exercises found.</li>}
      </ul>
    </dialog>
  )
}
