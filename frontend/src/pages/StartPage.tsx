import { useAuth } from '../auth/AuthContext'
import ExercisesPage from './ExercisesPage'
import HomePage from './HomePage'

/** The start page: the home page for a signed-in user, the exercise catalog for a visitor. */
export default function StartPage() {
  const { user, loading } = useAuth()
  if (loading) return <main className="container" aria-busy="true" />
  return user ? <HomePage /> : <ExercisesPage />
}
