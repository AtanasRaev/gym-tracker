import { useLiveUpdates } from '../live'
import { Bell, Plus, Users } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { createTeam, fetchTeams, type TeamSummary } from '../api/teams'
import { clearPendingTeamInvite, getPendingTeamInvite, teamInvitePath } from '../teamInvite'

export default function TeamsPage() {
  const navigate = useNavigate()
  const [teams, setTeams] = useState<TeamSummary[] | null>(null)
  const [inviteCode, setInviteCode] = useState(getPendingTeamInvite)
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

  function dismissInvite() {
    if (inviteCode) clearPendingTeamInvite(inviteCode)
    setInviteCode(null)
  }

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
    <main className="container container--narrow teams">
      <header className="page-header">
        <h1>Teams</h1>
        <Link className="button button--ghost" to="/notifications"><Bell size={16} /> Notification settings</Link>
      </header>
      {inviteCode && (
        <section className="panel" aria-labelledby="pending-invite">
          <h2 id="pending-invite">Pending team invitation</h2>
          <div className="panel-footer">
            <Link to={teamInvitePath(inviteCode)} className="button button--primary">Open invitation</Link>
            <button type="button" className="button button--ghost" onClick={dismissInvite}>Dismiss</button>
          </div>
        </section>
      )}
      {loadError && <p className="error" role="alert">{loadError}</p>}
      {!teams && !loadError && <p role="status">Loading teams…</p>}
      {teams?.length === 0 && <p className="empty">Create a team or use an invite link to join one.</p>}
      {!!teams?.length && (
        <ul className="list team-directory">
          {teams.map((team) => (
            <li key={team.id}>
              <Link to={`/teams/${team.id}`} className="list-item">
                <span className="team-avatar" aria-hidden="true">{team.name.slice(0, 1)}</span>
                <span className="list-title">{team.name}</span>
                <span className="muted">{team.memberCount} {team.memberCount === 1 ? 'member' : 'members'}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <form className="panel" onSubmit={handleCreate} aria-label="Create a team">
        <h2><Users size={20} /> New team</h2>
        <label className="field">
          Team name
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required />
        </label>
        {createError && <p className="error" role="alert">{createError}</p>}
        <div className="panel-footer">
          <button className="button button--primary" disabled={saving || !name.trim()}>
            <Plus size={16} /> {saving ? 'Creating…' : 'Create team'}
          </button>
        </div>
      </form>
    </main>
  )
}
