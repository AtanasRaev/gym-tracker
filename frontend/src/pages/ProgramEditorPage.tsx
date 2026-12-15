import { useLiveUpdates } from '../live'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useAuth } from '../auth/AuthContext'
import { useBlocker, useNavigate, useParams } from 'react-router'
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
  activateProgram,
} from '../api/programs'
import { startSession } from '../api/sessions'
import { fetchSettings, type ExerciseSetting } from '../api/settings'
import SupersetButton from '../components/SupersetButton'
import { insertPartner } from './superset'
import RestPicker from '../components/RestPicker'
import ExercisePicker from '../components/ExercisePicker'
import { dayColor } from '../dayColors'
import SettingsEditor from '../components/SettingsEditor'
import { newKey, toNumber, toText } from '../format'

interface DraftSet {
  dropSet: boolean
  key: string
  id?: number
  /** Not shown. A program plans only the number of sets. Kept so that a save does not delete old values. */
  targetReps: string
  /** Not shown. Kept so that a save does not delete a weight saved before. */
  targetKg: string
}

/** The fewest and the most sets of one exercise. */
const MIN_SETS = 1
const MAX_SETS = 20

interface DraftExercise {
  key: string
  id?: number
  exerciseId: number
  exerciseName: string
  supersetNext: boolean
  restSeconds: string
  notes: string
  sets: DraftSet[]
  /** Variants B and C. Always empty on an alternate. */
  alternates: DraftExercise[]
  /**
   * The machine settings of the user for the exercise. Not part of the program: the settings
   * editor saves them at once, for every program and session.
   */
  settings: ExerciseSetting[]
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
  /** Not part of the save: the active state changes with its own request. */
  active: boolean
  workouts: DraftWorkout[]
}

const EMPTY_DRAFT: Draft = { name: '', description: '', archived: false, active: false, workouts: [] }

function toDraft(program: Program): Draft {
  return {
    name: program.name,
    description: program.description ?? '',
    archived: program.archived,
    active: program.active,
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
    supersetNext: e.supersetNext,
    restSeconds: toText(e.restSeconds),
    notes: e.notes ?? '',
    sets: e.sets.map((s) => ({
      key: newKey(),
      id: s.id,
      dropSet: s.dropSet,
      targetReps: toText(s.targetReps),
      targetKg: toText(s.targetKg),
    })),
    alternates: (e.alternates ?? []).map(toDraftExercise),
    settings: e.settings ?? [],
  }
}

function newDraftExercise(exercise: Exercise, settings: ExerciseSetting[] = []): DraftExercise {
  return {
    key: newKey(),
    exerciseId: exercise.id,
    exerciseName: exercise.name,
    supersetNext: false,
    restSeconds: '',
    notes: '',
    sets: [1, 2, 3].map(() => ({ key: newKey(), dropSet: false, targetReps: '', targetKg: '' })),
    alternates: [],
    settings,
  }
}

function toExerciseInput(e: DraftExercise): ProgramExerciseInput {
  return {
    id: e.id,
    exerciseId: e.exerciseId,
    supersetNext: e.supersetNext,
    restSeconds: toNumber(e.restSeconds),
    notes: e.notes.trim() || null,
    sets: e.sets.map((s) => ({ id: s.id, dropSet: s.dropSet, targetReps: toNumber(s.targetReps), targetKg: toNumber(s.targetKg) })),
  }
}

/** Gives [settings] to every exercise and alternate of [draft] that is [exerciseId]. */
function withSettings(draft: Draft, exerciseId: number, settings: ExerciseSetting[]): Draft {
  const apply = (e: DraftExercise): DraftExercise => ({
    ...e,
    settings: e.exerciseId === exerciseId ? settings : e.settings,
    alternates: e.alternates.map(apply),
  })
  return { ...draft, workouts: draft.workouts.map((w) => ({ ...w, exercises: w.exercises.map(apply) })) }
}

