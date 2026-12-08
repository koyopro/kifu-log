// ブラウザ内の保存先（IndexedDB）。後でサーバー同期を足すときもこの層だけ差し替える。

import Dexie, { type EntityTable } from 'dexie'
import type { Account, Analysis, Game, SavedFilter } from './types'

export interface Setting {
  key: string
  value: unknown
}

export class GorokuDB extends Dexie {
  games!: EntityTable<Game, 'id'>
  analyses!: EntityTable<Analysis, 'gameId'>
  savedFilters!: EntityTable<SavedFilter, 'id'>
  accounts!: EntityTable<Account & { key: string }, 'key'>
  settings!: EntityTable<Setting, 'key'>

  constructor(name = 'goroku') {
    super(name)
    this.version(1).stores({
      games: 'id, playedAt, source, sourceId, [source+sourceId], opponentName, *tags',
      analyses: 'gameId',
      savedFilters: 'id, name',
      accounts: 'key, source',
      settings: 'key',
    })
  }
}

export const db = new GorokuDB()

export const accountKey = (a: Pick<Account, 'source' | 'username'>) => `${a.source}:${a.username.toLowerCase()}`

/** 重複（同じ対局場・同じID）を除いて追加する。追加した件数を返す */
export async function addGames(games: Game[]): Promise<{ added: number; skipped: number }> {
  let added = 0
  let skipped = 0
  await db.transaction('rw', db.games, async () => {
    for (const g of games) {
      if (g.sourceId) {
        const exists = await db.games.where('[source+sourceId]').equals([g.source, g.sourceId]).first()
        if (exists) {
          skipped++
          continue
        }
      }
      await db.games.add(g)
      added++
    }
  })
  return { added, skipped }
}

export async function deleteGame(id: string) {
  await db.transaction('rw', db.games, db.analyses, async () => {
    await db.games.delete(id)
    await db.analyses.delete(id)
  })
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key)
  return (s?.value as T) ?? fallback
}

export async function setSetting(key: string, value: unknown) {
  await db.settings.put({ key, value })
}

/** すべてのデータをJSONで書き出す（バックアップ用） */
export async function exportAll() {
  return {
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
}
