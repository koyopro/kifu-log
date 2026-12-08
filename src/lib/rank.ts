// 段級位を連続値で扱う。
// 尺度: 1段 = 1.0, 2段 = 2.0, …、1級 = 0.0, 2級 = -1.0, …
// 1段と1級の間（0〜1）は「1級と1段の中間」。0.1段単位で表示する。

const KANJI_DIGITS: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
  初: 1,
}

function kanjiNumber(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s)
  if (s === '十') return 10
  if (s.length === 2 && s[0] === '十') return 10 + (KANJI_DIGITS[s[1]] ?? NaN)
  if (s.length === 2 && s[1] === '十') return (KANJI_DIGITS[s[0]] ?? NaN) * 10
  if (s.length === 3 && s[1] === '十') return (KANJI_DIGITS[s[0]] ?? NaN) * 10 + (KANJI_DIGITS[s[2]] ?? NaN)
  if (s.length === 1 && s in KANJI_DIGITS) return KANJI_DIGITS[s]
  return null
}

/** "5d" "3k" "5段" "三級" "1p" "4 dan" などを数値に。読めなければ undefined */
export function parseRank(input: string | undefined | null): number | undefined {
  if (!input) return undefined
  const s = input.trim().replace(/[？?]/g, '').replace(/\s+/g, '').toLowerCase()
  if (!s) return undefined
  const m = s.match(/^(\d+|[一二三四五六七八九十初]+)(d|dan|段|k|kyu|級|p|pro|プロ)$/)
  if (!m) return undefined
  const n = kanjiNumber(m[1])
  if (n == null || Number.isNaN(n)) return undefined
  const unit = m[2]
  if (unit === 'd' || unit === 'dan' || unit === '段') return n
  if (unit === 'k' || unit === 'kyu' || unit === '級') return 1 - n
  // プロ段位はアマ高段の上に置く（目安）
  return 9 + n * 0.3
}

/** OGSの ranking 値（30 = 1d, 29 = 1k）から変換 */
export function fromOgsRanking(ranking: number): number {
  return ranking - 29
}

/** 0.1段単位で表示: 3.0段 / 0.5級 / 2.3級 */
export function formatRank(r: number | undefined | null, digits = 1): string {
  if (r == null || Number.isNaN(r)) return '—'
  if (r >= 1 - 1e-9) return `${r.toFixed(digits)}段`
  const kyu = 1 - r
  return `${kyu.toFixed(digits)}級`
}

/** 整数段級位の表示（相手の段位など） */
export function formatRankShort(r: number | undefined | null): string {
  if (r == null || Number.isNaN(r)) return ''
  const rr = Math.round(r)
  if (rr >= 1) return `${rr}段`
  return `${1 - rr}級`
}
