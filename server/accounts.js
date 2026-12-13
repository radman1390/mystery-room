// ---------------------------------------------------------------------------
//  حساب، امتیاز و لیدربردِ هفتگی — منطقِ مشترکِ Node و Worker
//  هیچ I/O اینجا نیست؛ هر محیط خودش «انبار» (store) را می‌دهد.
//  امتیاز فقط اینجا حساب می‌شود؛ کلاینت هیچ‌وقت عددی نمی‌فرستد.
// ---------------------------------------------------------------------------

const TEHRAN_OFFSET_MS = 3.5 * 60 * 60 * 1000
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

export const GUEST_CASE_LIMIT = 2
export const BOARD_SIZE = 10

/** نشست بعد از سی روز منقضی می‌شود. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
/** حداکثر ده تلاشِ ورود/ثبت‌نام از یک ایمیل و یک IP در هر ۱۵ دقیقه. */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000
export const LOGIN_MAX_TRIES = 10

// جدولِ امتیاز: هر کارِ واقعیِ داخلِ بازی، جدا و با سقف.
export const POINTS = {
  clue: 6,
  maxClues: 5,
  highlight: 2,
  maxHighlights: 4,
  note: 2,
  maxNotes: 3,
  culprit: 60,
  misleader: 30,
  finish: 20,
}

/* ------------------------------------------------------------------ هفته */

/** شنبهٔ ۰۰:۰۰ به وقتِ تهران، به میلی‌ثانیهٔ UTC — هفته در ایران از شنبه است. */
export function weekStartMs(ms = Date.now()) {
  const shifted = new Date(ms + TEHRAN_OFFSET_MS)
  const sinceSaturday = (shifted.getUTCDay() + 1) % 7 // شنبه = ۰
  const saturday = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate() - sinceSaturday,
  )
  return saturday - TEHRAN_OFFSET_MS
}

export function weekKey(ms = Date.now()) {
  const saturday = new Date(weekStartMs(ms) + TEHRAN_OFFSET_MS)
  const year = saturday.getUTCFullYear()
  const dayOfYear =
    (Date.UTC(year, saturday.getUTCMonth(), saturday.getUTCDate()) - Date.UTC(year, 0, 1)) /
    86_400_000
  const week = Math.floor(dayOfYear / 7) + 1
  return `${year}-W${String(week).padStart(2, '0')}`
}

export function weekLabel(key) {
  return key.replace('-W', ' · هفتهٔ ')
}

/* --------------------------------------------------------------- اعتبارسنجی */

export function cleanEmail(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .slice(0, 120)
}

export function cleanDisplayName(raw) {
  return String(raw ?? '')
    .replace(/[\u200c\u200f\u200e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18)
}

export function cleanGuestId(raw) {
  const value = String(raw ?? '').trim()
  return /^[A-Za-z0-9-]{6,64}$/.test(value) ? value : ''
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function emailProblem(email) {
  if (!EMAIL_RE.test(email)) return 'ایمیل درست نیست.'
  return ''
}

export function passwordProblem(password) {
  if (String(password ?? '').length < 8) return 'رمز باید دستِ‌کم ۸ کاراکتر باشد.'
  return ''
}

export function nameProblem(name) {
  if (String(name ?? '').length < 2) return 'اسم نمایشی باید دستِ‌کم دو حرف باشد.'
  return ''
}

/* ------------------------------------------------------------------- رمز */

// Workers سقفِ ۱۰۰٬۰۰۰ دور را می‌پذیرد؛ بیشتر از آن خطا می‌دهد.
const PBKDF2_ITERATIONS = 100_000

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

function fromHex(text) {
  const out = new Uint8Array(text.length / 2)
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(text.slice(i * 2, i * 2 + 2), 16)
  return out
}

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256,
  )
  return new Uint8Array(bits)
}

/** ذخیرهٔ رمز: pbkdf2$تعداد$نمک$هش — رمزِ خام هیچ‌جا نمی‌ماند. */
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const bits = await derive(String(password), salt, PBKDF2_ITERATIONS)
  return `pbkdf2$${PBKDF2_ITERATIONS}$${hex(salt)}$${hex(bits)}`
}

export async function verifyPassword(password, stored) {
  const parts = String(stored ?? '').split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false
  const iterations = Number(parts[1])
  if (!Number.isFinite(iterations) || iterations < 10_000) return false
  const salt = fromHex(parts[2])
  const expected = fromHex(parts[3])
  const actual = await derive(String(password), salt, iterations)
  if (actual.length !== expected.length) return false
  let diff = 0
  for (let i = 0; i < actual.length; i += 1) diff |= actual[i] ^ expected[i]
  return diff === 0
}

export function newToken() {
  return hex(crypto.getRandomValues(new Uint8Array(24)))
}

/**
 * سدِ سادهٔ تلاش: کلید از ایمیل و IP ساخته می‌شود. بعد از ده تلاش، ۱۵ دقیقه
 * بسته می‌شود تا کسی نتواند رمز را پشتِ سرِ هم امتحان کند.
 */
