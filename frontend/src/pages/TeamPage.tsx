import { useLiveUpdates } from '../live'
import { Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { fetchTeam, type TeamDetails } from '../api/teams'
import TeamSchedule from '../components/TeamSchedule'
import TeamTrainingLibrary from '../components/TeamTrainingLibrary'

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

  const inviteLink = team?.inviteCode ? `${window.location.origin}/teams/join/${team.inviteCode}` : null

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
    <main className="container container--narrow">
      <Link to="/teams" className="link-button">Back to teams</Link>
      <header className="page-header"><h1>{team?.name ?? 'Team'}</h1></header>
      {error && <p className="error" role="alert">{error}</p>}
      {!team && !error && <p role="status">Loading team…</p>}
      {inviteLink && (
        <section className="panel" aria-labelledby="team-invite">
          <h2 id="team-invite">Invite friends</h2>
          <label className="field">
            Invite link
            <input readOnly value={inviteLink} onFocus={(event) => event.target.select()} />
          </label>
          <div className="panel-footer">
            <button type="button" className="button" onClick={copyInvite}><Copy size={16} /> Copy link</button>
            {copyStatus && <span role="status">{copyStatus}</span>}
          </div>
        </section>
      )}
      {team && (
        <section className="panel" aria-labelledby="team-members">
          <h2 id="team-members">Members ({team.members.length})</h2>
          <ul className="list">
            {team.members.map((member) => (
              <li key={member.id} className="list-title">
                {member.username}
                {member.id === team.ownerId && <span className="badge">Owner</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {team && <TeamTrainingLibrary teamId={team.id} />}
      {team && <TeamSchedule key={trainingTime} teamId={team.id} initialTime={trainingTime} />}
    </main>
  )
}
