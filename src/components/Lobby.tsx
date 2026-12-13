import { useState } from 'react'
import type { GameState, RoomAudioState } from '../types'
import type { VoiceApi } from '../lib/voice'
import { fa, initials } from '../lib/fa'
import { emitAck } from '../lib/socket'
import RoomAudio from './RoomAudio'
import VoiceControls, { HostVoiceBar, VoiceBadge, VoiceBanners, VoicePeers } from './VoiceControls'

interface Props {
  state: GameState
  toast: (message: string) => void
  onOpenGuide: () => void
  audio: RoomAudioState
  audioBlocked: boolean
  onResumeAudio: () => void
  voice: VoiceApi
  streamer: boolean
  onToggleStreamer: () => void
}

export default function Lobby({
  state,
  toast,
  onOpenGuide,
  audio,
  audioBlocked,
  onResumeAudio,
  voice,
  streamer,
  onToggleStreamer,
}: Props) {
  const [copied, setCopied] = useState(false)
  const isHost = state.you.isHost
  const joined = state.players.length
  const target = state.targetPlayers
  const missing = Math.max(0, target - joined)
  const canStart = isHost && joined >= 2 && joined === target
  const inviteLink = `${window.location.origin}${window.location.pathname}?room=${state.code}`
  const hostName = state.players.find((player) => player.isHost)?.name ?? ''

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
      toast(label)
    } catch {
      toast(`کپی نشد. دستی بردار: ${value}`)
    }
  }

  return (
    <main className="lobby">
      <VoiceBanners state={state} voice={voice} />
      <div className="lobby-grid">
        <section className="panel case-file">
          <span className="kicker">پروندهٔ امشب</span>
          <h1 className="case-title">{state.case.title}</h1>
          <p className="case-logline">{state.case.logline}</p>

          <div className="case-facts">
            <div>
              <span>مقتول</span>
              <strong>{state.case.victim.name}</strong>
            </div>
            <div>
              <span>جایِ حادثه</span>
              <strong>{state.case.setting}</strong>
            </div>
            <div>
              <span>مدتِ تقریبی</span>
              <strong>{state.case.duration}</strong>
            </div>
          </div>

          <div className="case-note">
            <p>
              هر بازیکن یک کارتِ شخصی می‌گیرد: رونوشت، عکس، پرونده، یا یک تکهٔ دیگر از
              حقیقت. کارت‌ها با هم کامل می‌شوند — و دستِ‌کم یکی از آن‌ها عمداً گمراه‌کننده
              است.
            </p>
          </div>

          <div className="how">
            <h2>قانونِ اتاق</h2>
            <ol className="how-list">
              <li>کارتت را فقط خودت می‌خوانی؛ می‌توانی هر وقت خواستی دوباره بخوانی.</li>
              <li>در گفت‌وگوی عمومی همه چیز را می‌شنوند؛ در پیامِ خصوصی فقط یک نفر.</li>
              <li>در پایان، همه رأی می‌دهند: قاتل کیست، و کدام بازیکن اطلاعاتِ گمراه‌کننده داشت.</li>
            </ol>
          </div>
        </section>

        <section className="lobby-side">
          <div className="panel room-panel">
            <div className="panel-head">
              <span className="kicker">کدِ اتاق</span>
              <button type="button" className="chip-btn" onClick={onOpenGuide}>
                راهنما
              </button>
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
            </div>
            <button
              type="button"
              className="room-code"
              onClick={() => copy(state.code, 'کدِ اتاق کپی شد.')}
              title="کپیِ کد"
            >
              <span dir="ltr">{state.code}</span>
              <span className="room-code-copy">{copied ? 'کپی شد' : 'کپی'}</span>
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-wide"
              onClick={() => copy(inviteLink, 'لینکِ دعوت کپی شد.')}
            >
              کپیِ لینکِ دعوت
            </button>

            <div className="players-head">
              <h2>دورِ میز</h2>
              <span className="count">
                {fa(joined)} از {fa(target)}
              </span>
            </div>

            <ul className="player-list">
              {state.players.map((player) => (
                <li key={player.id} className="player-row">
                  <span className="avatar" aria-hidden="true">
                    {initials(player.name)}
                  </span>
                  <span className="player-name">
                    {player.name}
                    {player.id === state.you.id && <em> (تو)</em>}
                  </span>
                  <VoiceBadge
                    voice={
                      player.id === state.you.id
                        ? {
                            ...player.voice,
                            mic: voice.mic,
                            deaf: voice.deaf,
                            silent: voice.silent,
                          }
                        : player.voice
                    }
                    speaking={player.id === state.you.id ? voice.speaking : voice.peers.find((p) => p.id === player.id)?.speaking}
                    compact
                  />
                  {player.isHost && <span className="badge badge-host">میزبان</span>}
                </li>
              ))}
              {Array.from({ length: missing }).map((_, index) => (
                <li key={`empty-${index}`} className="player-row is-empty">
                  <span className="avatar avatar-empty" aria-hidden="true">
                    ؟
                  </span>
                  <span className="player-name">در انتظارِ بازیکن…</span>
                </li>
              ))}
            </ul>

            {isHost ? (
              <>
                <div className="target-row">
                  <span>تعدادِ بازیکن‌ها</span>
                  <div className="stepper" role="group" aria-label="تعداد بازیکن‌ها">
                    <button
                      type="button"
                      onClick={() => void emitTarget(state.targetPlayers - 1)}
                      disabled={state.targetPlayers <= Math.max(2, joined)}
                      aria-label="کمتر"
                    >
                      −
                    </button>
                    <strong>{fa(target)}</strong>
                    <button
                      type="button"
                      onClick={() => void emitTarget(state.targetPlayers + 1)}
                      disabled={state.targetPlayers >= 6}
                      aria-label="بیشتر"
                    >
                      +
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-primary btn-wide"
                  disabled={!canStart}
                  onClick={() => void emitAck('game:advance')}
                >
                  شروعِ بازی
                </button>
                <p className="hint">
                  {joined < 2
                    ? 'برای شروع دستِ‌کم دو نفر لازم است.'
                    : missing > 0
                      ? `${fa(missing)} نفر دیگر باید بیایند — یا تعداد را کم کن.`
                      : 'همه رسیدند. چراغ‌ها را کم کن و شروع کن.'}
                </p>
              </>
            ) : (
              <p className="hint waiting">منتظرِ میزبان… وقتی همه رسیدند، بازی شروع می‌شود.</p>
            )}

            <div className="voice-lobby">
              <HostVoiceBar state={state} voice={voice} />
              <VoiceControls voice={voice} variant="panel" />
              <p className="voice-hint">
                میکروفون پیش‌فرض خاموش است. با روشن کردنش، مرورگر اجازهٔ میکروفون می‌خواهد.
                هدفون فقط شنیدنِ تو را قطع می‌کند؛ «قطعِ صدا» همه‌چیز را خاموش می‌کند.
              </p>
              <VoicePeers voice={voice} />
            </div>
          </div>

          <RoomAudio
            audio={audio}
            isHost={state.you.isHost}
            hostName={hostName}
            blocked={audioBlocked}
            onResume={onResumeAudio}
            variant="full"
            toast={toast}
          />
        </section>
      </div>
    </main>
  )
}

async function emitTarget(count: number) {
  if (count < 2 || count > 6) return
  await emitAck('room:target', { count })
}