async function attemptBlock(store, ip, email) {
  if (typeof store.bumpAttempt !== 'function') return ''
  const key = `rl:${String(ip || 'unknown').slice(0, 60)}:${String(email || '').slice(0, 120)}`
  const count = await store.bumpAttempt(key, LOGIN_WINDOW_MS)
  if (Number(count) > LOGIN_MAX_TRIES) {
    return 'تلاش‌های زیاد از این دستگاه. پانزده دقیقهٔ دیگر دوباره تلاش کن.'
  }
  return ''
}

/* ----------------------------------------------------------------- امتیاز */

export function workPoints(work) {
  const clues = Math.min(POINTS.maxClues, work?.clues?.length ?? 0) * POINTS.clue
  const highlights = Math.min(POINTS.maxHighlights, Number(work?.highlights) || 0) * POINTS.highlight
  const notes = Math.min(POINTS.maxNotes, Number(work?.notes) || 0) * POINTS.note
  return clues + highlights + notes
}

/** امتیازِ یک پروندهٔ یک بازیکن. فقط سرور این را حساب می‌کند. */
export function casePoints({ work, culpritOk, misleaderOk }) {
  return (
    workPoints(work) +
    (culpritOk ? POINTS.culprit : 0) +
    (misleaderOk ? POINTS.misleader : 0) +
    POINTS.finish
  )
}

export function ownerOf(player) {
  if (!player) return null
  if (player.userId) return `u:${player.userId}`
  if (player.guestId) return `g:${player.guestId}`
  return null
}

export function publicAccount(account) {
  if (!account) return null
  return { id: account.id, name: account.name, email: account.email }
}

/* ------------------------------------------------------------- ساعتِ تست */

/** ساعتِ سرور + جابه‌جاییِ تست (فقط وقتی تست روشن است). */
export async function nowMs(store) {
  const shift = Number(await store.meta('clockShift')) || 0
  return Date.now() + shift
}

export async function ensureWeek(store, week, now = Date.now()) {
  const last = await store.meta('week')
  if (last === week) return
  if (last) {
    const top = await store.topWeek(last, BOARD_SIZE)
    await store.archiveWeek(last, top, now)
  }
  await store.setMeta('week', week)
}

/* ----------------------------------------------------------------- حساب‌ها */

async function mergeGuest(store, accountId, guestId, now, displayName = '') {
  const guest = cleanGuestId(guestId)
  if (!guest) return 0
  const owner = `g:${guest}`
  const total = await store.totals(owner)
  const week = weekKey(now)
  const score = await store.scoreOf(owner, week)
  const cases = Number(total?.cases) || 0
  if (!cases && !score.points) return 0
  if (cases) await store.bumpTotals(`u:${accountId}`, cases, displayName)
  if (score.points) await store.addScore(`u:${accountId}`, week, score.points, displayName)
  await store.clearOwner(owner)
  return cases
}

