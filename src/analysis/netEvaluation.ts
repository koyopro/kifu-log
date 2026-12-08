/** ネットワーク 1 回ぶんの評価（黒から見た値）。スマート棋譜の scoreEstimate.ts から型だけを移したもの */
export interface NetEvaluation {
  size: number
  /** 行 → 列の並び。+1 = 黒の地（黒石が生きている）, -1 = 白 */
  ownership: Float32Array
  /** 黒の目数の優勢（KataGo の lead。白が勝っていれば負） */
  blackLead: number
  /** 黒の勝率（0〜1） */
  blackWinrate: number
}
