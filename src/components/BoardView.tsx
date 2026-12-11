import type { BoardSnapshot } from '../types'
import { fa } from '../lib/fa'

const KIND_LABEL: Record<string, string> = {
  person: 'آدم',
  clue: 'مدرک',
  time: 'ساعت',
}

/** تختهٔ کارآگاهیِ خواندنی — همان چیزی که در چت به گروه نشان داده می‌شود. */
export default function BoardView({
  board,
  compact = false,
}: {
  board: BoardSnapshot
  compact?: boolean
}) {
  const byId = new Map(board.cards.map((card) => [card.id, card]))
  return (
    <div className={`board-view ${compact ? 'is-compact' : ''}`}>
      <div className="board-canvas" role="img" aria-label="تختهٔ کارآگاهی">
        <svg className="board-wires" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {board.links.map((link) => {
            const from = byId.get(link.from)
            const to = byId.get(link.to)
            if (!from || !to) return null
            return (
              <line
                key={`${link.from}-${link.to}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                vectorEffect="non-scaling-stroke"
              />
            )
          })}
        </svg>
        {board.cards.map((card) => (
          <div
            key={card.id}
            className={`board-card is-${card.kind}`}
            style={{ left: `${card.x}%`, top: `${card.y}%` }}
          >
            <span className="board-card-kind">{KIND_LABEL[card.kind] ?? 'مدرک'}</span>
            <span className="board-card-label">{card.label}</span>
          </div>
        ))}
      </div>
      <p className="board-view-note">
        {fa(board.cards.length)} کارت · {fa(board.links.length)} رشته — فقط خواندنی
      </p>
    </div>
  )
}
