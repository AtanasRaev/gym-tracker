import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ApiError, type FieldErrors } from '../api/auth'
import type { Exercise } from '../api/exercises'
import {
  createProgram,
  deleteProgram,
  fetchProgram,
  updateProgram,
  type Program,
  type ProgramExercise,
  type ProgramExerciseInput,
  type ProgramInput,
} from '../api/programs'
import { startSession } from '../api/sessions'
import ExercisePicker from '../components/ExercisePicker'
import { newKey, toNumber, toText } from '../format'

interface DraftSet {
  key: string
  id?: number
  targetReps: string
  /** Not shown. Kept so that a save does not delete a weight saved before. */
  targetKg: string
}

interface DraftExercise {
  key: string
  id?: number
  exerciseId: number
  exerciseName: string
  restSeconds: string
  notes: string
  sets: DraftSet[]
  /** Variants B and C. Always empty on an alternate. */
  alternates: DraftExercise[]
}

/** The most variants of one slot: A, B and C. */
const MAX_VARIANTS = 3
const VARIANT_LETTERS = ['A', 'B', 'C']

interface DraftWorkout {
  key: string
  id?: number
  name: string
  exercises: DraftExercise[]
}

interface Draft {
  name: string
  description: string
  archived: boolean
  workouts: DraftWorkout[]
}

const EMPTY_DRAFT: Draft = { name: '', description: '', archived: false, workouts: [] }

function toDraft(program: Program): Draft {
  return {
    name: program.name,
    description: program.description ?? '',
    archived: program.archived,
    workouts: program.workouts.map((w) => ({
      key: newKey(),
      id: w.id,
      name: w.name,
      exercises: w.exercises.map(toDraftExercise),
    })),
  }
}

function toDraftExercise(e: ProgramExercise): DraftExercise {
  return {
    key: newKey(),
    id: e.id,
    exerciseId: e.exerciseId,
    exerciseName: e.exerciseName,
    restSeconds: toText(e.restSeconds),
    notes: e.notes ?? '',
    sets: e.sets.map((s) => ({
      key: newKey(),
      id: s.id,
      targetReps: toText(s.targetReps),
      targetKg: toText(s.targetKg),
    })),
    alternates: (e.alternates ?? []).map(toDraftExercise),
  }
}

function newDraftExercise(exercise: Exercise): DraftExercise {
  return {
    key: newKey(),
    exerciseId: exercise.id,
    exerciseName: exercise.name,
    restSeconds: '',
    notes: '',
    sets: [1, 2, 3].map(() => ({ key: newKey(), targetReps: '10', targetKg: '' })),
    alternates: [],
  }
}

function toExerciseInput(e: DraftExercise): ProgramExerciseInput {
  return {
    id: e.id,
    exerciseId: e.exerciseId,
    restSeconds: toNumber(e.restSeconds),
    notes: e.notes.trim() || null,
    sets: e.sets.map((s) => ({ id: s.id, targetReps: toNumber(s.targetReps)!, targetKg: toNumber(s.targetKg) })),
  }
}

/** Applies [change] to the exercise or alternate with [key]. */
function mapExercise(list: DraftExercise[], key: string, change: (e: DraftExercise) => DraftExercise): DraftExercise[] {
  return list.map((e) => (e.key === key ? change(e) : { ...e, alternates: mapExercise(e.alternates, key, change) }))
}

function toInput(draft: Draft): ProgramInput {
  return {
    name: draft.name.trim(),
    description: draft.description.trim() || null,
    archived: draft.archived,
    workouts: draft.workouts.map((w) => ({
      id: w.id,
      name: w.name.trim(),
      exercises: w.exercises.map((e) => ({ ...toExerciseInput(e), alternates: e.alternates.map(toExerciseInput) })),
    })),
  }
}

