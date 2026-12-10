// （スマート棋譜 koyopro/kifu-lab の src/analysis から移植）
/// <reference lib="webworker" />
/**
 * KataGo のネットワークを動かす Web Worker。
 *
 * onnxruntime-web（WebAssembly）で推論する。数百 ms かかる計算なので画面のスレッドから外す。
 * モデルは最初に頼まれたときに 1 回だけ読み込み、以後は使い回す。
 *
 * メッセージ（katagoClient.ts が送る）:
 *   → { type: 'evaluate', id, request, modelUrl, symmetries, policy }   symmetries は対称変換の数（1〜8）。
 *       policy なら次の一手の確率（候補手）も返す
 *   ← { type: 'progress', loaded, total }   モデルと wasm の読み込みの進み具合（バイト。2 つの合計）
 *   ← { type: 'result', id, evaluation }
 *   ← { type: 'error', id, message }
 */
import * as ort from 'onnxruntime-web/wasm'
// onnxruntime-web は package.json の exports で wasm を公開していないので、別名で直接指す（vite.config.ts）
import wasmUrl from '@ort-dist/ort-wasm-simd-threaded.wasm?url'
// wasm を動かす JS（emscripten の glue）も別ファイルのまま配る。
// マルチスレッドのとき onnxruntime はこの glue 自身の URL で補助の Worker（em-pthread）を立てる。
// glue がこの Worker と同じファイルに束ねられていると、補助の Worker でもこのファイルが動いて
// self.onmessage を上書きしてしまい、スレッドが立ち上がらず読み込みが終わらなくなる（本番ビルドだけで起きる）
import glueUrl from '@ort-dist/ort-wasm-simd-threaded.mjs?url'
import { evaluatePosition, type RunNetwork } from './katagoInference'
import type { FeatureRequest } from './katagoFeatures'

declare const self: DedicatedWorkerGlobalScope
/**
 * モデルと wasm の大きさ（展開後のバイト数。vite.config.ts がビルドのときにファイルから測って埋め込む）。
 * 配信は圧縮されることがあり、Content-Length（圧縮後）と読んだバイト数（展開後）が食い違うので、
 * 進み具合の分母にはこちらを使う
 */
declare const __KATAGO_ASSET_SIZES__: { model: number; wasm: number }

ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: glueUrl }
// マルチスレッドは cross-origin isolation（COOP / COEP。vercel.json で全ページに付けている）が要る。
// 他所の iframe に入れられたときは親が isolation を掛けていないので crossOriginIsolated にならず、1 スレッドで動かす
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1

export type WorkerRequest = {
  type: 'evaluate'
  id: number
  request: FeatureRequest
  modelUrl: string
  symmetries: number
  policy?: boolean
}

/** 形勢判断・評価値グラフに要る出力（policy は候補手を頼まれたときだけ計算させる） */
const VALUE_OUTPUTS = ['value', 'score', 'ownership']
const POLICY_OUTPUTS = [...VALUE_OUTPUTS, 'policy', 'policy_pass']

let session: Promise<ort.InferenceSession> | null = null

/** url を読み、読んだバイト数を onProgress で知らせる */
async function fetchBytes(url: string, onProgress: (loaded: number) => void): Promise<Uint8Array> {
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`AI を読み込めませんでした（${res.status}）`)
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    loaded += value.length
    onProgress(loaded)
  }
  const bytes = new Uint8Array(loaded)
  let offset = 0
  for (const p of parts) {
    bytes.set(p, offset)
    offset += p.length
  }
  return bytes
}

/**
 * モデル（約 6MB）と onnxruntime の wasm（約 12MB）を**同時に**落としてからセッションを作る。
 * 以前はモデルを落とし終えてから onnxruntime が wasm を取りに行っていたので、待ち時間が足し算になっていた。
 * 自分で落とした wasm は wasmBinary で渡す（onnxruntime がもう一度取りに行かないように）。
 */
function getSession(modelUrl: string): Promise<ort.InferenceSession> {
  if (!session) {
    const loaded = { model: 0, wasm: 0 }
    const total = __KATAGO_ASSET_SIZES__.model + __KATAGO_ASSET_SIZES__.wasm
    const report = () => {
      // 展開後の大きさが分母なので、読み終えるまで total を超えない（念のため丸める）
      self.postMessage({ type: 'progress', loaded: Math.min(total, loaded.model + loaded.wasm), total })
    }
    session = Promise.all([
      fetchBytes(modelUrl, n => { loaded.model = n; report() }),
      fetchBytes(wasmUrl, n => { loaded.wasm = n; report() }),
    ]).then(([model, wasm]) => {
      ort.env.wasm.wasmBinary = wasm
      return ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
    })
    // 失敗したら次の依頼でやり直せるようにする（圏外から復帰したときなど）
    session.catch(() => {
      session = null
    })
  }
  return session
}

/** policy [N, C, H*W] / policy_pass [N, C] から、手番の次の一手（チャンネル 0）だけを取り出す */
function policyOutputs(policy: ort.Tensor, pass: ort.Tensor) {
  const [n, c, hw] = policy.dims.map(Number)
  const pc = Number(pass.dims[1])
  const src = policy.data as Float32Array
  const srcPass = pass.data as Float32Array
  const out = new Float32Array(n * hw)
  const outPass = new Float32Array(n)
  for (let b = 0; b < n; b++) {
    out.set(src.subarray(b * c * hw, b * c * hw + hw), b * hw)
    outPass[b] = srcPass[b * pc]
  }
  return { policy: out, policyPass: outPass }
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data
  if (msg.type !== 'evaluate') return
  try {
    const s = await getSession(msg.modelUrl)
    const run: RunNetwork = async (spatial, spatialDims, global, globalDims, withPolicy) => {
      if (withPolicy && !s.outputNames.includes('policy')) throw new Error('このモデルには候補手（policy）の出力がありません')
      const out = await s.run({
        spatial: new ort.Tensor('float32', spatial, spatialDims),
        global: new ort.Tensor('float32', global, globalDims),
      }, withPolicy ? POLICY_OUTPUTS : VALUE_OUTPUTS)
      const score = out.score
      return {
        value: out.value.data as Float32Array,
        score: score.data as Float32Array,
        ownership: out.ownership.data as Float32Array,
        scoreStride: Number(score.dims[1]),
        ...(withPolicy ? policyOutputs(out.policy, out.policy_pass) : {}),
      }
    }
    const evaluation = await evaluatePosition(msg.request, run, msg.symmetries, msg.policy)
    const transfer: Transferable[] = [evaluation.ownership.buffer]
    if (evaluation.policy) transfer.push(evaluation.policy.buffer)
    self.postMessage({ type: 'result', id: msg.id, evaluation }, transfer)
  } catch (err) {
    self.postMessage({ type: 'error', id: msg.id, message: err instanceof Error ? err.message : String(err) })
  }
}
