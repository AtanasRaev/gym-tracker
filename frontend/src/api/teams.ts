import { getJson, sendJson } from './client'

export type TeamSummary = {
  id: string
  name: string
  memberCount: number
}

export type TeamDetails = {
  id: string
  name: string
  ownerId: string
  members: { id: string; username: string }[]
  inviteCode: string | null
}

export type TeamTime = {
  id: string
  startsAt: string
  proposedBy: string
  reason: string | null
  attendees: TeamDetails['members']
}

export function fetchTeams(signal?: AbortSignal) {
  return getJson<TeamSummary[]>('/api/teams', signal)
}

export function fetchTeam(id: string, signal?: AbortSignal) {
  return getJson<TeamDetails>(`/api/teams/${id}`, signal)
}

export function createTeam(name: string) {
  return sendJson<TeamDetails>('POST', '/api/teams', { name })
}

export function joinTeam(inviteCode: string) {
  return sendJson<TeamDetails>('POST', '/api/teams/join', { inviteCode })
}

export function fetchTeamTimes(teamId: string, from: Date, until: Date, signal?: AbortSignal) {
  const query = new URLSearchParams({ from: from.toISOString(), until: until.toISOString() })
  return getJson<TeamTime[]>(`/api/teams/${teamId}/times?${query}`, signal)
}

export function proposeTeamTime(teamId: string, startsAt: Date, reason: string) {
  return sendJson<void>('POST', `/api/teams/${teamId}/times`, { startsAt: startsAt.toISOString(), reason })
}

export function setTeamAttendance(teamId: string, timeId: string, coming: boolean) {
  return sendJson<void>(coming ? 'PUT' : 'DELETE', `/api/teams/${teamId}/times/${timeId}/attendance`)
}
