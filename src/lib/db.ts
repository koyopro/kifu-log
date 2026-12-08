// この端末の控え（IndexedDB）。正本はサーバーで、変更は outbox に積んで同期のときに送る。
// オフラインでも読み書きでき、次に同期したときに追いつく。

import Dexie, { type EntityTable } from 'dexie'
import type { Account, Analysis, Game, SavedFilter } from './types'

export interface Setting {
  key: string
  value: unknown
}

export type Kind = 'game' | 'analysis' | 'filter' | 'account' | 'setting'

export interface OutboxEntry {
  /** `${kind}:${id}` */
  key: string
  kind: Kind
  id: string
  /** 変更のたびに増える番号。送っている間に変わった行を消さないため */
  seq: number
}

export type StoredAccount = Account & { key: string }

export class GorokuDB extends Dexie {
  games!: EntityTable<Game, 'id'>
  analyses!: EntityTable<Analysis, 'gameId'>
  savedFilters!: EntityTable<SavedFilter, 'id'>
  accounts!: EntityTable<StoredAccount, 'key'>
  settings!: EntityTable<Setting, 'key'>
  /** 同期しない、この端末だけの設定（集計対象の選択、同期の位置など） */
  local!: EntityTable<Setting, 'key'>
  outbox!: EntityTable<OutboxEntry, 'key'>

  constructor(name = 'goroku') {
    super(name)
    this.version(2).stores({
      games: 'id, playedAt, source, opponentName, *tags',
      analyses: 'gameId',
      savedFilters: 'id, name',
      accounts: 'key, source',
      settings: 'key',
      local: 'key',
      outbox: 'key, seq',
    })
  }
}

export const db = new GorokuDB()

export const accountKey = (a: Pick<Account, 'source' | 'username'>) => `${a.source}:${a.username.toLowerCase()}`

const TABLE: Record<Kind, () => import('dexie').Table> = {
  game: () => db.games,
  analysis: () => db.analyses,
  filter: () => db.savedFilters,
  account: () => db.accounts,
  setting: () => db.settings,
}

let seqCounter = Date.now()

async function enqueue(kind: Kind, ids: string[]) {
  await db.outbox.bulkPut(ids.map((id) => ({ key: `${kind}:${id}`, kind, id, seq: ++seqCounter })))
  notifyChange()
}

// 変更があったことを同期係に知らせる（sync.ts が購読する）
const listeners = new Set<() => void>()
export function onLocalChange(f: () => void) {
  listeners.add(f)
  return () => listeners.delete(f)
}
function notifyChange() {
  for (const f of listeners) f()
}

/** 同じIDの対局がすでにあれば飛ばして追加する */
export async function addGames(games: Game[]): Promise<{ added: number; skipped: number }> {
  let added = 0
  let skipped = 0
  const ids: string[] = []
  await db.transaction('rw', db.games, db.outbox, async () => {
    for (const g of games) {
      if (await db.games.get(g.id)) {
        skipped++
        continue
      }
      await db.games.add({ ...g, updatedAt: new Date().toISOString() })
      ids.push(g.id)
      added++
    }
  })
  if (ids.length) await enqueue('game', ids)
  return { added, skipped }
}

/** 追加か上書き（スマート棋譜から送り直された対局など）。手で付けたタグ・メモは残す */
export async function putGame(g: Game): Promise<'added' | 'updated'> {
  const prev = await db.games.get(g.id)
  const next: Game = prev
    ? { ...g, tags: [...new Set([...prev.tags, ...g.tags])], note: prev.note ?? g.note, createdAt: prev.createdAt, updatedAt: new Date().toISOString() }
    : { ...g, updatedAt: new Date().toISOString() }
  await db.games.put(next)
  // 棋譜が変わったら以前の解析は合わなくなるので消す
  if (prev && prev.sgf !== g.sgf) {
    await db.analyses.delete(g.id)
    await enqueue('analysis', [g.id])
  }
  await enqueue('game', [g.id])
  return prev ? 'updated' : 'added'
}

export async function updateGame(id: string, patch: Partial<Game>) {
  await db.games.update(id, { ...patch, updatedAt: new Date().toISOString() })
  await enqueue('game', [id])
}

export async function deleteGame(id: string) {
  await db.transaction('rw', db.games, db.analyses, async () => {
    await db.games.delete(id)
    await db.analyses.delete(id)
  })
  await enqueue('game', [id])
  await enqueue('analysis', [id])
}

