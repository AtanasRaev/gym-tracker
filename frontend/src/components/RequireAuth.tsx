import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthContext'

/** Shows the child routes only to a signed-in user. Other users go to the sign-in page. */
export default function RequireAuth() {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) return <main className="container" aria-busy="true" />
  if (!user) return <Navigate to="/sign-in" replace state={{ from: location.pathname + location.search + location.hash }} />
  return <Outlet />
}
