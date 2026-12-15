import { createBrowserRouter, createRoutesFromElements, Navigate, Route, RouterProvider } from 'react-router'
import AuthProvider from './auth/AuthProvider'
import Layout from './components/Layout'
import RequireAuth from './components/RequireAuth'
import ExercisesPage from './pages/ExercisesPage'
import SessionPage from './pages/SessionPage'
import ProgramEditorPage from './pages/ProgramEditorPage'
import StartPage from './pages/StartPage'
import ProgramsPage from './pages/ProgramsPage'
import SessionsPage from './pages/SessionsPage'
import SignInPage from './pages/SignInPage'
import SignUpPage from './pages/SignUpPage'
import TeamsPage from './pages/TeamsPage'
import TeamPage from './pages/TeamPage'
import JoinTeamPage from './pages/JoinTeamPage'
import ShareTrainingPage from './pages/ShareTrainingPage'
import TeamTrainingPage from './pages/TeamTrainingPage'
import NotificationsPage from './pages/NotificationsPage'

const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<Layout />}>
      <Route index element={<StartPage />} />
      <Route path="exercises" element={<ExercisesPage />} />
      <Route path="sign-in" element={<SignInPage />} />
      <Route path="sign-up" element={<SignUpPage />} />
      <Route element={<RequireAuth />}>
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="programs" element={<ProgramsPage />} />
        <Route path="programs/new" element={<ProgramEditorPage key="new" />} />
        <Route path="programs/:id" element={<ProgramEditorPage />} />
        <Route path="sessions" element={<SessionsPage />} />
        <Route path="sessions/:id" element={<SessionPage />} />
        <Route path="teams" element={<TeamsPage />} />
        <Route path="teams/join/:inviteCode" element={<JoinTeamPage />} />
        <Route path="teams/:teamId" element={<TeamPage />} />
        <Route path="teams/:teamId/training/share" element={<ShareTrainingPage />} />
        <Route path="teams/:teamId/training/:trainingId" element={<TeamTrainingPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Route>,
  ),
)

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  )
}
