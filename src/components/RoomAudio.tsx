import { useEffect, useState } from 'react'
import type { RoomAudioState } from '../types'
import { emitAck } from '../lib/socket'
import { fa } from '../lib/fa'

// روایتِ صوتیِ اتاق: یک صدا برای همه، دکمه‌ها فقط دستِ میزبان.
// بقیه فقط می‌توانند از میزبان درخواستِ نگه‌داشتن بدهند.

const HOST_NOTE = 'دکمهٔ صدا دستِ میزبان است. برای شنیدن از میزبان درخواست کنید.'

function timeOf(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  return fa(`${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`)
}

interface Props {
  audio: RoomAudioState
  isHost: boolean
  hostName: string
  blocked: boolean
  onResume: () => void
  variant: 'full' | 'compact'
  toast: (message: string) => void
}

export default function RoomAudio({ audio, isHost, hostName, blocked, onResume, variant, toast }: Props) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!audio.playing) return undefined
    const id = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [audio.playing, audio.position, audio.serverTime])

  const position = audio.playing
    ? audio.position + Math.max(0, now - audio.serverTime)
    : audio.position
  const clamped = Math.min(Math.max(0, position), audio.duration)
  const percent = audio.duration > 0 ? (clamped / audio.duration) * 100 : 0

  const control = async (action: 'play' | 'pause' | 'rewind' | 'restart') => {
    const res = await emitAck('audio:control', { action })
    if (!res.ok) toast(res.error ?? 'دستورِ صدا انجام نشد.')
  }

  const pickVoice = async (voice: 'mard' | 'zan') => {
    if (voice === audio.voice) return
    const res = await emitAck('audio:control', { action: 'voice', voice })
    if (!res.ok) toast(res.error ?? 'صدا عوض نشد.')
  }

  const request = async () => {
    if (audio.mine) return
    const res = await emitAck('audio:request')
    if (!res.ok) toast(res.error ?? 'درخواست فرستاده نشد.')
  }

  const respond = async (playerId: string, accept: boolean) => {
    const res = await emitAck('audio:respond', { playerId, accept })
    if (!res.ok) toast(res.error ?? 'جوابِ درخواست ثبت نشد.')
  }

  const controls = isHost ? (
    <div className="room-audio-row">
      <button
        type="button"
        className="room-audio-btn is-main"
        onClick={() => void control(audio.playing ? 'pause' : 'play')}
      >
        {audio.playing ? '❚❚ نگه داشتن' : '▶ پخش'}
      </button>
      <button type="button" className="room-audio-btn" onClick={() => void control('rewind')}>
        ۵ ثانیه عقب
      </button>
      <button type="button" className="room-audio-btn" onClick={() => void control('restart')}>
        از اول
      </button>
    </div>
  ) : null

  const voiceRow = isHost ? (
    <div className="room-audio-row room-audio-voices" role="group" aria-label="انتخابِ صدا">
      <span>صدا</span>
      <button
        type="button"
        className="room-audio-toggle"
        aria-pressed={audio.voice === 'mard'}
        onClick={() => void pickVoice('mard')}
      >
        صدای مرد
      </button>
      <button
        type="button"
        className="room-audio-toggle"
        aria-pressed={audio.voice === 'zan'}
        onClick={() => void pickVoice('zan')}
      >
        صدای زن
      </button>
    </div>
  ) : null

  const requests = audio.requests.length > 0 ? (
    <ul className="room-audio-requests">
      {audio.requests.map((item) => (
        <li key={item.playerId}>
          <span>{item.name} می‌خواهد صدا نگه داشته شود.</span>
          {isHost && (
            <div className="room-audio-answer">
              <button type="button" onClick={() => void respond(item.playerId, true)}>
                قبول
              </button>
              <button type="button" onClick={() => void respond(item.playerId, false)}>
                رد
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  ) : null

  const resume = blocked ? (
    <button type="button" className="room-audio-resume" onClick={onResume}>
      برای شنیدن، اینجا را بزن
    </button>
  ) : null

  if (variant === 'compact') {
    return (
      <section className={`room-audio is-compact ${audio.playing ? 'is-playing' : ''}`} data-audio-slot="room">
        <div className="room-audio-line">
          <span className="room-audio-dot" aria-hidden="true" />
          <strong>{audio.playing ? 'روایت در حالِ پخش' : 'روایت نگه داشته شده'}</strong>
          <span className="room-audio-time">
            {timeOf(clamped)} / {timeOf(audio.duration)}
          </span>
        </div>
        <div className="room-audio-track" aria-hidden="true">
          <span style={{ width: `${percent}%` }} />
        </div>
        {isHost ? (
          <div className="room-audio-row is-tight">
            <button
              type="button"
              className="room-audio-btn is-main"
              onClick={() => void control(audio.playing ? 'pause' : 'play')}
            >
              {audio.playing ? '❚❚' : '▶'} {audio.playing ? 'نگه داشتن' : 'پخش'}
            </button>
            <button type="button" className="room-audio-btn" onClick={() => void control('rewind')}>
              ۵ ثانیه عقب
            </button>
            <button type="button" className="room-audio-btn" onClick={() => void control('restart')}>
              از اول
            </button>
            <button
              type="button"
              className="room-audio-toggle"
              aria-pressed={audio.voice === 'mard'}
              onClick={() => void pickVoice(audio.voice === 'mard' ? 'zan' : 'mard')}
            >
              {audio.voice === 'mard' ? 'صدای مرد' : 'صدای زن'}
            </button>
          </div>
        ) : (
          <div className="room-audio-row is-tight">
            <p className="room-audio-note">{HOST_NOTE}</p>
            <button
              type="button"
              className="room-audio-btn"
              disabled={audio.mine}
              onClick={() => void request()}
            >
              {audio.mine ? 'درخواست فرستاده شد' : 'درخواست نگه‌داشتن'}
            </button>
          </div>
        )}
        {requests}
        {resume}
      </section>
    )
  }

  return (
    <section className={`panel room-audio ${audio.playing ? 'is-playing' : ''}`} data-audio-slot="room">
      <div className="room-audio-head">
        <div>
          <span className="kicker">روایتِ صوتیِ اتاق</span>
          <strong className="room-audio-title">
            {audio.playing ? 'در حالِ پخش برای همه' : 'نگه داشته شده'}
          </strong>
        </div>
        <span className="room-audio-time">
          {timeOf(clamped)} / {timeOf(audio.duration)}
        </span>
      </div>

      <div className="room-audio-track" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>

      {isHost ? (
        <>
          <p className="room-audio-host">تو میزبان هستی؛ دکمهٔ صدا فقط برای توست.</p>
          {controls}
          {voiceRow}
        </>
      ) : (
        <>
          <p className="room-audio-note">{HOST_NOTE}</p>
          <div className="room-audio-row">
            <button
              type="button"
              className="btn btn-ghost room-audio-request"
              disabled={audio.mine}
              onClick={() => void request()}
            >
              {audio.mine ? 'درخواستت نزدِ میزبان است' : 'درخواست نگه‌داشتن از میزبان'}
            </button>
          </div>
          <p className="room-audio-host">میزبان: {hostName}</p>
        </>
      )}

      {requests}
      {resume}
    </section>
  )
}
