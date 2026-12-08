import type { FilterState, Game } from './types'

export const DEFAULT_FILTER: FilterState = {
  sources: ['ogs', 'fox', 'tygem', 'playgo', 'real', 'other'],
  rangeMode: 'count',
  lastN: 300,
  boardSizes: [19],
  timeClasses: ['fast', 'normal', 'long'],
  includeTags: [],
  excludeTags: [],
  handicap: 'all',
  color: 'all',
  gameTypes: ['rated', 'free', 'tournament', 'teaching'],
  opponent: '',
  opponentStrength: 'all',
  outcome: 'all',
  endReasons: ['resign', 'score', 'time', 'other', 'unknown'],
  minMoves: 0,
  rules: [],
}

export function strengthOf(g: Game): 'stronger' | 'equal' | 'weaker' | null {
  if (g.opponentRank == null || g.myRank == null) return null
  const d = g.opponentRank - g.myRank
  if (d >= 1) return 'stronger'
  if (d <= -1) return 'weaker'
  return 'equal'
}

/** 詳細フィルタで何件が既定値から変わっているか */
export function countDetailFilters(f: FilterState): number {
  const d = DEFAULT_FILTER
  let n = 0
  if (f.includeTags.length || f.excludeTags.length) n++
  if (f.handicap !== d.handicap) n++
  if (f.color !== d.color) n++
  if (f.gameTypes.length !== d.gameTypes.length) n++
  if (f.opponent.trim() || f.opponentStrength !== 'all') n++
  if (f.outcome !== 'all' || f.endReasons.length !== d.endReasons.length) n++
  if (f.minMoves > 0) n++
  if (f.rules.length > 0) n++
  return n
}

function matchesBase(g: Game, f: FilterState): boolean {
  if (!f.sources.includes(g.source)) return false
  if (!f.boardSizes.includes(g.boardSize)) return false
  if (!f.timeClasses.includes(g.timeClass)) return false
  if (f.includeTags.length && !f.includeTags.some((t) => g.tags.includes(t))) return false
  if (f.excludeTags.some((t) => g.tags.includes(t))) return false
  if (f.handicap === 'even' && g.handicap > 0) return false
  if (f.handicap === 'handicap' && g.handicap === 0) return false
  if (f.color !== 'all' && g.myColor !== f.color) return false
  if (!f.gameTypes.includes(g.gameType)) return false
  if (f.opponent.trim() && !g.opponentName.toLowerCase().includes(f.opponent.trim().toLowerCase())) return false
  if (f.opponentStrength !== 'all' && strengthOf(g) !== f.opponentStrength) return false
  if (f.outcome !== 'all' && g.outcome !== f.outcome) return false
  if (!f.endReasons.includes(g.endReason)) return false
  if (g.moveCount < f.minMoves) return false
  if (f.rules.length && (!g.rules || !f.rules.includes(g.rules))) return false
  return true
}

export interface FilterResult {
  /** 古い順 */
  games: Game[]
  /** 範囲指定の前に条件で除外された局数 */
  excluded: number
  /** 範囲の直前にある、同じ条件の局（「その前のN局」比較用）古い順 */
  previous: Game[]
}

/** games は古い順に並んでいること */
export function applyFilter(games: Game[], f: FilterState): FilterResult {
  const matched = games.filter((g) => matchesBase(g, f))
  const excluded = games.length - matched.length
  if (f.rangeMode === 'count') {
    const n = Math.max(1, f.lastN)
    const sel = matched.slice(-n)
    const prev = matched.slice(Math.max(0, matched.length - 2 * n), matched.length - sel.length)
    return { games: sel, excluded, previous: prev }
  }
  const from = f.dateFrom ? new Date(f.dateFrom + 'T00:00:00').getTime() : -Infinity
  const to = f.dateTo ? new Date(f.dateTo + 'T23:59:59').getTime() : Infinity
  const sel = matched.filter((g) => {
    const t = new Date(g.playedAt).getTime()
    return t >= from && t <= to
  })
  const firstIdx = sel.length ? matched.indexOf(sel[0]) : 0
  const prev = matched.slice(Math.max(0, firstIdx - sel.length), firstIdx)
  return { games: sel, excluded, previous: prev }
}

export function sortByDate(games: Game[]): Game[] {
  return games.slice().sort((a, b) => a.playedAt.localeCompare(b.playedAt) || a.createdAt.localeCompare(b.createdAt))
}
