// SGFから Game を作る

import { parseRank } from './rank'
import { buildSgf, parseSgfCollection, type ParsedSgf } from './sgf'
import { classifyTime, formatTimeSetting, parseSgfTime } from './timeClass'
import type { Color, EndReason, Game, GameType, Outcome, Rules, Source } from './types'

export interface ImportOptions {
  /** 対局場の指定。'auto' はSGFの中身から推定 */
  source: Source | 'auto'
  /** 自分のアカウント名の候補（大文字小文字は無視） */
  myNames: string[]
  /** 名前で判別できなかったときの手番 */
  fallbackColor?: Color
  gameType?: GameType
  tags?: string[]
}

export type ImportResult =
  | { ok: true; game: Game }
  | { ok: false; reason: string; black?: string; white?: string }

const first = (p: ParsedSgf, k: string) => p.root[k]?.[0]?.trim() ?? ''

export function detectSource(p: ParsedSgf): Source | null {
  const hay = ['PC', 'AP', 'GN', 'EV', 'SO', 'GC']
    .map((k) => p.root[k]?.join(' ') ?? '')
    .join(' ')
    .toLowerCase()
  if (/online-go|\bogs\b/.test(hay)) return 'ogs'
  if (/foxwq|\bfox\b|野狐|野狐/.test(hay)) return 'fox'
  if (/tygem|東洋|东洋/.test(hay)) return 'tygem'
  if (/playgo/.test(hay)) return 'playgo'
  return null
}

export function parseResult(re: string): { winner: Color | null; endReason: EndReason; text: string } {
  const r = re.trim()
  if (!r) return { winner: null, endReason: 'unknown', text: '' }
  const m = r.match(/^([BW])\+(.*)$/i)
  if (m) {
    const winner = m[1].toUpperCase() as Color
    const rest = m[2].trim().toLowerCase()
    let endReason: EndReason = 'other'
    if (rest === 'r' || rest.startsWith('resign')) endReason = 'resign'
    else if (rest === 't' || rest.startsWith('time')) endReason = 'time'
    else if (/^\d/.test(rest) || rest === '') endReason = rest === '' ? 'other' : 'score'
    else if (rest === 'f' || rest.startsWith('forfeit')) endReason = 'other'
    return { winner, endReason, text: `${winner}+${m[2].trim() || ''}`.replace(/\+$/, '') }
  }
  if (/^(0|draw|jigo|持碁|和棋)$/i.test(r)) return { winner: null, endReason: 'score', text: '持碁' }
  // 中国語・日本語表記
  const blackWin = /[黑黒]\S*[胜勝]/.test(r)
  const whiteWin = /白\S*[胜勝]/.test(r)
  if (blackWin || whiteWin) {
    const winner: Color = blackWin ? 'B' : 'W'
    let endReason: EndReason = 'score'
    if (/中[盘盤押]/.test(r)) endReason = 'resign'
    else if (/超[时時]|時間|时间/.test(r)) endReason = 'time'
    return { winner, endReason, text: r }
  }
  return { winner: null, endReason: 'unknown', text: r }
}

export function parseRules(ru: string): Rules | undefined {
  const r = ru.toLowerCase()
  if (!r) return undefined
  if (/jap|^jp|日本/.test(r)) return 'japanese'
  if (/chin|^cn|中国/.test(r)) return 'chinese'
  if (/kor|韓国|韩国/.test(r)) return 'korean'
  if (/aga/.test(r)) return 'aga'
  return 'other'
}

/** DT は "2026-12-07" や "2026-12-07 21:15" "2026-12-07,2026-12-08" など */
export function parseDate(dt: string, fallback = new Date()): string {
  const m = dt.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (!m) return fallback.toISOString()
  const [, y, mo, d, h = '12', mi = '00', s = '00'] = m
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s))
  return date.toISOString()
}