/** The settings of [exerciseId] if the draft already has the exercise, or null. */
function knownSettings(draft: Draft, exerciseId: number): ExerciseSetting[] | null {
  for (const w of draft.workouts) {
    for (const e of w.exercises) {
      for (const x of [e, ...e.alternates]) if (x.exerciseId === exerciseId) return x.settings
    }
  }
  return null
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
  const [pickerFor, setPickerFor] = useState<{ workout: string; slot?: string; pairWith?: string } | null>(null)
  // The keys of the days that show only their header. Not saved.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  // The keys of the exercises whose empty notes field the user opened
  const [notesOpen, setNotesOpen] = useState<Set<string>>(new Set())

  function toggleDay(key: string) {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const editVersion = useRef(0)

  const { revision: live, conflict, setConflict } = useLiveUpdates([`programs/${programId}`, 'exercises'], dirty || busy)
  useEffect(() => {
    if (programId === null) return
    const controller = new AbortController()
    const version = editVersion.current
    fetchProgram(programId, controller.signal)
      .then((program) => {
        if (controller.signal.aborted) return
        if (version !== editVersion.current) {
          setConflict(true)
          return
        }
        setConflict(false)
        setDraft(toDraft(program))
        setLoaded(true)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setMessage(err instanceof Error ? err.message : String(err))
      })
    return () => controller.abort()
  }, [live, setConflict, programId])

  const { beforeSignOutRef } = useAuth()
  const leaving = useRef(false)
  const confirmDiscard = () => window.confirm('Discard unsaved program changes?')
  useBlocker(() => !leaving.current && (busy || (dirty && !confirmDiscard())))
  useLayoutEffect(() => {
    beforeSignOutRef.current = async () => {
      if (busy || (dirty && !confirmDiscard())) return false
      leaving.current = true
      return true
    }
    return () => {
      beforeSignOutRef.current = null
    }
  }, [dirty, busy, beforeSignOutRef])
  // Ask before the user closes the tab with changes that are not saved
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      if (!leaving.current) event.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function update(change: (d: Draft) => Draft) {
    leaving.current = false
    editVersion.current += 1
    setDraft(change)
    setDirty(true)
  }

  function updateWorkout(key: string, change: (w: DraftWorkout) => DraftWorkout) {
    update((d) => ({
      ...d,
      workouts: d.workouts.map((w) => {
        if (w.key !== key) return w
        const next = change(w)
        if (w.exercises === next.exercises) return next
        // Moving or removing a partner must not link a different exercise.
        return {
          ...next,
          exercises: next.exercises.map((e, i) => {
            const old = w.exercises.indexOf(e)
            return old >= 0 && e.supersetNext && w.exercises[old + 1]?.key !== next.exercises[i + 1]?.key
              ? { ...e, supersetNext: false }
              : e
          }),
        }
      }),
    }))
  }

  function updateExercise(workoutKey: string, key: string, change: (e: DraftExercise) => DraftExercise) {
    updateWorkout(workoutKey, (w) => ({ ...w, exercises: mapExercise(w.exercises, key, change) }))
  }

  function addExercise(exercise: Exercise) {
    if (!pickerFor) return
    const { workout, slot, pairWith } = pickerFor
    const known = knownSettings(draft, exercise.id)
    const added = newDraftExercise(exercise, known ?? [])
    if (slot) {
      updateExercise(workout, slot, (e) => ({ ...e, alternates: [...e.alternates, added] }))
    } else {
      updateWorkout(workout, (w) => ({
        ...w,
        exercises: pairWith ? insertPartner(w.exercises, pairWith, added) : [...w.exercises, added],
      }))
    }
    setPickerFor(null)
    // A new exercise in the program: load the settings that the user saved for it before
    if (known === null) {
      fetchSettings(exercise.id)
        .then((settings) => setDraft((d) => withSettings(d, exercise.id, settings)))
        .catch(() => {})
    }
  }

  async function save(): Promise<Program | null> {
    setMessage(null)
    const found = validate(draft)
    setErrors(found)
    if (Object.keys(found).length > 0) {
      // Show all days, so that the user can see the highlighted fields
      setCollapsed(new Set())
      setMessage('Check the highlighted fields.')
      return null
    }
    setBusy(true)
    try {
      const input = toInput(draft)
      const saved = programId === null ? await createProgram(input) : await updateProgram(programId, input)
      setDraft(toDraft(saved))
      setDirty(false)
      setConflict(false)
      if (programId === null) leaving.current = true
      if (programId === null) navigate(`/programs/${saved.id}`, { replace: true })
      return saved
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors)
        setCollapsed(new Set())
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
    if (dirty && !program) return
    const workoutId = program ? program.workouts[workoutIndex]?.id : draft.workouts[workoutIndex]?.id
    if (workoutId === undefined) return
    setBusy(true)
    try {
      const session = await startSession({ programWorkoutId: workoutId })
      leaving.current = true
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
      leaving.current = true
      navigate('/programs', { replace: true })
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Could not delete the program. Try again.')
      setBusy(false)
    }
  }

  /** The number of sets, rest and notes of one exercise or alternate. [ep] is its error path. */
  function renderPlan(workoutKey: string, exercise: DraftExercise, ep: string) {
    const err = (path: string) => errors[path]
    return (
      <>
        {exercise.sets
          .map((_, si) => err(`${ep}.sets[${si}].targetReps`) ?? err(`${ep}.sets[${si}].targetKg`))
          .filter(Boolean)
          .slice(0, 1)
          .map((m) => (
            <p key="set-error" className="field-error">
              {m}
            </p>
          ))}

        <div className="plan-fields">
          <div className="plan-field">
            <span>Sets</span>
            <div className="stepper">
              <button
                type="button"
                className="icon-button"
                aria-label="Remove a set"
                disabled={exercise.sets.length <= MIN_SETS}
                onClick={() => updateExercise(workoutKey, exercise.key, (e) => ({ ...e, sets: e.sets.slice(0, -1) }))}
              >
                −
              </button>
              <output aria-live="polite" aria-label="Number of sets">
                {exercise.sets.length}
              </output>
              <button
                type="button"
                className="icon-button"
                aria-label="Add a set"
                disabled={exercise.sets.length >= MAX_SETS}
                onClick={() =>
                  updateExercise(workoutKey, exercise.key, (e) => ({
                    ...e,
                    sets: [...e.sets, { key: newKey(), dropSet: false, targetReps: '', targetKg: '' }],
                  }))
                }
              >
                +
              </button>
            </div>
          </div>
          <RestPicker
            exercise={exercise.exerciseName}
            value={exercise.restSeconds}
            onChange={(restSeconds) => updateExercise(workoutKey, exercise.key, (x) => ({ ...x, restSeconds }))}
          />
        </div>
        <div className="set-types">
          {exercise.sets.slice(1).map((set, i) => (
            <button
              type="button"
              className="chip"
              key={set.key}
              aria-pressed={set.dropSet}
              onClick={() =>
                updateExercise(workoutKey, exercise.key, (e) => ({
                  ...e,
                  sets: e.sets.map((s) => (s.key === set.key ? { ...s, dropSet: !s.dropSet } : s)),
                }))
              }
            >
              Set {i + 2} · {set.dropSet ? 'Drop' : 'Regular'}
            </button>
          ))}
          <button
            type="button"
            className="link-button"
            disabled={exercise.sets.length >= MAX_SETS || !exercise.sets.length}
            onClick={() =>
              updateExercise(workoutKey, exercise.key, (e) => ({
                ...e,
                sets: [...e.sets, { key: newKey(), dropSet: true, targetReps: '', targetKg: '' }],
              }))
            }
          >
            + Drop set
          </button>
        </div>
        {err(`${ep}.restSeconds`) && <p className="field-error">{err(`${ep}.restSeconds`)}</p>}
        {/* Saved at once, not with the program. Not dirty: the program does not change. */}
        <SettingsEditor
          exerciseId={exercise.exerciseId}
          settings={exercise.settings}
          onSaved={(settings) => setDraft((d) => withSettings(d, exercise.exerciseId, settings))}
        />
        {exercise.notes || notesOpen.has(exercise.key) ? (
          <input
            className="notes-input"
            placeholder="Notes"
            aria-label={`Notes for ${exercise.exerciseName}`}
            maxLength={2000}
            value={exercise.notes}
            autoFocus={!exercise.notes}
            onChange={(e) => updateExercise(workoutKey, exercise.key, (x) => ({ ...x, notes: e.target.value }))}
          />
        ) : (
          <button
            type="button"
            className="link-button day-link"
            aria-label={`Add a note to ${exercise.exerciseName}`}
            onClick={() => setNotesOpen((current) => new Set(current).add(exercise.key))}
          >
            + Add note
          </button>
        )}
      </>
    )
  }

  if (!loaded) {
    return <main className="container container--narrow">{message ? <p className="error">{message}</p> : null}</main>
  }

  const err = (path: string) => errors[path]

  return (
    <main className="container container--narrow">
      {conflict && <p role="alert" className="error">The saved data may have changed. Your draft is still open. Saving can overwrite other changes.</p>}
      <div inert={busy}>
        <header className="page-header">
          <h1>{programId === null ? 'New program' : 'Edit program'}</h1>
          {dirty && <span className="muted">Not saved</span>}
          {programId !== null && draft.active && <span className="badge badge--active">Active</span>}
          {programId !== null && !draft.active && !draft.archived && (
            <button
              type="button"
              className="button button--ghost button--small page-header-action"
              disabled={busy}
              onClick={async () => {
                setMessage(null)
                try {
                  await activateProgram(programId)
                  // Not a change to the program, so the draft stays saved
                  setDraft((d) => ({ ...d, active: true }))
                } catch (err) {
                  setMessage(err instanceof ApiError ? err.message : 'Could not make the program active. Try again.')
                }
              }}
            >
              Make active
            </button>
          )}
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
          <p className="muted">Add a workout for each day. The program repeats these days in order.</p>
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
          const dayName = workout.name.trim() || `Day ${wi + 1}`
          const isCollapsed = collapsed.has(workout.key)
          const setCount = workout.exercises.reduce((total, e) => total + e.sets.length, 0)
          const hasError = Object.keys(errors).some((path) => path.startsWith(`${wp}.`))
          return (
            <section
              key={workout.key}
              className={`program-day${isCollapsed ? ' program-day--collapsed' : ''}`}
              style={{ '--day-color': dayColor(wi) } as CSSProperties}
              aria-label={`Day ${wi + 1}: ${dayName}`}
            >
              <header className="day-header">
                <span className="day-number" aria-hidden="true">
                  {wi + 1}
                </span>
                <div className="day-title">
                  <input
                    className="day-name-input"
                    aria-label={`Day ${wi + 1} name`}
                    placeholder={['Push', 'Pull', 'Legs'][wi] ?? `Day ${wi + 1}`}
                    maxLength={255}
                    value={workout.name}
                    aria-invalid={err(`${wp}.name`) ? true : undefined}
                    onChange={(e) => updateWorkout(workout.key, (w) => ({ ...w, name: e.target.value }))}
                  />
                  <span className="day-summary">
                    Day {wi + 1} · {workout.exercises.length} {workout.exercises.length === 1 ? 'exercise' : 'exercises'} · {setCount}{' '}
                    {setCount === 1 ? 'set' : 'sets'}
                    {hasError && isCollapsed && <span className="day-summary-error"> · Check this day</span>}
                  </span>
                </div>
                <button
                  type="button"
                  className="icon-button day-toggle"
                  aria-expanded={!isCollapsed}
                  aria-label={isCollapsed ? `Show ${dayName}` : `Hide ${dayName}`}
                  onClick={() => toggleDay(workout.key)}
                >
                  <svg
                    aria-hidden="true"
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
              </header>
              {err(`${wp}.name`) && <p className="field-error day-error">{err(`${wp}.name`)}</p>}

              {!isCollapsed && (
                <div className="day-body">
                  {workout.exercises.length === 0 && <p className="day-empty">No exercises for {dayName} yet.</p>}

                  <ol className="program-exercises">
                    {workout.exercises.map((exercise, ei) => {
                      const ep = `${wp}.exercises[${ei}]`
                      const rotates = exercise.alternates.length > 0
                      return (
                        <li key={exercise.key} className="program-exercise">
                          <div className="program-exercise-header">
                            <span className="exercise-number" aria-hidden="true">
                              {ei + 1}
                            </span>
                            <h3 className="program-exercise-name">
                              {rotates && <span className="variant-tag">A</span>}
                              {exercise.exerciseName}
                            </h3>
                            <div className="toolbar">
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={`Move ${exercise.exerciseName} up`}
                                disabled={ei === 0}
                                onClick={() => updateWorkout(workout.key, (w) => ({ ...w, exercises: move(w.exercises, ei, -1) }))}
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={`Move ${exercise.exerciseName} down`}
                                disabled={ei === workout.exercises.length - 1}
                                onClick={() => updateWorkout(workout.key, (w) => ({ ...w, exercises: move(w.exercises, ei, 1) }))}
                              >
                                ↓
                              </button>
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={
                                  rotates ? `Remove ${exercise.exerciseName} and its alternates` : `Remove ${exercise.exerciseName}`
                                }
                                onClick={() =>
                                  updateWorkout(workout.key, (w) => ({
                                    ...w,
                                    exercises: w.exercises.filter((e) => e.key !== exercise.key),
                                  }))
                                }
                              >
                                ×
                              </button>
                            </div>
                          </div>
                          {err(`${ep}.exerciseId`) && <p className="field-error">{err(`${ep}.exerciseId`)}</p>}
                          {ei > 0 && workout.exercises[ei - 1].supersetNext && (
                            <p className="pair-label">Superset · Continue from {workout.exercises[ei - 1].exerciseName}</p>
                          )}
                          {renderPlan(workout.key, exercise, ep)}
                          <SupersetButton
                            name={exercise.exerciseName}
                            next={workout.exercises[ei + 1]?.exerciseName}
                            linked={exercise.supersetNext}
                            canAdd={workout.exercises.length < 30}
                            onLink={(linked) =>
                              updateExercise(workout.key, exercise.key, (e) => ({ ...e, supersetNext: linked }))
                            }
                            onSearch={() => setPickerFor({ workout: workout.key, pairWith: exercise.key })}
                          />

                          {exercise.alternates.map((alternate, ai) => {
                            const ap = `${ep}.alternates[${ai}]`
                            return (
                              <div key={alternate.key} className="program-alternate">
                                <div className="program-exercise-header">
                                  <h4 className="program-exercise-name">
                                    <span className="variant-tag">{VARIANT_LETTERS[ai + 1]}</span>
                                    {alternate.exerciseName}
                                  </h4>
                                  <button
                                    type="button"
                                    className="icon-button"
                                    aria-label={`Remove alternate ${alternate.exerciseName}`}
                                    onClick={() =>
                                      updateExercise(workout.key, exercise.key, (e) => ({
                                        ...e,
                                        alternates: e.alternates.filter((a) => a.key !== alternate.key),
                                      }))
                                    }
                                  >
                                    ×
                                  </button>
                                </div>
                                {err(`${ap}.exerciseId`) && <p className="field-error">{err(`${ap}.exerciseId`)}</p>}
                                {renderPlan(workout.key, alternate, ap)}
                              </div>
                            )
                          })}

                          {(rotates || exercise.alternates.length + 1 < MAX_VARIANTS) && (
                            <div className="alternate-footer">
                              {rotates && (
                                <p className="muted">
                                  Each session of this day uses the next one:{' '}
                                  {VARIANT_LETTERS.slice(0, exercise.alternates.length + 1).join(' → ')} → A.
                                </p>
                              )}
                              {exercise.alternates.length + 1 < MAX_VARIANTS && (
                                <button
                                  type="button"
                                  className="link-button day-link"
                                  onClick={() => setPickerFor({ workout: workout.key, slot: exercise.key })}
                                >
                                  + Add alternate ({VARIANT_LETTERS[exercise.alternates.length + 1]})
                                </button>
                              )}
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ol>

                  <button
                    type="button"
                    className="button day-add-exercise"
                    disabled={workout.exercises.length >= 30}
                    onClick={() => setPickerFor({ workout: workout.key })}
                  >
                    + Add exercise to {dayName}
                  </button>

                  <div className="day-footer">
                    <div className="toolbar day-move">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Move ${dayName} up`}
                        disabled={wi === 0}
                        onClick={() => update((d) => ({ ...d, workouts: move(d.workouts, wi, -1) }))}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Move ${dayName} down`}
                        disabled={wi === draft.workouts.length - 1}
                        onClick={() => update((d) => ({ ...d, workouts: move(d.workouts, wi, 1) }))}
                      >
                        ↓
                      </button>
                    </div>
                    <button
                      type="button"
                      className="link-button day-remove"
                      onClick={() => {
                        if (
                          workout.exercises.length > 0 &&
                          !window.confirm(`Remove ${dayName} and its ${workout.exercises.length} exercises?`)
                        )
                          return
                        update((d) => ({ ...d, workouts: d.workouts.filter((w) => w.key !== workout.key) }))
                      }}
                    >
                      Remove day
                    </button>
                    {programId !== null && (
                      <button
                        type="button"
                        className="button button--primary button--small day-start"
                        disabled={busy}
                        onClick={() => start(wi)}
                      >
                        Start workout
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>
          )
        })}

        <button
          type="button"
          className="button button--ghost add-workout"
          disabled={draft.workouts.length >= 14}
          onClick={() => update((d) => ({ ...d, workouts: [...d.workouts, { key: newKey(), name: '', exercises: [] }] }))}
        >
          Add workout day
        </button>
      </div>
      <div className="save-bar">
        {message && (
          <p className="form-error" role="alert">
            {message}
          </p>
        )}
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
