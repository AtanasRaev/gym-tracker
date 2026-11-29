import { useState, type FormEvent } from 'react'
import { ApiError } from '../api/auth'
import {
  EXERCISE_OPTIONS,
  createExercise,
  formatEnum,
  updateExercise,
  type Exercise,
  type ExerciseInput,
  type ExerciseOptionField,
} from '../api/exercises'

interface ExerciseFormProps {
  /** The exercise to edit, or null to create a new one */
  exercise: Exercise | null
  /** The name to start with when creating, for example the search text */
  initialName?: string
  muscles: string[]
  onSaved: (exercise: Exercise) => void
  onCancel: () => void
}

const OPTION_FIELDS: { field: ExerciseOptionField; label: string }[] = [
  { field: 'category', label: 'Category' },
  { field: 'equipment', label: 'Equipment' },
  { field: 'level', label: 'Level' },
  { field: 'force', label: 'Force' },
  { field: 'mechanic', label: 'Mechanic' },
]

function toInput(exercise: Exercise | null, initialName: string): ExerciseInput {
  return {
    name: exercise?.name ?? initialName,
    primaryMuscles: exercise?.primaryMuscles ?? [],
    secondaryMuscles: exercise?.secondaryMuscles ?? [],
    category: exercise?.category ?? 'STRENGTH',
    level: exercise?.level ?? null,
    equipment: exercise?.equipment ?? null,
    force: exercise?.force ?? null,
    mechanic: exercise?.mechanic ?? null,
    instructions: exercise?.instructions ?? '',
  }
}

/** Creates or edits a custom exercise. Only the name and one primary muscle are required. */
export default function ExerciseForm({ exercise, initialName = '', muscles, onSaved, onCancel }: ExerciseFormProps) {
  const [input, setInput] = useState<ExerciseInput>(() => toInput(exercise, initialName))
  const [errors, setErrors] = useState<Partial<Record<string, string>>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  function toggleMuscle(list: 'primaryMuscles' | 'secondaryMuscles', name: string) {
    setInput((current) => {
      const selected = current[list]
      const adding = !selected.includes(name)
      const next = { ...current, [list]: adding ? [...selected, name] : selected.filter((m) => m !== name) }
      // A muscle is primary or secondary, not both
      if (adding && list === 'primaryMuscles') {
        next.secondaryMuscles = current.secondaryMuscles.filter((m) => m !== name)
      }
      return next
    })
  }

  // The backend sends errors such as "primaryMuscles[0]": show them on the whole list
  function errorFor(field: string): string | undefined {
    return errors[field] ?? Object.entries(errors).find(([key]) => key.startsWith(`${field}[`))?.[1]
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found: Record<string, string> = {}
    if (!input.name.trim()) found.name = 'Name cannot be empty'
    if (input.primaryMuscles.length === 0) found.primaryMuscles = 'Choose at least one primary muscle'
    setErrors(found)
    setMessage(null)
    if (Object.keys(found).length > 0) return

    setSaving(true)
    const body = { ...input, name: input.name.trim(), instructions: input.instructions?.trim() || null }
    try {
      onSaved(exercise ? await updateExercise(exercise.id, body) : await createExercise(body))
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors)
        setMessage(err.message)
      } else {
        setMessage('Could not save. Try again.')
      }
      setSaving(false)
    }
  }

  return (
    <form className="picker-details" onSubmit={submit} noValidate>
      <div className="picker-header">
        <button type="button" className="button button--ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="button" disabled={saving}>
          {saving ? 'Saving…' : exercise ? 'Save changes' : 'Create exercise'}
        </button>
      </div>
      <div className="details-body exercise-form">
        <h2>{exercise ? 'Edit exercise' : 'New custom exercise'}</h2>
        <p className="muted">Only you can see your custom exercises.</p>
        {message && <p className="error">{message}</p>}

        <div className={`field${errorFor('name') ? ' field--invalid' : ''}`}>
          <label htmlFor="exercise-name">Name</label>
          <input
            id="exercise-name"
            value={input.name}
            maxLength={255}
            autoFocus
            aria-invalid={errorFor('name') ? true : undefined}
            onChange={(e) => setInput({ ...input, name: e.target.value })}
          />
          {errorFor('name') && <span className="field-error">{errorFor('name')}</span>}
        </div>

        {(['primaryMuscles', 'secondaryMuscles'] as const).map((list) => (
          <fieldset key={list} className={`muscle-picker${errorFor(list) ? ' field--invalid' : ''}`}>
            <legend>
              {list === 'primaryMuscles' ? 'Primary muscles' : 'Secondary muscles'}
              {list === 'secondaryMuscles' && <span className="muted"> (optional)</span>}
            </legend>
            <div className="muscle-options">
              {muscles.map((name) => {
                const isPrimary = list === 'secondaryMuscles' && input.primaryMuscles.includes(name)
                return (
                  <label
                    key={name}
                    className={`chip${input[list].includes(name) ? ' chip--active' : ''}${isPrimary ? ' chip--disabled' : ''}`}
                    title={isPrimary ? 'Already a primary muscle' : undefined}
                  >
                    <input
                      type="checkbox"
                      checked={input[list].includes(name)}
                      disabled={isPrimary}
                      onChange={() => toggleMuscle(list, name)}
                    />
                    {name}
                  </label>
                )
              })}
            </div>
            {errorFor(list) && <span className="field-error">{errorFor(list)}</span>}
          </fieldset>
        ))}

        <div className="exercise-form-options">
          {OPTION_FIELDS.map(({ field, label }) => (
            <label key={field} className="field">
              <span>{label}</span>
              <select
                value={input[field] ?? ''}
                onChange={(e) => setInput({ ...input, [field]: e.target.value || null })}
              >
                <option value="">Not set</option>
                {EXERCISE_OPTIONS[field].map((value) => (
                  <option key={value} value={value}>
                    {formatEnum(value)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>

        <div className={`field${errorFor('instructions') ? ' field--invalid' : ''}`}>
          <label htmlFor="exercise-instructions">Instructions (optional)</label>
          <textarea
            id="exercise-instructions"
            rows={5}
            maxLength={5000}
            value={input.instructions ?? ''}
            onChange={(e) => setInput({ ...input, instructions: e.target.value })}
          />
          <span className={errorFor('instructions') ? 'field-error' : 'field-hint'}>
            {errorFor('instructions') ?? 'Put each step on a new line.'}
          </span>
        </div>
      </div>
    </form>
  )
}
