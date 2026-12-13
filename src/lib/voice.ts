// ---------------------------------------------------------------------------
//  صدای زندهٔ بازیکن‌ها — WebRTC مستقیم بین بازیکن‌ها
//  سیگنالینگ روی همان سوکتِ اتاق می‌رود (HTTP → realtime)، خودِ صدا بین
//  مرورگرهاست. تک‌کانال، حدودِ ۲۴ کیلوبیت، و میکروفون پیش‌فرض خاموش.
// ---------------------------------------------------------------------------

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GameState, VoiceReason, VoiceSignal } from '../types'
import { emitAck, socket } from './socket'

/** پشتیبانِ همیشگی: STUNِ فعلی + یک TURNِ عمومی (Open Relay). */
const FALLBACK_ICE: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
  {
    urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443'],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  },
]

/**
 * فهرستِ ICE: اول از متغیرهای محیطیِ بیلد (VITE_TURN_URL/USER/PASS)،
 * بعد از /api/ice روی سرور، و اگر هیچ‌کدام نبود همان پشتیبان.
 * این‌طوری می‌شود TURNِ کلادفلر را بی‌دردسر گذاشت.
 */
function envIceServers(): RTCIceServer[] {
  const env = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {}) as Record<
    string,
    string | undefined
  >
  const url = String(env.VITE_TURN_URL ?? '').trim()
  if (!url) return []
  const urls = url
    .split(',')
    .map((one) => one.trim())
    .filter(Boolean)
  if (urls.length === 0) return []
  const username = String(env.VITE_TURN_USER ?? '').trim()
  const credential = String(env.VITE_TURN_PASS ?? '').trim()
  return [username && credential ? { urls, username, credential } : { urls }]
}

let icePromise: Promise<RTCIceServer[]> | null = null

function loadIceServers(): Promise<RTCIceServer[]> {
  if (icePromise) return icePromise
  icePromise = (async () => {
    const fromEnv = envIceServers()
    if (fromEnv.length > 0) {
      console.log('[voice] ICE از متغیرهای محیطی', fromEnv.length)
      return [...fromEnv, ...FALLBACK_ICE.filter((one) => one.urls !== undefined)]
    }
    try {
      const response = await fetch('/api/ice', { cache: 'no-store', credentials: 'same-origin' })
      if (response.ok) {
        const body = (await response.json()) as { iceServers?: RTCIceServer[] }
        if (Array.isArray(body.iceServers) && body.iceServers.length > 0) {
          console.log('[voice] ICE از سرور', body.iceServers.length)
          return [
            ...body.iceServers,
            ...FALLBACK_ICE.filter((one) => String(one.urls).includes('stun')),
          ]
        }
      }
    } catch {
      console.warn('[voice] /api/ice جواب نداد؛ از پشتیبان استفاده می‌شود.')
    }
    console.log('[voice] ICE از پشتیبان (شاملِ TURNِ عمومی)')
    return FALLBACK_ICE
  })()
  return icePromise
}

/** سقفِ بیت‌ریتِ هر رشتهٔ صدا: سبک برای اینترنتِ ضعیف. */
const MAX_BITRATE = 24_000
/** آستانهٔ «الان حرف می‌زند» از حجمِ واقعیِ صدا. */
const SPEAK_THRESHOLD = 0.015
const SPEAK_HOLD_MS = 380

export type PeerStatus = 'connecting' | 'live' | 'failed'

/** گزارشِ کوتاهِ هر اتصال، برای پنلِ «مشکل صدا؟». */
export interface VoiceDiag {
  id: string
  name: string
  mic: boolean
  connection: RTCPeerConnectionState | 'closed'
  ice: RTCIceConnectionState | 'closed'
  /** نوعِ مسیر: host / srflx / relay / نامعلوم */
  path: string
  speaking: boolean
  error: string
}

export interface PeerVoice {
  id: string
  name: string
  status: PeerStatus
  speaking: boolean
  level: number
  path: string
  error: string
  retry: () => void
}

