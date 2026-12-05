import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ApiError, type FieldErrors } from '../api/auth'
import type { Exercise } from '../api/exercises'
import {
  deleteSession,
  fetchSession,
  finishSession,
  updateSession,
  type PreviousExercise,
  type Session,
  type SessionExercise,
  type SessionInput,
} from '../api/sessions'
import type { ExerciseSetting } from '../api/settings'
import ExercisePicker from '../components/ExercisePicker'
import SettingsEditor from '../components/SettingsEditor'
import { formatDate, formatDateTime, formatSet, newKey, toNumber, toText } from '../format'

interface DraftSet {
  key: string
  id?: number
  /** From the backend. Not sent back. */
  targetReps: number | null
  reps: string
  kg: string
  completed: boolean
}

interface DraftExercise {
  key: string
  id?: number
  exerciseId: number
  exerciseName: string
  sets: DraftSet[]
  /** From the backend. Not sent back. */
  variant: number | null
  /** From the backend. Not sent back. */
  previous: PreviousExercise | null
  settings: ExerciseSetting[]
}

interface Draft {
  name: string
  notes: string
  exercises: DraftExercise[]
}

const SAVE_DELAY_MS = 800

function toDraftExercise(e: SessionExercise): DraftExercise {
  return {
    key: newKey(),
    id: e.id,
    exerciseId: e.exerciseId,
    exerciseName: e.exerciseName,
    variant: e.variant,
    previous: e.previous,
    settings: e.settings,
    sets: e.sets.map((s) => ({ key: newKey(), id: s.id, targetReps: s.targetReps, reps: toText(s.reps), kg: toText(s.kg), completed: s.completed })),
  }
}

function toDraft(session: Session): Draft {
  return { name: session.name, notes: session.notes ?? '', exercises: session.exercises.map(toDraftExercise) }
}

function toInput(draft: Draft): SessionInput {
  return {
    name: draft.name.trim() || 'Workout',
    notes: draft.notes.trim() || null,
    exercises: draft.exercises.map((e) => ({
      id: e.id,
      exerciseId: e.exerciseId,
      sets: e.sets.map((s) => ({ id: s.id, reps: toNumber(s.reps), kg: toNumber(s.kg), completed: s.completed })),
    })),
  }
}

/**
 * Copies the new IDs from the save response into the draft. The draft can have changed while
 * the request was in progress, so match by the keys of the draft that was sent, not by index.
 */
function mergeSaved(current: Draft, sent: Draft, saved: Session): Draft {
  const exercises = new Map<string, SessionExercise>()
  const setIds = new Map<string, number>()
  sent.exercises.forEach((e, i) => {
    const result = saved.exercises[i]
    if (!result) return
    exercises.set(e.key, result)
    e.sets.forEach((s, j) => {
      const id = result.sets[j]?.id
      if (id !== undefined) setIds.set(s.key, id)
    })
  })
  return {
    ...current,
    exercises: current.exercises.map((e) => {
      const result = exercises.get(e.key)
      return {
        ...e,
        id: e.id ?? result?.id,
        previous: result ? result.previous : e.previous,
        settings: result ? result.settings : e.settings,
        sets: e.sets.map((s) => ({ ...s, id: s.id ?? setIds.get(s.key) })),
      }
    }),
  }
}

function withoutKey(record: Record<string, string>, key: string): Record<string, string> {
  if (!(key in record)) return record
  const copy = { ...record }
  delete copy[key]
  return copy
}

/** "up" when the set beats the same set last time: more kg, or the same kg and more reps. */
function compare(reps: number | null, kg: number | null, previous?: { reps: number; kg: number }) {
  if (!previous || reps === null || kg === null) return null
  if (kg > previous.kg || (kg === previous.kg && reps > previous.reps)) return 'up'
  if (kg < previous.kg || (kg === previous.kg && reps < previous.reps)) return 'down'
  return 'same'
}

