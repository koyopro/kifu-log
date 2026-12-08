/**
 * Vercel を使わずに api/ を手元で動かす開発用サーバー（npm run dev:api）。
 * DATABASE_URL に Postgres を指定する。Neon の HTTP ドライバではなく pg で繋ぐ。
 *   DATABASE_URL=postgres://… npm run dev:api   → http://localhost:3000
 * 画面は別に npm run dev（vite が /api をここへ流す）
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import pg from 'pg'
import { setQuery } from '../api/_lib/db'
import auth from '../api/auth/[action]'
import sync from '../api/sync'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL を指定してください')
  process.exit(1)
}
const pool = new pg.Pool({ connectionString: url })
setQuery(async (sql, params = []) => (await pool.query(sql, params as unknown[])).rows)

function adapt(req: IncomingMessage, res: ServerResponse, body: string) {
  const u = new URL(req.url ?? '/', 'http://localhost')
  const query: Record<string, string> = Object.fromEntries(u.searchParams)
  const vreq = Object.assign(req, { query, body: body || undefined, cookies: {} })
  const vres = Object.assign(res, {
    status(code: number) {
      res.statusCode = code
      return vres
    },
    json(obj: unknown) {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(obj))
      return vres
    },
    redirect(code: number, to: string) {
      res.statusCode = code
      res.setHeader('location', to)
      res.end()
      return vres
    },
  })
  return { u, vreq, vres }
}

createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', async () => {
    const { u, vreq, vres } = adapt(req, res, body)
    const m = u.pathname.match(/^\/api\/auth\/([\w-]+)$/)
    try {
      if (m) {
        vreq.query.action = m[1]
        await auth(vreq as never, vres as never)
      } else if (u.pathname === '/api/sync') await sync(vreq as never, vres as never)
      else {
        res.statusCode = 404
        res.end('not found')
      }
    } catch (e) {
      console.error(e)
      res.statusCode = 500
      res.end()
    }
  })
}).listen(3000, () => console.log('api: http://localhost:3000'))
