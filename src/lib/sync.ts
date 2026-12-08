// サーバーとの同期。手元の変更（outbox）を送ってから、サーバーの新しい変更を受け取る。

import { ackChanges, applyRemote, getLocal, onLocalChange, pendingChanges, setLocal, type Kind } from './db'

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export interface SyncResult {
  pushed: number
  pulled: number
}

export class SyncError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function json(r: Response) {
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new SyncError(r.status, (body as { error?: string }).error ?? `同期に失敗しました (${r.status})`)
  return body
}

let running: Promise<SyncResult> | null = null

export function syncNow(f: Fetch = fetch): Promise<SyncResult> {
  if (!running) running = doSync(f).finally(() => (running = null))
  return running
}

async function doSync(f: Fetch): Promise<SyncResult> {
  let pushed = 0
  for (;;) {
    const { entries, changes } = await pendingChanges(200)
    if (entries.length === 0) break
    await json(await f('/api/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ changes }) }))
    await ackChanges(entries)
    pushed += entries.length
  }
  let pulled = 0
  let since = await getLocal<number>('syncCursor', 0)
  for (;;) {
    const r = (await json(await f(`/api/sync?since=${since}`))) as {
      changes: { kind: Kind; id: string; data: unknown }[]
      cursor: number
      more: boolean
    }
    await applyRemote(r.changes)
    pulled += r.changes.length
    since = r.cursor
    await setLocal('syncCursor', since)
    if (!r.more) break
  }
  await setLocal('lastSyncAt', new Date().toISOString())
  return { pushed, pulled }
}

/** 手元が変わったら少し待って送る。定期的にサーバーの変更も取りに行く */
export function startAutoSync(onError: (e: unknown) => void, onDone?: (r: SyncResult) => void) {
  let timer: number | undefined
  const run = () =>
    syncNow()
      .then((r) => onDone?.(r))
      .catch(onError)
  const schedule = () => {
    clearTimeout(timer)
    timer = window.setTimeout(run, 1500)
  }
  const off = onLocalChange(schedule)
  const interval = window.setInterval(run, 60_000)
  const onFocus = () => document.visibilityState === 'visible' && run()
  document.addEventListener('visibilitychange', onFocus)
  window.addEventListener('online', run)
  run()
  return () => {
    off()
    clearTimeout(timer)
    clearInterval(interval)
    document.removeEventListener('visibilitychange', onFocus)
    window.removeEventListener('online', run)
  }
}
