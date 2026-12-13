import { fa } from '../lib/fa'
import type { WeeklyBoard } from '../lib/account'

interface Props {
  board: WeeklyBoard | null
  onRetry?: () => void
}

const MEDALS = ['۱', '۲', '۳']

export default function Leaderboard({ board, onRetry }: Props) {
  return (
    <section className="ac-board" aria-label="جدولِ هفتگی">
      <header className="ac-board-head">
        <div>
          <span className="ac-kicker">لیدربردِ هفتگی</span>
          <h2>ده نفرِ اولِ این هفته</h2>
        </div>
        <span className="ac-week">هر شنبه ۰۰:۰۰ به وقتِ تهران صفر می‌شود</span>
      </header>

      {!board ? (
        <p className="ac-muted">
          جدول در حالِ آمدن است…{' '}
          {onRetry && (
            <button type="button" className="ac-link" onClick={onRetry}>
              دوباره
            </button>
          )}
        </p>
      ) : board.top.length === 0 ? (
        <p className="ac-muted">این هفته هنوز کسی امتیاز نگرفته. اولین نفر باش.</p>
      ) : (
        <ol className="ac-rows">
          {board.top.map((row) => (
            <li key={`${row.rank}-${row.name}`} className="ac-row">
              <span className={`ac-rank ${row.rank <= 3 ? 'is-top' : ''}`}>
                {row.rank <= 3 ? MEDALS[row.rank - 1] : fa(row.rank)}
              </span>
              <span className="ac-name">{row.name}</span>
              <span className="ac-points">{fa(row.points)}</span>
            </li>
          ))}
        </ol>
      )}

      {board?.you && !board.you.inTop && (
        <div className="ac-row is-you">
          <span className="ac-rank">{board.you.rank ? fa(board.you.rank) : '—'}</span>
          <span className="ac-name">
            {board.you.name || 'تو'}
            <em>جای تو</em>
          </span>
          <span className="ac-points">{fa(board.you.points)}</span>
        </div>
      )}
    </section>
  )
}
