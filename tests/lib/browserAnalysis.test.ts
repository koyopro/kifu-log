/**
 * ブラウザ解析（軽量評価）を Node の onnxruntime-web で動かして確かめる。
 * KataGo 同士の対局（黒の大勝）を評価し、損失が小さく、推定棋力が高段になることを見る。
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as ort from 'onnxruntime-web/wasm'
import { evaluatePosition, type RunNetwork } from '../../src/analysis/katagoInference'
import { analyzeInBrowser, featureRequests } from '../../src/lib/browserAnalysis'
import { importSgfText } from '../../src/lib/importSgf'
import { parseSgf } from '../../src/lib/sgf'
import { gameSkill } from '../../src/lib/skill'

const sgf = readFileSync(resolve(import.meta.dirname, '../fixtures/selfplay-19x19-B+48.5.sgf'), 'utf8')

describe('featureRequests', () => {
  it('局面ごとの手番と手順', () => {
    const p = parseSgf(sgf)
    const reqs = featureRequests(p, 6.5)
    expect(reqs).toHaveLength(p.moves.length + 1)
    expect(reqs[0].nextPlayer).toBe(1)
    expect(reqs[1].nextPlayer).toBe(-1)
    expect(reqs[1].moves[0].point).toEqual({ col: 15, row: 3 }) // pd = Q16
  })
})

describe('ネットワークで解析', () => {
  let run: RunNetwork
  beforeAll(async () => {
    ort.env.wasm.numThreads = 1
    const session = await ort.InferenceSession.create(readFileSync(resolve(import.meta.dirname, '../../public/models/katago-b10c128-fp16.onnx')))
    run = async (spatial, spatialDims, global, globalDims) => {
      const out = await session.run({
        spatial: new ort.Tensor('float32', spatial, spatialDims),
        global: new ort.Tensor('float32', global, globalDims),
      })
      return {
        value: out.value.data as Float32Array,
        score: out.score.data as Float32Array,
        ownership: out.ownership.data as Float32Array,
        scoreStride: Number(out.score.dims[1]),
      }
    }
  }, 60_000)

  it('AI同士の碁は損失が小さく高段と推定される', async () => {
    const [r] = importSgfText(sgf, { source: 'other', myNames: [], fallbackColor: 'B' })
    if (!r.ok) throw new Error(r.reason)
    const t0 = Date.now()
    const a = await analyzeInBrowser(r.game, (req, sym) => evaluatePosition(req, run, sym))
    const ms = Date.now() - t0
    const s = gameSkill(a!)
    console.log(`${r.game.moveCount}手 ${ms}ms 平均損失 ${s.all.avgLoss.toFixed(2)} 推定 ${s.all.est} 悪手 ${s.all.blunders}`)
    expect(a!.moves.length).toBeGreaterThan(50)
    expect(a!.moves.every((m) => m.top3 === null)).toBe(true)
    expect(s.all.avgLoss).toBeLessThan(1.0)
    expect(s.all.est!).toBeGreaterThan(2)
  }, 300_000)
})