export default function SessionPage() {
  const sessionId = Number(useParams().id)
  const navigate = useNavigate()

  const [session, setSession] = useState<Session | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [savedVersion, setSavedVersion] = useState(0)
  const [failedVersion, setFailedVersion] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)

  // The save request reads the newest values, not the values of an old render
  const draftRef = useRef(draft)
  const versionRef = useRef(version)
  useLayoutEffect(() => {
    draftRef.current = draft
    versionRef.current = version
  }, [draft, version])

  useEffect(() => {
    const controller = new AbortController()
    fetchSession(sessionId, controller.signal)
      .then((loaded) => {
        setSession(loaded)
        setDraft(toDraft(loaded))
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setLoadError(err instanceof Error ? err.message : String(err))
      })
    return () => controller.abort()
  }, [sessionId])

  function update(change: (d: Draft) => Draft) {
    setDraft((d) => (d ? change(d) : d))
    setVersion((v) => v + 1)
  }

  function updateExercise(key: string, change: (e: DraftExercise) => DraftExercise) {
    update((d) => ({ ...d, exercises: d.exercises.map((e) => (e.key === key ? change(e) : e)) }))
  }

  /** Saves the draft now. Returns false when the save fails. */
  const flush = useCallback(async (): Promise<boolean> => {
    const sent = draftRef.current
    const sentVersion = versionRef.current
    if (!sent) return false
    setSaving(true)
    try {
      const saved = await updateSession(sessionId, toInput(sent))
      setSession(saved)
      setDraft((current) => (current ? mergeSaved(current, sent, saved) : current))
      setSavedVersion(sentVersion)
      setFailedVersion(null)
      setSaveError(null)
      setFieldErrors({})
      return true
    } catch (err) {
      // Do not send the same draft again and again. The next change tries again.
      setFailedVersion(sentVersion)
      setSaveError(err instanceof ApiError ? err.message : 'Could not save. Check your connection.')
      setFieldErrors(err instanceof ApiError ? err.fieldErrors : {})
      return false
    } finally {
      setSaving(false)
    }
  }, [sessionId])

  // Save a short time after the last change
  useEffect(() => {
    if (version === savedVersion || version === failedVersion || saving) return
    const timer = setTimeout(() => void flush(), SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [version, savedVersion, failedVersion, saving, flush])

  const unsaved = version !== savedVersion

  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  function toggleSet(exercise: DraftExercise, index: number) {
    const set = exercise.sets[index]
    if (set.completed) {
      updateExercise(exercise.key, (e) => ({ ...e, sets: e.sets.map((s) => (s.key === set.key ? { ...s, completed: false } : s)) }))
      return
    }
    // An empty field takes the value of the same set last time, or the planned reps
    const last = exercise.previous?.sets[index]
    const reps = set.reps.trim() || toText(last?.reps ?? set.targetReps)
    const kg = set.kg.trim() || (last ? String(last.kg) : '')
    if (toNumber(reps) === null) return setRowErrors((r) => ({ ...r, [set.key]: 'Enter the reps.' }))
    if (toNumber(kg) === null) return setRowErrors((r) => ({ ...r, [set.key]: 'Enter the weight. Use 0 for bodyweight.' }))
    setRowErrors((r) => withoutKey(r, set.key))
    updateExercise(exercise.key, (e) => ({
      ...e,
      sets: e.sets.map((s) => (s.key === set.key ? { ...s, reps, kg, completed: true } : s)),
    }))
  }

  function addExercise(exercise: Exercise) {
    // The backend sends the last time and the settings with the next save
    update((d) => ({
      ...d,
      exercises: [
        ...d.exercises,
        {
          key: newKey(),
          exerciseId: exercise.id,
          exerciseName: exercise.name,
          variant: null,
          previous: null,
          settings: [],
          sets: [{ key: newKey(), targetReps: null, reps: '', kg: '', completed: false }],
        },
      ],
    }))
    setPickerOpen(false)
  }

  function settingsSaved(exerciseId: number, settings: ExerciseSetting[]) {
    // Not a change to the session, so it does not start a save
    setDraft((d) => d && { ...d, exercises: d.exercises.map((e) => (e.exerciseId === exerciseId ? { ...e, settings } : e)) })
  }

  async function finish() {
    setBusy(true)
    if (unsaved && !(await flush())) {
      setBusy(false)
      return
    }
    try {
      await finishSession(sessionId)
      // The home page shows the next day of the program
      navigate('/')
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : 'Could not finish the workout. Try again.')
      setBusy(false)
    }
  }

  async function remove() {
    if (!window.confirm('Delete this workout from your history?')) return
    setBusy(true)
    try {
      await deleteSession(sessionId)
      navigate('/sessions', { replace: true })
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : 'Could not delete the workout. Try again.')
      setBusy(false)
    }
  }

  if (!session || !draft) {
    return <main className="container container--narrow">{loadError && <p className="error">{loadError}</p>}</main>
  }

  const status = saving ? 'Saving…' : saveError ? null : unsaved ? 'Not saved' : 'Saved'

  return (
    <main className="container container--narrow session-page">
      <header className="session-header">
        <input
          className="title-input title-input--large"
          aria-label="Workout name"
          maxLength={255}
          value={draft.name}
          onChange={(e) => update((d) => ({ ...d, name: e.target.value }))}
        />
        <p className="muted">
          {formatDateTime(session.startedAt)}
          {session.finishedAt ? ' · Finished' : ''}
          {status && <span className="save-status"> · {status}</span>}
        </p>
        {saveError && (
          <p className="form-error" role="alert">
            {Object.values(fieldErrors)[0] ?? saveError}
          </p>
        )}
      </header>

      {draft.exercises.length === 0 && <p className="muted">Add an exercise to start logging.</p>}

      {draft.exercises.map((exercise, ei) => (
        <section key={exercise.key} className="panel">
          <div className="panel-header">
            <h2 className="exercise-title">
              {exercise.variant !== null && (
                <span className="variant-tag" title="The program alternates this exercise">{'ABC'[exercise.variant]}</span>
              )}
              {exercise.exerciseName}
            </h2>
            <button
              type="button"
              className="icon-button"
              aria-label={`Remove ${exercise.exerciseName}`}
              onClick={() => {
                if (exercise.sets.some((s) => s.completed) && !window.confirm(`Remove ${exercise.exerciseName} and its logged sets?`)) return
                update((d) => ({ ...d, exercises: d.exercises.filter((e) => e.key !== exercise.key) }))
              }}
            >
              ×
            </button>
          </div>

          <SettingsEditor
            exerciseId={exercise.exerciseId}
            settings={exercise.settings}
            onSaved={(settings) => settingsSaved(exercise.exerciseId, settings)}
          />

          <p className="previous-note">
            {exercise.previous
              ? `Last time: ${exercise.previous.sessionName}, ${formatDate(exercise.previous.finishedAt)}`
              : exercise.id === undefined
                ? ' '
                : 'First time: no earlier result'}
          </p>

          <table className="sets-table sets-table--log">
            <thead>
              <tr>
                <th>Set</th>
                <th>Last time</th>
                <th>kg</th>
                <th>Reps</th>
                <th aria-label="Done" />
              </tr>
            </thead>
            <tbody>
              {exercise.sets.map((set, si) => {
                const last = exercise.previous?.sets[si]
                const trend = set.completed ? compare(toNumber(set.reps), toNumber(set.kg), last) : null
                const path = `exercises[${ei}].sets[${si}]`
                const changeSet = (patch: Partial<DraftSet>) => {
                  setRowErrors((r) => withoutKey(r, set.key))
                  updateExercise(exercise.key, (e) => ({ ...e, sets: e.sets.map((s) => (s.key === set.key ? { ...s, ...patch } : s)) }))
                }
                return [
                  <tr key={set.key} className={set.completed ? 'set-done' : undefined}>
                    <td className="set-number">{si + 1}</td>
                    <td className="previous-cell">
                      {last ? formatSet(last.reps, last.kg) : '–'}
                      {trend && <span className={`trend trend--${trend}`} aria-label={`Compared with last time: ${trend}`}>{trend === 'up' ? '▲' : trend === 'down' ? '▼' : '='}</span>}
                    </td>
                    <td>
                      <input inputMode="decimal" aria-label={`Set ${si + 1} kg`} value={set.kg}
                        placeholder={last ? String(last.kg) : ''}
                        aria-invalid={fieldErrors[`${path}.kg`] ? true : undefined}
                        onChange={(e) => changeSet({ kg: e.target.value })} />
                    </td>
                    <td>
                      <input inputMode="numeric" aria-label={`Set ${si + 1} reps`} value={set.reps}
                        placeholder={toText(last?.reps ?? set.targetReps)}
                        aria-invalid={fieldErrors[`${path}.reps`] ? true : undefined}
                        onChange={(e) => changeSet({ reps: e.target.value })} />
                    </td>
                    <td>
                      <button type="button" className={`done-button${set.completed ? ' done-button--on' : ''}`}
                        aria-pressed={set.completed} aria-label={`Set ${si + 1} done`}
                        onClick={() => toggleSet(exercise, si)}>
                        ✓
                      </button>
                    </td>
                  </tr>,
                  rowErrors[set.key] ? (
                    <tr key={`${set.key}-error`} className="row-error">
                      <td colSpan={5}>{rowErrors[set.key]}</td>
                    </tr>
                  ) : null,
                ]
              })}
            </tbody>
          </table>

          <div className="exercise-footer">
            <button type="button" className="link-button" disabled={exercise.sets.length >= 30}
              onClick={() => updateExercise(exercise.key, (e) => {
                const lastSet = e.sets[e.sets.length - 1]
                return { ...e, sets: [...e.sets, { key: newKey(), targetReps: lastSet?.targetReps ?? null, reps: lastSet?.reps ?? '', kg: lastSet?.kg ?? '', completed: false }] }
              })}>
              Add set
            </button>
            {exercise.sets.length > 0 && !exercise.sets[exercise.sets.length - 1].completed && (
              <button type="button" className="link-button link-button--muted"
                onClick={() => updateExercise(exercise.key, (e) => ({ ...e, sets: e.sets.slice(0, -1) }))}>
                Remove last set
              </button>
            )}
          </div>
        </section>
      ))}

      <button type="button" className="button button--ghost add-workout" disabled={draft.exercises.length >= 30}
        onClick={() => setPickerOpen(true)}>
        Add exercise
      </button>

      <label className="field">
        <span>Notes</span>
        <textarea rows={2} maxLength={2000} value={draft.notes}
          onChange={(e) => update((d) => ({ ...d, notes: e.target.value }))} />
      </label>

      <div className="save-bar">
        <div className="save-bar-actions">
          <button type="button" className="button button--danger" onClick={remove} disabled={busy}>
            Delete
          </button>
          <span className="spacer" />
          {session.finishedAt ? (
            <button type="button" className="button button--primary" onClick={() => navigate('/sessions')} disabled={busy || saving}>
              Done
            </button>
          ) : (
            <button type="button" className="button button--primary" onClick={finish} disabled={busy}>
              Finish workout
            </button>
          )}
        </div>
      </div>

      <ExercisePicker open={pickerOpen} onPick={addExercise} onClose={() => setPickerOpen(false)} />
    </main>
  )
}