export interface VoiceApi {
  mic: boolean
  deaf: boolean
  silent: boolean
  speaking: boolean
  supported: boolean
  peers: PeerVoice[]
  toggleMic: () => void
  toggleDeaf: () => void
  toggleSilent: () => void
  /** میزبان میکروفونِ من را بسته است */
  hostMuted: boolean
  hostMuteReason: string
  /** درخواستِ سکوتِ باز برای من */
  request: { reason: VoiceReason; at: number } | null
  /** نوبتِ صدا با من است */
  turn: boolean
  /** میزبان همه را ساکت کرده است */
  ghost: boolean
  turnName: string
  unmuteQueue: { playerId: string; name: string; at: number }[]
  /** من درخواستِ باز کردن فرستاده‌ام و هنوز جوابی نگرفته‌ام */
  askedUnmute: boolean
  isHost: boolean
  askQuiet: (to: string, reason: VoiceReason) => void
  replyQuiet: (accept: boolean) => void
  hostMute: (playerId: string, reason: VoiceReason) => void
  hostUnmute: (playerId: string) => void
  askUnmute: () => void
  setGhost: (on: boolean) => void
  giveTurn: (playerId: string | null) => void
  /** مرورگر پخشِ خودکار را نپذیرفت؛ با یک ضربه روشن می‌شود */
  needsPlayback: boolean
  /** با ضربهٔ کاربر، پخشِ صدا را دوباره امتحان می‌کند */
  enablePlayback: () => void
  /** گزارشِ هر بازیکن برای پنلِ عیب‌یابی */
  diagnostics: VoiceDiag[]
  /** آخرین خطای صدا، برای نشان دادن در پنل */
  lastError: string
}

interface Entry {
  pc: RTCPeerConnection
  audio: HTMLAudioElement
  sender: RTCRtpSender | null
  analyser: AnalyserNode | null
  level: number
  speakingUntil: number
  offered: boolean
  warned: boolean
  pendingIce: RTCIceCandidateInit[]
  remoteSet: boolean
  restartTimer: number
  /** مسیرِ انتخاب‌شده: host / srflx / relay */
  path: string
  /** آخرین خطای همین اتصال */
  error: string
  /** آیا یک بار restartIce زده‌ایم */
  iceRestarted: boolean
}

const noop = () => undefined

/** نوعِ مسیرِ واقعیِ صدا را از آمارِ مرورگر می‌خواند. */
async function readPath(pc: RTCPeerConnection): Promise<string> {
  try {
    const stats = await pc.getStats()
    let pairId = ''
    stats.forEach((report) => {
      if (report.type === 'candidate-pair' && (report.selected || report.nominated) && report.state === 'succeeded') {
        pairId = report.localCandidateId ?? ''
      }
    })
    let path = ''
    if (pairId) {
      stats.forEach((report) => {
        if (report.type === 'local-candidate' && report.id === pairId) path = report.candidateType ?? ''
      })
    }
    if (!path) {
      stats.forEach((report) => {
        if (report.type === 'local-candidate' && !path) path = report.candidateType ?? ''
      })
    }
    return path || 'نامعلوم'
  } catch {
    return 'نامعلوم'
  }
}

