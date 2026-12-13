// ---------------------------------------------------------------------------
//  اتصالِ کلاینت به سرور — روی HTTP (اقدام‌ها) و WebSocket (به‌روزرسانیِ زنده)
//  رابطِ بیرونی همان قبلی است: socket.on / socket.emit / emitAck
// ---------------------------------------------------------------------------

import type { Ack, GameState } from '../types'
import { connectRealtime, type RealtimeConnection } from './realtime'

const SESSION_KEY = 'mystery-room:session'
const ROOM_KEY = 'mystery-room:last-room'
const TOKEN_KEY = 'mystery-room:token'
const GUEST_KEY = 'mystery-room:guest'
// پشتیبانِ اتصالِ زنده است، نه مسیرِ اصلی: با اتصالِ زنده هر ۲۰ ثانیه و بدونِ آن
// هر ۳ ثانیه. قبلاً ۱۲ ثانیه بود و وقتی سوکت قطع می‌شد پیام‌ها همان‌قدر دیر می‌رسیدند.
const POLL_TICK_MS = 1_000
const POLL_LIVE_MS = 20_000
const POLL_FALLBACK_MS = 3_000
const OFFLINE_TEXT = 'ارتباط با سرور برقرار نشد. یک بار دیگر تلاش کنید.'

type Listener = (payload: any) => void
type RpcResponse = Ack & { state?: GameState }

export interface StoredSession {
  code: string
  playerId: string
}

class GameSocket {
  connected = false
  live = false
  liveSeen = false

  private listeners = new Map<string, Set<Listener>>()
  private session: StoredSession | null = null
  private rt: RealtimeConnection | null = null
  private rtRoom: string | null = null
  private pollTimer: number | undefined
  private refreshTimer: number | undefined
  private refreshing = false
  private probing = false
  private started = false
  private lastRefreshAt = 0

  start() {
    if (this.started) return
    this.started = true
    this.session = loadSession()

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return
      void this.probe()
      if (this.session) {
        this.ensureRealtime()
        this.refresh()
      }
    })
    window.addEventListener('online', () => {
      void this.probe()
      if (this.session) this.ensureRealtime()
    })

    void this.probe()
  }

  on(event: string, listener: Listener) {
    const set = this.listeners.get(event) ?? new Set<Listener>()
    set.add(listener)
    this.listeners.set(event, set)
  }

  off(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener)
  }

  private dispatch(event: string, payload?: unknown) {
    for (const listener of this.listeners.get(event) ?? []) {
      try {
        listener(payload)
      } catch {
        /* a broken listener must not break the transport */
      }
    }
  }

  private setConnected(value: boolean) {
    if (this.connected === value) return
    this.connected = value
    this.dispatch(value ? 'connect' : 'disconnect')
  }

  private setLive(value: boolean) {
    if (this.live === value) return
    this.live = value
    if (value) this.liveSeen = true
    this.dispatch(value ? 'live' : 'live-lost')
  }

  async probe() {
    if (this.probing) return
    this.probing = true
    try {
      const controller = new AbortController()
      const timer = window.setTimeout(() => controller.abort(), 9_000)
      const response = await fetch('/api/health', {
        cache: 'no-store',
        credentials: 'same-origin',
        signal: controller.signal,
      })
      window.clearTimeout(timer)
      this.setConnected(response.ok)
      if (response.ok && this.session) {
        this.startPolling()
        this.ensureRealtime()
        this.refresh()
      }
    } catch {
      this.setConnected(false)
      window.setTimeout(() => void this.probe(), 4_000)
    } finally {
      this.probing = false
    }
  }

  private adopt(session: StoredSession) {
    this.session = session
    saveSession(session)
    saveLastRoom(session.code)
    this.startPolling()
    this.ensureRealtime()
  }

  private async rpcAs(session: StoredSession | null, event: string, payload?: unknown): Promise<RpcResponse> {
    try {
      const response = await fetch('/api/rpc', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event, payload, session, auth: authNow() }),
      })
      if (!response.ok && response.status >= 500) {
        this.setConnected(false)
        return { ok: false, error: OFFLINE_TEXT }
      }
      const data = (await response.json()) as RpcResponse
      this.setConnected(true)
      if (data.ok) {
        if (data.code && data.playerId) this.adopt({ code: data.code, playerId: data.playerId })
        if (data.state) this.dispatch('state', data.state)
      }
      return data
    } catch {
      this.setConnected(false)
      return { ok: false, error: OFFLINE_TEXT }
    }
  }

  rpc(event: string, payload?: unknown) {
    return this.rpcAs(this.session, event, payload)
  }

  emit(event: string, payload?: unknown) {
    if (event === 'room:leave') {
      const session = this.session
      this.session = null
      clearSession()
      this.closeRealtime()
      this.stopPolling()
      if (session) void this.rpcAs(session, 'room:leave')
      return
    }
    void this.rpcAs(this.session, event, payload)
  }

  refresh() {
    if (!this.session || this.refreshing) return
    const { code, playerId } = this.session
    this.refreshing = true
    void (async () => {
      try {
        const response = await fetch(
          `/api/state?code=${encodeURIComponent(code)}&playerId=${encodeURIComponent(playerId)}`,
          { cache: 'no-store', credentials: 'same-origin' },
        )
        if (response.status === 404) {
          this.expire()
          return
        }
        if (!response.ok) {
          this.setConnected(false)
          return
        }
        const data = (await response.json()) as { ok: boolean; state?: GameState }
        this.lastRefreshAt = Date.now()
        this.setConnected(true)
        if (data.ok && data.state) this.dispatch('state', data.state)
      } catch {
        this.setConnected(false)
      } finally {
        this.refreshing = false
      }
    })()
  }

  private scheduleRefresh(delay = 200) {
    window.clearTimeout(this.refreshTimer)
    this.refreshTimer = window.setTimeout(() => this.refresh(), delay)
  }

  private ensureRealtime() {
    if (!this.session) return
    if (this.rt && this.rtRoom === this.session.code) return
    this.rt?.close()
    const code = this.session.code
    const playerId = this.session.playerId
    this.rtRoom = code
    this.rt = connectRealtime({
      room: code,
      ticketBody: { code, playerId },
      onStatus: (status) => {
        if (status === 'connected') {
          this.setLive(true)
          this.refresh()
          return
        }
        if (status === 'unauthorized') {
          this.setLive(false)
          return
        }
        if (status === 'disconnected' || status === 'closed') this.setLive(false)
      },
      onMessage: (message) => {
        // پیامِ عمومی با خودِ سوکت می‌آید؛ خواندنِ دوبارهٔ وضعیت لازم نیست.
        const data = (message as { data?: { message?: unknown } }).data
        const event = (message as { event?: string }).event
        if (message.type === 'broadcast' && event === 'chat' && data?.message) {
          this.dispatch('chat', data.message)
          return
        }
        // سیگنالینگِ صدای زنده هم روی همین سوکت می‌آید؛ برای همین وضعیت را
        // دوباره نمی‌خوانیم.
        const signal = (message as { data?: { signal?: unknown } }).data?.signal
        if (message.type === 'broadcast' && event === 'voice' && signal) {
          this.dispatch('voice', signal)
          return
        }
        if (message.type === 'ready' || message.type === 'changed' || message.type === 'broadcast') {
          this.refresh()
        }
      },
    })
  }

  private closeRealtime() {
    this.rt?.close()
    this.rt = null
    this.rtRoom = null
    this.setLive(false)
  }

  private startPolling() {
    if (this.pollTimer) return
    this.pollTimer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      const wait = this.live ? POLL_LIVE_MS : POLL_FALLBACK_MS
      if (Date.now() - this.lastRefreshAt >= wait) this.refresh()
    }, POLL_TICK_MS)
  }

  private stopPolling() {
    window.clearInterval(this.pollTimer)
    this.pollTimer = undefined
  }

  private expire() {
    this.session = null
    clearSession()
    this.closeRealtime()
    this.stopPolling()
    this.setConnected(true)
    this.dispatch('expired')
  }
}

