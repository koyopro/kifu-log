/** パスキー（WebAuthn）の登録とログインの検証 */
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { query } from './db.js'
import { HttpError } from './http.js'

export const RP_NAME = '碁録'

export async function registrationOptions(opts: {
  rpID: string
  username: string
  webauthnUserId: string
  exclude?: { id: string; transports: string[] }[]
}) {
  return generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: opts.rpID,
    userName: opts.username,
    userDisplayName: opts.username,
    userID: Buffer.from(opts.webauthnUserId, 'base64url'),
    attestationType: 'none',
    excludeCredentials: opts.exclude,
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  })
}

export async function verifyRegistration(opts: {
  response: unknown
  challenge: string
  rpID: string
  origin: string
}) {
  let v
  try {
    v = await verifyRegistrationResponse({
      response: opts.response as RegistrationResponseJSON,
      expectedChallenge: opts.challenge,
      expectedOrigin: opts.origin,
      expectedRPID: opts.rpID,
      requireUserVerification: false,
    })
  } catch (e) {
    throw new HttpError(400, `パスキーを確認できませんでした（${(e as Error).message}）`)
  }
  if (!v.verified) throw new HttpError(400, 'パスキーを確認できませんでした')
  return v.registrationInfo
}

export async function savePasskey(userId: string, info: Awaited<ReturnType<typeof verifyRegistration>>, name: string) {
  const c = info.credential
  await query(
    `insert into passkeys (id, user_id, public_key, counter, transports, name, backed_up) values ($1, $2, $3, $4, $5, $6, $7)`,
    [c.id, userId, Buffer.from(c.publicKey), c.counter, c.transports ?? [], name.slice(0, 60), info.credentialBackedUp],
  )
}

export async function authenticationOptions(rpID: string) {
  // ユーザー名を聞かずに、端末にあるパスキーから選んでもらう（discoverable credential）
  return generateAuthenticationOptions({ rpID, userVerification: 'preferred' })
}

/** ログインの応答を確かめてユーザーIDを返す */
export async function verifyAuthentication(opts: { response: unknown; challenge: string; rpID: string; origin: string }): Promise<string> {
  const resp = opts.response as AuthenticationResponseJSON
  if (!resp || typeof resp.id !== 'string') throw new HttpError(400, 'パスキーの応答がありません')
  const rows = await query<{ id: string; user_id: string; public_key: Buffer | Uint8Array | string; counter: string | number; transports: string[] }>(
    `select id, user_id, public_key, counter, transports from passkeys where id = $1`,
    [resp.id],
  )
  const pk = rows[0]
  if (!pk) throw new HttpError(400, 'このパスキーは登録されていません（削除されたか、別のサイトのものです）')
  let v
  try {
    v = await verifyAuthenticationResponse({
      response: resp,
      expectedChallenge: opts.challenge,
      expectedOrigin: opts.origin,
      expectedRPID: opts.rpID,
      requireUserVerification: false,
      credential: { id: pk.id, publicKey: toBytes(pk.public_key), counter: Number(pk.counter), transports: pk.transports },
    })
  } catch (e) {
    throw new HttpError(400, `パスキーを確認できませんでした（${(e as Error).message}）`)
  }
  if (!v.verified) throw new HttpError(400, 'パスキーを確認できませんでした')
  await query(`update passkeys set counter = $2, last_used_at = now() where id = $1`, [pk.id, v.authenticationInfo.newCounter])
  return pk.user_id
}

/** Neon の HTTP ドライバは bytea を "\\x..." の文字列で返すことがある */
function toBytes(v: Buffer | Uint8Array | string): Uint8Array<ArrayBuffer> {
  if (typeof v === 'string') return new Uint8Array(Buffer.from(v.startsWith('\\x') ? v.slice(2) : v, 'hex'))
  return new Uint8Array(v)
}
