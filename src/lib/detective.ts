// ---------------------------------------------------------------------------
//  دفترِ کارآگاه — دادهٔ خصوصیِ هر بازیکن، روی همین مرورگر
//  هر بازیکن (هر تب) کلیدِ خودش را دارد؛ رفرش داده را نگه می‌دارد.
// ---------------------------------------------------------------------------

import { useCallback, useEffect, useState } from 'react'

export type HlColor = 'yellow' | 'red' | 'blue'

export const HL_COLORS: { id: HlColor; label: string; hint: string }[] = [
  { id: 'yellow', label: 'مهم', hint: 'زرد' },
  { id: 'red', label: 'مشکوک', hint: 'قرمز' },
  { id: 'blue', label: 'ساعت', hint: 'آبی' },
]

export interface Highlight {
  id: string
  /** شناسهٔ مدرک (fragment.id) */
  fid: string
  /** شمارهٔ تکهٔ متن: intro = -1، هر بلوک به شمارهٔ خودش، closing = -2 */
  slot: number
  start: number
  end: number
  quote: string
  color: HlColor
  at: number
}

export interface Note {
  id: string
  text: string
  at: number
  /** اگر به یک هایلایت وصل باشد */
  hlId?: string
}

export type RoomId = 'study' | 'hall' | 'garden' | 'salon' | 'kitchen'

export const ROOMS: { id: RoomId; label: string; short: string }[] = [
  { id: 'study', label: 'اتاق کار', short: 'اتاق کار' },
  { id: 'hall', label: 'راهرو', short: 'راهرو' },
  { id: 'garden', label: 'باغ', short: 'باغ' },
  { id: 'salon', label: 'سالن', short: 'سالن' },
  { id: 'kitchen', label: 'آشپزخانه', short: 'آشپزخانه' },
]

export interface MapPin {
  id: string
  room: RoomId
  label: string
}

export interface MapLink {
  id: string
  from: RoomId
  to: RoomId
  time: string
}

export type BoardKind = 'person' | 'clue' | 'time'

export interface BoardCard {
  id: string
  kind: BoardKind
  label: string
  x: number
  y: number
}

export interface BoardLink {
  id: string
  from: string
  to: string
}

export interface TimelineItem {
  id: string
  time: string
  label: string
}

export interface DetectiveData {
  highlights: Highlight[]
  notes: Note[]
  pins: MapPin[]
  links: MapLink[]
  cards: BoardCard[]
  boardLinks: BoardLink[]
  timeline: TimelineItem[]
}

export const TIME_SLOTS = [
  { id: '21:58', label: '۲۱:۵۸', hint: 'چراغ‌ها خاموش شد' },
  { id: '22:05', label: '۲۲:۰۵', hint: 'دقیقه‌های تاریک' },
  { id: '23:20', label: '۲۳:۲۰', hint: 'ساعتِ پیدا شدنِ جسد' },
] as const

export function emptyDetective(): DetectiveData {
  return {
    highlights: [],
    notes: [],
    pins: [],
    links: [],
    cards: [],
    boardLinks: [],
    timeline: [],
  }
}

const storeKey = (code: string, playerId: string) =>
  `mystery-room:detective:v1:${code}:${playerId}`

function plain(value: unknown): DetectiveData {
  const base = emptyDetective()
  if (!value || typeof value !== 'object') return base
  const raw = value as Partial<DetectiveData>
  const list = <T,>(item: unknown): T[] => (Array.isArray(item) ? (item as T[]) : [])
  return {
    highlights: list<Highlight>(raw.highlights).filter(
      (one) => one && typeof one.quote === 'string' && Number.isFinite(one.start),
    ),
    notes: list<Note>(raw.notes).filter((one) => one && typeof one.text === 'string'),
    pins: list<MapPin>(raw.pins).filter((one) => one && one.room),
    links: list<MapLink>(raw.links).filter((one) => one && one.from && one.to),
    cards: list<BoardCard>(raw.cards).filter((one) => one && typeof one.label === 'string'),
    boardLinks: list<BoardLink>(raw.boardLinks).filter((one) => one && one.from && one.to),
    timeline: list<TimelineItem>(raw.timeline).filter((one) => one && one.time),
  }
}

export function loadDetective(code: string, playerId: string): DetectiveData {
  try {
    const raw = localStorage.getItem(storeKey(code, playerId))
    return raw ? plain(JSON.parse(raw)) : emptyDetective()
  } catch {
    return emptyDetective()
  }
}

function saveDetective(code: string, playerId: string, data: DetectiveData) {
  try {
    localStorage.setItem(storeKey(code, playerId), JSON.stringify(data))
  } catch {
    /* حافظهٔ مرورگر پر یا بسته است */
  }
}

export function newId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `${prefix}-${random}`
}

export function useDetective(code: string, playerId: string) {
  const key = `${code}:${playerId}`
  const [data, setData] = useState<DetectiveData>(() => loadDetective(code, playerId))

  // بازیکن عوض شود (رفرش یا ورودِ دوباره) → همان دادهٔ او
  useEffect(() => {
    setData(loadDetective(code, playerId))
  }, [code, playerId])

  const update = useCallback(
    (change: (current: DetectiveData) => DetectiveData) => {
      setData((previous) => {
        const next = change(previous)
        saveDetective(code, playerId, next)
        return next
      })
    },
    [code, playerId],
  )

  // دو تبِ همین مرورگر با دو بازیکنِ جدا هر کدام کلیدِ خودشان را دارند؛
  // رویدادِ storage بیشتر برای اطمینان است و دادهٔ تبِ دیگر را نمی‌آورد.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === storeKey(code, playerId)) setData(loadDetective(code, playerId))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [code, playerId])

  return { data, update, key }
}

/** متن را به تکه‌های ساده و هایلایت‌شده می‌شکند. */
export function splitHighlights(
  text: string,
  highlights: Highlight[],
): { text: string; hl?: Highlight }[] {
  const list = [...highlights].sort((a, b) => a.start - b.start || a.end - b.end)
  const out: { text: string; hl?: Highlight }[] = []
  let cursor = 0
  for (const hl of list) {
    const start = Math.max(0, Math.min(hl.start, text.length))
    const end = Math.max(start, Math.min(hl.end, text.length))
    if (end <= cursor || end === start) continue
    if (start > cursor) out.push({ text: text.slice(cursor, start) })
    out.push({ text: text.slice(start, end), hl })
    cursor = end
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor) })
  return out.length > 0 ? out : [{ text }]
}
