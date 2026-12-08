/**
 * 端末間の同期。データは「種類(kind)・ID・JSON」の行として持ち、変更のたびに rev を振り直す。
 * 端末は最後に受け取った rev を覚えておき、それより新しい行だけを取りに来る。
 * 同じ行を複数の端末で変えたときは、後から届いた方が勝つ。
 */
import { query } from './db.js'
import { HttpError } from './http.js'

export const KINDS = ['game', 'analysis', 'filter', 'account', 'setting'] as const
export type Kind = (typeof KINDS)[number]

export interface Change {
  kind: Kind
  id: string
  /** null は削除 */
  data: unknown | null
}

export interface PulledChange extends Change {
  rev: number
}

const MAX_PUSH = 500
const MAX_RECORD_BYTES = 512 * 1024
const PULL_LIMIT = 1000

export function validateChanges(input: unknown): Change[] {
  if (!Array.isArray(input)) throw new HttpError(400, 'changes は配列で送ってください')
  if (input.length > MAX_PUSH) throw new HttpError(400, `一度に送れるのは${MAX_PUSH}件までです`)
  const list = input.map((c, i) => {
    const o = c as Record<string, unknown>
    if (!o || !KINDS.includes(o.kind as Kind)) throw new HttpError(400, `${i}件目の kind が不正です`)
    if (typeof o.id !== 'string' || !o.id || o.id.length > 200) throw new HttpError(400, `${i}件目の id が不正です`)
    const data = o.data ?? null
    if (data !== null && JSON.stringify(data).length > MAX_RECORD_BYTES) throw new HttpError(413, `${i}件目が大きすぎます`)
    return { kind: o.kind as Kind, id: o.id, data }
  })
  // 同じ行が 2 回あれば後のものを使う（1 つの文で同じ行は 2 度更新できない）
  const last = new Map(list.map((c) => [`${c.kind}\u0000${c.id}`, c]))
  return [...last.values()]
}

export async function push(userId: string, changes: Change[]): Promise<number> {
  if (changes.length === 0) return 0
  const rows = await query<{ rev: string }>(
    `insert into records (user_id, kind, id, data, deleted)
     select $1, c.kind, c.id, case when c.deleted then null else c.data end, c.deleted
       from jsonb_to_recordset($2::jsonb) as c(kind text, id text, data jsonb, deleted boolean)
     on conflict (user_id, kind, id) do update
       set data = excluded.data, deleted = excluded.deleted, rev = nextval('records_rev_seq'), updated_at = now()
     returning rev`,
    [userId, JSON.stringify(changes.map((c) => ({ kind: c.kind, id: c.id, data: c.data, deleted: c.data === null })))],
  )
  return Math.max(...rows.map((r) => Number(r.rev)))
}

export async function pull(userId: string, since: number): Promise<{ changes: PulledChange[]; cursor: number; more: boolean }> {
  // rev は採番した順にコミットされるとは限らない（並行した書き込み）。
  // 数秒以内に書かれた行は返すが cursor はその手前で止め、次回もう一度受け取る（同じ変更の適用は何度でもよい）
  const rows = await query<{ kind: Kind; id: string; data: unknown; deleted: boolean; rev: string; fresh: boolean }>(
    `select kind, id, data, deleted, rev, updated_at > now() - interval '5 seconds' as fresh
       from records where user_id = $1 and rev > $2 order by rev limit $3`,
    [userId, since, PULL_LIMIT + 1],
  )
  const more = rows.length > PULL_LIMIT
  const list = rows.slice(0, PULL_LIMIT)
  return {
    changes: list.map((r) => ({ kind: r.kind, id: r.id, data: r.deleted ? null : r.data, rev: Number(r.rev) })),
    cursor: (() => {
      let c = since
      for (const r of list) {
        if (r.fresh) break
        c = Number(r.rev)
      }
      return c
    })(),
    more,
  }
}