export function createAccountApi(store, options = {}) {
  async function statsFor(owner, week) {
    const totals = owner ? await store.totals(owner) : { cases: 0 }
    const rank = owner ? await store.rankOf(owner, week) : { rank: null, points: 0 }
    return {
      points: rank.points,
      rank: rank.points > 0 ? rank.rank : null,
      cases: Number(totals?.cases) || 0,
    }
  }

  return {
    async signup({ email, password, name, guestId, ip } = {}) {
      const mail = cleanEmail(email)
      const display = cleanDisplayName(name)
      const problem = emailProblem(mail) || nameProblem(display) || passwordProblem(password)
      if (problem) return { ok: false, error: problem }
      const blocked = await attemptBlock(store, ip, mail)
      if (blocked) return { ok: false, error: blocked }
      if (await store.accountByEmail(mail)) {
        return { ok: false, error: 'این ایمیل قبلاً ثبت شده است. وارد شو.' }
      }
      let account
      try {
        account = await store.createAccount({
          email: mail,
          name: display,
          pass: await hashPassword(password),
          createdAt: Date.now(),
        })
      } catch (error) {
        const message = String(error?.message ?? error)
        if (/UNIQUE/i.test(message)) {
          return { ok: false, error: 'این ایمیل قبلاً ثبت شده است. وارد شو.' }
        }
        return { ok: false, error: 'ثبت‌نام انجام نشد. یک بار دیگر تلاش کن.' }
      }
      const now = await nowMs(store)
      const merged = await mergeGuest(store, account.id, guestId, now, account.name)
      const token = newToken()
      await store.createSession(token, account.id, Date.now())
      const week = weekKey(now)
      await ensureWeek(store, week, now)
      return {
        ok: true,
        token,
        account: publicAccount(account),
        stats: await statsFor(`u:${account.id}`, week),
        mergedCases: merged,
      }
    },

    async login({ email, password, ip } = {}) {
      const mail = cleanEmail(email)
      if (!mail || !password) return { ok: false, error: 'ایمیل و رمز را بنویس.' }
      const blocked = await attemptBlock(store, ip, mail)
      if (blocked) return { ok: false, error: blocked }
      const account = await store.accountByEmail(mail)
      if (!account || !(await verifyPassword(password, account.pass))) {
        return { ok: false, error: 'ایمیل یا رمز درست نیست.' }
      }
      const token = newToken()
      await store.createSession(token, account.id, Date.now())
      const now = await nowMs(store)
      const week = weekKey(now)
      await ensureWeek(store, week, now)
      return {
        ok: true,
        token,
        account: publicAccount(account),
        stats: await statsFor(`u:${account.id}`, week),
      }
    },

    async logout({ token } = {}) {
      if (token) await store.deleteSession(String(token))
      return { ok: true }
    },

    async me({ token, guestId } = {}) {
      const now = await nowMs(store)
      const week = weekKey(now)
      await ensureWeek(store, week, now)
      const account = token ? await store.sessionUser(String(token)) : null
      const owner = account ? `u:${account.id}` : cleanGuestId(guestId) ? `g:${cleanGuestId(guestId)}` : null
      const guest = cleanGuestId(guestId)
        ? { cases: Number((await store.totals(`g:${cleanGuestId(guestId)}`))?.cases) || 0, limit: GUEST_CASE_LIMIT }
        : { cases: 0, limit: GUEST_CASE_LIMIT }
      guest.blocked = !account && guest.cases >= guest.limit
      return {
        ok: true,
        account: publicAccount(account),
        week,
        googleReady: Boolean(options.googleReady),
        stats: await statsFor(owner, week),
        guest,
      }
    },

    async board({ token, guestId } = {}) {
      const now = await nowMs(store)
      const week = weekKey(now)
      await ensureWeek(store, week, now)
      const rows = await store.topWeek(week, BOARD_SIZE)
      const top = rows.map((row, index) => ({
        rank: index + 1,
        name: row.name || 'بازیکن',
        points: Number(row.points) || 0,
      }))
      const account = token ? await store.sessionUser(String(token)) : null
      const guest = cleanGuestId(guestId)
      const owner = account ? `u:${account.id}` : guest ? `g:${guest}` : null
      let you = null
      if (owner) {
        const rank = await store.rankOf(owner, week)
        const totals = await store.totals(owner)
        you = {
          rank: rank.points > 0 ? rank.rank : null,
          points: rank.points,
          name: account?.name ?? totals?.name ?? '',
          inTop: rows.some((row) => row.owner === owner),
        }
      }
      return { ok: true, week, resetAt: weekStartMs(now) + WEEK_MS, top, you }
    },

    /** فقط در حالتِ تست: ساعت را جابه‌جا می‌کند. */
    async setClock({ shiftMs } = {}) {
      const shift = Number(shiftMs)
      if (!Number.isFinite(shift)) return { ok: false, error: 'shift نامعتبر است.' }
      await store.setMeta('clockShift', String(shift))
      return { ok: true, week: weekKey(await nowMs(store)) }
    },

    /** فقط در حالتِ تست: یک ردیفِ امتیاز می‌نویسد. */
    async seedScore({ name, points, owner } = {}) {
      const now = await nowMs(store)
      const week = weekKey(now)
      await ensureWeek(store, week, now)
      const who = String(owner ?? '') || `seed:${Math.random().toString(36).slice(2, 10)}`
      await store.addScore(who, week, Math.max(0, Number(points) || 0), cleanDisplayName(name) || 'بازیکن')
      return { ok: true, week }
    },
  }
}

/** مهمان بدونِ حساب: حداکثر دو پرونده. */
export async function guestGuard(store, player) {
  if (!player || player.userId) return ''
  const guest = cleanGuestId(player.guestId)
  // کلاینتی که شناسهٔ مهمان ندارد (نسخهٔ قدیمی) شمرده نمی‌شود.
  if (!guest) return ''
  const totals = await store.totals(`g:${guest}`)
  if ((Number(totals?.cases) || 0) < GUEST_CASE_LIMIT) return ''
  return 'دو پروندهٔ مهمان تمام شد. برای ادامه یک حساب بساز.'
}

/** ثبتِ امتیازِ پایانِ پرونده برای هر بازیکنِ دارای حساب یا مهمان. */
export async function creditCase(store, room, now) {
  if (!room?.reveal || room.credited) return []
  const week = weekKey(now)
  await ensureWeek(store, week, now)
  const credited = []
  for (const ballot of room.reveal.ballots) {
    const player = room.players.find((p) => p.id === ballot.playerId)
    const owner = ownerOf(player)
    if (!owner) continue
    const points = Number(ballot.points) || 0
    const name = player.accountName || player.name || ''
    await store.addScore(owner, week, points, name)
    await store.bumpTotals(owner, 1, name)
    credited.push({ playerId: player.id, points })
  }
  room.credited = true
  room.creditedWeek = week
  return credited
}
