export type Movie = {
  id: string
  title: string
  description: string
  duration_minutes: number
  release_date: string
  created_at: string
}

export type Showtime = {
  id: string
  movie_id: string
  auditorium_id: string
  starts_at: string
  ends_at: string
  price_cents: number
  created_at: string
}

export type Seat = {
  id: string
  auditorium_id: string
  row_label: string
  seat_number: number
  created_at: string
  status: 'available' | 'held' | 'booked' | string
}

export type Hold = {
  hold_id: string
  showtime_id: string
  seat_ids: string[]
  expires_at: string
}

export type Booking = {
  id: string
  showtime_id: string
  status: 'not_checked' | 'checked' | string
  created_at: string
  seats: { seat_id: string; price_cents: number }[]
}

export type User = { id: string; name: string; email: string; role: string }

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function api<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)

  const response = await fetch(`/api${path}`, { ...options, headers })
  if (response.status === 204) return undefined as T

  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = typeof payload === 'object' && payload !== null && 'error' in payload
      ? String(payload.error)
      : `Request failed (${response.status})`
    throw new ApiError(message, response.status)
  }
  return payload as T
}

export function readTokenUser(token: string): User | null {
  try {
    const encoded = token.split('.')[1]
    const binaryPayload = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))
    const payloadBytes = Uint8Array.from(binaryPayload, (character) => character.charCodeAt(0))
    const claims = JSON.parse(new TextDecoder().decode(payloadBytes)) as Record<string, unknown>
    if (typeof claims.id !== 'string') return null
    return {
      id: claims.id,
      name: typeof claims.name === 'string' ? claims.name : 'Moviegoer',
      email: typeof claims.email === 'string' ? claims.email : '',
      role: typeof claims.role === 'string' ? claims.role : 'user',
    }
  } catch {
    return null
  }
}
