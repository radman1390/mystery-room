// ---------------------------------------------------------------------------
//  سرورِ آنلاین — Cloudflare Worker + D1 + Freebuff Sites realtime
//  قوانینِ بازی از game.js می‌آید (همان فایلِ سرورِ محلی)، اینجا فقط انتقال،
//  ذخیره‌سازی و حضور است.
// ---------------------------------------------------------------------------

import { CASE } from '../server/case.js'
import { SESSION_TTL_MS, cleanGuestId, createAccountApi, creditCase, guestGuard } from '../server/accounts.js'
import {
  AUDIO_VOICES,
  MAX_PLAYERS,
  MIN_PLAYERS,
  REWIND_MS,
  addMessage,
  advance,
  audioClock,
  audioDuration,
  audioView,
  cleanBoard,
  cleanName,
  cleanReason,
  cleanVoice,
  cleanWorkEvent,
  createVoice,
  maySpeak,
  voiceControlOf,
  createRoom,
  findPlayer,
  publicError,
  newPlayer,
  randomCode,
  reconcileHost,
  recordWork,
  stateFor,
  stopAudioAtEnd,
} from '../server/game.js'

const CONNECTED_WINDOW_MS = 45_000
const LOBBY_GRACE_MS = 5 * 60_000
const ROOM_TTL_MS = 6 * 60 * 60_000
const MAX_BODY_BYTES = 32 * 1024

const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
}

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: HEADERS })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/* --------------------------------------------------------------- realtime */

function hub(env) {
  if (!env.REALTIME) throw new Error('realtime binding missing')
  return env.REALTIME.get(env.REALTIME.idFromName('hub'))
}

