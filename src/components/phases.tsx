import { useEffect, useState } from 'react'
import type { GameState } from '../types'
import { emitAck } from '../lib/socket'
import { fa, initials } from '../lib/fa'
import { closeCase, loadDetective } from '../lib/detective'
import SecretCard from './SecretCard'

const HOST_WAIT = 'منتظرِ میزبان…'

async function advance() {
  await emitAck('game:advance')
}

function HostAction({
  state,
  label,
  hint,
  disabled,
}: {
  state: GameState
  label: string
  hint?: string
  disabled?: boolean
}) {
  if (!state.canAdvance) {
    return <p className="phase-wait">{hint ?? HOST_WAIT}</p>
  }
  return (
    <div className="phase-action">
      {hint && <p className="phase-hint">{hint}</p>}
      <button className="btn btn-primary" type="button" onClick={() => void advance()} disabled={disabled}>
        {label}
      </button>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  پردهٔ اول — پرونده                                                */
/* ------------------------------------------------------------------ */
export function BriefingPanel({ state }: { state: GameState }) {
  return (
    <article className="panel phase-panel is-file">
      <header className="phase-head">
        <span className="kicker">پردهٔ اول · پرونده</span>
        <h1 className="case-title">{state.case.title}</h1>
        <p className="phase-sub">{state.case.logline}</p>
        <div className="case-meta">
          <span>{state.case.setting}</span>
          <span className="dot-sep">·</span>
          <span>{fa(state.players.length)} بازیکن</span>
        </div>
      </header>

      <div className="prose">
        {state.case.briefing.map((paragraph, index) => (
          <p key={index} className={index === 0 ? 'lead' : ''}>
            {paragraph}
          </p>
        ))}
      </div>

      <div className="victim-block">
        <span className="kicker">مقتول</span>
        <h2>
          {state.case.victim.name} <span className="victim-age">{state.case.victim.age}</span>
        </h2>
        <p className="victim-role">{state.case.victim.role}</p>
        <p className="muted">{state.case.victim.note}</p>
      </div>

      <div className="suspects-block">
        <span className="kicker">دورِ میز، آن شب</span>
        <ul className="suspect-grid">
          {state.case.suspects.map((suspect) => (
            <li key={suspect.id} className="suspect-card">
              <div className="suspect-top">
                <strong>{suspect.name}</strong>
                <span>{suspect.age}</span>
              </div>
              <em>{suspect.role}</em>
              <p>{suspect.line}</p>
            </li>
          ))}
        </ul>
      </div>

      <footer className="phase-foot">
        <HostAction
          state={state}
          label="پخشِ کارت‌های شخصی"
          hint="هر بازیکن یک کارت می‌گیرد. هر کارت فقط برای صاحبش است."
        />
      </footer>
    </article>
  )
}

/* ------------------------------------------------------------------ */
/*  پردهٔ دوم — کارت‌های شخصی                                          */
/* ------------------------------------------------------------------ */
export function SecretsPanel({ state }: { state: GameState }) {
  const [showCard, setShowCard] = useState(!state.you.ready)
  const readyCount = state.players.filter((p) => p.ready).length

  useEffect(() => {
    if (state.you.ready) setShowCard(false)
  }, [state.you.ready])

  const confirm = async () => {
    await emitAck('secret:ready')
    setShowCard(false)
  }

  return (
    <div className="secrets-stage">
      {showCard ? (
        <>
          <div className="secrets-intro">
            <span className="kicker">کارتِ شخصیِ تو</span>
            <p>
              این تنها چیزی است که تو می‌دانی و بقیه نمی‌دانند. بعد از خواندن، در
              گفت‌وگو از آن استفاده کن — با احتیاط.
            </p>
          </div>
          <SecretCard fragments={state.you.card} />
          <div className="secrets-actions">
            <button className="btn btn-primary btn-wide" type="button" onClick={() => void confirm()}>
              خواندم؛ آماده‌ام
            </button>
            <p className="hint">می‌توانی بعداً هم دوباره بخوانی.</p>
          </div>
        </>
      ) : (
        <div className="panel closed-card">
          <div className="envelope" aria-hidden="true">
            <span className="envelope-flap" />
            <span className="envelope-seal">م</span>
          </div>
          <h2>کارتت را خواندی</h2>
          <p>
            کارتِ شخصی تا آخرِ بازی در دسترسِ توست. قبل از شروعِ بحث یک بار دیگر
            مرورش کن.
          </p>
          <div className="ready-progress">
            <div className="progress-bar">
              <span
                style={{ width: `${(readyCount / Math.max(1, state.players.length)) * 100}%` }}
              />
            </div>
            <span className="count">
              {fa(readyCount)} از {fa(state.players.length)} نفر آماده‌اند
            </span>
          </div>
          <div className="secrets-actions">
            <button className="btn btn-ghost" type="button" onClick={() => setShowCard(true)}>
              دوباره بخوان
            </button>
            <HostAction
              state={state}
              label="شروعِ بحث"
              hint={state.canAdvance ? 'یا صبر کن تا همه بخوانند.' : 'وقتی همه بخوانند، بحث شروع می‌شود.'}
            />
          </div>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  پردهٔ سوم — بحث                                                   */
/* ------------------------------------------------------------------ */
export function DiscussionPanel({
  state,
  onOpenCard,
}: {
  state: GameState
  onOpenCard: () => void
}) {
  return (
    <article className="panel phase-panel is-sheet">
      <header className="phase-head">
        <span className="kicker">بحثِ آزاد</span>
        <h1 className="case-title">تا صبح، فقط حرف زدن</h1>
        <p className="phase-sub">
          هیچ‌کس همهٔ حقیقت را ندارد. چیزی که تو داری، برای یک نفر دیگر قطعهٔ گمشده است.
        </p>
      </header>

      <div className="discussion-grid">
        <div className="discussion-col">
          <h3>چطور پیش برویم</h3>
          <ul className="bullets">
            <li>کارتت را کامل رو نکن؛ اول بشنو بقیه چه می‌گویند.</li>
            <li>برای جزئیاتِ حساس از پیامِ خصوصی استفاده کن.</li>
            <li>یک جزئیات در کارتِ تو هست که فقط با کارتِ یک نفر دیگر معنی پیدا می‌کند. پیدایش کن.</li>
            <li>به ساعت‌ها شک کن — به همهٔ ساعت‌ها.</li>
          </ul>

          <h3>سؤال‌هایی که ارزشِ پرسیدن دارند</h3>
          <ul className="bullets is-muted">
            <li>آخرین باری که صدای مقتول را شنیدیم، کِی بود؟</li>
            <li>وقتی چراغ‌ها خاموش شد، هر کدامِ ما کجا بودیم؟</li>
            <li>چه کسی می‌توانست صدای او را ضبط کند؟</li>
            <li>چه کسی از این مرگ سود می‌برد؟</li>
          </ul>
        </div>

        <div className="discussion-col">
          <button type="button" className="card-peek" onClick={onOpenCard}>
            <span className="card-peek-label">کارتِ شخصیِ تو</span>
            <strong>{state.you.card.map((f) => f.title).join(' · ')}</strong>
            <span className="card-peek-cta">نمایشِ دوباره ←</span>
          </button>

          <div className="cast-mini">
            <h3>حاضرین</h3>
            <ul>
              {state.players.map((player) => (
                <li key={player.id}>
                  <span className={`presence ${player.connected ? 'is-on' : ''}`} />
                  <span>{player.name}</span>
                  {player.isHost && <span className="mini-badge">میزبان</span>}
                  {!player.connected && <span className="mini-off">قطع</span>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      <footer className="phase-foot">
        <HostAction
          state={state}
          label="وقتِ تصمیمِ گروهی"
          hint="وقتی بحث به جایی رسید، گروه باید تصمیم بگیرد کجا را بگردد و با کی حرف بزند."
        />
      </footer>
    </article>
  )
}

/* ------------------------------------------------------------------ */
/*  پردهٔ چهارم — تصمیم                                               */
/* ------------------------------------------------------------------ */
export function ChoicePanel({ state, toast }: { state: GameState; toast: (m: string) => void }) {
  const [a, setA] = useState(state.choice.mine?.a ?? '')
  const [b, setB] = useState(state.choice.mine?.b ?? '')
  const [busy, setBusy] = useState(false)
  const submitted = Boolean(state.choice.mine)
  const everyone = state.choice.votedCount >= state.players.length

  const submit = async () => {
    setBusy(true)
    const res = await emitAck('game:choice', { a, b })
    setBusy(false)
    if (!res.ok) toast(res.error ?? 'ثبت نشد.')
  }

  return (
    <article className="panel phase-panel is-ballot">
      <header className="phase-head">
        <span className="kicker">تصمیمِ گروهی</span>
        <h1 className="case-title">یک کار، قبل از رأیِ نهایی</h1>
        <p className="phase-sub">
          وقت کم است. گروه فقط می‌تواند یکی از این دو کار را انجام دهد؛ اکثریت تعیین
          می‌کند.
        </p>
      </header>

      {[state.case.choices.a, state.case.choices.b].map((question, questionIndex) => {
        const value = questionIndex === 0 ? a : b
        const setValue = questionIndex === 0 ? setA : setB
        return (
          <section className="choice-block" key={question.id}>
            <h3>
              <span className="choice-index">{fa(questionIndex + 1)}</span>
              {question.question}
            </h3>
            <p className="choice-prompt">{question.prompt}</p>
            <div className="choice-options">
              {question.options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={`choice-card ${value === option.id ? 'is-active' : ''}`}
                  onClick={() => setValue(option.id)}
                  disabled={submitted}
                  aria-pressed={value === option.id}
                >
                  <span className="choice-radio" aria-hidden="true" />
                  <span className="choice-body">
                    <strong>{option.label}</strong>
                    <span>{option.desc}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )
      })}

      <footer className="phase-foot">
        <div className="phase-action">
          {submitted ? (
            <p className="phase-hint">
              رأیِ تو ثبت شد · {fa(state.choice.votedCount)} از {fa(state.players.length)} نفر
              {everyone ? ' — همه رأی دادند.' : ' رأی داده‌اند.'}
            </p>
          ) : (
            <p className="phase-hint">یک گزینه از هر بخش انتخاب کن. رأیِ همهٔ بازیکن‌ها لازم است.</p>
          )}
          {!submitted && (
            <button
              className="btn btn-primary"
              type="button"
              disabled={!a || !b || busy}
              onClick={() => void submit()}
            >
              ثبتِ تصمیم
            </button>
          )}
          <HostAction
            state={state}
            label="باز کردنِ رأیِ نهایی"
            hint={submitted ? 'وقتی همه رأی دادند، رأیِ نهایی را باز کن.' : undefined}
          />
        </div>
      </footer>
    </article>
  )
}

/* ------------------------------------------------------------------ */
/*  پردهٔ پنجم — رأی                                                  */
/* ------------------------------------------------------------------ */
export function VotePanel({ state, toast }: { state: GameState; toast: (m: string) => void }) {
  const [culprit, setCulprit] = useState(state.vote.mine?.culprit ?? '')
  const [misleader, setMisleader] = useState(state.vote.mine?.misleader ?? '')
  const [busy, setBusy] = useState(false)
  const submitted = Boolean(state.vote.mine)
  const everyone = state.vote.votedCount >= state.players.length
  const decision = state.choice.result

  const submit = async () => {
    setBusy(true)
    const res = await emitAck('game:vote', { culprit, misleader })
    setBusy(false)
    if (!res.ok) toast(res.error ?? 'رأی ثبت نشد.')
  }

  return (
    <article className="panel phase-panel is-file">
      <header className="phase-head">
        <span className="kicker">رأیِ نهایی</span>
        <h1 className="case-title">چه کسی؟</h1>
        <p className="phase-sub">
          یک مظنون را انتخاب کن، و حدس بزن کدام بازیکن اطلاعاتِ گمراه‌کننده را در دست
          داشت.
        </p>
      </header>

      {decision && (
        <div className="decision-strip">
          <span>تصمیمِ گروه:</span>
          <strong>
            {state.case.choices.a.options.find((o) => o.id === decision.a)?.label}
          </strong>
          <span className="dot-sep">·</span>
          <strong>
            بازجوییِ {state.case.choices.b.options.find((o) => o.id === decision.b)?.label}
          </strong>
        </div>
      )}

      <section className="choice-block">
        <h3>قاتل کیست؟</h3>
        <div className="vote-list">
          {state.case.suspects.map((suspect) => (
            <button
              key={suspect.id}
              type="button"
              className={`vote-row ${culprit === suspect.id ? 'is-active' : ''}`}
              onClick={() => setCulprit(suspect.id)}
              disabled={submitted}
              aria-pressed={culprit === suspect.id}
            >
              <span className="choice-radio" aria-hidden="true" />
              <span className="vote-body">
                <strong>{suspect.name}</strong>
                <span>{suspect.role}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="choice-block">
        <h3>کدام بازیکن گمراه‌کننده بود؟</h3>
        <p className="choice-prompt">
          یکی از کارت‌ها عمداً دروغ است. صاحبِ آن کارت شاید خودش هم نداند.
        </p>
        <div className="vote-list is-players">
          {state.players
            .filter((player) => player.id !== state.you.id)
            .map((player) => (
              <button
                key={player.id}
                type="button"
                className={`vote-row compact ${misleader === player.id ? 'is-active' : ''}`}
                onClick={() => setMisleader(player.id)}
                disabled={submitted}
                aria-pressed={misleader === player.id}
              >
                <span className="choice-radio" aria-hidden="true" />
                <span className="vote-body">
                  <strong>{player.name}</strong>
                </span>
              </button>
            ))}
        </div>
      </section>

      <footer className="phase-foot">
        <div className="phase-action">
          {submitted ? (
            <p className="phase-hint">
              رأیِ تو ثبت شد · {fa(state.vote.votedCount)} از {fa(state.players.length)} نفر
              {everyone ? ' — همه رأی دادند.' : ''}
            </p>
          ) : (
            <p className="phase-hint">هر دو بخش را انتخاب کن. رأیِ همه باید ثبت شود.</p>
          )}
          {!submitted && (
            <button
              className="btn btn-primary"
              type="button"
              disabled={!culprit || !misleader || busy}
              onClick={() => void submit()}
            >
              ثبتِ رأی
            </button>
          )}
          <HostAction
            state={state}
            label="بالا بردنِ پرده"
            hint={submitted ? 'آخرین فرصت برای حرف زدن. بعد، حقیقت.' : undefined}
          />
        </div>
      </footer>
    </article>
  )
}

/* ------------------------------------------------------------------ */
/*  پردهٔ ششم — پرده                                                   */
/* ------------------------------------------------------------------ */
export function RevealPanel({ state }: { state: GameState }) {
  const reveal = state.reveal
  if (!reveal) return <p className="muted">در حال آماده‌سازی…</p>
  const { ending, solution, ballots } = reveal
  const suspectName = (id: string | null) =>
    state.case.suspects.find((s) => s.id === id)?.name ?? '—'
  const culprit = state.case.suspects.find((s) => s.id === solution.culpritId)

  return (
    <article className={`panel phase-panel reveal board verdict-${ending.verdict}`}>
      <header className="reveal-head">
        <span className="kicker">{ending.verdictLabel}</span>
        <h1 className="reveal-title">{ending.title}</h1>
        <p className="phase-sub">{ending.outcome}</p>
      </header>

      <div className="evidence-board">
        <div className="board-string board-string-a" aria-hidden="true" />
        <div className="board-string board-string-b" aria-hidden="true" />

        <section className="evidence-photo is-culprit">
          <span className="photo-tape" aria-hidden="true" />
          <div className="photo-frame">
            <span className="photo-light" aria-hidden="true" />
            <span className="photo-initial">{initials(culprit?.name ?? '؟')}</span>
            <span className="photo-mark" aria-hidden="true" />
          </div>
          <p className="photo-caption">
            {culprit ? `${culprit.name} · ${culprit.role}` : '—'}
          </p>
        </section>

        <section className="board-note note-verdict">
          <span className="note-pin" aria-hidden="true" />
          <div className="ending-narrative">
            {ending.paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </div>
        </section>

        <section className="board-note note-solution solution">
          <span className="note-pin" aria-hidden="true" />
          <span className="kicker">حقیقتِ پرونده</span>
          <h2>{solution.headline}</h2>
          {solution.paragraphs.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
          <p className="solution-closing">{solution.closing}</p>
        </section>

        <section className="board-note note-timeline">
          <span className="note-pin" aria-hidden="true" />
          <h3>ساعت‌به‌ساعت</h3>
          <ol className="timeline">
            {solution.timeline.map((entry) => (
              <li key={entry.time}>
                <span className="timeline-time">{entry.time}</span>
                <p>{entry.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="board-note note-why">
          <span className="note-pin" aria-hidden="true" />
          <h3>چرا هر تکه لازم بود</h3>
          <ul className="why-list">
            {solution.why.map((item) => (
              <li key={item.need}>
                <strong>{item.need}</strong>
                <span>{item.gives}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="board-note note-ballots ballots">
          <span className="note-pin" aria-hidden="true" />
          <h3>رأیِ همه</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>بازیکن</th>
                  <th>مظنون</th>
                  <th>گمراه‌کننده</th>
                  <th>امتیاز</th>
                </tr>
              </thead>
              <tbody>
                {ballots.map((ballot) => (
                  <tr key={ballot.playerId}>
                    <td>{ballot.name}</td>
                    <td className={ballot.culpritOk ? 'ok' : 'bad'}>
                      {suspectName(ballot.culprit)} {ballot.culpritOk ? '✓' : '✗'}
                    </td>
                    <td className={ballot.misleaderOk ? 'ok' : 'bad'}>
                      {state.players.find((p) => p.id === ballot.misleader)?.name ?? '—'}{' '}
                      {ballot.misleaderOk ? '✓' : '✗'}
                    </td>
                    <td className="score-cell">{fa(ballot.score)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">
            کارتِ گمراه‌کننده دستِ <strong>{reveal.misleadingPlayerName}</strong> بود.
          </p>
        </section>
      </div>

      <footer className="phase-foot">
        <HostAction state={state} label="جدولِ امتیازها" />
      </footer>
    </article>
  )
}

/* ------------------------------------------------------------------ */
/*  پردهٔ هفتم — امتیازها                                             */
/* ------------------------------------------------------------------ */
export function ScoresPanel({ state }: { state: GameState }) {
  const [detective] = useState(() => loadDetective())
  const [streak, setStreak] = useState(detective.streak)

  // پروندهٔ بسته‌شده یک بار شمرده می‌شود؛ رفرش شمار را بالا نمی‌برد.
  useEffect(() => {
    setStreak(closeCase(state.code))
  }, [state.code])

  const reveal = state.reveal
  if (!reveal) return <p className="muted">در حال آماده‌سازی…</p>
  const top = reveal.scores[0]

  return (
    <article className="panel phase-panel scores is-ledger">
      <header className="phase-head">
        <span className="kicker">پایانِ شب</span>
        <h1 className="case-title">جدولِ کارآگاه‌ها</h1>
        <p className="phase-sub">
          درست رأی دادن ۱۰۰ امتیاز داشت، و پیدا کردنِ کارتِ گمراه‌کننده ۴۰ امتیاز.
        </p>
      </header>

      {top && (
        <div className="winner">
          <span className="kicker">کارآگاهِ این شب</span>
          <h2>{top.name}</h2>
          <span className="winner-score">{fa(top.score)} امتیاز</span>
        </div>
      )}

      <ol className="score-list">
        {reveal.scores.map((entry, index) => (
          <li key={entry.playerId} className={entry.score === top?.score ? 'is-top' : ''}>
            <span className="rank">{fa(index + 1)}</span>
            <span className="score-name">
              {entry.name}
              {entry.playerId === reveal.misleadingPlayerId && (
                <em className="mini-badge is-blood">کارتِ گمراه‌کننده</em>
              )}
            </span>
            <span className="score-tags">
              {entry.culpritOk && <span className="tag ok">مظنونِ درست</span>}
              {entry.misleaderOk && <span className="tag ok">گمراه‌کنندهٔ درست</span>}
              {!entry.culpritOk && <span className="tag bad">مظنونِ اشتباه</span>}
            </span>
            <span className="score-total">{fa(entry.score)}</span>
          </li>
        ))}
      </ol>

      <div className="score-cards">
        <h3>کارت‌هایی که دستِ هر نفر بود</h3>
        <ul>
          {reveal.ballots.map((ballot) => (
            <li key={ballot.playerId}>
              <strong>{ballot.name}</strong>
              <span>{ballot.cardTitles.join(' · ')}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="next-case">
        <span className="next-case-label">پروندهٔ بعدی — به‌زودی</span>
        <span className="next-case-meta">
          کارآگاه {detective.name || state.you.name} · {fa(streak)} پرونده بسته‌شده
        </span>
      </div>

      <footer className="phase-foot">
        <HostAction
          state={state}
          label="بازگشت به اتاق، برای یک شبِ دیگر"
          hint="همه در همین اتاق می‌مانند؛ می‌توانید دوباره بازی کنید."
        />
      </footer>
    </article>
  )
}
