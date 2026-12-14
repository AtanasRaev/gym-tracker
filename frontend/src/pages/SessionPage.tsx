import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useBlocker, useNavigate, useParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { ApiError, type FieldErrors } from '../api/auth'
import type { Exercise } from '../api/exercises'
import { deleteSession, fetchSession, finishSession, updateSession, type Session } from '../api/sessions'
import type { ExerciseSetting } from '../api/settings'
import { useRestTimer } from '../components/useRestTimer'
import ExercisePicker from '../components/ExercisePicker'
import SettingsEditor from '../components/SettingsEditor'
import { formatDate, formatDateTime, formatSet, newKey, toNumber, toText } from '../format'

import { mergeSaved, toDraft, toInput, type Draft, type DraftExercise, type DraftSet } from './sessionDraft'

const SAVE_DELAY_MS = 800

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
  const id = Number(useParams().id)
  return <SessionEditor key={id} sessionId={id} />
}

function SessionEditor({ sessionId }: { sessionId: number }) {
  const navigate = useNavigate()
  const restTimer = useRestTimer()
  const [viewed, setViewed] = useState<Record<number, string>>({})
  const [toPlan, setToPlan] = useState<string[]>([])
  const { beforeSignOutRef } = useAuth()
  const deleting = useRef(false)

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

  const pending = useRef<Promise<boolean> | null>(null)
  const persisted = useRef(0)
  const leaving = useRef(false)
  const [review, setReview] = useState(false)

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
        if (controller.signal.aborted) return
        if (err instanceof ApiError && err.status === 404) {
          void navigate('/sessions', { replace: true })
          return
        }
        setLoadError(err instanceof Error ? err.message : String(err))
      })
    return () => controller.abort()
  }, [sessionId, navigate])

  function update(change: (d: Draft) => Draft) {
    if (!draftRef.current) return
    draftRef.current = change(draftRef.current)
    versionRef.current += 1
    setDraft(draftRef.current)
    setVersion(versionRef.current)
  }

  function updateExercise(key: string, change: (e: DraftExercise) => DraftExercise) {
    update((d) => ({ ...d, exercises: d.exercises.map((e) => (e.key === key ? change(e) : e)) }))
  }

  /** Saves the draft now. Returns false when the save fails. */
  const saveOnce = useCallback(async (): Promise<boolean> => {
    const sent = draftRef.current
    const sentVersion = versionRef.current
    if (!sent) return false
    setSaving(true)
    try {
      const saved = await updateSession(sessionId, toInput(sent))
      setSession(saved)
      draftRef.current = mergeSaved(draftRef.current ?? sent, sent, saved)
      setDraft(draftRef.current)
      persisted.current = sentVersion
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

  // Share the current write. Use its assigned IDs for any edits made during the request.
  const flush = useCallback(async () => {
    while (persisted.current !== versionRef.current) {
      if (deleting.current) return false
      pending.current ??= saveOnce().finally(() => {
        pending.current = null
      })
      if (!(await pending.current)) return false
    }
    return true
  }, [saveOnce])

  useLayoutEffect(() => {
    beforeSignOutRef.current = async () => !busy && (await flush())
    return () => {
      beforeSignOutRef.current = null
    }
  }, [beforeSignOutRef, busy, flush])

  const blocker = useBlocker(() => !leaving.current && (busy || persisted.current !== versionRef.current))
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (busy) return blocker.reset()
    let active = true
    void flush().then((ok) => {
      if (!active) return
      if (ok) blocker.proceed()
      else blocker.reset()
    })
    return () => {
      active = false
    }
  }, [blocker, busy, flush])

  // Save a short time after the last change
  useEffect(() => {
    if (version === savedVersion || version === failedVersion || saving || busy) return
    const timer = setTimeout(() => void flush(), SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [version, savedVersion, failedVersion, saving, busy, flush])

  const unsaved = version !== savedVersion

  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => {
      if (versionRef.current !== persisted.current) event.preventDefault()
    }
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
    const kg = set.kg.trim()
    if (toNumber(reps) === null) return setRowErrors((r) => ({ ...r, [set.key]: 'Enter the reps.' }))
    if (kg && toNumber(kg) === null)
      return setRowErrors((r) => ({ ...r, [set.key]: 'Enter a weight or leave it empty for bodyweight.' }))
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
          added: true,
          selected: true,
          slotId: null,
          rest: '',
          supersetNext: false,
          previous: null,
          settings: [],
          sets: [{ key: newKey(), dropSet: false, targetReps: null, reps: '', kg: '', completed: false }],
        },
      ],
    }))
    setPickerOpen(false)
  }

  function settingsSaved(exerciseId: number, settings: ExerciseSetting[]) {
    // Not a change to the session, so it does not start a save
    setDraft((d) => d && { ...d, exercises: d.exercises.map((e) => (e.exerciseId === exerciseId ? { ...e, settings } : e)) })
  }

  const additions = session?.programWorkoutId ? (draft?.exercises.filter((e) => e.added) ?? []) : []
  const unchecked = draft?.exercises.flatMap((e) => e.sets).filter((s) => !s.completed && s.reps.trim()) ?? []

  async function finish(count = false) {
    setReview(false)
    if (count) {
      const keys = new Set(unchecked.map((set) => set.key))
      update((d) => ({
        ...d,
        exercises: d.exercises.map((e) => ({
          ...e,
          sets: e.sets.map((set) => (keys.has(set.key) ? { ...set, completed: true } : set)),
        })),
      }))
    }
    setBusy(true)
    if (!(await flush())) {
      setBusy(false)
      return
    }
    try {
      if (!session?.finishedAt) {
        const ids = draftRef.current?.exercises.filter((e) => e.added && toPlan.includes(e.key)).map((e) => e.id!) ?? []
        await finishSession(sessionId, ids)
      }
      restTimer.stop(sessionId)
      leaving.current = true
      await navigate(session?.finishedAt ? '/sessions' : '/', { replace: true })
    } catch (err) {
      setFieldErrors(err instanceof ApiError ? err.fieldErrors : {})
      setSaveError(err instanceof ApiError ? err.message : 'Could not finish the workout. Try again.')
      setBusy(false)
    }
  }

  async function remove() {
    if (!window.confirm('Delete this workout from your history?')) return
    setBusy(true)
    try {
      deleting.current = true
      await pending.current
      await deleteSession(sessionId)
      restTimer.stop(sessionId)
      leaving.current = true
      navigate('/sessions', { replace: true })
    } catch (err) {
      deleting.current = false
      setFieldErrors({})
      setSaveError(err instanceof ApiError ? err.message : 'Could not delete the workout. Try again.')
      setBusy(false)
    }
  }

  if (!session || !draft) {
    return <main className="container container--narrow">{loadError && <p className="error">{loadError}</p>}</main>
  }

  // Looking at a completed variation must not change the next workout's rotation.
  const visible = (e: DraftExercise) => (session.finishedAt && e.slotId && viewed[e.slotId] ? e.key === viewed[e.slotId] : e.selected)
  const slots = draft.exercises.filter(visible)
  const sameSlot = (a: DraftExercise, b: DraftExercise) => a.key === b.key || (a.slotId !== null && a.slotId === b.slotId)
  const logged = draft.exercises.flatMap((e) => e.sets).filter((s) => s.completed)
  const volume = logged.reduce((total, set) => total + (toNumber(set.kg) ?? 0) * (toNumber(set.reps) ?? 0), 0)
  const status = saving ? 'Saving…' : saveError ? null : unsaved ? 'Not saved' : 'Saved'

  return (
    <main className="container container--narrow session-page">
      <div inert={busy || review || blocker.state === 'blocked'}>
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
          <div className="log-stats">
            <strong>{logged.length} sets</strong>
            <strong>{volume.toLocaleString()} kg</strong>
            <span>BW = bodyweight</span>
          </div>
        </header>

        {draft.exercises.length === 0 && <p className="muted">Add an exercise to start logging.</p>}

        {draft.exercises.map((exercise, ei) => {
          if (!visible(exercise)) return null
          const options = draft.exercises.filter((e) => sameSlot(e, exercise)).sort((a, b) => (a.variant ?? 0) - (b.variant ?? 0))
          const index = slots.indexOf(exercise)
          const next = slots[index + 1]
          const previous = slots[index - 1]
          let first = index
          while (slots[first - 1]?.supersetNext) first--
          const partner = exercise.supersetNext ? next : first < index ? slots[first] : null
          return (
            <section id={exercise.key} key={exercise.key} className={`panel${previous?.supersetNext ? ' paired' : ''}`}>
              {previous?.supersetNext && <p className="pair-label">Superset · After {previous.exerciseName}</p>}
              {options.length > 1 && (
                <div className="variant-tabs" role="group" aria-label="Exercise variation">
                  {options.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      className="chip"
                      aria-pressed={visible(option)}
                      onClick={() => {
                        if (session.finishedAt && option.slotId) {
                          setViewed({ ...viewed, [option.slotId]: option.key })
                          return
                        }
                        update((d) => ({
                          ...d,
                          exercises: d.exercises.map((e) => (sameSlot(e, exercise) ? { ...e, selected: e.key === option.key } : e)),
                        }))
                      }}
                    >
                      {'ABC'[option.variant!]} · {option.exerciseName} ({option.sets.filter((s) => s.completed).length})
                    </button>
                  ))}
                </div>
              )}
              <div className="panel-header">
                <h2 className="exercise-title">
                  {exercise.variant !== null && (
                    <span className="variant-tag" title="The program alternates this exercise">
                      {'ABC'[exercise.variant]}
                    </span>
                  )}
                  {exercise.exerciseName}
                </h2>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove ${exercise.exerciseName}`}
                  onClick={() => {
                    if (
                      options.some((o) => o.sets.some((s) => s.completed || s.kg || s.reps)) &&
                      !window.confirm(`Remove ${options.map((e) => e.exerciseName).join(', ')} and all their sets?`)
                    )
                      return
                    update((d) => ({
                      ...d,
                      exercises: d.exercises
                        .filter((e) => !sameSlot(e, exercise))
                        .map((e) => (previous && sameSlot(e, previous) ? { ...e, supersetNext: false } : e)),
                    }))
                  }}
                >
                  ×
                </button>
              </div>

              {next && (
                <button
                  className="chip"
                  aria-pressed={exercise.supersetNext}
                  onClick={() =>
                    update((d) => ({
                      ...d,
                      exercises: d.exercises.map((e) => (sameSlot(e, exercise) ? { ...e, supersetNext: !exercise.supersetNext } : e)),
                    }))
                  }
                >
                  {exercise.supersetNext ? 'Unlink superset' : 'Superset with'} · {next.exerciseName}
                </button>
              )}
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
                    const trend = set.completed ? compare(toNumber(set.reps), toNumber(set.kg) ?? 0, last) : null
                    const path = `exercises[${ei}].sets[${si}]`
                    const changeSet = (patch: Partial<DraftSet>) => {
                      setRowErrors((r) => withoutKey(r, set.key))
                      updateExercise(exercise.key, (e) => ({
                        ...e,
                        sets: e.sets.map((s) => (s.key === set.key ? { ...s, ...patch } : s)),
                      }))
                    }
                    return [
                      <tr key={set.key} className={set.completed ? 'set-done' : undefined}>
                        <td className="set-number">
                          {si === 0 ? (
                            1
                          ) : (
                            <button
                              type="button"
                              className="chip"
                              aria-label={`Set ${si + 1} drop set`}
                              aria-pressed={set.dropSet}
                              onClick={() => changeSet({ dropSet: !set.dropSet })}
                            >
                              {set.dropSet ? 'Drop' : si + 1}
                            </button>
                          )}
                        </td>
                        <td className="previous-cell">
                          {last ? formatSet(last.reps, last.kg) : '–'}
                          {trend && (
                            <span className={`trend trend--${trend}`} aria-label={`Compared with last time: ${trend}`}>
                              {trend === 'up' ? '▲' : trend === 'down' ? '▼' : '='}
                            </span>
                          )}
                        </td>
                        <td>
                          <input
                            inputMode="decimal"
                            aria-label={`Set ${si + 1} kg`}
                            value={set.kg}
                            placeholder="BW"
                            aria-invalid={fieldErrors[`${path}.kg`] ? true : undefined}
                            onChange={(e) => changeSet({ kg: e.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            inputMode="numeric"
                            aria-label={`Set ${si + 1} reps`}
                            value={set.reps}
                            placeholder={toText(last?.reps ?? set.targetReps)}
                            aria-invalid={fieldErrors[`${path}.reps`] ? true : undefined}
                            onChange={(e) => changeSet({ reps: e.target.value })}
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`done-button${set.completed ? ' done-button--on' : ''}`}
                            aria-pressed={set.completed}
                            aria-label={`Set ${si + 1} done`}
                            onClick={() => toggleSet(exercise, si)}
                          >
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
                <button
                  type="button"
                  className="link-button"
                  disabled={exercise.sets.length >= 30}
                  onClick={() =>
                    updateExercise(exercise.key, (e) => {
                      const lastSet = e.sets[e.sets.length - 1]
                      return {
                        ...e,
                        sets: [
                          ...e.sets,
                          {
                            key: newKey(),
                            dropSet: false,
                            targetReps: lastSet?.targetReps ?? null,
                            reps: lastSet?.reps ?? '',
                            kg: lastSet?.kg ?? '',
                            completed: false,
                          },
                        ],
                      }
                    })
                  }
                >
                  Add set
                </button>
                <button
                  type="button"
                  className="link-button"
                  disabled={!exercise.sets.length || exercise.sets.length >= 30}
                  onClick={() =>
                    updateExercise(exercise.key, (e) => ({
                      ...e,
                      sets: [...e.sets, { key: newKey(), targetReps: null, dropSet: true, reps: '', kg: '', completed: false }],
                    }))
                  }
                >
                  + Drop set
                </button>
                {exercise.sets.length > 0 && !exercise.sets[exercise.sets.length - 1].completed && (
                  <button
                    type="button"
                    className="link-button link-button--muted"
                    onClick={() => updateExercise(exercise.key, (e) => ({ ...e, sets: e.sets.slice(0, -1) }))}
                  >
                    Remove last set
                  </button>
                )}
              </div>
              {partner && !session.finishedAt && (
                <button
                  className="button button--ghost"
                  onClick={() => {
                    document.getElementById(partner.key)?.scrollIntoView({ block: 'start' })
                  }}
                >
                  Next in superset · {partner.exerciseName} →
                </button>
              )}
              {!session.finishedAt && (
                <div className="rest-controls">
                  <label>
                    Rest (s)
                    <input
                      inputMode="numeric"
                      placeholder="0"
                      value={exercise.rest}
                      aria-label={`Rest seconds for ${exercise.exerciseName}`}
                      onChange={(event) => updateExercise(exercise.key, (e) => ({ ...e, rest: event.target.value }))}
                    />
                  </label>
                  <button
                    className="button button--ghost"
                    disabled={!/^\d+$/.test(exercise.rest) || Number(exercise.rest) < 1 || Number(exercise.rest) > 3600}
                    onClick={() => restTimer.start(sessionId, Number(exercise.rest))}
                  >
                    Start rest
                  </button>
                </div>
              )}
            </section>
          )
        })}

        <button
          type="button"
          className="button button--ghost add-workout"
          disabled={slots.length >= 30}
          onClick={() => setPickerOpen(true)}
        >
          Add exercise
        </button>

        <label className="field">
          <span>Notes</span>
          <textarea rows={2} maxLength={2000} value={draft.notes} onChange={(e) => update((d) => ({ ...d, notes: e.target.value }))} />
        </label>
      </div>
      <div className="save-bar">
        {saveError && (
          <div className="form-error" role="alert">
            {Object.values(fieldErrors)[0] ?? saveError}
            {unsaved && (
              <button className="button button--ghost" disabled={saving || busy} onClick={() => void flush()}>
                Retry save
              </button>
            )}
          </div>
        )}
        {review ? (
          <div role="group" aria-label="Review sets">
            {additions.length > 0 && (
              <fieldset>
                <legend>Add to this program workout?</legend>
                <p>
                  Choose exercises to copy with their sets, drop sets and rest times. Leave all unchecked to keep them in this session
                  only.
                </p>
                {additions.map((exercise) => (
                  <label key={exercise.key} className="copy-option">
                    <input
                      type="checkbox"
                      checked={toPlan.includes(exercise.key)}
                      onChange={() =>
                        setToPlan((keys) =>
                          keys.includes(exercise.key) ? keys.filter((k) => k !== exercise.key) : [...keys, exercise.key],
                        )
                      }
                    />
                    {exercise.exerciseName}
                  </label>
                ))}
              </fieldset>
            )}
            {!!unchecked.length && (
              <p>
                Count {unchecked.length} unchecked {unchecked.length === 1 ? 'set' : 'sets'} with reps? Empty kg means bodyweight. Both
                options save your entries.
              </p>
            )}
            <div className="save-bar-actions">
              {!!unchecked.length && (
                <button className="button button--primary" onClick={() => void finish(true)}>
                  Count and finish
                </button>
              )}
              <button className="button button--ghost" onClick={() => void finish()}>
                {unchecked.length ? 'Keep unchecked' : 'Confirm finish'}
              </button>
              <button className="link-button" onClick={() => setReview(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="save-bar-actions">
            <button type="button" className="button button--danger" onClick={remove} disabled={busy}>
              Delete
            </button>
            <span className="spacer" />
            {session.finishedAt ? (
              <button type="button" className="button button--primary" onClick={() => void finish()} disabled={busy}>
                Done
              </button>
            ) : (
              <button
                type="button"
                className="button button--primary"
                onClick={() => (unchecked.length || additions.length ? setReview(true) : void finish())}
                disabled={busy}
              >
                Finish workout
              </button>
            )}
          </div>
        )}
      </div>

      <ExercisePicker open={pickerOpen} onPick={addExercise} onClose={() => setPickerOpen(false)} />
    </main>
  )
}
