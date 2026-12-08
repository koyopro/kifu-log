import type { TimeClass } from './types'

export interface TimeSetting {
  /** 持ち時間（秒） */
  main: number
  /** 秒読み1回の秒数 or フィッシャーの加算秒 */
  period?: number
  periods?: number
  system?: 'byoyomi' | 'fischer' | 'canadian' | 'absolute' | 'simple' | 'correspondence'
}

/** 早碁: 持ち時間10分以下かつ秒読み/加算が短い。長考: 持ち時間60分以上か通信対局。他は通常 */
export function classifyTime(t: TimeSetting): TimeClass {
  if (t.system === 'correspondence') return 'long'
  const period = t.period ?? 0
  if (t.main >= 3600 || period >= 3600) return 'long'
  if (t.main <= 600 && period <= 30) return 'fast'
  return 'normal'
}

export function formatTimeSetting(t: TimeSetting): string {
  const fmt = (sec: number) =>
    sec >= 3600 && sec % 3600 === 0
      ? `${sec / 3600}時間`
      : sec >= 60 && sec % 60 === 0
        ? `${sec / 60}分`
        : `${sec}秒`
  const parts: string[] = []
  if (t.main > 0) parts.push(fmt(t.main))
  if (t.period) {
    if (t.system === 'fischer') parts.push(`+${fmt(t.period)}/手`)
    else parts.push(`${fmt(t.period)}×${t.periods ?? 1}`)
  }
  return parts.join(' ') || '—'
}

/** SGFの TM と OT から持ち時間を推定する。読めなければ null */
export function parseSgfTime(tm?: string, ot?: string): TimeSetting | null {
  const main = tm ? parseFloat(tm) : NaN
  if (Number.isNaN(main) && !ot) return null
  const t: TimeSetting = { main: Number.isNaN(main) ? 0 : main }
  if (ot) {
    const o = ot.toLowerCase()
    let m = o.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)/)
    if (m) {
      t.periods = parseInt(m[1], 10)
      t.period = parseFloat(m[2])
      t.system = 'byoyomi'
    } else if ((m = o.match(/(\d+(?:\.\d+)?)\s*(?:sec)?\s*fischer/))) {
      t.period = parseFloat(m[1])
      t.system = 'fischer'
    } else if ((m = o.match(/(\d+)\s*\/\s*(\d+)\s*canadian/))) {
      t.period = parseFloat(m[2]) / Math.max(1, parseInt(m[1], 10))
      t.system = 'canadian'
    } else if ((m = o.match(/(\d+)\s*秒/))) {
      t.period = parseFloat(m[1])
      t.periods = 1
      t.system = 'byoyomi'
    }
  }
  return t
}
