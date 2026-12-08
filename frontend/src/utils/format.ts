export function errorMessage(error: unknown) { return error instanceof Error ? error.message : 'Something went wrong. Please try again.' }
export function formatMoney(cents: number) { return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'TRY' }).format(cents / 100) }
export function formatDay(value: string) { return new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(value)) }
export function formatTime(value: string) { return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value)) }
export function formatRelease(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : date.getFullYear().toString() }
