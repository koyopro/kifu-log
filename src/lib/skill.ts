// 解析結果（1手ごとの損失・一致）から推定棋力を出す。
//
// 推定は 2 通り:
// - AI一致度（policy を出すブラウザの軽量評価）: 打った手を AI が次の一手として挙げた確率 p の log の平均を、
//   AGREEMENT_TABLE で段級位にする。スマート棋譜（koyopro/kifu-lab の src/analysis/skillEstimate.ts）と同じ測り方・同じ表で、
//   野狐囲碁の 325 局で作ったもの（1 局の誤差は平均 4.4 段、10 局の平均で 1.7 段）
// - 平均損失（policy の無い古い解析・PC の解析）: LOSS_TABLE（暫定値）で段級位にする

import type { Analysis, AnalysisEngine, MoveEval, Phase } from './types'
import { formatRank } from './rank'

/**
 * AI一致度（実戦の手の log p の平均） → 段級位。一致度の昇順。
 * スマート棋譜の AGREEMENT_TABLE と同じ値（野狐囲碁の段級位の基準）。変えるときは両方そろえる
 */
export const AGREEMENT_TABLE: [number, number][] = [
  [-3.287, -14],
  [-2.666, -7.5],
  [-2.478, -3],
  [-2.396, -1],
  [-2.306, 0],
  [-2.196, 1],
  [-2.03, 5],
  [-2.002, 6],
  [-1.849, 7],
  [-1.841, 8],
  [-1.728, 9],
]

/** AI一致度で、確率の下限（AI がまったく考えなかった手 1 つで平均が大きく崩れないように） */
export const PRIOR_FLOOR = 1e-3

/** 平均損失（目/手） → 段級位（rank.ts の尺度）。損失の昇順 */
export const LOSS_TABLE: [number, number][] = [
  [0.3, 9.5],
  [0.45, 7.5],
  [0.6, 5.5],
  [0.8, 3.5],
  [1.0, 2.0],
  [1.2, 0.5],
  [1.5, -2],
  [1.9, -5],
  [2.5, -9],
  [3.3, -14],
  [4.5, -19],
]

/** 軽量評価は損失をやや多めに見る想定の補正（目/手）。計測して更新する */
export const ENGINE_LOSS_OFFSET: Record<AnalysisEngine, number> = { lite: 0, standard: 0 }

/** これ以上の損失を「悪手」として数える（目） */
export const BLUNDER_THRESHOLD = 5

/**
 * AI一致度で数えた手（自分の手。一手目と勝負がついた後は除く）がこれ未満なら判定不能（総手数でおよそ100手）。
 * 野狐の棋譜を途中で切って試すと、50手未満では「誰でも中央値の棋力と答える」より外れが大きかった（スマート棋譜と同じ基準）
 */
export const MIN_RATED_MOVES = 50
/** 序盤・中盤・終盤それぞれの判定に要る手数 */
export const MIN_PHASE_MOVES = 30

/** 数えた手がこれ未満の局は参考値扱い（総手数でおよそ160手）。80手で平均誤差は4段強まで下がる */
export const MIN_RELIABLE_MOVES = 80

export const PHASE_RANGES: Record<Phase, [number, number]> = {
  opening: [1, 80],
  middle: [81, 150],
  end: [151, Infinity],
}
export const PHASE_LABEL: Record<Phase, string> = { opening: '序盤', middle: '中盤', end: '終盤' }

export function phaseOf(moveNumber: number): Phase {
  if (moveNumber <= PHASE_RANGES.opening[1]) return 'opening'
  if (moveNumber <= PHASE_RANGES.middle[1]) return 'middle'
  return 'end'
}

function interp(table: [number, number][], x: number): number {
  if (x <= table[0][0]) {
    const [x0, y0] = table[0]
    const [x1, y1] = table[1]
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
  }
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i]
    if (x <= x1) {
      const [x0, y0] = table[i - 1]
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
    }
  }
  const [x0, y0] = table[table.length - 2]
  const [x1, y1] = table[table.length - 1]
  return y1 + ((y1 - y0) * (x - x1)) / (x1 - x0)
}

/**
 * AI一致率で「一致」と数える候補の数（上位何手以内か）。
 * 野狐の棋譜で 1段 84%・5段 87% ほどになり、PlayGo の一致率（2〜3段で 85% 前後）に近い見え方にそろえた（スマート棋譜と同じ）
 */
export const MATCH_TOP = 10

/** その段位で期待される上位3手一致率（暫定） */
export function expectedTop3(rank: number): number {
  return Math.min(0.85, Math.max(0.25, 0.55 + 0.025 * (rank - 1)))
}

export function estimateRank(avgLoss: number, top3Rate: number | null, engine: AnalysisEngine = 'lite'): number {
  const loss = Math.max(0.05, avgLoss - ENGINE_LOSS_OFFSET[engine])
  const base = interp(LOSS_TABLE, loss)
  // 一致率が期待より高ければ少し上げる（10pt で +0.5段、最大 ±1段）。一致率が無ければ損失だけで決める
  const adj = top3Rate == null ? 0 : Math.max(-1, Math.min(1, (top3Rate - expectedTop3(base)) * 5))
  const r = base + adj
  return Math.round(Math.max(-29, Math.min(12, r)) * 10) / 10
}

