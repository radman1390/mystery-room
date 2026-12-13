import { useState } from 'react'
import Picker from './Picker'
import type { GameState, PlayerVoice, VoiceReason } from '../types'
import type { VoiceApi } from '../lib/voice'
import { VOICE_REASONS, reasonLabel } from '../lib/voiceReasons'

/** نشانگرِ کوچکِ صدای هر بازیکن: میکروفون، هدفون، قطع، درخواست و نوبت. */
export function VoiceBadge({
  voice,
  speaking,
  compact = false,
}: {
  voice: PlayerVoice
  speaking?: boolean
  compact?: boolean
}) {
  // ترتیبِ اهمیت: درخواستِ میزبان، بعد قطعِ میزبان، بعد نوبت، بعد وضعیتِ خودش.
  const tone = voice.request
    ? 'request'
    : voice.hostMuted
      ? 'locked'
      : voice.turn
        ? 'turn'
        : voice.silent
          ? 'silent'
          : voice.deaf
            ? 'deaf'
            : voice.mic
              ? 'mic'
              : 'off'
  const label =
    tone === 'request'
      ? `درخواستِ سکوت · ${reasonLabel(voice.request?.reason ?? '')}`
      : tone === 'locked'
        ? 'بی‌صدا، به‌خواستِ میزبان'
        : tone === 'turn'
          ? 'نوبتِ حرف زدن'
          : tone === 'silent'
            ? 'صدا قطع است'
            : tone === 'deaf'
              ? 'هدفون: بقیه را نمی‌شنود'
              : tone === 'mic'
                ? 'میکروفون باز است'
                : 'میکروفون بسته است'
  const mark =
    tone === 'request'
      ? '⏳'
      : tone === 'locked'
        ? '🔇'
        : tone === 'turn'
          ? '✋'
          : tone === 'silent'
            ? '⏻'
            : tone === 'deaf'
              ? '🎧'
              : tone === 'mic'
                ? '🎙'
                : '⌀'
  const text =
    tone === 'request'
      ? 'درخواستِ سکوت'
      : tone === 'locked'
        ? 'بی‌صدا از میزبان'
        : tone === 'turn'
          ? 'نوبت'
          : tone === 'silent'
            ? 'بی‌صدا'
            : tone === 'deaf'
              ? 'هدفون'
              : tone === 'mic'
                ? 'صدا'
                : 'بی‌میک'
  return (
    <span
      className={`vb is-${tone} ${speaking ? 'is-speaking' : ''} ${compact ? 'is-compact' : ''}`}
      title={speaking ? `${label} · الان حرف می‌زند` : label}
      aria-label={label}
      data-speaking={speaking ? '1' : '0'}
      data-tone={tone}
    >
      <span className="vb-mark" aria-hidden="true">
        {mark}
      </span>
      {!compact && <span className="vb-text">{text}</span>}
      {speaking && <span className="vb-wave" aria-hidden="true" />}
    </span>
  )
}

/** سه دکمهٔ صدای خودِ بازیکن. در هدر و در لابی یکی است. */
export default function VoiceControls({ voice, variant = 'header' }: { voice: VoiceApi; variant?: 'header' | 'panel' }) {
  const { mic, deaf, silent, speaking, supported } = voice
  const off = !supported
  const [diagOpen, setDiagOpen] = useState(false)
  return (
    <div className={`voice-dock ${variant === 'panel' ? 'is-panel' : ''} ${speaking ? 'is-speaking' : ''}`} role="group" aria-label="صدای زندهٔ بازیکن‌ها">
      {voice.needsPlayback && (
        <button type="button" className="voice-btn is-hint" onClick={voice.enablePlayback} title="مرورگر تا یک لمس، صدا را پخش نمی‌کند">
          <span aria-hidden="true">🔔</span>
          <em>شنیدن را روشن کن</em>
        </button>
      )}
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
        {voice.hostMuted
          ? 'بی‌صدا از میزبان'
          : voice.ghost && !voice.turn && !voice.isHost
            ? 'نوبتِ دیگری'
            : voice.turn
              ? 'نوبتِ تو'
              : speaking
                ? 'در حالِ حرف زدن'
                : mic
                  ? 'آماده'
                  : 'بی‌صدا'}
      </span>
      <button
        type="button"
        className="voice-btn is-diag"
        aria-expanded={diagOpen}
        onClick={() => setDiagOpen((value) => !value)}
        title="وضعیتِ اتصالِ صدا"
      >
        <span aria-hidden="true">🩺</span>
        <em>مشکل صدا؟</em>
      </button>

      {diagOpen && <VoiceDiag voice={voice} onClose={() => setDiagOpen(false)} />}
    </div>
  )
}

