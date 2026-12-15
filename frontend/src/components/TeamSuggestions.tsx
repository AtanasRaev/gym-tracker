import { useLiveUpdates } from '../live'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import {
  applyTrainingSuggestion, fetchTrainingSuggestions, reviewTrainingSuggestion,
  type SharedTraining, type SuggestionReview, type TeamSuggestion,
} from '../api/teamTraining'
import TeamSuggestionForm from './TeamSuggestionForm'

export default function TeamSuggestions({ teamId, training }: { teamId: string; training: SharedTraining }) {
  const [items, setItems] = useState<TeamSuggestion[] | null>(null)
  const [editing, setEditing] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const [review, setReview] = useState<SuggestionReview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const { revision: live } = useLiveUpdates(['teams'])
  useEffect(() => {
    const controller = new AbortController()
    fetchTrainingSuggestions(teamId, training.id, controller.signal).then(setItems).catch((err: Error) => {
      if (!controller.signal.aborted) setError(err.message)
    })
    return () => controller.abort()
  }, [live, teamId, training.id])

  async function openReview(id: string) {
    setError('')
    setStatus('')
    setActive(id)
    setReview(null)
    setBusy(true)
    try {
      setReview(await reviewTrainingSuggestion(teamId, training.id, id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the review. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function apply() {
    if (!active || !review) return
    setError('')
    setBusy(true)
    try {
      await applyTrainingSuggestion(teamId, training.id, active, review.token)
      setItems((current) => current?.map((item) => item.id === active ? { ...item, applied: true } : item) ?? null)
      setActive(null)
      setStatus('Suggestion applied to your account.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply the suggestion. Try again.')
      setReview(null)
    } finally {
      setBusy(false)
    }
  }

  const copyLink = review?.copy?.programId ? `/programs/${review.copy.programId}` :
    review?.copy?.sessionId ? `/sessions/${review.copy.sessionId}` : null

  return (
    <section className="panel" aria-labelledby="team-suggestions">
      <div className="team-section-header">
        <h2 id="team-suggestions">Suggestions</h2>
        <button type="button" className="button button--small" disabled={editing} onClick={() => setEditing(true)}>
          Suggest a change
        </button>
      </div>
      {editing && <TeamSuggestionForm teamId={teamId} training={training} onCancel={() => setEditing(false)}
        onSaved={(suggestion) => {
          setItems((current) => [suggestion, ...(current ?? [])])
          setEditing(false)
          setStatus('Suggestion shared with the team.')
        }} />}
      {status && <p role="status">{status}</p>}
      {!active && error && <p className="error" role="alert">{error}</p>}
      {!items && !error && <p role="status">Loading suggestions…</p>}
      {items?.length === 0 && <p className="muted">No suggestions yet.</p>}
      {items?.map((item) => (
        <article className="team-time" key={item.id}>
          <strong>{item.subject}</strong>
          <span className="muted">Suggested by {item.author}</span>
          <ChangeValues beforeLabel="Shared value" before={item.before} after={item.after} />
          {item.reason && <p>{item.reason}</p>}
          {item.applied ? <span className="badge badge--active">Applied to your account</span> : (
            <button type="button" className="button button--small" disabled={busy}
              onClick={() => openReview(item.id)}>Review for my account</button>
          )}
          {active === item.id && (
            <div className="team-time-form">
              {error && <p className="error" role="alert">{error}</p>}
              {busy && !review && <p role="status">Loading review…</p>}
              {review && (
                <>
                  <ChangeValues beforeLabel="Your current value" before={review.before} after={review.after} />
                  {copyLink ? (
                    <Link to={copyLink} className="link-button">{review.copy?.programId ? 'Open your program' : 'Open your workout'}</Link>
                  ) : <p className="muted">This changes your machine settings for this exercise.</p>}
                  <div className="panel-footer">
                    <button type="button" className="button button--primary button--small" disabled={busy}
                      onClick={apply}>{review.copy?.programId ? 'Apply to my program' :
                        review.copy?.sessionId ? 'Apply to my workout' : 'Apply to my settings'}</button>
                    <button type="button" className="button button--ghost button--small" disabled={busy}
                      onClick={() => { setActive(null); setReview(null); setError('') }}>Cancel</button>
                  </div>
                </>
              )}
            </div>
          )}
        </article>
      ))}
    </section>
  )
}

function ChangeValues({ beforeLabel, before, after }: { beforeLabel: string; before: string; after: string }) {
  return (
    <dl className="team-change-values">
      <div><dt>{beforeLabel}</dt><dd>{before || 'None'}</dd></div>
      <div><dt>Suggested value</dt><dd>{after || 'Remove'}</dd></div>
    </dl>
  )
}
