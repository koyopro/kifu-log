// OGS (online-go.com) の公開APIから対局を同期する。ログイン不要。

import { gameFromParsed } from './importSgf'
import { fromOgsRanking } from './rank'
import { parseSgf } from './sgf'
import { classifyTime, formatTimeSetting, type TimeSetting } from './timeClass'
import type { Color, EndReason, Game, Rules } from './types'

const API = 'https://online-go.com/api/v1'

type Fetch = (url: string) => Promise<Response>

interface OgsPlayerRef {
  id: number
  username: string
  ranking?: number
}

export interface OgsGameListItem {
  id: number
  players: { black: OgsPlayerRef; white: OgsPlayerRef }
  width: number
  height: number
  rules?: string
  ranked?: boolean
  handicap?: number
  komi?: string | number
  time_control_parameters?: string | Record<string, unknown>
  started?: string
  ended?: string | null
  outcome?: string
  black_lost?: boolean
  white_lost?: boolean
  annulled?: boolean
}

export async function findPlayer(username: string, f: Fetch = fetch): Promise<OgsPlayerRef | null> {
  const r = await f(`${API}/players?username=${encodeURIComponent(username)}`)
  if (!r.ok) throw new Error(`OGS: プレイヤー検索に失敗しました (${r.status})`)
  const j = (await r.json()) as { results?: OgsPlayerRef[] }
  const hit = j.results?.find((p) => p.username.toLowerCase() === username.toLowerCase()) ?? j.results?.[0]
  return hit ?? null
}

export function parseTimeControl(tcp: OgsGameListItem['time_control_parameters']): {
  setting: TimeSetting | null
  speed?: string
} {
  if (!tcp) return { setting: null }
  let t: Record<string, unknown>
  try {
    t = typeof tcp === 'string' ? JSON.parse(tcp) : tcp
  } catch {
    return { setting: null }
  }
  const num = (k: string) => (typeof t[k] === 'number' ? (t[k] as number) : 0)
  const speed = typeof t.speed === 'string' ? t.speed : undefined
  const system = (t.system ?? t.time_control) as string | undefined
  let setting: TimeSetting
  switch (system) {
    case 'byoyomi':
      setting = { main: num('main_time'), period: num('period_time'), periods: num('periods'), system: 'byoyomi' }
      break
    case 'fischer':
      setting = { main: num('initial_time'), period: num('time_increment'), system: 'fischer' }
      break
    case 'canadian':
      setting = {
        main: num('main_time'),
        period: num('period_time') / Math.max(1, num('stones_per_period')),
        system: 'canadian',
      }
      break
    case 'simple':
      setting = { main: 0, period: num('per_move'), periods: 1, system: 'simple' }
      break
    case 'absolute':
      setting = { main: num('total_time'), system: 'absolute' }
      break
    default:
      setting = { main: num('main_time') || num('initial_time') }
  }
  if (speed === 'correspondence') setting.system = 'correspondence'
  return { setting, speed }
}

export function endReasonFromOutcome(outcome: string | undefined): EndReason {
  const o = (outcome ?? '').toLowerCase()
  if (o.includes('resign')) return 'resign'
  if (o.includes('timeout') || o.includes('time')) return 'time'
  if (o.includes('point')) return 'score'
  if (!o) return 'unknown'
  return 'other'
}

function mapRules(r?: string): Rules | undefined {
  if (!r) return undefined
  if (r === 'japanese') return 'japanese'
  if (r === 'chinese') return 'chinese'
  if (r === 'korean') return 'korean'
  if (r === 'aga') return 'aga'
  return 'other'
}

