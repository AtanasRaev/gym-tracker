import { useState, type FormEvent } from 'react'
import { ApiError } from '../api/auth'
import type { Exercise } from '../api/exercises'
import type { SettingUnit } from '../api/settings'
import {
  suggestTrainingChange, type SharedTraining, type TeamSuggestion, type TrainingChange, type TrainingChangeField,
} from '../api/teamTraining'
import ExercisePicker from './ExercisePicker'

const labels: Record<TrainingChangeField, string> = {
  TITLE: 'Name',
  DETAILS: 'Training notes',
  WORKOUT_NAME: 'Workout name',
  REST: 'Rest time',
  EXERCISE_NOTES: 'Exercise notes',
  SUPERSET: 'Superset',
  SET: 'Edit a set',
  ADD_SET: 'Add a set',
  REMOVE_SET: 'Remove a set',
  SETTING: 'Add or edit a machine setting',
  REMOVE_SETTING: 'Remove a machine setting',
  ADD_WORKOUT: 'Add a workout',
  REMOVE_WORKOUT: 'Remove a workout',
  ADD_EXERCISE: 'Add an exercise',
  REMOVE_EXERCISE: 'Remove an exercise',
}

function options(training: SharedTraining): TrainingChangeField[] {
  const { content, kind } = training
  const result: TrainingChangeField[] = []
  if (kind === 'PROGRAM' || kind === 'SESSION') result.push('TITLE', 'DETAILS')
  if (kind === 'PROGRAM') result.push('ADD_WORKOUT')
  if (content.workouts.length) {
    if (kind !== 'SETS') result.push('ADD_EXERCISE')
    if (kind === 'PROGRAM' || kind === 'WORKOUT') result.push('WORKOUT_NAME')
    if (kind === 'PROGRAM') result.push('REMOVE_WORKOUT')
  }
  const entries = content.workouts.flatMap((workout) => workout.exercises)
  if (entries.length) {
    result.push('REST', 'ADD_SET')
    if (kind !== 'SETS') result.push('REMOVE_EXERCISE')
    if (kind !== 'SESSION') result.push('EXERCISE_NOTES')
    if (content.workouts.some((workout) => workout.exercises.length > 1)) result.push('SUPERSET')
    if (entries.some((entry) => entry.sets.length || entry.alternates.some((item) => item.sets.length))) {
      result.push('SET', 'REMOVE_SET')
    }
  }
  if (Object.keys(content.exercises).length) result.push('SETTING')
  if (Object.values(content.exercises).some((item) => item.settings.length)) result.push('REMOVE_SETTING')
  return result
}

const workoutFields: TrainingChangeField[] = [
  'WORKOUT_NAME', 'REST', 'EXERCISE_NOTES', 'SUPERSET', 'SET', 'ADD_SET', 'REMOVE_SET',
  'REMOVE_WORKOUT', 'ADD_EXERCISE', 'REMOVE_EXERCISE',
]
const exerciseFields: TrainingChangeField[] = ['REST', 'EXERCISE_NOTES', 'SUPERSET', 'SET', 'ADD_SET', 'REMOVE_SET', 'REMOVE_EXERCISE']

export default function TeamSuggestionForm({ teamId, training, onSaved, onCancel }: {
  teamId: string
  training: SharedTraining
  onSaved: (suggestion: TeamSuggestion) => void
  onCancel: () => void
}) {
  const fields = options(training)
  const [field, setField] = useState<TrainingChangeField>(fields[0])

  return (
    <div className="team-time-form">
      <label className="field">
        What to change
        <select value={field} onChange={(event) => setField(event.target.value as TrainingChangeField)}>
          {fields.map((value) => (
            <option key={value} value={value}>{value === 'DETAILS' && training.kind === 'PROGRAM' ? 'Program description' : labels[value]}</option>
          ))}
        </select>
      </label>
      <SuggestionFields key={field} field={field} teamId={teamId} training={training} onSaved={onSaved} onCancel={onCancel} />
    </div>
  )
}

