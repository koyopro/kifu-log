import { reactive } from 'vue'
import { addGames, db, putAccount } from '../lib/db'
import { findPlayer, syncOgs } from '../lib/ogs'
import type { Account } from '../lib/types'

export const ogsState = reactive({ running: false, message: '', error: '' })

/** OGS のアカウントを確かめて（プレイヤーIDを引いて）登録する */
export async function addOgsAccount(username: string): Promise<Account> {
  const p = await findPlayer(username)
  if (!p) throw new Error(`OGS に「${username}」というプレイヤーが見つかりません`)
  const a: Account = { source: 'ogs', username: p.username, playerId: p.id }
  await putAccount(a)
  return a
}

/** 登録済みの OGS アカウントすべての新しい対局を取り込む */
export async function syncAllOgs(): Promise<number> {
  if (ogsState.running) return 0
  ogsState.running = true
  ogsState.error = ''
  let added = 0
  try {
    const accounts = (await db.accounts.where('source').equals('ogs').toArray()).filter((a) => a.playerId)
    for (const a of accounts) {
      const known = new Set((await db.games.where('source').equals('ogs').toArray()).map((g) => g.sourceId ?? ''))
      const games = await syncOgs({
        playerId: a.playerId!,
        known,
        onProgress: (p) => (ogsState.message = `${a.username}: ${p.message}`),
      })
      added += (await addGames(games)).added
      const { key: _k, ...rest } = a
      void _k
      await putAccount({ ...rest, lastSyncAt: new Date().toISOString() })
    }
    ogsState.message = added ? `${added}局を取り込みました` : '新しい対局はありませんでした'
  } catch (e) {
    ogsState.error = e instanceof Error ? e.message : String(e)
  } finally {
    ogsState.running = false
  }
  return added
}
