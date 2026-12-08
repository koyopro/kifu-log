/**
 * Neon（Postgres）への接続。HTTP ドライバなので 1 リクエストごとに使ってよい。
 * テストでは setQuery でローカルの Postgres に差し替える。
 * テーブル定義（schema.ts）は最初の問い合わせの前に流す（マイグレーションツールを増やさない）。
 */
import { neon } from '@neondatabase/serverless'
import { HttpError } from './http.js'
import { SCHEMA_SQL } from './schema.js'

export type Query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>

let impl: Query | null = null
let schemaReady: Promise<void> | null = null

export function setQuery(q: Query | null) {
  impl = q
  schemaReady = null
}

function connection(): Query {
  if (impl) return impl
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? ''
  if (!url) throw new HttpError(503, 'データベースが設定されていません（DATABASE_URL）')
  const sql = neon(url)
  impl = (async (text: string, params: unknown[] = []) => (await sql.query(text, params)) as never) as Query
  return impl
}

/** スキーマを文ごとに分ける */
export function schemaStatements(): string[] {
  return SCHEMA_SQL.split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
}

async function ensureSchema(q: Query) {
  if (process.env.GOROKU_SKIP_SCHEMA_INIT) return
  for (const s of schemaStatements()) await q(s)
}

export async function query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const q = connection()
  if (!schemaReady) schemaReady = ensureSchema(q).catch((e) => {
    schemaReady = null
    throw e
  })
  await schemaReady
  return q<T>(sql, params)
}
