const storageKey = 'gym-tracker:pending-team-invite'
let pendingInvite = readPendingInvite()

export function isTeamInviteCode(code: string): boolean {
  return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(code)
}

export function teamInvitePath(code: string): string {
  return `/teams/join/${code}`
}

function readPendingInvite(): string | null {
  try {
    const code = sessionStorage.getItem(storageKey)
    return code && isTeamInviteCode(code) ? code : null
  } catch {
    return null
  }
}

export function getPendingTeamInvite(): string | null {
  return pendingInvite
}

export function setPendingTeamInvite(code: string) {
  pendingInvite = code
  try {
    sessionStorage.setItem(storageKey, code)
  } catch {
    // Keep the invitation in memory if the browser blocks storage.
  }
}

export function clearPendingTeamInvite(code: string) {
  if (pendingInvite !== code) return
  pendingInvite = null
  try {
    sessionStorage.removeItem(storageKey)
  } catch {
    // The browser can block storage.
  }
}
