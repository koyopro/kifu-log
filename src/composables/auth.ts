// ログイン状態と、パスキー・リカバリーコード・端末追加の手続き（画面側）

import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { ref } from 'vue'
import { clearLocalData, getLocal, setLocal } from '../lib/db'

export interface Me {
  user: { id: string; username: string } | null
  passkeys?: { id: string; name: string; backed_up: boolean; created_at: string; last_used_at: string | null }[]
  sessions?: { id: string; label: string; createdAt: string; lastSeenAt: string; current: boolean }[]
  googleLinked?: boolean
  googleAvailable?: boolean
  recoveryCodesLeft?: number
}

export const me = ref<Me | null>(null)
/** サーバーに届かない（オフラインなど）。最後にログインしていたユーザーの控えで動く */
export const offline = ref(false)

export async function api<T = Record<string, unknown>>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/auth/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `エラーが発生しました (${r.status})`)
  return j as T
}

/** ログイン中のユーザーが変わったら、この端末の控えを入れ替える */
async function onUser(userId: string | null) {
  const prev = await getLocal<string | null>('userId', null)
  if (userId && prev && prev !== userId) await clearLocalData()
  if (userId) await setLocal('userId', userId)
}

export async function refreshMe(): Promise<Me> {
  try {
    const m = await api<Me>('me')
    offline.value = false
    me.value = m
    await onUser(m.user?.id ?? null)
    return m
  } catch (e) {
    // 通信できないときは、前回ログインしていたユーザーとして控えを見せる
    const userId = await getLocal<string | null>('userId', null)
    const username = await getLocal<string | null>('username', null)
    if (userId && username && !navigator.onLine) {
      offline.value = true
      me.value = { user: { id: userId, username } }
      return me.value
    }
    throw e
  }
}

function deviceName() {
  const ua = navigator.userAgent
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) return 'Android'
  if (/Mac/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'Windows'
  return 'この端末'
}

function passkeyError(e: unknown): Error {
  const name = (e as { name?: string }).name
  if (name === 'NotAllowedError') return new Error('パスキーの操作が取り消されたか、時間切れになりました')
  if (name === 'InvalidStateError') return new Error('この端末のパスキーはすでに登録されています')
  return e instanceof Error ? e : new Error(String(e))
}

async function remember() {
  const m = await refreshMe()
  if (m.user) await setLocal('username', m.user.username)
}

/** 新規登録。リカバリーコードを返す（このときだけ表示できる） */
export async function register(username: string): Promise<string[]> {
  const o = await api<{ challengeId: string; options: never }>('register-options', { username })
  let response
  try {
    response = await startRegistration({ optionsJSON: o.options })
  } catch (e) {
    throw passkeyError(e)
  }
  const v = await api<{ recoveryCodes: string[] }>('register-verify', { challengeId: o.challengeId, response, name: deviceName() })
  await remember()
  return v.recoveryCodes
}

export async function login() {
  const o = await api<{ challengeId: string; options: never }>('login-options', {})
  let response
  try {
    response = await startAuthentication({ optionsJSON: o.options })
  } catch (e) {
    throw passkeyError(e)
  }
  await api('login-verify', { challengeId: o.challengeId, response })
  await remember()
}

export async function recoveryLogin(username: string, code: string) {
  await api('recovery-login', { username, code })
  await remember()
}

/** ログイン済みの端末で、この端末のパスキーを足す（リカバリーコードで入ったあとなど） */
export async function addPasskey() {
  const o = await api<{ challengeId: string; options: never }>('passkey-options', {})
  let response
  try {
    response = await startRegistration({ optionsJSON: o.options })
  } catch (e) {
    throw passkeyError(e)
  }
  await api('passkey-verify', { challengeId: o.challengeId, response, name: deviceName() })
  await refreshMe()
}

/** 新しい端末で、ログイン済みの端末に出したコードを入れる */
export async function redeemLinkCode(code: string) {
  const o = await api<{ challengeId: string; options: never }>('link-redeem', { code })
  let response
  try {
    response = await startRegistration({ optionsJSON: o.options })
  } catch (e) {
    throw passkeyError(e)
  }
  await api('link-verify', { challengeId: o.challengeId, response, name: deviceName() })
  await remember()
}

export async function logout() {
  await api('logout', {})
  await clearLocalData()
  me.value = { user: null, googleAvailable: me.value?.googleAvailable }
}
