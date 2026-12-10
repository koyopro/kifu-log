/**
 * （スマート棋譜 koyopro/kifu-lab の src/analysis から移植。変更は最小限にとどめる）
 *
 * KataGo のネットワーク（scripts/katago-to-onnx.py で変換した ONNX）を 1 局面ぶん評価する。
 *
 * onnxruntime そのものには依存せず、推論は呼び出し側から渡す関数（run）に任せる。
 * ブラウザでは Web Worker（katago.worker.ts）が onnxruntime-web を、テストは Node の
 * onnxruntime-web を渡す。
 *
 * 盤面を 8 通りに回転・反転して 1 バッチで評価し、平均を取る（KataGo 本体の
 * 「対称性の平均」と同じ考え方。1 回だけ評価するより死活の判断が安定する）。
 */
import {
  computeFeatures,
  NUM_GLOBAL_FEATURES,
  NUM_SPATIAL_FEATURES,
  type FeatureMove,
  type FeatureRequest,
} from './katagoFeatures.js'
import type { NetEvaluation } from './netEvaluation.js'

/** ネットワークの生の出力（すべて手番から見た値、scripts/katago-to-onnx.py の出力と同じ並び） */
export interface RawOutputs {
  /** [N, 3] 勝ち / 負け / 無勝負 の logit */
  value: Float32Array
  /** [N, 4 以上] scoreMean / scoreStdev / lead / … */
  score: Float32Array
  /** [N, 1, H, W] tanh 前の ownership */
  ownership: Float32Array
  /** score の 1 行の長さ */
  scoreStride: number
  /** [N, H*W] 各点に打つ logit（policy head のあるモデルで、頼まれたときだけ） */
  policy?: Float32Array
  /** [N] パスの logit */
  policyPass?: Float32Array
}

export type RunNetwork = (
  spatial: Float32Array,
  spatialDims: [number, number, number, number],
  global: Float32Array,
  globalDims: [number, number],
  withPolicy?: boolean,
) => Promise<RawOutputs>

/** 8 通りの対称変換（bit 1 = 上下反転, 2 = 左右反転, 4 = 転置）で (row, col) を移した先 */
export function symmetryIndex(sym: number, row: number, col: number, size: number): number {
  let r = row
  let c = col
  if (sym & 1) r = size - 1 - r
  if (sym & 2) c = size - 1 - c
  if (sym & 4) [r, c] = [c, r]
  return r * size + c
}

/**
 * 評価に渡す手順を整える。
 *
 * 日本ルールの KataGo は「パスが 2 回続く」と終局処理の段階（encore）に入り、入力の意味が変わる。
 * 棋譜の終わりのパス 2 回は「ここで終局」の記録にすぎないので、連続するパスの組は取り除いて
 * 通常の対局の続きとして評価する（パスは 2 つずつ消すので手番は変わらない）。
 */
export function normalizeMoves(moves: readonly FeatureMove[]): FeatureMove[] {
  const out: FeatureMove[] = []
  for (const m of moves) {
    const prev = out[out.length - 1]
    if (!m.point && prev && !prev.point) {
      out.pop()
      continue
    }
    out.push(m)
  }
  return out
}

/**
 * 局面を評価して黒から見た ownership・目数・勝率を返す。
 * withPolicy なら次の一手の確率（policy。対称変換ごとに softmax してから平均。KataGo 本体と同じ）も返す。
 */
export async function evaluatePosition(
  req: FeatureRequest,
  run: RunNetwork,
  symmetries = 8,
  withPolicy = false,
): Promise<NetEvaluation> {
  const n = req.size
  const area = n * n
  const f = computeFeatures({ ...req, moves: normalizeMoves(req.moves) })
  const batch = Math.max(1, Math.min(8, symmetries))

  const spatial = new Float32Array(batch * NUM_SPATIAL_FEATURES * area)
  const global = new Float32Array(batch * NUM_GLOBAL_FEATURES)
  for (let b = 0; b < batch; b++) {
    global.set(f.global, b * NUM_GLOBAL_FEATURES)
    for (let ch = 0; ch < NUM_SPATIAL_FEATURES; ch++) {
      const src = ch * area
      const dst = (b * NUM_SPATIAL_FEATURES + ch) * area
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          spatial[dst + symmetryIndex(b, r, c, n)] = f.spatial[src + r * n + c]
        }
      }
    }
  }

  const out = await run(spatial, [batch, NUM_SPATIAL_FEATURES, n, n], global, [batch, NUM_GLOBAL_FEATURES], withPolicy)
  if (withPolicy && (!out.policy || !out.policyPass)) throw new Error('このモデルには候補手（policy）の出力がありません')
  const policy = withPolicy ? new Float32Array(area + 1) : undefined

  // 手番から見た値を平均し、最後に黒から見た値へ直す
  const sign = f.nextPlayer // 黒番なら +1
  const ownership = new Float32Array(area)
  let win = 0
  let loss = 0
  let lead = 0
  for (let b = 0; b < batch; b++) {
    const v = out.value.subarray(b * 3, b * 3 + 3)
    const max = Math.max(v[0], v[1], v[2])
    const e = [Math.exp(v[0] - max), Math.exp(v[1] - max), Math.exp(v[2] - max)]
    const sum = e[0] + e[1] + e[2]
    // 日本ルール（単純コウ・地計算）では無勝負の確率もそのまま使う（nneval.cpp の後処理と同じ）
    const noResult = e[2] / sum
    win += e[0] / sum
    loss += e[1] / sum
    lead += out.score[b * out.scoreStride + 2] * 20 * (1 - noResult)
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        ownership[r * n + c] += Math.tanh(out.ownership[b * area + symmetryIndex(b, r, c, n)])
      }
    }
    if (policy && out.policy && out.policyPass) {
      const logits = out.policy.subarray(b * area, (b + 1) * area)
      const pass = out.policyPass[b]
      let pmax = pass
      for (let i = 0; i < area; i++) pmax = Math.max(pmax, logits[i])
      let psum = Math.exp(pass - pmax)
      for (let i = 0; i < area; i++) psum += Math.exp(logits[i] - pmax)
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          policy[r * n + c] += Math.exp(logits[symmetryIndex(b, r, c, n)] - pmax) / psum
        }
      }
      policy[area] += Math.exp(pass - pmax) / psum
    }
  }
  if (policy) for (let i = 0; i <= area; i++) policy[i] /= batch
  for (let i = 0; i < area; i++) ownership[i] = (ownership[i] / batch) * sign
  win /= batch
  loss /= batch
  lead /= batch

  return {
    size: n,
    ownership,
    blackLead: lead * sign,
    blackWinrate: sign > 0 ? win : loss,
    ...(policy ? { policy } : {}),
  }
}
