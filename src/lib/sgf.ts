// SGFの最小限のパーサ。本譜（各分岐の最初の変化）だけを読む。

import type { Color } from './types'

export type SgfProps = Record<string, string[]>

export interface SgfMove {
  color: Color
  /** "pd" 形式。パスは "" */
  coord: string
}

export interface ParsedSgf {
  root: SgfProps
  moves: SgfMove[]
  size: number
  setupBlack: string[]
  setupWhite: string[]
}

/** SGFテキストを解析する。複数の対局を含むファイルは対局ごとに返す */
export function parseSgfCollection(text: string): ParsedSgf[] {
  const out: ParsedSgf[] = []
  let i = 0
  const n = text.length

  const skipWs = () => {
    while (i < n && /\s/.test(text[i])) i++
  }

  function readValue(): string {
    // text[i] === '['
    i++
    let v = ''
    while (i < n && text[i] !== ']') {
      if (text[i] === '\\') {
        i++
        if (i < n) {
          // 改行のエスケープは継続行
          if (text[i] === '\n' || text[i] === '\r') {
            if (text[i] === '\r' && text[i + 1] === '\n') i++
            i++
            continue
          }
          v += text[i]
        }
        i++
        continue
      }
      v += text[i]
      i++
    }
    i++ // ']'
    return v
  }

  function readNode(): SgfProps {
    // text[i] === ';'
    i++
    const props: SgfProps = {}
    for (;;) {
      skipWs()
      const start = i
      while (i < n && /[A-Za-z]/.test(text[i])) i++
      if (i === start) break
      // 小文字は古い形式 (e.g. "AddBlack")。大文字だけを残す
      const ident = text.slice(start, i).replace(/[a-z]/g, '')
      skipWs()
      const values: string[] = []
      while (i < n && text[i] === '[') {
        values.push(readValue())
        skipWs()
      }
      if (ident) props[ident] = (props[ident] ?? []).concat(values)
    }
    return props
  }

  /** '(' から対応する ')' まで読み、本譜のノード列を返す */
  function readTree(): SgfProps[] {
    i++ // '('
    const nodes: SgfProps[] = []
    let tookFirstChild = false
    for (;;) {
      skipWs()
      if (i >= n) break
      const c = text[i]
      if (c === ';') {
        nodes.push(readNode())
      } else if (c === '(') {
        const child = readTree()
        if (!tookFirstChild) {
          nodes.push(...child)
          tookFirstChild = true
        }
      } else if (c === ')') {
        i++
        break
      } else {
        i++
      }
    }
    return nodes
  }

  for (;;) {
    while (i < n && text[i] !== '(') i++
    if (i >= n) break
    const nodes = readTree()
    if (nodes.length === 0) continue
    const root = nodes[0]
    const size = parseInt(root.SZ?.[0] ?? '19', 10) || 19
    const moves: SgfMove[] = []
    for (const node of nodes) {
      if (node.B) moves.push({ color: 'B', coord: normalizeCoord(node.B[0], size) })
      else if (node.W) moves.push({ color: 'W', coord: normalizeCoord(node.W[0], size) })
    }
    out.push({
      root,
      moves,
      size,
      setupBlack: root.AB ?? [],
      setupWhite: root.AW ?? [],
    })
  }
  return out
}

export function parseSgf(text: string): ParsedSgf {
  const all = parseSgfCollection(text)
  if (all.length === 0) throw new Error('SGFとして読めませんでした')
  return all[0]
}

function normalizeCoord(v: string | undefined, size: number): string {
  if (!v) return ''
  // 古い形式で19路の "tt" はパス
  if (v === 'tt' && size <= 19) return ''
  return v
}

/** "pd" → [x, y]（0始まり）。パスは null */
export function coordToXY(coord: string): [number, number] | null {
  if (!coord || coord.length < 2) return null
  return [coord.charCodeAt(0) - 97, coord.charCodeAt(1) - 97]
}

export function xyToCoord(x: number, y: number): string {
  return String.fromCharCode(97 + x) + String.fromCharCode(97 + y)
}

/** GTP形式 "Q16" → SGF形式 "pd"。パスは "" */
export function gtpToCoord(gtp: string, size: number): string {
  const g = gtp.trim().toUpperCase()
  if (!g || g === 'PASS') return ''
  const letters = 'ABCDEFGHJKLMNOPQRSTUVWXYZ'
  const x = letters.indexOf(g[0])
  const row = parseInt(g.slice(1), 10)
  if (x < 0 || !row) return ''
  return xyToCoord(x, size - row)
}

export function coordToGtp(coord: string, size: number): string {
  const xy = coordToXY(coord)
  if (!xy) return 'pass'
  const letters = 'ABCDEFGHJKLMNOPQRSTUVWXYZ'
  return letters[xy[0]] + String(size - xy[1])
}

function escapeValue(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/]/g, '\\]')
}

/** 本譜だけのSGFを書き出す */
export function buildSgf(root: SgfProps, moves: SgfMove[]): string {
  let s = '(;'
  for (const [k, vs] of Object.entries(root)) {
    if (vs.length === 0) continue
    s += k + vs.map((v) => `[${escapeValue(v)}]`).join('')
  }
  for (const m of moves) s += `;${m.color}[${m.coord}]`
  return s + ')'
}
