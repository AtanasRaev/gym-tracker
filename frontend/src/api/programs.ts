import { getJson, sendJson } from './client'
import type { ExerciseSetting } from './settings'

export interface ProgramSummary {
  id: number
  name: string
  description: string | null
  archived: boolean
  /** The program that the home page uses for the next training day. One at most. */
  active: boolean
  workoutCount: number
  createdAt: string
  updatedAt: string
}

export interface ProgramSet {
  id: number
  position: number
  dropSet: boolean
  targetReps: number | null
  targetKg: number | null
}

export interface ProgramExercise {
  id: number
  exerciseId: number
  exerciseName: string
  position: number
  supersetNext: boolean
  restSeconds: number | null
  notes: string | null
  sets: ProgramSet[]
  /** Variants B and C of this slot. A session uses A, B, C, A, ... */
  alternates: ProgramExercise[]
  /** The machine settings of the user for this exercise. The same in every program and session. */
  settings: ExerciseSetting[]
}

export interface ProgramWorkout {
  id: number
  name: string
  position: number
  exercises: ProgramExercise[]
}

export interface Program {
  id: number
  name: string
  description: string | null
  archived: boolean
  active: boolean
  createdAt: string
  updatedAt: string
  workouts: ProgramWorkout[]
}

/**
 * The full program to save. An item with an `id` updates that item, an item without one is new,
 * and the backend deletes the items that are not in the request. The list order sets the positions.
 */
export interface ProgramInput {
  name: string
  description: string | null
  archived: boolean
  workouts: {
    id?: number
    name: string
    exercises: (ProgramExerciseInput & { alternates: ProgramExerciseInput[] })[]
  }[]
}

export interface ProgramExerciseInput {
  id?: number
  exerciseId: number
  supersetNext: boolean
  restSeconds: number | null
  notes: string | null
  sets: { id?: number; dropSet: boolean; targetReps: number | null; targetKg: number | null }[]
}

export function fetchPrograms(signal?: AbortSignal): Promise<ProgramSummary[]> {
  return getJson('/api/programs', signal)
}

export function fetchProgram(id: number, signal?: AbortSignal): Promise<Program> {
  return getJson(`/api/programs/${id}`, signal)
}

export function createProgram(input: ProgramInput): Promise<Program> {
  return sendJson('POST', '/api/programs', input)
}

export function updateProgram(id: number, input: ProgramInput): Promise<Program> {
  return sendJson('PUT', `/api/programs/${id}`, input)
}

export function deleteProgram(id: number): Promise<void> {
  return sendJson('DELETE', `/api/programs/${id}`)
}

/** Makes the program the active program. The program that was active before is no longer active. */
export function activateProgram(id: number): Promise<Program> {
  return sendJson('PUT', `/api/programs/${id}/active`)
}

/** The program is no longer active. */
export function deactivateProgram(id: number): Promise<Program> {
  return sendJson('DELETE', `/api/programs/${id}/active`)
}
