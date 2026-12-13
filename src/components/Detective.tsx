import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { BoardSnapshot, GameState } from '../types'
import { emitAck } from '../lib/socket'
import { reportWork } from '../lib/account'
import Picker from './Picker'
import { fa } from '../lib/fa'
import {
  HL_COLORS,
  ROOMS,
  TIME_SLOTS,
  newId,
  splitHighlights,
  useDetective,
  type BoardCard,
  type BoardKind,
  type HlColor,
  type Highlight,
  type RoomId,
} from '../lib/detective'

type Tab = 'docs' | 'notes' | 'map' | 'board' | 'time'

const TABS: { id: Tab; label: string; mark: string }[] = [
  { id: 'docs', label: 'مدارک', mark: '❖' },
  { id: 'notes', label: 'یادداشت', mark: '✎' },
  { id: 'map', label: 'نقشه', mark: '⌗' },
  { id: 'board', label: 'تخته', mark: '◎' },
  { id: 'time', label: 'خط زمان', mark: '◷' },
]

interface Props {
  state: GameState
  onClose: () => void
  toast: (message: string) => void
}

export default function Detective({ state, onClose, toast }: Props) {
  const { data, update } = useDetective(state.code, state.you.id)
  const [tab, setTab] = useState<Tab>('docs')

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [onClose])

  return (
    <div className="det-scrim" role="presentation" onClick={onClose}>
      <aside
        className="detective"
        role="dialog"
        aria-modal="true"
        aria-label="دفتر کارآگاه"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="det-head">
          <div>
            <span className="kicker">دفترِ کارآگاه</span>
            <h2>کارِ خصوصیِ {state.you.name}</h2>
            <p className="det-sub">فقط تو این‌ها را می‌بینی. روی همین دستگاه می‌ماند.</p>
          </div>
          <button type="button" className="det-close" onClick={onClose} aria-label="بستنِ دفتر">
            ×
          </button>
        </header>

        <nav className="det-tabs" role="tablist" aria-label="ابزارهای دفتر">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? 'is-active' : ''}
              onClick={() => setTab(item.id)}
            >
              <span aria-hidden="true">{item.mark}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="det-body">
          {tab === 'docs' && (
            <DocsTab state={state} highlights={data.highlights} notes={data.notes} update={update} />
          )}
          {tab === 'notes' && <NotesTab notes={data.notes} update={update} />}
          {tab === 'map' && <MapTab pins={data.pins} links={data.links} update={update} />}
          {tab === 'board' && (
            <BoardTab
              state={state}
              cards={data.cards}
              links={data.boardLinks}
              update={update}
              toast={toast}
            />
          )}
          {tab === 'time' && (
            <TimeTab state={state} items={data.timeline} update={update} />
          )}
        </div>
      </aside>
    </div>
  )
}

/* ------------------------------------------------------------------ مدارک */

type Update = ReturnType<typeof useDetective>['update']

interface SelectionInfo {
  fid: string
  slot: number
  start: number
  end: number
  quote: string
}

function hostOf(node: Node | null): HTMLElement | null {
  if (!node) return null
  const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as HTMLElement)
  return element?.closest<HTMLElement>('[data-hltext="1"]') ?? null
}

function offsetsIn(host: HTMLElement, range: Range): { start: number; end: number } {
  const probe = document.createRange()
  probe.selectNodeContents(host)
  try {
    probe.setEnd(range.startContainer, range.startOffset)
  } catch {
    return { start: 0, end: 0 }
  }
  const start = probe.toString().length
  probe.selectNodeContents(host)
  try {
    probe.setEnd(range.endContainer, range.endOffset)
  } catch {
    return { start, end: start }
  }
  return { start, end: probe.toString().length }
}