/** 一覧の1件とSGFを合わせて Game にする */
export function gameFromOgs(item: OgsGameListItem, sgf: string, myPlayerId: number): Game | null {
  if (item.annulled) return null
  const myColor: Color | null =
    item.players.black.id === myPlayerId ? 'B' : item.players.white.id === myPlayerId ? 'W' : null
  if (!myColor) return null
  const p = parseSgf(sgf)
  if (p.moves.length < 2) return null // キャンセルされた対局
  const r = gameFromParsed(p, { source: 'ogs', myNames: [], fallbackColor: myColor }, sgf)
  if (!r.ok) return null
  const g = r.game
  const me = myColor === 'B' ? item.players.black : item.players.white
  const opp = myColor === 'B' ? item.players.white : item.players.black
  const { setting, speed } = parseTimeControl(item.time_control_parameters)
  const lost = myColor === 'B' ? item.black_lost : item.white_lost
  const oppLost = myColor === 'B' ? item.white_lost : item.black_lost
  return {
    ...g,
    id: `ogs-${item.id}`,
    sourceId: String(item.id),
    playedAt: item.ended ?? item.started ?? g.playedAt,
    boardSize: item.width === item.height ? item.width : g.boardSize,
    myName: me.username,
    opponentName: opp.username,
    myRank: g.myRank ?? (me.ranking != null ? fromOgsRanking(me.ranking) : undefined),
    opponentRank: g.opponentRank ?? (opp.ranking != null ? fromOgsRanking(opp.ranking) : undefined),
    outcome: lost && !oppLost ? 'loss' : oppLost && !lost ? 'win' : g.outcome,
    endReason: item.outcome ? endReasonFromOutcome(item.outcome) : g.endReason,
    handicap: item.handicap ?? g.handicap,
    komi: item.komi != null ? Number(item.komi) : g.komi,
    rules: mapRules(item.rules) ?? g.rules,
    timeClass: setting ? (speed === 'blitz' ? 'fast' : classifyTime(setting)) : g.timeClass,
    timeText: setting ? formatTimeSetting(setting) : g.timeText,
    gameType: item.ranked === false ? 'free' : 'rated',
  }
}

export interface SyncProgress {
  listed: number
  fetched: number
  message: string
}

/**
 * 新しい順に一覧を読み、既に持っている対局に当たるか、since より古くなったら止める。
 * known は取り込み済みの OGS 対局ID。
 */
export async function syncOgs(opts: {
  playerId: number
  known: Set<string>
  since?: string
  maxGames?: number
  onProgress?: (p: SyncProgress) => void
  fetchImpl?: Fetch
  delayMs?: number
}): Promise<Game[]> {
  const f = opts.fetchImpl ?? fetch
  const max = opts.maxGames ?? 2000
  const delay = opts.delayMs ?? 250
  const sinceT = opts.since ? new Date(opts.since).getTime() : -Infinity
  const todo: OgsGameListItem[] = []
  let url: string | null = `${API}/players/${opts.playerId}/games/?ordering=-ended&ended__isnull=false&page_size=50`
  let stop = false
  while (url && !stop && todo.length < max) {
    const r = await f(url)
    if (!r.ok) throw new Error(`OGS: 対局一覧の取得に失敗しました (${r.status})`)
    const j = (await r.json()) as { next: string | null; results: OgsGameListItem[] }
    for (const it of j.results) {
      if (!it.ended) continue
      if (opts.known.has(String(it.id)) || new Date(it.ended).getTime() < sinceT) {
        stop = true
        break
      }
      todo.push(it)
    }
    opts.onProgress?.({ listed: todo.length, fetched: 0, message: `一覧を取得中… ${todo.length}局` })
    url = j.next
  }
  const out: Game[] = []
  for (let k = 0; k < todo.length; k++) {
    const it = todo[k]
    const r = await f(`${API}/games/${it.id}/sgf`)
    if (r.ok) {
      const g = gameFromOgs(it, await r.text(), opts.playerId)
      if (g) out.push(g)
    }
    opts.onProgress?.({ listed: todo.length, fetched: k + 1, message: `棋譜を取得中… ${k + 1}/${todo.length}` })
    if (delay) await new Promise((res) => setTimeout(res, delay))
  }
  return out
}