export function useVoice(state: GameState | null, toast: (message: string) => void): VoiceApi {
  const selfId = state?.you.id ?? null
  const others = useMemo(
    () => (state ? state.players.filter((p) => p.id !== state.you.id) : []),
    [state],
  )
  const othersKey = others.map((p) => p.id).join(',')

  // کنترل‌های میزبان از وضعیتِ سرور می‌آید؛ صدا خودش جای دیگری می‌رود.
  const me = useMemo(
    () => (state ? state.players.find((p) => p.id === state.you.id) ?? null : null),
    [state],
  )
  const control = state?.voiceControl
  const isHost = Boolean(state?.you.isHost)
  const hostMuted = Boolean(me?.voice.hostMuted)
  const hostMuteReason = me?.voice.hostMuteReason ?? ''
  const request = me?.voice.request ?? null
  const turn = Boolean(me?.voice.turn)
  const ghost = Boolean(control?.ghost)
  const turnName = control?.turnName ?? ''
  const unmuteQueue = control?.unmute ?? []
  const askedUnmute = Boolean(me && unmuteQueue.some((one) => one.playerId === me.id))
  // «قطعِ همه» میزبان را شامل نمی‌شود؛ او باید بتواند نوبت بدهد.
  const lockedByHost = !isHost && (hostMuted || (ghost && !turn))

  const supported =
    typeof window !== 'undefined' &&
    typeof window.RTCPeerConnection === 'function' &&
    Boolean(navigator.mediaDevices?.getUserMedia)

  const [mic, setMic] = useState(false)
  const [deaf, setDeaf] = useState(false)
  const [silent, setSilent] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [peerRows, setPeerRows] = useState<
    { id: string; status: PeerStatus; speaking: boolean; level: number; path: string; error: string }[]
  >([])
  // مرورگر پخشِ خودکار را نپذیرفت؟ با یک ضربه روشن می‌شود.
  const [needsPlayback, setNeedsPlayback] = useState(false)
  const [lastError, setLastError] = useState('')
  const [iceReady, setIceReady] = useState(false)
  const iceConfig = useRef<RTCIceServer[]>(FALLBACK_ICE)

  const entries = useRef(new Map<string, Entry>())
  const micStream = useRef<MediaStream | null>(null)
  const micTrack = useRef<MediaStreamTrack | null>(null)
  const silentStream = useRef<MediaStream | null>(null)
  const ctx = useRef<AudioContext | null>(null)
  const localAnalyser = useRef<AnalyserNode | null>(null)
  const muted = useRef({ deaf: false, silent: false })
  const names = useRef(new Map<string, string>())
  const recoverRef = useRef<(id: string) => void>(noop)
  const toastRef = useRef(toast)
  toastRef.current = toast

  const say = useCallback((text: string) => toastRef.current(text), [])

  // ---------------------------------------------------------------- ابزارها

  const audioContext = () => {
    if (!ctx.current) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      ctx.current = new Ctor()
    }
    if (ctx.current.state === 'suspended') void ctx.current.resume()
    return ctx.current
  }

  // یک رشتهٔ بی‌صدا: اتصال از همان اول برقرار است و میکروفون فقط وقتی
  // بازیکن بخواهد جای این رشته می‌نشیند (بدونِ مذاکرهٔ دوباره).
  const quietTrack = () => {
    if (silentStream.current) return silentStream.current
    const context = audioContext()
    const destination = context.createMediaStreamDestination()
    const gain = context.createGain()
    gain.gain.value = 0.0001
    const source = context.createOscillator()
    source.frequency.value = 220
    source.connect(gain)
    gain.connect(destination)
    source.start()
    silentStream.current = destination.stream
    return destination.stream
  }

  const applyVolume = useCallback(() => {
    const off = muted.current.deaf || muted.current.silent
    for (const entry of entries.current.values()) entry.audio.muted = off
  }, [])

  const sendSignal = useCallback((to: string, kind: VoiceSignal['kind'], data: unknown) => {
    void emitAck('voice:signal', { to, kind, data })
  }, [])

  const fail = useCallback(
    (id: string, entry: Entry) => {
      if (entry.warned) return
      entry.warned = true
      const name = names.current.get(id) ?? 'همهٔ صدا'
      say(`صدای ${name} وصل نشد. با چت ادامه بده یا دوباره تلاش کن.`)
    },
    [say],
  )

  const refreshRows = useCallback(() => {
    setPeerRows(
      [...entries.current.entries()].map(([id, entry]) => ({
        id,
        status:
          entry.pc.connectionState === 'connected'
            ? 'live'
            : entry.pc.connectionState === 'failed'
              ? 'failed'
              : 'connecting',
        speaking: entry.speakingUntil > Date.now(),
        level: Math.round(entry.level * 100) / 100,
        path: entry.path,
        error: entry.error,
      })),
    )
  }, [])

  const playRemote = useCallback(
    async (entry: Entry) => {
      entry.audio.muted = muted.current.deaf || muted.current.silent
      try {
        await entry.audio.play()
        setNeedsPlayback(false)
        entry.error = ''
      } catch (error) {
        const name = (error as { name?: string } | null)?.name ?? 'play-failed'
        entry.error = `پخش نشد (${name})`
        setLastError(`پخشِ صدا با خطای ${name} رد شد. برای شنیدن، یک بار روی صفحه بزن.`)
        setNeedsPlayback(true)
        console.warn('[voice] play() رد شد:', name)
      }
    },
    [],
  )

  const attachRemote = useCallback(
    (entry: Entry, stream: MediaStream) => {
      entry.audio.srcObject = stream
      entry.audio.muted = muted.current.deaf || muted.current.silent
      try {
        const context = audioContext()
        const source = context.createMediaStreamSource(stream)
        const analyser = context.createAnalyser()
        analyser.fftSize = 512
        source.connect(analyser)
        entry.analyser = analyser
        entry.level = 0
      } catch {
        /* تحلیلِ حجم صدا اختیاری است */
      }
      console.log('[voice] رشتهٔ صدای طرفِ مقابل رسید')
      void playRemote(entry)
    },
    [playRemote],
  )

  /** با یک ضربهٔ کاربر، پخش را دوباره امتحان می‌کند (قانونِ پخشِ خودکار). */
  const enablePlayback = useCallback(() => {
    void audioContext().resume().catch(noop)
    for (const entry of entries.current.values()) void playRemote(entry)
    setNeedsPlayback(false)
  }, [playRemote])

  // ICE را یک بار از سرور می‌خوانیم؛ اتصال‌ها بعد از آن ساخته می‌شوند.
  useEffect(() => {
    let alive = true
    void loadIceServers().then((servers) => {
      if (!alive) return
      iceConfig.current = servers
      setIceReady(true)
    })
    return () => {
      alive = false
    }
  }, [])

  const ensurePeer = useCallback(
    (id: string) => {
      const existing = entries.current.get(id)
      if (existing) return existing

      const pc = new RTCPeerConnection({ iceServers: iceConfig.current, bundlePolicy: 'max-bundle' })
      console.log('[voice] اتصالِ تازه به', names.current.get(id) ?? id)
      const audio = new Audio()
      audio.autoplay = true
      audio.muted = false
      audio.setAttribute('playsinline', 'true')
      audio.setAttribute('autoplay', 'true')
      const entry: Entry = {
        pc,
        audio,
        sender: null,
        analyser: null,
        level: 0,
        speakingUntil: 0,
        offered: false,
        warned: false,
        pendingIce: [],
        remoteSet: false,
        restartTimer: 0,
        path: '',
        error: '',
        iceRestarted: false,
      }

      const track = quietTrack().getAudioTracks()[0]
      const transceiver = pc.addTransceiver(track, { direction: 'sendrecv' })
      entry.sender = transceiver.sender
      const sender = entry.sender
      void (async () => {
        try {
          const params = sender.getParameters()
          if (params.encodings.length === 0) params.encodings = [{}]
          params.encodings[0].maxBitrate = MAX_BITRATE
          await sender.setParameters(params)
        } catch {
          /* بعضی مرورگرها سقفِ بیت‌ریت را نمی‌پذیرند */
        }
      })()

      pc.onicecandidate = (event) => {
        if (event.candidate) sendSignal(id, 'ice', event.candidate.toJSON())
      }
      pc.ontrack = (event) => {
        const stream = event.streams[0] ?? new MediaStream([event.track])
        attachRemote(entry, stream)
        refreshRows()
      }
      // وضعیتِ یخ و نوعِ مسیر، برای پنلِ عیب‌یابی.
      pc.oniceconnectionstatechange = () => {
        console.log('[voice] ice =', pc.iceConnectionState)
        refreshRows()
      }
      // اگر کاندیدی خطا داد، همان را نگه می‌داریم تا در پنل دیده شود.
      pc.onicecandidateerror = (event) => {
        const text = String((event as { errorText?: string }).errorText ?? '')
        if (!text) return
        entry.error = text
        setLastError(`خطای ICE: ${text}`)
        console.warn('[voice] ICE error:', text, (event as { url?: string }).url ?? '')
      }

      pc.onconnectionstatechange = () => {
        const status = pc.connectionState
        refreshRows()
        if (status === 'connected') {
          entry.warned = false
          entry.error = ''
          void readPath(pc).then((path) => {
            entry.path = path
            console.log('[voice] مسیرِ صدا:', path)
            refreshRows()
          })
          return
        }
        if (status === 'failed' && !entry.iceRestarted) {
          entry.iceRestarted = true
          console.warn('[voice] اتصال شکست؛ یک بار restartIce')
          try {
            pc.restartIce()
          } catch {
            /* مرورگرهای قدیمی این را ندارند */
          }
        }
        if (status !== 'failed' && status !== 'disconnected') return
        if (status === 'failed') fail(id, entry)
        // اینترنت لرزید یا طرف صفحه را نو کرد: بعد از کمی صبر از نو وصل می‌شویم.
        if (!entry.restartTimer) {
          entry.restartTimer = window.setTimeout(() => {
            entry.restartTimer = 0
            recoverRef.current(id)
          }, status === 'failed' ? 1500 : 4000)
        }
      }

      entries.current.set(id, entry)
      refreshRows()

      const initiator = Boolean(selfId) && selfId! < id
      if (initiator) {
        void (async () => {
          try {
            const offer = await pc.createOffer()
            await pc.setLocalDescription(offer)
            entry.offered = true
            sendSignal(id, 'offer', pc.localDescription ?? offer)
          } catch {
            fail(id, entry)
          }
        })()
      }

      return entry
    },
    [attachRemote, fail, refreshRows, selfId, sendSignal],
  )

  const closePeer = useCallback((id: string) => {
    const entry = entries.current.get(id)
    if (!entry) return
    if (entry.restartTimer) window.clearTimeout(entry.restartTimer)
    entry.pc.onicecandidate = null
    entry.pc.ontrack = null
    entry.pc.onconnectionstatechange = null
    entry.pc.close()
    entry.audio.srcObject = null
    entries.current.delete(id)
  }, [])

  // ------------------------------------------------------------ سیگنالینگ

  useEffect(() => {
    if (!selfId) return undefined

    const onSignal = async (raw: unknown) => {
      const signal = raw as VoiceSignal | null
      if (!signal || signal.to !== selfId) return
      let entry: Entry | null = null
      try {
        if (signal.kind === 'restart') {
          const wasInitiator = selfId < signal.from
          closePeer(signal.from)
          refreshRows()
          if (wasInitiator) ensurePeer(signal.from)
          return
        }
        // پیشنهادِ تازه یعنی اتصالِ طرفِ مقابل از نو ساخته شده؛ ما هم از نو،
        // ولی کاندیدهای ICE که قبل از پیشنهاد رسیده‌اند را نگه می‌داریم.
        const stale = entries.current.get(signal.from)
        if (signal.kind === 'offer' && stale?.remoteSet) {
          const pending = stale.pendingIce.slice()
          closePeer(signal.from)
          const fresh = ensurePeer(signal.from)
          fresh.pendingIce = pending
        }
        entry = ensurePeer(signal.from)
        const pc = entry.pc
        if (signal.kind === 'offer') {
          await pc.setRemoteDescription(signal.data as RTCSessionDescriptionInit)
          entry.remoteSet = true
          for (const candidate of entry.pendingIce.splice(0)) {
            await pc.addIceCandidate(candidate).catch(() => undefined)
          }
          const answer = await pc.createAnswer()
          await pc.setLocalDescription(answer)
          sendSignal(signal.from, 'answer', pc.localDescription ?? answer)
        } else if (signal.kind === 'answer') {
          await pc.setRemoteDescription(signal.data as RTCSessionDescriptionInit)
          entry.remoteSet = true
          for (const candidate of entry.pendingIce.splice(0)) {
            await pc.addIceCandidate(candidate).catch(() => undefined)
          }
        } else if (signal.kind === 'ice') {
          const candidate = signal.data as RTCIceCandidateInit
          if (entry.remoteSet) await pc.addIceCandidate(candidate).catch(() => undefined)
          else entry.pendingIce.push(candidate)
        }
        refreshRows()
      } catch {
        if (entry) fail(signal.from, entry)
      }
    }

    socket.on('voice', onSignal)
    return () => socket.off('voice', onSignal)
  }, [closePeer, ensurePeer, fail, refreshRows, selfId, sendSignal])

  // هر بار سوکتِ خودمان از نو وصل شد، اتصال‌های صدا هم از نو ساخته می‌شوند.
  useEffect(() => {
    if (!selfId) return undefined
    let first = true
    const onConnect = () => {
      if (first) {
        first = false
        return
      }
      for (const player of others) recoverRef.current(player.id)
    }
    socket.on('connect', onConnect)
    return () => socket.off('connect', onConnect)
  }, [others, othersKey, selfId])

  // هر بازیکنِ تازه یک اتصال می‌گیرد؛ رفتنش اتصال را می‌بندد.
  useEffect(() => {
    if (!selfId || !iceReady) return undefined
    for (const player of others) {
      names.current.set(player.id, player.name)
      ensurePeer(player.id)
    }
    for (const id of [...entries.current.keys()]) {
      if (!others.some((player) => player.id === id)) closePeer(id)
    }
    refreshRows()
    return undefined
  }, [closePeer, ensurePeer, iceReady, others, othersKey, refreshRows, selfId])

  // --------------------------------------------------- حجمِ صدا («حرف می‌زند»)

  useEffect(() => {
    if (!supported) return undefined
    let raf = 0
    let last = 0
    const buffer = new Uint8Array(256)
    const tick = (now: number) => {
      raf = window.requestAnimationFrame(tick)
      if (now - last < 120) return
      last = now

      let changed = false
      // خودم: از میکروفونِ واقعی
      const local = localAnalyser.current
      if (local && micTrack.current) {
        local.getByteTimeDomainData(buffer as Uint8Array<ArrayBuffer>)
        let sum = 0
        for (const value of buffer) {
          const diff = (value - 128) / 128
          sum += diff * diff
        }
        const level = Math.sqrt(sum / buffer.length)
        const next = level > SPEAK_THRESHOLD
        setSpeaking((prev) => (prev === next ? prev : next))
      } else {
        setSpeaking((prev) => (prev ? false : prev))
      }

      // بقیه: از صدایی که واقعاً می‌رسد
      let levelChanged = false
      for (const entry of entries.current.values()) {
        const analyser = entry.analyser
        let active = false
        if (analyser) {
          analyser.getByteTimeDomainData(buffer as Uint8Array<ArrayBuffer>)
          let sum = 0
          for (const value of buffer) {
            const diff = (value - 128) / 128
            sum += diff * diff
          }
          const level = Math.sqrt(sum / buffer.length)
          if (Math.abs(level - entry.level) > 0.01) levelChanged = true
          entry.level = level
          if (level > SPEAK_THRESHOLD) entry.speakingUntil = Date.now() + SPEAK_HOLD_MS
          active = entry.speakingUntil > Date.now()
        }
        if (active) changed = true
      }
      if (changed || levelChanged) refreshRows()
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [refreshRows, supported])

  // بعضی مرورگرها تا اولین کلیک، زمینهٔ صدا را معلق نگه می‌دارند؛ آن‌وقت
  // حجمِ صدای رسیده صفر می‌ماند. با اولین لمس/کلیک آزادش می‌کنیم.
  useEffect(() => {
    const resume = () => {
      void audioContext().resume().catch(noop)
    }
    window.addEventListener('pointerdown', resume, { once: true })
    window.addEventListener('keydown', resume, { once: true })
    return () => {
      window.removeEventListener('pointerdown', resume)
      window.removeEventListener('keydown', resume)
    }
  }, [])

  // ------------------------------------------------------------------ دکمه‌ها

  const stopMic = useCallback(() => {
    for (const entry of entries.current.values()) {
      const quiet = quietTrack().getAudioTracks()[0]
      void entry.sender?.replaceTrack(quiet).catch(() => undefined)
    }
    micTrack.current?.stop()
    micTrack.current = null
    micStream.current?.getTracks().forEach((track) => track.stop())
    micStream.current = null
    localAnalyser.current = null
    setSpeaking(false)
  }, [])

  const startMic = useCallback(async () => {
    if (hostMuted) {
      say('میزبان میکروفونت را بسته است. از دکمهٔ «درخواستِ باز کردن» استفاده کن.')
      return
    }
    if (ghost && !turn && !isHost) {
      say('الان نوبتِ تو نیست. وقتی میزبان نوبت بدهد، میکروفون باز می‌شود.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      const track = stream.getAudioTracks()[0]
      if (!track) throw new Error('no-track')
      micStream.current = stream
      micTrack.current = track
      track.onended = () => {
        setMic(false)
        stopMic()
        void emitAck('voice:set', { mic: false })
        say('میکروفون قطع شد. با چت ادامه بده.')
      }
      try {
        const context = audioContext()
        const source = context.createMediaStreamSource(stream)
        const analyser = context.createAnalyser()
        analyser.fftSize = 512
        source.connect(analyser)
        localAnalyser.current = analyser
      } catch {
        /* بی‌اهمیت: نشانگرِ حرف‌زدن کار نمی‌کند ولی صدا می‌رود */
      }
      for (const entry of entries.current.values()) {
        await entry.sender?.replaceTrack(track).catch(() => undefined)
      }
      setMic(true)
      void emitAck('voice:set', { mic: true, silent: false })
    } catch (error) {
      setMic(false)
      stopMic()
      const name = (error as { name?: string } | null)?.name ?? ''
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        say('اجازهٔ میکروفون داده نشد. بدونِ صدا می‌توانی با چت بازی کنی.')
      } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        say('میکروفونی پیدا نشد. بدونِ صدا با چت ادامه بده.')
      } else {
        say('میکروفون باز نشد. یک بار دیگر تلاش کن.')
      }
      void emitAck('voice:set', { mic: false })
    }
  }, [ghost, hostMuted, isHost, say, stopMic, turn])

  const toggleMic = useCallback(() => {
    if (!supported) {
      say('این مرورگر صدای زنده را پشتیبانی نمی‌کند.')
      return
    }
    if (mic) {
      setMic(false)
      stopMic()
      void emitAck('voice:set', { mic: false })
      return
    }
    if (silent) setSilent(false)
    void startMic()
  }, [mic, say, silent, startMic, stopMic, supported])

  const toggleDeaf = useCallback(() => {
    setDeaf((prev) => {
      const next = !prev
      muted.current = { ...muted.current, deaf: next }
      applyVolume()
      void emitAck('voice:set', { deaf: next })
      return next
    })
  }, [applyVolume])

  const toggleSilent = useCallback(() => {
    setSilent((prev) => {
      const next = !prev
      muted.current = { ...muted.current, silent: next }
      applyVolume()
      if (next && mic) {
        setMic(false)
        stopMic()
      }
      void emitAck('voice:set', { mic: false, silent: next })
      return next
    })
  }, [applyVolume, mic, stopMic])

  // میزبان ممکن است میکروفون را وسطِ حرف ببندد یا «قطعِ همه» بزند.
  // در آن حالت صدای خودم را همان‌جا می‌بندم و یک بار توضیح می‌دهم.
  const lastLock = useRef('')
  useEffect(() => {
    const lockKey = hostMuted ? `mute:${hostMuteReason}` : ghost && !turn && !isHost ? 'ghost' : ''
    if (!lockKey) {
      lastLock.current = ''
      return
    }
    if (mic) {
      setMic(false)
      stopMic()
      void emitAck('voice:set', { mic: false })
    }
    if (lastLock.current === lockKey) return
    lastLock.current = lockKey
    if (hostMuted) say('میزبان میکروفونت را بست. همچنان می‌شنوی و چت کار می‌کند.')
    else say('میزبان همه را ساکت کرد. وقتی نوبت بدهد می‌توانی حرف بزنی.')
  }, [ghost, hostMuteReason, hostMuted, isHost, mic, say, stopMic, turn])

  // وقتی نوبت به من می‌رسد، یک بار خبر می‌دهم.
  const lastTurn = useRef(false)
  useEffect(() => {
    if (turn && !lastTurn.current) say('نوبتِ توست. می‌توانی میکروفون را باز کنی.')
    lastTurn.current = turn
  }, [say, turn])

  const askQuiet = useCallback(
    (to: string, reason: VoiceReason) => {
      void emitAck('voice:request', { to, reason }).then((res) => {
        if (!res.ok && res.error) say(res.error)
        else say('درخواستِ سکوت فرستاده شد.')
      })
    },
    [say],
  )

  const replyQuiet = useCallback(
    (accept: boolean) => {
      void emitAck('voice:request:reply', { accept }).then((res) => {
        if (!res.ok && res.error) say(res.error)
        else if (accept) say('ساکت شدی. هر وقت خواستی دوباره باز کن.')
      })
    },
    [say],
  )

  const hostMuteOne = useCallback(
    (playerId: string, reason: VoiceReason) => {
      void emitAck('voice:host:mute', { playerId, reason }).then((res) => {
        if (!res.ok && res.error) say(res.error)
        else say('میکروفونِ این بازیکن بسته شد. او می‌شنود و چت می‌کند.')
      })
    },
    [say],
  )

  const hostUnmuteOne = useCallback(
    (playerId: string) => {
      void emitAck('voice:host:unmute', { playerId }).then((res) => {
        if (!res.ok && res.error) say(res.error)
        else say('صدا باز شد.')
      })
    },
    [say],
  )

  const askUnmute = useCallback(() => {
    void emitAck('voice:unmute:ask').then((res) => {
      if (!res.ok && res.error) say(res.error)
      else say('درخواستت رفت. میزبان می‌بیند.')
    })
  }, [say])

  const setGhost = useCallback(
    (on: boolean) => {
      void emitAck('voice:ghost', { on }).then((res) => {
        if (!res.ok && res.error) say(res.error)
        else say(on ? 'همه ساکت شدند. حالا نوبت بده.' : 'قطعِ همه برداشته شد.')
      })
    },
    [say],
  )

  const giveTurn = useCallback(
    (playerId: string | null) => {
      void emitAck('voice:turn', { playerId }).then((res) => {
        if (!res.ok && res.error) say(res.error)
      })
    },
    [say],
  )

  // راه‌اندازیِ دوبارهٔ یک اتصال: سازندهٔ پیشنهاد دوباره پیشنهاد می‌دهد و
  // طرفِ دیگر فقط اتصالِ قبلی را کنار می‌گذارد تا پیشنهادِ تازه را بگیرد.
  const recover = useCallback(
    (id: string) => {
      closePeer(id)
      refreshRows()
      if (!selfId) return
      if (selfId < id) ensurePeer(id)
      else sendSignal(id, 'restart', null)
    },
    [closePeer, ensurePeer, refreshRows, selfId, sendSignal],
  )
  recoverRef.current = recover

  // با نو شدنِ صفحه، وضعیتِ قدیمیِ میکروفون روی سرور می‌ماند؛ پاکش می‌کنیم.
  useEffect(() => {
    if (!selfId) return
    void emitAck('voice:set', { mic: false, deaf: false, silent: false })
  }, [selfId])

  const retry = useCallback(
    (id: string) => {
      closePeer(id)
      ensurePeer(id)
      refreshRows()
    },
    [closePeer, ensurePeer, refreshRows],
  )

  const peers = useMemo<PeerVoice[]>(
    () =>
      others.map((player) => {
        const row = peerRows.find((one) => one.id === player.id)
        return {
          id: player.id,
          name: player.name,
          status: row?.status ?? 'connecting',
          speaking: row?.speaking ?? false,
          level: row?.level ?? 0,
          path: row?.path ?? '',
          error: row?.error ?? '',
          retry: () => retry(player.id),
        }
      }),
    [others, peerRows, retry],
  )

  const diagnostics = useMemo<VoiceDiag[]>(
    () =>
      others.map((player) => {
        const entry = entries.current.get(player.id)
        return {
          id: player.id,
          name: player.name,
          mic: Boolean(player.voice?.mic),
          connection: entry ? entry.pc.connectionState : 'closed',
          ice: entry ? entry.pc.iceConnectionState : 'closed',
          path: entry?.path ?? '',
          speaking: entry ? entry.speakingUntil > Date.now() : false,
          error: entry?.error ?? '',
        }
      }),
    // peerRows عوض شود یعنی وضعیتِ اتصال‌ها هم عوض شده.
    [others, peerRows],
  )

  // وقتی بازیکن از بازی بیرون می‌آید یا تب بسته می‌شود، دستگاه آزاد شود.
  useEffect(
    () => () => {
      for (const id of [...entries.current.keys()]) closePeer(id)
      micTrack.current?.stop()
      micStream.current?.getTracks().forEach((track) => track.stop())
      silentStream.current?.getTracks().forEach((track) => track.stop())
      void ctx.current?.close().catch(noop)
      ctx.current = null
    },
    [closePeer],
  )

  return {
    mic,
    deaf,
    silent,
    speaking,
    supported,
    peers,
    toggleMic,
    toggleDeaf,
    toggleSilent,
    hostMuted,
    hostMuteReason,
    request,
    turn,
    ghost,
    turnName,
    unmuteQueue,
    askedUnmute,
    isHost,
    askQuiet,
    replyQuiet,
    hostMute: hostMuteOne,
    hostUnmute: hostUnmuteOne,
    askUnmute,
    setGhost,
    giveTurn,
    needsPlayback,
    enablePlayback,
    diagnostics,
    lastError,
  }
}
