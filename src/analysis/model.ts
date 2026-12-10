/**
 * （スマート棋譜 koyopro/kifu-lab の src/analysis から移植。変更は最小限にとどめる）
 *
 * 同梱している KataGo のネットワーク（scripts/katago-to-onnx.py --fp16-weights で変換したもの）。
 *
 * 画面（katagoClient.ts が URL で取りに行く）とサーバー（api/_lib/scoreEstimate.ts が
 * ファイルとして読む）の両方から使うので、場所はここ 1 か所で決める。
 * ファイル名に版を含めるのは、Service Worker の CacheFirst が古いモデルを出し続けないようにするため。
 */
export const KATAGO_MODEL = {
  /** public/ の下のパス（= 配信する URL のパス） */
  path: 'models/katago-b10c128-policy-fp16.onnx',
  name: 'KataGo b10c128（kata1-b10c128-s1141046784-d204142634）',
} as const
