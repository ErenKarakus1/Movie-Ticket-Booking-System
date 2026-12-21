import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, api } from './api'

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
