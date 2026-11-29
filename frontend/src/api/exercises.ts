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
}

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
 * With `muscle`, only the exercises that have it as a primary muscle.
 */
export async function fetchExercises(
  page: number,
  size: number,
  signal?: AbortSignal,
  query?: string,
  muscle?: string,
): Promise<Page<Exercise>> {
  const params = new URLSearchParams({ page: String(page), size: String(size), sort: 'name,asc' })
  if (query?.trim()) params.set('q', query.trim())
  if (muscle) params.set('muscle', muscle)
  const response = await fetch(`/api/exercises?${params}`, { signal, credentials: 'include' })
  if (!response.ok) {
    throw new Error(`Failed to load exercises (HTTP ${response.status})`)
  }
  return response.json()
}

/** The primary muscle names that the `muscle` filter accepts, A to Z. */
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

/** A small square version of a Cloudinary image. Other URLs do not change. */
export function thumbnailUrl(url: string, size = 112): string {
  if (!url.startsWith('https://res.cloudinary.com/')) return url
  return url.replace('/image/upload/', `/image/upload/c_fill,w_${size},h_${size},q_auto,f_auto/`)
}
