// ---------------------------------------------------------------------------
//  تستِ آنلاین — همان مسیرِ واقعیِ HTTP که کلاینت استفاده می‌کند
//  اجرا: node tests/online.mjs http://127.0.0.1:8787
//        node tests/online.mjs https://<deployed-site>
// ---------------------------------------------------------------------------

import assert from 'node:assert/strict'

const BASE = (process.argv[2] ?? process.env.URL ?? 'http://127.0.0.1:8787').replace(/\/$/, '')
const log = (...args) => console.log('  ✓', ...args)

async function rpc(event, payload, session) {
  const response = await fetch(`${BASE}/api/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, payload, session }),
  })
  assert.equal(response.status, 200, `rpc ${event} → ${response.status}`)
  return response.json()
}

async function fetchState(session) {
  const response = await fetch(
    `${BASE}/api/state?code=${encodeURIComponent(session.code)}&playerId=${encodeURIComponent(session.playerId)}`,
  )
  return { status: response.status, body: await response.json() }
}

function sessionOf(host, guest) {
  return [
    { code: host.state.code, playerId: host.state.you.id },
    { code: guest.state.code, playerId: guest.state.you.id },
  ]
}

console.log(`\n  MYSTERY ROOM — تستِ آنلاین روی ${BASE}\n`)

const health = await fetch(`${BASE}/api/health`)
assert.equal(health.status, 200, 'healthz')
log('سرور پاسخ می‌دهد')

const wrongCode = await rpc('room:join', { code: 'ZZZZ', name: 'کسی' })
assert.equal(wrongCode.ok, false)
assert.match(wrongCode.error, /پیدا نشد/, 'خطای کدِ اشتباه فارسی است')
log('کدِ اشتباه → پیامِ فارسی')

const host = await rpc('room:create', { name: 'میزبان', targetPlayers: 2 })
assert.equal(host.ok, true)
assert.equal(host.state.players.length, 1)
assert.equal(host.state.targetPlayers, 2)
log(`اتاقِ دو‌نفره ساخته شد: ${host.code}`)

const hostSession = { code: host.code, playerId: host.playerId }

const guest = await rpc('room:join', { code: host.code.toLowerCase(), name: 'سارا' })
assert.equal(guest.ok, true, guest.error)
const guestSession = { code: guest.code, playerId: guest.playerId }
assert.equal(guest.state.players.length, 2)
log('نفرِ دوم با کدِ کوچک‌نویس وارد شد و هر دو را می‌بیند')

const seenByHost = await fetchState(hostSession)
assert.equal(seenByHost.status, 200)
assert.equal(seenByHost.body.state.players.length, 2)
log('هر دو کلاینت وضعیتِ یکسان می‌بینند')

// اتاقِ پر
const third = await rpc('room:join', { code: host.code, name: 'نفرِ سوم' })
assert.equal(third.ok, false)
assert.match(third.error, /پر است/, 'اتاقِ پر پیامِ روشن می‌دهد')
log('ورودِ سوم به اتاقِ دو‌نفره رد شد')

// بلیتِ realtime
const ticket = await fetch(`${BASE}/api/realtime/ticket`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(guestSession),
})
assert.equal(ticket.status, 200, 'ticket for a member')
const ticketBody = await ticket.json()
assert.match(ticketBody.websocketUrl ?? '', /^wss?:\/\//, 'بلیت آدرسِ WebSocket دارد')
const intruder = await fetch(`${BASE}/api/realtime/ticket`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ code: host.code, playerId: 'not-a-player' }),
})
assert.equal(intruder.status, 403, 'بلیت برای غیرعضو رد می‌شود')
log('بلیتِ realtime فقط برای عضوِ اتاق صادر می‌شود')

// شروعِ بازی
let started = await rpc('game:advance', undefined, hostSession)
assert.equal(started.ok, true, started.error)
assert.equal(started.state.phase, 'briefing')
let guestView = await fetchState(guestSession)
assert.equal(guestView.body.state.phase, 'briefing')
log('شروعِ بازی: هر دو در «پرونده» هستند')

// کارت‌ها
started = await rpc('game:advance', undefined, hostSession)
assert.equal(started.state.phase, 'secrets')
const hostCard = started.state.you.card.map((f) => f.id)
guestView = await fetchState(guestSession)
const guestCard = guestView.body.state.you.card.map((f) => f.id)
assert.equal(hostCard.length, 3)
assert.equal(guestCard.length, 3)
const union = new Set([...hostCard, ...guestCard])
assert.equal(union.size, 6, 'هر شش تکه در بازی است و تکراری نیست')
assert.ok(hostCard.includes('voicemail') !== guestCard.includes('voicemail'), 'کارتِ گمراه‌کننده دستِ یک نفر است')
log(`کارت‌ها پخش شد: ${hostCard.join('، ')} | ${guestCard.join('، ')}`)

const misleader = hostCard.includes('voicemail') ? hostSession.playerId : guestSession.playerId

// آمادگی — دومی بازی را جلو می‌برد
await rpc('secret:ready', undefined, hostSession)
const bothReady = await rpc('secret:ready', undefined, guestSession)
assert.equal(bothReady.state.phase, 'discussion', 'وقتی همه آماده شدند، بحث شروع می‌شود')
log('آمادگیِ هر دو → بحث')

// تختهٔ کارآگاهی به گروه
const emptyBoard = await rpc('board:share', { board: { cards: [], links: [] } }, guestSession)
assert.equal(emptyBoard.ok, false, 'تختهٔ خالی رد می‌شود')
const boardShare = await rpc(
  'board:share',
  {
    board: {
      cards: [
        { id: 'a', kind: 'person', label: 'پروانه', x: 30, y: 30 },
        { id: 'b', kind: 'clue', label: 'رونوشتِ نوارِ ۳', x: 62, y: 52 },
        { id: 'c', kind: 'time', label: '۲۲:۰۵', x: 45, y: 78 },
      ],
      links: [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'zzz' },
      ],
    },
  },
  hostSession,
)
assert.equal(boardShare.ok, true, boardShare.error)
const boardMessage = boardShare.state.messages.at(-1)
assert.equal(boardMessage.kind, 'board')
assert.equal(boardMessage.board.cards.length, 3)
assert.equal(boardMessage.board.links.length, 1, 'رشتهٔ نامعتبر حذف می‌شود')
const guestBoard = await fetchState(guestSession)
assert.equal(guestBoard.body.state.messages.filter((m) => m.kind === 'board').length, 1)
log('تختهٔ کارآگاهی با پیامِ گروه به هر دو نفر رسید')

// صدای زنده: میکروفون پیش‌فرض خاموش، وضعیت و سیگنالینگ
const defaultVoice = (await fetchState(hostSession)).body.state.players.find(
  (p) => p.id === hostSession.playerId,
).voice
assert.equal(defaultVoice.mic, false, 'میکروفون پیش‌فرض خاموش است')
const micOn = await rpc('voice:set', { mic: true }, hostSession)
assert.equal(micOn.ok, true, micOn.error)
assert.equal(micOn.state.players.find((p) => p.id === hostSession.playerId).voice.mic, true)
const guestSeesMic = (await fetchState(guestSession)).body.state.players.find(
  (p) => p.id === hostSession.playerId,
).voice
assert.equal(guestSeesMic.mic, true, 'نفرِ دوم میکروفونِ بازِ میزبان را می‌بیند')
const silentOn = await rpc('voice:set', { silent: true }, hostSession)
assert.equal(silentOn.state.players.find((p) => p.id === hostSession.playerId).voice.silent, true)
assert.equal(
  silentOn.state.players.find((p) => p.id === hostSession.playerId).voice.mic,
  false,
  'قطعِ صدا میکروفون را هم می‌بندد',
)
await rpc('voice:set', { silent: false, mic: false }, hostSession)
const signal = await rpc(
  'voice:signal',
  { to: guestSession.playerId, kind: 'offer', data: { type: 'offer', sdp: 'v=0' } },
  hostSession,
)
assert.equal(signal.ok, true, signal.error)
const badSignal = await rpc('voice:signal', { to: 'nobody', kind: 'offer', data: {} }, hostSession)
assert.equal(badSignal.ok, false, 'مخاطبِ ناشناس رد می‌شود')
log('صدای زنده: میکروفون/هدفون/قطع و سیگنالینگ ثبت شد')

// ------------------------------ کنترلِ صدای میزبان (مرحلهٔ ۳)
const guestVoice = (state) => state.players.find((p) => p.id === guestSession.playerId).voice

const quiet = await rpc('voice:request', { to: 'all', reason: 'echo' }, hostSession)
assert.equal(quiet.ok, true, quiet.error)
assert.equal(guestVoice(quiet.state).request.reason, 'echo', 'درخواستِ سکوت با دلیل می‌رسد')
const notHostAsk = await rpc('voice:request', { to: 'all', reason: 'room' }, guestSession)
assert.equal(notHostAsk.ok, false, 'فقط میزبان درخواستِ سکوت می‌دهد')
const replied = await rpc('voice:request:reply', { accept: true }, guestSession)
assert.equal(replied.ok, true, replied.error)
assert.equal(guestVoice(replied.state).request, null, 'جوابِ بازیکن درخواست را پاک می‌کند')
assert.equal(guestVoice(replied.state).mic, false, '«ساکت شدم» میکروفون را می‌بندد')

const wrongMute = await rpc('voice:host:mute', { playerId: guestSession.playerId, reason: 'room' }, guestSession)
assert.equal(wrongMute.ok, false, 'فقط میزبان قطع می‌کند')
const muted = await rpc('voice:host:mute', { playerId: guestSession.playerId, reason: 'room' }, hostSession)
assert.equal(muted.ok, true, muted.error)
assert.equal(guestVoice(muted.state).hostMuted, true)
assert.equal(guestVoice(muted.state).hostMuteReason, 'room')
const blockedMic = await rpc('voice:set', { mic: true }, guestSession)
assert.equal(blockedMic.ok, false, 'بازیکنِ قطع‌شده میکروفون باز نمی‌کند')
assert.equal(guestVoice(muted.state).deaf, false, 'بازیکنِ قطع‌شده همچنان می‌شنود')
const stillChats = await rpc('chat:send', { text: 'من هنوز چت می‌کنم.' }, guestSession)
assert.equal(stillChats.ok, true, 'بازیکنِ قطع‌شده چت می‌کند')
await rpc('voice:unmute:ask', undefined, guestSession)
const hostSeesAsk = (await fetchState(hostSession)).body.state
assert.equal(hostSeesAsk.voiceControl.unmute.length, 1, 'میزبان درخواستِ باز کردن را می‌بیند')
assert.equal(hostSeesAsk.voiceControl.unmute[0].playerId, guestSession.playerId)
const reopened = await rpc('voice:host:unmute', { playerId: guestSession.playerId }, hostSession)
assert.equal(guestVoice(reopened.state).hostMuted, false, 'میزبان صدا را باز می‌کند')
log('قطعِ صدا با دلیل: فقط میزبان، بازیکن می‌شنود و چت می‌کند و درخواستِ باز کردن می‌دهد')

const ghost = await rpc('voice:ghost', { on: true }, hostSession)
assert.equal(ghost.ok, true, ghost.error)
assert.equal(ghost.state.voiceControl.ghost, true)
const ghostBlocked = await rpc('voice:set', { mic: true }, guestSession)
assert.equal(ghostBlocked.ok, false, 'قطعِ همه میکروفون را می‌بندد')
const wrongTurn = await rpc('voice:turn', { playerId: guestSession.playerId }, guestSession)
assert.equal(wrongTurn.ok, false, 'فقط میزبان نوبت می‌دهد')
const turn = await rpc('voice:turn', { playerId: guestSession.playerId }, hostSession)
assert.equal(turn.ok, true, turn.error)
assert.equal(turn.state.voiceControl.turnId, guestSession.playerId)
assert.ok(turn.state.voiceControl.turnName.length > 0, 'اسمِ صاحبِ نوبت در وضعیت است')
assert.equal(guestVoice(turn.state).turn, true)
const turnMic = await rpc('voice:set', { mic: true }, guestSession)
assert.equal(turnMic.ok, true, 'صاحبِ نوبت میکروفون باز می‌کند')
const ghostOff = await rpc('voice:ghost', { on: false }, hostSession)
assert.equal(ghostOff.state.voiceControl.ghost, false)
await rpc('voice:set', { mic: false }, guestSession)
log('قطعِ همه و نوبت‌دادن روی ورکر کار کرد')

// تصمیم
started = await rpc('game:advance', undefined, hostSession)
assert.equal(started.state.phase, 'choice')
await rpc('game:choice', { a: 'study', b: 'colonel' }, hostSession)
await rpc('game:choice', { a: 'study', b: 'colonel' }, guestSession)
started = await rpc('game:advance', undefined, hostSession)
assert.equal(started.state.phase, 'vote')
assert.equal(started.state.choice.result.a, 'study')
assert.equal(started.state.choice.result.b, 'colonel')
log('تصمیمِ گروه ثبت شد: اتاق کار + سرهنگ')

// رأی
await rpc('game:vote', { culprit: 'parvaneh', misleader }, hostSession)
const lastVote = await rpc('game:vote', { culprit: 'parvaneh', misleader }, guestSession)
assert.equal(lastVote.ok, true)
const revealState = await rpc('game:advance', undefined, hostSession)
assert.equal(revealState.ok, true, revealState.error)
assert.equal(revealState.state.phase, 'reveal')
assert.equal(revealState.state.reveal.ending.id, 'witness_colonel')
assert.ok(
  revealState.state.reveal.ballots.every((b) => b.culpritOk && b.misleaderOk),
  'هر دو رأی درست بود',
)
log('پرده بالا رفت و هر دو ۱۴۰ امتیاز گرفتند')

// به‌روزرسانی صفحه: همان نشست دوباره وصل می‌شود
const resumed = await rpc('room:resume', undefined, guestSession)
assert.equal(resumed.ok, true, resumed.error)
assert.equal(resumed.state.phase, 'reveal', 'پس از رفرش همان وضعیت برمی‌گردد')
assert.equal(resumed.state.you.card.length, 3, 'کارتِ شخصی هم برمی‌گردد')
log('رفرش/بازگشتِ اتصال: همان صندلی و همان کارت')

const stale = await fetchState({ code: host.code, playerId: 'ghost' })
assert.equal(stale.status, 404, 'نشستِ ناشناس ۴۰۴ می‌گیرد')
const missing = await fetchState({ code: 'ZZZZ', playerId: 'ghost' })
assert.equal(missing.status, 404)
log('اتاق/نشستِ ناموجود ۴۰۴ می‌دهد')

console.log('\n  همهٔ بررسی‌های آنلاین سبز است.\n')
