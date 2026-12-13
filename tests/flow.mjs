// ---------------------------------------------------------------------------
//  تستِ جریانِ کاملِ بازی روی سوکت واقعی — اتاقِ سه‌نفره، شش‌نفره، و شاخهٔ سوم
//  اجرا: node tests/flow.mjs   (سرور باید روی پورت ۳۰۰۰ بالا باشد)
// ---------------------------------------------------------------------------

import assert from 'node:assert/strict'
import { io } from 'socket.io-client'

const URL = process.env.URL ?? 'http://127.0.0.1:3000'
const log = (...args) => console.log('  ✓', ...args)

class Client {
  constructor(socket) {
    this.socket = socket
    this.state = null
    this.waiters = []
    socket.on('state', (state) => {
      this.state = state
      this.waiters = this.waiters.filter((waiter) => {
        if (waiter.pred(state)) {
          waiter.resolve(state)
          return false
        }
        return true
      })
    })
  }

  static async connect() {
    const socket = io(URL, { transports: ['websocket'], forceNew: true })
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve)
      socket.once('connect_error', reject)
    })
    return new Client(socket)
  }

  call(event, payload) {
    return new Promise((resolve, reject) => {
      this.socket.timeout(6000).emit(event, payload, (err, res) => {
        if (err) reject(new Error(`timeout: ${event}`))
        else resolve(res)
      })
    })
  }

  until(pred, label, ms = 6000) {
    if (this.state && pred(this.state)) return Promise.resolve(this.state)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter)
        reject(new Error(`state timeout: ${label}`))
      }, ms)
      const waiter = {
        pred,
        resolve: (state) => {
          clearTimeout(timer)
          resolve(state)
        },
      }
      this.waiters.push(waiter)
    })
  }

  close() {
    this.socket.disconnect()
  }
}

function uniqueTitles(cards) {
  return cards.flatMap((fragments) => fragments.map((f) => f.title))
}

