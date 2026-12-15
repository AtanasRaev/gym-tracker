import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { joinTeam } from '../api/teams'

export default function JoinTeamPage() {
  const { inviteCode = '' } = useParams()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const validCode = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(inviteCode)

  async function handleJoin() {
    setSaving(true)
    setError('')
    try {
      const team = await joinTeam(inviteCode)
      navigate(`/teams/${team.id}`, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join the team. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="container container--narrow teams">
      <header className="page-header"><h1>Team invitation</h1></header>
      <div className="panel">
        {!validCode && <p className="error" role="alert">This invite link is invalid.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="panel-footer">
          {validCode && (
            <button type="button" className="button button--primary" onClick={handleJoin} disabled={saving}>
              {saving ? 'Joining…' : 'Join team'}
            </button>
          )}
          <Link to="/teams" className="button button--ghost">Back to teams</Link>
        </div>
      </div>
    </main>
  )
}
