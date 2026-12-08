// ブラウザでの軽量評価。各局面を KataGo のネットワークで 1 回ずつ評価し（探索なし）、
// 前後の局面の目数差から 1 手ごとの損失を出す。
// 同梱のモデルは policy を持たないので、AI一致率は出さない（top3 = null）。

import { analysisFromPositions, type PositionEval } from './analysis'
import { coordToXY, parseSgf, type ParsedSgf } from './sgf'
import type { Analysis, Game } from './types'
import type { FeatureMove, FeatureRequest } from '../analysis/katagoFeatures'
import { KATAGO_MODEL } from '../analysis/model'

export type Evaluate = (req: FeatureRequest, symmetries: number) => Promise<{ blackLead: number }>

const stone = (c: 'B' | 'W'): 1 | -1 => (c === 'B' ? 1 : -1)

export function featureRequests(p: ParsedSgf, komi: number): FeatureRequest[] {
  const n = p.size
  const setup: number[][] = Array.from({ length: n }, () => new Array(n).fill(0))
  for (const c of p.setupBlack) {
    const xy = coordToXY(c)
    if (xy && xy[0] < n && xy[1] < n) setup[xy[1]][xy[0]] = 1
  }
  for (const c of p.setupWhite) {
    const xy = coordToXY(c)
    if (xy && xy[0] < n && xy[1] < n) setup[xy[1]][xy[0]] = -1
  }
  const moves: FeatureMove[] = p.moves.map((m) => {
    const xy = coordToXY(m.coord)
    return { color: stone(m.color), point: xy && xy[0] < n && xy[1] < n ? { col: xy[0], row: xy[1] } : null }
  })
  const firstPlayer: 1 | -1 = moves[0]?.color ?? (p.setupBlack.length > 1 ? -1 : 1)
  const out: FeatureRequest[] = []
  for (let k = 0; k <= moves.length; k++) {
    const nextPlayer: 1 | -1 = k < moves.length ? moves[k].color : k > 0 ? ((-moves[k - 1].color) as 1 | -1) : firstPlayer
    out.push({ size: n, setup, moves: moves.slice(0, k), nextPlayer, komi })
  }
  return out
}

export function canAnalyze(g: Game): boolean {
  return !!g.sgf && g.moveCount >= 2 && [9, 13, 19].includes(g.boardSize)
}

export async function analyzeInBrowser(
  g: Game,
  evaluate: Evaluate,
  onProgress?: (done: number, total: number) => void,
  shouldStop?: () => boolean,
): Promise<Analysis | null> {
  if (!g.sgf) return null
  const p = parseSgf(g.sgf)
  const komi = g.komi ?? (g.handicap > 0 ? 0.5 : 6.5)
  const reqs = featureRequests(p, komi)
  const positions: PositionEval[] = []
  for (let k = 0; k < reqs.length; k++) {
    if (shouldStop?.()) return null
    const e = await evaluate(reqs[k], 1)
    positions.push({ scoreLeadBlack: e.blackLead, candidates: [] })
    onProgress?.(k + 1, reqs.length)
  }
  return analysisFromPositions(g.id, p, positions, g.myColor, 'lite', `${KATAGO_MODEL.name.split('（')[0]}・1局面1回の評価`)
}
