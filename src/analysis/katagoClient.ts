/**
 * （スマート棋譜 koyopro/kifu-lab の src/analysis から移植。変更は最小限にとどめる）
 *
 * 画面のスレッドから KataGo の Worker（katago.worker.ts）を呼ぶ窓口。
 *
 * Worker もモデルも、最初に形勢判断を頼まれたときに作る（アプリを開いただけではモデルと wasm の約 18MB を落とさない）。
 * モデルファイルは public/models/ に置き、PWA の Service Worker が一度落としたものを控える（vite.config.ts）。
 */
import type { FeatureRequest } from './katagoFeatures'
import type { NetEvaluation } from './netEvaluation'
import { KATAGO_MODEL } from './model'

export interface LoadProgress {
  loaded: number
  /** 不明なら 0 */
  total: number
}

type Pending = { resolve: (e: NetEvaluation) => void; reject: (err: Error) => void }

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, Pending>()
const progressListeners = new Set<(p: LoadProgress) => void>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./katago.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent) => {
    const msg = e.data
    if (msg.type === 'progress') {
      for (const f of progressListeners) f({ loaded: msg.loaded, total: msg.total })
      return
    }
    const p = pending.get(msg.id)
    if (!p) return
    pending.delete(msg.id)
    if (msg.type === 'result') p.resolve(msg.evaluation as NetEvaluation)
    else p.reject(new Error(msg.message ?? '形勢判断に失敗しました'))
  }
  worker.onerror = e => {
    // Worker 自体が起動できなかった（古いブラウザなど）。待っている依頼をすべて失敗にする
    for (const p of pending.values()) p.reject(new Error(e.message || '形勢判断を開始できませんでした'))
    pending.clear()
    worker?.terminate()
    worker = null
  }
  return worker
}

/** モデルの読み込みの進み具合を受け取る。戻り値で購読をやめる */
export function onModelProgress(f: (p: LoadProgress) => void): () => void {
  progressListeners.add(f)
  return () => progressListeners.delete(f)
}

/**
 * 局面を評価する（初回はモデルの読み込みも含む）。
 *
 * symmetries は盤を回転・反転して平均を取る通り数（1〜8）。計算時間はほぼこの数に比例する。
 * 形勢判断（1 局面の死活・地の判定）は精度を取って 8 通り、評価値グラフ（数百局面の目数だけ）は
 * 速さを取って 1 通りにしている。
 * policy なら次の一手の確率（NetEvaluation.policy）も返す（AI候補手）。
 */
export function evaluateWithKatago(request: FeatureRequest, symmetries = 8, policy = false): Promise<NetEvaluation> {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    getWorker().postMessage({ type: 'evaluate', id, request, modelUrl: `/${KATAGO_MODEL.path}`, symmetries, policy })
  })
}
