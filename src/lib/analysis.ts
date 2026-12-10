// 局面ごとの評価から、自分の1手ごとの損失・一致を計算する。
// 評価の出どころ（ブラウザの軽量評価 / PCのKataGo）を問わず PositionEval に揃えてから使う。

import { coordToGtp, gtpToCoord, type ParsedSgf } from './sgf'
import type { Analysis, AnalysisEngine, Color, MoveEval } from './types'

export interface PositionEval {
  /** その局面（k手打った後）の黒から見た目数差 */
  scoreLeadBlack: number
  /** AIの候補手（良い順、SGF座標。パスは ""） */
  candidates: string[]
  /** この局面で実際に打たれた次の手を、AI（policy）が挙げた確率と順位（1 = 第一候補）。policy を出す評価だけ */
  next?: { prior: number; order: number }
}

/** これ以上リードしている局面は「勝負がついた」とみなす（19 路で 30 目。小さい盤ほど小さく） */
export function decidedLead(size: number): number {
  return Math.max(10, (30 * size) / 19)
}

/**
 * positions[k] は k手打った後の局面の評価（k = 0..moves.length）。
 * 評価が無い局面は undefined でよい（その前後の手は飛ばす）。
 */
export function computeMoveEvals(
  p: ParsedSgf,
  positions: (PositionEval | undefined)[],
  myColor: Color,
): MoveEval[] {
  const out: MoveEval[] = []
  for (let k = 0; k < p.moves.length; k++) {
    const m = p.moves[k]
    if (m.color !== myColor) continue
    const before = positions[k]
    const after = positions[k + 1]
    if (!before || !after) continue
    const sign = m.color === 'B' ? 1 : -1
    const loss = Math.max(0, sign * (before.scoreLeadBlack - after.scoreLeadBlack))
    out.push({
      moveNumber: k + 1,
      loss: Math.round(loss * 100) / 100,
      top3: before.next ? before.next.order <= 3 : before.candidates.length ? before.candidates.slice(0, 3).includes(m.coord) : null,
      played: m.coord,
      best: before.candidates[0] ?? '',
      ...(before.next ? { prior: Math.round(before.next.prior * 10000) / 10000, order: before.next.order } : {}),
      ...(Math.abs(before.scoreLeadBlack) >= decidedLead(p.size) ? { decided: true } : {}),
    })
  }
  return out
}

/** KataGo analysis engine の応答（JSON Lines の各行） */
export interface KataGoResponse {
  id?: string
  turnNumber: number
  moveInfos?: { move: string; order: number; scoreLead?: number }[]
  rootInfo?: { scoreLead?: number; currentPlayer?: 'B' | 'W' }
  error?: string
}

/**
 * KataGoの応答を PositionEval に。
 * perspective: 設定の reportAnalysisWinratesAs が BLACK なら 'black'、SIDETOMOVE なら 'sidetomove'
 */
export function positionsFromKataGo(
  p: ParsedSgf,
  responses: KataGoResponse[],
  perspective: 'black' | 'sidetomove',
): (PositionEval | undefined)[] {
  const out: (PositionEval | undefined)[] = new Array(p.moves.length + 1).fill(undefined)
  for (const r of responses) {
    if (r.error || !r.rootInfo || r.rootInfo.scoreLead == null) continue
    const k = r.turnNumber
    if (k < 0 || k > p.moves.length) continue
    const toMove: Color = r.rootInfo.currentPlayer ?? (k === 0 ? firstToMove(p) : p.moves[k - 1].color === 'B' ? 'W' : 'B')
    const lead = r.rootInfo.scoreLead
    const scoreLeadBlack = perspective === 'black' || toMove === 'B' ? lead : -lead
    const candidates = (r.moveInfos ?? [])
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((mi) => gtpToCoord(mi.move, p.size))
    out[k] = { scoreLeadBlack, candidates }
  }
  return out
}

function firstToMove(p: ParsedSgf): Color {
  if (p.moves[0]) return p.moves[0].color
  return p.setupBlack.length > 1 ? 'W' : 'B'
}

/** KataGo analysis engine に送るクエリ（PC用スクリプトと共有） */
export function kataGoQuery(id: string, p: ParsedSgf, maxVisits: number) {
  const rules = (p.root.RU?.[0] ?? 'japanese').toLowerCase()
  const komi = parseFloat(p.root.KM?.[0] ?? '6.5')
  return {
    id,
    rules: /chin|cn/.test(rules) ? 'chinese' : /aga/.test(rules) ? 'aga' : /kor/.test(rules) ? 'korean' : 'japanese',
    komi: Number.isNaN(komi) ? 6.5 : komi,
    boardXSize: p.size,
    boardYSize: p.size,
    initialStones: [
      ...p.setupBlack.map((c) => ['B', coordToGtp(c, p.size)]),
      ...p.setupWhite.map((c) => ['W', coordToGtp(c, p.size)]),
    ],
    moves: p.moves.map((m) => [m.color, coordToGtp(m.coord, p.size)]),
    analyzeTurns: Array.from({ length: p.moves.length + 1 }, (_, i) => i),
    maxVisits,
  }
}

/** 取り込み用のファイル形式（PC用スクリプトが書き出す） */
export interface AnalysisFile {
  format: 'goroku-analysis'
  version: 1
  engine: AnalysisEngine
  engineInfo?: string
  games: {
    /** 対応付けのキー: 碁録の対局ID */
    gameId: string
    positions: (PositionEval | null)[]
  }[]
}

export function analysisFromPositions(
  gameId: string,
  p: ParsedSgf,
  positions: (PositionEval | null | undefined)[],
  myColor: Color,
  engine: AnalysisEngine,
  engineInfo?: string,
): Analysis {
  return {
    gameId,
    engine,
    engineInfo,
    analyzedAt: new Date().toISOString(),
    moves: computeMoveEvals(
      p,
      positions.map((x) => x ?? undefined),
      myColor,
    ),
  }
}