/** The same rules as the backend. The keys are the paths that the backend uses in fieldErrors. */
function validate(draft: Draft): FieldErrors {
  const errors: FieldErrors = {}
  if (!draft.name.trim()) errors.name = 'Name cannot be empty'
  draft.workouts.forEach((w, wi) => {
    const wp = `workouts[${wi}]`
    if (!w.name.trim()) errors[`${wp}.name`] = 'Name cannot be empty'
    const variants = w.exercises.flatMap((e, ei) => [
      { e, ep: `${wp}.exercises[${ei}]` },
      ...e.alternates.map((a, ai) => ({ e: a, ep: `${wp}.exercises[${ei}].alternates[${ai}]` })),
    ])
    variants.forEach(({ e, ep }) => {
      const rest = toNumber(e.restSeconds)
      if (e.restSeconds.trim() && (rest === null || !Number.isInteger(rest) || rest < 0 || rest > 3600)) {
        errors[`${ep}.restSeconds`] = 'Rest must be 0 to 3600 seconds'
      }
      e.sets.forEach((s, si) => {
        const sp = `${ep}.sets[${si}]`
        const reps = toNumber(s.targetReps)
        if (reps === null || !Number.isInteger(reps) || reps < 1 || reps > 1000) {
          errors[`${sp}.targetReps`] = 'Reps must be 1 to 1000'
        }
      })
    })
  })
  return errors
}

/** Common splits. Each name becomes one workout day. */
const TEMPLATES: { label: string; days: string[] }[] = [
  { label: 'Push / Pull / Legs', days: ['Push', 'Pull', 'Legs'] },
  { label: 'Upper / Lower', days: ['Upper', 'Lower'] },
  { label: 'Full body', days: ['Full body'] },
]

/** Moves the item at [index] one place up (-1) or down (+1). */
function move<T>(list: T[], index: number, step: -1 | 1): T[] {
  const target = index + step
  if (target < 0 || target >= list.length) return list
  const copy = [...list]
  ;[copy[index], copy[target]] = [copy[target], copy[index]]
  return copy
}

