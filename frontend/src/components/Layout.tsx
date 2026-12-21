import { Bell, House, CalendarDays, History, Dumbbell, LogOut, Users } from 'lucide-react'
import { RestProvider } from './RestTimer'
import { waitForRestPushWrites } from './useRestPush'
import { useState } from 'react'
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useMatch } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { isTeamInviteCode, teamInvitePath } from '../teamInvite'

export default function Layout() {
  const { user, loading, signOut, beforeSignOutRef } = useAuth()
  const location = useLocation()
  const inviteCode = useMatch('/teams/join/:inviteCode')?.params.inviteCode
  const authState = inviteCode && isTeamInviteCode(inviteCode)
    ? { from: teamInvitePath(inviteCode) }
    : location.state
  const [signingOut, setSigningOut] = useState(false)

  const [logoutError, setLogoutError] = useState(false)

  async function handleSignOut() {
    setSigningOut(true)
    try {
      setLogoutError(false)
      if (beforeSignOutRef.current && !(await beforeSignOutRef.current())) return
      await waitForRestPushWrites()
      await signOut()
      window.location.replace('/sign-in')
    } catch {
      setLogoutError(true)
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <>
      <ScrollRestoration />
      <header className="site-header">
        <div className="site-header-inner">
          <Link to="/" className="brand">
            <img src="/favicon.svg" width="34" height="34" alt="" />
            Gym Tracker
          </Link>
          <nav className="site-nav">
            {user ? (
              <>
                <NavLink to="/" end>
                  <House />
                  Home
                </NavLink>
                <NavLink to="/programs">
                  <CalendarDays />
                  Programs
                </NavLink>
                <NavLink to="/sessions">
                  <History />
                  History
                </NavLink>
                <NavLink to="/teams">
                  <Users />
                  Teams
                </NavLink>
                <NavLink to="/exercises">
                  <Dumbbell />
                  Exercises
                </NavLink>
              </>
            ) : (
              // A visitor sees the exercise catalog on the start page
              <NavLink to="/" end>
                Exercises
              </NavLink>
            )}
          </nav>
          {/* Show nothing until /auth/me answers, so the header does not flicker */}
          {!loading && (
            <div className="site-account">
              {user ? (
                <>
                  <span className="site-user">{user.username}</span>
                  <NavLink to="/notifications" className="icon-button" aria-label="Notifications" title="Notifications">
                    <Bell size={18} />
                  </NavLink>
                  <button type="button" className="button button--ghost" onClick={handleSignOut} disabled={signingOut}>
                    <LogOut size={16} />
                    Sign out
                  </button>
                </>
              ) : (
                <>
                  <Link to="/sign-in" state={authState} className="button button--ghost">
                    Sign in
                  </Link>
                  <Link to="/sign-up" state={authState} className="button button--primary button--small">
                    Sign up
                  </Link>
                </>
              )}
            </div>
          )}
        </div>
      </header>
      {logoutError && (
        <p role="alert" className="form-error">
          Could not sign out. Try again.
        </p>
      )}
      <RestProvider key={user?.id} userId={user?.id ?? 'guest'}>
        <div inert={signingOut}>
          <Outlet />
        </div>
      </RestProvider>
    </>
  )
}
