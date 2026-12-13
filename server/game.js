// ---------------------------------------------------------------------------
//  هستهٔ بازی — بدونِ I/O، بدونِ سوکت، بدونِ تایمر
//  هم سرورِ محلیِ Node و هم Workerِ آنلاین از همین فایل استفاده می‌کنند تا
//  قوانینِ بازی در دو جا از هم جدا نشوند.
// ---------------------------------------------------------------------------

import { CASE, publicCase, bundlesFor, fragmentsFor, endingFor } from './case.js'
import { casePoints } from './accounts.js'

export const CASE_VIEW = publicCase()
export const MAX_MESSAGES = 300
export const MIN_PLAYERS = 2
export const MAX_PLAYERS = 6

// روایتِ صوتیِ اتاق: یک صدا برای همهٔ بازیکن‌ها، فقط با دستورِ میزبان.
export const AUDIO_SRC = { mard: '/api/media/ravi-mard.mp3', zan: '/api/media/ravi-zan.mp3' }
export const AUDIO_MS = { mard: 55_500, zan: 54_100 }
export const AUDIO_VOICES = ['mard', 'zan']
export const REWIND_MS = 5_000

// صدای زندهٔ بازیکن‌ها: میکروفون پیش‌فرض خاموش است. این وضعیت روی سرور می‌ماند
// تا همه نشانگرِ درست را ببینند؛ خودِ صدا از مسیرِ WebRTC بین بازیکن‌ها می‌رود.
export function createVoice() {
  return { mic: false, deaf: false, silent: false, hostMuted: false, hostMuteReason: '' }
}

// دلیل‌های آمادهٔ میزبان — کلید ذخیره می‌شود، متن روی کلاینت
// (هر دو طرف باید یک فهرست داشته باشند تا زبان یکدست بماند).
export const VOICE_REASONS = ['echo', 'room', 'important']
export const cleanReason = (raw) => (VOICE_REASONS.includes(raw) ? raw : 'echo')

// کنترل‌های میزبان روی صدا: درخواستِ سکوت، قطع، «قطعِ همه» و نوبت‌ها.
export function createVoiceControl() {
  return { ghost: false, turnId: null, requests: {}, unmute: {}, muteReason: '' }
}

export function voiceControlOf(room) {
  if (!room.voiceControl) room.voiceControl = createVoiceControl()
  return room.voiceControl
}

export function cleanVoice(raw, current = createVoice()) {
  const base = { ...createVoice(), ...(current ?? {}) }
  if (!raw || typeof raw !== 'object') return base
  const next = { ...base }
  if (typeof raw.mic === 'boolean') next.mic = raw.mic
  if (typeof raw.deaf === 'boolean') next.deaf = raw.deaf
  if (typeof raw.silent === 'boolean') next.silent = raw.silent
  // فقط میزبان این دو را می‌فرستد؛ کلاینت عادی هرگز
  if (typeof raw.hostMuted === 'boolean') next.hostMuted = raw.hostMuted
  if (typeof raw.hostMuteReason === 'string') next.hostMuteReason = cleanReason(raw.hostMuteReason)
  // «قطعِ کلِ صدا» یعنی نه می‌شنود، نه حرف می‌زند.
  if (next.silent) next.mic = false
  // کسی که میزبان قطعش کرده، تا اجازهٔ تازه میکروفون باز نمی‌کند.
  if (next.hostMuted) next.mic = false
  return next
}

// آیا این بازیکن الان اجازهٔ باز کردنِ میکروفون دارد؟
export function maySpeak(room, player) {
  if (!player) return false
  const control = voiceControlOf(room)
  if (player.voice?.hostMuted) return false
  if (player.voice?.silent) return false
  if (control.ghost && control.turnId !== player.id && player.id !== room.hostId) return false
  return true
}

export function createAudio(now = Date.now()) {
  return { voice: 'mard', playing: false, position: 0, at: now, requests: {} }
}

export function audioDuration(audio) {
  return AUDIO_MS[audio?.voice] ?? AUDIO_MS.mard
}

// جای فعلیِ صدا را در «همین لحظه» حساب می‌کند. ذخیره‌شده = مبدأ + زمانِ پخش.
export function audioClock(audio, now = Date.now()) {
  const dur = audioDuration(audio)
  const base = Math.min(Math.max(0, Number(audio?.position) || 0), dur)
  if (!audio?.playing) return base
  return Math.min(dur, base + Math.max(0, now - (Number(audio.at) || now)))
}