export function gameFromParsed(p: ParsedSgf, opts: ImportOptions, originalText?: string): ImportResult {
  const pb = first(p, 'PB')
  const pw = first(p, 'PW')
  const names = opts.myNames.map((n) => n.trim().toLowerCase()).filter(Boolean)
  let myColor: Color | null = null
  if (names.includes(pb.toLowerCase())) myColor = 'B'
  else if (names.includes(pw.toLowerCase())) myColor = 'W'
  else if (opts.fallbackColor) myColor = opts.fallbackColor
  if (!myColor) return { ok: false, reason: '自分の手番が判別できません', black: pb, white: pw }

  const source: Source = opts.source === 'auto' ? (detectSource(p) ?? 'other') : opts.source
  const res = parseResult(first(p, 'RE'))
  let outcome: Outcome = 'unknown'
  if (res.winner) outcome = res.winner === myColor ? 'win' : 'loss'
  else if (res.text === '持碁') outcome = 'draw'

  const time = parseSgfTime(first(p, 'TM') || undefined, first(p, 'OT') || undefined)
  const opp = myColor === 'B' ? pw : pb
  const komiRaw = parseFloat(first(p, 'KM'))
  const ha = parseInt(first(p, 'HA'), 10)
  const handicap = Number.isNaN(ha) ? (p.setupBlack.length >= 2 ? p.setupBlack.length : 0) : ha

  const sgf = originalText && parseSgfCollection(originalText).length === 1 ? originalText : buildSgf(p.root, p.moves)
  const sourceId = sourceIdFromSgf(p, source)

  return {
    ok: true,
    game: {
      id: stableGameId(source, sourceId),
      source,
      sourceId,
      playedAt: parseDate(first(p, 'DT')),
      boardSize: p.size,
      myColor,
      myName: myColor === 'B' ? pb : pw,
      myRank: parseRank(first(p, myColor === 'B' ? 'BR' : 'WR')),
      opponentName: opp || '不明',
      opponentRank: parseRank(first(p, myColor === 'B' ? 'WR' : 'BR')),
      outcome,
      resultText: res.text,
      endReason: res.endReason,
      komi: Number.isNaN(komiRaw) ? undefined : komiRaw,
      handicap: handicap > 1 ? handicap : 0,
      rules: parseRules(first(p, 'RU')),
      timeClass: time ? classifyTime(time) : 'normal',
      timeText: time ? formatTimeSetting(time) : undefined,
      gameType: opts.gameType ?? (source === 'real' ? 'free' : 'rated'),
      tags: opts.tags ?? [],
      moveCount: p.moves.length,
      sgf,
      createdAt: new Date().toISOString(),
    },
  }
}

/**
 * 対局場とその対局IDから決まるID。別の端末で同じ棋譜を取り込んでも同じ行になり、同期で重複しない
 */
export function stableGameId(source: Source, sourceId: string | undefined): string {
  if (!sourceId) return crypto.randomUUID()
  if (/^[A-Za-z0-9_-]{1,40}$/.test(sourceId)) return `${source}-${sourceId}`
  return `${source}-h${fnv1a64(sourceId)}`
}

/** 64bit FNV-1a（16進16桁）。暗号用ではなく、取り込みの重複判定用 */
export function fnv1a64(s: string): string {
  let h = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  const bytes = new TextEncoder().encode(s)
  for (const b of bytes) {
    h ^= BigInt(b)
    h = (h * prime) & 0xffffffffffffffffn
  }
  return h.toString(16).padStart(16, '0')
}

function sourceIdFromSgf(p: ParsedSgf, source: Source): string | undefined {
  if (source === 'ogs') {
    const m = (p.root.PC?.[0] ?? '').match(/game\/(\d+)/)
    if (m) return m[1]
  }
  // 対局場のIDが無い場合は 日付+対局者+手数+最初の数手 で代用
  const head = p.moves
    .slice(0, 12)
    .map((m) => m.coord)
    .join('')
  return `sgf:${first(p, 'DT')}|${first(p, 'PB')}|${first(p, 'PW')}|${p.moves.length}|${head}`
}

export function importSgfText(text: string, opts: ImportOptions): ImportResult[] {
  const all = parseSgfCollection(text)
  if (all.length === 0) return [{ ok: false, reason: 'SGFとして読めませんでした' }]
  return all.map((p) => gameFromParsed(p, opts, all.length === 1 ? text : undefined))
}
