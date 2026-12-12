import type { GameState } from '../types'
import { fa } from './fa'

const KEY = 'mystery-room:streamer'

/** حالتِ استریمر: اسم‌های واقعی پنهان می‌شوند و بعد از رفرش هم می‌ماند. */
export function loadStreamer(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function saveStreamer(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(KEY, '1')
    else window.localStorage.removeItem(KEY)
  } catch {
    /* حالتِ خصوصیِ مرورگر: فقط برای همین نشست می‌ماند */
  }
}

/**
 * اسم‌ها را برای پخشِ زنده بی‌خطر می‌کند: «بازیکن ۱..۶».
 * ترتیبِ نشستن سرِ میز ثابت است تا اسم‌ها جابه‌جا نشوند.
 */
export function maskState(state: GameState, on: boolean): GameState {
  if (!on) return state
  const names = new Map<string, string>()
  state.players.forEach((player, index) => names.set(player.id, `بازیکن ${fa(index + 1)}`))
  const rename = (id: string | null | undefined, fallback: string) =>
    (id && names.get(id)) || fallback

  return {
    ...state,
    you: { ...state.you, name: names.get(state.you.id) ?? state.you.name },
    players: state.players.map((player) => ({
      ...player,
      name: names.get(player.id) ?? player.name,
    })),
    messages: state.messages.map((message) => ({
      ...message,
      fromName: rename(message.from, message.fromName),
      toName: message.toName ? rename(message.to, message.toName) : message.toName,
    })),
    voiceControl: {
      ...state.voiceControl,
      turnName: rename(state.voiceControl.turnId, state.voiceControl.turnName),
      unmute: state.voiceControl.unmute.map((one) => ({
        ...one,
        name: names.get(one.playerId) ?? one.name,
      })),
    },
  }
}