export default function ProgramEditorPage() {
  const { id } = useParams()
  const programId = id === undefined ? null : Number(id)
  const navigate = useNavigate()

  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [loaded, setLoaded] = useState(programId === null)
  const [dirty, setDirty] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // The workout that gets the exercise from the picker. With a slot, the exercise becomes an alternate of it.
  const [pickerFor, setPickerFor] = useState<{ workout: string; slot?: string } | null>(null)

  useEffect(() => {
    if (programId === null) return
    const controller = new AbortController()
    fetchProgram(programId, controller.signal)
      .then((program) => {
        setDraft(toDraft(program))
        setLoaded(true)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setMessage(err instanceof Error ? err.message : String(err))
      })
    return () => controller.abort()
  }, [programId])

  // Ask before the user closes the tab with changes that are not saved
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function update(change: (d: Draft) => Draft) {
    setDraft(change)
    setDirty(true)
  }

  function updateWorkout(key: string, change: (w: DraftWorkout) => DraftWorkout) {
    update((d) => ({ ...d, workouts: d.workouts.map((w) => (w.key === key ? change(w) : w)) }))
  }

  function updateExercise(workoutKey: string, key: string, change: (e: DraftExercise) => DraftExercise) {
    updateWorkout(workoutKey, (w) => ({ ...w, exercises: mapExercise(w.exercises, key, change) }))
  }

  function addExercise(exercise: Exercise) {
    if (!pickerFor) return
    const { workout, slot } = pickerFor
    if (slot) {
      updateExercise(workout, slot, (e) => ({ ...e, alternates: [...e.alternates, newDraftExercise(exercise)] }))
    } else {
      updateWorkout(workout, (w) => ({ ...w, exercises: [...w.exercises, newDraftExercise(exercise)] }))
    }
    setPickerFor(null)
  }

  async function save(): Promise<Program | null> {
    setMessage(null)
    const found = validate(draft)
    setErrors(found)
    if (Object.keys(found).length > 0) {
      setMessage('Check the highlighted fields.')
      return null
    }
    setBusy(true)
    try {
      const input = toInput(draft)
      const saved = programId === null ? await createProgram(input) : await updateProgram(programId, input)
      setDraft(toDraft(saved))
      setDirty(false)
      if (programId === null) navigate(`/programs/${saved.id}`, { replace: true })
      return saved
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors)
        setMessage(err.message)
      } else {
        setMessage('Could not save the program. Try again.')
      }
      return null
    } finally {
      setBusy(false)
    }
  }

  async function start(workoutIndex: number) {
    // Save first, so the session copies what the user sees
    const program = dirty ? await save() : null
    const workoutId = program ? program.workouts[workoutIndex]?.id : draft.workouts[workoutIndex]?.id
    if (workoutId === undefined) return
    setBusy(true)
    try {
      const session = await startSession({ programWorkoutId: workoutId })
      navigate(`/sessions/${session.id}`)
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Could not start the workout. Try again.')
      setBusy(false)
    }
  }

  async function remove() {
    if (programId === null) return
    if (!window.confirm(`Delete "${draft.name}"? Your logged workouts stay in the history.`)) return
    setBusy(true)
    try {
      await deleteProgram(programId)
      navigate('/programs', { replace: true })
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Could not delete the program. Try again.')
      setBusy(false)
    }
  }

  /** The sets, rest and notes of one exercise or alternate. [ep] is its error path. */
  function renderPlan(workoutKey: string, exercise: DraftExercise, ep: string) {
    const err = (path: string) => errors[path]
    return (
      <>
        <table className="sets-table">
          <thead>
            <tr>
              <th>Set</th>
              <th>Reps</th>
              <th aria-label="Remove" />
            </tr>
          </thead>
          <tbody>
            {exercise.sets.map((set, si) => {
              const sp = `${ep}.sets[${si}]`
              const changeSet = (patch: Partial<DraftSet>) =>
                updateExercise(workoutKey, exercise.key, (e) => ({
                  ...e,
                  sets: e.sets.map((s) => (s.key === set.key ? { ...s, ...patch } : s)),
                }))
              return (
                <tr key={set.key}>
                  <td className="set-number">{si + 1}</td>
                  <td>
                    <input inputMode="numeric" aria-label={`Set ${si + 1} reps`} value={set.targetReps}
                      aria-invalid={err(`${sp}.targetReps`) ? true : undefined}
                      title={err(`${sp}.targetReps`)}
                      onChange={(e) => changeSet({ targetReps: e.target.value })} />
                  </td>
                  <td>
                    <button type="button" className="icon-button" aria-label={`Remove set ${si + 1}`}
                      onClick={() => updateExercise(workoutKey, exercise.key, (e) => ({ ...e, sets: e.sets.filter((s) => s.key !== set.key) }))}>×</button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {exercise.sets.map((_, si) => err(`${ep}.sets[${si}].targetReps`) ?? err(`${ep}.sets[${si}].targetKg`)).filter(Boolean).slice(0, 1).map((m) => (
          <p key="set-error" className="field-error">{m}</p>
        ))}

        <div className="exercise-footer">
          <button type="button" className="link-button" disabled={exercise.sets.length >= 20}
            onClick={() => updateExercise(workoutKey, exercise.key, (e) => {
              const last = e.sets[e.sets.length - 1]
              return { ...e, sets: [...e.sets, { key: newKey(), targetReps: last?.targetReps ?? '10', targetKg: '' }] }
            })}>
            Add set
          </button>
          <label className="inline-field">
            Rest
            <input inputMode="numeric" placeholder="–" value={exercise.restSeconds}
              aria-invalid={err(`${ep}.restSeconds`) ? true : undefined}
              onChange={(e) => updateExercise(workoutKey, exercise.key, (x) => ({ ...x, restSeconds: e.target.value }))} />
            s
          </label>
        </div>
        {err(`${ep}.restSeconds`) && <p className="field-error">{err(`${ep}.restSeconds`)}</p>}
        <input className="notes-input" placeholder="Notes" aria-label="Exercise notes" maxLength={2000} value={exercise.notes}
          onChange={(e) => updateExercise(workoutKey, exercise.key, (x) => ({ ...x, notes: e.target.value }))} />
      </>
    )
  }

  if (!loaded) {
    return <main className="container container--narrow">{message ? <p className="error">{message}</p> : null}</main>
  }

  const err = (path: string) => errors[path]

  return (
    <main className="container container--narrow">
      <header className="page-header">
        <h1>{programId === null ? 'New program' : 'Edit program'}</h1>
        {dirty && <span className="muted">Not saved</span>}
      </header>

      <div className="panel">
        <label className="field">
          <span>Name</span>
          <input
            value={draft.name}
            maxLength={255}
            placeholder="Push Pull Legs"
            aria-invalid={err('name') ? true : undefined}
            onChange={(e) => update((d) => ({ ...d, name: e.target.value }))}
          />
          {err('name') && <span className="field-error">{err('name')}</span>}
        </label>
        <label className="field">
          <span>Description</span>
          <textarea
            rows={2}
            maxLength={2000}
            value={draft.description}
            onChange={(e) => update((d) => ({ ...d, description: e.target.value }))}
          />
        </label>
        {programId !== null && (
          <label className="checkbox">
            <input
              type="checkbox"
              checked={draft.archived}
              onChange={(e) => update((d) => ({ ...d, archived: e.target.checked }))}
            />
            Archived (hidden from the program list)
          </label>
        )}
      </div>

      <div className="section-heading">
        <h2>Workout days</h2>
        <p className="muted">
          Add one workout for each training day, for example Push, Pull and Legs. Then add the exercises of each
          day. You do the days in this order, then start again from the first day.
        </p>
      </div>

      {draft.workouts.length === 0 && (
        <div className="empty">
          <p>Start with a common split, or add the days yourself.</p>
          <div className="template-buttons">
            {TEMPLATES.map((template) => (
              <button
                key={template.label}
                type="button"
                className="button button--ghost"
                onClick={() =>
                  update((d) => ({
                    ...d,
                    workouts: template.days.map((name) => ({ key: newKey(), name, exercises: [] })),
                  }))
                }
              >
                {template.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {draft.workouts.map((workout, wi) => {
        const wp = `workouts[${wi}]`
        return (
          <section key={workout.key} className="panel workout-panel">
            <span className="day-label">Day {wi + 1}</span>
            <div className="panel-header">
              <input
                className="title-input"
                aria-label={`Day ${wi + 1} name`}
                placeholder={['Push', 'Pull', 'Legs'][wi] ?? `Day ${wi + 1}`}
                maxLength={255}
                value={workout.name}
                aria-invalid={err(`${wp}.name`) ? true : undefined}
                onChange={(e) => updateWorkout(workout.key, (w) => ({ ...w, name: e.target.value }))}
              />
              <div className="toolbar">
                <button type="button" className="icon-button" aria-label="Move workout up" disabled={wi === 0}
                  onClick={() => update((d) => ({ ...d, workouts: move(d.workouts, wi, -1) }))}>↑</button>
                <button type="button" className="icon-button" aria-label="Move workout down" disabled={wi === draft.workouts.length - 1}
                  onClick={() => update((d) => ({ ...d, workouts: move(d.workouts, wi, 1) }))}>↓</button>
                <button type="button" className="icon-button" aria-label="Remove workout"
                  onClick={() => update((d) => ({ ...d, workouts: d.workouts.filter((w) => w.key !== workout.key) }))}>×</button>
              </div>
            </div>
            {err(`${wp}.name`) && <p className="field-error">{err(`${wp}.name`)}</p>}

            {workout.exercises.length === 0 && (
              <p className="muted">No exercises for {workout.name.trim() || 'this day'} yet.</p>
            )}

            {workout.exercises.map((exercise, ei) => {
              const ep = `${wp}.exercises[${ei}]`
              const rotates = exercise.alternates.length > 0
              return (
                <div key={exercise.key} className="exercise-block">
                  <div className="exercise-header">
                    <strong>
                      {rotates && <span className="variant-tag">A</span>}
                      {exercise.exerciseName}
                    </strong>
                    <div className="toolbar">
                      <button type="button" className="icon-button" aria-label="Move exercise up" disabled={ei === 0}
                        onClick={() => updateWorkout(workout.key, (w) => ({ ...w, exercises: move(w.exercises, ei, -1) }))}>↑</button>
                      <button type="button" className="icon-button" aria-label="Move exercise down" disabled={ei === workout.exercises.length - 1}
                        onClick={() => updateWorkout(workout.key, (w) => ({ ...w, exercises: move(w.exercises, ei, 1) }))}>↓</button>
                      <button type="button" className="icon-button" aria-label={rotates ? 'Remove exercise and its alternates' : 'Remove exercise'}
                        onClick={() => updateWorkout(workout.key, (w) => ({ ...w, exercises: w.exercises.filter((e) => e.key !== exercise.key) }))}>×</button>
                    </div>
                  </div>
                  {err(`${ep}.exerciseId`) && <p className="field-error">{err(`${ep}.exerciseId`)}</p>}
                  {renderPlan(workout.key, exercise, ep)}

                  {exercise.alternates.map((alternate, ai) => {
                    const ap = `${ep}.alternates[${ai}]`
                    return (
                      <div key={alternate.key} className="alternate-block">
                        <div className="exercise-header">
                          <strong>
                            <span className="variant-tag">{VARIANT_LETTERS[ai + 1]}</span>
                            {alternate.exerciseName}
                          </strong>
                          <button type="button" className="icon-button" aria-label={`Remove alternate ${alternate.exerciseName}`}
                            onClick={() => updateExercise(workout.key, exercise.key, (e) => ({ ...e, alternates: e.alternates.filter((a) => a.key !== alternate.key) }))}>×</button>
                        </div>
                        {err(`${ap}.exerciseId`) && <p className="field-error">{err(`${ap}.exerciseId`)}</p>}
                        {renderPlan(workout.key, alternate, ap)}
                      </div>
                    )
                  })}

                  <div className="alternate-footer">
                    {rotates && (
                      <p className="muted">
                        Each session of this day uses the next one: {VARIANT_LETTERS.slice(0, exercise.alternates.length + 1).join(' → ')} → A.
                      </p>
                    )}
                    {exercise.alternates.length + 1 < MAX_VARIANTS && (
                      <button type="button" className="link-button"
                        onClick={() => setPickerFor({ workout: workout.key, slot: exercise.key })}>
                        Add alternate ({VARIANT_LETTERS[exercise.alternates.length + 1]})
                      </button>
                    )}
                  </div>
                </div>
              )
            })}

            <div className="panel-footer">
              <button type="button" className="button button--ghost" disabled={workout.exercises.length >= 30}
                onClick={() => setPickerFor({ workout: workout.key })}>
                Add exercise to {workout.name.trim() || `day ${wi + 1}`}
              </button>
              {programId !== null && (
                <button type="button" className="button button--primary button--small" disabled={busy}
                  onClick={() => start(wi)}>
                  Start workout
                </button>
              )}
            </div>
          </section>
        )
      })}

      <button type="button" className="button button--ghost add-workout" disabled={draft.workouts.length >= 14}
        onClick={() => update((d) => ({ ...d, workouts: [...d.workouts, { key: newKey(), name: '', exercises: [] }] }))}>
        Add workout day
      </button>

      <div className="save-bar">
        {message && <p className="form-error" role="alert">{message}</p>}
        <div className="save-bar-actions">
          {programId !== null && (
            <button type="button" className="button button--danger" onClick={remove} disabled={busy}>
              Delete
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="button button--primary" onClick={save} disabled={busy || (!dirty && programId !== null)}>
            {busy ? 'Saving…' : 'Save program'}
          </button>
        </div>
      </div>

      <ExercisePicker open={pickerFor !== null} onPick={addExercise} onClose={() => setPickerFor(null)} />
    </main>
  )
}
