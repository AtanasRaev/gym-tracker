import { useLiveUpdates } from '../live'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { useBlocker, useNavigate, useParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { ApiError, type FieldErrors } from '../api/auth'
import { thumbnailUrl, type Exercise } from '../api/exercises'
import { deleteSession, fetchSession, finishSession, updateSession, type Session } from '../api/sessions'
import type { ExerciseSetting } from '../api/settings'
import { useRestTimer } from '../components/useRestTimer'
import SupersetButton from '../components/SupersetButton'
import { insertPartner, sameSlot } from './superset'
import RestPicker from '../components/RestPicker'
import ExercisePicker from '../components/ExercisePicker'
import SettingsEditor from '../components/SettingsEditor'
import { formatDate, formatDateTime, formatSet, newKey, toNumber, toText } from '../format'

import { mergeSaved, toDraft, toInput, type Draft, type DraftExercise, type DraftSet } from './sessionDraft'

const SAVE_DELAY_MS = 800
const imagePreference = 'gym-tracker-workout-images'

function withoutKey(record: Record<string, string>, key: string): Record<string, string> {
  if (!(key in record)) return record
  const copy = { ...record }
  delete copy[key]
  return copy
}

function restDuration(rest: string) {
  const seconds = Number(rest)
  return /^\d+$/.test(rest) && seconds >= 1 && seconds <= 3600 ? seconds : 0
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
  const [showImages, setShowImages] = useState(() => {
    try {
      return localStorage.getItem(imagePreference) === 'on'
    } catch {
      return false
    }
  })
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
  const [picker, setPicker] = useState<{ pairWith?: string } | null>(null)
  const [restPicker, setRestPicker] = useState<{ exerciseKey: string; startOnConfirm: boolean } | null>(null)

  const pending = useRef<Promise<boolean> | null>(null)
  const persisted = useRef(0)
  const leaving = useRef(false)
  const confirmation = useRef<HTMLDialogElement>(null)
  const [removal, setRemoval] = useState<{ names: string; confirm: () => void } | null>(null)
  const [review, setReview] = useState(false)

  // The save request reads the newest values, not the values of an old render
  const draftRef = useRef(draft)
  const versionRef = useRef(version)
  useLayoutEffect(() => {
    draftRef.current = draft
    versionRef.current = version
  }, [draft, version])

  const { revision: live, conflict, setConflict } = useLiveUpdates([`sessions/${sessionId}`, 'exercises'], version !== savedVersion || busy)
  useEffect(() => {
    const controller = new AbortController()
    const requestedVersion = versionRef.current
    fetchSession(sessionId, controller.signal)
      .then((loaded) => {
        if (controller.signal.aborted) return
        if (versionRef.current !== requestedVersion) {
          setConflict(true)
          return
        }
        setConflict(false)
        setSession(loaded)
        setDraft(toDraft(loaded))
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        if (versionRef.current !== requestedVersion) return setConflict(true)
        if (err instanceof ApiError && err.status === 404) {
          void navigate('/sessions', { replace: true })
          return
        }
        setLoadError(err instanceof Error ? err.message : String(err))
      })
    return () => controller.abort()
  }, [live, setConflict, sessionId, navigate])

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
    if (session?.finishedAt) return

    const seconds = restDuration(exercise.rest)
    if (seconds) restTimer.start(sessionId, seconds)
    else setRestPicker({ exerciseKey: exercise.key, startOnConfirm: true })
  }

  function addExercise(exercise: Exercise) {
    // The backend sends the last time and the settings with the next save
    const added: DraftExercise = {
      key: newKey(),
      exerciseId: exercise.id,
      exerciseName: exercise.name,
      imageUrls: exercise.imageUrls,
      variant: null,
      added: true,
      selected: true,
      slotId: null,
      rest: '',
      supersetNext: false,
      previous: null,
      settings: [],
      sets: [{ key: newKey(), dropSet: false, targetReps: null, reps: '', kg: '', completed: false }],
    }
    update((d) => ({
      ...d,
      exercises: picker?.pairWith
        ? insertPartner(d.exercises, picker.pairWith, added)
        : [...d.exercises, added],
    }))
    setPicker(null)
  }

  function toggleImages() {
    const show = !showImages
    setShowImages(show)
    try {
      localStorage.setItem(imagePreference, show ? 'on' : 'off')
    } catch {
      /* Keep the choice for this workout when storage is unavailable. */
    }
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
  const skipped = slots.filter((exercise) => exercise.sets.every((set) => !set.completed && !set.reps.trim() && !set.kg.trim()))
  const logged = draft.exercises.flatMap((e) => e.sets).filter((s) => s.completed)
  const volume = logged.reduce((total, set) => total + (toNumber(set.kg) ?? 0) * (toNumber(set.reps) ?? 0), 0)
  const status = saving ? 'Saving…' : saveError ? null : unsaved ? 'Not saved' : 'Saved'

  return (
    <main className="container container--narrow session-page">
      {conflict && <p role="alert" className="error">The saved data may have changed. Your draft is still open. Saving can overwrite other changes.</p>}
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
            {draft.exercises.some((exercise) => exercise.imageUrls.length > 0) && (
              <button type="button" className="chip workout-images-toggle" onClick={toggleImages}>
                <ImageIcon size={16} aria-hidden="true" />
                {showImages ? 'Hide images' : 'Show images'}
              </button>
            )}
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
          const restSeconds = restDuration(exercise.rest)
          const exerciseRestPicker = restPicker?.exerciseKey === exercise.key ? restPicker : null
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
                    const removeExercise = () => update((d) => ({
                      ...d,
                      exercises: d.exercises
                        .filter((e) => !sameSlot(e, exercise))
                        .map((e) => (previous && sameSlot(e, previous) ? { ...e, supersetNext: false } : e)),
                    }))
                    if (!options.some((o) => o.sets.some((s) => s.completed || s.kg || s.reps))) {
                      removeExercise()
                      return
                    }
                    setRemoval({ names: options.map((e) => e.exerciseName).join(', '), confirm: removeExercise })
                    confirmation.current?.showModal()
                  }}
                >
                  ×
                </button>
              </div>

              {showImages && exercise.imageUrls.length > 0 && (
                <div className="workout-exercise-images">
                  {exercise.imageUrls.map((url, index) => (
                    <img
                      key={url}
                      src={thumbnailUrl(url, 480, false)}
                      alt={`${exercise.exerciseName}, image ${index + 1} of ${exercise.imageUrls.length}`}
                      loading="lazy"
                      decoding="async"
                    />
                  ))}
                </div>
              )}

              <SupersetButton
                name={exercise.exerciseName}
                next={next?.exerciseName}
                linked={exercise.supersetNext}
                canAdd={slots.length < 30}
                onLink={(linked) =>
                  update((d) => ({
                    ...d,
                    exercises: d.exercises.map((e) => sameSlot(e, exercise) ? { ...e, supersetNext: linked } : e),
                  }))
                }
                onSearch={() => setPicker({ pairWith: exercise.key })}
              />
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
                  <RestPicker
                    exercise={exercise.exerciseName}
                    value={exercise.rest}
                    dialog={{
                      open: exerciseRestPicker !== null,
                      setOpen: (open) => setRestPicker(open ? { exerciseKey: exercise.key, startOnConfirm: false } : null),
                    }}
                    onChange={(rest) => {
                      updateExercise(exercise.key, (e) => ({ ...e, rest }))
                      const seconds = restDuration(rest)
                      if (exerciseRestPicker?.startOnConfirm && seconds) restTimer.start(sessionId, seconds)
                    }}
                  />
                  <button
                    className="button button--ghost"
                    disabled={!restSeconds}
                    onClick={() => restTimer.start(sessionId, restSeconds)}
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
          onClick={() => setPicker({})}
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
          <div role="group" aria-label="Review workout">
            {skipped.length > 0 && (
              <div role="alert">
                <p>You skipped {skipped.length === 1 ? 'this exercise' : 'these exercises'}. Finish the workout anyway?</p>
                <ul>
                  {skipped.map((exercise) => <li key={exercise.key}>{exercise.exerciseName}</li>)}
                </ul>
              </div>
            )}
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
                {unchecked.length ? 'Keep unchecked' : skipped.length ? 'Finish anyway' : 'Confirm finish'}
              </button>
              <button className="link-button" onClick={() => setReview(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="save-bar-actions">
            <button type="button" className="button button--danger" onClick={() => {
              setRemoval(null)
              confirmation.current?.showModal()
            }} disabled={busy}>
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
                onClick={() => (skipped.length || unchecked.length || additions.length ? setReview(true) : void finish())}
                disabled={busy}
              >
                Finish workout
              </button>
            )}
          </div>
        )}
      </div>

      <dialog ref={confirmation} className="workout-confirm" aria-labelledby="confirm-title" aria-describedby="confirm-detail">
        <h2 id="confirm-title">{removal ? 'Remove exercise?' : 'Delete workout?'}</h2>
        <p id="confirm-detail">
          {removal
            ? `Remove ${removal.names} and all associated sets from this workout?`
            : `Delete “${draft.name || 'Workout'}” and all its sets? You cannot undo this action.`}
        </p>
        <div className="save-bar-actions">
          <button type="button" className="button button--ghost" onClick={() => confirmation.current?.close()}>
            Cancel
          </button>
          <button type="button" className="button button--danger" disabled={busy} onClick={() => {
            confirmation.current?.close()
            if (removal) removal.confirm()
            else void remove()
          }}>
            {removal ? 'Remove exercise' : 'Delete workout'}
          </button>
        </div>
      </dialog>
      <ExercisePicker open={picker !== null} onPick={addExercise} onClose={() => setPicker(null)} />
    </main>
  )
}
