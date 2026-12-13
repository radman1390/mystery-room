import { useState } from 'react'
import { login, signup, type AccountUser } from '../lib/account'

interface Props {
  onClose: () => void
  onDone: (account: AccountUser, mergedCases?: number) => void
  googleReady: boolean
}

export default function Auth({ onClose, onDone, googleReady }: Props) {
  const [mode, setMode] = useState<'signup' | 'login'>('signup')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const res =
      mode === 'signup'
        ? await signup({ name: name.trim(), email: email.trim(), password })
        : await login({ email: email.trim(), password })
    setBusy(false)
    if (!res.ok || !res.account) {
      setError(res.error ?? 'ثبت نشد. یک بار دیگر تلاش کن.')
      return
    }
    onDone(res.account, res.mergedCases)
  }

  return (
    <div className="ac-scrim" role="presentation" onClick={onClose}>
      <section
        className="ac-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="حساب کاربری"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="ac-sheet-head">
          <div>
            <span className="ac-kicker">حسابِ تو</span>
            <h2>{mode === 'signup' ? 'یک حساب بساز' : 'وارد شو'}</h2>
            <p>امتیازها و پرونده‌ها روی حساب می‌مانند.</p>
          </div>
          <button type="button" className="ac-close" onClick={onClose} aria-label="بستن">
            ×
          </button>
        </header>

        <div className="ac-tabs" role="tablist" aria-label="ثبت‌نام یا ورود">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            className={mode === 'signup' ? 'is-active' : ''}
            onClick={() => setMode('signup')}
          >
            ثبت‌نام
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={mode === 'login' ? 'is-active' : ''}
            onClick={() => setMode('login')}
          >
            ورود
          </button>
        </div>

        <form className="ac-form" onSubmit={submit}>
          {mode === 'signup' && (
            <label className="field">
              <span className="field-label">اسم نمایشی</span>
              <input
                className="input"
                value={name}
                onChange={(event) => setName(event.target.value.slice(0, 18))}
                placeholder="مثلاً: سارا"
                autoComplete="nickname"
                maxLength={18}
              />
            </label>
          )}

          <label className="field">
            <span className="field-label">ایمیل</span>
            <input
              className="input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value.slice(0, 120))}
              placeholder="you@example.com"
              autoComplete="email"
              dir="ltr"
              required
            />
          </label>

          <label className="field">
            <span className="field-label">رمز</span>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value.slice(0, 72))}
              placeholder="دستِ‌کم ۸ کاراکتر"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              dir="ltr"
              required
            />
          </label>

          {error && (
            <p className="ac-error" role="alert">
              {error}
            </p>
          )}

          <button className="btn btn-primary btn-wide" type="submit" disabled={busy}>
            {busy ? 'یک لحظه…' : mode === 'signup' ? 'ساختِ حساب' : 'ورود'}
          </button>
        </form>

        <div className="ac-google">
          <button type="button" className="ac-google-btn" disabled={!googleReady} title={googleReady ? '' : 'کلیدِ گوگل تنظیم نشده است'}>
            <span aria-hidden="true">G</span>
            ورود با گوگل
          </button>
          <p>
            {googleReady
              ? 'با حسابِ گوگل وارد شو.'
              : 'ورود با گوگل هنوز روشن نیست: کلیدِ OAuth گوگل در Secrets گذاشته نشده. با ایمیل و رمز وارد شو.'}
          </p>
        </div>

        <p className="ac-note">
          مهمان می‌تواند دو پرونده بازی کند. بعد از ساختِ حساب، همان پرونده‌های مهمان هم روی حساب می‌مانند.
        </p>
      </section>
    </div>
  )
}
