import { useLiveUpdates } from '../live'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Exercise } from '../api/exercises'
import { fetchProgram, fetchPrograms, type Program, type ProgramSummary } from '../api/programs'
import { fetchSessions, type SessionSummary } from '../api/sessions'
import { shareTraining, trainingKindLabels, type TrainingKind } from '../api/teamTraining'
import ExercisePicker from '../components/ExercisePicker'
import { formatDateTime } from '../format'

export default function ShareTrainingPage() {
  const { teamId = '' } = useParams()
  const navigate = useNavigate()
  const back = `/teams/${teamId}`
  const [kind, setKind] = useState<TrainingKind>('PROGRAM')
  const [programs, setPrograms] = useState<ProgramSummary[] | null>(null)
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null)
  const [sourceId, setSourceId] = useState(0)
  const [workoutId, setWorkoutId] = useState(0)
  const [entryId, setEntryId] = useState(0)
  const [exercise, setExercise] = useState<Exercise | null>(null)
  const [includeSettings, setIncludeSettings] = useState(true)
  const [program, setProgram] = useState<Program | null>(null)
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const fromProgram = kind === 'PROGRAM' || kind === 'WORKOUT' || kind === 'SETS'
  const needsWorkout = kind === 'WORKOUT' || kind === 'SETS'

  const { revision: live } = useLiveUpdates(['programs', 'sessions', 'exercises', 'teams'])
  useEffect(() => {
    const controller = new AbortController()
    if (fromProgram) {
      fetchPrograms(controller.signal).then(setPrograms).catch(showError)
    } else if (kind === 'SESSION') {
      fetchSessions(controller.signal).then((rows) => setSessions(rows.filter((item) => item.finishedAt))).catch(showError)
    }

    function showError(err: Error) {
      if (!controller.signal.aborted) setError(err.message)
    }

    return () => controller.abort()
  }, [live, kind, fromProgram])

  useEffect(() => {
    if (!needsWorkout || !sourceId) return
    const controller = new AbortController()
    fetchProgram(sourceId, controller.signal).then(setProgram).catch((err: Error) => {
      if (!controller.signal.aborted) setError(err.message)
    })
    return () => controller.abort()
  }, [live, needsWorkout, sourceId])

  function chooseSource(id: number) {
    setSourceId(id)
    setWorkoutId(0)
    setEntryId(0)
    setProgram(null)
    setError('')
  }

  const workout = program?.workouts.find((item) => item.id === workoutId)
  const ready = kind === 'SETTINGS' ? !!exercise : !!sourceId && (!needsWorkout || !!workoutId) && (kind !== 'SETS' || !!entryId)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      const item = await shareTraining(teamId, {
        kind,
        sourceId: kind === 'SETTINGS' ? exercise!.id : sourceId,
        workoutId: workoutId || undefined,
        exerciseEntryId: entryId || undefined,
        includeSettings,
      })
      navigate(`${back}/training/${item.id}`, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not share the training. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="container container--narrow teams">
      <Link to={back} className="link-button">Back to team</Link>
      <header className="page-header"><h1>Share training</h1></header>
      <form className="panel" onSubmit={submit}>
        <label className="field">
          What to share
          <select value={kind} onChange={(event) => {
            setKind(event.target.value as TrainingKind)
            chooseSource(0)
          }}>
            {Object.entries(trainingKindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {fromProgram && (
          <label className="field">
            Program
            <select value={sourceId || ''} onChange={(event) => chooseSource(Number(event.target.value))} required>
              <option value="">{programs === null ? 'Loading programs…' : programs.length ? 'Select a program' : 'No saved programs'}</option>
              {programs?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>
        )}
        {needsWorkout && !!sourceId && (
          <label className="field">
            Workout
            <select value={workoutId || ''} onChange={(event) => {
              setWorkoutId(Number(event.target.value))
              setEntryId(0)
            }} required>
              <option value="">{program ? 'Select a workout' : 'Loading workouts…'}</option>
              {program?.workouts.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>
        )}
        {kind === 'SETS' && workout && (
          <label className="field">
            Exercise
            <select value={entryId || ''} onChange={(event) => setEntryId(Number(event.target.value))} required>
              <option value="">Select an exercise</option>
              {workout.exercises.flatMap((entry, index) => [entry, ...entry.alternates]
                .map((value, variant) => (
                  <option key={value.id} value={value.id}>
                    {index + 1}. {value.exerciseName}{entry.alternates.length ? ` · Variant ${'ABC'[variant]}` : ''}
                  </option>
                )))}
            </select>
          </label>
        )}
        {kind === 'SESSION' && (
          <label className="field">
            Logged workout
            <select value={sourceId || ''} onChange={(event) => chooseSource(Number(event.target.value))} required>
              <option value="">{sessions === null ? 'Loading history…' : sessions.length ? 'Select a workout' : 'No finished workouts'}</option>
              {sessions?.map((row) => (
                <option key={row.id} value={row.id}>{row.name} · {formatDateTime(row.startedAt)}</option>
              ))}
            </select>
          </label>
        )}
        {kind === 'SETTINGS' ? (
          <button type="button" className="button" onClick={() => setPicking(true)}>
            {exercise ? `Exercise: ${exercise.name}` : 'Select an exercise'}
          </button>
        ) : (
          <label className="team-checkbox">
            <input type="checkbox" checked={includeSettings} onChange={(event) => setIncludeSettings(event.target.checked)} />
            Include my machine settings
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="panel-footer">
          <button className="button button--primary" disabled={!ready || busy}>{busy ? 'Sharing…' : 'Share with team'}</button>
        </div>
      </form>
      {picking && <ExercisePicker open onPick={(value) => { setExercise(value); setPicking(false) }} onClose={() => setPicking(false)} />}
    </main>
  )
}
