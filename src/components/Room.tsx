import { useEffect, useState } from 'react'
import type { GameState, Phase, RoomAudioState } from '../types'
import type { VoiceApi } from '../lib/voice'
import Lobby from './Lobby'
import Chat from './Chat'
import VoiceControls, {
  HostVoiceBar,
  VoiceBanners,
  VoicePeers,
  VoiceTurnChip,
} from './VoiceControls'
import SecretCard from './SecretCard'
import Detective from './Detective'
import {
  BriefingPanel,
  ChoicePanel,
  DiscussionPanel,
  RevealPanel,
  ScoresPanel,
  SecretsPanel,
  VotePanel,
} from './phases'
import { fa, initials } from '../lib/fa'
import RoomAudio from './RoomAudio'

const PHASE_LABEL: Record<Phase, string> = {
  lobby: 'اتاق',
  briefing: 'پرونده',
  secrets: 'کارت‌های شخصی',
  discussion: 'بحث',
  choice: 'تصمیم',
  vote: 'رأی',
  reveal: 'پرده',
  scores: 'امتیازها',
}

const RAIL: Phase[] = ['briefing', 'secrets', 'discussion', 'choice', 'vote', 'reveal', 'scores']

interface Props {
  state: GameState
  onLeave: () => void
  toast: (message: string) => void
  online: boolean
  live: boolean
  liveEver: boolean
  onOpenGuide: () => void
  audio: RoomAudioState
  audioBlocked: boolean
  onResumeAudio: () => void
  voice: VoiceApi
  /** حالتِ استریمر: اسم‌ها پنهان می‌شوند */
  streamer: boolean
  onToggleStreamer: () => void
}

export default function Room({
  state,
  onLeave,
  toast,
  online,
  live,
  liveEver,
  onOpenGuide,
  audio,
  audioBlocked,
  onResumeAudio,
  voice,
  streamer,
  onToggleStreamer,
}: Props) {
  if (state.phase === 'lobby') {
    return (
      <div className={`app-shell ${streamer ? 'is-streamer' : ''}`}>
        <ConnectionStrip online={online} live={live} liveEver={liveEver} />
        <Lobby
          state={state}
          toast={toast}
          onOpenGuide={onOpenGuide}
          audio={audio}
          audioBlocked={audioBlocked}
          onResumeAudio={onResumeAudio}
          voice={voice}
          streamer={streamer}
          onToggleStreamer={onToggleStreamer}
        />
        <LeaveBar onLeave={onLeave} />
      </div>
    )
  }
  return (
    <GameRoom
      state={state}
      onLeave={onLeave}
      toast={toast}
      online={online}
      live={live}
      liveEver={liveEver}
      onOpenGuide={onOpenGuide}
      audio={audio}
      audioBlocked={audioBlocked}
      onResumeAudio={onResumeAudio}
      voice={voice}
      streamer={streamer}
      onToggleStreamer={onToggleStreamer}
    />
  )
}

// اتصالِ زنده چند ثانیه طول می‌کشد تا وصل شود؛ تا آن وقت نباید پیامِ «قطع شد»
// نشان داده شود. فقط اگر اتصال بعد از وصل شدن قطع شود، یا بعد از ۸ ثانیه هنوز
// وصل نشده باشد، نوار می‌آید.
function ConnectionStrip({ online, live, liveEver }: { online: boolean; live: boolean; liveEver: boolean }) {
  const [graceDone, setGraceDone] = useState(false)

  useEffect(() => {
    if (!online || live) {
      setGraceDone(false)
      return
    }
    if (liveEver) {
      setGraceDone(true)
      return
    }
    const id = window.setTimeout(() => setGraceDone(true), 8000)
    return () => window.clearTimeout(id)
  }, [online, live, liveEver])

  if (online && (live || !graceDone)) return null
  return (
    <div className={`conn-strip ${online ? 'is-soft' : 'is-hard'}`} role="status" aria-live="polite">
      <span className="conn-dot" aria-hidden="true" />
      {online
        ? 'ارتباطِ زنده قطع شد؛ در حالِ وصل شدنِ دوباره…'
        : 'ارتباط با سرور قطع شد؛ در حالِ تلاشِ دوباره…'}
    </div>
  )
}

