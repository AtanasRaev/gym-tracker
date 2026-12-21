import { tabId } from '../live'
import { ApiError, sendWithCsrf, toApiError } from './auth'

/** GET a JSON resource. Throws ApiError with the backend message. */
export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, { credentials: 'include', signal })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new ApiError(0, 'Could not reach the server. Check your connection.')
  }
  if (!response.ok) throw await toApiError(response, 'Could not load the data. Try again.')
  return response.json()
}

/** Sends a write request with a JSON body. Returns the JSON response, or undefined for 204. */
export async function sendJson<T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, keepalive = false): Promise<T> {
  const response = await sendWithCsrf(path, {
    method,
    keepalive,
    headers: { 'X-Live-Tab': tabId, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw await toApiError(response, 'Could not save. Try again.')
  if (response.status === 204) return undefined as T
  return response.json()
}
