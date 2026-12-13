import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { clearLastRoom, clearSession, emitAck, loadLastCode, loadSession, saveSession, socket } from './lib/socket'
import { guideWasSeen, markGuideSeen } from './lib/guide'
import { useRoomAudio } from './lib/roomAudio'
import { useVoice } from './lib/voice'
import { loadStreamer, maskState, saveStreamer } from './lib/streamer'
import {
  fetchBoard,
  fetchMe,
  logout as apiLogout,
  type AccountMe,
  type WeeklyBoard,
} from './lib/account'
import type { ChatMessage, GameState, Phase } from './types'
import Home from './components/Home'
import Room from './components/Room'
import Guide from './components/Guide'
import Auth from './components/Auth'
import Account from './components/Account'

export default function App() {
  const [state, setState] = useState<GameState | null>(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [online, setOnline] = useState(socket.connected)
  const [live, setLive] = useState(socket.live)
  const [liveEver, setLiveEver] = useState(socket.liveSeen)
  const [guideOpen, setGuideOpen] = useState(false)
  // حساب، امتیازِ هفته و لیدربرد — همه از سرور
  const [me, setMe] = useState<AccountMe | null>(null)
  const [board, setBoard] = useState<WeeklyBoard | null>(null)
  const [screen, setScreen] = useState<'home' | 'account'>('home')
  const [authOpen, setAuthOpen] = useState(false)
  const sessionRef = useRef(loadSession())
  const phaseRef = useRef<Phase | null>(null)
  // حالتِ استریمر: اسم‌های واقعی پنهان می‌شوند و بعد از رفرش می‌ماند.
  const [streamer, setStreamer] = useState(loadStreamer)
  // همان وضعیت، با اسم‌های پنهان؛ یک بار ساخته می‌شود تا هوکِ صدا آرام بماند.
  const view = useMemo(() => (state ? maskState(state, streamer) : null), [state, streamer])
  // یک عنصرِ صدا برای کلِ اتاق؛ با عوض شدنِ مرحله یا بستنِ راهنما قطع نمی‌شود.
  const roomAudio = useRoomAudio(state)
  // صدای زندهٔ بازیکن‌ها؛ در هر مرحله روشن است و به راوی کاری ندارد.
  // اسم‌ها آن‌قدر پنهان می‌مانند که پیام‌های صدا هم اسمِ واقعی نشان ندهند.
  const voice = useVoice(view, (message) => setToast(message))

  useEffect(() => {
    const onState = (next: GameState) => {
      sessionRef.current = { code: next.code, playerId: next.you.id }
      saveSession(sessionRef.current)
      setState(next)
    }
    const onConnect = async () => {
      setOnline(true)
      const stored = sessionRef.current
      if (!stored) return
      const res = await emitAck('room:resume', stored)
      // فقط وقتی سرور می‌گوید صندلی رفته، برگرد به خانه. خطای شبکه نباید
      // بازیکن را وسطِ بازی بیرون بیندازد؛ بنرِ اتصال وضعیت را نشان می‌دهد.
      if (!res.ok && (res.reason === 'session-gone' || res.reason === 'room-gone')) {
        sessionRef.current = null
        clearSession()
        setState(null)
        setToast('صندلیِ تو در این اتاق باز نشد. دوباره با کد وارد شو.')
      }
    }
    const onDisconnect = () => setOnline(false)
    const onLive = () => {
      setLive(true)
      setLiveEver(true)
    }
    const onLiveLost = () => setLive(false)
    // پیامِ عمومی از سوکت می‌آید؛ همان‌جا به فهرست اضافه می‌شود.
    const onChat = (message: ChatMessage) => {
      if (!message || (message.kind !== 'public' && message.kind !== 'board')) return
      setState((prev) => {
        if (!prev || prev.messages.some((one) => one.id === message.id)) return prev
        return { ...prev, messages: [...prev.messages, message] }
      })
    }
    const onExpired = () => {
      sessionRef.current = null
      setState(null)
      setToast('این اتاق دیگر روی سرور نیست. دوباره بساز یا با کد وارد شو.')
    }

    socket.on('state', onState)
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('live', onLive)
    socket.on('live-lost', onLiveLost)
    socket.on('chat', onChat)
    socket.on('expired', onExpired)
    socket.start()
    if (socket.connected) void onConnect()

    return () => {
      socket.off('state', onState)
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('live', onLive)
      socket.off('live-lost', onLiveLost)
      socket.off('chat', onChat)
      socket.off('expired', onExpired)
    }
  }, [])

  // راهنما یک بار، خودکار، برای کسی که هنوز آن را ندیده و نبسته است.
  useEffect(() => {
    if (!guideWasSeen()) setGuideOpen(true)
  }, [])

  // وقتی پرونده باز می‌شود (اتاقِ انتظار → پرونده) راهنما خودکار باز می‌شود.
  // رفرشِ وسطِ بازی گذارِ مرحله ندارد، پس دوباره باز نمی‌شود.
  useEffect(() => {
    if (!state) {
      phaseRef.current = null
      return
    }
    const previous = phaseRef.current
    phaseRef.current = state.phase
    if (previous === 'lobby' && state.phase === 'briefing') setGuideOpen(true)
  }, [state])

  const closeGuide = useCallback(() => {
    markGuideSeen()
    setGuideOpen(false)
  }, [])

  const openGuide = useCallback(() => setGuideOpen(true), [])

  const refreshAccount = useCallback(async () => {
    const [nextMe, nextBoard] = await Promise.all([fetchMe(), fetchBoard()])
    setMe(nextMe)
    setBoard(nextBoard)
  }, [])

  useEffect(() => {
    void refreshAccount()
  }, [refreshAccount])

  // مرحله عوض شد یا بازی شروع شد → امتیازها ممکن است عوض شده باشند.
  useEffect(() => {
    if (!state) return
    if (state.phase === 'scores' || state.phase === 'reveal') void refreshAccount()
  }, [state?.phase, refreshAccount])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), 3800)
    return () => window.clearTimeout(id)
  }, [toast])

  const showError = (message?: string) => {
    if (message) setToast(message)
  }

  const handleCreate = async (name: string, targetPlayers: number) => {
    setBusy(true)
    const res = await emitAck('room:create', { name, targetPlayers })
    setBusy(false)
    if (!res.ok) return showError(res.error)
    if (res.code && res.playerId) {
      sessionRef.current = { code: res.code, playerId: res.playerId }
      saveSession(sessionRef.current)
    }
  }

  const handleJoin = async (code: string, name: string) => {
    setBusy(true)
    const res = await emitAck('room:join', { code, name })
    setBusy(false)
    if (!res.ok) return showError(res.error)
    if (res.code && res.playerId) {
      sessionRef.current = { code: res.code, playerId: res.playerId }
      saveSession(sessionRef.current)
    }
  }

  const handleLeave = () => {
    socket.emit('room:leave')
    sessionRef.current = null
    clearSession()
    // کدِ اتاق از حافظه و از آدرس پاک شود تا بازگشتِ خودکار به اتاق رخ ندهد.
    clearLastRoom()
    try {
      const url = new URL(window.location.href)
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room')
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
      }
    } catch {
      /* بی‌اهمیت */
    }
    setState(null)
    setScreen('home')
    void refreshAccount()
  }

  const handleSignedIn = () => {
    setAuthOpen(false)
    void refreshAccount()
  }

  const handleLogout = async () => {
    await apiLogout()
    setScreen('home')
    await refreshAccount()
  }

  return (
    <div className="app">
      <div className="app-backdrop" aria-hidden="true" />
      <div className="app-grain" aria-hidden="true" />
      <div className="app-vignette" aria-hidden="true" />

      {view ? (
        <Room
          state={view}
          onLeave={handleLeave}
          toast={showError}
          online={online}
          live={live}
          liveEver={liveEver}
          onOpenGuide={openGuide}
          audio={roomAudio.audio ?? view.audio}
          audioBlocked={roomAudio.blocked}
          onResumeAudio={roomAudio.resume}
          voice={voice}
          streamer={streamer}
          onToggleStreamer={() =>
            setStreamer((prev) => {
              saveStreamer(!prev)
              return !prev
            })
          }
        />
      ) : screen === 'account' ? (
        <Account
          me={me}
          board={board}
          onBack={() => setScreen('home')}
          onLogout={() => void handleLogout()}
          onOpenAuth={() => setAuthOpen(true)}
        />
      ) : (
        <Home
          onCreate={handleCreate}
          onJoin={handleJoin}
          busy={busy}
          online={online}
          initialCode={new URLSearchParams(window.location.search).get('room') ?? loadLastCode()}
          onOpenGuide={openGuide}
          account={me?.account ?? null}
          board={board}
          guest={me?.guest ?? null}
          googleReady={Boolean(me?.googleReady)}
          onOpenAuth={() => setAuthOpen(true)}
          onOpenAccount={() => setScreen('account')}
          onRefreshBoard={() => void refreshAccount()}
        />
      )}

      {authOpen && (
        <Auth
          googleReady={Boolean(me?.googleReady)}
          onClose={() => setAuthOpen(false)}
          onDone={handleSignedIn}
        />
      )}

      <audio ref={roomAudio.ref} preload="auto" />

      <Guide open={guideOpen} onClose={closeGuide} inRoom={Boolean(state)} />

      {toast && (
        <div className="toast" role="status">
          <span className="toast-dot" aria-hidden="true" />
          {toast}
        </div>
      )}
    </div>
  )
}
