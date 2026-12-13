// ---------------------------------------------------------------------------
//  لایهٔ سوکتِ سرورِ محلی — اتاق‌ها در حافظه، قوانین در game.js
//  تمامِ وضعیت روی سرور است؛ کلاینت فقط نمایش می‌دهد.
// ---------------------------------------------------------------------------

import { CASE } from './case.js'
import { createMemoryStore } from './memoryStore.js'
import {
  cleanGuestId,
  createAccountApi,
  creditCase,
  guestGuard,
  weekKey,
} from './accounts.js'
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  addMessage,
  advance,
  assignCards,
  cleanBoard,
  cleanName,
  cleanVoice,
  cleanReason,
  createVoice,
  maySpeak,
  voiceControlOf,
  audioDuration,
  audioClock,
  cleanWorkEvent,
  createRoom,
  findPlayer,
  newPlayer,
  publicError,
  recordWork,
  randomCode,
  reconcileHost,
  resetToLobby,
  REWIND_MS,
  stateFor,
  AUDIO_VOICES,
} from './game.js'

const LOBBY_GRACE_MS = 30_000
const TEST_MODE = process.env.MYSTERY_TEST === '1'

const rooms = new Map()

// حساب‌ها و امتیازها روی همین پروسه می‌مانند (سرورِ محلی و تست‌های Node).
const store = createMemoryStore()
const accounts = createAccountApi(store, { googleReady: Boolean(process.env.GOOGLE_CLIENT_ID) })

async function identity(payload) {
  const auth = payload?.auth ?? payload ?? {}
  const token = String(auth?.token ?? '')
  const account = token ? await store.sessionUser(token) : null
  return {
    userId: account?.id ?? null,
    accountName: account?.name ?? '',
    guestId: cleanGuestId(auth?.guestId),
  }
}

function makeCode() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const code = randomCode()
    if (!rooms.has(code)) return code
  }
  throw new Error('room-code-exhausted')
}

function findPlayerBySocket(room, socketId) {
  return room.players.find((p) => p.socketId === socketId) || null
}

function emitState(io, room) {
  room.updatedAt = Date.now()
  room.players.forEach((player) => {
    if (!player.socketId) return
    io.to(player.socketId).emit('state', stateFor(room, player))
  })
}

// صندلیِ یک بازیکنِ قطع‌شده در اتاقِ انتظار برای مدتِ کوتاهی نگه داشته می‌شود
// تا اگر فقط اتصالش لرزید، با همان شناسه برگردد؛ بعد از آن صندلی آزاد می‌شود.
function holdLobbySeat(io, room, player) {
  clearTimeout(player.dropTimer)
  player.dropTimer = setTimeout(() => {
    if (room.phase !== 'lobby' || player.connected) return
    room.players = room.players.filter((p) => p.id !== player.id)
    if (room.players.length === 0) {
      rooms.delete(room.code)
      return
    }
    addMessage(room, { kind: 'system', from: null, fromName: '', text: `${player.name} از اتاق خارج شد.` })
    reconcileHost(room)
    emitState(io, room)
  }, LOBBY_GRACE_MS)
  player.dropTimer.unref?.()
}

