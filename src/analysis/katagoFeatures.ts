/**
 * （スマート棋譜 koyopro/kifu-lab の src/analysis から移植。変更は最小限にとどめる）
 *
 * KataGo のネットワーク（モデル version 8〜10）に入れる入力特徴量を作る。
 *
 * KataGo 本体の NNInputs::fillRowV7（cpp/neuralnet/nninputs.cpp）を、
 * **日本ルール・通常の対局フェーズ（encore 0）** に限って移植したもの。
 *   - 日本ルール = 地計算・単純コウ・セキの地は数えない・自殺手禁止
 *   - 地計算のルールでは、対局中は「現在の地」の特徴量（18〜21）を使わない
 *   - 単純コウなので超コウの禁止点は無く、コウ立ての禁止点は直前のコウ取りだけ
 *
 * シチョウの特徴量（14〜17）も Board::searchIsLadderCaptured の探索を移植している。
 * 探索の打ち切り条件（深さ・ノード数）も本体に合わせてあるので、同じ局面からは同じ答えが出る。
 *
 * 盤面の並びは KataGo と同じ NCHW（チャンネル → 行 → 列。pos = row * size + col）。
 * Vue にも盤面レイヤの状態にも依存しない純粋な計算（Web Worker からもテストからも呼ぶ）。
 */

export const NUM_SPATIAL_FEATURES = 22
export const NUM_GLOBAL_FEATURES = 19

/** 1 = 黒, -1 = 白, 0 = 空点（src/goban/goRules.ts の Board と同じ） */
export type Color = 1 | -1 | 0

export interface FeatureMove {
  color: 1 | -1
  /** パスのときは null */
  point: { col: number; row: number } | null
}

export interface FeatureRequest {
  size: number
  /** 初期配置（置石や途中局面）。行 → 列の 2 次元配列 */
  setup: readonly (readonly number[])[]
  /** 初期配置からの着手（古い順） */
  moves: readonly FeatureMove[]
  /** 次に打つ側 */
  nextPlayer: 1 | -1
  /** コミ（白から見た値） */
  komi: number
}

export interface Features {
  size: number
  /** [22, size, size] */
  spatial: Float32Array
  /** [19] */
  global: Float32Array
  /** 着手をすべて打った後の局面 */
  board: Int8Array
  nextPlayer: 1 | -1
}

const NO_LOC = -1

/**
 * 盤面と直前のコウの禁止点。着手は新しい局面を返す（コピーしても 361 バイトなので軽い）。
 * シチョウの探索も同じものを使う。
 */
export class GoPosition {
  readonly size: number
  readonly cells: Int8Array
  /** 次の手番が打てないコウの点（無ければ -1） */
  koLoc: number

  constructor(size: number, cells?: Int8Array, koLoc = NO_LOC) {
    this.size = size
    this.cells = cells ?? new Int8Array(size * size)
    this.koLoc = koLoc
  }

