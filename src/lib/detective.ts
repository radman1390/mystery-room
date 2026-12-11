// کارآگاهِ محلی — اسم و شمارِ پرونده‌ها فقط در همین مرورگر می‌ماند. بدونِ حسابِ کاربری.
const NAME_KEY = 'mystery-room:detective-name'
const STREAK_KEY = 'mystery-room:case-streak'
const CLOSED_KEY = 'mystery-room:cases-closed'

export interface Detective {
  name: string
  streak: number
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* حافظهٔ مرورگر در دسترس نیست */
  }
}

export function loadDetective(): Detective {
  const streak = Number(read(STREAK_KEY) ?? '0')
  return {
    name: (read(NAME_KEY) ?? '').trim().slice(0, 18),
    streak: Number.isFinite(streak) && streak > 0 ? Math.floor(streak) : 0,
  }
}

export function saveDetectiveName(name: string) {
  const clean = name.trim().slice(0, 18)
  if (clean.length < 2) return
  write(NAME_KEY, clean)
}

// هر اتاق فقط یک بار شمرده می‌شود تا رفرش یا برگشت به صفحهٔ امتیازها شمار را بالا نبرد.
export function closeCase(code: string): number {
  let closed: string[] = []
  try {
    const raw = read(CLOSED_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : []
    if (Array.isArray(parsed)) closed = parsed.filter((item): item is string => typeof item === 'string')
  } catch {
    closed = []
  }
  const current = loadDetective().streak
  if (closed.includes(code)) return current
  const next = current + 1
  write(STREAK_KEY, String(next))
  write(CLOSED_KEY, JSON.stringify([...closed.slice(-40), code]))
  return next
}
