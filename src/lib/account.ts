// ---------------------------------------------------------------------------
//  حساب کاربری، امتیازِ هفته و لیدربرد — همه از سرور می‌آید
//  کلاینت هیچ عددِ امتیازی نمی‌فرستد؛ فقط «چه کاری شد» را خبر می‌دهد.
// ---------------------------------------------------------------------------

import { emitAck, authNow, saveToken } from './socket'

export interface AccountUser {
  id: string
  name: string
  email: string
}

export interface BoardRow {
  rank: number
  name: string
  points: number
}

export interface WeeklyBoard {
  week: string
  resetAt: number
  top: BoardRow[]
  you: { rank: number | null; points: number; name: string; inTop: boolean } | null
}

export interface AccountMe {
  account: AccountUser | null
  week: string
  googleReady: boolean
  stats: { points: number; rank: number | null; cases: number }
  guest: { cases: number; limit: number; blocked: boolean }
}

export interface AuthResult {
  ok: boolean
  error?: string
  token?: string
  account?: AccountUser
  mergedCases?: number
}

async function call<T>(event: string, payload: Record<string, unknown> = {}): Promise<T> {
  return (await emitAck(event, { ...payload, ...authNow() })) as unknown as T
}

export async function fetchMe(): Promise<AccountMe | null> {
  const res = await call<AccountMe & { ok: boolean }>('account:me')
  return res?.ok ? res : null
}

export async function fetchBoard(): Promise<WeeklyBoard | null> {
  const res = await call<WeeklyBoard & { ok: boolean }>('board:weekly')
  return res?.ok ? res : null
}

export async function signup(input: { email: string; password: string; name: string }): Promise<AuthResult> {
  const res = await call<AuthResult>('auth:signup', input)
  if (res.ok && res.token) saveToken(res.token)
  return res
}

export async function login(input: { email: string; password: string }): Promise<AuthResult> {
  const res = await call<AuthResult>('auth:login', input)
  if (res.ok && res.token) saveToken(res.token)
  return res
}

export async function logout(): Promise<void> {
  await call('auth:logout')
  saveToken('')
}

/** «این کار را کردم» — امتیازش را سرور حساب می‌کند. */
export function reportWork(kind: 'clue' | 'highlight' | 'note', id?: string) {
  void emitAck('case:progress', { kind, id })
}
