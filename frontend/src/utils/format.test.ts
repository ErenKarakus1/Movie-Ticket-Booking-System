import { describe, expect, it } from 'vitest'
import { ApiError } from '../api'
import { errorMessage } from './format'

describe('errorMessage', () => {
  it.each([
    [new ApiError('invalid bearer token', 401), 'Your session has expired. Please sign in again.'],
    [new ApiError('forbidden', 403), 'You don’t have permission to do that.'],
    [new ApiError('rate limit exceeded', 429), 'Too many requests. Please wait a moment and try again.'],
    [new ApiError('invalid request body', 400), 'Some information is missing or invalid. Check the form and try again.'],
    [new ApiError('hold expired or missing', 404), 'Your seat hold expired. Choose your seats again to continue.'],
    [new ApiError('movie service unavailable', 503), 'Movie information is temporarily unavailable. Please try again shortly.'],
    [new ApiError('seat updates unavailable', 503), 'Seat information is temporarily unavailable. Please refresh and try again.'],
    [new ApiError('internal server error', 500), 'Something went wrong on our end. Please try again shortly.'],
  ])('turns %s into a helpful message', (error, expected) => {
    expect(errorMessage(error)).toBe(expected)
  })

  it('uses the generic server message for other server failures', () => {
    expect(errorMessage(new ApiError('upstream failure', 502))).toBe(
      'Something went wrong on our end. Please try again shortly.',
    )
  })

  it('preserves specific API messages', () => {
    expect(errorMessage(new ApiError('seat is already held', 409))).toBe('seat is already held')
  })

  it('shows a connection hint for network errors', () => {
    expect(errorMessage(new TypeError('Failed to fetch'))).toBe(
      'Could not connect to the server. Check your connection and try again.',
    )
  })

  it('passes through other error messages', () => {
    expect(errorMessage(new Error('Card number is required'))).toBe('Card number is required')
  })

  it('uses a fallback for non-error values', () => {
    expect(errorMessage(null)).toBe('Something went wrong. Please try again.')
  })
})
