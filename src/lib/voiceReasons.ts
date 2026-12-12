import type { VoiceReason } from '../types'

/** دلیل‌های کوتاهِ میزبان — همان فهرستِ سرور. */
export const VOICE_REASONS: { key: VoiceReason; label: string }[] = [
  { key: 'echo', label: 'صدا اکو می‌دهد' },
  { key: 'room', label: 'صدای محیط' },
  { key: 'important', label: 'حرف مهمی هست' },
]

export const reasonLabel = (key: string): string =>
  VOICE_REASONS.find((one) => one.key === key)?.label ?? 'یک لحظه سکوت'
