import { strengthOf } from './filter'
import { gameSkill, type GameSkill } from './skill'
import type { Analysis, Game, Phase, Source } from './types'

export interface WinLoss {
  wins: number
  losses: number
  /** 0〜1。勝敗が付いた局が無ければ null */
  rate: number | null
}

export function winLoss(games: Game[]): WinLoss {
  const wins = games.filter((g) => g.outcome === 'win').length
  const losses = games.filter((g) => g.outcome === 'loss').length
  return { wins, losses, rate: wins + losses ? wins / (wins + losses) : null }
}

export interface Streak {
  kind: 'win' | 'loss' | null
  length: number
}

/** 古い順の対局から現在の連勝/連敗 */
export function currentStreak(games: Game[]): Streak {
  let kind: 'win' | 'loss' | null = null
  let length = 0
  for (let i = games.length - 1; i >= 0; i--) {
    const o = games[i].outcome
    if (o !== 'win' && o !== 'loss') continue
    if (kind == null) kind = o
    if (o !== kind) break
    length++
  }
  return { kind, length }
}

export function bestWinStreak(games: Game[]): { length: number; endedAt?: string } {
  let best = 0
  let endedAt: string | undefined
  let cur = 0
  for (const g of games) {
    if (g.outcome === 'win') {
      cur++
      if (cur > best) {
        best = cur
        endedAt = g.playedAt
      }
    } else if (g.outcome === 'loss') cur = 0
  }
  return { length: best, endedAt }
}

export function rollingWinRate(games: Game[], window: number): (number | null)[] {
  const out: (number | null)[] = []
  const buf: number[] = []
  for (const g of games) {
    if (g.outcome === 'win' || g.outcome === 'loss') {
      buf.push(g.outcome === 'win' ? 1 : 0)
      if (buf.length > window) buf.shift()
    }
    out.push(buf.length >= Math.min(window, 5) ? buf.reduce((t, v) => t + v, 0) / buf.length : null)
  }
  return out
}

export interface ConditionRow {
  label: string
  rows: { label: string; wl: WinLoss }[]
}

export function conditionalWinRates(games: Game[]): ConditionRow[] {
  const wl = (pred: (g: Game) => boolean) => winLoss(games.filter(pred))
  return [
    {
      label: '手番',
      rows: [
        { label: '黒番', wl: wl((g) => g.myColor === 'B') },
        { label: '白番', wl: wl((g) => g.myColor === 'W') },
      ],
    },
    {
      label: '手合',
      rows: [
        { label: '互先', wl: wl((g) => g.handicap === 0) },
        { label: '置碁', wl: wl((g) => g.handicap > 0) },
      ],
    },
    {
      label: '持ち時間',
      rows: [
        { label: '早碁', wl: wl((g) => g.timeClass === 'fast') },
        { label: '通常', wl: wl((g) => g.timeClass === 'normal') },
        { label: '長考', wl: wl((g) => g.timeClass === 'long') },
      ],
    },
    {
      label: '相手',
      rows: [
        { label: '格上', wl: wl((g) => strengthOf(g) === 'stronger') },
        { label: '同格', wl: wl((g) => strengthOf(g) === 'equal') },
        { label: '格下', wl: wl((g) => strengthOf(g) === 'weaker') },
      ],
    },
  ]
}

export interface OpponentRow {
  name: string
  sources: Source[]
  games: number
  wl: WinLoss
}

export function frequentOpponents(games: Game[], limit = 5): OpponentRow[] {
  const map = new Map<string, Game[]>()
  for (const g of games) {
    const k = g.opponentName
    map.set(k, (map.get(k) ?? []).concat(g))
  }
  return [...map.entries()]
    .map(([name, gs]) => ({
      name,
      sources: [...new Set(gs.map((g) => g.source))],
      games: gs.length,
      wl: winLoss(gs),
    }))
    .sort((a, b) => b.games - a.games)
    .slice(0, limit)
}

export interface SkillPoint {
  game: Game
  /** 対象内での通し番号（0始まり） */
  index: number
  skill: GameSkill | null
}

export function skillSeries(games: Game[], analyses: Map<string, Analysis>): SkillPoint[] {
  return games.map((game, index) => {
    const a = analyses.get(game.id)
    return { game, index, skill: a ? gameSkill(a) : null }
  })
}

export function phaseLossShare(points: SkillPoint[]): Record<Phase, number> | null {
  const tot = { opening: 0, middle: 0, end: 0 }
  for (const p of points) {
    if (!p.skill) continue
    tot.opening += p.skill.phase.opening.totalLoss
    tot.middle += p.skill.phase.middle.totalLoss
    tot.end += p.skill.phase.end.totalLoss
  }
  const sum = tot.opening + tot.middle + tot.end
  if (sum <= 0) return null
  return { opening: tot.opening / sum, middle: tot.middle / sum, end: tot.end / sum }
}

export function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((t, x) => t + x, 0) / xs.length : null
}

// ── 普段との比較 ───────────────────────────────────────

/** 「普段」とする直近の局数 */
export const USUAL_WINDOW = 20
/** 普段の値を出すのに要る最少の局数 */
export const USUAL_MIN_GAMES = 5

export interface UsualCompare {
  /** 普段の推定棋力（この対局より前の、推定の出た対局の直近 USUAL_WINDOW 局の平均） */
  usual: number
  /** 平均に使った局数 */
  count: number
  /** この対局の推定 − 普段（正なら普段より上） */
  diff: number
}

/**
 * この対局の推定棋力を、それより前の対局の推定の平均（普段）と比べる。
 * games は日付順（useGames の並び）。参考値の局と、推定の出し方（AI一致度 / 平均損失）が違う局は平均に入れない。
 */
export function compareToUsual(gameId: string, games: Game[], analyses: Map<string, Analysis>, window = USUAL_WINDOW): UsualCompare | null {
  const idx = games.findIndex((g) => g.id === gameId)
  const a = analyses.get(gameId)
  if (idx < 0 || !a) return null
  const self = gameSkill(a)
  if (self.all.est == null) return null
  const vals: number[] = []
  for (let i = idx - 1; i >= 0 && vals.length < window; i--) {
    const b = analyses.get(games[i].id)
    if (!b) continue
    const s = gameSkill(b)
    if (s.reliable && s.all.est != null && s.all.basis === self.all.basis) vals.push(s.all.est)
  }
  if (vals.length < USUAL_MIN_GAMES) return null
  const usual = vals.reduce((t, x) => t + x, 0) / vals.length
  return { usual, count: vals.length, diff: self.all.est - usual }
}

/** 「1.3段上」「2.0段下」「普段どおり」（差が 0.5 段未満） */
export function formatUsualDiff(diff: number): string {
  if (Math.abs(diff) < 0.5) return '普段どおり'
  return `${Math.abs(diff).toFixed(1)}段${diff > 0 ? '上' : '下'}`
}