function SuggestionFields({ field, teamId, training, onSaved, onCancel }: {
  field: TrainingChangeField
  teamId: string
  training: SharedTraining
  onSaved: (suggestion: TeamSuggestion) => void
  onCancel: () => void
}) {
  const { content, kind } = training
  const [workoutId, selectWorkout] = useState(0)
  const [entryId, selectEntry] = useState(0)
  const [setId, selectSet] = useState(0)
  const [settingsId, selectSettings] = useState(0)
  const [newExercise, setNewExercise] = useState<Exercise | null>(null)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const useWorkout = workoutFields.includes(field)
  const useEntry = exerciseFields.includes(field)
  const useSet = field === 'SET' || field === 'REMOVE_SET'
  const useSettings = field === 'SETTING' || field === 'REMOVE_SETTING'
  const workout = content.workouts.find((item) => item.id === workoutId) ?? content.workouts[0]
  const workoutEntries = workout?.exercises ?? []
  const entries = (field === 'SUPERSET' ? workoutEntries.slice(0, -1) :
    workoutEntries.flatMap((item) => [item, ...item.alternates])).filter((item) => !useSet || item.sets.length)
  const entry = entries.find((item) => item.id === entryId) ?? entries[0]
  const set = entry?.sets.find((item) => item.id === setId) ?? entry?.sets[0]
  const settingOptions = Object.entries(content.exercises).filter(([, info]) => field !== 'REMOVE_SETTING' || info.settings.length > 0)
  const exerciseId = settingsId || Number(settingOptions[0]?.[0])
  const exerciseSettings = content.exercises[exerciseId]?.settings ?? []
  const needsText = ['TITLE', 'DETAILS', 'WORKOUT_NAME', 'EXERCISE_NOTES', 'ADD_WORKOUT'].includes(field)
  const textRequired = ['TITLE', 'WORKOUT_NAME', 'ADD_WORKOUT'].includes(field)
  const currentText = ({ TITLE: content.name, DETAILS: content.description, WORKOUT_NAME: workout?.name,
    EXERCISE_NOTES: entry?.notes } as Partial<Record<TrainingChangeField, string | null>>)[field] ?? ''
  const ready = (!useWorkout || !!workout) && (!useEntry || !!entry) && (!useSet || !!set) &&
    (field !== 'ADD_EXERCISE' || !!newExercise)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || busy) return
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '').trim()
    const number = (name: string) => text(name) === '' ? null : Number(text(name))
    const change: TrainingChange = {
      field,
      workoutId: useWorkout ? workout.id : undefined,
      exerciseEntryId: useEntry ? entry.id : undefined,
      setId: useSet ? set.id : undefined,
    }
    if (needsText || field === 'REMOVE_SETTING') change.text = text('value')
    if (field === 'REST') change.restSeconds = number('rest')
    if (field === 'SUPERSET') change.supersetNext = text('superset') === 'true'
    if (field === 'SET' || field === 'ADD_SET') {
      change.set = { reps: number('reps'), kg: number('kg'), dropSet: form.has('dropSet') }
    }
    if (useSettings) change.exerciseId = exerciseId
    if (field === 'SETTING') {
      change.setting = { name: text('settingName'), value: Number(text('settingValue')), unit: text('unit') as SettingUnit }
    }
    if (field === 'ADD_EXERCISE') change.exerciseId = newExercise?.id

    setError('')
    setBusy(true)
    try {
      onSaved(await suggestTrainingChange(teamId, training.id, change, text('reason')))
    } catch (err) {
      const fieldError = err instanceof ApiError ? Object.values(err.fieldErrors)[0] : null
      setError(fieldError ?? (err instanceof Error ? err.message : 'Could not post the suggestion. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <form className="team-suggestion-fields" onSubmit={submit} aria-label="Suggest a change">
        {useWorkout && (
          <label className="field">
            Workout
            <select value={workout?.id ?? ''} onChange={(event) => {
              selectWorkout(Number(event.target.value))
              selectEntry(0)
              selectSet(0)
            }}>
              {content.workouts.map((value) => <option key={value.id} value={value.id}>{value.name}</option>)}
            </select>
          </label>
        )}
        {useEntry && (
          <label className="field">
            Exercise
            <select value={entry?.id ?? ''} onChange={(event) => { selectEntry(Number(event.target.value)); selectSet(0) }}>
              {entries.length === 0 && <option value="">No exercise for this change</option>}
              {entries.map((value) => <option key={value.id} value={value.id}>{content.exercises[value.exerciseId].name}</option>)}
            </select>
          </label>
        )}
        {useSet && (
          <label className="field">
            Set
            <select value={set?.id ?? ''} onChange={(event) => selectSet(Number(event.target.value))}>
              {entry?.sets.map((value, index) => <option key={value.id} value={value.id}>Set {index + 1}</option>)}
            </select>
          </label>
        )}
        {needsText && (
          <label className="field" key={`${workout?.id}-${entry?.id}`}>
            {textRequired ? 'New name' : 'New notes'}
            {textRequired ? <input name="value" maxLength={255} defaultValue={currentText} required /> :
              <textarea name="value" maxLength={2000} defaultValue={currentText} rows={2} />}
          </label>
        )}
        {field === 'REST' && (
          <label className="field" key={entry?.id}>
            Rest in seconds
            <input name="rest" type="number" min={0} max={3600} defaultValue={entry?.restSeconds ?? ''} />
          </label>
        )}
        {field === 'SUPERSET' && (
          <label className="field" key={entry?.id}>
            Link to the next exercise
            <select name="superset" defaultValue={String(!entry?.supersetNext)}>
              <option value="true">Link</option>
              <option value="false">Unlink</option>
            </select>
          </label>
        )}
        {(field === 'SET' || field === 'ADD_SET') && (
          <div className="team-suggestion-fields" key={set?.id}>
            <div className="field-row">
              <label className="field">
                Reps
                <input name="reps" type="number" min={kind === 'SESSION' ? 0 : 1} max={1000}
                  defaultValue={field === 'SET' ? set?.reps ?? set?.targetReps ?? '' : ''} />
              </label>
              <label className="field">
                Weight (kg)
                <input name="kg" type="number" min={0} max={9999.99} step=".01" defaultValue={field === 'SET' ? set?.kg ?? '' : ''} />
              </label>
            </div>
            <label className="team-checkbox">
              <input name="dropSet" type="checkbox" defaultChecked={field === 'SET' && set?.dropSet} /> Drop set
            </label>
          </div>
        )}
        {useSettings && (
          <label className="field">
            Exercise
            <select value={exerciseId} onChange={(event) => selectSettings(Number(event.target.value))}>
              {settingOptions.map(([id, value]) => <option key={id} value={id}>{value.name}</option>)}
            </select>
          </label>
        )}
        {field === 'SETTING' && (
          <div className="team-suggestion-fields" key={exerciseId}>
            <label className="field">
              Setting name
              <input name="settingName" list="shared-setting-names" maxLength={100} required />
            </label>
            <datalist id="shared-setting-names">
              {exerciseSettings.map((value) => <option key={value.name} value={value.name} />)}
            </datalist>
            <div className="field-row">
              <label className="field">
                New value
                <input name="settingValue" type="number" min={0} max={9999.9} step=".1" required />
              </label>
              <label className="field">
                Unit
                <select name="unit"><option value="POSITION">Position</option><option value="DEGREES">Degrees</option></select>
              </label>
            </div>
          </div>
        )}
        {field === 'REMOVE_SETTING' && (
          <label className="field" key={exerciseId}>
            Setting
            <select name="value" required>
              {exerciseSettings.map((value) => <option key={value.name} value={value.name}>{value.name}</option>)}
            </select>
          </label>
        )}
        {field === 'ADD_EXERCISE' && (
          <button type="button" className="button" onClick={() => setPicking(true)}>
            {newExercise?.name ?? 'Select a new exercise'}
          </button>
        )}
        <label className="field">
          Reason (optional)
          <textarea name="reason" maxLength={500} rows={2} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="panel-footer">
          <button className="button button--primary button--small" disabled={!ready || busy}>Post suggestion</button>
          <button type="button" className="button button--ghost button--small" disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      </form>
      {picking && <ExercisePicker open onPick={(value) => { setNewExercise(value); setPicking(false) }} onClose={() => setPicking(false)} />}
    </>
  )
}