async function main() {
  console.log('\n— اتاقِ سه‌نفره —')
  const host = await Client.connect()
  const create = await host.call('room:create', { name: 'سارا', targetPlayers: 3 })
  assert.equal(create.ok, true, 'create room')
  const code = create.code
  log('اتاق ساخته شد:', code)

  const p2 = await Client.connect()
  const p3 = await Client.connect()
  const j2 = await p2.call('room:join', { code, name: 'آرش' })
  const j3 = await p3.call('room:join', { code, name: 'مینا' })
  assert.equal(j2.ok, true, 'join 2')
  assert.equal(j3.ok, true, 'join 3')

  await host.until((s) => s.players.length === 3, 'three players')
  log('سه بازیکن در لابی')

  const extra = await Client.connect()
  const full = await extra.call('room:join', { code, name: 'دیررس' })
  assert.equal(full.ok, false, 'full room rejected')
  extra.close()

  const bad = await p2.call('room:join', { code: 'ZZZZ', name: 'کسی' })
  assert.equal(bad.ok, false, 'unknown room rejected')
  log('اتاقِ ناموجود رد شد')

  const start = await host.call('game:advance')
  assert.equal(start.ok, true)
  const briefing = await host.until((s) => s.phase === 'briefing', 'briefing')
  assert.equal(briefing.case.title, 'شبِ آخر در عمارت کاج')
  log('پردهٔ پرونده:', briefing.case.title)

  const secretsWait = host.until((s) => s.phase === 'secrets', 'secrets')
  await host.call('game:advance')
  await secretsWait

  const states = [host.state, p2.state, p3.state]
  const titles = uniqueTitles(states.map((s) => s.you.card))
  assert.equal(new Set(titles).size, titles.length, 'cards are distinct per player')
  assert.ok(titles.includes('رونوشتِ نوارِ ۳'))
  assert.ok(titles.includes('عکسِ پولاروید'))
  assert.ok(titles.includes('پیامِ ناشناس'))
  log('کارت‌های متفاوت پخش شد:', titles.join(' | '))

  // هیچ کارتی از دیگری در وضعیتِ من نیست
  assert.ok(states.every((s) => s.you.card.length >= 1 && s.you.card.length <= 2))
  assert.equal(titles.length, 5, 'all five fragments distributed')
  log('کارت‌ها خصوصی و کامل تقسیم شدند')

  const voices = states.findIndex((s) => s.you.card.some((f) => f.id === 'voicemail'))
  const misleadingPlayerId = states[voices].you.id
  log('دارندهٔ کارتِ گمراه‌کننده مشخص شد:', states[voices].you.name)

  await Promise.all([host.call('secret:ready'), p2.call('secret:ready'), p3.call('secret:ready')])
  const discussion = await host.until((s) => s.phase === 'discussion', 'discussion after all ready')
  assert.equal(discussion.phase, 'discussion')
  log('همه آماده شدند → بحث آزاد')

  // چت عمومی
  const chatAck = await host.call('chat:send', { text: 'من صدای سرفه‌ها را دو بار شنیدم.' })
  assert.equal(chatAck.ok, true)
  await p2.until(
    (s) => s.messages.some((m) => m.kind === 'public' && m.text.includes('سرفه')),
    'public message delivered',
  )
  log('چتِ عمومی رسید')

  // تختهٔ کارآگاهی: نسخهٔ خواندنی به گروه می‌رود و ورودیِ بد پاک می‌شود
  const emptyBoard = await p3.call('board:share', { board: { cards: [], links: [] } })
  assert.equal(emptyBoard.ok, false, 'empty board rejected')
  const boardAck = await host.call('board:share', {
    board: {
      cards: [
        { id: 'c1', kind: 'person', label: 'پروانه', x: 22, y: 20 },
        { id: 'c2', kind: 'time', label: '۲۲:۰۵', x: 50, y: 40 },
        { id: 'bad', kind: 'virus', label: 'نامعتبر', x: 1, y: 1 },
      ],
      links: [
        { from: 'c1', to: 'c2' },
        { from: 'c1', to: 'nope' },
      ],
    },
  })
  assert.equal(boardAck.ok, true, boardAck.error)
  await p2.until((s) => s.messages.some((m) => m.kind === 'board'), 'board shared')
  await p3.until((s) => s.messages.some((m) => m.kind === 'board'), 'board shared with p3')
  const boardMessage = p3.state.messages.filter((m) => m.kind === 'board').at(-1)
  assert.equal(boardMessage.board.cards.length, 2, 'invalid card and link dropped')
  assert.equal(boardMessage.board.links.length, 1)
  assert.equal(boardMessage.from, host.state.you.id)
  log('تختهٔ کارآگاهی به گروه نشان داده شد (کارت/رشتهٔ نامعتبر حذف شد)')

  // صدای زنده: پیش‌فرض خاموش، روشن شدنش برای همه دیده می‌شود
  assert.equal(p2.state.players.find((p) => p.id === p2.state.you.id).voice.mic, false, 'mic off by default')
  const micAck = await p2.call('voice:set', { mic: true })
  assert.equal(micAck.ok, true)
  await host.until(
    (s) => s.players.find((p) => p.id === p2.state.you.id)?.voice.mic === true,
    'voice state reaches the room',
  )
  const loud = await p2.call('voice:set', { silent: true })
  assert.equal(loud.ok, true)
  await host.until(
    (s) => {
      const one = s.players.find((p) => p.id === p2.state.you.id)
      return one?.voice.silent === true && one?.voice.mic === false
    },
    'silent turns the mic off',
  )
  await p2.call('voice:set', { silent: false })
  log('وضعیتِ صدای هر بازیکن برای همه منتشر می‌شود')

  // سیگنالینگِ WebRTC: فقط مخاطب می‌شنود
  const signalPromise = new Promise((resolve) => p3.socket.once('voice', resolve))
  const signalAck = await host.call('voice:signal', {
    to: p3.state.you.id,
    kind: 'offer',
    data: { type: 'offer', sdp: 'v=0' },
  })
  assert.equal(signalAck.ok, true, signalAck.error)
  const signal = await signalPromise
  assert.equal(signal.from, host.state.you.id)
  assert.equal(signal.kind, 'offer')
  const badTarget = await host.call('voice:signal', { to: 'nobody', kind: 'offer', data: {} })
  assert.equal(badTarget.ok, false, 'unknown voice target rejected')
  log('سیگنالینگِ صدا فقط برای عضوِ همان اتاق می‌رود')

  // ------------------------------------ کنترلِ صدای میزبان: پنج موردِ مرحلهٔ ۳
  const selfVoice = () => p2.state.players.find((p) => p.id === p2.state.you.id).voice

  // ۱) درخواستِ سکوت با دلیل، برای همه
  const askAll = await host.call('voice:request', { to: 'all', reason: 'echo' })
  assert.equal(askAll.ok, true, askAll.error)
  await p2.until((s) => {
    const one = s.players.find((p) => p.id === p2.state.you.id)
    return one?.voice.request?.reason === 'echo'
  }, 'درخواستِ سکوت به بازیکن می‌رسد')
  const notHostAsk = await p2.call('voice:request', { to: 'all', reason: 'room' })
  assert.equal(notHostAsk.ok, false, 'غیرمیزبان درخواستِ سکوت نمی‌فرستد')
  const accepted = await p2.call('voice:request:reply', { accept: true })
  assert.equal(accepted.ok, true, accepted.error)
  await host.until(
    (s) => s.players.find((p) => p.id === p2.state.you.id)?.voice.request === null,
    'جوابِ بازیکن درخواست را پاک می‌کند',
  )
  assert.equal(selfVoice().mic, false, '«ساکت شدم» میکروفون را می‌بندد')
  log('درخواستِ سکوت با دلیل رسید و «باشه، ساکت شدم» کار کرد')

  // ۲) قطعِ صدا با دلیل — فقط میزبان
  const wrongMute = await p3.call('voice:host:mute', { playerId: p2.state.you.id, reason: 'echo' })
  assert.equal(wrongMute.ok, false, 'غیرمیزبان قطعِ صدا نمی‌کند')
  const mute = await host.call('voice:host:mute', { playerId: p2.state.you.id, reason: 'room' })
  assert.equal(mute.ok, true, mute.error)
  await p2.until((s) => {
    const one = s.players.find((p) => p.id === p2.state.you.id)
    return one?.voice.hostMuted === true && one.voice.hostMuteReason === 'room'
  }, 'قطعِ میزبان به بازیکن می‌رسد')
  const openWhileMuted = await p2.call('voice:set', { mic: true })
  assert.equal(openWhileMuted.ok, false, 'بازیکنِ قطع‌شده میکروفون باز نمی‌کند')
  assert.equal(selfVoice().deaf, false, 'بازیکنِ قطع‌شده همچنان می‌شنود')
  const chatWhileMuted = await p2.call('chat:send', { text: 'من هنوز هستم و می‌نویسم.' })
  assert.equal(chatWhileMuted.ok, true, 'بازیکنِ قطع‌شده چت می‌کند')
  const askOpen = await p2.call('voice:unmute:ask')
  assert.equal(askOpen.ok, true, askOpen.error)
  await host.until(
    (s) => s.voiceControl.unmute.some((one) => one.playerId === p2.state.you.id),
    'درخواستِ باز کردن به میزبان می‌رسد',
  )
  const reopen = await host.call('voice:host:unmute', { playerId: p2.state.you.id })
  assert.equal(reopen.ok, true, reopen.error)
  await p2.until(
    (s) => s.players.find((p) => p.id === p2.state.you.id)?.voice.hostMuted === false,
    'باز کردنِ میزبان به بازیکن می‌رسد',
  )
  log('قطعِ صدا با دلیل: فقط میزبان، بازیکن می‌شنود و چت می‌کند و درخواستِ باز کردن می‌دهد')

  // ۳) قطعِ همه و بعد نوبت
  const ghostOn = await host.call('voice:ghost', { on: true })
  assert.equal(ghostOn.ok, true, ghostOn.error)
  await p2.until((s) => s.voiceControl.ghost === true, 'قطعِ همه به همه می‌رسد')
  const ghostOpen = await p2.call('voice:set', { mic: true })
  assert.equal(ghostOpen.ok, false, 'قطعِ همه میکروفون را می‌بندد')
  const wrongTurn = await p2.call('voice:turn', { playerId: p3.state.you.id })
  assert.equal(wrongTurn.ok, false, 'غیرمیزبان نوبت نمی‌دهد')
  await host.call('voice:turn', { playerId: p2.state.you.id })
  await p2.until(
    (s) => s.players.find((p) => p.id === p2.state.you.id)?.voice.turn === true,
    'نوبت به بازیکن می‌رسد',
  )
  await p3.until(
    (s) => s.voiceControl.turnId === p2.state.you.id && s.voiceControl.turnName.length > 0,
    'همه نوبت را می‌بینند',
  )
  const turnOpen = await p2.call('voice:set', { mic: true })
  assert.equal(turnOpen.ok, true, turnOpen.error)
  const ghostOff = await host.call('voice:ghost', { on: false })
  assert.equal(ghostOff.ok, true, ghostOff.error)
  await p2.until((s) => s.voiceControl.ghost === false, 'پایانِ قطعِ همه')
  log('قطعِ همه و نوبت‌دادنِ یکی‌یکی کار کرد؛ نوبت برای همه دیده می‌شود')

  // پیام خصوصی: فقط دو طرف
  const dmText = 'رازِ من: عکس ساعت ۲۲:۰۴ را نشان می‌دهد.'
  const dmAck = await host.call('dm:send', { to: j2.playerId, text: dmText })
  assert.equal(dmAck.ok, true)
  await p2.until((s) => s.messages.some((m) => m.kind === 'dm' && m.text === dmText), 'dm delivered')
  await new Promise((r) => setTimeout(r, 250))
  assert.equal(p3.state.messages.filter((m) => m.kind === 'dm').length, 0, 'third player sees no DM')
  log('پیامِ خصوصی فقط برای دو نفر نمایش داده شد')

  const selfDm = await host.call('dm:send', { to: host.state.you.id, text: 'به خودم' })
  assert.equal(selfDm.ok, false, 'self dm rejected')

  // تصمیمِ گروهی
  const choiceWait = host.until((s) => s.phase === 'choice', 'choice')
  await host.call('game:advance')
  await choiceWait

  await host.call('game:choice', { a: 'study', b: 'parvaneh' })
  await p2.call('game:choice', { a: 'study', b: 'colonel' })
  await p3.call('game:choice', { a: 'garden', b: 'parvaneh' })
  await host.until((s) => s.choice.votedCount === 3, 'all choice votes')
  log('سه رأیِ تصمیم ثبت شد')

  const voteWait = host.until((s) => s.phase === 'vote', 'vote')
  await host.call('game:advance')
  const voteState = await voteWait
  assert.equal(voteState.choice.result.a, 'study', 'majority: study')
  assert.equal(voteState.choice.result.b, 'parvaneh', 'majority: parvaneh')
  log('اکثریت: اتاق کار + بازجوییِ پروانه')

  await host.call('game:vote', { culprit: 'parvaneh', misleader: misleadingPlayerId })
  const p2Id = p2.state.you.id
  const wrongGuess = states
    .map((s) => s.you.id)
    .find((id) => id !== misleadingPlayerId && id !== p2Id)
  await p2.call('game:vote', { culprit: 'colonel', misleader: wrongGuess })
  await p3.call('game:vote', { culprit: 'parvaneh', misleader: misleadingPlayerId })
  await host.until((s) => s.vote.votedCount === 3, 'all final votes')

  const revealWait = host.until((s) => s.phase === 'reveal', 'reveal')
  await host.call('game:advance')
  const reveal = await revealWait
  assert.equal(reveal.reveal.ending.id, 'tape')
  assert.equal(reveal.reveal.ending.verdict, 'true')
  assert.equal(reveal.reveal.solution.culpritId, 'parvaneh')
  assert.equal(reveal.reveal.misleadingPlayerId, misleadingPlayerId)
  log('پرده: «' + reveal.reveal.ending.title + '» — پایانِ واقعی')

  const hostScore = reveal.reveal.scores.find((s) => s.playerId === host.state.you.id)
  assert.equal(hostScore.score, 140, 'correct culprit + misleader = 140')
  assert.equal(hostScore.culpritOk, true)
  assert.equal(hostScore.misleaderOk, true)
  const wrongScore = reveal.reveal.scores.find((s) => s.playerId === p2.state.you.id)
  assert.equal(wrongScore.score, 0)
  log('امتیازها درست محاسبه شد (۱۴۰ / ۰ / ۱۴۰)')

  const scoresWait = host.until((s) => s.phase === 'scores', 'scores')
  await host.call('game:advance')
  const scores = await scoresWait
  assert.equal(scores.phase, 'scores')
  assert.ok(scores.reveal.scores[0].score === 140)
  log('جدولِ امتیازها باز شد')

  // اتصالِ دوباره
  const resumeClient = await Client.connect()
  const resumed = await resumeClient.call('room:resume', {
    code,
    playerId: p2.state.you.id,
  })
  assert.equal(resumed.ok, true)
  const afterResume = await resumeClient.until((s) => s.phase === 'scores', 'resume state')
  assert.equal(afterResume.players.length, 3)
  log('بازگشت به اتاق با همان شناسه کار کرد')

  host.close()
  p2.close()
  p3.close()
  resumeClient.close()

  console.log('\n— اتاقِ شش‌نفره و شاخهٔ باغ —')
  const h6 = await Client.connect()
  const room6 = await h6.call('room:create', { name: 'میزبان۶', targetPlayers: 6 })
  assert.equal(room6.ok, true)
  const clients = [h6]
  for (let i = 2; i <= 6; i += 1) {
    const c = await Client.connect()
    const res = await c.call('room:join', { code: room6.code, name: `بازیکن${i}` })
    assert.equal(res.ok, true, `join ${i}`)
    clients.push(c)
  }
  await h6.until((s) => s.players.length === 6, 'six players')
  log('اتاقِ شش‌نفره پر شد')

  const secretWait6 = h6.until((s) => s.phase === 'secrets', 'secrets 6')
  await h6.call('game:advance')
  await h6.call('game:advance') // briefing → secrets
  await secretWait6
  await new Promise((r) => setTimeout(r, 200))
  const titles6 = uniqueTitles(clients.map((c) => c.state.you.card))
  assert.equal(titles6.length, 6, 'each of six players has exactly one fragment')
  assert.equal(new Set(titles6).size, 6)
  assert.ok(titles6.includes('دفترِ حساب‌رسیدگی'))
  log('شش کارتِ یکتا شاملِ کارتِ انگیزه')

  const choice6 = h6.until((s) => s.phase === 'choice', 'choice 6')
  await h6.call('game:advance')
  await h6.call('game:advance')
  await choice6
  for (const c of clients) {
    await c.call('game:choice', { a: 'garden', b: 'colonel' })
  }
  await h6.until((s) => s.choice.votedCount === 6, 'choice votes 6')
  const vote6 = h6.until((s) => s.phase === 'vote', 'vote 6')
  await h6.call('game:advance')
  await vote6
  for (const [index, c] of clients.entries()) {
    await c.call('game:vote', {
      culprit: index % 2 === 0 ? 'colonel' : 'parvaneh',
      misleader: clients[(index + 1) % clients.length].state.you.id,
    })
  }
  await h6.until((s) => s.vote.votedCount === 6, 'votes 6')
  const reveal6Wait = h6.until((s) => s.phase === 'reveal', 'reveal 6')
  await h6.call('game:advance')
  const reveal6 = await reveal6Wait
  assert.equal(reveal6.reveal.ending.id, 'garden')
  assert.equal(reveal6.reveal.ending.verdict, 'false')
  log('انتخابِ باغ → پایانِ «' + reveal6.reveal.ending.title + '» (اشتباه)')

  clients.forEach((c) => c.close())

  console.log('\n— اتاقِ سوم: اتاق کار + بازجوییِ سرهنگ —')
  const h7 = await Client.connect()
  const room3b = await h7.call('room:create', { name: 'میزبان۳', targetPlayers: 3 })
  assert.equal(room3b.ok, true)
  const trio = [h7]
  for (let i = 2; i <= 3; i += 1) {
    const c = await Client.connect()
    const res = await c.call('room:join', { code: room3b.code, name: `مهمان${i}` })
    assert.equal(res.ok, true, `join ${i}`)
    trio.push(c)
  }
  await h7.until((s) => s.players.length === 3, 'three players again')

  const secretWait3 = h7.until((s) => s.phase === 'secrets', 'secrets 3')
  await h7.call('game:advance')
  await h7.call('game:advance')
  await secretWait3
  await Promise.all(trio.map((c) => c.call('secret:ready')))
  await h7.until((s) => s.phase === 'discussion', 'discussion 3')

  const choiceWait3 = h7.until((s) => s.phase === 'choice', 'choice 3')
  await h7.call('game:advance')
  await choiceWait3
  for (const c of trio) {
    await c.call('game:choice', { a: 'study', b: 'colonel' })
  }
  await h7.until((s) => s.choice.votedCount === 3, 'choice votes 3')
  const voteWait3 = h7.until((s) => s.phase === 'vote', 'vote 3')
  await h7.call('game:advance')
  await voteWait3

  for (const c of trio) {
    const other = trio.find((o) => o !== c).state.you.id
    await c.call('game:vote', { culprit: 'parvaneh', misleader: other })
  }
  await h7.until((s) => s.vote.votedCount === 3, 'votes 3')
  const revealWait3 = h7.until((s) => s.phase === 'reveal', 'reveal 3')
  await h7.call('game:advance')
  const reveal3 = await revealWait3
  assert.equal(reveal3.reveal.ending.id, 'witness_colonel')
  assert.equal(reveal3.reveal.ending.verdict, 'partial')
  assert.equal(reveal3.reveal.choiceResult.a, 'study')
  assert.equal(reveal3.reveal.choiceResult.b, 'colonel')
  assert.equal(reveal3.reveal.solution.culpritId, 'parvaneh')
  assert.ok(
    reveal3.reveal.ballots.every((ballot) => ballot.culpritOk),
    'every ballot named the real culprit',
  )
  log('اتاق کار + سرهنگ → پایانِ «' + reveal3.reveal.ending.title + '» (نیمه‌کاره)')

  trio.forEach((c) => c.close())

  console.log('\n— اتاقِ دو‌نفره —')
  const h2 = await Client.connect()
  const room2 = await h2.call('room:create', { name: 'میزبان۲', targetPlayers: 2 })
  assert.equal(room2.ok, true, 'create 2-player room')
  assert.equal(h2.state.targetPlayers, 2)
  const soloStart = await h2.call('game:advance')
  assert.equal(soloStart.ok, false, 'one player cannot start')
  log('اتاقِ دو‌نفره ساخته شد و با یک نفر شروع نشد')

  const p2b = await Client.connect()
  const join2 = await p2b.call('room:join', { code: room2.code, name: 'مهمان۲' })
  assert.equal(join2.ok, true, 'join 2-player room')
  await h2.until((s) => s.players.length === 2, 'two players')

  const secret2 = h2.until((s) => s.phase === 'secrets', 'secrets 2')
  await h2.call('game:advance')
  await h2.call('game:advance')
  await secret2
  await new Promise((r) => setTimeout(r, 200))
  const titles2 = uniqueTitles([h2.state.you.card, p2b.state.you.card])
  assert.equal(titles2.length, 6, 'two players split all six fragments')
  assert.equal(new Set(titles2).size, 6, 'no fragment repeats')
  assert.ok(titles2.includes('پیامِ ناشناس'), 'misleading card dealt')
  log('دو بازیکن همهٔ شش تکه را بدونِ تکرار گرفتند')

  await Promise.all([h2.call('secret:ready'), p2b.call('secret:ready')])
  await h2.until((s) => s.phase === 'discussion', 'discussion 2')

  const choice2 = h2.until((s) => s.phase === 'choice', 'choice 2')
  await h2.call('game:advance')
  await choice2
  await h2.call('game:choice', { a: 'study', b: 'colonel' })
  await p2b.call('game:choice', { a: 'study', b: 'colonel' })
  const vote2 = h2.until((s) => s.phase === 'vote', 'vote 2')
  await h2.call('game:advance')
  await vote2

  const misleading2 = [h2, p2b]
    .find((c) => c.state.you.card.some((f) => f.id === 'voicemail'))
    .state.you.id
  for (const c of [h2, p2b]) {
    await c.call('game:vote', { culprit: 'parvaneh', misleader: misleading2 })
  }
  await h2.until((s) => s.vote.votedCount === 2, 'votes 2')
  const reveal2Wait = h2.until((s) => s.phase === 'reveal', 'reveal 2')
  await h2.call('game:advance')
  const reveal2 = await reveal2Wait
  assert.equal(reveal2.reveal.ending.id, 'witness_colonel')
  assert.equal(reveal2.reveal.ballots.length, 2)
  assert.ok(reveal2.reveal.ballots.every((b) => b.culpritOk && b.misleaderOk))
  log('رأیِ دو‌نفره → پایانِ «' + reveal2.reveal.ending.title + '»')

  h2.close()
  p2b.close()
  console.log('\nهمهٔ بررسی‌ها موفق بود.\n')
  process.exit(0)
}

main().catch((error) => {
  console.error('\n✗ شکست:', error.message)
  process.exit(1)
})
