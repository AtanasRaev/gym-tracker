const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
})

export function formatDate(iso: string): string {
  return dateFormat.format(new Date(iso))
}

export function formatDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso))
}

const DAY_MS = 24 * 60 * 60 * 1000

/** "Today", "Yesterday", "3 days ago", or the date for more than a week ago. */
export function formatDaysAgo(iso: string, now: Date = new Date()): string {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOfDay(now) - startOfDay(new Date(iso))) / DAY_MS)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  return formatDate(iso)
}

/** "5 × 97.5 kg". */
export function formatSet(reps: number, kg: number): string {
  return kg === 0 ? `${reps} × BW` : `${reps} × ${kg} kg`
}

/** A form value to a number: empty text gives null. */
export function toNumber(text: string): number | null {
  const trimmed = text.trim().replace(',', '.')
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

/** A number to a form value: null gives empty text. */
export function toText(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value)
}

let nextKey = 0

/** A key for a list item that is not saved yet, so React keeps its inputs stable. */
export function newKey(): string {
  nextKey += 1
  return `k${nextKey}`
}
