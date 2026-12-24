import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api, readTokenUser } from './api'

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('api', () => {
  it('adds the API prefix, JSON content type, and bearer token', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ id: 'movie-1' }), { status: 200 }))

    const result = await api<{ id: string }>(
      '/movies',
      { method: 'POST', body: JSON.stringify({ title: 'Example' }) },
      'test-token',
    )

    expect(result).toEqual({ id: 'movie-1' })
    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/movies')
    expect(options?.method).toBe('POST')
    const headers = new Headers(options?.headers)
    expect(headers.get('Content-Type')).toBe('application/json')
    expect(headers.get('Authorization')).toBe('Bearer test-token')
  })

  it('preserves custom headers and omits auth headers when no token is provided', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }))

    await api('/movies', { headers: { 'X-Request-ID': 'request-1' } })

    const [, options] = fetchMock.mock.calls[0]
    const headers = new Headers(options?.headers)
    expect(headers.get('X-Request-ID')).toBe('request-1')
    expect(headers.has('Authorization')).toBe(false)
    expect(headers.has('Content-Type')).toBe(false)
  })

  it('returns undefined for a 204 response', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))

    await expect(api<void>('/bookings/booking-1/redeem', { method: 'POST' }, 'test-token')).resolves.toBeUndefined()
  })

  it('throws ApiError with the server message and status', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'seat is already held' }), { status: 409 }))

    await expect(api('/showtimes/showtime-1/holds', { method: 'POST', body: '{}' }, 'test-token'))
      .rejects.toMatchObject({ name: 'ApiError', message: 'seat is already held', status: 409 })
  })

  it('uses the HTTP status when an error response has no JSON message', async () => {
    fetchMock.mockResolvedValue(new Response('upstream unavailable', { status: 503 }))

    await expect(api('/movies'))
      .rejects.toMatchObject({ name: 'ApiError', message: 'Request failed (503)', status: 503 })
  })

  it('does not parse an error field from a non-object JSON payload', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify('unavailable'), { status: 502 }))

    await expect(api('/movies'))
      .rejects.toMatchObject({ name: 'ApiError', message: 'Request failed (502)', status: 502 })
  })

  it('returns parsed JSON from a successful response', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify([{ id: 'movie-1' }]), { status: 200 }))

    await expect(api<Array<{ id: string }>>('/movies')).resolves.toEqual([{ id: 'movie-1' }])
  })

  it('creates the exported ApiError type for failed requests', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'not found' }), { status: 404 }))

    try {
      await api('/movies/movie-1')
      throw new Error('api() should have rejected the request')
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError)
    }
  })
})

describe('readTokenUser', () => {
  function tokenWithClaims(claims: Record<string, unknown>) {
    const bytes = new TextEncoder().encode(JSON.stringify(claims))
    const binaryPayload = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')
    const payload = btoa(binaryPayload).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
    return `header.${payload}.signature`
  }

  it('reads the user identity and role from token claims', () => {
    const token = tokenWithClaims({ id: 'user-1', name: 'Alex Morgan', email: 'alex@example.com', role: 'admin' })

    expect(readTokenUser(token)).toEqual({
      id: 'user-1',
      name: 'Alex Morgan',
      email: 'alex@example.com',
      role: 'admin',
    })
  })

  it('uses defaults for optional user claims', () => {
    expect(readTokenUser(tokenWithClaims({ id: 'user-2' }))).toEqual({
      id: 'user-2',
      name: 'Moviegoer',
      email: '',
      role: 'user',
    })
  })

  it('decodes Unicode user claims', () => {
    expect(readTokenUser(tokenWithClaims({ id: 'user-3', name: 'Eren Karakuş', email: 'eren@example.com' }))).toEqual({
      id: 'user-3',
      name: 'Eren Karakuş',
      email: 'eren@example.com',
      role: 'user',
    })
  })

  it('uses defaults when optional claims have unexpected types', () => {
    expect(readTokenUser(tokenWithClaims({ id: 'user-4', name: 42, email: null, role: false }))).toEqual({
      id: 'user-4',
      name: 'Moviegoer',
      email: '',
      role: 'user',
    })
  })

  it('rejects token payloads without a string user ID', () => {
    expect(readTokenUser(tokenWithClaims({ name: 'Alex' }))).toBeNull()
    expect(readTokenUser(tokenWithClaims({ id: 12 }))).toBeNull()
  })

  it('returns null for malformed tokens', () => {
    expect(readTokenUser('not-a-token')).toBeNull()
    expect(readTokenUser('header.not-json.signature')).toBeNull()
  })
})
