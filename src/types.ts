export type Phase =
  | 'lobby'
  | 'briefing'
  | 'secrets'
  | 'discussion'
  | 'choice'
  | 'vote'
  | 'reveal'
  | 'scores'

export type FragmentBlockType = 'p' | 'log' | 'quote' | 'fact' | 'note'

export interface FragmentBlock {
  t: FragmentBlockType
  label?: string
  text: string
}

export interface Fragment {
  id: string
  kind: string
  eyebrow: string
  title: string
  holder?: string
  intro?: string
  image?: 'polaroid'
  imageCaption?: string
  blocks: FragmentBlock[]
  closing?: string
}

export interface Suspect {
  id: string
  name: string
  age: string
  role: string
  line: string
}

export interface ChoiceOption {
  id: string
  label: string
  desc: string
}

export interface ChoiceQuestion {
  id: string
  prompt: string
  question: string
  options: ChoiceOption[]
}

export interface CaseInfo {
  id: string
  title: string
  englishTitle: string
  tagline: string
  players: string
  duration: string
  setting: string
  logline: string
  briefing: string[]
  victim: { name: string; age: string; role: string; note: string }
  suspects: Suspect[]
  choices: { a: ChoiceQuestion; b: ChoiceQuestion }
}

export interface AudioRequest {
  playerId: string
  name: string
  at: number
}

export interface RoomAudioState {
  voice: 'mard' | 'zan'
  src: string
  playing: boolean
  /** جای فعلیِ نوار، به میلی‌ثانیه، در لحظهٔ serverTime */
  position: number
  duration: number
  serverTime: number
  hostId: string
  requests: AudioRequest[]
  /** این بازیکن یک درخواستِ باز دارد */
  mine: boolean
}

/** وضعیتِ صدای زندهٔ هر بازیکن — روی سرور نگه داشته می‌شود تا همه ببینند. */
export type VoiceReason = 'echo' | 'room' | 'important'

export interface PlayerVoice {
  /** میکروفون خودش باز است */
  mic: boolean
  /** هدفون: شنیدنِ بقیه قطع، ولی میکروفون دست‌نخورده */
  deaf: boolean
  /** قطعِ کلِ صدا: نه می‌شنود، نه حرف می‌زند */
  silent: boolean
  /** میزبان میکروفون را بسته است */
  hostMuted: boolean
  /** دلیلِ بسته شدن، به‌صورتِ کلید */
  hostMuteReason: VoiceReason | ''
  /** همین حالا اجازهٔ حرف زدن دارد */
  canSpeak: boolean
  /** نوبتِ صدا با این بازیکن است */
  turn: boolean
  /** درخواستِ سکوتِ باز از طرفِ میزبان */
  request: { reason: VoiceReason; at: number } | null
}

/** کنترل‌های صدای میزبان — برای همه در وضعیت می‌آید. */
export interface VoiceControlState {
  ghost: boolean
  turnId: string | null
  turnName: string
  unmute: { playerId: string; name: string; at: number }[]
}

export interface VoiceSignal {
  from: string
  to: string
  kind: 'offer' | 'answer' | 'ice' | 'restart'
  data: unknown
}

export interface PlayerInfo {
  id: string
  name: string
  isHost: boolean
  ready: boolean
  connected: boolean
  voice: PlayerVoice
}

export interface BoardSnapshotCard {
  id: string
  kind: 'person' | 'clue' | 'time'
  label: string
  /** درصدِ افقی، از ۰ تا ۱۰۰ */
  x: number
  /** درصدِ عمودی، از ۰ تا ۱۰۰ */
  y: number
}

export interface BoardSnapshot {
  cards: BoardSnapshotCard[]
  links: { from: string; to: string }[]
}

export interface ChatMessage {
  id: string
  kind: 'public' | 'dm' | 'system' | 'board'
  from: string | null
  fromName: string
  to?: string
  toName?: string
  text: string
  at: number
  /** فقط برای پیامِ «نشان دادنِ تخته به گروه» */
  board?: BoardSnapshot
}

export interface Ending {
  id: string
  title: string
  verdict: 'true' | 'partial' | 'false'
  verdictLabel: string
  paragraphs: string[]
  outcome: string
}

export interface Solution {
  culpritId: string
  headline: string
  paragraphs: string[]
  timeline: { time: string; text: string }[]
  why: { need: string; gives: string }[]
  closing: string
}

export interface Ballot {
  playerId: string
  name: string
  culprit: string | null
  misleader: string | null
  culpritOk: boolean
  misleaderOk: boolean
  score: number
  /** امتیازِ هفتگیِ پرونده — فقط سرور آن را حساب می‌کند */
  points: number
  cardTitles: string[]
}

export interface Reveal {
  ending: Ending
  solution: Solution
  ballots: Ballot[]
  scores: Ballot[]
  misleadingPlayerId: string | null
  misleadingPlayerName: string
  choiceResult: { a: string; b: string; counts: { a: Record<string, number>; b: Record<string, number> } } | null
}

export interface GameState {
  code: string
  phase: Phase
  hostId: string
  targetPlayers: number
  case: CaseInfo
  you: {
    id: string
    name: string
    isHost: boolean
    ready: boolean
    /** این بازیکن با حسابِ کاربری وارد شده است */
    account: boolean
    card: Fragment[]
  }
  players: PlayerInfo[]
  messages: ChatMessage[]
  choice: {
    mine: { a: string; b: string } | null
    result: { a: string; b: string; counts: { a: Record<string, number>; b: Record<string, number> } } | null
    votedCount: number
  }
  vote: { mine: { culprit: string; misleader: string } | null; votedCount: number }
  reveal: Reveal | null
  audio: RoomAudioState
  voiceControl: VoiceControlState
  canAdvance: boolean
}

export interface Ack {
  ok: boolean
  error?: string
  code?: string
  playerId?: string
  /** why a request was refused: 'session-gone' means the seat no longer exists */
  reason?: string
}