export function attachGame(io) {
  io.on('connection', (socket) => {
    const joinRoom = ({ code, playerId }) => {
      const room = rooms.get(String(code || '').toUpperCase())
      if (!room) return null
      const player = findPlayer(room, playerId)
      if (!player) return null
      clearTimeout(player.dropTimer)
      player.dropTimer = null
      player.socketId = socket.id
      player.connected = true
      player.lastSeen = Date.now()
      socket.data.code = room.code
      socket.data.playerId = player.id
      socket.join(room.code)
      return { room, player }
    }

    socket.on('room:create', async ({ name, targetPlayers, auth } = {}, ack) => {
      const nickname = cleanName(name)
      if (nickname.length < 2) {
        return ack?.(publicError('اسم باید دستِ‌کم دو حرف باشد.'))
      }
      const who = await identity({ auth })
      const room = createRoom({ code: makeCode(), name: nickname, targetPlayers, ...who })
      const player = room.players[0]
      rooms.set(room.code, room)
      socket.join(room.code)
      player.socketId = socket.id
      socket.data.code = room.code
      socket.data.playerId = player.id
      addMessage(room, { kind: 'system', from: null, fromName: '', text: `${player.name} اتاق را ساخت.` })
      emitState(io, room)
      ack?.({ ok: true, code: room.code, playerId: player.id })
    })

    socket.on('room:join', async ({ code, name, auth } = {}, ack) => {
      const room = rooms.get(String(code || '').toUpperCase().trim())
      if (!room) return ack?.(publicError('اتاقی با این کد پیدا نشد.'))
      const nickname = cleanName(name)
      if (nickname.length < 2) return ack?.(publicError('اسم باید دستِ‌کم دو حرف باشد.'))
      if (room.phase !== 'lobby') return ack?.(publicError('این بازی شروع شده است.'))
      if (room.players.length >= room.targetPlayers) {
        return ack?.(publicError('اتاق پر است. از میزبان بخواهید تعداد بازیکن‌ها را بالا ببرد.'))
      }
      if (room.players.some((p) => p.name === nickname)) {
        return ack?.(publicError('این اسم در اتاق هست؛ یک اسم دیگر انتخاب کنید.'))
      }
      const who = await identity({ auth })
      const player = newPlayer({ name: nickname, socketId: socket.id, ...who })
      room.players.push(player)
      socket.join(room.code)
      socket.data.code = room.code
      socket.data.playerId = player.id
      addMessage(room, { kind: 'system', from: null, fromName: '', text: `${player.name} وارد اتاق شد.` })
      emitState(io, room)
      ack?.({ ok: true, code: room.code, playerId: player.id })
    })

    socket.on('room:resume', ({ code, playerId } = {}, ack) => {
      const joined = joinRoom({ code, playerId })
      if (!joined) return ack?.(publicError('اتاق یا بازیکن پیدا نشد.'))
      reconcileHost(joined.room)
      emitState(io, joined.room)
      ack?.({ ok: true, code: joined.room.code, playerId: joined.player.id })
    })

    const withRoom = (fn) => {
      const room = rooms.get(socket.data.code)
      if (!room) return
      const player = findPlayerBySocket(room, socket.id)
      if (!player) return
      fn(room, player)
    }

    socket.on('room:leave', () => {
      withRoom((room, player) => {
        clearTimeout(player.dropTimer)
        player.dropTimer = null
        if (room.phase === 'lobby') {
          room.players = room.players.filter((p) => p.id !== player.id)
          addMessage(room, { kind: 'system', from: null, fromName: '', text: `${player.name} اتاق را ترک کرد.` })
        } else {
          player.connected = false
          player.socketId = null
          addMessage(room, { kind: 'system', from: null, fromName: '', text: `${player.name} ارتباطش قطع شد.` })
        }
        socket.leave(room.code)
        socket.data.code = null
        socket.data.playerId = null
        if (room.players.length === 0) {
          rooms.delete(room.code)
          return
        }
        reconcileHost(room)
        emitState(io, room)
      })
    })

    socket.on('room:target', ({ count } = {}, ack) => {
      withRoom((room, player) => {
        if (player.id !== room.hostId || room.phase !== 'lobby') {
          return ack?.(publicError('فقط میزبان در اتاقِ انتظار می‌تواند تعداد را عوض کند.'))
        }
        const next = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(count) || room.targetPlayers))
        if (next < room.players.length) {
          return ack?.(publicError('تعداد نمی‌تواند از بازیکن‌های حاضر کمتر باشد.'))
        }
        room.targetPlayers = next
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    socket.on('game:advance', (_payload, ack) => {
      void (async () => {
        const room = rooms.get(socket.data.code)
        const player = room ? findPlayerBySocket(room, socket.id) : null
        if (!room || !player) return ack?.(publicError('اتاق پیدا نشد.'))
        if (player.id !== room.hostId) {
          return ack?.(publicError('فقط میزبان می‌تواند مرحله را عوض کند.'))
        }
        if (room.phase === 'lobby') {
          if (room.players.filter((p) => p.connected).length < MIN_PLAYERS) {
            return ack?.(publicError('برای شروع دستِ‌کم دو بازیکن لازم است.'))
          }
          const blocked = await guestGuard(store, player)
          if (blocked) return ack?.({ ok: false, error: blocked, reason: 'guest-limit' })
        }
        advance(room)
        if (room.reveal) await creditCase(store, room, Date.now())
        emitState(io, room)
        ack?.({ ok: true })
      })()
    })

    // کارِ واقعیِ داخلِ بازی: سرنخ دیده‌شده، هایلایت و یادداشت.
    // سرور خودش می‌شمارد و بعداً امتیاز را حساب می‌کند.
    socket.on('case:progress', (payload = {}, ack) => {
      withRoom((room, player) => {
        if (room.phase === 'lobby') return ack?.(publicError('امتیازِ پرونده وقتی بازی شروع شود حساب می‌شود.'))
        const event = cleanWorkEvent(payload, player)
        if (!event) return ack?.(publicError('این کار برای این پرونده ثبت نمی‌شود.'))
        recordWork(player, event)
        ack?.({ ok: true })
      })
    })

    // ------------------------------------------------ حساب و لیدربردِ هفتگی

    const ip = String(socket.handshake.address ?? '')
    socket.on('auth:signup', (payload = {}, ack) => {
      void accounts.signup({ ...payload, ip }).then((result) => ack?.(result))
    })
    socket.on('auth:login', (payload = {}, ack) => {
      void accounts.login({ ...payload, ip }).then((result) => ack?.(result))
    })
    socket.on('auth:logout', (payload = {}, ack) => {
      void accounts.logout(payload).then((result) => ack?.(result))
    })
    socket.on('account:me', (payload = {}, ack) => {
      void accounts.me(payload).then((result) => ack?.(result))
    })
    socket.on('board:weekly', (payload = {}, ack) => {
      void accounts.board(payload).then((result) => ack?.(result))
    })

    // فقط برای تستِ محلی: جابه‌جاییِ ساعت و نوشتنِ امتیازِ ساختگی.
    socket.on('test:clock', (payload = {}, ack) => {
      if (!TEST_MODE) return ack?.(publicError('حالتِ تست خاموش است.'))
      void accounts.setClock(payload).then((result) => ack?.(result))
    })
    socket.on('test:seed', (payload = {}, ack) => {
      if (!TEST_MODE) return ack?.(publicError('حالتِ تست خاموش است.'))
      void accounts.seedScore(payload).then((result) => ack?.(result))
    })
    socket.on('test:archived', ({ week } = {}, ack) => {
      if (!TEST_MODE) return ack?.(publicError('حالتِ تست خاموش است.'))
      void store
        .archivedWeek(String(week || weekKey()))
        .then((row) => ack?.({ ok: true, archived: row }))
    })

    socket.on('secret:ready', (_payload, ack) => {
      withRoom((room, player) => {
        if (room.phase !== 'secrets') return ack?.(publicError('الان وقتِ خواندنِ کارت نیست.'))
        player.ready = true
        if (room.players.every((p) => p.ready)) {
          advance(room)
        }
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    socket.on('chat:send', ({ text } = {}, ack) => {
      withRoom((room, player) => {
        const body = String(text ?? '').trim().slice(0, 500)
        if (!body) return
        addMessage(room, { kind: 'public', from: player.id, fromName: player.name, text: body })
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    socket.on('board:share', ({ board } = {}, ack) => {
      withRoom((room, player) => {
        if (room.phase === 'lobby') {
          return ack?.(publicError('تخته را وقتی بازی شروع شود می‌توانی نشان بدهی.'))
        }
        const clean = cleanBoard(board)
        if (!clean) return ack?.(publicError('تخته خالی است؛ اول یک کارت رویش بگذار.'))
        addMessage(room, {
          kind: 'board',
          from: player.id,
          fromName: player.name,
          text: `${player.name} تختهٔ کارآگاهی‌اش را نشان داد.`,
          board: clean,
        })
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    socket.on('voice:set', ({ mic, deaf, silent } = {}, ack) => {
      withRoom((room, player) => {
        // میزبان ممکن است میکروفونِ این بازیکن را بسته باشد یا نوبتِ کسی دیگر باشد.
        if (mic === true && !maySpeak(room, player)) {
          return ack?.(publicError('الان نوبتِ تو نیست یا میزبان میکروفونت را بسته است.'))
        }
        player.voice = cleanVoice({ mic, deaf, silent }, player.voice)
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    // ---------------------------------------------------- کنترلِ صدای میزبان

    // درخواستِ سکوت: برای همه یا یک نفر، با یک دلیلِ کوتاه و محترمانه.
    socket.on('voice:request', ({ to, reason } = {}, ack) => {
      withRoom((room, player) => {
        if (player.id !== room.hostId) {
          return ack?.(publicError('درخواستِ سکوت فقط دستِ میزبان است.'))
        }
        const control = voiceControlOf(room)
        const key = cleanReason(reason)
        const target = String(to ?? 'all')
        const now = Date.now()
        if (target === 'all') {
          for (const one of room.players) {
            if (one.id === room.hostId) continue
            if (one.voice?.silent) continue
            control.requests[one.id] = { reason: key, at: now }
          }
        } else {
          const one = findPlayer(room, target)
          if (!one || one.id === room.hostId) return ack?.(publicError('بازیکن پیدا نشد.'))
          control.requests[one.id] = { reason: key, at: now }
        }
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    // جوابِ بازیکن: «باشه، ساکت شدم» یا «بعداً».
    socket.on('voice:request:reply', ({ accept } = {}, ack) => {
      withRoom((room, player) => {
        const control = voiceControlOf(room)
        if (!control.requests[player.id]) return ack?.(publicError('درخواستی برای تو نیست.'))
        delete control.requests[player.id]
        if (accept === true) {
          player.voice = cleanVoice({ mic: false }, player.voice)
        }
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    // قطعِ صدای یک نفر با دلیل: فقط میزبان. بازیکن همچنان می‌شنود و چت می‌کند.
    socket.on('voice:host:mute', ({ playerId, reason } = {}, ack) => {
      withRoom((room, player) => {
        if (player.id !== room.hostId) return ack?.(publicError('قطعِ صدا فقط دستِ میزبان است.'))
        const one = findPlayer(room, String(playerId ?? ''))
        if (!one || one.id === room.hostId) return ack?.(publicError('بازیکن پیدا نشد.'))
        player.voice = cleanVoice({ mic: false }, player.voice)
        one.voice = cleanVoice(
          { mic: false, hostMuted: true, hostMuteReason: cleanReason(reason) },
          one.voice,
        )
        voiceControlOf(room).muteReason = cleanReason(reason)
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    socket.on('voice:host:unmute', ({ playerId } = {}, ack) => {
      withRoom((room, player) => {
        if (player.id !== room.hostId) return ack?.(publicError('باز کردنِ صدا فقط دستِ میزبان است.'))
        const one = findPlayer(room, String(playerId ?? ''))
        if (!one) return ack?.(publicError('بازیکن پیدا نشد.'))
        one.voice = cleanVoice({ hostMuted: false, hostMuteReason: '' }, one.voice)
        delete voiceControlOf(room).unmute[one.id]
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    // بازیکنِ قطع‌شده می‌تواند از میزبان بخواهد میکروفونش را باز کند.
    socket.on('voice:unmute:ask', (_payload, ack) => {
      withRoom((room, player) => {
        const control = voiceControlOf(room)
        if (!player.voice?.hostMuted) return ack?.(publicError('میکروفونِ تو بسته نیست.'))
        control.unmute[player.id] = { playerId: player.id, name: player.name, at: Date.now() }
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    // «قطعِ همه» و بعد نوبت‌دادنِ یکی‌یکی.
    socket.on('voice:ghost', ({ on } = {}, ack) => {
      withRoom((room, player) => {
        if (player.id !== room.hostId) return ack?.(publicError('قطعِ همه فقط دستِ میزبان است.'))
        const control = voiceControlOf(room)
        control.ghost = on === true
        if (control.ghost) {
          control.turnId = null
          for (const one of room.players) {
            if (one.id === room.hostId) continue
            one.voice = cleanVoice({ mic: false }, one.voice)
          }
        }
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    socket.on('voice:turn', ({ playerId } = {}, ack) => {
      withRoom((room, player) => {
        if (player.id !== room.hostId) return ack?.(publicError('نوبت‌دادن فقط دستِ میزبان است.'))
        const control = voiceControlOf(room)
        if (playerId === null || playerId === undefined) {
          control.turnId = null
        } else {
          const one = findPlayer(room, String(playerId))
          if (!one) return ack?.(publicError('بازیکن پیدا نشد.'))
          control.ghost = true
          control.turnId = one.id
        }
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    // سیگنالینگِ WebRTC: فقط بین دو عضوِ همان اتاق رد و بدل می‌شود.
    socket.on('voice:signal', ({ to, kind, data } = {}, ack) => {
      withRoom((room, player) => {
        const target = findPlayer(room, String(to ?? ''))
        if (!target || target.id === player.id) return ack?.(publicError('مخاطبِ صدا پیدا نشد.'))
        if (!['offer', 'answer', 'ice', 'restart'].includes(kind)) {
          return ack?.(publicError('سیگنالِ صدا ناشناخته است.'))
        }
        if (!target.socketId) return ack?.({ ok: true })
        io.to(target.socketId).emit('voice', {
          from: player.id,
          name: player.name,
          to: target.id,
          kind,
          data,
        })
        ack?.({ ok: true })
      })
    })

    socket.on('dm:send', ({ to, text } = {}, ack) => {
      withRoom((room, player) => {
        const body = String(text ?? '').trim().slice(0, 500)
        const target = findPlayer(room, String(to || ''))
        if (!body) return ack?.(publicError('پیام خالی است.'))
        if (!target || target.id === player.id) return ack?.(publicError('گیرندهٔ پیام پیدا نشد.'))
        if (room.phase === 'lobby') {
          return ack?.(publicError('پیامِ خصوصی وقتی بازی شروع شود باز می‌شود.'))
        }
        addMessage(room, {
          kind: 'dm',
          from: player.id,
          fromName: player.name,
          to: target.id,
          toName: target.name,
          text: body,
        })
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    socket.on('game:choice', ({ a, b } = {}, ack) => {
      withRoom((room, player) => {
        if (room.phase !== 'choice') return ack?.(publicError('الان وقتِ انتخاب نیست.'))
        const validA = CASE.choices.a.options.some((o) => o.id === a)
        const validB = CASE.choices.b.options.some((o) => o.id === b)
        if (!validA || !validB) return ack?.(publicError('انتخاب معتبر نیست.'))
        room.choiceVotes[player.id] = { a, b }
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    socket.on('game:vote', ({ culprit, misleader } = {}, ack) => {
      withRoom((room, player) => {
        if (room.phase !== 'vote') return ack?.(publicError('الان وقتِ رأی نیست.'))
        const validCulprit = CASE.suspects.some((s) => s.id === culprit)
        const validMisleader = room.players.some((p) => p.id === misleader)
        if (!validCulprit) return ack?.(publicError('یک مظنون را انتخاب کنید.'))
        if (!validMisleader) return ack?.(publicError('حدسِ گمراه‌کننده را انتخاب کنید.'))
        room.finalVotes[player.id] = { culprit, misleader }
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    // روایتِ صوتی: فقط میزبان کنترل می‌کند؛ بقیه فقط می‌توانند درخواست بدهند.
    socket.on('audio:control', ({ action, position, voice } = {}, ack) => {
      withRoom((room, player) => {
        if (player.id !== room.hostId) {
          return ack?.(publicError('دکمهٔ صدا فقط دستِ میزبان است.'))
        }
        const audio = room.audio
        const now = Date.now()
        audio.position = audioClock(audio, now)
        audio.at = now
        const dur = audioDuration(audio)

        if (action === 'play') {
          const wanted = Number(position)
          audio.position = Number.isFinite(wanted)
            ? Math.min(Math.max(0, wanted), dur)
            : audio.position
          if (audio.position >= dur) audio.position = 0
          audio.playing = true
        } else if (action === 'pause') {
          audio.playing = false
        } else if (action === 'rewind') {
          audio.position = Math.max(0, audio.position - REWIND_MS)
        } else if (action === 'restart') {
          audio.position = 0
          audio.playing = true
        } else if (action === 'voice') {
          const next = AUDIO_VOICES.includes(voice) ? voice : 'mard'
          if (next !== audio.voice) {
            audio.voice = next
            audio.position = 0
          }
        } else {
          return ack?.(publicError('دستورِ صدا ناشناخته است.'))
        }
        audio.at = now
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    socket.on('audio:request', (_payload, ack) => {
      withRoom((room, player) => {
        if (player.id === room.hostId) {
          return ack?.(publicError('تو میزبان هستی؛ خودت می‌توانی نگه داری.'))
        }
        if (room.audio.requests[player.id]) return ack?.({ ok: true })
        room.audio.requests[player.id] = { playerId: player.id, name: player.name, at: Date.now() }
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    socket.on('audio:respond', ({ playerId, accept } = {}, ack) => {
      withRoom((room, player) => {
        if (player.id !== room.hostId) {
          return ack?.(publicError('فقط میزبان می‌تواند به درخواستِ صدا جواب بدهد.'))
        }
        const request = room.audio.requests[String(playerId ?? '')]
        if (!request) return ack?.(publicError('این درخواست دیگر باز نیست.'))
        delete room.audio.requests[String(playerId ?? '')]
        if (accept) {
          const now = Date.now()
          room.audio.position = audioClock(room.audio, now)
          room.audio.playing = false
          room.audio.at = now
          addMessage(room, {
            kind: 'system',
            from: null,
            fromName: '',
            text: `میزبان به درخواستِ ${request.name} صدا را نگه داشت.`,
          })
        }
        emitState(io, room)
        ack?.({ ok: true })
      })
    })

    socket.on('disconnect', () => {
      withRoom((room, player) => {
        player.connected = false
        player.socketId = null
        addMessage(room, { kind: 'system', from: null, fromName: '', text: `${player.name} ارتباطش قطع شد.` })
        if (room.phase === 'lobby') holdLobbySeat(io, room, player)
        reconcileHost(room)
        emitState(io, room)
      })
    })
  })

  // پاک‌سازیِ اتاق‌های قدیمی
  setInterval(
    () => {
      const cutoff = Date.now() - 1000 * 60 * 60 * 6
      for (const [code, room] of rooms) {
        if (room.updatedAt < cutoff && room.players.every((p) => !p.connected)) {
          rooms.delete(code)
        }
      }
    },
    1000 * 60 * 15,
  ).unref?.()
}
