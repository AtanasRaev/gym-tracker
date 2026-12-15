import { useLiveUpdates } from '../live'
import { Users } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { createTeam, fetchTeams, type TeamSummary } from '../api/teams'

export default function TeamsPage() {
  const navigate = useNavigate()
  const [teams, setTeams] = useState<TeamSummary[] | null>(null)
  const [name, setName] = useState('')
  const [loadError, setLoadError] = useState('')
  const [createError, setCreateError] = useState('')
  const [saving, setSaving] = useState(false)

  const { revision: live } = useLiveUpdates(['teams'])
  useEffect(() => {
    const controller = new AbortController()
    fetchTeams(controller.signal).then(setTeams).catch((err: Error) => {
      if (!controller.signal.aborted) setLoadError(err.message)
    })
    return () => controller.abort()
  }, [live])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    setCreateError('')
    try {
      const team = await createTeam(name.trim())
      navigate(`/teams/${team.id}`)
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create the team. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="container container--narrow">
      <header className="page-header">
        <h1>Teams</h1>
        <Link className="button button--ghost" to="/notifications">Notification settings</Link>
      </header>
      {loadError && <p className="error" role="alert">{loadError}</p>}
      {!teams && !loadError && <p role="status">Loading teams…</p>}
      {teams?.length === 0 && <p className="empty">Create a team or use an invite link to join one.</p>}
      {!!teams?.length && (
        <ul className="list">
          {teams.map((team) => (
            <li key={team.id}>
              <Link to={`/teams/${team.id}`} className="list-item">
                <span className="list-title"><Users size={18} /> {team.name}</span>
                <span className="muted">{team.memberCount} {team.memberCount === 1 ? 'member' : 'members'}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <form className="panel" onSubmit={handleCreate} aria-label="Create a team">
        <label className="field">
          Team name
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required />
        </label>
        {createError && <p className="error" role="alert">{createError}</p>}
        <div className="panel-footer">
          <button className="button button--primary" disabled={saving || !name.trim()}>
            {saving ? 'Creating…' : 'Create team'}
          </button>
        </div>
      </form>
    </main>
  )
}
