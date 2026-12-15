import { getJson, sendJson } from './client'
import type { ExerciseSetting } from './settings'

export interface SessionSummary {
  id: number
  name: string
  programWorkoutId: number | null
  startedAt: string
  finishedAt: string | null
  exerciseCount: number
  completedSetCount: number
}

export interface SessionSet {
  dropSet: boolean
  id: number
  position: number
  /** The planned reps from the program, or null. */
  targetReps: number | null
  reps: number | null
  kg: number | null
  completed: boolean
  completedAt: string | null
}

/** The completed sets of the last time the user did the exercise. */
export interface PreviousExercise {
  sessionId: number
  sessionName: string
  finishedAt: string
  sets: { reps: number; kg: number }[]
}

export interface SessionExercise {
  selected: boolean
  added: boolean
  slotId: number | null
  restSeconds: number | null
  supersetNext: boolean
  id: number
  exerciseId: number
  exerciseName: string
  imageUrls?: string[]
  position: number
  /** The program variant: 0 = A, 1 = B, 2 = C. Null when the slot has no alternates. */
  variant: number | null
  sets: SessionSet[]
  previous: PreviousExercise | null
  settings: ExerciseSetting[]
}

export interface Session {
  id: number
  name: string
  programWorkoutId: number | null
  startedAt: string
  finishedAt: string | null
  notes: string | null
  exercises: SessionExercise[]
}

/** The full session to save. It matches the items by `id` in the same way as a program. */
export interface SessionInput {
  name: string
  notes: string | null
  exercises: {
    id?: number
    exerciseId: number
    selected: boolean
    restSeconds: number | null
    supersetNext: boolean
    sets: { id?: number; dropSet: boolean; reps: number | null; kg: number | null; completed: boolean }[]
  }[]
}

export function fetchSessions(signal?: AbortSignal): Promise<SessionSummary[]> {
  return getJson('/api/sessions', signal)
}

export function fetchSession(id: number, signal?: AbortSignal): Promise<Session> {
  return getJson(`/api/sessions/${id}`, signal)
}

export type VariantSelection = { variantId: number; exerciseId: number }

/** Starts a session from a program workout, or an empty session with only a name. */
export function startSession(start: {
  programWorkoutId?: number
  name?: string
  variantSelections?: Record<number, VariantSelection>
}): Promise<Session> {
  return sendJson('POST', '/api/sessions', start)
}

export function updateSession(id: number, input: SessionInput): Promise<Session> {
  return sendJson('PUT', `/api/sessions/${id}`, input)
}

export function finishSession(id: number, addToProgram: number[] = []): Promise<Session> {
  return sendJson('POST', `/api/sessions/${id}/finish`, { addToProgram })
}

export function deleteSession(id: number): Promise<void> {
  return sendJson('DELETE', `/api/sessions/${id}`)
}
