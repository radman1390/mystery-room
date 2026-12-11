import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChatMessage, GameState } from '../types'
import { emitAck } from '../lib/socket'
import { clockOf, initials } from '../lib/fa'
import BoardView from './BoardView'

interface Props {
  state: GameState
  toast: (message: string) => void
  mode: 'public' | 'dm'
  onMode: (mode: 'public' | 'dm') => void
}

export default function Chat({ state, toast, mode, onMode }: Props) {
  const setMode = onMode
  const [peer, setPeer] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const me = state.you.id

  const others = state.players.filter((p) => p.id !== me)

  const messages = useMemo(() => {
    if (mode === 'public') {
      return state.messages.filter(
        (m) => m.kind === 'public' || m.kind === 'system' || m.kind === 'board',
      )
    }
    if (!peer) return []
    return state.messages.filter(
      (m) =>
        m.kind === 'dm' &&
        ((m.from === me && m.to === peer) || (m.from === peer && m.to === me)),
    )
  }, [state.messages, mode, peer, me])

  useEffect(() => {
    const node = listRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [messages.length, mode, peer])

  const peerName = others.find((p) => p.id === peer)?.name ?? ''

  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    if (mode === 'dm' && !peer) return
    setSending(true)
    const res =
      mode === 'public'
        ? await emitAck('chat:send', { text: body })
        : await emitAck('dm:send', { to: peer, text: body })
    setSending(false)
    if (!res.ok) {
      toast(res.error ?? 'پیام فرستاده نشد.')
      return
    }
    setText('')
  }

  const dmUnreadHint = (playerId: string) =>
    state.messages.some((m) => m.kind === 'dm' && m.from === playerId && m.to === me)

  return (
    <div className="chat">
      <div className="chat-head">
        <div className="chat-switch" role="tablist" aria-label="نوعِ گفت‌وگو">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'public'}
            className={mode === 'public' ? 'is-active' : ''}
            onClick={() => setMode('public')}
          >
            عمومی
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'dm'}
            className={mode === 'dm' ? 'is-active' : ''}
            onClick={() => setMode('dm')}
          >
            خصوصی
            {others.some((p) => dmUnreadHint(p.id)) && <span className="ping" />}
          </button>
        </div>
        {mode === 'dm' && peer && (
          <button type="button" className="chat-back" onClick={() => setPeer(null)}>
            ← همه
          </button>
        )}
      </div>

      {mode === 'dm' && !peer ? (
        <div className="dm-picker">
          <p className="dm-picker-hint">
            پیامِ خصوصی فقط برای یک نفر است. اینجا می‌توانید چیزهایی بگویید که نمی‌خواهید
            همه بشنوند.
          </p>
          <ul>
            {others.map((player) => (
              <li key={player.id}>
                <button type="button" onClick={() => setPeer(player.id)} className="dm-row">
                  <span className="avatar small" aria-hidden="true">
                    {initials(player.name)}
                  </span>
                  <span className="dm-name">{player.name}</span>
                  {dmUnreadHint(player.id) && <span className="ping" />}
                  <span className="dm-arrow">›</span>
                </button>
              </li>
            ))}
            {others.length === 0 && <li className="dm-empty">هنوز کسی در اتاق نیست.</li>}
          </ul>
        </div>
      ) : (
        <>
          {mode === 'dm' && peer && (
            <div className="dm-banner">
              <span className="dm-banner-label">خصوصی</span>
              گفت‌وگو با {peerName} — فقط شما دو نفر
            </div>
          )}

          <div className="chat-list" ref={listRef}>
            {messages.length === 0 && (
              <p className="chat-empty">
                {mode === 'public'
                  ? 'هنوز چیزی گفته نشده. اولین حرف را تو بزن.'
                  : 'اولین پیامِ خصوصی را بنویس.'}
              </p>
            )}
            {messages.map((message) =>
              message.kind === 'board' && message.board ? (
                <BoardBubble key={message.id} message={message} />
              ) : (
                <Bubble key={message.id} message={message} me={me} dmMode={mode === 'dm'} />
              ),
            )}
          </div>

          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault()
              void send()
            }}
          >
            <input
              className={`input composer-input ${mode === 'dm' ? 'is-dm' : ''}`}
              value={text}
              onChange={(event) => setText(event.target.value.slice(0, 500))}
              placeholder={mode === 'dm' ? `پیامِ خصوصی به ${peerName}` : 'چیزی بگو…'}
              maxLength={500}
              autoComplete="off"
            />
            <button
              className={`btn composer-send ${mode === 'dm' ? 'is-dm' : ''}`}
              type="submit"
              disabled={!text.trim() || sending}
            >
              بفرست
            </button>
          </form>
        </>
      )}
    </div>
  )
}

function BoardBubble({ message }: { message: ChatMessage }) {
  return (
    <div className="board-msg">
      <span className="board-msg-head">
        <strong>{message.fromName}</strong> تختهٔ کارآگاهی‌اش را نشان داد
      </span>
      {message.board && <BoardView board={message.board} compact />}
      <time>{clockOf(message.at)}</time>
    </div>
  )
}

function Bubble({ message, me, dmMode }: { message: ChatMessage; me: string; dmMode: boolean }) {
  if (message.kind === 'system') {
    return (
      <div className="sys">
        <span className="sys-mark" aria-hidden="true" />
        <span>{message.text}</span>
      </div>
    )
  }
  const mine = message.from === me
  return (
    <div className={`msg ${mine ? 'mine' : 'theirs'} ${message.kind === 'dm' ? 'dm' : ''}`}>
      {!mine && <span className="msg-who">{message.fromName}</span>}
      <div className="bubble">
        {message.kind === 'dm' && dmMode && <span className="bubble-tag">خصوصی</span>}
        <p>{message.text}</p>
        <time>{clockOf(message.at)}</time>
      </div>
    </div>
  )
}