export async function deleteGames(ids: string[]) {
  await db.transaction('rw', db.games, db.analyses, async () => {
    await db.games.bulkDelete(ids)
    await db.analyses.bulkDelete(ids)
  })
  await enqueue('game', ids)
  await enqueue('analysis', ids)
}

export async function putAnalyses(list: Analysis[]) {
  await db.analyses.bulkPut(list)
  await enqueue(
    'analysis',
    list.map((a) => a.gameId),
  )
}

export async function putSavedFilter(f: SavedFilter) {
  await db.savedFilters.put(f)
  await enqueue('filter', [f.id])
}

export async function deleteSavedFilter(id: string) {
  await db.savedFilters.delete(id)
  await enqueue('filter', [id])
}

export async function putAccount(a: Account) {
  const key = accountKey(a)
  await db.accounts.put({ ...a, key })
  await enqueue('account', [key])
}

export async function deleteAccount(key: string) {
  await db.accounts.delete(key)
  await enqueue('account', [key])
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key)
  return (s?.value as T) ?? fallback
}

export async function setSetting(key: string, value: unknown) {
  await db.settings.put({ key, value })
  await enqueue('setting', [key])
}

export async function getLocal<T>(key: string, fallback: T): Promise<T> {
  const s = await db.local.get(key)
  return (s?.value as T) ?? fallback
}

export async function setLocal(key: string, value: unknown) {
  await db.local.put({ key, value })
}

// ---- 同期用 ----

/** 送る変更（行の今の中身。消えていれば null） */
export async function pendingChanges(limit = 200) {
  const entries = await db.outbox.orderBy('seq').limit(limit).toArray()
  const changes = await Promise.all(
    entries.map(async (e) => ({ kind: e.kind, id: e.id, data: (await TABLE[e.kind]().get(e.id)) ?? null })),
  )
  return { entries, changes }
}

/** 送り終えた分を outbox から消す。送っている間に変わったものは残す */
export async function ackChanges(entries: OutboxEntry[]) {
  await db.transaction('rw', db.outbox, async () => {
    for (const e of entries) {
      const cur = await db.outbox.get(e.key)
      if (cur && cur.seq === e.seq) await db.outbox.delete(e.key)
    }
  })
}

/** サーバーから来た変更を反映する。まだ送っていない手元の変更がある行は手元を優先する */
export async function applyRemote(changes: { kind: Kind; id: string; data: unknown }[]) {
  const kinds = Object.keys(TABLE) as Kind[]
  await db.transaction('rw', [db.outbox, ...kinds.map((k) => TABLE[k]())], async () => {
    for (const c of changes) {
      if (!TABLE[c.kind]) continue
      if (await db.outbox.get(`${c.kind}:${c.id}`)) continue
      if (c.data == null) await TABLE[c.kind]().delete(c.id)
      else await TABLE[c.kind]().put(c.data)
    }
  })
}

/** ログアウト・別のユーザーでログインしたとき、この端末の控えを消す */
export async function clearLocalData() {
  await db.transaction('rw', [db.games, db.analyses, db.savedFilters, db.accounts, db.settings, db.local, db.outbox], async () => {
    await Promise.all([db.games.clear(), db.analyses.clear(), db.savedFilters.clear(), db.accounts.clear(), db.settings.clear(), db.local.clear(), db.outbox.clear()])
  })
}

/** すべてのデータをJSONで書き出す（バックアップ用） */
export async function exportAll() {
  return {
    format: 'goroku-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    games: await db.games.toArray(),
    analyses: await db.analyses.toArray(),
    savedFilters: await db.savedFilters.toArray(),
    accounts: await db.accounts.toArray(),
    settings: await db.settings.toArray(),
  }
}

export async function importAll(data: Awaited<ReturnType<typeof exportAll>>) {
  await db.transaction('rw', [db.games, db.analyses, db.savedFilters, db.accounts, db.settings], async () => {
    await db.games.bulkPut(data.games)
    await db.analyses.bulkPut(data.analyses)
    await db.savedFilters.bulkPut(data.savedFilters)
    await db.accounts.bulkPut(data.accounts)
    await db.settings.bulkPut(data.settings)
  })
  await enqueue('game', data.games.map((g) => g.id))
  await enqueue('analysis', data.analyses.map((a) => a.gameId))
  await enqueue('filter', data.savedFilters.map((f) => f.id))
  await enqueue('account', data.accounts.map((a) => a.key))
  await enqueue('setting', data.settings.map((s) => s.key))
}