export const socket = new GameSocket()

export function emitAck<T = Ack>(event: string, payload?: unknown): Promise<T> {
  return socket.rpc(event, payload) as unknown as Promise<T>
}

/** توکنِ حساب و شناسهٔ مهمان؛ همراهِ هر درخواست می‌رود. */
export function authNow(): { token: string; guestId: string } {
  return { token: loadToken(), guestId: guestIdNow() }
}

export function loadToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveToken(token: string) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* حافظهٔ مرورگر در دسترس نیست */
  }
}

/** شناسهٔ مهمان، یک بار ساخته و روی همین مرورگر می‌ماند. */
export function guestIdNow(): string {
  try {
    const saved = localStorage.getItem(GUEST_KEY)
    if (saved && /^[A-Za-z0-9-]{6,64}$/.test(saved)) return saved
    const made =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `g-${Math.random().toString(36).slice(2, 12)}`
    localStorage.setItem(GUEST_KEY, made)
    return made
  } catch {
    return ''
  }
}

export function loadSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as StoredSession) : null
  } catch {
    return null
  }
}

export function saveSession(session: StoredSession) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    /* حافظهٔ مرورگر در دسترس نیست */
  }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY)
  } catch {
    /* بی‌اهمیت */
  }
}

function saveLastRoom(code: string) {
  try {
    sessionStorage.setItem(ROOM_KEY, code)
  } catch {
    /* بی‌اهمیت */
  }
}

/** کدِ آخرین اتاق را پاک می‌کند؛ بعد از «خروج» دیگر کدی در فرم نمی‌ماند. */
export function clearLastRoom() {
  try {
    sessionStorage.removeItem(ROOM_KEY)
  } catch {
    /* بی‌اهمیت */
  }
}

export function loadLastCode(): string {
  try {
    return sessionStorage.getItem(ROOM_KEY) ?? ''
  } catch {
    return ''
  }
}