// وقتی نوار به آخر می‌رسد، سرور خودش آن را «نگه‌داشته» می‌کند.
export function stopAudioAtEnd(room, now = Date.now()) {
  const audio = room.audio
  if (!audio?.playing) return
  if (audio.position + Math.max(0, now - audio.at) >= audioDuration(audio)) {
    audio.position = audioDuration(audio)
    audio.playing = false
    audio.at = now
  }
}

export function audioView(room, viewer, now = Date.now()) {
  const audio = room.audio
  return {
    voice: audio.voice,
    src: AUDIO_SRC[audio.voice] ?? AUDIO_SRC.mard,
    playing: audio.playing,
    position: Math.round(audioClock(audio, now)),
    duration: audioDuration(audio),
    serverTime: now,
    hostId: room.hostId,
    requests: Object.values(audio.requests ?? {})
      .sort((x, y) => x.at - y.at)
      .map((r) => ({ playerId: r.playerId, name: r.name, at: r.at })),
    mine: Boolean(audio.requests?.[viewer?.id]),
  }
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function randomCode() {
  let code = ''
  for (let i = 0; i < 4; i += 1) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]
  }
  return code
}

export function cleanName(raw) {
  return String(raw ?? '')
    .replace(/[\u200c\u200f\u200e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18)
}

// تختهٔ کارآگاهی که به گروه نشان داده می‌شود: فقط خواندنی و کوچک.
// هر کارت برچسب و جای خودش روی یک کادرِ درصدی را دارد؛ رشته‌ها به کارت‌ها اشاره می‌کنند.
export function cleanBoard(raw) {
  if (!raw || typeof raw !== 'object') return null
  const kinds = ['person', 'clue', 'time']
  const cards = []
  const seen = new Set()
  for (const card of Array.isArray(raw.cards) ? raw.cards.slice(0, 24) : []) {
    if (!card || typeof card !== 'object') continue
    const id = String(card.id ?? '').slice(0, 40)
    const label = String(card.label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
    if (!id || !label || seen.has(id) || !kinds.includes(card.kind)) continue
    const rawX = Number(card.x)
    const rawY = Number(card.y)
    const x = Number.isFinite(rawX) ? Math.min(96, Math.max(4, Math.round(rawX))) : 50
    const y = Number.isFinite(rawY) ? Math.min(94, Math.max(6, Math.round(rawY))) : 50
    seen.add(id)
    cards.push({ id, kind: card.kind, label, x, y })
  }
  if (cards.length === 0) return null
  const links = []
  for (const link of Array.isArray(raw.links) ? raw.links.slice(0, 40) : []) {
    if (!link || typeof link !== 'object') continue
    const from = String(link.from ?? '')
    const to = String(link.to ?? '')
    if (!seen.has(from) || !seen.has(to) || from === to) continue
    if (links.some((one) => (one.from === from && one.to === to) || (one.from === to && one.to === from))) {
      continue
    }
    links.push({ from, to })
  }
  return { cards, links }
}

export function shuffle(list) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// کارِ واقعیِ هر بازیکن در پرونده: سرنخ‌هایی که دیده، هایلایت و یادداشت.
// فقط سرور این‌ها را می‌شمارد و امتیاز را خودش حساب می‌کند.
export function createWork() {
  return { clues: [], highlights: 0, notes: 0 }
}

export function newPlayer({ name, socketId = null, isHost = false, userId = null, guestId = '', accountName = '', now = Date.now() }) {
  return {
    id: crypto.randomUUID(),
    name,
    socketId,
    isHost,
    ready: false,
    connected: true,
    bundle: [],
    voice: createVoice(),
    work: createWork(),
    userId: userId || null,
    guestId: guestId || '',
    accountName: accountName || '',
    joinedAt: now,
    lastSeen: now,
  }
}

// سرنخ فقط از کارت‌های خودِ بازیکن پذیرفته می‌شود؛ بقیه نادیده گرفته می‌شوند.
export function cleanWorkEvent(raw, player) {
  const kind = String(raw?.kind ?? '')
  if (kind === 'clue') {
    const id = String(raw?.id ?? '')
    return player?.bundle?.includes(id) ? { kind, id } : null
  }
  if (kind === 'highlight' || kind === 'note') return { kind }
  return null
}

export function recordWork(player, event) {
  if (!player || !event) return
  if (!player.work) player.work = createWork()
  if (event.kind === 'clue') {
    if (!player.work.clues.includes(event.id)) player.work.clues.push(event.id)
    return
  }
  if (event.kind === 'highlight') {
    player.work.highlights = Math.min(40, (Number(player.work.highlights) || 0) + 1)
    return
  }
  if (event.kind === 'note') {
    player.work.notes = Math.min(40, (Number(player.work.notes) || 0) + 1)
  }
}

export function createRoom({ code, name, targetPlayers, now = Date.now(), userId = null, guestId = '', accountName = '' }) {
  const host = newPlayer({ name, isHost: true, userId, guestId, accountName, now })
  const target = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(targetPlayers) || 5))
  return {
    code,
    phase: 'lobby',
    hostId: host.id,
    primaryHostId: host.id,
    audio: createAudio(now),
    voiceControl: createVoiceControl(),
    targetPlayers: target,
    caseId: CASE.id,
    players: [host],
    messages: [],
    choiceVotes: {},
    choiceResult: null,
    finalVotes: {},
    reveal: null,
    createdAt: now,
    updatedAt: now,
  }
}

