import { Dumbbell, Share2 } from 'lucide-react'
import { useLiveUpdates } from '../live'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { fetchSharedTraining, trainingKindLabels, type SharedTrainingSummary } from '../api/teamTraining'

export default function TeamTrainingLibrary({ teamId }: { teamId: string }) {
  const [training, setTraining] = useState<SharedTrainingSummary[] | null>(null)
  const [error, setError] = useState('')

  const { revision: live } = useLiveUpdates(['teams'])
  useEffect(() => {
    const controller = new AbortController()
    fetchSharedTraining(teamId, controller.signal).then(setTraining).catch((err: Error) => {
      if (!controller.signal.aborted) setError(err.message)
    })
    return () => controller.abort()
  }, [live, teamId])

  return (
    <section className="panel" aria-labelledby="team-training">
      <div className="team-section-header">
        <h2 id="team-training"><Dumbbell size={21} /> Shared training</h2>
        <Link className="button button--primary button--small" to={`/teams/${teamId}/training/share`}><Share2 size={16} /> Share training</Link>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!training && !error && <p role="status">Loading shared training…</p>}
      {training?.length === 0 && <p className="muted">Share a program, workout, exercise settings, or sets.</p>}
      {!!training?.length && (
        <ul className="list">
          {training.map((item) => (
            <li key={item.id}>
              <Link className="list-item" to={`/teams/${teamId}/training/${item.id}`}>
                <span className="list-title">{item.name}</span>
                <span className="muted">{trainingKindLabels[item.kind]} · {item.author}</span>
                {item.suggestionCount > 0 && (
                  <span className="badge badge--active">{item.suggestionCount} {item.suggestionCount === 1 ? 'suggestion' : 'suggestions'}</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