function LeaveBar({ onLeave }: { onLeave: () => void }) {
  return (
    <button type="button" className="quiet-leave" onClick={onLeave}>
      خروج از اتاق
    </button>
  )
}

function GameRoom({
  state,
  onLeave,
  toast,
  online,
  live,
  liveEver,
  onOpenGuide,
  audio,
  audioBlocked,
  onResumeAudio,
  voice,
  streamer,
  onToggleStreamer,
}: Props) {
  const hostName = state.players.find((player) => player.isHost)?.name ?? ''
  const [tab, setTab] = useState<'scene' | 'chat' | 'private'>('scene')
  const [cardOpen, setCardOpen] = useState(false)
  const [detOpen, setDetOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [hostVoice, setHostVoice] = useState(false)

  useEffect(() => {
    setTab('scene')
  }, [state.phase])

  useEffect(() => {
    if (!cardOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCardOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cardOpen])

  useEffect(() => {
    if (!confirmLeave) return
    const id = window.setTimeout(() => setConfirmLeave(false), 3000)
    return () => window.clearTimeout(id)
  }, [confirmLeave])

  useEffect(() => {
    if (!copied) return
    const id = window.setTimeout(() => setCopied(false), 1800)
    return () => window.clearTimeout(id)
  }, [copied])

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(state.code)
      setCopied(true)
    } catch {
      toast(`کدِ اتاق: ${state.code}`)
    }
  }

  const phaseIndex = RAIL.indexOf(state.phase)

  return (
    <div className={`app-shell ${streamer ? 'is-streamer' : ''}`}>
      <ConnectionStrip online={online} live={live} liveEver={liveEver} />
      <header className="game-header">
        <div className="gh-row">
          <button
            type="button"
            className={`gh-leave ${confirmLeave ? 'is-confirm' : ''}`}
            onClick={() => (confirmLeave ? onLeave() : setConfirmLeave(true))}
          >
            {confirmLeave ? 'مطمئنی؟' : 'خروج'}
          </button>

          <div className="gh-center">
            <span className="gh-brand" dir="ltr">
              MYSTERY ROOM
            </span>
            <span className="gh-phase">{PHASE_LABEL[state.phase]}</span>
          </div>

          <span className="gh-voice-spacer" aria-hidden="true" />
        </div>

        <div className="gh-row gh-row-sub">
          <button type="button" className="code-chip" onClick={() => void copyCode()}>
            کد <span dir="ltr">{state.code}</span>
            <em>{copied ? 'کپی شد' : 'کپی'}</em>
          </button>

          <button type="button" className="chip-btn" onClick={onOpenGuide}>
            راهنما
          </button>

          <button
            type="button"
            className="chip-btn det-open"
            onClick={() => setDetOpen(true)}
            title="دفترِ کارآگاه: هایلایت، یادداشت، نقشه، تخته و خط زمان"
          >
            دفترِ کارآگاه
          </button>

        </div>

        <div className="gh-voice-row">
          <VoiceControls voice={voice} />
          <VoiceTurnChip voice={voice} />
          <VoicePeers voice={voice} />

          {state.you.isHost && (
            <button
              type="button"
              className={`voice-btn hv-open ${voice.ghost ? 'is-on' : ''}`}
              aria-expanded={hostVoice}
              onClick={() => setHostVoice((prev) => !prev)}
              title="قطع، درخواستِ سکوت و نوبت برای بازیکن‌ها"
            >
              <span aria-hidden="true">☰</span>
              <em>{hostVoice ? 'بستنِ کنترلِ صدا' : 'کنترلِ صدا'}</em>
            </button>
          )}

          <button
            type="button"
            className={`streamer-btn ${streamer ? 'is-on' : ''}`}
            aria-pressed={streamer}
            onClick={onToggleStreamer}
            title="برای پخشِ زنده: اسم‌ها و آواتارها پنهان می‌شوند"
          >
            <span aria-hidden="true">{streamer ? '◉' : '◎'}</span>
            <em>{streamer ? 'استریمر روشن' : 'استریمر'}</em>
          </button>

          <div className="gh-players">
            {state.players.map((player) => (
              <span
                key={player.id}
                className={`p-avatar ${player.connected ? '' : 'is-off'} ${
                  player.id === state.you.id && voice.speaking ? 'is-speaking' : ''
                }`}
                title={`${player.name}${player.isHost ? ' · میزبان' : ''}`}
                data-voice={player.id === state.you.id ? (voice.mic ? 'mic' : 'off') : player.voice.mic ? 'mic' : 'off'}
              >
                {initials(player.name)}
                {player.isHost && <i className="p-crown" aria-hidden="true" />}
                {player.id === state.you.id ? (
                  <i className={`p-voice ${voice.mic && !voice.silent ? 'is-on' : voice.silent ? 'is-silent' : 'is-off'}`} aria-hidden="true">
                    {voice.silent ? '⏻' : voice.mic ? '🎙' : '⌀'}
                  </i>
                ) : (
                  <i
                    className={`p-voice ${player.voice.silent ? 'is-silent' : player.voice.mic ? 'is-on' : 'is-off'}`}
                    aria-hidden="true"
                  >
                    {player.voice.silent ? '⏻' : player.voice.deaf ? '🎧' : player.voice.mic ? '🎙' : '⌀'}
                  </i>
                )}
              </span>
            ))}
            <span className="p-count">{fa(state.players.length)}</span>
          </div>
        </div>

        {state.you.isHost && hostVoice && <HostVoiceBar state={state} voice={voice} />}

        <ol className="rail" aria-label="مراحلِ بازی">
          {RAIL.map((phase, index) => (
            <li
              key={phase}
              className={`rail-step ${index === phaseIndex ? 'is-now' : ''} ${
                index < phaseIndex ? 'is-done' : ''
              }`}
            >
              <span className="rail-dot" aria-hidden="true" />
              <span className="rail-label">{PHASE_LABEL[phase]}</span>
            </li>
          ))}
        </ol>
      </header>

      <main className="game">
        <VoiceBanners state={state} voice={voice} />

        <div className="game-grid" data-tab={tab}>
          <section className="scene-col" aria-live="polite">
            {state.phase === 'briefing' && <BriefingPanel state={state} />}
            {state.phase === 'secrets' && <SecretsPanel state={state} />}
            {state.phase === 'discussion' && (
              <DiscussionPanel state={state} onOpenCard={() => setCardOpen(true)} />
            )}
            {state.phase === 'choice' && <ChoicePanel state={state} toast={toast} />}
            {state.phase === 'vote' && <VotePanel state={state} toast={toast} />}
            {state.phase === 'reveal' && <RevealPanel state={state} />}
            {state.phase === 'scores' && <ScoresPanel state={state} />}
          </section>

          <aside className="side-col">
            <Chat
              state={state}
              toast={toast}
              mode={tab === 'private' ? 'dm' : 'public'}
              onMode={(next) => setTab(next === 'dm' ? 'private' : 'chat')}
            />
          </aside>
        </div>

        <RoomAudio
          audio={audio}
          isHost={state.you.isHost}
          hostName={hostName}
          blocked={audioBlocked}
          onResume={onResumeAudio}
          variant="compact"
          toast={toast}
        />

        <nav className="tabbar" aria-label="بخش‌ها">
          <button
            type="button"
            className={tab === 'scene' ? 'is-active' : ''}
            onClick={() => setTab('scene')}
          >
            <span aria-hidden="true">◆</span>
            صحنه
          </button>
          <button
            type="button"
            className={tab === 'chat' ? 'is-active' : ''}
            onClick={() => setTab('chat')}
          >
            <span aria-hidden="true">✎</span>
            گفت‌وگو
          </button>
          <button
            type="button"
            className={tab === 'private' ? 'is-active' : ''}
            onClick={() => setTab('private')}
          >
            <span aria-hidden="true">✉</span>
            خصوصی
          </button>
          <button type="button" className="is-detective" onClick={() => setDetOpen(true)}>
            <span aria-hidden="true">⌗</span>
            دفتر
          </button>
        </nav>
      </main>

      {detOpen && (
        <Detective state={state} toast={toast} onClose={() => setDetOpen(false)} />
      )}

      {cardOpen && (
        <div className="modal" role="dialog" aria-modal="true" onClick={() => setCardOpen(false)}>
          <div className="modal-inner" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="modal-close"
              onClick={() => setCardOpen(false)}
              aria-label="بستن"
            >
              ×
            </button>
            <SecretCard fragments={state.you.card} />
          </div>
        </div>
      )}
    </div>
  )
}
