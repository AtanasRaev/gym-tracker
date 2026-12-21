import { createContext, useContext } from 'react'

export const RestContext = createContext<{
  start: (sessionId: number, seconds: number) => void
  stop: (sessionId: number) => void
  notifications: {
    enabled: boolean
    access: NotificationPermission | 'insecure' | 'unsupported'
    backgroundAvailable: boolean | null
    requesting: boolean
    requestAccess: () => Promise<boolean>
    setEnabled: (enabled: boolean) => Promise<void>
  }
} | null>(null)

export function useRestTimer() {
  const timer = useContext(RestContext)
  if (!timer) throw new Error('Missing rest timer')
  return timer
}