  static fromRows(size: number, rows: readonly (readonly number[])[]): GoPosition {
    const p = new GoPosition(size)
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const v = rows[r]?.[c] ?? 0
        p.cells[r * size + c] = v > 0 ? 1 : v < 0 ? -1 : 0
      }
    }
    return p
  }

  clone(): GoPosition {
    return new GoPosition(this.size, this.cells.slice(), this.koLoc)
  }

  neighbors(loc: number): number[] {
    const n = this.size
    const r = (loc / n) | 0
    const c = loc - r * n
    const out: number[] = []
    if (r > 0) out.push(loc - n)
    if (r < n - 1) out.push(loc + n)
    if (c > 0) out.push(loc - 1)
    if (c < n - 1) out.push(loc + 1)
    return out
  }

  /** loc を含む連の石（loc が空点なら空配列） */
  chain(loc: number): number[] {
    const color = this.cells[loc]
    if (!color) return []
    const seen = new Uint8Array(this.cells.length)
    const stack = [loc]
    const out: number[] = []
    seen[loc] = 1
    while (stack.length) {
      const p = stack.pop()!
      out.push(p)
      for (const q of this.neighbors(p)) {
        if (!seen[q] && this.cells[q] === color) {
          seen[q] = 1
          stack.push(q)
        }
      }
    }
    return out
  }

  /** 連のダメ（重複なし。見つけた順） */
  liberties(loc: number): number[] {
    const seen = new Uint8Array(this.cells.length)
    const out: number[] = []
    for (const p of this.chain(loc)) {
      for (const q of this.neighbors(p)) {
        if (this.cells[q] === 0 && !seen[q]) {
          seen[q] = 1
          out.push(q)
        }
      }
    }
    return out
  }

  numLiberties(loc: number): number {
    return this.liberties(loc).length
  }

  /** 自殺手は禁止（KataGo の日本ルール = multiStoneSuicideLegal false と同じ） */
  isLegal(loc: number, pla: 1 | -1): boolean {
    if (loc < 0 || loc >= this.cells.length) return false
    if (this.cells[loc] !== 0) return false
    if (loc === this.koLoc) return false
    for (const q of this.neighbors(loc)) {
      if (this.cells[q] === 0) return true
    }
    // 空点が無くても、取れる石があるか、ダメが 2 つ以上ある味方に繋がれば打てる
    for (const q of this.neighbors(loc)) {
      const v = this.cells[q]
      if (v === -pla && this.numLiberties(q) === 1) return true
      if (v === pla && this.numLiberties(q) >= 2) return true
    }
    return false
  }

  /** 着手した新しい局面（合法かどうかは呼び出し側で確かめる） */
  play(loc: number, pla: 1 | -1): GoPosition {
    const next = this.clone()
    next.cells[loc] = pla
    let captured = 0
    let possibleKo = NO_LOC
    for (const q of next.neighbors(loc)) {
      if (next.cells[q] === -pla && next.numLiberties(q) === 0) {
        for (const s of next.chain(q)) {
          next.cells[s] = 0
          captured++
        }
        possibleKo = q
      }
    }
    // 1 子だけ取って、打った石が 1 子でダメ 1 つ = 取り返しはコウ（Board::playMoveAssumeLegal と同じ条件）
    next.koLoc =
      captured === 1 && next.chain(loc).length === 1 && next.numLiberties(loc) === 1 ? possibleKo : NO_LOC
    return next
  }

  pass(): GoPosition {
    return new GoPosition(this.size, this.cells.slice(), NO_LOC)
  }
}

// ── シチョウ ────────────────────────────────────────────────

const MAX_LADDER_SEARCH_NODE_BUDGET = 25000

/** 連 loc が取られそうなアタリの相手の石を取る手（＝ダメを増やす取り） */
function libertyGainingCaptures(pos: GoPosition, loc: number): number[] {
  const opp = -pos.cells[loc]
  const out: number[] = []
  const checked = new Set<number>()
  for (const p of pos.chain(loc)) {
    for (const q of pos.neighbors(p)) {
      if (pos.cells[q] !== opp) continue
      const ch = pos.chain(q)
      const head = Math.min(...ch)
      if (checked.has(head)) continue
      checked.add(head)
      const libs = pos.liberties(q)
      if (libs.length === 1 && !out.includes(libs[0])) out.push(libs[0])
    }
  }
  return out
}

function immediateLiberties(pos: GoPosition, loc: number): number {
  return pos.neighbors(loc).filter(q => pos.cells[q] === 0).length
}

/** pla が loc に打つと、相手の 1 子を取るコウになるか（Board::wouldBeKoCapture） */
function wouldBeKoCapture(pos: GoPosition, loc: number, pla: 1 | -1): boolean {
  if (pos.cells[loc] !== 0) return false
  let capturable = NO_LOC
  for (const q of pos.neighbors(loc)) {
    if (pos.cells[q] !== -pla) return false
    if (pos.numLiberties(q) === 1) {
      if (capturable !== NO_LOC) return false
      capturable = q
    }
  }
  return capturable !== NO_LOC && pos.chain(capturable).length === 1
}

/** pla が loc に打った後の連のダメの数（max で打ち切り。Board::getNumLibertiesAfterPlay） */
function libertiesAfterPlay(pos: GoPosition, loc: number, pla: 1 | -1, max: number): number {
  return Math.min(max, pos.play(loc, pla).numLiberties(loc))
}

/**
 * loc の連がシチョウで取られるか（Board::searchIsLadderCaptured）。
 * 結果は手の順序に依存しないので、本体の手の並べ替え（枝刈りの高速化）は省いている。
 */
