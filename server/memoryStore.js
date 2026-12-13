// ---------------------------------------------------------------------------
//  انبارِ حافظه‌ای برای سرورِ محلی و تست‌های Node — همان رابطِ انبارِ D1
//  بعد از ری‌استارت خالی می‌شود؛ برای همین فقط محلی است.
// ---------------------------------------------------------------------------

import { SESSION_TTL_MS } from './accounts.js'

export function createMemoryStore() {
  const accounts = new Map()
  const emails = new Map()
  const sessions = new Map() // token → { userId, at }
  const attempts = new Map() // key → { count, resetAt }
  const scores = new Map() // `${owner}|${week}` → { owner, week, name, points }
  const totals = new Map() // owner → { cases, name }
  const weeks = new Map()
  const meta = new Map()

  return {
    async accountById(id) {
      return accounts.get(String(id)) ?? null
    },
    async accountByEmail(email) {
      const id = emails.get(String(email))
      return id ? accounts.get(id) ?? null : null
    },
    async createAccount({ email, name, pass, createdAt }) {
      const key = String(email)
      if (emails.has(key)) throw new Error('duplicate')
      const account = { id: crypto.randomUUID(), email: key, name, pass, createdAt: createdAt ?? Date.now() }
      accounts.set(account.id, account)
      emails.set(key, account.id)
      return account
    },
    async createSession(token, userId, at) {
      sessions.set(String(token), { userId: String(userId), at: Number(at) || Date.now() })
    },
    async sessionUser(token) {
      const row = sessions.get(String(token))
      if (!row) return null
      if (Date.now() - row.at > SESSION_TTL_MS) {
        sessions.delete(String(token))
        return null
      }
      return accounts.get(row.userId) ?? null
    },
    async bumpAttempt(key, windowMs) {
      const now = Date.now()
      const row = attempts.get(String(key))
      if (!row || row.resetAt <= now) {
        attempts.set(String(key), { count: 1, resetAt: now + (Number(windowMs) || 0) })
        return 1
      }
      row.count += 1
      return row.count
    },
    async deleteSession(token) {
      sessions.delete(String(token))
    },
    async totals(owner) {
      return totals.get(String(owner)) ?? { cases: 0, name: '' }
    },
    async bumpTotals(owner, delta, name) {
      const key = String(owner)
      const current = totals.get(key) ?? { cases: 0, name: '' }
      totals.set(key, {
        cases: Math.max(0, current.cases + (Number(delta) || 0)),
        name: name || current.name,
      })
    },
    async clearOwner(owner) {
      totals.delete(String(owner))
      for (const key of [...scores.keys()]) {
        if (key.startsWith(`${owner}|`)) scores.delete(key)
      }
    },
    async addScore(owner, week, points, name) {
      const key = `${owner}|${week}`
      const row = scores.get(key) ?? { owner: String(owner), week, name: '', points: 0 }
      scores.set(key, {
        owner: row.owner,
        week,
        name: name || row.name,
        points: row.points + (Number(points) || 0),
      })
    },
    async scoreOf(owner, week) {
      const row = scores.get(`${owner}|${week}`)
      return { points: row?.points ?? 0 }
    },
    async topWeek(week, limit = 10) {
      return [...scores.values()]
        .filter((row) => row.week === week && row.points > 0)
        .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
        .slice(0, limit)
        .map((row) => ({ ...row }))
    },
    async rankOf(owner, week) {
      const mine = scores.get(`${owner}|${week}`)?.points ?? 0
      if (mine <= 0) return { rank: null, points: 0 }
      let ahead = 0
      for (const row of scores.values()) {
        if (row.week === week && row.points > mine) ahead += 1
      }
      return { rank: ahead + 1, points: mine }
    },
    async archiveWeek(week, rows, at) {
      if (weeks.has(week)) return
      weeks.set(week, { rows, at: at ?? Date.now() })
    },
    async archivedWeek(week) {
      return weeks.get(week) ?? null
    },
    async meta(key) {
      return meta.get(String(key)) ?? null
    },
    async setMeta(key, value) {
      meta.set(String(key), String(value))
    },
  }
}