/** AI一致度（log p の平均）から段級位（0.1 段単位に丸める） */
export function rankFromAgreement(agreement: number): number {
  const r = interp(AGREEMENT_TABLE, agreement)
  return Math.round(Math.max(-29, Math.min(12, r)) * 10) / 10
}

export interface MoveStats {
  n: number
  avgLoss: number
  totalLoss: number
  /** 候補手が無い評価では null */
  top3Rate: number | null
  /**
   * AI一致率（表示用）: 打った手が AI の候補の上位 MATCH_TOP 手以内に入った割合。
   * 候補の順位を持たない解析では null
   */
  matchRate: number | null
  blunders: number
  est: number | null
  /** est の出し方（AI一致度 / 平均損失） */
  basis: 'agreement' | 'loss'
  /** 推定に使った手数（AI一致度では一手目と勝負がついた後を除いた数） */
  counted: number
  /** AI一致度（log p の平均）。policy の無い解析では null */
  agreement: number | null
  /**
   * 推定のぶれ幅（段級位の下限・上限）。AI一致度の平均の標準誤差（手ごとのばらつき / √手数）ぶん上下させた値。
   * 1 局 90 手ほどで ±2〜3 段。AI一致度で推定していなければ null
   */
  estRange: [number, number] | null
}

export function statsOf(moves: MoveEval[], engine: AnalysisEngine, minRated = MIN_RATED_MOVES): MoveStats {
  const n = moves.length
  if (n === 0) return { n, avgLoss: 0, totalLoss: 0, top3Rate: null, matchRate: null, blunders: 0, est: null, basis: 'loss', counted: 0, agreement: null, estRange: null }
  const totalLoss = moves.reduce((t, m) => t + m.loss, 0)
  const avgLoss = totalLoss / n
  const known = moves.filter((m) => m.top3 != null)
  const top3Rate = known.length ? known.filter((m) => m.top3).length / known.length : null
  const ranked = moves.filter((m) => m.order != null)
  const matchRate = ranked.length ? ranked.filter((m) => m.order! <= MATCH_TOP).length / ranked.length : null
  const blunders = moves.filter((m) => m.loss >= BLUNDER_THRESHOLD).length
  // AI一致度: 一手目と、勝負がついた後の手は数えない（換算表を作ったときと同じ）
  const withPrior = moves.filter((m) => m.prior != null)
  if (withPrior.length === n) {
    const logs = moves.filter((m) => m.moveNumber > 1 && !m.decided).map((m) => Math.log(Math.max(PRIOR_FLOOR, m.prior!)))
    if (logs.length) {
      const agreement = logs.reduce((t, x) => t + x, 0) / logs.length
      const k = logs.length
      const se = k > 1 ? Math.sqrt(logs.reduce((t, x) => t + (x - agreement) ** 2, 0) / (k - 1) / k) : 0
      const rated = k >= minRated
      return {
        n, avgLoss, totalLoss, top3Rate, matchRate, blunders,
        est: rated ? rankFromAgreement(agreement) : null,
        basis: 'agreement',
        counted: k,
        agreement,
        estRange: rated ? [rankFromAgreement(agreement - se), rankFromAgreement(agreement + se)] : null,
      }
    }
  }
  return { n, avgLoss, totalLoss, top3Rate, matchRate, blunders, est: estimateRank(avgLoss, top3Rate, engine), basis: 'loss', counted: n, agreement: null, estRange: null }
}

export interface GameSkill {
  all: MoveStats
  phase: Record<Phase, MoveStats>
  reliable: boolean
  engine: AnalysisEngine
}

export function gameSkill(a: Analysis): GameSkill {
  const by = (p: Phase) => a.moves.filter((m) => phaseOf(m.moveNumber) === p)
  const all = statsOf(a.moves, a.engine)
  return {
    all,
    phase: {
      opening: statsOf(by('opening'), a.engine, MIN_PHASE_MOVES),
      middle: statsOf(by('middle'), a.engine, MIN_PHASE_MOVES),
      end: statsOf(by('end'), a.engine, MIN_PHASE_MOVES),
    },
    reliable: all.est != null && all.counted >= MIN_RELIABLE_MOVES,
    engine: a.engine,
  }
}

/** 局数ベースの移動平均（null は飛ばす）。各点で直近 window 個の値の平均 */
export function movingAverage(values: (number | null)[], window: number): (number | null)[] {
  const out: (number | null)[] = []
  const buf: number[] = []
  for (const v of values) {
    if (v != null) {
      buf.push(v)
      if (buf.length > window) buf.shift()
    }
    out.push(buf.length ? buf.reduce((t, x) => t + x, 0) / buf.length : null)
  }
  return out
}

/** 推定棋力の表示。手数が足りず AI一致度で判定しなかった局は「判定不能」 */
export function formatEst(s: MoveStats): string {
  return s.est == null && s.basis === 'agreement' ? '判定不能' : formatRank(s.est)
}
