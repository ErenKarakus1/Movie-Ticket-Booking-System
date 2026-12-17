import { ApiError } from '../api'

export function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    const message = error.message.toLowerCase()

    if (error.status === 401) return 'Your session has expired. Please sign in again.'
    if (error.status === 403) return 'You don’t have permission to do that.'
    if (error.status === 429) return 'Too many requests. Please wait a moment and try again.'
    if (message === 'invalid request body') return 'Some information is missing or invalid. Check the form and try again.'
    if (message === 'hold expired or missing') return 'Your seat hold expired. Choose your seats again to continue.'
    if (message === 'movie service unavailable') return 'Movie information is temporarily unavailable. Please try again shortly.'
    if (message === 'seat updates unavailable') return 'Seat information is temporarily unavailable. Please refresh and try again.'
    if (message === 'internal server error' || error.status >= 500) return 'Something went wrong on our end. Please try again shortly.'

    return error.message
  }

  if (error instanceof TypeError) return 'Could not connect to the server. Check your connection and try again.'
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}
export function formatMoney(cents: number) { return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'TRY' }).format(cents / 100) }
export function formatDay(value: string) { return new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(value)) }
export function formatTime(value: string) { return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value)) }
export function formatRelease(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : date.getFullYear().toString() }
