import type { PlayerVoice } from '../types'
import type { VoiceApi } from '../lib/voice'

/** نشانگرِ کوچکِ صدای هر بازیکن: میکروفون، هدفون، قطعِ کل، و «حرف می‌زند». */
export function VoiceBadge({
  voice,
  speaking,
  compact = false,
}: {
  voice: PlayerVoice
  speaking?: boolean
  compact?: boolean
}) {
  const label = voice.silent
    ? 'صدا قطع است'
    : voice.deaf
      ? 'هدفون: بقیه را نمی‌شنود'
      : voice.mic
        ? 'میکروفون باز است'
        : 'میکروفون بسته است'
  const mark = voice.silent ? '⏻' : voice.deaf ? '🎧' : voice.mic ? '🎙' : '⌀'
  return (
    <span
      className={`vb ${voice.silent ? 'is-silent' : ''} ${voice.mic && !voice.silent ? 'is-mic' : ''} ${
        voice.deaf && !voice.silent ? 'is-deaf' : ''
      } ${speaking ? 'is-speaking' : ''} ${compact ? 'is-compact' : ''}`}
      title={speaking ? `${label} · الان حرف می‌زند` : label}
      aria-label={label}
      data-speaking={speaking ? '1' : '0'}
    >
      <span className="vb-mark" aria-hidden="true">
        {mark}
      </span>
      {!compact && <span className="vb-text">{voice.silent ? 'بی‌صدا' : voice.deaf ? 'هدفون' : voice.mic ? 'صدا' : 'بی‌میک'}</span>}
      {speaking && <span className="vb-wave" aria-hidden="true" />}
    </span>
  )
}

/** سه دکمهٔ صدای خودِ بازیکن. در هدر و در نوارِ موبایل یکی است. */
export default function VoiceControls({ voice, variant = 'header' }: { voice: VoiceApi; variant?: 'header' | 'panel' }) {
  const { mic, deaf, silent, speaking, supported } = voice
  const off = !supported
  return (
    <div className={`voice-dock ${variant === 'panel' ? 'is-panel' : ''} ${speaking ? 'is-speaking' : ''}`} role="group" aria-label="صدای زندهٔ بازیکن‌ها">
      <button
        type="button"
        className={`voice-btn ${mic ? 'is-on' : ''}`}
        aria-pressed={mic}
        onClick={voice.toggleMic}
        disabled={off}
        title={supported ? (mic ? 'میکروفون را ببند' : 'میکروفون را باز کن') : 'این مرورگر صدای زنده ندارد'}
      >
        <span aria-hidden="true">{mic ? '🎙' : '⌀'}</span>
        <em>{mic ? 'میکروفون باز' : 'میکروفون'}</em>
      </button>
      <button
        type="button"
        className={`voice-btn ${deaf ? 'is-on' : ''}`}
        aria-pressed={deaf}
        onClick={voice.toggleDeaf}
        disabled={off}
        title={deaf ? 'شنیدنِ بقیه را باز کن' : 'شنیدنِ بقیه را قطع کن (میکروفون خودت باز می‌ماند)'}
      >
        <span aria-hidden="true">🎧</span>
        <em>{deaf ? 'هدفون روشن' : 'هدفون'}</em>
      </button>
      <button
        type="button"
        className={`voice-btn is-danger ${silent ? 'is-on' : ''}`}
        aria-pressed={silent}
        onClick={voice.toggleSilent}
        disabled={off}
        title={silent ? 'همهٔ صدا را برگردان' : 'همهٔ صدا را قطع کن'}
      >
        <span aria-hidden="true">⏻</span>
        <em>{silent ? 'صدا قطع' : 'قطعِ صدا'}</em>
      </button>
      <span className={`voice-self ${speaking ? 'is-speaking' : ''}`} title="وضعیتِ صدای تو">
        <span className="voice-self-dot" aria-hidden="true" />
        {speaking ? 'در حالِ حرف زدن' : mic ? 'آماده' : 'بی‌صدا'}
      </span>
    </div>
  )
}

/** ردیفِ کوتاهِ وضعیتِ بقیه، برای زیرِ دکمه‌ها. */
export function VoicePeers({ voice }: { voice: VoiceApi }) {
  if (voice.peers.length === 0) return null
  return (
    <ul className="voice-peers" aria-label="وضعیتِ صدای بازیکن‌ها">
      {voice.peers.map((peer) => (
        <li key={peer.id} className={peer.speaking ? 'is-speaking' : ''} data-level={peer.level} data-status={peer.status}>
          <span className="voice-peer-name">{peer.name}</span>
          <span className={`voice-peer-state is-${peer.status}`}>
            {peer.status === 'live' ? 'وصل' : peer.status === 'failed' ? 'وصل نشد' : 'در حالِ اتصال…'}
          </span>
          {peer.status === 'failed' && (
            <button type="button" className="voice-peer-retry" onClick={peer.retry}>
              تلاشِ دوباره
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}
