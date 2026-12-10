// ブラウザ解析の順番待ちと進み具合（画面をまたいで 1 つだけ動かす）

import { reactive } from 'vue'
import { evaluateWithKatago, onModelProgress } from '../analysis/katagoClient'
import { analyzeInBrowser, canAnalyze } from '../lib/browserAnalysis'
import { db, putAnalyses } from '../lib/db'

export const analyzer = reactive({
  queue: [] as string[],
  running: false,
  currentId: null as string | null,
  move: 0,
  moves: 0,
  done: 0,
  total: 0,
  model: { loaded: 0, total: 0 },
  error: '',
})

let stopRequested = false
onModelProgress((p) => {
  analyzer.model.loaded = p.loaded
  analyzer.model.total = p.total
})

export function enqueue(ids: string[]) {
  const set = new Set(analyzer.queue)
  for (const id of ids) if (!set.has(id) && id !== analyzer.currentId) analyzer.queue.push(id)
  analyzer.total = analyzer.done + analyzer.queue.length + (analyzer.running ? 1 : 0)
  if (!analyzer.running) void run()
}

export function stop() {
  stopRequested = true
  analyzer.queue = []
}

async function run() {
  analyzer.running = true
  analyzer.error = ''
  stopRequested = false
  try {
    while (analyzer.queue.length && !stopRequested) {
      const id = analyzer.queue.shift()!
      analyzer.currentId = id
      analyzer.move = 0
      const g = await db.games.get(id)
      if (g && canAnalyze(g)) {
        const a = await analyzeInBrowser(
          g,
          (req, sym, policy) => evaluateWithKatago(req, sym, policy),
          (d, t) => {
            analyzer.move = d
            analyzer.moves = t
          },
          () => stopRequested,
        )
        if (a) await putAnalyses([a])
      }
      analyzer.done++
    }
  } catch (e) {
    analyzer.error = e instanceof Error ? e.message : String(e)
  } finally {
    analyzer.running = false
    analyzer.currentId = null
    if (!analyzer.queue.length) {
      analyzer.done = 0
      analyzer.total = 0
    }
  }
}