/** پنلِ کوچکِ عیب‌یابی: مسیرِ صدا و وضعیتِ هر بازیکن. */
export function VoiceDiag({ voice, onClose }: { voice: VoiceApi; onClose: () => void }) {
  const rows = voice.diagnostics
  const noRelay = rows.length > 0 && rows.every((row) => row.path && row.path !== 'relay')
  const anyFailed = rows.some((row) => row.connection === 'failed' || row.ice === 'failed')
  return (
    <section className="voice-diag" role="dialog" aria-label="وضعیتِ صدا">
      <header>
        <strong>وضعیتِ صدا</strong>
        <button type="button" className="voice-peer-retry" onClick={onClose}>
          بستن
        </button>
      </header>
      <p className="voice-diag-line">
        میکروفونِ من: <b>{voice.mic ? 'باز' : 'بسته'}</b>
        {voice.hostMuted ? ' · بسته‌شده از میزبان' : ''}
        {voice.silent ? ' · صدا قطع است' : ''}
      </p>
      {rows.length === 0 && <p className="voice-diag-line">هنوز بازیکنِ دیگری در اتاق نیست.</p>}
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <span className="voice-diag-name">{row.name}</span>
            <span className="voice-diag-cell">میک: {row.mic ? 'باز' : 'بسته'}</span>
            <span className="voice-diag-cell">اتصال: {row.connection}</span>
            <span className="voice-diag-cell">ICE: {row.ice}</span>
            <span className="voice-diag-cell">مسیر: {row.path || '—'}</span>
            {row.error && <span className="voice-diag-err">{row.error}</span>}
          </li>
        ))}
      </ul>
      {voice.lastError && <p className="voice-diag-err">آخرین خطا: {voice.lastError}</p>}
      {noRelay && (
        <p className="voice-diag-err">
          مسیرِ صدا از TURN (relay) نمی‌گذرد. اگر صدا نمی‌آید، یعنی شبکه اجازهٔ اتصالِ مستقیم نمی‌دهد و TURNِ عمومی
          جواب نداده. یک بار «تلاشِ دوباره» را بزن؛ اگر باز هم نشد، شبکهٔ وای‌فای/دادهٔ موبایل را عوض کن.
        </p>
      )}
      {anyFailed && (
        <p className="voice-diag-err">
          اتصال شکست. روی «تلاشِ دوباره» بزن. اگر باز هم شکست خورد، یکی از دو دستگاه پشتِ شبکهٔ سخت‌گیر است و به TURNِ
          اختصاصی نیاز دارد.
        </p>
      )}
    </section>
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

/** نشانگرِ نوبت در هدر؛ برای همه دیده می‌شود. */
export function VoiceTurnChip({ voice }: { voice: VoiceApi }) {
  if (!voice.ghost && !voice.turnName) return null
  return (
    <span
      className={`turn-chip ${voice.turn ? 'is-mine' : ''}`}
      role="status"
      aria-live="polite"
      data-turn={voice.turnName || ''}
    >
      <span aria-hidden="true">{voice.turn ? '✋' : '⏳'}</span>
      {voice.turn ? 'نوبتِ صدا: تو' : voice.turnName ? `نوبتِ صدا: ${voice.turnName}` : 'همه ساکت‌اند'}
    </span>
  )
}

