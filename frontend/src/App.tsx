import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import AuthProvider from './auth/AuthProvider'
import Layout from './components/Layout'
import RequireAuth from './components/RequireAuth'
import ExercisesPage from './pages/ExercisesPage'
import StartPage from './pages/StartPage'
import ProgramEditorPage from './pages/ProgramEditorPage'
import ProgramsPage from './pages/ProgramsPage'
import SessionPage from './pages/SessionPage'
import SessionsPage from './pages/SessionsPage'
import SignInPage from './pages/SignInPage'
import SignUpPage from './pages/SignUpPage'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<StartPage />} />
            <Route path="exercises" element={<ExercisesPage />} />
            <Route path="sign-in" element={<SignInPage />} />
            <Route path="sign-up" element={<SignUpPage />} />
            <Route element={<RequireAuth />}>
              <Route path="programs" element={<ProgramsPage />} />
              <Route path="programs/new" element={<ProgramEditorPage key="new" />} />
              <Route path="programs/:id" element={<ProgramEditorPage />} />
              <Route path="sessions" element={<SessionsPage />} />
              <Route path="sessions/:id" element={<SessionPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
