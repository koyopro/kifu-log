/**
 * 認証まわりをまとめた 1 つの関数（Vercel の関数の数を増やさないため）。
 * /api/auth/<action> の action で振り分ける。
 */
import type { VercelRequest, VercelResponse } from '@vercel/node'
import {
  createSession,
  currentUser,
  destroySession,
  issueRecoveryCodes,
  normalizeCode,
  randomCode,
  randomToken,
  requireUser,
  saveChallenge,
  sha256,
  takeChallenge,
  useRecoveryCode,
  validateUsername,
} from '../_lib/auth.js'
import { query } from '../_lib/db.js'
import { exchangeGoogleCode, googleAuthUrl, googleConfigured } from '../_lib/google.js'
import { allow, HttpError, jsonBody, route, siteOf, str } from '../_lib/http.js'
import { authenticationOptions, registrationOptions, savePasskey, verifyAuthentication, verifyRegistration } from '../_lib/passkeys.js'

type Ctx = { req: VercelRequest; res: VercelResponse; body: Record<string, unknown> }
type Action = (c: Ctx) => Promise<unknown>

const LINK_TTL_SEC = 600

async function me({ req }: Ctx) {
  const u = await currentUser(req)
  if (!u) return { user: null, googleAvailable: googleConfigured() }
  const [passkeys, sessions, google, codes] = await Promise.all([
    query(`select id, name, backed_up, created_at, last_used_at from passkeys where user_id = $1 order by created_at`, [u.id]),
    query<{ token_hash: string; label: string; created_at: string; last_seen_at: string }>(
      `select token_hash, label, created_at, last_seen_at from sessions where user_id = $1 and expires_at > now() order by last_seen_at desc`,
      [u.id],
    ),
    query(`select 1 from google_links where user_id = $1`, [u.id]),
    query<{ n: string }>(`select count(*) as n from recovery_codes where user_id = $1 and used_at is null`, [u.id]),
  ])
  return {
    user: { id: u.id, username: u.username },
    passkeys,
    sessions: sessions.map((s) => ({
      id: s.token_hash.slice(0, 16),
      label: s.label,
      createdAt: s.created_at,
      lastSeenAt: s.last_seen_at,
      current: s.token_hash === u.tokenHash,
    })),
    googleLinked: google.length > 0,
    googleAvailable: googleConfigured(),
    recoveryCodesLeft: Number(codes[0]?.n ?? 0),
  }
}

async function registerOptions({ req, body }: Ctx) {
  const username = validateUsername(str(body, 'username', 100))
  const taken = await query(`select 1 from users where lower(username) = lower($1)`, [username])
  if (taken.length) throw new HttpError(409, 'このユーザー名は使われています')
  const { rpID } = siteOf(req)
  const webauthnUserId = randomToken(16)
  const options = await registrationOptions({ rpID, username, webauthnUserId })
  const challengeId = await saveChallenge({ purpose: 'register', challenge: options.challenge, data: { username, webauthnUserId } })
  return { challengeId, options }
}

async function registerVerify({ req, res, body }: Ctx) {
  const ch = await takeChallenge(str(body, 'challengeId'), 'register')
  const { rpID, origin } = siteOf(req)
  const info = await verifyRegistration({ response: body.response, challenge: ch.challenge, rpID, origin })
  const username = String(ch.data.username)
  let userId: string
  try {
    const rows = await query<{ id: string }>(`insert into users (username, webauthn_user_id) values ($1, $2) returning id`, [
      username,
      String(ch.data.webauthnUserId),
    ])
    userId = rows[0].id
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'このユーザー名は使われています')
    throw e
  }
  await savePasskey(userId, info, typeof body.name === 'string' ? body.name : '')
  const recoveryCodes = await issueRecoveryCodes(userId)
  await createSession(req, res, userId)
  return { ok: true, recoveryCodes }
}

async function loginOptions({ req }: Ctx) {
  const { rpID } = siteOf(req)
  const options = await authenticationOptions(rpID)
  const challengeId = await saveChallenge({ purpose: 'login', challenge: options.challenge })
  return { challengeId, options }
}

async function loginVerify({ req, res, body }: Ctx) {
  const ch = await takeChallenge(str(body, 'challengeId'), 'login')
  const { rpID, origin } = siteOf(req)
  const userId = await verifyAuthentication({ response: body.response, challenge: ch.challenge, rpID, origin })
  await createSession(req, res, userId)
  return { ok: true }
}

