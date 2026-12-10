// کلاینتِ به‌روزرسانیِ زنده — اقتباس از freebuff-realtime/browser.js.
// بلیتِ یک‌بارمصرف از همان‌مبدأ گرفته می‌شود و دوباره‌ی اتصال خودکار است.

export interface RealtimeConnection {
  close: () => void
}

interface Options {
  room: string
  onMessage: (message: { type: string; [key: string]: unknown }) => void
  onStatus: (status: 'connecting' | 'connected' | 'disconnected' | 'unauthorized' | 'closed') => void
  ticketUrl?: string
  ticketBody?: Record<string, unknown>
}

export function connectRealtime({
  room,
  onMessage,
  onStatus,
  ticketUrl = '/api/realtime/ticket',
  ticketBody,
}: Options): RealtimeConnection {
  const endpoint = new URL(ticketUrl, window.location.href)
  if (endpoint.origin !== window.location.origin) {
    throw new Error('realtime ticket endpoint must be same-origin')
  }

  let socket: WebSocket | undefined
  let retryTimer: number | undefined
  let renewal: number | undefined
  let pending: AbortController | undefined
  let stopped = false
  let retry = 0

  const retire = (connection?: WebSocket) => {
    window.clearTimeout(renewal)
    renewal = undefined
    if (!connection) return
    connection.onmessage = null
    connection.onclose = null
    connection.onerror = null
    if (socket === connection) socket = undefined
    try {
      connection.close(1000, 'renewal')
    } catch {
      /* already closed */
    }
  }

  const schedule = () => {
    window.clearTimeout(retryTimer)
    if (stopped) return
    const base = Math.min(30_000, 700 * 2 ** Math.min(retry++, 6))
    retryTimer = window.setTimeout(() => {
      retryTimer = undefined
      void open()
    }, base * (0.6 + Math.random() * 0.6))
  }

  async function open() {
    if (stopped || pending) return
    onStatus('connecting')
    const controller = new AbortController()
    pending = controller
    const timeout = window.setTimeout(() => controller.abort(), 20_000)
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room, ...ticketBody }),
        signal: controller.signal,
      })
      if (stopped) return
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        stopped = true
        onStatus('unauthorized')
        return
      }
      if (!response.ok) throw new Error('ticket failed')
      const ticket = (await response.json()) as { websocketUrl?: string }
      if (stopped || !ticket.websocketUrl) return

      const connection = new WebSocket(ticket.websocketUrl)
      socket = connection
      connection.onmessage = ({ data }) => {
        if (stopped || socket !== connection) return
        let message: { type?: string; expiresInMs?: number }
        try {
          message = JSON.parse(String(data))
        } catch {
          return
        }
        if (message.type === 'ready') {
          retry = 0
          window.clearTimeout(renewal)
          const lifetime = Number.isFinite(message.expiresInMs)
            ? Math.max(1_000, Math.min(300_000, Number(message.expiresInMs)))
            : 300_000
          renewal = window.setTimeout(() => {
            if (stopped || socket !== connection) return
            retire(connection)
            void open()
          }, Math.max(250, lifetime - 750 - Math.random() * 500))
          onStatus('connected')
        }
        onMessage(message as { type: string })
      }
      connection.onclose = () => {
        if (stopped || socket !== connection) return
        retire(connection)
        onStatus('disconnected')
        schedule()
      }
      connection.onerror = () => {
        if (stopped || socket !== connection) return
        retire(connection)
        onStatus('disconnected')
        schedule()
      }
    } catch {
      if (!stopped) {
        onStatus('disconnected')
        schedule()
      }
    } finally {
      window.clearTimeout(timeout)
      if (pending === controller) pending = undefined
    }
  }

  void open()

  return {
    close() {
      stopped = true
      window.clearTimeout(retryTimer)
      pending?.abort()
      retire(socket)
      onStatus('closed')
    },
  }
}

export const realtimeSupported = typeof window !== 'undefined' && 'WebSocket' in window
