import { getJson } from './client'
import type { SessionSummary } from './sessions'

export interface OverviewWorkout {
  id: number
  name: string
  position: number
  exerciseCount: number
  variantSlots?: { id: number; variants: { id: number; exerciseId: number; exerciseName: string }[] }[]
  /** When the user last finished a workout of this day, or null. */
  lastDoneAt: string | null
}

export interface OverviewProgram {
  id: number
  name: string
  /** The days in program order. */
  workouts: OverviewWorkout[]
  /** The day after the last finished day, or the first day. Null when the program has no days. */
  nextWorkoutId: number | null
}

/** The start page: the active program and its next day, the workout in progress and the last workouts. */
export interface Overview {
  activeProgram: OverviewProgram | null
  inProgress: SessionSummary | null
  recentSessions: SessionSummary[]
  /** All programs of the user, archived included. */
  programCount: number
}

export function fetchOverview(signal?: AbortSignal): Promise<Overview> {
  return getJson('/api/overview', signal)
}
