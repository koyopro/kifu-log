/**
 * Google ログインの紐付け（希望者だけ）。
 * scope は openid だけにして、メールアドレス・名前・写真は受け取らない。
 * 受け取る識別子(sub)もハッシュにして保存する。
 */
import { HttpError } from './http.js'
import { sha256 } from './auth.js'

export function googleConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)
}

export function googleAuthUrl(origin: string, state: string): string {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? '',
    redirect_uri: `${origin}/api/auth/google-callback`,
    response_type: 'code',
    scope: 'openid',
    state,
    prompt: 'select_account',
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`
}

type Fetch = typeof fetch

/** 認可コードを交換して sub のハッシュを返す */
export async function exchangeGoogleCode(origin: string, code: string, f: Fetch = fetch): Promise<string> {
  const r = await f('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID ?? '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
      redirect_uri: `${origin}/api/auth/google-callback`,
      grant_type: 'authorization_code',
    }),
  })
  if (!r.ok) throw new HttpError(400, 'Google での確認に失敗しました')
  const j = (await r.json()) as { id_token?: string }
  if (!j.id_token) throw new HttpError(400, 'Google から識別子を受け取れませんでした')
  // トークンエンドポイントから TLS で直接受け取った ID トークンなので署名検証は省ける（OpenID Connect Core 3.1.3.7）
  const payload = JSON.parse(Buffer.from(j.id_token.split('.')[1] ?? '', 'base64url').toString()) as {
    iss?: string
    aud?: string
    sub?: string
    exp?: number
  }
  if (!payload.sub || payload.aud !== process.env.GOOGLE_CLIENT_ID || !/^(https:\/\/)?accounts\.google\.com$/.test(payload.iss ?? '')) {
    throw new HttpError(400, 'Google の応答を確認できませんでした')
  }
  if (payload.exp && payload.exp * 1000 < Date.now()) throw new HttpError(400, 'Google の応答の期限が切れています')
  return sha256(`google:${payload.sub}`)
}