async function logout({ req, res }: Ctx) {
  await destroySession(req, res)
  return { ok: true }
}

async function existingCredentials(userId: string) {
  return query<{ id: string; transports: string[] }>(`select id, transports from passkeys where user_id = $1`, [userId])
}

/** ログイン中の端末でパスキーを足す */
async function passkeyOptions({ req }: Ctx) {
  const u = await requireUser(req)
  const { rpID } = siteOf(req)
  const w = await query<{ webauthn_user_id: string }>(`select webauthn_user_id from users where id = $1`, [u.id])
  const options = await registrationOptions({ rpID, username: u.username, webauthnUserId: w[0].webauthn_user_id, exclude: await existingCredentials(u.id) })
  const challengeId = await saveChallenge({ purpose: 'add-passkey', challenge: options.challenge, userId: u.id })
  return { challengeId, options }
}

async function passkeyVerify({ req, body }: Ctx) {
  const u = await requireUser(req)
  const ch = await takeChallenge(str(body, 'challengeId'), 'add-passkey')
  if (ch.user_id !== u.id) throw new HttpError(403, '別のユーザーの手続きです')
  const { rpID, origin } = siteOf(req)
  const info = await verifyRegistration({ response: body.response, challenge: ch.challenge, rpID, origin })
  await savePasskey(u.id, info, typeof body.name === 'string' ? body.name : '')
  return { ok: true }
}

async function passkeyRename({ req, body }: Ctx) {
  const u = await requireUser(req)
  await query(`update passkeys set name = $3 where id = $1 and user_id = $2`, [str(body, 'id', 1000), u.id, String(body.name ?? '').slice(0, 60)])
  return { ok: true }
}

async function passkeyDelete({ req, body }: Ctx) {
  const u = await requireUser(req)
  const n = await query<{ n: string }>(`select count(*) as n from passkeys where user_id = $1`, [u.id])
  if (Number(n[0].n) <= 1) throw new HttpError(400, '最後のパスキーは削除できません。先に別の端末のパスキーを登録してください')
  await query(`delete from passkeys where id = $1 and user_id = $2`, [str(body, 'id', 1000), u.id])
  return { ok: true }
}

async function recoveryLogin({ req, res, body }: Ctx) {
  const userId = await useRecoveryCode(str(body, 'username', 100), str(body, 'code', 40))
  await createSession(req, res, userId)
  return { ok: true }
}

async function recoveryRegenerate({ req }: Ctx) {
  const u = await requireUser(req)
  return { recoveryCodes: await issueRecoveryCodes(u.id) }
}

/** ログイン済みの端末で「端末を追加」のコードを発行する */
async function linkCreate({ req }: Ctx) {
  const u = await requireUser(req)
  const raw = randomCode(8)
  await query(`delete from auth_challenges where purpose = 'link-device' and user_id = $1`, [u.id])
  await saveChallenge({ purpose: 'link-device', id: `link:${sha256(raw)}`, userId: u.id, ttlSec: LINK_TTL_SEC })
  return { code: `${raw.slice(0, 4)}-${raw.slice(4)}`, expiresInSec: LINK_TTL_SEC }
}

/** 新しい端末でコードを入れると、その端末用のパスキー登録が始まる */
async function linkRedeem({ req, body }: Ctx) {
  const ch = await takeChallenge(`link:${sha256(normalizeCode(str(body, 'code', 20)))}`, 'link-device').catch(() => {
    throw new HttpError(400, 'コードが違うか、有効期限（10分）が切れています')
  })
  const userId = ch.user_id!
  const u = await query<{ username: string; webauthn_user_id: string }>(`select username, webauthn_user_id from users where id = $1`, [userId])
  const { rpID } = siteOf(req)
  const options = await registrationOptions({
    rpID,
    username: u[0].username,
    webauthnUserId: u[0].webauthn_user_id,
    exclude: await existingCredentials(userId),
  })
  const challengeId = await saveChallenge({ purpose: 'link-register', challenge: options.challenge, userId })
  return { challengeId, options, username: u[0].username }
}

