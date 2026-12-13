import { useState } from 'react'
import { fa } from '../lib/fa'
import Leaderboard from './Leaderboard'
import type { AccountUser, WeeklyBoard } from '../lib/account'

interface Props {
  initialCode: string
  busy: boolean
  online: boolean
  onCreate: (name: string, targetPlayers: number) => void
  onJoin: (code: string, name: string) => void
  onOpenGuide: () => void
  account: AccountUser | null
  board: WeeklyBoard | null
  guest: { cases: number; limit: number; blocked: boolean } | null
  onOpenAuth: () => void
  onOpenAccount: () => void
  onRefreshBoard: () => void
  googleReady: boolean
}

const COUNTS = [2, 3, 4, 5, 6]

export default function Home({
  initialCode,
  busy,
  online,
  onCreate,
  onJoin,
  onOpenGuide,
  account,
  board,
  guest,
  onOpenAuth,
  onOpenAccount,
  onRefreshBoard,
  googleReady,
}: Props) {
  const [tab, setTab] = useState<'create' | 'join'>(initialCode ? 'join' : 'create')
  const [name, setName] = useState(account?.name ?? '')
  const [code, setCode] = useState(initialCode.toUpperCase())
  const [target, setTarget] = useState(5)

  const ready = name.trim().length >= 2

  return (
    <main className="home">
      <div className="home-inner">
        <header className="hero">
          <div className="eyebrow">
            <span className="eyebrow-line" />
            یک بازیِ مهمانی · بلادرنگ
          </div>
          <h1 className="brand">
            <span className="brand-latin">MYSTERY ROOM</span>
            <span className="brand-fa">اتاق معما</span>
          </h1>
          <p className="hero-lede">
            با دوستانت وارد یک اتاق شوید. هر نفر یک تکه از حقیقت را در دست می‌گیرد —
            یک رونوشت، یک عکس، یک پروندهٔ محرمانه. هیچ‌کدام از شما به‌تنهایی نمی‌تواند
            پرونده را ببندد. فقط حرف زدن می‌تواند.
          </p>

          <div className="case-teaser">
            <div className="case-teaser-art" aria-hidden="true">
              <span className="moon" />
              <span className="roof" />
              <span className="window-glow" />
              <span className="snowline" />
            </div>
            <div className="case-teaser-body">
              <span className="case-teaser-kicker">پروندهٔ این شب</span>
              <h2>شبِ آخر در عمارت کاج</h2>
              <p>پرونده‌ای در سه پرده — یک عمارت، یک مهمانی، و یک ساعت که دروغ می‌گوید.</p>
              <div className="case-meta">
                <span>۲ تا ۶ بازیکن</span>
                <span className="dot-sep">·</span>
                <span>۴۵ تا ۶۰ دقیقه</span>
                <span className="dot-sep">·</span>
                <span>بدونِ ثبت‌نام</span>
              </div>
            </div>
          </div>
        </header>

        <section className="ac-home-bar">
          {account ? (
            <>
              <span className="ac-hello">
                سلام، <strong>{account.name}</strong>
              </span>
              <button type="button" className="btn btn-ghost ac-bar-btn" onClick={onOpenAccount}>
                حساب من
              </button>
            </>
          ) : (
            <>
              <span className="ac-hello">
                {guest?.blocked
                  ? 'دو پروندهٔ مهمان تمام شد. برای ادامه یک حساب بساز.'
                  : `مهمان هستی — ${fa(guest?.cases ?? 0)} از ${fa(guest?.limit ?? 2)} پرونده.`}
              </span>
              <button type="button" className="btn btn-primary ac-bar-btn" onClick={onOpenAuth}>
                ثبت‌نام یا ورود
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-ghost ac-bar-btn ac-google-small"
            onClick={onOpenAuth}
            title={googleReady ? '' : 'کلیدِ OAuth گوگل تنظیم نشده است'}
          >
            ورود با گوگل
            {!googleReady && <em>به‌زودی</em>}
          </button>
        </section>

        <Leaderboard board={board} onRetry={onRefreshBoard} />

        <section className="entry">
          {initialCode.trim().length >= 3 && (
            <div className="invite-note">
              <span className="invite-note-kicker">دعوت شدی به اتاق</span>
              <strong dir="ltr">{initialCode.trim().toUpperCase()}</strong>
              <span>فقط اسمت را بنویس و وارد شو.</span>
            </div>
          )}

          <div className="entry-tabs" role="tablist" aria-label="ساخت یا ورود">
            <button
              role="tab"
              aria-selected={tab === 'create'}
              className={`entry-tab ${tab === 'create' ? 'is-active' : ''}`}
              onClick={() => setTab('create')}
              type="button"
            >
              ساختِ اتاق
            </button>
            <button
              role="tab"
              aria-selected={tab === 'join'}
              className={`entry-tab ${tab === 'join' ? 'is-active' : ''}`}
              onClick={() => setTab('join')}
              type="button"
            >
              ورود با کد
            </button>
          </div>

          <form
            className="entry-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (!ready || busy) return
              if (tab === 'create') onCreate(name.trim(), target)
              else if (code.trim().length >= 3) onJoin(code.trim().toUpperCase(), name.trim())
            }}
          >
            {tab === 'join' && (
              <label className="field">
                <span className="field-label">کدِ اتاق</span>
                <input
                  className="input input-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value.toUpperCase().slice(0, 6))}
                  placeholder="ABCD"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  inputMode="text"
                  dir="ltr"
                />
              </label>
            )}

            <label className="field">
              <span className="field-label">اسمِ تو در این شب</span>
              <input
                className="input"
                value={name}
                onChange={(event) => setName(event.target.value.slice(0, 18))}
                placeholder="مثلاً: سارا"
                autoComplete="off"
                maxLength={18}
              />
            </label>

            {tab === 'create' && (
              <div className="field">
                <span className="field-label">تعدادِ بازیکن‌ها</span>
                <div className="count-picker" role="group" aria-label="تعداد بازیکن‌ها">
                  {COUNTS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      className={`count-chip ${target === count ? 'is-active' : ''}`}
                      onClick={() => setTarget(count)}
                      aria-pressed={target === count}
                    >
                      {fa(count)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button className="btn btn-primary btn-wide" type="submit" disabled={!ready || busy || !online}>
              {busy ? 'یک لحظه…' : tab === 'create' ? 'ساختِ اتاق و گرفتنِ کد' : 'ورود به اتاق'}
            </button>

            <button type="button" className="btn btn-ghost btn-wide guide-open" onClick={onOpenGuide}>
              راهنمای بازی
            </button>

            <p className="entry-hint">
              {online ? (
                <>
                  {tab === 'create'
                    ? 'کدِ اتاق را برای دوست‌هایت بفرست. وقتی همه رسیدند، بازی را شروع کن.'
                    : 'کدِ چهارحرفی را از میزبان بگیر. اسمت را همان‌جا انتخاب کن.'}
                </>
              ) : (
                'در حال اتصال به سرور…'
              )}
            </p>
          </form>
        </section>

        <footer className="home-footer">
          <span>MYSTERY ROOM · نسخهٔ آزمایشیِ اول</span>
          <span className="dot-sep">·</span>
          <span>صدا و تصویر از شما، پرونده از ما</span>
        </footer>
      </div>
    </main>
  )
}
