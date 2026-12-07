/** Date "solo giorno" in formato YYYY-MM-DD, sempre nell'ora locale. */
export function todayISO(): string { return toISO(new Date()) }

export function toISO(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function parseISO(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(s: string, n: number): string {
  const d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d)
}

export function daysUntil(s: string): number {
  return Math.round((parseISO(s).getTime() - parseISO(todayISO()).getTime()) / 86400000)
}

export type Urgency = 'scaduto' | 'oggi' | 'presto' | 'settimana' | 'tranquillo' | 'nessuna'

export function urgency(s: string | null): Urgency {
  if (!s) return 'nessuna'
  const d = daysUntil(s)
  if (d < 0) return 'scaduto'
  if (d === 0) return 'oggi'
  if (d <= 3) return 'presto'
  if (d <= 7) return 'settimana'
  return 'tranquillo'
}

export function expiryLabel(s: string | null): string {
  if (!s) return 'senza data'
  const d = daysUntil(s)
  if (d < -1) return `scaduto da ${-d} giorni`
  if (d === -1) return 'scaduto ieri'
  if (d === 0) return 'scade OGGI'
  if (d === 1) return 'scade domani'
  if (d <= 30) return `tra ${d} giorni`
  return formatDate(s)
}

export function formatDate(s: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  return parseISO(s).toLocaleDateString('it-IT', opts)
}
