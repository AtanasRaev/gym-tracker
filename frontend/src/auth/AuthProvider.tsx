import { connectUpdates } from '../live'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as authApi from '../api/auth'
import { AuthContext, type AuthState } from './AuthContext'

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<authApi.User | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => user ? connectUpdates() : undefined, [user])

  const beforeSignOutRef = useRef<(() => Promise<boolean>) | null>(null)
  const initialRequest = useRef<AbortController | null>(null)

  // The session cookie is HttpOnly, so ask the backend who is signed in
  useEffect(() => {
    const controller = new AbortController()
    initialRequest.current = controller
    authApi
      .fetchCurrentUser(controller.signal)
      .then((account) => {
        if (!controller.signal.aborted) setUser(account)
      })
      .catch(() => {
        if (!controller.signal.aborted) setUser(null)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const signedIn = await authApi.signIn(email, password)
    initialRequest.current?.abort()
    setLoading(false)
    setUser(signedIn)
    return signedIn
  }, [])

  const signUp = useCallback(async (data: authApi.SignUpData) => {
    const signedUp = await authApi.signUp(data)
    initialRequest.current?.abort()
    setLoading(false)
    setUser(signedUp)
    return signedUp
  }, [])

  const signOut = useCallback(async () => {
    await authApi.signOut()
  }, [])

  const value = useMemo<AuthState>(
    () => ({ user, loading, signIn, signUp, signOut, beforeSignOutRef }),
    [user, loading, signIn, signUp, signOut],
  )

  return <AuthContext value={value}>{children}</AuthContext>
}
