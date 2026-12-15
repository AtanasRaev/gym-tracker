import { getJson, sendJson } from './client'
import type { ExerciseSettingInput } from './settings'

export type TrainingKind = 'PROGRAM' | 'WORKOUT' | 'SESSION' | 'SETTINGS' | 'SETS'

export const trainingKindLabels: Record<TrainingKind, string> = {
  PROGRAM: 'Training program',
  WORKOUT: 'Planned workout',
  SESSION: 'Logged workout',
  SETTINGS: 'Exercise settings',
  SETS: 'Exercise sets',
}

export type SharedSet = {
  id: number
  targetReps: number | null
  reps: number | null
  kg: number | null
  dropSet: boolean
  completed: boolean
}

export type SharedExercise = {
  id: number
  exerciseId: number
  restSeconds: number | null
  notes: string | null
  supersetNext: boolean
  sets: SharedSet[]
  alternates: SharedExercise[]
}

export type SharedWorkout = { id: number; name: string; exercises: SharedExercise[] }

export type TrainingSnapshot = {
  name: string
  description: string | null
  workouts: SharedWorkout[]
  exercises: Record<number, { name: string; settings: ExerciseSettingInput[] }>
}

export type SharedTrainingSummary = {
  id: string
  kind: TrainingKind
  name: string
  author: string
  createdAt: string
  suggestionCount: number
}

export type SharedTraining = Omit<SharedTrainingSummary, 'name' | 'suggestionCount'> & { content: TrainingSnapshot }

export type ShareTrainingInput = {
  kind: TrainingKind
  sourceId: number
  workoutId?: number
  exerciseEntryId?: number
  includeSettings: boolean
}

export type TrainingCopy = { programId: number | null; sessionId: number | null }

export type TrainingChangeField =
  | 'TITLE' | 'DETAILS' | 'WORKOUT_NAME' | 'REST' | 'EXERCISE_NOTES' | 'SUPERSET'
  | 'SET' | 'ADD_SET' | 'REMOVE_SET' | 'SETTING' | 'REMOVE_SETTING'
  | 'ADD_WORKOUT' | 'REMOVE_WORKOUT' | 'ADD_EXERCISE' | 'REMOVE_EXERCISE'

export type TrainingChange = {
  field: TrainingChangeField
  workoutId?: number
  exerciseEntryId?: number
  exerciseId?: number
  setId?: number
  text?: string
  restSeconds?: number | null
  supersetNext?: boolean
  set?: { reps: number | null; kg: number | null; dropSet: boolean }
  setting?: ExerciseSettingInput
}

export type TeamSuggestion = {
  id: string
  author: string
  createdAt: string
  subject: string
  before: string
  after: string
  reason: string | null
  applied: boolean
}

export type SuggestionReview = { before: string; after: string; token: string; copy: TrainingCopy | null }

export function fetchSharedTraining(teamId: string, signal?: AbortSignal) {
  return getJson<SharedTrainingSummary[]>(`/api/teams/${teamId}/training`, signal)
}

export function fetchTrainingItem(teamId: string, trainingId: string, signal?: AbortSignal) {
  return getJson<SharedTraining>(`/api/teams/${teamId}/training/${trainingId}`, signal)
}

export function shareTraining(teamId: string, input: ShareTrainingInput) {
  return sendJson<SharedTraining>('POST', `/api/teams/${teamId}/training`, input)
}

export function copyTraining(teamId: string, trainingId: string, includeSettings: boolean) {
  return sendJson<TrainingCopy>('POST', `/api/teams/${teamId}/training/${trainingId}/copy`, { includeSettings })
}

export function fetchTrainingSuggestions(teamId: string, trainingId: string, signal?: AbortSignal) {
  return getJson<TeamSuggestion[]>(`/api/teams/${teamId}/training/${trainingId}/suggestions`, signal)
}

export function suggestTrainingChange(teamId: string, trainingId: string, change: TrainingChange, reason: string) {
  return sendJson<TeamSuggestion>('POST', `/api/teams/${teamId}/training/${trainingId}/suggestions`, { change, reason })
}

export function reviewTrainingSuggestion(teamId: string, trainingId: string, suggestionId: string) {
  return getJson<SuggestionReview>(`/api/teams/${teamId}/training/${trainingId}/suggestions/${suggestionId}/review`)
}

export function applyTrainingSuggestion(teamId: string, trainingId: string, suggestionId: string, token: string) {
  return sendJson<void>('POST', `/api/teams/${teamId}/training/${trainingId}/suggestions/${suggestionId}/apply`, { token })
}
