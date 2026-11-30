import { getJson, sendJson } from './client'

export interface ProgramSummary {
  id: number
  name: string
  description: string | null
  archived: boolean
  workoutCount: number
  createdAt: string
  updatedAt: string
}

export interface ProgramSet {
  id: number
  position: number
  targetReps: number
  targetKg: number | null
}

export interface ProgramExercise {
  id: number
  exerciseId: number
  exerciseName: string
  position: number
  restSeconds: number | null
  notes: string | null
  sets: ProgramSet[]
  /** Variants B and C of this slot. A session uses A, B, C, A, ... */
  alternates: ProgramExercise[]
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
  restSeconds: number | null
  notes: string | null
  sets: { id?: number; targetReps: number; targetKg: number | null }[]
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
