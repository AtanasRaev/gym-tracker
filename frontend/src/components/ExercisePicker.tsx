import { useEffect, useRef, useState } from 'react'
import { fetchExercises, type Exercise } from '../api/exercises'

interface ExercisePickerProps {
  open: boolean
  onPick: (exercise: Exercise) => void
  onClose: () => void
}

/** A dialog to find an exercise in the catalog by name. */
export default function ExercisePicker({ open, onPick, onClose }: ExercisePickerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Exercise[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  // Search after the user stops typing for a moment
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setLoading(true)
      fetchExercises(0, 30, controller.signal, query)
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
  }, [open, query])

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
      {error && <p className="error">{error}</p>}
      <ul className={`picker-list${loading ? ' picker-list--loading' : ''}`}>
        {results.map((exercise) => (
          <li key={exercise.id}>
            <button type="button" onClick={() => onPick(exercise)}>
              <span>{exercise.name}</span>
              {exercise.primaryMuscles.length > 0 && (
                <span className="picker-muscles">{exercise.primaryMuscles.join(', ')}</span>
              )}
            </button>
          </li>
        ))}
        {!loading && !error && results.length === 0 && <li className="picker-empty">No exercises found.</li>}
      </ul>
    </dialog>
  )
}
