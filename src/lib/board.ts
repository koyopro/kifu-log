// 碁盤の状態と着手（取り・コウ）。棋譜の再生と解析の入力に使う。

import { coordToXY, type ParsedSgf } from './sgf'
import type { Color } from './types'

export const EMPTY = 0
export const BLACK = 1
export const WHITE = 2
export type Stone = 0 | 1 | 2

export const colorToStone = (c: Color): Stone => (c === 'B' ? BLACK : WHITE)

export class Board {
  readonly size: number
  readonly cells: Stone[]
  /** 直前の着手でコウになった点（打てない点） */
  koPoint = -1
  captures = { B: 0, W: 0 }

  constructor(size: number, cells?: Stone[]) {
    this.size = size
    this.cells = cells ? cells.slice() : new Array(size * size).fill(EMPTY)
  }

  clone(): Board {
    const b = new Board(this.size, this.cells)
    b.koPoint = this.koPoint
    b.captures = { ...this.captures }
    return b
  }

  idx(x: number, y: number) {
    return y * this.size + x
  }

  get(x: number, y: number): Stone {
    return this.cells[this.idx(x, y)]
  }

  neighbors(i: number): number[] {
    const s = this.size
    const x = i % s
    const y = (i - x) / s
    const out: number[] = []
    if (x > 0) out.push(i - 1)
    if (x < s - 1) out.push(i + 1)
    if (y > 0) out.push(i - s)
    if (y < s - 1) out.push(i + s)
    return out
  }

  /** 連と呼吸点 */
  group(i: number): { stones: number[]; liberties: Set<number> } {
    const color = this.cells[i]
    const stones: number[] = []
    const liberties = new Set<number>()
    const seen = new Set<number>([i])
    const stack = [i]
    while (stack.length) {
      const p = stack.pop()!
      stones.push(p)
      for (const q of this.neighbors(p)) {
        const c = this.cells[q]
        if (c === EMPTY) liberties.add(q)
        else if (c === color && !seen.has(q)) {
          seen.add(q)
          stack.push(q)
        }
      }
    }
    return { stones, liberties }
  }

  place(x: number, y: number, stone: Stone) {
    this.cells[this.idx(x, y)] = stone
  }

  /** 着手。合法でなければ false を返し盤は変えない（自殺手は不可） */
  play(color: Color, x: number, y: number): boolean {
    const i = this.idx(x, y)
    if (this.cells[i] !== EMPTY || i === this.koPoint) return false
    const me = colorToStone(color)
    const opp = me === BLACK ? WHITE : BLACK
    this.cells[i] = me
    let captured: number[] = []
    for (const q of this.neighbors(i)) {
      if (this.cells[q] === opp) {
        const g = this.group(q)
        if (g.liberties.size === 0) captured = captured.concat(g.stones)
      }
    }
    const uniq = [...new Set(captured)]
    for (const q of uniq) this.cells[q] = EMPTY
    const mine = this.group(i)
    if (mine.liberties.size === 0) {
      // 自殺手
      this.cells[i] = EMPTY
      for (const q of uniq) this.cells[q] = opp
      return false
    }
    this.captures[color] += uniq.length
    this.koPoint = uniq.length === 1 && mine.stones.length === 1 && mine.liberties.size === 1 ? uniq[0] : -1
    return true
  }

  pass() {
    this.koPoint = -1
  }
}

/** 初期配置（置石など）を置いた盤 */
export function initialBoard(p: ParsedSgf): Board {
  const b = new Board(p.size)
  for (const c of p.setupBlack) {
    const xy = coordToXY(c)
    if (xy) b.place(xy[0], xy[1], BLACK)
  }
  for (const c of p.setupWhite) {
    const xy = coordToXY(c)
    if (xy) b.place(xy[0], xy[1], WHITE)
  }
  return b
}

/** n手目まで進めた盤（n=0 は初期配置） */
export function boardAt(p: ParsedSgf, n: number): Board {
  const b = initialBoard(p)
  for (let k = 0; k < Math.min(n, p.moves.length); k++) {
    const m = p.moves[k]
    const xy = coordToXY(m.coord)
    if (!xy || xy[0] >= p.size || xy[1] >= p.size) b.pass()
    else b.play(m.color, xy[0], xy[1])
  }
  return b
}