export function addMessage(room, msg, now = Date.now()) {
  room.messages.push({
    id: crypto.randomUUID(),
    at: now,
    ...msg,
  })
  if (room.messages.length > MAX_MESSAGES) {
    room.messages.splice(0, room.messages.length - MAX_MESSAGES)
  }
}

export function system(room, text, now = Date.now()) {
  addMessage(room, { kind: 'system', from: null, fromName: '', text }, now)
}

export function findPlayer(room, playerId) {
  return room.players.find((p) => p.id === playerId) || null
}

export function misleaderPlayerId(room) {
  const holder = room.players.find((p) => p.bundle.includes('voicemail'))
  return holder ? holder.id : null
}

export function assignCards(room) {
  const bundles = bundlesFor(room.players.length)
  const order = shuffle(room.players)
  order.forEach((player, index) => {
    player.bundle = bundles[index % bundles.length]
  })
}

export function tallyChoice(room) {
  const a = { study: 0, garden: 0 }
  const b = { parvaneh: 0, colonel: 0 }
  Object.values(room.choiceVotes).forEach((vote) => {
    if (a[vote.a] !== undefined) a[vote.a] += 1
    if (b[vote.b] !== undefined) b[vote.b] += 1
  })
  const pick = (counts, fallback) => {
    const entries = Object.entries(counts)
    const top = Math.max(...entries.map(([, n]) => n))
    const winners = entries.filter(([, n]) => n === top).map(([k]) => k)
    return winners.length === 1 ? winners[0] : fallback
  }
  return { a: pick(a, 'study'), b: pick(b, 'parvaneh'), counts: { a, b } }
}

export function buildReveal(room) {
  const ending = endingFor(room.choiceResult?.a, room.choiceResult?.b)
  const misleadingId = misleaderPlayerId(room)
  const ballots = room.players.map((p) => {
    const vote = room.finalVotes[p.id] || {}
    const culpritOk = vote.culprit === CASE.solution.culpritId
    const misleaderOk = Boolean(vote.misleader) && vote.misleader === misleadingId
    return {
      playerId: p.id,
      name: p.name,
      culprit: vote.culprit || null,
      misleader: vote.misleader || null,
      culpritOk,
      misleaderOk,
      score: (culpritOk ? 100 : 0) + (misleaderOk ? 40 : 0),
      points: casePoints({ work: p.work, culpritOk, misleaderOk }),
      cardTitles: fragmentsFor(p.bundle).map((f) => f.title),
    }
  })
  const scores = [...ballots].sort((x, y) => y.score - x.score || x.name.localeCompare(y.name))
  return {
    ending,
    solution: CASE.solution,
    ballots,
    scores,
    misleadingPlayerId: misleadingId,
    misleadingPlayerName: misleadingId ? findPlayer(room, misleadingId)?.name ?? '' : '',
    choiceResult: room.choiceResult,
  }
}

