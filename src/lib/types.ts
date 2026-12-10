// 対局データのモデル。すべてブラウザ内(IndexedDB)に保存する。

export type Source = 'ogs' | 'fox' | 'tygem' | 'playgo' | 'real' | 'other'
export type Color = 'B' | 'W'
export type Outcome = 'win' | 'loss' | 'draw' | 'unknown'
export type EndReason = 'resign' | 'score' | 'time' | 'other' | 'unknown'
export type TimeClass = 'fast' | 'normal' | 'long'
export type GameType = 'rated' | 'free' | 'tournament' | 'teaching'
export type Rules = 'japanese' | 'chinese' | 'korean' | 'aga' | 'other'

export interface Game {
  id: string
  source: Source
  /** 対局場側のID（重複取り込み防止） */
  sourceId?: string
  /** ISO日時 */
  playedAt: string
  boardSize: number
  myColor: Color
  /** 自分の名前（その対局場でのアカウント名） */
  myName: string
  /** 対局時点の自分の段級位（数値、rank.ts の尺度） */
  myRank?: number
  opponentName: string
  opponentRank?: number
  outcome: Outcome
  /** "B+R" "W+3.5" など */
  resultText: string
  endReason: EndReason
  komi?: number
  handicap: number
  rules?: Rules
  timeClass: TimeClass
  /** 表示用の持ち時間 "10分+30秒×3" */
  timeText?: string
  gameType: GameType
  tags: string[]
  moveCount: number
  /** 棋譜。手入力の対局では無いこともある */
  sgf?: string
  note?: string
  /** スマート棋譜で記録した対局の編集URL（/e/:token）と閲覧URL（/s/:token） */
  kifuEditUrl?: string
  kifuShareUrl?: string
  createdAt: string
  updatedAt?: string
}

export type Phase = 'opening' | 'middle' | 'end'

/** 自分の1手ごとの解析結果 */
export interface MoveEval {
  /** 1始まりの手数 */
  moveNumber: number
  /** 最善手と比べた損失（目） */
  loss: number
  /** AIの候補上位3手に入っていたか。候補手を出さない評価（policy の無いモデル）では null */
  top3: boolean | null
  /** 打った手が AI の候補（policy）の何番目だったか（1 = 第一候補）。policy のある解析だけ */
  order?: number
  /** 打った手の座標 (SGF形式 "pd" など、パスは "") */
  played: string
  /** AIの最善手 */
  best: string
  /**
   * 打つ前の局面で、AI（policy）がこの手を次の一手として挙げた確率。
   * policy を出す評価（ブラウザの軽量評価）だけ。棋力の推定（AI一致度）に使う
   */
  prior?: number
  /** 打つ前の局面で、どちらかが大きくリードしていて勝負がついていたか（棋力の推定から外す） */
  decided?: boolean
}

export type AnalysisEngine = 'lite' | 'standard'

export interface Analysis {
  gameId: string
  engine: AnalysisEngine
  analyzedAt: string
  /** どのモデル・訪問数で解析したかのメモ */
  engineInfo?: string
  moves: MoveEval[]
}

export interface FilterState {
  sources: Source[]
  rangeMode: 'count' | 'date'
  lastN: number
  dateFrom?: string
  dateTo?: string
  boardSizes: number[]
  timeClasses: TimeClass[]
  // 詳細フィルタ
  includeTags: string[]
  excludeTags: string[]
  handicap: 'all' | 'even' | 'handicap'
  color: 'all' | Color
  gameTypes: GameType[]
  opponent: string
  opponentStrength: 'all' | 'stronger' | 'equal' | 'weaker'
  outcome: 'all' | 'win' | 'loss'
  endReasons: EndReason[]
  minMoves: number
  rules: Rules[]
}

export interface SavedFilter {
  id: string
  name: string
  filter: FilterState
}

export interface Account {
  source: Source
  /** 対局場でのアカウント名 */
  username: string
  /** OGSのプレイヤーID */
  playerId?: number
  lastSyncAt?: string
}

export const SOURCE_LABEL: Record<Source, string> = {
  ogs: 'OGS',
  fox: '野狐',
  tygem: '東洋囲碁',
  playgo: 'PlayGo.gg',
  real: 'リアル対局',
  other: 'その他',
}

export const SOURCE_SHORT: Record<Source, string> = { ...SOURCE_LABEL, real: 'リアル' }

export const SOURCE_COLOR: Record<Source, string> = {
  ogs: '#3b7dd8',
  fox: '#e0703a',
  tygem: '#7a5bc7',
  playgo: '#26a69a',
  real: '#8d6e4a',
  other: '#888888',
}

export const ALL_SOURCES: Source[] = ['ogs', 'fox', 'tygem', 'playgo', 'real', 'other']

export const TIME_CLASS_LABEL: Record<TimeClass, string> = { fast: '早碁', normal: '通常', long: '長考' }
export const GAME_TYPE_LABEL: Record<GameType, string> = {
  rated: 'レーティング戦',
  free: 'フリー対局',
  tournament: '大会',
  teaching: '指導碁',
}
export const END_REASON_LABEL: Record<EndReason, string> = {
  resign: '中押し',
  score: '終局（整地）',
  time: '時間切れ',
  other: 'その他',
  unknown: '不明',
}
export const RULES_LABEL: Record<Rules, string> = {
  japanese: '日本ルール',
  chinese: '中国ルール',
  korean: '韓国ルール',
  aga: 'AGAルール',
  other: 'その他',
}