export function isLadderCaptured(root: GoPosition, loc: number, defenderFirst: boolean): boolean {
  const pla = root.cells[loc]
  if (pla !== 1 && pla !== -1) return false
  const rootLibs = root.numLiberties(loc)
  if (rootLibs > 2 || (defenderFirst && rootLibs > 1)) return false
  const opp = -pla as 1 | -1

  const start = root.clone()
  // 守る側の最初の手番では、コウは守る側に有利と見なす
  if (defenderFirst) start.koLoc = NO_LOC

  const stackSize = ((root.size * root.size * 3) / 2 + 1) | 0
  let nodes = 0
  let outOfBudget = false

  const search = (pos: GoPosition, depth: number): boolean => {
    if (outOfBudget) return false
    if (depth >= stackSize - 1) return true
    const isDefender = defenderFirst ? depth % 2 === 0 : depth % 2 === 1
    const libs = pos.numLiberties(loc)
    if (!isDefender && libs <= 1) return true
    if (!isDefender && libs >= 3) return false
    if (isDefender && libs >= 2) return false
    if (isDefender && pos.koLoc !== NO_LOC) return false

    const moves = isDefender
      ? [...libertyGainingCaptures(pos, loc), ...pos.liberties(loc)]
      : pos.liberties(loc)
    // 攻める側: 守る側のダメが 2 つとも両コウの取り番なら取れたと見なす（本体と同じ打ち切り）
    if (!isDefender && moves.length === 2) {
      const [m0, m1] = moves
      if (
        immediateLiberties(pos, m0) === 0 &&
        immediateLiberties(pos, m1) === 0 &&
        wouldBeKoCapture(pos, m0, opp) &&
        wouldBeKoCapture(pos, m1, opp) &&
        libertiesAfterPlay(pos, m0, pla, 3) <= 2 &&
        libertiesAfterPlay(pos, m1, pla, 3) <= 2 &&
        !libertyGainingCaptures(pos, loc).length
      ) {
        return true
      }
    }
    const mover = (isDefender ? pla : opp) as 1 | -1
    for (const m of moves) {
      if (!pos.isLegal(m, mover)) continue
      if (nodes >= MAX_LADDER_SEARCH_NODE_BUDGET) {
        outOfBudget = true
        return false
      }
      nodes++
      const r = search(pos.play(m, mover), depth + 1)
      if (outOfBudget) return false
      if (isDefender && !r) return false
      if (!isDefender && r) return true
    }
    // 打つ手が尽きた: 守る側なら取られる、攻める側なら取れない
    return isDefender
  }

  const result = search(start, 0)
  return outOfBudget ? false : result
}

/** ダメ 2 つの連に攻める側から打って取れるか。取れるならその手を返す（searchIsLadderCapturedAttackerFirst2Libs） */
export function ladderWorkingMoves(pos: GoPosition, loc: number): number[] | null {
  const pla = pos.cells[loc]
  if (pla !== 1 && pla !== -1) return null
  const libs = pos.liberties(loc)
  if (libs.length !== 2) return null
  const opp = -pla as 1 | -1
  const working: number[] = []
  for (const m of libs) {
    if (!pos.isLegal(m, opp)) continue
    if (isLadderCaptured(pos.play(m, opp), loc, true)) working.push(m)
  }
  return working.length ? working : null
}

/** シチョウで取られる石ごとに f を呼ぶ（iterLadders）。workingMoves はダメ 2 つの連のときだけ入る */
function iterLadders(pos: GoPosition, f: (loc: number, workingMoves: number[]) => void) {
  const solved = new Map<number, number[] | null>()
  const headOf = new Int32Array(pos.cells.length).fill(-1)
  for (let loc = 0; loc < pos.cells.length; loc++) {
    if (!pos.cells[loc]) continue
    if (headOf[loc] < 0) {
      const ch = pos.chain(loc)
      const head = Math.min(...ch)
      for (const s of ch) headOf[s] = head
    }
    const libs = pos.numLiberties(loc)
    if (libs !== 1 && libs !== 2) continue
    const head = headOf[loc]
    if (solved.has(head)) {
      if (solved.get(head)) f(loc, [])
      continue
    }
    let working: number[] | null
    if (libs === 1) {
      working = isLadderCaptured(pos, loc, true) ? [] : null
    } else {
      working = ladderWorkingMoves(pos, loc)
    }
    solved.set(head, working)
    if (working) f(loc, working)
  }
}

// ── 特徴量 ──────────────────────────────────────────────────

