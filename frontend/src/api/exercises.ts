import { sendJson } from './client'

export interface Exercise {
  id: number
  name: string
  category: string | null
  level: string | null
  equipment: string | null
  force: string | null
  mechanic: string | null
  primaryMuscles: string[]
  secondaryMuscles: string[]
  imageUrls: string[]
  instructions: string | null
  /** A custom exercise of the signed-in user. Only that user sees it, and can edit or delete it. */
  custom: boolean
}

/** The body of POST and PUT /api/exercises. Only the name and one primary muscle are required. */
export interface ExerciseInput {
  name: string
  primaryMuscles: string[]
  secondaryMuscles: string[]
  category: string | null
  level: string | null
  equipment: string | null
  force: string | null
  mechanic: string | null
  instructions: string | null
}

/** The values that the backend enums accept, in the order to show them. */
export const EXERCISE_OPTIONS = {
  category: ['STRENGTH', 'CARDIO', 'STRETCHING', 'PLYOMETRICS', 'POWERLIFTING', 'OLYMPIC_WEIGHTLIFTING', 'STRONGMAN'],
  level: ['BEGINNER', 'INTERMEDIATE', 'EXPERT'],
  equipment: [
    'BODY_ONLY',
    'MACHINE',
    'CABLE',
    'BARBELL',
    'DUMBBELL',
    'KETTLEBELLS',
    'BANDS',
    'MEDICINE_BALL',
    'EXERCISE_BALL',
    'FOAM_ROLL',
    'E_Z_CURL_BAR',
    'OTHER',
  ],
  force: ['PUSH', 'PULL', 'STATIC'],
  mechanic: ['COMPOUND', 'ISOLATION'],
} as const

export type ExerciseOptionField = keyof typeof EXERCISE_OPTIONS

/** Shape of Spring Data's PagedModel JSON. */
export interface Page<T> {
  content: T[]
  page: {
    size: number
    number: number
    totalElements: number
    totalPages: number
  }
}

/**
 * One page of the catalog. With `query`, only the exercises whose name contains it.
 * With `muscles.primary` or `muscles.secondary`, only the exercises that have that muscle
 * in that role.
 */
export async function fetchExercises(
  page: number,
  size: number,
  signal?: AbortSignal,
  query?: string,
  muscles?: { primary?: string; secondary?: string },
): Promise<Page<Exercise>> {
  const params = new URLSearchParams({ page: String(page), size: String(size), sort: 'name,asc' })
  if (query?.trim()) params.set('q', query.trim())
  if (muscles?.primary) params.set('primaryMuscle', muscles.primary)
  if (muscles?.secondary) params.set('secondaryMuscle', muscles.secondary)
  const response = await fetch(`/api/exercises?${params}`, { signal, credentials: 'include' })
  if (!response.ok) {
    throw new Error(`Failed to load exercises (HTTP ${response.status})`)
  }
  return response.json()
}

/** The muscle names that the muscle filters accept, A to Z. */
export async function fetchMuscles(signal?: AbortSignal): Promise<string[]> {
  const response = await fetch('/api/exercises/muscles', { signal, credentials: 'include' })
  if (!response.ok) {
    throw new Error(`Failed to load muscle groups (HTTP ${response.status})`)
  }
  return response.json()
}

/** "OLYMPIC_WEIGHTLIFTING" -> "Olympic weightlifting" */
export function formatEnum(value: string): string {
  const text = value.replaceAll('_', ' ').toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/**
 * A smaller version of a Cloudinary image: a square crop by default, or the full image
 * at `size` pixels wide when `square` is false. Other URLs do not change.
 */
export function thumbnailUrl(url: string, size = 112, square = true): string {
  if (!url.startsWith('https://res.cloudinary.com/')) return url
  const transform = square ? `c_fill,w_${size},h_${size}` : `c_limit,w_${size}`
  return url.replace('/image/upload/', `/image/upload/${transform},q_auto,f_auto/`)
}

export function createExercise(input: ExerciseInput): Promise<Exercise> {
  return sendJson('POST', '/api/exercises', input)
}

export function updateExercise(id: number, input: ExerciseInput): Promise<Exercise> {
  return sendJson('PUT', `/api/exercises/${id}`, input)
}

/** Fails with 409 while a program or a logged workout uses the exercise. */
export function deleteExercise(id: number): Promise<void> {
  return sendJson('DELETE', `/api/exercises/${id}`)
}
