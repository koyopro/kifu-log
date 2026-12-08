/**
 * ログイン状態（セッション）と、認証で使う一時的な状態・リカバリーコード。
 *
 * セッションは推測できないランダムなトークンを HttpOnly Cookie に入れ、DB には sha256 だけを持つ。
 */
import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { query } from './db.js'
import { HttpError, readCookie, setCookie } from './http.js'

export const SESSION_COOKIE = 'goroku_session'
const SESSION_DAYS = 180

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url')

export interface SessionUser {
  id: string
  username: string
}

export async function createSession(req: VercelRequest, res: VercelResponse, userId: string): Promise<void> {
  const token = randomToken()
  const ua = String(req.headers['user-agent'] ?? '')
  await query(
    `insert into sessions (token_hash, user_id, label, expires_at) values ($1, $2, $3, now() + ($4 || ' days')::interval)`,
    [sha256(token), userId, deviceLabel(ua), String(SESSION_DAYS)],
  )
  setCookie(req, res, SESSION_COOKIE, token, SESSION_DAYS * 86400)
}

/** User-Agent から「Mac・Chrome」程度のおおまかな名前だけを作る（UA そのものは保存しない） */
export function deviceLabel(ua: string): string {
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux/.test(ua)
              ? 'Linux'
              : ''
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  return [os, browser].filter(Boolean).join('・') || '不明な端末'
}

export async function currentUser(req: VercelRequest): Promise<(SessionUser & { tokenHash: string }) | null> {
  const token = readCookie(req, SESSION_COOKIE)
  if (!token) return null
  const h = sha256(token)
  const rows = await query<{ id: string; username: string }>(
    `update sessions s set last_seen_at = now(), expires_at = greatest(s.expires_at, now() + interval '${SESSION_DAYS} days')
       from users u
      where s.token_hash = $1 and s.user_id = u.id and s.expires_at > now()
      returning u.id, u.username`,
    [h],
  )
  return rows[0] ? { ...rows[0], tokenHash: h } : null
}

export async function requireUser(req: VercelRequest) {
  const u = await currentUser(req)
  if (!u) throw new HttpError(401, 'ログインしてください')
  return u
}

export async function destroySession(req: VercelRequest, res: VercelResponse) {
  const token = readCookie(req, SESSION_COOKIE)
  if (token) await query(`delete from sessions where token_hash = $1`, [sha256(token)])
  setCookie(req, res, SESSION_COOKIE, '', 0)
}

// ---- 一時的な状態（チャレンジ） ----

export type ChallengePurpose = 'register' | 'login' | 'add-passkey' | 'link-device' | 'link-register' | 'google-login' | 'google-link'

export async function saveChallenge(opts: {
  purpose: ChallengePurpose
  challenge?: string
  userId?: string | null
  data?: Record<string, unknown>
  ttlSec?: number
  id?: string
}): Promise<string> {
  const id = opts.id ?? randomToken(18)
  await query(
    `insert into auth_challenges (id, purpose, challenge, user_id, data, expires_at)
     values ($1, $2, $3, $4, $5, now() + ($6 || ' seconds')::interval)`,
    [id, opts.purpose, opts.challenge ?? '', opts.userId ?? null, JSON.stringify(opts.data ?? {}), String(opts.ttlSec ?? 300)],
  )
  // ついでに期限切れを掃除する
  await query(`delete from auth_challenges where expires_at < now()`)
  return id
}

/** 1 回だけ使える。目的が違う・期限切れなら 400 */
export async function takeChallenge(id: string, purpose: ChallengePurpose) {
  const rows = await query<{ challenge: string; user_id: string | null; data: Record<string, unknown> }>(
    `delete from auth_challenges where id = $1 and purpose = $2 and expires_at > now() returning challenge, user_id, data`,
    [id, purpose],
  )
  if (!rows[0]) throw new HttpError(400, '手続きの有効期限が切れました。もう一度やり直してください')
  return rows[0]
}

// ---- リカバリーコード ----

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // 紛らわしい 0 O 1 I を除く

export function randomCode(len: number): string {
  const bytes = randomBytes(len)
  let s = ''
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length]
  return s
}

/** 表示用 "ABCDE-FGHJK"。照合のときはハイフンと空白を無視し大文字にする */
export const normalizeCode = (c: string) => c.replace(/[\s-]/g, '').toUpperCase()

export async function issueRecoveryCodes(userId: string, n = 10): Promise<string[]> {
  const codes = Array.from({ length: n }, () => {
    const c = randomCode(10)
    return `${c.slice(0, 5)}-${c.slice(5)}`
  })
  await query(`delete from recovery_codes where user_id = $1`, [userId])
  await query(
    `insert into recovery_codes (user_id, code_hash) select $1, unnest($2::text[])`,
    [userId, codes.map((c) => sha256(normalizeCode(c)))],
  )
  return codes
}

const MAX_RECOVERY_FAILURES = 10

/** ユーザー名とリカバリーコードを確かめ、合えばそのコードを使用済みにしてユーザーIDを返す */
export async function useRecoveryCode(username: string, code: string): Promise<string> {
  const users = await query<{ id: string; recovery_failures: number; recovery_failed_at: string | null }>(
    `select id, recovery_failures, recovery_failed_at from users where lower(username) = lower($1)`,
    [username],
  )
  const fail = new HttpError(400, 'ユーザー名かリカバリーコードが違います')
  const u = users[0]
  if (!u) throw fail
  const recent = u.recovery_failed_at && Date.now() - new Date(u.recovery_failed_at).getTime() < 3600e3
  if (recent && u.recovery_failures >= MAX_RECOVERY_FAILURES) {
    throw new HttpError(429, '失敗が続いたため、1時間ほど待ってからやり直してください')
  }
  const h = sha256(normalizeCode(code))
  const used = await query(
    `update recovery_codes set used_at = now() where user_id = $1 and code_hash = $2 and used_at is null returning code_hash`,
    [u.id, h],
  )
  if (!used[0] || !timingSafeEqual(Buffer.from(String(used[0].code_hash)), Buffer.from(h))) {
    await query(
      `update users set recovery_failures = case when recovery_failed_at > now() - interval '1 hour' then recovery_failures + 1 else 1 end,
                        recovery_failed_at = now() where id = $1`,
      [u.id],
    )
    throw fail
  }
  await query(`update users set recovery_failures = 0 where id = $1`, [u.id])
  return u.id
}

export function validateUsername(name: string): string {
  const n = name.normalize('NFKC').trim()
  if (n.length < 2 || n.length > 24) throw new HttpError(400, 'ユーザー名は2〜24文字にしてください')
  if (!/^[\p{L}\p{N}_\-.]+$/u.test(n)) throw new HttpError(400, 'ユーザー名に使えるのは文字・数字・_ - . です')
  return n
}