async function linkVerify({ req, res, body }: Ctx) {
  const ch = await takeChallenge(str(body, 'challengeId'), 'link-register')
  const { rpID, origin } = siteOf(req)
  const info = await verifyRegistration({ response: body.response, challenge: ch.challenge, rpID, origin })
  await savePasskey(ch.user_id!, info, typeof body.name === 'string' ? body.name : '')
  await createSession(req, res, ch.user_id!)
  return { ok: true }
}

async function sessionDelete({ req, body }: Ctx) {
  const u = await requireUser(req)
  const id = str(body, 'id', 64)
  await query(`delete from sessions where user_id = $1 and left(token_hash, 16) = $2`, [u.id, id])
  return { ok: true }
}

async function googleStart({ req, res }: Ctx) {
  if (!googleConfigured()) throw new HttpError(404, 'Google ログインは設定されていません')
  const mode = req.query.mode === 'link' ? 'link' : 'login'
  const { origin } = siteOf(req)
  let userId: string | null = null
  if (mode === 'link') userId = (await requireUser(req)).id
  const state = await saveChallenge({ purpose: mode === 'link' ? 'google-link' : 'google-login', userId, ttlSec: 600 })
  res.redirect(302, googleAuthUrl(origin, state))
}

async function googleCallback({ req, res }: Ctx) {
  const { origin } = siteOf(req)
  const back = (q: string) => res.redirect(302, `${origin}/${q}`)
  const state = String(req.query.state ?? '')
  const code = String(req.query.code ?? '')
  if (!state || !code) return back('login?google=cancel')
  let ch: Awaited<ReturnType<typeof takeChallenge>>
  let mode: 'login' | 'link' = 'login'
  try {
    ch = await takeChallenge(state, 'google-link')
    mode = 'link'
  } catch {
    try {
      ch = await takeChallenge(state, 'google-login')
    } catch {
      return back('login?google=expired')
    }
  }
  const subHash = await exchangeGoogleCode(origin, code)
  if (mode === 'link') {
    const other = await query<{ user_id: string }>(`select user_id from google_links where sub_hash = $1`, [subHash])
    if (other[0] && other[0].user_id !== ch.user_id) return back('settings?google=used')
    await query(
      `insert into google_links (sub_hash, user_id) values ($1, $2) on conflict (user_id) do update set sub_hash = excluded.sub_hash`,
      [subHash, ch.user_id],
    )
    return back('settings?google=linked')
  }
  const link = await query<{ user_id: string }>(`select user_id from google_links where sub_hash = $1`, [subHash])
  if (!link[0]) return back('login?google=notlinked')
  await createSession(req, res, link[0].user_id)
  return back('')
}

async function googleUnlink({ req }: Ctx) {
  const u = await requireUser(req)
  await query(`delete from google_links where user_id = $1`, [u.id])
  return { ok: true }
}

async function deleteAccount({ req, res, body }: Ctx) {
  const u = await requireUser(req)
  if (str(body, 'username', 100) !== u.username) throw new HttpError(400, '確認のユーザー名が違います')
  await query(`delete from users where id = $1`, [u.id])
  await destroySession(req, res)
  return { ok: true }
}

const POST: Record<string, Action> = {
  'register-options': registerOptions,
  'register-verify': registerVerify,
  'login-options': loginOptions,
  'login-verify': loginVerify,
  logout,
  'passkey-options': passkeyOptions,
  'passkey-verify': passkeyVerify,
  'passkey-rename': passkeyRename,
  'passkey-delete': passkeyDelete,
  'recovery-login': recoveryLogin,
  'recovery-regenerate': recoveryRegenerate,
  'link-create': linkCreate,
  'link-redeem': linkRedeem,
  'link-verify': linkVerify,
  'session-delete': sessionDelete,
  'google-unlink': googleUnlink,
  'delete-account': deleteAccount,
}
const GET: Record<string, Action> = {
  me,
  'google-start': googleStart,
  'google-callback': googleCallback,
}

export default route(async (req, res) => {
  const method = allow(req, ['GET', 'POST'])
  const action = String(req.query.action ?? '')
  const fn = (method === 'GET' ? GET : POST)[action]
  if (!fn) throw new HttpError(404, '見つかりません')
  // 別サイトからのフォーム送信を防ぐ（POST は JSON だけ受け付ける）
  if (method === 'POST' && !String(req.headers['content-type'] ?? '').includes('application/json')) {
    throw new HttpError(415, 'JSON で送ってください')
  }
  return fn({ req, res, body: method === 'POST' ? jsonBody(req) : {} })
})
