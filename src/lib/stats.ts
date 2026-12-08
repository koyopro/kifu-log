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
