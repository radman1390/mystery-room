// سه صدای کوتاهِ کاغذی برای رابط: ورق خوردن، مهر، باز شدنِ پوشه.
// فایل‌ها در public/audio هستند و با یک عنصرِ <audio> پخش می‌شوند — بدونِ Web Audio.
type Cue = 'paper' | 'stamp' | 'folder'

const SOURCES: Record<Cue, string> = {
  paper: '/audio/paper.wav',
  stamp: '/audio/stamp.wav',
  folder: '/audio/folder.wav',
}

const VOLUME: Record<Cue, number> = {
  paper: 0.35,
  stamp: 0.4,
  folder: 0.28,
}

const players = new Map<Cue, HTMLAudioElement>()

function player(kind: Cue): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null
  const existing = players.get(kind)
  if (existing) return existing
  try {
    const el = new Audio(SOURCES[kind])
    el.preload = 'auto'
    el.volume = VOLUME[kind]
    players.set(kind, el)
    return el
  } catch {
    return null
  }
}

export function playCue(kind: Cue) {
  const el = player(kind)
  if (!el) return
  try {
    el.currentTime = 0
    const played = el.play()
    // مرورگر می‌تواند بی‌صدا رد کند؛ این یک لایهٔ تزئینی است.
    if (played && typeof played.catch === 'function') played.catch(() => {})
  } catch {
    /* صدا در دسترس نیست */
  }
}