async function realtimeCall(env, path, body) {
  const response = await hub(env).fetch(
    new Request(`https://realtime${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
  if (!response.ok) throw new Error(`realtime ${path} failed (${response.status})`)
  return response.json()
}

const realtimeRoom = (code) => `mystery-room:${code}`

// پیامِ عمومی را همان لحظه به همه می‌فرستیم تا کلاینت‌ها بدونِ خواندنِ دوبارهٔ
// وضعیت نشانش دهند. پیامِ خصوصی نمی‌رود؛ آن برای همهٔ اتاق پخش می‌شد.
async function deliverMessage(env, code, message) {
  try {
    await realtimeCall(env, '/publish', {
      room: realtimeRoom(code),
      event: 'chat',
      data: { message },
    })
  } catch {
    // اگر نشد، تازه‌سازیِ معمولی پیام را می‌آورد.
  }
}

// پیامِ سیگنالینگِ WebRTC را همان لحظه به اتاق می‌فرستیم و در D1 نمی‌نویسیم؛
// این پیام‌ها زودگذرند و کلاینت خودشان گیرنده را از روی to جدا می‌کنند.
async function publishSignal(env, code, signal) {
  await realtimeCall(env, '/publish', {
    room: realtimeRoom(code),
    event: 'voice',
    data: { signal },
  })
}

async function broadcastChange(env, code) {
  try {
    await realtimeCall(env, '/publish', {
      room: realtimeRoom(code),
      event: 'changed',
      data: { at: Date.now() },
    })
  } catch {
    // Realtime is an accelerator, not the source of truth: clients also poll.
  }
}

/* ------------------------------------------------------------------ store */

let schemaReady = null

function ensureSchema(env) {
  if (!schemaReady) {
    schemaReady = env.DB.exec(
      'CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, data TEXT NOT NULL, rev INTEGER NOT NULL, updated_at INTEGER NOT NULL);\n' +
        'CREATE INDEX IF NOT EXISTS rooms_updated_at ON rooms (updated_at);',
    )
      .then(() => true)
      .catch((error) => {
        schemaReady = null
        throw error
      })
  }
  return schemaReady
}

/* ------------------------------------------------------- حساب و امتیاز D1 */

let accountSchema = null

function ensureAccountSchema(env) {
  if (!accountSchema) {
    accountSchema = env.DB.exec(
      'CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pass TEXT NOT NULL, created_at INTEGER NOT NULL);\n' +
        'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL);\n' +
        'CREATE TABLE IF NOT EXISTS scores (owner TEXT NOT NULL, week TEXT NOT NULL, name TEXT NOT NULL DEFAULT \'\', points INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner, week));\n' +
        'CREATE TABLE IF NOT EXISTS totals (owner TEXT PRIMARY KEY, cases INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL DEFAULT \'\');\n' +
        'CREATE TABLE IF NOT EXISTS weeks (week TEXT PRIMARY KEY, snapshot TEXT NOT NULL, archived_at INTEGER NOT NULL);\n' +
        'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);\n' +
        'CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL);',
          )
      .then(() => true)
      .catch(async (error) => {
        // اگر exec چند دستوری کار نکرد، جدول‌ها را یکی‌یکی بساز.
        const statements = [
          'CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pass TEXT NOT NULL, created_at INTEGER NOT NULL)',
          'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL)',
          "CREATE TABLE IF NOT EXISTS scores (owner TEXT NOT NULL, week TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', points INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (owner, week))",
          "CREATE TABLE IF NOT EXISTS totals (owner TEXT PRIMARY KEY, cases INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL DEFAULT '')",
          'CREATE TABLE IF NOT EXISTS weeks (week TEXT PRIMARY KEY, snapshot TEXT NOT NULL, archived_at INTEGER NOT NULL)',
          'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
          'CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)',
        ]
        for (const sql of statements) {
          await env.DB.prepare(sql).run()
        }
        console.error('accounts schema retried', error?.message ?? error)
        return true
      })
      .catch((error) => {
        accountSchema = null
        throw error
      })
  }
  return accountSchema
}

function d1Store(env) {
  return {
    async accountById(id) {
      return (await env.DB.prepare('SELECT id, email, name, pass FROM accounts WHERE id = ?').bind(String(id)).first()) ?? null
    },
    async accountByEmail(email) {
      return (
        (await env.DB.prepare('SELECT id, email, name, pass FROM accounts WHERE email = ?')
          .bind(String(email))
          .first()) ?? null
      )
    },
    async createAccount({ email, name, pass, createdAt }) {
      const account = { id: crypto.randomUUID(), email, name, pass, createdAt }
      await env.DB.prepare('INSERT INTO accounts (id, email, name, pass, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(account.id, account.email, account.name, account.pass, account.createdAt)
        .run()
      return account
    },
    async createSession(token, userId, at) {
      await env.DB.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)')
        .bind(String(token), String(userId), Number(at) || Date.now())
        .run()
    },
    async sessionUser(token) {
      const fresh = Date.now() - SESSION_TTL_MS
      const row = await env.DB.prepare(
        'SELECT a.id, a.email, a.name, a.pass FROM sessions s JOIN accounts a ON a.id = s.user_id ' +
          'WHERE s.token = ? AND s.created_at > ?',
      )
        .bind(String(token), fresh)
        .first()
      if (!row) {
        // نشستِ منقضی همین‌جا دور ریخته می‌شود.
        await env.DB.prepare('DELETE FROM sessions WHERE token = ? AND created_at <= ?')
          .bind(String(token), fresh)
          .run()
          .catch(() => {})
        return null
      }
      return row
    },
    async bumpAttempt(key, windowMs) {
      const now = Date.now()
      const row = await env.DB.prepare('SELECT count, reset_at FROM attempts WHERE key = ?')
        .bind(String(key))
        .first()
      if (!row || Number(row.reset_at) <= now) {
        await env.DB.prepare(
          'INSERT INTO attempts (key, count, reset_at) VALUES (?, 1, ?) ' +
            'ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at',
        )
          .bind(String(key), now + (Number(windowMs) || 0))
          .run()
        return 1
      }
      const next = Number(row.count) + 1
      await env.DB.prepare('UPDATE attempts SET count = ? WHERE key = ?').bind(next, String(key)).run()
      return next
    },
    async deleteSession(token) {
      await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(String(token)).run()
    },
    async totals(owner) {
      const row = await env.DB.prepare('SELECT cases, name FROM totals WHERE owner = ?').bind(String(owner)).first()
      return row ? { cases: Number(row.cases) || 0, name: row.name ?? '' } : { cases: 0, name: '' }
    },
    async bumpTotals(owner, delta, name) {
      const key = String(owner)
      await env.DB.prepare(
        'INSERT INTO totals (owner, cases, name) VALUES (?, ?, ?) ' +
          'ON CONFLICT(owner) DO UPDATE SET cases = totals.cases + excluded.cases, ' +
          'name = CASE WHEN excluded.name <> \'\' THEN excluded.name ELSE totals.name END',
      )
        .bind(key, Math.max(0, Number(delta) || 0), String(name ?? ''))
        .run()
    },
    async clearOwner(owner) {
      const key = String(owner)
      await env.DB.prepare('DELETE FROM totals WHERE owner = ?').bind(key).run()
      await env.DB.prepare('DELETE FROM scores WHERE owner = ?').bind(key).run()
    },
    async addScore(owner, week, points, name) {
      await env.DB.prepare(
        'INSERT INTO scores (owner, week, name, points) VALUES (?, ?, ?, ?) ' +
          'ON CONFLICT(owner, week) DO UPDATE SET points = scores.points + excluded.points, ' +
          'name = CASE WHEN excluded.name <> \'\' THEN excluded.name ELSE scores.name END',
      )
        .bind(String(owner), String(week), String(name ?? ''), Math.max(0, Number(points) || 0))
        .run()
    },
    async scoreOf(owner, week) {
      const row = await env.DB.prepare('SELECT points FROM scores WHERE owner = ? AND week = ?')
        .bind(String(owner), String(week))
        .first()
      return { points: Number(row?.points) || 0 }
    },
    async topWeek(week, limit = 10) {
      const rows = await env.DB.prepare(
        'SELECT owner, name, points FROM scores WHERE week = ? AND points > 0 ORDER BY points DESC, name ASC LIMIT ?',
      )
        .bind(String(week), Number(limit) || 10)
        .all()
      return (rows?.results ?? []).map((row) => ({
        owner: row.owner,
        name: row.name ?? '',
        points: Number(row.points) || 0,
      }))
    },
    async rankOf(owner, week) {
      const mine = Number(
        (await env.DB.prepare('SELECT points FROM scores WHERE owner = ? AND week = ?')
          .bind(String(owner), String(week))
          .first())?.points,
      ) || 0
      if (mine <= 0) return { rank: null, points: 0 }
      const ahead = Number(
        (await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE week = ? AND points > ?')
          .bind(String(week), mine)
          .first())?.n,
      ) || 0
      return { rank: ahead + 1, points: mine }
    },
    async archiveWeek(week, rows, at) {
      await env.DB.prepare('INSERT OR IGNORE INTO weeks (week, snapshot, archived_at) VALUES (?, ?, ?)')
        .bind(String(week), JSON.stringify(rows ?? []), at ?? Date.now())
        .run()
    },
    async archivedWeek(week) {
      const row = await env.DB.prepare('SELECT week, snapshot, archived_at FROM weeks WHERE week = ?')
        .bind(String(week))
        .first()
      if (!row) return null
      return { week: row.week, rows: JSON.parse(row.snapshot), at: Number(row.archived_at) || 0 }
    },
    async meta(key) {
      const row = await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(String(key)).first()
      return row?.value ?? null
    },
    async setMeta(key, value) {
      await env.DB.prepare(
        'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
        .bind(String(key), String(value))
        .run()
    },
  }
}

async function identityOf(env, auth) {
  const token = String(auth?.token ?? '')
  const account = token ? await d1Store(env).sessionUser(token) : null
  return {
    userId: account?.id ?? null,
    accountName: account?.name ?? '',
    guestId: cleanGuestId(auth?.guestId),
  }
}

async function readRoom(env, code) {
  const row = await env.DB.prepare('SELECT data, rev FROM rooms WHERE code = ?')
    .bind(code)
    .first()
  if (!row) return null
  return { room: JSON.parse(row.data), rev: Number(row.rev) || 0 }
}

async function writeRoom(env, room, rev, now) {
  room.updatedAt = now
  const result = await env.DB.prepare(
    'UPDATE rooms SET data = ?, rev = ?, updated_at = ? WHERE code = ? AND rev = ?',
  )
    .bind(JSON.stringify(room), rev + 1, now, room.code, rev)
    .run()
  return (result.meta?.changes ?? 0) > 0
}

async function pruneRooms(env) {
  await env.DB.prepare('DELETE FROM rooms WHERE updated_at < ?')
    .bind(Date.now() - ROOM_TTL_MS)
    .run()
}

// صندلی‌های مرده را همان‌جا که اتاق خوانده می‌شود آزاد می‌کند: در اتاقِ انتظار
// بعد از چند دقیقه، و در بازی فقط وضعیتِ «قطع» را نشان می‌دهد (صندلی می‌ماند).
function normalizePresence(room, callerId, now) {
  for (const player of room.players) {
    if (player.id === callerId) player.lastSeen = now
    player.connected = now - (Number(player.lastSeen) || 0) < CONNECTED_WINDOW_MS
  }
  if (room.phase === 'lobby') {
    const kept = room.players.filter(
      (p) => p.connected || now - (Number(p.lastSeen) || 0) < LOBBY_GRACE_MS,
    )
    if (kept.length !== room.players.length) {
      room.players = kept
    }
  }
  reconcileHost(room, now)
}

// خواندن → تغییر → نوشتن با نسخهٔ اتمی؛ اگر دو درخواست هم‌زمان بودند، دوباره.
async function mutateRoom(env, code, playerId, run) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const current = await readRoom(env, code)
    if (!current) return { ok: false, reason: 'room-gone', error: 'اتاقی با این کد پیدا نشد.' }
    const { room, rev } = current
    const now = Date.now()
    normalizePresence(room, playerId, now)

    const player = playerId ? findPlayer(room, playerId) : null
    // پایانِ نوار باید ذخیره شود؛ وگرنه هر خواندن دوباره «در حالِ پخش» می‌بیند.
    stopAudioAtEnd(room, now)
    const outcome = await run(room, player, now)
    if (outcome?.error) {
      return { ok: false, error: outcome.error, reason: outcome.reason }
    }
    if (outcome?.stop) return { ...outcome, ok: outcome.ok !== false, room, player }

    if (room.players.length === 0) {
      await env.DB.prepare('DELETE FROM rooms WHERE code = ?').bind(code).run()
      return { ok: true, room: null }
    }

    if (!(await writeRoom(env, room, rev, now))) {
      await sleep(12 + Math.floor(Math.random() * 45))
      continue
    }
    if (outcome?.publish !== false) await broadcastChange(env, code)
    return { ok: true, room, player, now }
  }
  return { ok: false, error: 'اتاق شلوغ شد؛ یک لحظه بعد دوباره تلاش کنید.' }
}

/* -------------------------------------------------------------------- rpc */

function reply(result, extra) {
  if (!result.ok) return { ok: false, error: result.error }
  if (result.code === 'room-missing') return { ok: false, error: result.error }
  if (!result.room) return { ok: true }
  const viewer = result.player ?? result.room.players[0]
  return { ok: true, state: stateFor(result.room, viewer), ...extra }
}

async function createRoomRpc(env, payload, who = {}) {
  await ensureSchema(env)
  const name = cleanName(payload.name)
  if (name.length < 2) return publicError('اسم باید دستِ‌کم دو حرف باشد.')

  const now = Date.now()
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const code = randomCode()
    const room = createRoom({ code, name, targetPlayers: payload.targetPlayers, now, ...who })
    addMessage(room, { kind: 'system', from: null, fromName: '', text: `${name} اتاق را ساخت.` }, now)
    try {
      await env.DB.prepare(
        'INSERT INTO rooms (code, data, rev, updated_at) VALUES (?, ?, 1, ?)',
      )
        .bind(code, JSON.stringify(room), now)
        .run()
      await pruneRooms(env).catch(() => {})
      const host = room.players[0]
      return {
        ok: true,
        code,
        playerId: host.id,
        state: stateFor(room, host),
      }
    } catch (error) {
      if (!String(error?.message ?? error).includes('UNIQUE')) throw error
    }
  }
  return publicError('کدِ اتاق آزاد پیدا نشد؛ یک بار دیگر تلاش کنید.')
}

async function joinRoomRpc(env, payload, who = {}) {
  await ensureSchema(env)
  const code = String(payload.code ?? '').toUpperCase().trim()
  const name = cleanName(payload.name)
  if (name.length < 2) return publicError('اسم باید دستِ‌کم دو حرف باشد.')

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const current = await readRoom(env, code)
    if (!current) return publicError('اتاقی با این کد پیدا نشد.')
    const { room, rev } = current
    const now = Date.now()
    normalizePresence(room, null, now)
    if (room.phase !== 'lobby') return publicError('این بازی شروع شده است.')
    if (room.players.length >= room.targetPlayers) {
      return publicError('اتاق پر است. از میزبان بخواهید تعداد بازیکن‌ها را بالا ببرد.')
    }
    if (room.players.some((p) => p.name === name)) {
      return publicError('این اسم در اتاق هست؛ یک اسم دیگر انتخاب کنید.')
    }
    const player = newPlayer({ name, ...who, now })
    room.players.push(player)
    addMessage(room, { kind: 'system', from: null, fromName: '', text: `${name} وارد اتاق شد.` }, now)
    if (!(await writeRoom(env, room, rev, now))) {
      await sleep(12 + Math.floor(Math.random() * 45))
      continue
    }
    await broadcastChange(env, code)
    return { ok: true, code, playerId: player.id, state: stateFor(room, player) }
  }
  return publicError('اتاق شلوغ شد؛ یک لحظه بعد دوباره تلاش کنید.')
}

// خواندنِ وضعیت نباید هر بار بنویسد؛ نوشتن در D1 حدودِ نیم‌ثانیه طول می‌کشد و
// همان بود که پیام‌ها را دیر می‌رساند. فقط وقتی چیزی عوض شده یا وقتِ تازه‌سازیِ
// حضور است، می‌نویسیم.
const PRESENCE_WRITE_MS = 15_000

async function stateRpc(env, code, playerId) {
  const current = await readRoom(env, code)
  if (!current) {
    return { ok: false, code: 'room-missing', error: 'اتاقی با این کد پیدا نشد.' }
  }
  const { room, rev } = current
  const now = Date.now()
  const player = findPlayer(room, playerId)
  if (!player) {
    return { ok: false, code: 'not-member', error: 'نشستِ تو در این اتاق پیدا نشد.' }
  }

  const beforeHost = room.hostId
  const beforeConnected = room.players.map((p) => (p.connected ? 1 : 0)).join('')
  const beforeCount = room.players.length
  const beforePlaying = Boolean(room.audio?.playing)
  const beforeSeen = Number(player.lastSeen) || 0

  normalizePresence(room, playerId, now)
  stopAudioAtEnd(room, now)

  const seenStale = now - beforeSeen > PRESENCE_WRITE_MS
  const changed =
    seenStale ||
    room.hostId !== beforeHost ||
    room.players.length !== beforeCount ||
    room.players.map((p) => (p.connected ? 1 : 0)).join('') !== beforeConnected ||
    Boolean(room.audio?.playing) !== beforePlaying

  if (changed) {
    const saved = await writeRoom(env, room, rev, now).catch(() => false)
    // اگر نسخه عوض شده بود، وضعیتِ تازه را به هر حال می‌دهیم؛ خواندنِ دوباره
    // هزینهٔ اضافه دارد و درخواستِ بعدی خودش تازه می‌کند.
    if (saved && room.hostId !== beforeHost) await broadcastChange(env, code)
  }
  return { ok: true, state: stateFor(room, player, now) }
}

/* --------------------------------------------------------------- endpoint */

async function handleApi(request, env, url) {
  await ensureSchema(env)
  await ensureAccountSchema(env)
  if (url.pathname === '/api/health') {
    return json({ ok: true, live: Boolean(env.REALTIME), testClock: env.TEST_CLOCK === '1' })
  }
  // سرورهای ICE برای صدای زنده. با TURN_URL/TURN_USER/TURN_PASS عوض می‌شود؛
  // بدونِ کلید، همان TURNِ عمومی به کار می‌رود.
  if (url.pathname === '/api/ice') {
    return json({ ok: true, iceServers: iceServersOf(env) }, 200)
  }
  if (url.pathname === '/api/realtime/ticket') return handleTicket(request, env)
  // ورود با گوگل آماده است ولی بدونِ کلیدِ OAuth روشن نمی‌شود.
  if (url.pathname === '/api/auth/google') {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
      return json(
        {
          ok: false,
          error: 'ورود با گوگل تنظیم نشده است. GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET را در Secrets بگذارید.',
        },
        503,
      )
    }
    return json({ ok: false, error: 'مسیرِ گوگل آماده است ولی هنوز فعال نیست.' }, 501)
  }
  // فقط جای صدا را برمی‌گرداند؛ برای هم‌ترازیِ سریعِ پخش بین بازیکن‌ها.
  if (url.pathname === '/api/audio') {
    if (request.method !== 'GET') return json({ ok: false, error: 'method' }, 405)
    const code = String(url.searchParams.get('code') ?? '').toUpperCase().trim()
    const playerId = String(url.searchParams.get('playerId') ?? '')
    if (!code || !playerId) return json({ ok: false, error: 'نشستِ بازی ناقص است.' }, 400)
    const current = await readRoom(env, code)
    if (!current) return json({ ok: false, error: 'room-gone' }, 404)
    const player = findPlayer(current.room, playerId)
    if (!player) return json({ ok: false, error: 'not-member' }, 403)
    const now = Date.now()
    const wasPlaying = current.room.audio?.playing
    stopAudioAtEnd(current.room, now)
    if (wasPlaying && !current.room.audio.playing) {
      await writeRoom(env, current.room, current.rev, now).catch(() => {})
    }
    return json({
      ok: true,
      audio: audioView(current.room, player, now),
      hostId: current.room.hostId,
    })
  }
  if (url.pathname === '/api/state') {
    if (request.method !== 'GET') return json({ ok: false, error: 'method' }, 405)
    const code = String(url.searchParams.get('code') ?? '').toUpperCase().trim()
    const playerId = String(url.searchParams.get('playerId') ?? '')
    if (!code || !playerId) return json({ ok: false, error: 'نشستِ بازی ناقص است.' }, 400)
    const result = await stateRpc(env, code, playerId)
    if (result.code) return json(result, 404)
    return json(result)
  }
  if (url.pathname === '/api/rpc') {
    if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405)
    const origin = request.headers.get('Origin')
    if (origin && origin !== url.origin && origin !== env.APP_ORIGIN) {
      return json({ ok: false, error: 'origin' }, 403)
    }
    const text = await request.text()
    if (text.length > MAX_BODY_BYTES) return json({ ok: false, error: 'payload' }, 413)
    let body
    try {
      body = JSON.parse(text)
    } catch {
      return json({ ok: false, error: 'payload' }, 400)
    }
    const ip = request.headers.get('CF-Connecting-IP') || ''
    return json(await handleRpc(env, body, ip))
  }
  return json({ ok: false, error: 'not found' }, 404)
}

async function handleTicket(request, env) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405)
  const origin = request.headers.get('Origin')
  const url = new URL(request.url)
  if (origin && origin !== url.origin && origin !== env.APP_ORIGIN) {
    return json({ ok: false, error: 'origin' }, 403)
  }
  let body
  try {
    body = await request.json()
  } catch {
    return json({ ok: false, error: 'payload' }, 400)
  }
  const code = String(body?.code ?? '').toUpperCase().trim()
  const playerId = String(body?.playerId ?? '')
  if (!code || !playerId) return json({ ok: false, error: 'membership' }, 400)

  const current = await readRoom(env, code)
  if (!current) return json({ ok: false, error: 'room_not_found' }, 404)
  if (!findPlayer(current.room, playerId)) {
    return json({ ok: false, error: 'not_a_member' }, 403)
  }

  try {
    const ticket = await realtimeCall(env, '/ticket', {
      room: realtimeRoom(code),
      userId: playerId,
      origin: env.APP_ORIGIN || url.origin,
      publish: false,
      presence: false,
    })
    return json(ticket)
  } catch {
    return json({ ok: false, error: 'realtime_unavailable' }, 503)
  }
}

/** فهرستِ ICE: اول کلیدهای محیطی، بعد TURNِ عمومی Open Relay. */
function iceServersOf(env) {
  const servers = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }]
  const url = String(env.TURN_URL ?? '').trim()
  if (url) {
    const urls = url
      .split(',')
      .map((one) => one.trim())
      .filter(Boolean)
    const username = String(env.TURN_USER ?? '').trim()
    const credential = String(env.TURN_PASS ?? '').trim()
    if (urls.length > 0) {
      servers.unshift(username && credential ? { urls, username, credential } : { urls })
      return servers
    }
  }
  servers.push({
    urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443'],
    username: 'openrelayproject',
    credential: 'openrelayproject',
  })
  return servers
}

async function handleRpc(env, body, ip = '') {
  const event = String(body?.event ?? '')
  const payload = body?.payload && typeof body.payload === 'object' ? body.payload : {}
  const session = body?.session && typeof body.session === 'object' ? body.session : {}
  const auth = body?.auth && typeof body.auth === 'object' ? body.auth : {}
  const token = String(auth.token ?? '')
  const guestId = String(auth.guestId ?? '')
  const code = String(session.code ?? '').toUpperCase().trim()
  const playerId = String(session.playerId ?? '')

  await ensureAccountSchema(env)
  const store = d1Store(env)
  const accounts = createAccountApi(store, { googleReady: Boolean(env.GOOGLE_CLIENT_ID) })

  if (event === 'auth:signup') return accounts.signup({ ...payload, guestId, ip })
  if (event === 'auth:login') return accounts.login({ ...payload, ip })
  if (event === 'auth:logout') return accounts.logout({ token })
  if (event === 'account:me') return accounts.me({ token, guestId })
  if (event === 'board:weekly') return accounts.board({ token, guestId })

  if (event.startsWith('test:')) {
    if (env.TEST_CLOCK !== '1') return publicError('حالتِ تست خاموش است.')
    if (event === 'test:clock') return accounts.setClock(payload)
    if (event === 'test:seed') return accounts.seedScore(payload)
    if (event === 'test:archived') return { ok: true, archived: await store.archivedWeek(String(payload.week ?? '')) }
    return publicError('درخواستِ تستِ ناشناخته.')
  }

  const who = await identityOf(env, auth)
  if (event === 'room:create') return createRoomRpc(env, payload, who)
  if (event === 'room:join') return joinRoomRpc(env, payload, who)
  if (!code || !playerId) return publicError('نشستِ بازی پیدا نشد. دوباره وارد اتاق شوید.')

  if (event === 'voice:signal') {
    const current = await readRoom(env, code)
    if (!current) return publicError('اتاقی با این کد پیدا نشد.')
    const player = findPlayer(current.room, playerId)
    if (!player) return publicError('نشستِ تو در این اتاق پیدا نشد.')
    const to = String(payload.to ?? '')
    if (!findPlayer(current.room, to) || to === playerId) {
      return publicError('مخاطبِ صدا پیدا نشد.')
    }
    if (!['offer', 'answer', 'ice', 'restart'].includes(payload.kind)) {
      return publicError('سیگنالِ صدا ناشناخته است.')
    }
    try {
      await publishSignal(env, code, {
        from: playerId,
        name: player.name,
        to,
        kind: payload.kind,
        data: payload.data ?? null,
      })
    } catch {
      return publicError('سیگنالِ صدا نرسید.')
    }
    return { ok: true }
  }

  const fail = (result) =>
    result.ok
      ? reply(result, { code, playerId })
      : { ok: false, error: result.error, reason: result.reason }

  switch (event) {
    case 'room:resume':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'اتاق یا بازیکن پیدا نشد.', reason: 'session-gone' }
        return {}
      }))

    case 'room:leave':
      return fail(await mutateRoom(env, code, playerId, (room, player, now) => {
        if (!player) return { stop: true, ok: true, room: null }
        if (room.phase === 'lobby') {
          room.players = room.players.filter((p) => p.id !== player.id)
          addMessage(room, { kind: 'system', from: null, fromName: '', text: `${player.name} اتاق را ترک کرد.` }, now)
        } else {
          player.connected = false
          player.lastSeen = 0
          addMessage(room, { kind: 'system', from: null, fromName: '', text: `${player.name} ارتباطش قطع شد.` }, now)
        }
        reconcileHost(room, now)
        return {}
      }))

    case 'room:target':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (player.id !== room.hostId || room.phase !== 'lobby') {
          return { error: 'فقط میزبان در اتاقِ انتظار می‌تواند تعداد را عوض کند.' }
        }
        const next = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Number(payload.count) || room.targetPlayers))
        if (next < room.players.length) {
          return { error: 'تعداد نمی‌تواند از بازیکن‌های حاضر کمتر باشد.' }
        }
        room.targetPlayers = next
        return {}
      }))

    case 'audio:control':
      return fail(await mutateRoom(env, code, playerId, (room, player, now) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (player.id !== room.hostId) return { error: 'دکمهٔ صدا فقط دستِ میزبان است.' }
        const audio = room.audio
        audio.position = audioClock(audio, now)
        audio.at = now
        const duration = audioDuration(audio)

        if (payload.action === 'play') {
          const wanted = Number(payload.position)
          audio.position = Number.isFinite(wanted)
            ? Math.min(Math.max(0, wanted), duration)
            : audio.position
          if (audio.position >= duration) audio.position = 0
          audio.playing = true
        } else if (payload.action === 'pause') {
          audio.playing = false
        } else if (payload.action === 'rewind') {
          audio.position = Math.max(0, audio.position - REWIND_MS)
        } else if (payload.action === 'restart') {
          audio.position = 0
          audio.playing = true
        } else if (payload.action === 'voice') {
          const voice = AUDIO_VOICES.includes(payload.voice) ? payload.voice : 'mard'
          if (voice !== audio.voice) {
            audio.voice = voice
            audio.position = 0
          }
        } else {
          return { error: 'دستورِ صدا ناشناخته است.' }
        }
        audio.at = now
        return {}
      }))

    case 'audio:request':
      return fail(await mutateRoom(env, code, playerId, (room, player, now) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (player.id === room.hostId) {
          return { error: 'تو میزبان هستی؛ خودت می‌توانی نگه داری.' }
        }
        if (room.audio.requests[player.id]) return { publish: false }
        room.audio.requests[player.id] = { playerId: player.id, name: player.name, at: now }
        return {}
      }))

    case 'audio:respond':
      return fail(await mutateRoom(env, code, playerId, (room, player, now) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (player.id !== room.hostId) {
          return { error: 'فقط میزبان می‌تواند به درخواستِ صدا جواب بدهد.' }
        }
        const targetId = String(payload.playerId ?? '')
        const request = room.audio.requests[targetId]
        if (!request) return { error: 'این درخواست دیگر باز نیست.' }
        delete room.audio.requests[targetId]
        if (payload.accept === true) {
          room.audio.position = audioClock(room.audio, now)
          room.audio.playing = false
          room.audio.at = now
          addMessage(
            room,
            {
              kind: 'system',
              from: null,
              fromName: '',
              text: `میزبان به درخواستِ ${request.name} صدا را نگه داشت.`,
            },
            now,
          )
        }
        return {}
      }))

    case 'game:advance':
      return fail(await mutateRoom(env, code, playerId, async (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (player.id !== room.hostId) return { error: 'فقط میزبان می‌تواند مرحله را عوض کند.' }
        if (room.phase === 'lobby') {
          if (room.players.filter((p) => p.connected).length < MIN_PLAYERS) {
            return { error: 'برای شروع دستِ‌کم دو بازیکن لازم است.' }
          }
          const blocked = await guestGuard(store, player)
          if (blocked) return { error: blocked, reason: 'guest-limit' }
        }
        advance(room)
        // امتیازِ پایانِ پرونده فقط همین‌جا، روی سرور، حساب و ثبت می‌شود.
        if (room.reveal) await creditCase(store, room, Date.now())
        return {}
      }))

    case 'case:progress':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (room.phase === 'lobby') return { error: 'امتیازِ پرونده وقتی بازی شروع شود حساب می‌شود.' }
        const event = cleanWorkEvent(payload, player)
        if (!event) return { error: 'این کار برای این پرونده ثبت نمی‌شود.' }
        recordWork(player, event)
        return { publish: false }
      }))

    case 'secret:ready':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (room.phase !== 'secrets') return { error: 'الان وقتِ خواندنِ کارت نیست.' }
        player.ready = true
        if (room.players.every((p) => p.ready)) advance(room)
        return {}
      }))

    case 'chat:send': {
      const sent = await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        const text = String(payload.text ?? '').trim().slice(0, 500)
        if (!text) return { publish: false }
        addMessage(room, { kind: 'public', from: player.id, fromName: player.name, text })
        // پخشِ «چیزی عوض شد» برای پیام لازم نیست؛ خودِ پیام پخش می‌شود و دو
        // رفت‌وبرگشتِ اضافی فقط پیام را دیر می‌کند.
        return { publish: false }
      })
      if (sent.ok && sent.room) {
        const last = sent.room.messages[sent.room.messages.length - 1]
        if (last && last.kind === 'public' && last.text === String(payload.text ?? '').trim().slice(0, 500)) {
          await deliverMessage(env, code, last)
        }
      }
      return fail(sent)
    }

    case 'board:share': {
      const shared = await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (room.phase === 'lobby') {
          return { error: 'تخته را وقتی بازی شروع شود می‌توانی نشان بدهی.' }
        }
        const board = cleanBoard(payload.board)
        if (!board) return { error: 'تخته خالی است؛ اول یک کارت رویش بگذار.' }
        addMessage(room, {
          kind: 'board',
          from: player.id,
          fromName: player.name,
          text: `${player.name} تختهٔ کارآگاهی‌اش را نشان داد.`,
          board,
        })
        // تخته خودش با پیام می‌رود؛ یک رفت‌وبرگشتِ اضافهٔ «تغییر» لازم نیست.
        return { publish: false }
      })
      if (shared.ok && shared.room) {
        const last = shared.room.messages[shared.room.messages.length - 1]
        if (last && last.kind === 'board') await deliverMessage(env, code, last)
      }
      return fail(shared)
    }

    case 'voice:set':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (payload.mic === true && !maySpeak(room, player)) {
          return { error: 'الان نوبتِ تو نیست یا میزبان میکروفونت را بسته است.' }
        }
        player.voice = cleanVoice(
          { mic: payload.mic, deaf: payload.deaf, silent: payload.silent },
          player.voice,
        )
        return {}
      }))

    case 'voice:request':
      return fail(await mutateRoom(env, code, playerId, (room, player, now) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (player.id !== room.hostId) return { error: 'درخواستِ سکوت فقط دستِ میزبان است.' }
        const control = voiceControlOf(room)
        const reason = cleanReason(payload.reason)
        const target = String(payload.to ?? 'all')
        if (target === 'all') {
          for (const one of room.players) {
            if (one.id === room.hostId || one.voice?.silent) continue
            control.requests[one.id] = { reason, at: now }
          }
        } else {
          const one = findPlayer(room, target)
          if (!one || one.id === room.hostId) return { error: 'بازیکن پیدا نشد.' }
          control.requests[one.id] = { reason, at: now }
        }
        return {}
      }))

    case 'voice:request:reply':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        const control = voiceControlOf(room)
        if (!control.requests[player.id]) return { error: 'درخواستی برای تو نیست.' }
        delete control.requests[player.id]
        if (payload.accept === true) {
          player.voice = cleanVoice({ mic: false }, player.voice)
        }
        return {}
      }))

    case 'voice:host:mute':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (player.id !== room.hostId) return { error: 'قطعِ صدا فقط دستِ میزبان است.' }
        const one = findPlayer(room, String(payload.playerId ?? ''))
        if (!one || one.id === room.hostId) return { error: 'بازیکن پیدا نشد.' }
        const reason = cleanReason(payload.reason)
        one.voice = cleanVoice({ mic: false, hostMuted: true, hostMuteReason: reason }, one.voice)
        voiceControlOf(room).muteReason = reason
        return {}
      }))

    case 'voice:host:unmute':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (player.id !== room.hostId) return { error: 'باز کردنِ صدا فقط دستِ میزبان است.' }
        const one = findPlayer(room, String(payload.playerId ?? ''))
        if (!one) return { error: 'بازیکن پیدا نشد.' }
        one.voice = cleanVoice({ hostMuted: false, hostMuteReason: '' }, one.voice)
        delete voiceControlOf(room).unmute[one.id]
        return {}
      }))

    case 'voice:unmute:ask':
      return fail(await mutateRoom(env, code, playerId, (room, player, now) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (!player.voice?.hostMuted) return { error: 'میکروفونِ تو بسته نیست.' }
        voiceControlOf(room).unmute[player.id] = { playerId: player.id, name: player.name, at: now }
        return {}
      }))

    case 'voice:ghost':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (player.id !== room.hostId) return { error: 'قطعِ همه فقط دستِ میزبان است.' }
        const control = voiceControlOf(room)
        control.ghost = payload.on === true
        if (control.ghost) {
          control.turnId = null
          for (const one of room.players) {
            if (one.id === room.hostId) continue
            one.voice = cleanVoice({ mic: false }, one.voice)
          }
        }
        return {}
      }))

    case 'voice:turn':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (player.id !== room.hostId) return { error: 'نوبت‌دادن فقط دستِ میزبان است.' }
        const control = voiceControlOf(room)
        if (payload.playerId === null || payload.playerId === undefined) {
          control.turnId = null
        } else {
          const one = findPlayer(room, String(payload.playerId))
          if (!one) return { error: 'بازیکن پیدا نشد.' }
          control.ghost = true
          control.turnId = one.id
        }
        return {}
      }))

    case 'dm:send':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        const text = String(payload.text ?? '').trim().slice(0, 500)
        const target = findPlayer(room, String(payload.to ?? ''))
        if (!text) return { error: 'پیام خالی است.' }
        if (!target || target.id === player.id) return { error: 'گیرندهٔ پیام پیدا نشد.' }
        if (room.phase === 'lobby') return { error: 'پیامِ خصوصی وقتی بازی شروع شود باز می‌شود.' }
        addMessage(room, {
          kind: 'dm',
          from: player.id,
          fromName: player.name,
          to: target.id,
          toName: target.name,
          text,
        })
        return {}
      }))

    case 'game:choice':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (room.phase !== 'choice') return { error: 'الان وقتِ انتخاب نیست.' }
        const validA = CASE.choices.a.options.some((o) => o.id === payload.a)
        const validB = CASE.choices.b.options.some((o) => o.id === payload.b)
        if (!validA || !validB) return { error: 'انتخاب معتبر نیست.' }
        room.choiceVotes[player.id] = { a: payload.a, b: payload.b }
        return {}
      }))

    case 'game:vote':
      return fail(await mutateRoom(env, code, playerId, (room, player) => {
        if (!player) return { error: 'نشستِ تو در این اتاق پیدا نشد.' }
        if (room.phase !== 'vote') return { error: 'الان وقتِ رأی نیست.' }
        const validCulprit = CASE.suspects.some((s) => s.id === payload.culprit)
        const validMisleader = room.players.some((p) => p.id === payload.misleader)
        if (!validCulprit) return { error: 'یک مظنون را انتخاب کنید.' }
        if (!validMisleader) return { error: 'حدسِ گمراه‌کننده را انتخاب کنید.' }
        room.finalVotes[player.id] = { culprit: payload.culprit, misleader: payload.misleader }
        return {}
      }))

    default:
      return publicError('درخواستِ ناشناخته.')
  }
}

// فایل‌های صدا با پشتیبانی از Range سرو می‌شوند؛ بدونِ آن مرورگر نمی‌تواند
// وسطِ نوار بپرد و «از همان جای فعلی» برای بازیکنِ تازه کار نمی‌کند.
async function audioResponse(request, env, url) {
  const file = url.pathname.replace('/api/media/', '/audio/')
  const asset = await env.ASSETS.fetch(new Request(`${url.origin}${file}`, { method: 'GET' }))
  if (!asset.ok) return null
  const body = await asset.arrayBuffer()
  const size = body.byteLength
  const headers = {
    'Content-Type': asset.headers.get('Content-Type') || 'audio/mpeg',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
  }
  const etag = asset.headers.get('ETag')
  if (etag) headers.ETag = etag

  const range = request.headers.get('Range')
  if (!range) {
    return new Response(request.method === 'HEAD' ? null : body, {
      headers: { ...headers, 'Content-Length': String(size) },
    })
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
  let start = match && match[1] !== '' ? Number(match[1]) : null
  let end = match && match[2] !== '' ? Number(match[2]) : null
  if (!match || (start === null && end === null)) {
    return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
  }
  if (start === null) {
    start = Math.max(0, size - end)
    end = size - 1
  } else {
    end = end === null ? size - 1 : Math.min(end, size - 1)
  }
  if (start > end || start >= size) {
    return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
  }
  const slice = body.slice(start, end + 1)
  return new Response(request.method === 'HEAD' ? null : slice, {
    status: 206,
    headers: {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(slice.byteLength),
    },
  })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    // صدا از مسیرِ /api/media می‌آید تا درخواست از خودِ Worker رد شود، نه از سروِ
    // مستقیمِ فایل‌های استاتیک (که Range را نادیده می‌گیرد).
    if (url.pathname.startsWith('/api/media/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const audio = await audioResponse(request, env, url).catch(() => null)
      if (audio) return audio
    }
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url)
      } catch (error) {
        console.error('api failed', url.pathname, error)
        return json({ ok: false, error: 'سرور در دسترس نیست. یک بار دیگر تلاش کنید.' }, 500)
      }
    }
    return env.ASSETS.fetch(request)
  },
}
