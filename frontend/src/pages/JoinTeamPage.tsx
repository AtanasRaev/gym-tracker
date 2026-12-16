import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiError } from '../api/auth'
import { joinTeam } from '../api/teams'
import { useAuth } from '../auth/AuthContext'
import { clearPendingTeamInvite, isTeamInviteCode, setPendingTeamInvite, teamInvitePath } from '../teamInvite'

export default function JoinTeamPage() {
  const { inviteCode = '' } = useParams()
  return <TeamInvitation key={inviteCode} inviteCode={inviteCode} />
}

function TeamInvitation({ inviteCode }: { inviteCode: string }) {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const validCode = isTeamInviteCode(inviteCode)
  const authState = { from: teamInvitePath(inviteCode) }

  useEffect(() => {
    if (validCode) setPendingTeamInvite(inviteCode)
  }, [inviteCode, validCode])

  async function handleJoin() {
    setSaving(true)
    setError('')
    try {
      const team = await joinTeam(inviteCode)
      clearPendingTeamInvite(inviteCode)
      navigate(`/teams/${team.id}`, { replace: true })
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) clearPendingTeamInvite(inviteCode)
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
        {validCode && loading && <p role="status">Loading account…</p>}
        {validCode && !loading && !user && (
          <>
            <p>Sign in or create an account to join this team.</p>
            <div className="panel-footer">
              <Link to="/sign-in" state={authState} className="button button--primary">Sign in</Link>
              <Link to="/sign-up" state={authState} className="button button--ghost">Sign up</Link>
            </div>
          </>
        )}
        {user && (
          <div className="panel-footer">
            {validCode && (
              <button type="button" className="button button--primary" onClick={handleJoin} disabled={saving}>
                {saving ? 'Joining…' : 'Join team'}
              </button>
            )}
            <Link to="/teams" className="button button--ghost">Back to teams</Link>
          </div>
        )}
      </div>
    </main>
  )
}