/** پیام‌های رو-به-بازیکن: درخواستِ سکوت، قطعِ میزبان، و نوبت. */
export function VoiceBanners({ state, voice }: { state: GameState; voice: VoiceApi }) {
  const hostName = state.players.find((player) => player.isHost)?.name ?? 'میزبان'
  return (
    <div className="voice-banners">
      {voice.request && (
        <div className="voice-banner is-request" role="status">
          <span className="vb-ico" aria-hidden="true">⏳</span>
          <div className="vb-body">
            <p>
              <strong>{hostName}</strong> درخواست کرد یک لحظه میکروفونت را ببندی. دلیل: «{reasonLabel(voice.request.reason)}».
            </p>
            <div className="vb-actions">
              <button type="button" className="vb-btn is-main" onClick={() => voice.replyQuiet(true)}>
                باشه، ساکت شدم
              </button>
              <button type="button" className="vb-btn" onClick={() => voice.replyQuiet(false)}>
                بعداً
              </button>
            </div>
          </div>
        </div>
      )}

      {voice.hostMuted && (
        <div className="voice-banner is-locked" role="status">
          <span className="vb-ico" aria-hidden="true">🔇</span>
          <div className="vb-body">
            <p>
              <strong>{hostName}</strong> میکروفونت را بست. دلیل: «{reasonLabel(voice.hostMuteReason)}». همه را می‌شنوی و چت کار می‌کند.
            </p>
            <div className="vb-actions">
              {voice.askedUnmute ? (
                <span className="vb-note">درخواستِ باز کردن فرستاده شد.</span>
              ) : (
                <button type="button" className="vb-btn is-main" onClick={voice.askUnmute}>
                  درخواستِ باز کردن
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {voice.turn && (
        <div className="voice-banner is-turn" role="status">
          <span className="vb-ico" aria-hidden="true">✋</span>
          <div className="vb-body">
            <p>نوبتِ توست — حالا می‌توانی حرف بزنی.</p>
            <div className="vb-actions">
              <button type="button" className="vb-btn is-main" onClick={voice.toggleMic}>
                {voice.mic ? 'میکروفون را ببند' : 'میکروفون را باز کن'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** کنترل‌های میزبان: درخواستِ سکوت، قطع، «قطعِ همه» و نوبت. */
export function HostVoiceBar({ state, voice }: { state: GameState; voice: VoiceApi }) {
  const [target, setTarget] = useState('all')
  const [reason, setReason] = useState<VoiceReason>('echo')
  if (!state.you.isHost) return null

  const others = state.players.filter((player) => !player.isHost)
  const locked = others.filter((player) => player.voice.hostMuted)
  const picked = target === 'all' ? null : others.find((player) => player.id === target)

  return (
    <section className="host-voice" aria-label="کنترلِ صدای میزبان">
      <div className="hv-row">
        <div className="hv-field">
          <Picker
            label="برای"
            value={target}
            onChange={setTarget}
            options={[
              { value: 'all', label: 'همه' },
              ...others.map((player) => ({ value: player.id, label: player.name })),
            ]}
          />
        </div>
        <div className="hv-field">
          <Picker
            label="دلیل"
            value={reason}
            onChange={(next) => setReason(next as VoiceReason)}
            options={VOICE_REASONS.map((one) => ({ value: one.key, label: one.label }))}
          />
        </div>
        <button type="button" className="hv-btn" onClick={() => voice.askQuiet(target, reason)}>
          درخواستِ سکوت
        </button>
        {picked && (
          <button
            type="button"
            className="hv-btn is-danger"
            onClick={() => voice.hostMute(picked.id, reason)}
            disabled={picked.voice.hostMuted}
          >
            قطعِ صدا
          </button>
        )}
      </div>

      <div className="hv-row">
        <button
          type="button"
          className={`hv-btn ${voice.ghost ? 'is-on' : ''}`}
          aria-pressed={voice.ghost}
          onClick={() => voice.setGhost(!voice.ghost)}
        >
          {voice.ghost ? 'پایانِ قطعِ همه' : 'قطعِ همه'}
        </button>
        {voice.ghost && (
          <button type="button" className="hv-btn" onClick={() => voice.giveTurn(null)}>
            برداشتنِ نوبت
          </button>
        )}
      </div>

      {others.length > 0 && (
        <ul className="hv-turns" aria-label="نوبتِ حرف زدن">
          {others.map((player) => (
            <li key={player.id}>
              <button
                type="button"
                className={`hv-turn ${player.voice.turn ? 'is-on' : ''}`}
                aria-pressed={player.voice.turn}
                onClick={() => voice.giveTurn(player.voice.turn ? null : player.id)}
              >
                نوبتِ {player.name}
              </button>
            </li>
          ))}
        </ul>
      )}

      {(locked.length > 0 || voice.unmuteQueue.length > 0) && (
        <ul className="hv-asks" aria-label="درخواست‌های صدا">
          {locked.map((player) => (
            <li key={player.id}>
              <span>{player.name} بی‌صدا است</span>
              <button type="button" className="hv-btn is-small" onClick={() => voice.hostUnmute(player.id)}>
                باز کن
              </button>
            </li>
          ))}
          {voice.unmuteQueue.map((one) => (
            <li key={`ask-${one.playerId}`} className="is-ask">
              <span>{one.name} می‌خواهد میکروفونش باز شود</span>
              <button type="button" className="hv-btn is-small" onClick={() => voice.hostUnmute(one.playerId)}>
                باز کن
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
