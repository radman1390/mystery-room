import { fa } from '../lib/fa'
import type { AccountMe, WeeklyBoard } from '../lib/account'

interface Props {
  me: AccountMe | null
  board: WeeklyBoard | null
  onBack: () => void
  onLogout: () => void
  onOpenAuth: () => void
}

export default function Account({ me, board, onBack, onLogout, onOpenAuth }: Props) {
  const account = me?.account ?? null

  return (
    <main className="ac-page">
      <div className="ac-page-inner">
        <header className="ac-page-head">
          <button type="button" className="ac-link" onClick={onBack}>
            ← برگرد به خانه
          </button>
          <span className="ac-kicker">حساب من</span>
          <h1>{account ? account.name : 'مهمان'}</h1>
          <p>{account ? account.email : 'هنوز حسابی نساخته‌ای. پرونده‌های مهمان روی حساب می‌مانند.'}</p>
        </header>

        <div className="ac-stats">
          <div className="ac-stat">
            <span>امتیازِ این هفته</span>
            <strong>{fa(me?.stats.points ?? 0)}</strong>
          </div>
          <div className="ac-stat">
            <span>تعدادِ پرونده‌ها</span>
            <strong>{fa(me?.stats.cases ?? 0)}</strong>
          </div>
          <div className="ac-stat">
            <span>جای این هفته</span>
            <strong>{me?.stats.rank ? fa(me.stats.rank) : '—'}</strong>
          </div>
        </div>

        {!account && (
          <div className="ac-guest">
            <p>
              {me?.guest.blocked
                ? 'دو پروندهٔ مهمان تمام شد. برای ادامه یک حساب بساز.'
                : `از ${fa(me?.guest.limit ?? 2)} پروندهٔ مهمان، ${fa(me?.guest.cases ?? 0)} را بازی کرده‌ای.`}
            </p>
            <button type="button" className="btn btn-primary" onClick={onOpenAuth}>
              ساختِ حساب
            </button>
          </div>
        )}

        {board?.you && (
          <p className="ac-muted">
            این هفته {fa(board.you.points)} امتیاز داری
            {board.you.rank ? ` و جایِ ${fa(board.you.rank)} هستی.` : '.'}
          </p>
        )}

        {account && (
          <button type="button" className="btn btn-ghost" onClick={onLogout}>
            خروج از حساب
          </button>
        )}
      </div>
    </main>
  )
}