export function stateFor(room, viewer, now = Date.now()) {
  stopAudioAtEnd(room, now)
  const inGame = room.phase !== 'lobby'
  const revealed = room.phase === 'reveal' || room.phase === 'scores'
  const votersChoice = room.choiceVotes[viewer.id] || null
  const myVote = room.finalVotes[viewer.id] || null
  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    targetPlayers: room.targetPlayers,
    case: CASE_VIEW,
    you: {
      id: viewer.id,
      name: viewer.name,
      isHost: viewer.id === room.hostId,
      ready: viewer.ready,
      account: Boolean(viewer.userId),
      card: inGame ? fragmentsFor(viewer.bundle) : [],
    },
    players: room.players.map((p) => {
      const voice = { ...createVoice(), ...(p.voice ?? {}) }
      const request = room.voiceControl?.requests?.[p.id]
      return {
        id: p.id,
        name: p.name,
        isHost: p.id === room.hostId,
        ready: p.ready,
        connected: p.connected,
        voice: {
          ...voice,
          canSpeak: maySpeak(room, p),
          turn: room.voiceControl?.turnId === p.id,
          request: request ? { reason: cleanReason(request.reason), at: request.at } : null,
        },
      }
    }),
    voiceControl: {
      ghost: Boolean(room.voiceControl?.ghost),
      turnId: room.voiceControl?.turnId ?? null,
      turnName: room.voiceControl?.turnId
        ? findPlayer(room, room.voiceControl.turnId)?.name ?? ''
        : '',
      unmute: Object.values(room.voiceControl?.unmute ?? {})
        .sort((a, b) => a.at - b.at)
        .map((one) => ({ playerId: one.playerId, name: one.name, at: one.at })),
    },
    messages: room.messages.filter(
      (m) => m.kind !== 'dm' || m.from === viewer.id || m.to === viewer.id,
    ),
    choice: {
      mine: votersChoice,
      result: room.choiceResult,
      votedCount: Object.keys(room.choiceVotes).length,
    },
    vote: {
      mine: myVote,
      votedCount: Object.keys(room.finalVotes).length,
    },
    reveal: revealed ? room.reveal : null,
    audio: audioView(room, viewer, now),
    canAdvance: viewer.id === room.hostId,
  }
}

export function advance(room, now = Date.now()) {
  switch (room.phase) {
    case 'lobby': {
      room.phase = 'briefing'
      assignCards(room)
      room.players.forEach((p) => {
        p.ready = false
      })
      system(room, 'پرونده باز شد. همه در راهروی طبقهٔ بالا جمع شده‌اند.', now)
      break
    }
    case 'briefing':
      room.phase = 'secrets'
      system(room, 'کارت‌های شخصی پخش شد. هر کارت فقط برای صاحبش است.', now)
      break
    case 'secrets':
      room.phase = 'discussion'
      system(room, 'بحث آزاد شروع شد. با هم حرف بزنید — تنها راهِ حلِ پرونده همین است.', now)
      break
    case 'discussion':
      room.phase = 'choice'
      system(room, 'وقتِ تصمیم است: کجا را می‌گردیم و با کی حرف می‌زنیم.', now)
      break
    case 'choice': {
      room.choiceResult = tallyChoice(room)
      const labelA =
        CASE.choices.a.options.find((o) => o.id === room.choiceResult.a)?.label ?? ''
      const labelB =
        CASE.choices.b.options.find((o) => o.id === room.choiceResult.b)?.label ?? ''
      room.phase = 'vote'
      system(room, `گروه تصمیم گرفت: ${labelA} — و بازجوییِ ${labelB}.`, now)
      break
    }
    case 'vote':
      room.reveal = buildReveal(room)
      room.phase = 'reveal'
      system(room, 'پرده بالا رفت.', now)
      break
    case 'reveal':
      room.phase = 'scores'
      break
    case 'scores':
      resetToLobby(room, now)
      break
    default:
      break
  }
}

export function resetToLobby(room, now = Date.now()) {
  room.phase = 'lobby'
  room.messages = []
  room.choiceVotes = {}
  room.choiceResult = null
  room.finalVotes = {}
  room.reveal = null
  room.credited = false
  room.creditedWeek = null
  room.players.forEach((p) => {
    p.ready = false
    p.bundle = []
    p.work = createWork()
  })
  system(room, 'اتاق آمادهٔ یک شبِ دیگر است.', now)
}

export function publicError(message) {
  return { ok: false, error: message }
}

// میزبان: بازیکنی که اتاق را ساخت. اگر قطع شود، میزبانی به بازیکنِ بعدی می‌رود؛
// وقتی برگشت، خودش دوباره میزبان می‌شود. صدا و جایِ پخش دست نمی‌خورند.
export function reconcileHost(room, now = Date.now()) {
  const primary = findPlayer(room, room.primaryHostId)

  if (!primary) {
    // صندلیِ میزبانِ اصلی برای همیشه رفته؛ میزبانِ فعلی، میزبانِ اصلیِ تازه می‌شود.
    const fallback = findPlayer(room, room.hostId) ?? room.players.find((p) => p.connected)
    room.primaryHostId = fallback?.id ?? null
  } else if (primary.connected) {
    if (primary.id !== room.hostId) {
      room.hostId = primary.id
      system(room, `${primary.name} برگشت و دوباره میزبان شد.`, now)
    }
    return
  }

  const current = findPlayer(room, room.hostId)
  if (current?.connected) return

  const next = room.players
    .filter((p) => p.connected)
    .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))[0]
  if (!next || next.id === room.hostId) return
  room.hostId = next.id
  system(room, `${next.name} حالا میزبان است.`, now)
}
