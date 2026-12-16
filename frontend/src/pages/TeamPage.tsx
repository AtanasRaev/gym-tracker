import { useLiveUpdates } from '../live'
import { ArrowLeft, Copy, UserPlus, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { fetchTeam, type TeamDetails } from '../api/teams'
import TeamSchedule from '../components/TeamSchedule'
import TeamTrainingLibrary from '../components/TeamTrainingLibrary'
import { teamInvitePath } from '../teamInvite'

export default function TeamPage() {
  const { teamId = '' } = useParams()
  return <TeamView key={teamId} teamId={teamId} />
}

function TeamView({ teamId }: { teamId: string }) {
  const [query] = useSearchParams()
  const trainingTime = query.get('time')
  const [team, setTeam] = useState<TeamDetails | null>(null)
  const [error, setError] = useState('')
  const [copyStatus, setCopyStatus] = useState('')

  const { revision: live } = useLiveUpdates(['teams'])
  useEffect(() => {
    const controller = new AbortController()
    fetchTeam(teamId, controller.signal).then(setTeam).catch((err: Error) => {
      if (!controller.signal.aborted) setError(err.message)
    })
    return () => controller.abort()
  }, [live, teamId])

  const inviteLink = team?.inviteCode ? window.location.origin + teamInvitePath(team.inviteCode) : null

  async function copyInvite() {
    if (!inviteLink) return
    try {
      await navigator.clipboard.writeText(inviteLink)
      setCopyStatus('Link copied.')
    } catch {
      setCopyStatus('Select the invite link and copy it.')
    }
  }

  return (
    <main className="container container--narrow teams">
      <Link to="/teams" className="link-button"><ArrowLeft size={16} /> Back to teams</Link>
      <header className="page-header"><h1>{team?.name ?? 'Team'}</h1></header>
      {error && <p className="error" role="alert">{error}</p>}
      {!team && !error && <p role="status">Loading team…</p>}
      {team && <TeamSchedule key={trainingTime} teamId={team.id} initialTime={trainingTime} />}
      {team && <TeamTrainingLibrary teamId={team.id} />}
      {team && (
        <section className="panel" aria-labelledby="team-members">
          <h2 id="team-members"><Users size={20} /> Members ({team.members.length})</h2>
          <ul className="team-roster">
            {team.members.map((member) => (
              <li key={member.id} className="list-title">
                <span className="team-avatar" aria-hidden="true">{member.username.slice(0, 1)}</span>
                {member.username}
                {member.id === team.ownerId && <span className="badge">Owner</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {inviteLink && (
        <section className="panel" aria-labelledby="team-invite">
          <h2 id="team-invite"><UserPlus size={20} /> Invite friends</h2>
          <div className="team-invite-row">
            <input aria-label="Invite link" readOnly value={inviteLink} onFocus={(event) => event.target.select()} />

            <button type="button" className="button" onClick={copyInvite}><Copy size={16} /> Copy link</button>
          </div>
          {copyStatus && <span role="status">{copyStatus}</span>}
        </section>
      )}
    </main>
  )
}
