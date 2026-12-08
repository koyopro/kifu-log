import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import authHandler from '../../api/auth/[action]'
import syncHandler from '../../api/sync'
import { Client, connectTestDb, SoftAuthenticator } from './helpers'
import type pg from 'pg'

let pool: pg.Pool | null = null
beforeAll(async () => {
  pool = await connectTestDb()
})
afterAll(async () => {
  await pool?.end()
})

const handlers = { auth: authHandler, sync: syncHandler } as never
const client = () => new Client(handlers)

async function signUp(username: string) {
  const c = client()
  const dev = new SoftAuthenticator()
  const o = await c.call('/api/auth/register-options', { body: { username } })
  expect(o.statusCode, JSON.stringify(o.body)).toBe(200)
  const v = await c.call('/api/auth/register-verify', { body: { challengeId: o.body.challengeId, response: dev.register(o.body.options), name: 'Mac' } })
  expect(v.statusCode, JSON.stringify(v.body)).toBe(200)
  return { c, dev, codes: v.body.recoveryCodes as string[] }
}

describe.skipIf(!process.env.CI && !process.env.TEST_PG)('認証（ローカル Postgres が必要: TEST_PG=1）', () => {
  it('パスキーで登録してログインできる', async () => {
    const { c, dev, codes } = await signUp('yoshi')
    expect(codes).toHaveLength(10)
    const me = await c.call('/api/auth/me')
    expect(me.body.user.username).toBe('yoshi')
    expect(me.body.passkeys).toHaveLength(1)
    expect(me.body.recoveryCodesLeft).toBe(10)
    expect(me.body.sessions[0].label).toBe('Mac・Chrome')

    await c.call('/api/auth/logout', { body: {} })
    expect((await c.call('/api/auth/me')).body.user).toBeNull()

    const o = await c.call('/api/auth/login-options', { body: {} })
    const v = await c.call('/api/auth/login-verify', { body: { challengeId: o.body.challengeId, response: dev.login(o.body.options) } })
    expect(v.statusCode, JSON.stringify(v.body)).toBe(200)
    expect((await c.call('/api/auth/me')).body.user.username).toBe('yoshi')
  })

  it('ユーザー名は重複できない（大文字小文字も区別しない）', async () => {
    await signUp('taken')
    const r = await client().call('/api/auth/register-options', { body: { username: 'TAKEN' } })
    expect(r.statusCode).toBe(409)
  })

  it('チャレンジは1回しか使えない', async () => {
    const { dev } = await signUp('once')
    const c = client()
    const o = await c.call('/api/auth/login-options', { body: {} })
    const resp = dev.login(o.body.options)
    expect((await c.call('/api/auth/login-verify', { body: { challengeId: o.body.challengeId, response: resp } })).statusCode).toBe(200)
    expect((await c.call('/api/auth/login-verify', { body: { challengeId: o.body.challengeId, response: resp } })).statusCode).toBe(400)
  })

  it('別サイトのオリジンからの応答は通らない', async () => {
    const { dev } = await signUp('origin')
    const c = client()
    const o = await c.call('/api/auth/login-options', { body: {} })
    const r = await c.call('/api/auth/login-verify', { body: { challengeId: o.body.challengeId, response: dev.login(o.body.options, 'https://evil.example') } })
    expect(r.statusCode).toBe(400)
  })

  it('リカバリーコードは1回だけ使える', async () => {
    const { codes } = await signUp('recover')
    const c = client()
    expect((await c.call('/api/auth/recovery-login', { body: { username: 'recover', code: codes[0].toLowerCase().replace('-', ' ') } })).statusCode).toBe(200)
    expect((await c.call('/api/auth/me')).body.recoveryCodesLeft).toBe(9)
    const c2 = client()
    expect((await c2.call('/api/auth/recovery-login', { body: { username: 'recover', code: codes[0] } })).statusCode).toBe(400)
    expect((await c2.call('/api/auth/recovery-login', { body: { username: 'recover', code: 'AAAAA-AAAAA' } })).statusCode).toBe(400)
  })

  it('端末を追加: コードを入れて新しい端末のパスキーを登録する', async () => {
    const { c } = await signUp('multi')
    const link = await c.call('/api/auth/link-create', { body: {} })
    expect(link.body.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    const phone = client()
    const phoneKey = new SoftAuthenticator()
    const r = await phone.call('/api/auth/link-redeem', { body: { code: link.body.code } })
    expect(r.statusCode, JSON.stringify(r.body)).toBe(200)
    expect(r.body.username).toBe('multi')
    const v = await phone.call('/api/auth/link-verify', { body: { challengeId: r.body.challengeId, response: phoneKey.register(r.body.options), name: 'iPhone' } })
    expect(v.statusCode, JSON.stringify(v.body)).toBe(200)
    const me = await phone.call('/api/auth/me')
    expect(me.body.user.username).toBe('multi')
    expect(me.body.passkeys).toHaveLength(2)
    // コードは使い切り
    expect((await client().call('/api/auth/link-redeem', { body: { code: link.body.code } })).statusCode).toBe(400)
  })

  it('最後のパスキーは消せない', async () => {
    const { c } = await signUp('lastkey')
    const me = await c.call('/api/auth/me')
    const r = await c.call('/api/auth/passkey-delete', { body: { id: me.body.passkeys[0].id } })
    expect(r.statusCode).toBe(400)
  })

  it('同期: 送った変更を別の端末で受け取る', async () => {
    const { c } = await signUp('syncer')
    const link = await c.call('/api/auth/link-create', { body: {} })
    const other = client()
    const r = await other.call('/api/auth/link-redeem', { body: { code: link.body.code } })
    await other.call('/api/auth/link-verify', { body: { challengeId: r.body.challengeId, response: new SoftAuthenticator().register(r.body.options) } })

    const p = await c.call('/api/sync', {
      body: {
        changes: [
          { kind: 'game', id: 'g1', data: { opponentName: 'A' } },
          { kind: 'game', id: 'g2', data: { opponentName: 'B' } },
          { kind: 'game', id: 'g1', data: { opponentName: 'A2' } },
        ],
      },
    })
    expect(p.statusCode, JSON.stringify(p.body)).toBe(200)
    const got = await other.call('/api/sync', { query: { since: '0' } })
    expect(got.body.changes.map((x: { id: string }) => x.id).sort()).toEqual(['g1', 'g2'])
    expect(got.body.changes.find((x: { id: string }) => x.id === 'g1').data.opponentName).toBe('A2')
    // 書いた直後の行は cursor を進めない（並行書き込みの取りこぼし対策）
    expect(got.body.cursor).toBe(0)

    await c.call('/api/sync', { body: { changes: [{ kind: 'game', id: 'g2', data: null }] } })
    const got2 = await other.call('/api/sync', { query: { since: '0' } })
    expect(got2.body.changes.find((x: { id: string }) => x.id === 'g2').data).toBeNull()

    // 他人のデータは見えない
    const stranger = (await signUp('stranger')).c
    expect((await stranger.call('/api/sync', { query: { since: '0' } })).body.changes).toHaveLength(0)
  })

  it('ログインしていなければ同期できない', async () => {
    expect((await client().call('/api/sync', { query: { since: '0' } })).statusCode).toBe(401)
  })

  it('アカウント削除でデータも消える', async () => {
    const { c } = await signUp('bye')
    await c.call('/api/sync', { body: { changes: [{ kind: 'game', id: 'x', data: {} }] } })
    expect((await c.call('/api/auth/delete-account', { body: { username: 'bye' } })).statusCode).toBe(200)
    const n = await pool!.query(`select count(*)::int as n from records r join users u on u.id = r.user_id where u.username = 'bye'`)
    expect(n.rows[0].n).toBe(0)
  })
})
