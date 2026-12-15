import { useLiveUpdates } from '../live'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { formatSetting } from '../api/settings'
import TeamSuggestions from '../components/TeamSuggestions'
import {
  copyTraining, fetchTrainingItem, trainingKindLabels, type SharedExercise, type SharedTraining,
} from '../api/teamTraining'

export default function TeamTrainingPage() {
  const { teamId = '', trainingId = '' } = useParams()
  return <TrainingView key={`${teamId}/${trainingId}`} teamId={teamId} trainingId={trainingId} />
}

function TrainingView({ teamId, trainingId }: { teamId: string; trainingId: string }) {
  const navigate = useNavigate()
  const [training, setTraining] = useState<SharedTraining | null>(null)
  const [includeSettings, setIncludeSettings] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const { revision: live } = useLiveUpdates(['teams'])
  useEffect(() => {
    const controller = new AbortController()
    fetchTrainingItem(teamId, trainingId, controller.signal).then(setTraining).catch((err: Error) => {
      if (!controller.signal.aborted) setError(err.message)
    })
    return () => controller.abort()
  }, [live, teamId, trainingId])

  async function copy() {
    setBusy(true)
    setError('')
    setStatus('')
    try {
      const saved = await copyTraining(teamId, trainingId, includeSettings)
      if (saved.programId) navigate(`/programs/${saved.programId}`)
      else if (saved.sessionId) navigate(`/sessions/${saved.sessionId}`)
      else setStatus('Settings saved to your account.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not copy the training. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const hasSettings = training && Object.values(training.content.exercises).some((item) => item.settings.length)
  const settingsOnly = training?.kind === 'SETTINGS'
  return (
    <main className="container container--narrow teams">
      <Link to={`/teams/${teamId}`} className="link-button">Back to team</Link>
      <header className="page-header"><h1>{training?.content.name ?? 'Shared training'}</h1></header>
      {error && <p className="error" role="alert">{error}</p>}
      {!training && !error && <p role="status">Loading shared training…</p>}
      {training && (
        <>
          <section className="panel" aria-label="Personal copy">
            <p className="muted">{trainingKindLabels[training.kind]} · Shared by {training.author}</p>
            {training.content.description && <p>{training.content.description}</p>}
            {!!hasSettings && !settingsOnly && (
              <label className="team-checkbox">
                <input type="checkbox" checked={includeSettings} onChange={(event) => setIncludeSettings(event.target.checked)} />
                Copy machine settings that I have not set
              </label>
            )}
            {settingsOnly && (
              <p>Copy these settings to your account. A setting with the same name will use the shared value.</p>
            )}
            <div className="panel-footer">
              <button type="button" className="button button--primary" disabled={busy || (settingsOnly && !hasSettings)}
                onClick={copy}>
                {settingsOnly ? 'Copy settings' : training.kind === 'SESSION' ? 'Open workout copy' : 'Open personal copy'}
              </button>
            </div>
            {status && <p role="status">{status}</p>}
          </section>
          <TeamSuggestions teamId={teamId} training={training} />
          {settingsOnly && Object.values(training.content.exercises).map((exercise) => (
            <section className="panel" key={exercise.name} aria-label="Shared machine settings">
              <h2>Machine settings</h2>
              {exercise.settings.length ? (
                <ul className="team-training-values">
                  {exercise.settings.map((setting) => <li key={setting.name}>{formatSetting(setting)}</li>)}
                </ul>
              ) : <p className="muted">No settings were shared.</p>}
            </section>
          ))}
          {training.content.workouts.map((workout) => (
            <section className="panel" key={workout.id}>
              <h2>{workout.name}</h2>
              {workout.exercises.length ? workout.exercises.map((exercise) => (
                <ExercisePreview key={exercise.id} exercise={exercise} training={training} />
              )) : <p className="muted">No exercises.</p>}
            </section>
          ))}
        </>
      )}
    </main>
  )
}

function ExercisePreview({ exercise, training }: { exercise: SharedExercise; training: SharedTraining }) {
  const info = training.content.exercises[exercise.exerciseId]
  return (
    <div className="team-time">
      <strong>{info.name}</strong>
      {exercise.supersetNext && <span className="muted">Superset with next exercise</span>}
      {exercise.restSeconds !== null && <span>Rest · {exercise.restSeconds} sec</span>}
      {exercise.notes && <p>{exercise.notes}</p>}
      {exercise.sets.length > 0 && (
        <ol className="team-training-values">
          {exercise.sets.map((set) => {
            const reps = set.reps ?? set.targetReps
            const details = [
              reps === null ? null : `${reps} reps`,
              set.kg === null ? null : `${set.kg} kg`,
              set.dropSet ? 'Drop set' : null,
              training.kind === 'SESSION' && set.completed ? 'Completed' : null,
            ].filter(Boolean)
            return <li key={set.id}>{details.length ? details.join(' · ') : 'Set'}</li>
          })}
        </ol>
      )}
      {info.settings.length > 0 && (
        <ul className="team-training-values">
          {info.settings.map((setting) => <li key={setting.name}>{formatSetting(setting)}</li>)}
        </ul>
      )}
      {exercise.alternates.map((item, index) => (
        <div key={item.id}>
          <span className="muted">Variant {index === 0 ? 'B' : 'C'}</span>
          <ExercisePreview exercise={item} training={training} />
        </div>
      ))}
    </div>
  )
}
