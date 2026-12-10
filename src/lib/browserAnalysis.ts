// ブラウザでの軽量評価。各局面を KataGo のネットワークで 1 回ずつ評価し（探索なし）、
// 前後の局面の目数差から 1 手ごとの損失を出す。
// 各局面の policy（次の一手の確率）も出させ、実戦の手の確率と順位・AI の第一候補を控える（棋力の推定に使う）。

import { analysisFromPositions, type PositionEval } from './analysis'
import { coordToXY, parseSgf, xyToCoord, type ParsedSgf } from './sgf'
import type { Analysis, Game } from './types'
import type { FeatureMove, FeatureRequest } from '../analysis/katagoFeatures'
import { KATAGO_MODEL } from '../analysis/model'

export type Evaluate = (req: FeatureRequest, symmetries: number, policy: boolean) => Promise<{ blackLead: number; policy?: Float32Array }>

/** 打たれた手（SGF 座標。パスは ""）の policy での位置（盤の点は row * size + col、パスは最後） */
function policyIndex(coord: string, size: number): number {
  const xy = coordToXY(coord)
  return xy && xy[0] < size && xy[1] < size ? xy[1] * size + xy[0] : size * size
}

/** policy から、打たれた手の確率と順位（1 = 第一候補）・第一候補の座標を出す */
export function nextFromPolicy(policy: Float32Array, coord: string, size: number): { next: { prior: number; order: number }; best: string } {
  const i = policyIndex(coord, size)
  const p = policy[i] ?? 0
  let better = 0
  let top = 0
  for (let j = 0; j < policy.length; j++) {
    if (policy[j] > p) better++
    if (policy[j] > policy[top]) top = j
  }
  const best = top >= size * size ? '' : xyToCoord(top % size, Math.floor(top / size))
  return { next: { prior: p, order: better + 1 }, best }
}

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
    const e = await evaluate(reqs[k], 1, k < p.moves.length)
    const m = p.moves[k]
    if (e.policy && m) {
      const { next, best } = nextFromPolicy(e.policy, m.coord, p.size)
      positions.push({ scoreLeadBlack: e.blackLead, candidates: [best], next })
    } else {
      positions.push({ scoreLeadBlack: e.blackLead, candidates: [] })
    }
    onProgress?.(k + 1, reqs.length)
  }
  return analysisFromPositions(g.id, p, positions, g.myColor, 'lite', `${KATAGO_MODEL.name.split('（')[0]}・1局面1回の評価`)
}
