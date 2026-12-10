// پخشِ مشترکِ اتاق — یک عنصرِ <audio> برای هر بازیکن، هم‌زمان با سرور.
// سرور می‌گوید کدام فایل، در چه ثانیه‌ای، پخش یا توقف. اینجا فقط همان را اجرا می‌کنیم.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameState, RoomAudioState } from '../types'

const DRIFT_TOLERANCE = 0.4 // ثانیه؛ کمتر از این، دست نمی‌زنیم تا صدا نلرزد

// کدام تصویر تازه‌تر است. سرور زمان می‌دهد؛ با زمانِ برابر، «توقف» برنده است
// تا یک پاسخِ دیررس دکمهٔ میزبان را برنگرداند.
function fresh(next: RoomAudioState, current: RoomAudioState | null) {
  if (!current) return true
  if (next.serverTime !== current.serverTime) return next.serverTime > current.serverTime
  return current.playing || !next.playing
}
const POLL_MS = 250 // زیرِ یک ثانیه هم‌تراز شود؛ درخواست سبک است و فقط صدا را می‌خواند

export function useRoomAudio(state: GameState | null) {
  const ref = useRef<HTMLAudioElement | null>(null)
  const latest = useRef<RoomAudioState | null>(state?.audio ?? null)
  const newest = useRef(0)
  const [polled, setPolled] = useState<RoomAudioState | null>(null)
  const [blocked, setBlocked] = useState(false)

  // تازه‌ترین تصویر از صدا: پیامِ سرور یا پاسخِ پرسشِ کوتاهِ /api/audio.
  const fromState = state?.audio ?? null
  const audio =
    polled && (!fromState || fresh(polled, fromState)) ? polled : fromState

  // وضعیت‌های قدیمی‌تری که دیر می‌رسند نباید صدا را عقب ببرند یا پخش کنند.
  if (audio && fresh(audio, latest.current)) {
    newest.current = audio.serverTime
    latest.current = audio
  }

  const code = state?.code
  const playerId = state?.you.id

  useEffect(() => {
    if (!code || !playerId) {
      setPolled(null)
      return undefined
    }
    let alive = true
    const tick = async () => {
      try {
        const res = await fetch(
          `/api/audio?code=${encodeURIComponent(code)}&playerId=${encodeURIComponent(playerId)}`,
          { cache: 'no-store', credentials: 'same-origin' },
        )
        if (!res.ok) return
        const data = (await res.json()) as { ok?: boolean; audio?: RoomAudioState }
        if (alive && data.ok && data.audio) setPolled(data.audio)
      } catch {
        /* یک بار از دست رفت؛ دورِ بعد جبران می‌شود */
      }
    }
    void tick()
    const id = window.setInterval(() => void tick(), POLL_MS)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [code, playerId])

  const targetSeconds = useCallback(() => {
    const current = latest.current
    if (!current) return 0
    const elapsed = current.playing ? Math.max(0, Date.now() - current.serverTime) : 0
    return Math.max(0, current.position + elapsed) / 1000
  }, [])

  const sync = useCallback(() => {
    const el = ref.current
    const current = latest.current
    if (!el || !current) return
    const seconds = targetSeconds()
    if (el.readyState >= 1) {
      const limit = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : seconds
      if (Math.abs(el.currentTime - seconds) > DRIFT_TOLERANCE) {
        try {
          el.currentTime = Math.min(seconds, limit)
        } catch {
          /* متادیتا هنوز آماده نیست */
        }
      }
    }
    if (current.playing) {
      if (el.paused) {
        el.play()
          .then(() => setBlocked(false))
          .catch(() => setBlocked(true))
      }
    } else if (!el.paused) {
      el.pause()
    }
  }, [targetSeconds])

  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const src = audio?.src ?? ''
    if (el.getAttribute('src') !== src) {
      if (src) {
        el.setAttribute('src', src)
        el.load()
      } else {
        el.removeAttribute('src')
        el.pause()
      }
    }
    if (el.readyState >= 1) {
      sync()
      return undefined
    }
    const onMeta = () => sync()
    el.addEventListener('loadedmetadata', onMeta)
    return () => el.removeEventListener('loadedmetadata', onMeta)
  }, [audio?.src, audio?.playing, audio?.position, audio?.serverTime, sync])

  // هر چند ثانیه یک بار با آخرین وضعیت هم‌تراز می‌شود؛ اگر مرورگر پخش را رد کرد
  // یا یک پیام دیر رسید، همین دوباره درستش می‌کند.
  useEffect(() => {
    const id = window.setInterval(() => sync(), 2500)
    return () => window.clearInterval(id)
  }, [sync])

  // پخشِ خودکار در مرورگر می‌تواند رد شود؛ بازیکن با یک ضربه آن را آزاد می‌کند.
  const resume = useCallback(() => {
    const el = ref.current
    if (!el) return
    el.play()
      .then(() => {
        setBlocked(false)
        sync()
      })
      .catch(() => setBlocked(true))
  }, [sync])

  useEffect(
    () => () => {
      ref.current?.pause()
    },
    [],
  )

  return { ref, blocked, resume, audio }
}
