/** API のテスト用: ローカルの Postgres・偽のリクエスト/レスポンス・ソフトウェアのパスキー */
import { createHash, createSign, generateKeyPairSync, randomBytes, type KeyObject } from 'node:crypto'
import pg from 'pg'
import { isoCBOR } from '@simplewebauthn/server/helpers'
import { setQuery } from '../../api/_lib/db'

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://postgres@localhost:5433/goroku_test?host=/tmp/pg'

export async function connectTestDb(): Promise<pg.Pool | null> {
  const pool = new pg.Pool({ connectionString: TEST_DB, max: 4 })
  try {
    await pool.query('select 1')
  } catch {
    await pool.end()
    return null
  }
  await pool.query('drop schema public cascade; create schema public;')
  setQuery(async (sql, params = []) => (await pool.query(sql, params as unknown[])).rows)
  return pool
}

export const ORIGIN = 'http://localhost:5173'
export const RP_ID = 'localhost'

export class FakeRes {
  statusCode = 200
  headers: Record<string, unknown> = {}
  body: unknown
  writableEnded = false
  redirectedTo?: string
  setHeader(k: string, v: unknown) {
    this.headers[k.toLowerCase()] = v
    return this
  }
  getHeader(k: string) {
    return this.headers[k.toLowerCase()]
  }
  status(c: number) {
    this.statusCode = c
    return this
  }
  json(b: unknown) {
    this.body = b
    this.writableEnded = true
    return this
  }
  redirect(code: number, url: string) {
    this.statusCode = code
    this.redirectedTo = url
    this.writableEnded = true
    return this
  }
  cookies(): Record<string, string> {
    const sc = this.headers['set-cookie']
    const list = Array.isArray(sc) ? sc : sc ? [String(sc)] : []
    const out: Record<string, string> = {}
    for (const c of list) {
      const [kv] = String(c).split(';')
      const [k, ...v] = kv.split('=')
      out[k] = decodeURIComponent(v.join('='))
    }
    return out
  }
}

/** Cookie を持ち回る簡易クライアント */
export class Client {
  cookie = ''
  ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130 Safari/537.36'
  constructor(private handlers: Record<string, (req: never, res: never) => Promise<void>>) {}

  async call(path: string, opts: { method?: string; body?: unknown; query?: Record<string, string> } = {}) {
    const [, , name, action] = path.split('/') // /api/auth/me
    const handler = this.handlers[name]
    const res = new FakeRes()
    const req = {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers: { host: 'localhost:5173', cookie: this.cookie, 'content-type': 'application/json', 'user-agent': this.ua },
      query: { ...(action ? { action } : {}), ...(opts.query ?? {}) },
      body: opts.body,
    }
    await handler(req as never, res as never)
    const sc = res.cookies()
    if ('goroku_session' in sc) this.cookie = sc.goroku_session ? `goroku_session=${sc.goroku_session}` : ''
    return res as FakeRes & { body: any } // eslint-disable-line @typescript-eslint/no-explicit-any
  }
}

const b64u = (b: Uint8Array | Buffer) => Buffer.from(b).toString('base64url')
const sha = (b: Buffer | Uint8Array | string) => createHash('sha256').update(b).digest()

/** 端末に入っているパスキーのまね（ES256） */
export class SoftAuthenticator {
  credId = randomBytes(16)
  key: { privateKey: KeyObject; publicKey: KeyObject } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  counter = 0

  private authData(rpID: string, attested: boolean): Buffer {
    const flags = 0x01 | 0x04 | (attested ? 0x40 : 0)
    const cnt = Buffer.alloc(4)
    cnt.writeUInt32BE(this.counter)
    const parts = [sha(rpID), Buffer.from([flags]), cnt]
    if (attested) {
      const jwk = this.key.publicKey.export({ format: 'jwk' }) as { x: string; y: string }
      const cose = isoCBOR.encode(
        new Map<number, number | Uint8Array>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, Buffer.from(jwk.x, 'base64url')],
          [-3, Buffer.from(jwk.y, 'base64url')],
        ]),
      )
      const len = Buffer.alloc(2)
      len.writeUInt16BE(this.credId.length)
      parts.push(Buffer.alloc(16), len, this.credId, Buffer.from(cose))
    }
    return Buffer.concat(parts)
  }

  register(options: { challenge: string; rp: { id?: string } }, origin = ORIGIN) {
    const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin }))
    const att = isoCBOR.encode(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', this.authData(options.rp.id ?? RP_ID, true)]]) as never)
    return {
      id: b64u(this.credId),
      rawId: b64u(this.credId),
      type: 'public-key',
      response: { clientDataJSON: b64u(clientData), attestationObject: b64u(att), transports: ['internal'] },
      clientExtensionResults: {},
    }
  }

  login(options: { challenge: string; rpId?: string }, origin = ORIGIN) {
    this.counter++
    const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin }))
    const ad = this.authData(options.rpId ?? RP_ID, false)
    const s = createSign('SHA256')
    s.update(Buffer.concat([ad, sha(clientData)]))
    const sig = s.sign(this.key.privateKey)
    return {
      id: b64u(this.credId),
      rawId: b64u(this.credId),
      type: 'public-key',
      response: { clientDataJSON: b64u(clientData), authenticatorData: b64u(ad), signature: b64u(sig), userHandle: '' },
      clientExtensionResults: {},
    }
  }
}
