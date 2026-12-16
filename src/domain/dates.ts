const pad = (n: number) => String(n).padStart(2, '0')

/** Local calendar day as YYYY-MM-DD. This is the grouping key for diary entries. */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function parseLocalDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(date: string, days: number): string {
  const d = parseLocalDate(date)
  d.setDate(d.getDate() + days)
  return localDate(d)
}

export function dayLabel(date: string, today: string = localDate()): string {
  if (date === today) return 'Today'
  if (date === addDays(today, -1)) return 'Yesterday'
  if (date === addDays(today, 1)) return 'Tomorrow'
  return parseLocalDate(date).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
}

/** "Last eaten 3 days ago · Sat 13 Dec" for a meal's latest diary day; "Not eaten yet" without one. */
export function lastEatenText(lastDate: string | null, today: string = localDate()): string {
  if (!lastDate) return 'Not eaten yet'
  if (lastDate > today) return `Planned for ${dayLabel(lastDate, today).replace('Tomorrow', 'tomorrow')}`
  if (lastDate === today) return 'Last eaten today'
  if (lastDate === addDays(today, -1)) return 'Last eaten yesterday'
  const days = Math.round((parseLocalDate(today).getTime() - parseLocalDate(lastDate).getTime()) / 86_400_000)
  return `Last eaten ${days} days ago · ${dayLabel(lastDate, today)}`
}
