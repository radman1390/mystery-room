import { useEffect, useRef, useState } from 'react'
import { fa } from '../lib/fa'

const RULES = [
  'هر بازیکن یک تکه از حقیقت را دارد. هیچ‌کس همهٔ ماجرا را نمی‌داند.',
  'کارت‌های خودت را با صدای بلند برای بقیه بخوان. کارت‌ها با هم پرونده را می‌سازند.',
  'بعضی کارت‌ها گمراه‌کننده‌اند. ممکن است یکی از شما نقش پنهان داشته باشد و راست نگوید.',
  'حرف بزنید، سوال بپرسید و به هم شک کنید. وقت محدود است.',
  'در پایان هر کس رأی می‌دهد. تصمیم گروه داستان را به یکی از پایان‌ها می‌برد.',
]

const VOICES = {
  mard: { label: 'صدای مرد', src: '/audio/ravi-mard.mp3', length: '۵۵ ثانیه' },
  zan: { label: 'صدای زن', src: '/audio/ravi-zan.mp3', length: '۵۴ ثانیه' },
} as const

type VoiceKey = keyof typeof VOICES

const SAMPLE =
  'عمارت کاج. شب آخر. برف از بعدازظهر شروع شد و تا شب راه‌ها را بست.'

interface Props {
  open: boolean
  onClose: () => void
  /** داخلِ اتاق، پخشِ صدا فقط دستِ میزبان است؛ راهنما دکمهٔ صدا ندارد. */
  inRoom?: boolean
}

export default function Guide({ open, onClose, inRoom = false }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const [voice, setVoice] = useState<VoiceKey>('mard')
  const [playing, setPlaying] = useState(false)

  // صدا فقط با زدنِ بازیکن شروع می شود — بستنِ راهنما آن را قطع می کند
  const stopAudio = () => {
    const el = audioRef.current
    if (el) {
      el.pause()
      el.currentTime = 0
    }
    setPlaying(false)
  }

  const handleClose = () => {
    stopAudio()
    onClose()
  }

  const playAudio = () => {
    const el = audioRef.current
    if (!el) return
    el.play().catch(() => setPlaying(false))
  }

  const pauseAudio = () => {
    audioRef.current?.pause()
  }

  const pickVoice = (next: VoiceKey) => {
    if (next === voice) return
    const wasPlaying = playing
    setVoice(next)
    if (!wasPlaying) return
    // صدا صبر می کند تا عنصرِ <audio> با آدرسِ تازه دوباره بار شود، بعد ادامه بدهد
    const el = audioRef.current
    if (!el) return
    window.setTimeout(() => {
      el.currentTime = 0
      el.play().catch(() => setPlaying(false))
    }, 120)
  }

  useEffect(() => () => audioRef.current?.pause(), [])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handleClose()
    }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="modal guide-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guide-title"
      onClick={handleClose}
    >
      <div className="modal-inner guide-inner" onClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          className="modal-close"
          onClick={handleClose}
          aria-label="بستنِ راهنما"
          ref={closeRef}
        >
          ×
        </button>

        <article className="panel guide-sheet">
          <header className="guide-head">
            <span className="kicker">قواعدِ اتاق</span>
            <h1 className="guide-title" id="guide-title">
              راهنمای بازی
            </h1>
            <p className="guide-sub">قبل از باز شدنِ پرونده، این پنج قاعده را بدان.</p>
          </header>

          <ol className="guide-list">
            {RULES.map((rule, index) => (
              <li key={index}>
                <span className="guide-num" aria-hidden="true">
                  {fa(index + 1)}
                </span>
                <p>{rule}</p>
              </li>
            ))}
          </ol>

          <p className="guide-note">
            <strong>نکته:</strong> دروغ گفتن جزء بازی است. به کارت‌های خودت وفادار بمان، نه به
            بقیه.
          </p>

          {inRoom && (
            <p className="guide-note guide-audio-room">
              <strong>روایتِ صوتی:</strong> صدا برای همهٔ بازیکن‌های اتاق یکی است و با هم می‌شنوید. دکمهٔ صدا دستِ میزبان است؛ برای شنیدن از میزبان درخواست کنید.
            </p>
          )}

          {/* روایتِ صوتی — نمونهٔ صدای راوی؛ پخش فقط با زدنِ بازیکن */}
          <div className="guide-audio" data-audio-slot="guide-narration" hidden={inRoom}>
            <div className="guide-audio-copy">
              <strong>روایتِ صوتی</strong>
              <span>نمونهٔ صدای راوی — {VOICES[voice].length}</span>
            </div>

            <div className="guide-audio-row" role="group" aria-label="انتخابِ صدا">
              {(Object.keys(VOICES) as VoiceKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className="guide-audio-toggle"
                  aria-pressed={voice === key}
                  onClick={() => pickVoice(key)}
                >
                  {VOICES[key].label}
                </button>
              ))}
            </div>

            <div className="guide-audio-row">
              <button
                type="button"
                className="guide-audio-play"
                onClick={playAudio}
                disabled={playing}
              >
                <span aria-hidden="true">▶</span> پخش
              </button>
              <button
                type="button"
                className="guide-audio-play"
                onClick={pauseAudio}
                disabled={!playing}
              >
                <span aria-hidden="true">❚❚</span> نگه‌داشتن
              </button>
            </div>

            <p className="guide-audio-sample">{SAMPLE}</p>

            <audio
              ref={audioRef}
              src={VOICES[voice].src}
              preload="none"
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
            />
          </div>

          <button type="button" className="btn btn-primary btn-wide guide-cta" onClick={handleClose}>
            فهمیدم، بزن بریم
          </button>
        </article>
      </div>
    </div>
  )
}
