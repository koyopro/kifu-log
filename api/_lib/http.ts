/**
 * サーバーレス関数の共通処理（JSON の入出力・エラー・Cookie）。
 * エラーメッセージはそのまま画面に出るので日本語で書く。予期しない例外の中身は返さない。
 */
import type { VercelRequest, VercelResponse } from '@vercel/node'

export class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
  }
}

export type Handler = (req: VercelRequest, res: VercelResponse) => Promise<unknown> | unknown

export function route(handler: Handler) {
  return async (req: VercelRequest, res: VercelResponse) => {
    res.setHeader('cache-control', 'no-store')
    try {
      const body = await handler(req, res)
      if (res.writableEnded || body === undefined) return
      res.status(200).json(body)
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message })
        return
      }
      console.error(err)
      res.status(500).json({ error: 'サーバー内部でエラーが発生しました' })
    }
  }
}

export function allow(req: VercelRequest, methods: readonly string[]): string {
  const method = (req.method ?? 'GET').toUpperCase()
  if (!methods.includes(method)) throw new HttpError(405, `${method} は使えません`)
  return method
}

export function jsonBody(req: VercelRequest): Record<string, unknown> {
  const raw = req.body
  if (raw === undefined || raw === null || raw === '') return {}
  let value: unknown = raw
  if (typeof raw === 'string' || Buffer.isBuffer(raw)) {
    try {
      value = JSON.parse(raw.toString())
    } catch {
      throw new HttpError(400, 'JSON として読めませんでした')
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new HttpError(400, 'JSON オブジェクトを送ってください')
  return value as Record<string, unknown>
}

export function str(body: Record<string, unknown>, key: string, max = 200): string {
  const v = body[key]
  if (typeof v !== 'string' || v.length === 0) throw new HttpError(400, `${key} がありません`)
  if (v.length > max) throw new HttpError(400, `${key} が長すぎます`)
  return v
}

export function readCookie(req: VercelRequest, name: string): string | null {
  const header = req.headers.cookie ?? ''
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=')
    if (k === name) return decodeURIComponent(rest.join('='))
  }
  return null
}

function isLocal(req: VercelRequest) {
  const host = String(req.headers.host ?? '')
  return host.startsWith('localhost') || host.startsWith('127.0.0.1')
}

export function setCookie(req: VercelRequest, res: VercelResponse, name: string, value: string, maxAgeSec: number) {
  const attrs = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`]
  if (!isLocal(req)) attrs.push('Secure')
  const prev = res.getHeader('set-cookie')
  const list = Array.isArray(prev) ? prev : prev ? [String(prev)] : []
  res.setHeader('set-cookie', [...list, attrs.join('; ')])
}

/** WebAuthn の RP ID と Origin。環境変数が無ければリクエストのホストから決める */
export function siteOf(req: VercelRequest): { rpID: string; origin: string } {
  if (process.env.APP_ORIGIN) {
    const u = new URL(process.env.APP_ORIGIN)
    return { rpID: process.env.RP_ID ?? u.hostname, origin: u.origin }
  }
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost')
  const proto = String(req.headers['x-forwarded-proto'] ?? (isLocal(req) ? 'http' : 'https'))
  return { rpID: host.split(':')[0], origin: `${proto}://${host}` }
}