function DocsTab({
  state,
  highlights,
  notes,
  update,
}: {
  state: GameState
  highlights: Highlight[]
  notes: ReturnType<typeof useDetective>['data']['notes']
  update: Update
}) {
  const [selection, setSelection] = useState<SelectionInfo | null>(null)
  const [openHl, setOpenHl] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState('')
  const docsRef = useRef<HTMLDivElement>(null)

  const fragments = state.you.card
  const open = highlights.find((one) => one.id === openHl) ?? null

  // دیدنِ هر مدرک یک بار به سرور خبر داده می‌شود؛ امتیازش را سرور حساب می‌کند.
  const reported = useRef(new Set<string>())
  useEffect(() => {
    for (const fragment of fragments) {
      const key = `${state.code}:${state.you.id}:${fragment.id}`
      if (reported.current.has(key)) continue
      reported.current.add(key)
      reportWork('clue', fragment.id)
    }
  }, [fragments, state.code, state.you.id])
  const openNote = open ? notes.find((note) => note.hlId === open.id) ?? null : null

  useEffect(() => {
    setDraft(openNote?.text ?? '')
  }, [openHl, openNote?.id])

  const readSelection = () => {
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelection(null)
      return
    }
    const range = sel.getRangeAt(0)
    const startHost = hostOf(range.startContainer)
    const endHost = hostOf(range.endContainer)
    if (!startHost || startHost !== endHost) {
      setSelection(null)
      return
    }
    if (!docsRef.current?.contains(startHost)) return
    const { start, end } = offsetsIn(startHost, range)
    const text = startHost.textContent ?? ''
    const quote = text.slice(start, end).trim()
    if (end - start < 2 || !quote) {
      setSelection(null)
      return
    }
    setSelection({
      fid: startHost.dataset.fid ?? '',
      slot: Number(startHost.dataset.slot ?? 0),
      start,
      end,
      quote,
    })
  }

  const colorize = (color: HlColor) => {
    if (!selection) return
    const already = highlights.find(
      (one) =>
        one.fid === selection.fid &&
        one.slot === selection.slot &&
        one.start < selection.end &&
        selection.start < one.end,
    )
    if (already) {
      setStatus('این تکه از قبل هایلایت شده است. اول آن را بردار.')
      return
    }
    const highlight: Highlight = {
      id: newId('hl'),
      fid: selection.fid,
      slot: selection.slot,
      start: selection.start,
      end: selection.end,
      quote: selection.quote,
      color,
      at: Date.now(),
    }
    update((current) => ({ ...current, highlights: [...current.highlights, highlight] }))
    reportWork('highlight', highlight.id)
    window.getSelection()?.removeAllRanges()
    setSelection(null)
    setStatus('هایلایت ثبت شد. روی هایلایت بزن تا یادداشت وصل کنی.')
  }

  const saveNote = () => {
    if (!open) return
    const text = draft.trim()
    if (!text) return
    update((current) => {
      const exists = current.notes.find((note) => note.hlId === open.id)
      if (exists) {
        return {
          ...current,
          notes: current.notes.map((note) =>
            note.id === exists.id ? { ...note, text, at: Date.now() } : note,
          ),
        }
      }
      reportWork('note')
      return { ...current, notes: [...current.notes, { id: newId('n'), text, at: Date.now(), hlId: open.id }] }
    })
    setStatus('یادداشت به هایلایت وصل شد.')
  }

  const removeHighlight = (id: string) => {
    update((current) => ({
      ...current,
      highlights: current.highlights.filter((one) => one.id !== id),
      notes: current.notes.filter((note) => note.hlId !== id),
    }))
    setOpenHl(null)
  }

  const docHighlights = (fid: string, slot: number) =>
    highlights.filter((one) => one.fid === fid && one.slot === slot)

  return (
    <div className="det-docs" ref={docsRef} onMouseUp={readSelection} onKeyUp={readSelection} onTouchEnd={() => window.setTimeout(readSelection, 120)}>
      {fragments.length === 0 ? (
        <p className="det-empty">
          مدرکی هنوز دستت نیست. کارت‌های شخصی در پردهٔ دوم پخش می‌شوند؛ تا آن موقع از یادداشت، نقشه و
          خط زمان استفاده کن.
        </p>
      ) : (
        <p className="det-guide-line">
          متن را با انگشت یا موس انتخاب کن، بعد رنگ را بزن: زرد = مهم، قرمز = مشکوک، آبی = ساعت.
        </p>
      )}

      {fragments.map((fragment) => (
        <article className="det-doc" key={fragment.id}>
          <header>
            <span className="kicker">{fragment.eyebrow}</span>
            <h3>{fragment.title}</h3>
          </header>
          {fragment.intro && (
            <p className="det-para" data-hltext="1" data-fid={fragment.id} data-slot="-1">
              <MarkedText text={fragment.intro} highlights={docHighlights(fragment.id, -1)} onPick={setOpenHl} />
            </p>
          )}
          <div className="det-blocks">
            {fragment.blocks.map((block, index) => {
              const marks = docHighlights(fragment.id, index)
              const body = <MarkedText text={block.text} highlights={marks} onPick={setOpenHl} />
              const attrs = { 'data-hltext': '1', 'data-fid': fragment.id, 'data-slot': String(index) }
              if (block.t === 'log') {
                return (
                  <div className="det-block is-log" key={index}>
                    <span className="det-block-label" dir="ltr">
                      {block.label}
                    </span>
                    <p {...attrs}>{body}</p>
                  </div>
                )
              }
              if (block.t === 'fact') {
                return (
                  <div className="det-block is-fact" key={index}>
                    <span className="det-block-label">{block.label}</span>
                    <p {...attrs}>{body}</p>
                  </div>
                )
              }
              if (block.t === 'quote') {
                return (
                  <blockquote className="det-block is-quote" key={index}>
                    <p {...attrs}>{body}</p>
                  </blockquote>
                )
              }
              return (
                <p className={`det-block ${block.t === 'note' ? 'is-note' : ''}`} key={index} {...attrs}>
                  {body}
                </p>
              )
            })}
          </div>
          {fragment.closing && (
            <p className="det-closing" data-hltext="1" data-fid={fragment.id} data-slot="-2">
              <MarkedText text={fragment.closing} highlights={docHighlights(fragment.id, -2)} onPick={setOpenHl} />
            </p>
          )}
        </article>
      ))}

      {open && (
        <div className="det-note-sheet">
          <div className="det-note-head">
            <span className="kicker">یادداشت روی «{open.quote.slice(0, 48)}»</span>
            <button type="button" className="det-link-btn" onClick={() => setOpenHl(null)}>
              بستن
            </button>
          </div>
          <textarea
            className="det-textarea"
            value={draft}
            onChange={(event) => setDraft(event.target.value.slice(0, 400))}
            placeholder="این جمله چرا مهم است؟"
            rows={3}
          />
          <div className="det-note-actions">
            <button type="button" className="btn btn-primary det-small" onClick={saveNote} disabled={!draft.trim()}>
              ذخیرهٔ یادداشت
            </button>
            <button type="button" className="det-danger" onClick={() => removeHighlight(open.id)}>
              حذفِ هایلایت
            </button>
          </div>
        </div>
      )}

      <section className="det-hl-list">
        <h4>
          هایلایت‌های تو <span>{fa(highlights.length)}</span>
        </h4>
        {highlights.length === 0 && <p className="det-muted">هنوز چیزی هایلایت نکرده‌ای.</p>}
        <ul>
          {[...highlights]
            .sort((a, b) => b.at - a.at)
            .map((highlight) => {
              const note = notes.find((one) => one.hlId === highlight.id)
              return (
                <li key={highlight.id}>
                  <span className={`det-hl-dot is-${highlight.color}`} aria-hidden="true" />
                  <button type="button" className="det-hl-row" onClick={() => setOpenHl(highlight.id)}>
                    <span className="det-hl-quote">{highlight.quote}</span>
                    <em>
                      {HL_COLORS.find((one) => one.id === highlight.color)?.label}
                      {note ? ' · یادداشت دارد' : ''}
                    </em>
                  </button>
                </li>
              )
            })}
        </ul>
      </section>

      {selection && (
        <div className="det-picker">
          <span className="det-picker-quote">«{selection.quote.slice(0, 60)}»</span>
          <div className="det-picker-colors">
            {HL_COLORS.map((color) => (
              <button
                key={color.id}
                type="button"
                className={`det-color is-${color.id}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => colorize(color.id)}
              >
                {color.label}
              </button>
            ))}
            <button type="button" className="det-link-btn" onClick={() => setSelection(null)}>
              لغو
            </button>
          </div>
        </div>
      )}

      {status && (
        <p className="det-status" role="status">
          {status}
        </p>
      )}
    </div>
  )
}

function MarkedText({
  text,
  highlights,
  onPick,
}: {
  text: string
  highlights: Highlight[]
  onPick: (id: string) => void
}) {
  const parts = splitHighlights(text, highlights)
  return (
    <>
      {parts.map((part, index) =>
        part.hl ? (
          <mark
            key={index}
            className={`det-mark is-${part.hl.color}`}
            title="برای دیدن یا نوشتنِ یادداشت بزن"
            onClick={() => onPick(part.hl!.id)}
          >
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  )
}

/* --------------------------------------------------------------- یادداشت */

function NotesTab({ notes, update }: { notes: ReturnType<typeof useDetective>['data']['notes']; update: Update }) {
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [editText, setEditText] = useState('')

  const add = () => {
    const text = draft.trim()
    if (!text) return
    update((current) => ({ ...current, notes: [{ id: newId('n'), text, at: Date.now() }, ...current.notes] }))
    reportWork('note')
    setDraft('')
  }

  const saveEdit = () => {
    if (!editing) return
    const text = editText.trim()
    update((current) => ({
      ...current,
      notes: text
        ? current.notes.map((note) => (note.id === editing ? { ...note, text, at: Date.now() } : note))
        : current.notes.filter((note) => note.id !== editing),
    }))
    setEditing(null)
    setEditText('')
  }

  const remove = (id: string) => {
    update((current) => ({ ...current, notes: current.notes.filter((note) => note.id !== id) }))
  }

  return (
    <div className="det-notes">
      <p className="det-guide-line">هر چیزی که به ذهنت می‌رسد را بنویس؛ فقط خودت می‌بینی.</p>
      <textarea
        className="det-textarea"
        value={draft}
        onChange={(event) => setDraft(event.target.value.slice(0, 600))}
        placeholder="یادداشتِ تازه…"
        rows={3}
      />
      <button type="button" className="btn btn-primary det-small" onClick={add} disabled={!draft.trim()}>
        افزودنِ یادداشت
      </button>

      <ul className="det-note-list">
        {notes.length === 0 && <li className="det-muted">هنوز یادداشتی نیست.</li>}
        {[...notes]
          .sort((a, b) => b.at - a.at)
          .map((note) => (
            <li key={note.id}>
              {editing === note.id ? (
                <>
                  <textarea
                    className="det-textarea"
                    value={editText}
                    onChange={(event) => setEditText(event.target.value.slice(0, 600))}
                    rows={3}
                  />
                  <div className="det-note-actions">
                    <button type="button" className="btn btn-primary det-small" onClick={saveEdit}>
                      ذخیره
                    </button>
                    <button type="button" className="det-link-btn" onClick={() => setEditing(null)}>
                      لغو
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {note.hlId && <span className="det-note-tag">وصل به یک هایلایت</span>}
                  <p className="det-note-text">{note.text}</p>
                  <div className="det-note-actions">
                    <button
                      type="button"
                      className="det-link-btn"
                      onClick={() => {
                        setEditing(note.id)
                        setEditText(note.text)
                      }}
                    >
                      ویرایش
                    </button>
                    <button type="button" className="det-danger" onClick={() => remove(note.id)}>
                      حذف
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
      </ul>
    </div>
  )
}

/* ------------------------------------------------------------------ نقشه */

const ROOM_RECT: Record<RoomId, { x: number; y: number; w: number; h: number }> = {
  study: { x: 24, y: 26, w: 110, h: 66 },
  hall: { x: 134, y: 26, w: 84, h: 66 },
  kitchen: { x: 218, y: 26, w: 96, h: 66 },
  salon: { x: 128, y: 116, w: 138, h: 58 },
  garden: { x: 24, y: 116, w: 104, h: 58 },
}

const roomCenter = (room: RoomId) => {
  const rect = ROOM_RECT[room]
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }
}

function MapTab({
  pins,
  links,
  update,
}: {
  pins: ReturnType<typeof useDetective>['data']['pins']
  links: ReturnType<typeof useDetective>['data']['links']
  update: Update
}) {
  const [from, setFrom] = useState<RoomId>('study')
  const [to, setTo] = useState<RoomId>('hall')
  const [time, setTime] = useState('')

  const addPin = (room: RoomId) => {
    update((current) => ({
      ...current,
      pins: [...current.pins, { id: newId('pin'), room, label: '' }],
    }))
  }

  const renamePin = (id: string, label: string) => {
    update((current) => ({
      ...current,
      pins: current.pins.map((pin) => (pin.id === id ? { ...pin, label: label.slice(0, 40) } : pin)),
    }))
  }

  const removePin = (id: string) => {
    update((current) => ({ ...current, pins: current.pins.filter((pin) => pin.id !== id) }))
  }

  const addLink = () => {
    if (from === to) return
    update((current) => ({
      ...current,
      links: [...current.links, { id: newId('l'), from, to, time: time.trim().slice(0, 24) }],
    }))
    setTime('')
  }

  const removeLink = (id: string) => {
    update((current) => ({ ...current, links: current.links.filter((link) => link.id !== id) }))
  }

  return (
    <div className="det-map">
      <p className="det-guide-line">
        نقشهٔ عمارت. روی هر اتاق پین بگذار، یا دو اتاق را با یک خط و یک زمان به هم وصل کن.
      </p>

      <div className="paper-map">
        <svg viewBox="0 0 340 200" role="img" aria-label="نقشهٔ عمارت کاج">
          <rect x="14" y="16" width="312" height="176" rx="6" className="map-paper" />
          {ROOMS.map((room) => {
            const rect = ROOM_RECT[room.id]
            return (
              <g key={room.id}>
                <rect x={rect.x} y={rect.y} width={rect.w} height={rect.h} className="map-room" />
                <text x={rect.x + rect.w / 2} y={rect.y + rect.h / 2 + 4} className="map-room-label" textAnchor="middle">
                  {room.short}
                </text>
              </g>
            )
          })}
          <path d="M24 106 H326" className="map-wall" />
          <path d="M134 92 H218" className="map-door" />
          <path d="M196 116 V92" className="map-door" />
          <text x="30" y="188" className="map-caption">
            عمارت کاج — نقشهٔ دستیِ شبِ حادثه
          </text>
          {links.map((link) => {
            const a = roomCenter(link.from)
            const b = roomCenter(link.to)
            const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
            return (
              <g key={link.id} className="map-link">
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
                <circle cx={mid.x} cy={mid.y} r="9" className="map-link-time-bg" />
                <text x={mid.x} y={mid.y + 3} textAnchor="middle" className="map-link-time">
                  {link.time || '—'}
                </text>
              </g>
            )
          })}
          {pins.map((pin, index) => {
            const center = roomCenter(pin.room)
            const sameRoom = pins.slice(0, index).filter((one) => one.room === pin.room).length
            const px = center.x + (sameRoom % 3) * 12 - 10
            const py = center.y - 22 - Math.floor(sameRoom / 3) * 11
            return (
              <g key={pin.id} className="map-pin">
                <circle cx={px} cy={py} r="6" />
                <circle cx={px} cy={py} r="2" className="map-pin-core" />
                {pin.label && (
                  <text x={px} y={py - 9} textAnchor="middle" className="map-pin-label">
                    {pin.label}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      </div>

      <section className="det-section">
        <h4>پین‌ها</h4>
        <div className="det-room-row">
          {ROOMS.map((room) => (
            <button key={room.id} type="button" className="det-room-chip" onClick={() => addPin(room.id)}>
              + {room.short}
            </button>
          ))}
        </div>
        <ul className="det-pin-list">
          {pins.length === 0 && <li className="det-muted">هنوز پینی گذاشته نشده.</li>}
          {pins.map((pin) => (
            <li key={pin.id}>
              <span className="det-pin-room">{ROOMS.find((room) => room.id === pin.room)?.short}</span>
              <input
                className="det-input"
                value={pin.label}
                onChange={(event) => renamePin(pin.id, event.target.value)}
                placeholder="برچسب (اختیاری)"
                maxLength={40}
              />
              <button type="button" className="det-danger" onClick={() => removePin(pin.id)}>
                حذف
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="det-section">
        <h4>خط بین دو اتاق</h4>
        <div className="det-link-form">
          <Picker
            label="از"
            value={from}
            onChange={(next) => setFrom(next as RoomId)}
            options={ROOMS.map((room) => ({ value: room.id, label: room.label }))}
          />
          <Picker
            label="به"
            value={to}
            onChange={(next) => setTo(next as RoomId)}
            options={ROOMS.map((room) => ({ value: room.id, label: room.label }))}
          />
          <label>
            زمان
            <input
              className="det-input"
              value={time}
              onChange={(event) => setTime(event.target.value.slice(0, 24))}
              placeholder="مثلاً ۲۲:۰۵"
            />
          </label>
        </div>
        <div className="det-time-chips">
          {TIME_SLOTS.map((slot) => (
            <button key={slot.id} type="button" className="det-room-chip" onClick={() => setTime(slot.label)}>
              {slot.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-primary det-small"
          onClick={addLink}
          disabled={from === to}
        >
          کشیدنِ خط
        </button>
        <ul className="det-pin-list">
          {links.length === 0 && <li className="det-muted">هنوز خطی کشیده نشده.</li>}
          {links.map((link) => (
            <li key={link.id}>
              <span className="det-pin-room">
                {ROOMS.find((room) => room.id === link.from)?.short} ←{' '}
                {ROOMS.find((room) => room.id === link.to)?.short}
              </span>
              <span className="det-link-time-text">{link.time || 'بی‌زمان'}</span>
              <button type="button" className="det-danger" onClick={() => removeLink(link.id)}>
                حذف
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ تخته */

function BoardTab({
  state,
  cards,
  links,
  update,
  toast,
}: {
  state: GameState
  cards: BoardCard[]
  links: ReturnType<typeof useDetective>['data']['boardLinks']
  update: Update
  toast: (message: string) => void
}) {
  const canvasRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<{ id: string; x: number; y: number } | null>(null)
  const dragInfo = useRef<{ id: string; startX: number; startY: number; ox: number; oy: number; moved: boolean } | null>(null)
  const movedRef = useRef(false)
  const [linkMode, setLinkMode] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [sharing, setSharing] = useState(false)
  const [shared, setShared] = useState(false)

  const clues = useMemo(() => state.you.card.map((fragment) => fragment.title), [state.you.card])
  const persons = useMemo(() => state.case.suspects.map((suspect) => suspect.name), [state.case.suspects])
  const times = TIME_SLOTS.map((slot) => slot.label)

  const addCard = (kind: BoardKind, label: string) => {
    update((current) => {
      const index = current.cards.length
      const x = 22 + (index % 3) * 28
      const y = 20 + Math.floor(index / 3) * 22
      return {
        ...current,
        cards: [
          ...current.cards,
          { id: newId('c'), kind, label: label.slice(0, 40), x: Math.min(80, x), y: Math.min(84, y) },
        ],
      }
    })
  }

  const removeCard = (id: string) => {
    update((current) => ({
      ...current,
      cards: current.cards.filter((card) => card.id !== id),
      boardLinks: current.boardLinks.filter((link) => link.from !== id && link.to !== id),
    }))
    if (pending === id) setPending(null)
  }

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>, card: BoardCard) => {
    if ((event.target as HTMLElement).closest('.board-card-x')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragInfo.current = {
      id: card.id,
      startX: event.clientX,
      startY: event.clientY,
      ox: card.x,
      oy: card.y,
      moved: false,
    }
    setDragging({ id: card.id, x: card.x, y: card.y })
  }

  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const info = dragInfo.current
    const box = canvasRef.current
    if (!info || !box) return
    const rect = box.getBoundingClientRect()
    const dx = ((event.clientX - info.startX) / rect.width) * 100
    const dy = ((event.clientY - info.startY) / rect.height) * 100
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) info.moved = true
    setDragging({
      id: info.id,
      x: Math.max(16, Math.min(84, info.ox + dx)),
      y: Math.max(14, Math.min(86, info.oy + dy)),
    })
  }

  const endDrag = () => {
    const info = dragInfo.current
    dragInfo.current = null
    movedRef.current = Boolean(info?.moved)
    if (!info || !dragging) {
      setDragging(null)
      return
    }
    if (info.moved) {
      const position = { x: Math.round(dragging.x * 10) / 10, y: Math.round(dragging.y * 10) / 10 }
      update((current) => ({
        ...current,
        cards: current.cards.map((card) => (card.id === info.id ? { ...card, ...position } : card)),
      }))
    }
    setDragging(null)
  }

  const pickCard = (id: string) => {
    if (!linkMode) return
    if (!pending) {
      setPending(id)
      return
    }
    if (pending === id) {
      setPending(null)
      return
    }
    const exists = links.some(
      (link) => (link.from === pending && link.to === id) || (link.from === id && link.to === pending),
    )
    if (!exists) {
      update((current) => ({
        ...current,
        boardLinks: [...current.boardLinks, { id: newId('bl'), from: pending, to: id }],
      }))
    }
    setPending(null)
  }

  const removeLink = (id: string) => {
    update((current) => ({ ...current, boardLinks: current.boardLinks.filter((link) => link.id !== id) }))
  }

  const share = async () => {
    if (cards.length === 0) {
      toast('اول یک کارت روی تخته بگذار.')
      return
    }
    const board: BoardSnapshot = {
      cards: cards.map((card) => ({
        id: card.id,
        kind: card.kind,
        label: card.label,
        x: Math.round(card.x),
        y: Math.round(card.y),
      })),
      links: links.map((link) => ({ from: link.from, to: link.to })),
    }
    setSharing(true)
    const res = await emitAck('board:share', { board })
    setSharing(false)
    if (!res.ok) {
      toast(res.error ?? 'تخته نشان داده نشد.')
      return
    }
    setShared(true)
    toast('تختهٔ تو، فقط خواندنی، در چتِ گروه رفت.')
  }

  const byId = new Map(cards.map((card) => [card.id, card]))

  return (
    <div className="det-board">
      <p className="det-guide-line">
        کارت بچین، با رشته به هم وصل کن. این تخته خصوصی است؛ با دکمهٔ پایین می‌توانی نسخهٔ خواندنی‌اش را
        به گروه نشان بدهی.
      </p>

      <div className="det-board-tools">
        <button
          type="button"
          className={`det-tool ${linkMode ? 'is-on' : ''}`}
          onClick={() => {
            setLinkMode((value) => !value)
            setPending(null)
          }}
        >
          {linkMode ? 'قطعِ رشته' : 'رشته‌کشی'}
        </button>
        {linkMode && (
          <span className="det-tool-hint">
            {pending ? 'کارتِ دوم را بزن.' : 'دو کارت را پشتِ سرِ هم بزن.'}
          </span>
        )}
      </div>

      <div
        className={`board-canvas det-canvas ${linkMode ? 'is-linking' : ''}`}
        ref={canvasRef}
      >
        <svg className="board-wires" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {links.map((link) => {
            const a = byId.get(link.from)
            const b = byId.get(link.to)
            if (!a || !b) return null
            return (
              <line key={link.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} vectorEffect="non-scaling-stroke" />
            )
          })}
        </svg>

        {cards.map((card) => {
          const position = dragging?.id === card.id ? dragging : card
          return (
            <div
              key={card.id}
              className={`board-card is-${card.kind} ${pending === card.id ? 'is-pending' : ''}`}
              style={{ left: `${position.x}%`, top: `${position.y}%` }}
              onPointerDown={(event) => startDrag(event, card)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onClick={() => {
                if (movedRef.current) {
                  movedRef.current = false
                  return
                }
                pickCard(card.id)
              }}
            >
              <button
                type="button"
                className="board-card-x"
                onClick={(event) => {
                  event.stopPropagation()
                  removeCard(card.id)
                }}
                aria-label={`برداشتنِ ${card.label}`}
              >
                ×
              </button>
              <span className="board-card-kind">
                {card.kind === 'person' ? 'آدم' : card.kind === 'clue' ? 'مدرک' : 'ساعت'}
              </span>
              <span className="board-card-label">{card.label}</span>
            </div>
          )
        })}

        {cards.length === 0 && <p className="board-empty">تخته خالی است. از پایین کارت اضافه کن.</p>}
      </div>

      <div className="det-card-add">
        <section>
          <h5>آدم‌ها</h5>
          <div className="det-room-row">
            {persons.map((name) => (
              <button key={name} type="button" className="det-room-chip" onClick={() => addCard('person', name)}>
                + {name}
              </button>
            ))}
          </div>
        </section>
        <section>
          <h5>مدرک‌ها</h5>
          <div className="det-room-row">
            {clues.length === 0 && <span className="det-muted">مدرکی در دست نیست.</span>}
            {clues.map((title) => (
              <button key={title} type="button" className="det-room-chip" onClick={() => addCard('clue', title)}>
                + {title}
              </button>
            ))}
          </div>
        </section>
        <section>
          <h5>ساعت‌ها</h5>
          <div className="det-room-row">
            {times.map((label) => (
              <button key={label} type="button" className="det-room-chip" onClick={() => addCard('time', label)}>
                + {label}
              </button>
            ))}
          </div>
        </section>
      </div>

      {links.length > 0 && (
        <ul className="det-pin-list">
          {links.map((link) => (
            <li key={link.id}>
              <span className="det-pin-room">
                {byId.get(link.from)?.label ?? '—'} ← {byId.get(link.to)?.label ?? '—'}
              </span>
              <button type="button" className="det-danger" onClick={() => removeLink(link.id)}>
                حذف
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="det-share">
        <button type="button" className="btn btn-primary det-small" onClick={() => void share()} disabled={sharing}>
          {sharing ? 'در حالِ فرستادن…' : 'نشان دادن به گروه'}
        </button>
        <span className="det-share-note">
          {shared ? 'فرستاده شد. در چتِ عمومی ببینش.' : 'گروه فقط یک عکسِ خواندنی از تخته می‌بیند.'}
        </span>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------- خط زمان */

function TimeTab({
  state,
  items,
  update,
}: {
  state: GameState
  items: ReturnType<typeof useDetective>['data']['timeline']
  update: Update
}) {
  const [selected, setSelected] = useState('')
  const [custom, setCustom] = useState('')
  const evidence = useMemo(() => {
    const titles = state.you.card.map((fragment) => fragment.title)
    const facts = state.you.card.flatMap((fragment) =>
      fragment.blocks.filter((block) => block.t === 'fact' && block.label).map((block) => block.label as string),
    )
    return Array.from(new Set([...titles, ...facts]))
  }, [state.you.card])

  const counts = new Map<string, number>()
  items.forEach((item) => counts.set(item.label, (counts.get(item.label) ?? 0) + 1))

  const add = (time: string, label: string) => {
    const clean = label.trim().slice(0, 80)
    if (!clean) return
    update((current) => ({ ...current, timeline: [...current.timeline, { id: newId('t'), time, label: clean }] }))
  }

  const remove = (id: string) => {
    update((current) => ({ ...current, timeline: current.timeline.filter((item) => item.id !== id) }))
  }

  return (
    <div className="det-time">
      <p className="det-guide-line">
        شاهد را روی ساعتِ خودش بگذار. اگر یک شاهد زیر دو ساعت بیفتد، کنارش «تناقض» می‌خورد.
      </p>

      <div className="det-evidence">
        <span className="det-evidence-label">شواهدِ تو</span>
        <div className="det-room-row">
          {evidence.map((label) => (
            <button
              key={label}
              type="button"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData('text/plain', label)
                setSelected(label)
              }}
              className={`det-evidence-chip ${selected === label ? 'is-on' : ''}`}
              onClick={() => setSelected(label === selected ? '' : label)}
            >
              {label}
            </button>
          ))}
          {evidence.length === 0 && <span className="det-muted">مدرکی در دست نیست.</span>}
        </div>
        <div className="det-custom-row">
          <input
            className="det-input"
            value={custom}
            onChange={(event) => setCustom(event.target.value.slice(0, 80))}
            placeholder="شاهدِ دستی…"
          />
          <button
            type="button"
            className="det-room-chip"
            onClick={() => {
              setSelected(custom.trim())
              setCustom('')
            }}
            disabled={!custom.trim()}
          >
            انتخاب
          </button>
        </div>
      </div>

      <div className="det-slots">
        {TIME_SLOTS.map((slot) => {
          const mine = items.filter((item) => item.time === slot.id)
          return (
            <section
              key={slot.id}
              className="det-slot"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault()
                const label = event.dataTransfer.getData('text/plain') || selected
                if (label) add(slot.id, label)
              }}
              onClick={() => {
                if (selected) {
                  add(slot.id, selected)
                  setSelected('')
                }
              }}
            >
              <header>
                <strong>{slot.label}</strong>
                <span>{slot.hint}</span>
              </header>
              <ul>
                {mine.map((item) => {
                  const contradiction = (counts.get(item.label) ?? 0) > 1
                  return (
                    <li key={item.id} className={contradiction ? 'is-contradiction' : ''}>
                      <span>{item.label}</span>
                      {contradiction && <em>تناقض</em>}
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation()
                          remove(item.id)
                        }}
                        aria-label="برداشتنِ شاهد"
                      >
                        ×
                      </button>
                    </li>
                  )
                })}
                {mine.length === 0 && <li className="det-slot-empty">خالی — یک شاهد از بالا بکش یا انتخاب کن.</li>}
              </ul>
            </section>
          )
        })}
      </div>

      {selected && <p className="det-status">شاهدِ انتخابی: «{selected}» — روی یکی از ساعت‌ها بزن.</p>}
    </div>
  )
}