/** 初期配置から手順を打った局面の列（[0] = 初期配置）。打てない手は飛ばす */
function replay(req: FeatureRequest): { boards: GoPosition[]; played: FeatureMove[] } {
  const n = req.size
  let pos = GoPosition.fromRows(n, req.setup)
  const boards = [pos]
  const played: FeatureMove[] = []
  for (const m of req.moves) {
    if (m.point) {
      const loc = m.point.row * n + m.point.col
      if (!pos.isLegal(loc, m.color)) continue
      pos = pos.play(loc, m.color)
    } else {
      pos = pos.pass()
    }
    boards.push(pos)
    played.push(m)
  }
  return { boards, played }
}

export function computeFeatures(req: FeatureRequest): Features {
  const n = req.size
  const area = n * n
  const spatial = new Float32Array(NUM_SPATIAL_FEATURES * area)
  const global = new Float32Array(NUM_GLOBAL_FEATURES)
  const set = (feature: number, loc: number) => {
    spatial[feature * area + loc] = 1
  }

  const { boards, played } = replay(req)
  const board = boards[boards.length - 1]
  const pla = req.nextPlayer
  const opp = -pla as 1 | -1

  // 0: 盤上 / 1, 2: 手番・相手の石 / 3, 4, 5: ダメ 1, 2, 3 の連
  const libCount = new Int8Array(area)
  for (let loc = 0; loc < area; loc++) {
    set(0, loc)
    const v = board.cells[loc]
    if (!v) continue
    set(v === pla ? 1 : 2, loc)
    if (!libCount[loc]) {
      const libs = Math.min(board.numLiberties(loc), 4)
      for (const s of board.chain(loc)) libCount[s] = libs
    }
    if (libCount[loc] === 1) set(3, loc)
    else if (libCount[loc] === 2) set(4, loc)
    else if (libCount[loc] === 3) set(5, loc)
  }

  // 6: コウで打てない点（単純コウなので直前のコウ取りだけ）
  if (board.koLoc !== NO_LOC) set(6, board.koLoc)

  // 9〜13: 直前 5 手（手番が交互に並んでいる分だけ）。パスは global 0〜4
  let historyIncluded = 0
  const len = played.length
  for (let i = 1; i <= 5 && i <= len; i++) {
    const m = played[len - i]
    const expected = i % 2 === 1 ? opp : pla
    if (m.color !== expected) break
    historyIncluded = i
    if (m.point) set(8 + i, m.point.row * n + m.point.col)
    else global[i - 1] = 1
  }

  // 14〜17: シチョウ
  iterLadders(board, (loc, working) => {
    set(14, loc)
    if (board.cells[loc] === opp && board.numLiberties(loc) > 1) {
      for (const w of working) set(17, w)
    }
  })
  const prevBoard = historyIncluded < 1 ? board : boards[boards.length - 2]
  iterLadders(prevBoard, loc => set(15, loc))
  const prevPrevBoard = historyIncluded < 2 ? prevBoard : boards[boards.length - 3]
  iterLadders(prevPrevBoard, loc => set(16, loc))

  // 18〜21: 地計算のルールでは対局中は使わない

  // global
  // 地計算では、着手 1 手ごとに 1 目をコミ側で打ち消す（面積計算と同じ尺度に揃える。
  // BoardHistory の whiteBonusScore）。初期配置の石も同じ扱い（BoardHistory::clear）
  let whiteBonus = 0
  const setupBoard = boards[0]
  for (let loc = 0; loc < area; loc++) whiteBonus += setupBoard.cells[loc]
  for (const m of played) if (m.point) whiteBonus += m.color
  const whiteKomi = req.komi + whiteBonus
  let selfKomi = pla === -1 ? whiteKomi : -whiteKomi
  const clip = area + 20 // NNPos::KOMI_CLIP_RADIUS
  selfKomi = Math.max(-clip, Math.min(clip, selfKomi))
  global[5] = selfKomi / 20
  // 6, 7: 単純コウ = 0 / 8: 自殺手禁止 = 0
  global[9] = 1 // 地計算
  global[10] = 1 // セキの地は数えない
  // 12, 13: encore 0 / 15〜17: 置碁の補正・ボタン碁は使わない
  // 14: 次にパスすると対局が終わる（直前の手がパス）
  const last = played[len - 1]
  if (last && !last.point && last.color === opp) global[14] = 1
  // 18: コミの偶奇の補正は地計算の対局中は 0

  return { size: n, spatial, global, board: board.cells, nextPlayer: pla }
}
