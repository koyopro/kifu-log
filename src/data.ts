import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { db, setSetting } from './lib/db'
import { DEFAULT_FILTER, sortByDate } from './lib/filter'
import type { Analysis, FilterState, Game } from './lib/types'

/** 全対局（古い順） */
export function useGames(): Game[] | undefined {
  const games = useLiveQuery(() => db.games.toArray(), [])
  return useMemo(() => (games ? sortByDate(games) : undefined), [games])
}

export function useAnalyses(): Map<string, Analysis> {
  const list = useLiveQuery(() => db.analyses.toArray(), [])
  return useMemo(() => new Map((list ?? []).map((a) => [a.gameId, a])), [list])
}

export function useAccounts() {
  return useLiveQuery(() => db.accounts.toArray(), []) ?? []
}

export function useSavedFilters() {
  return useLiveQuery(() => db.savedFilters.toArray(), []) ?? []
}

/** ダッシュボードの集計対象。最後の状態を保存しておく */
export function useCurrentFilter(): [FilterState, (f: FilterState) => void] {
  const stored = useLiveQuery(() => db.settings.get('currentFilter'), [])
  const [local, setLocal] = useState<FilterState | null>(null)
  const value: FilterState = local ?? { ...DEFAULT_FILTER, ...((stored?.value as FilterState | undefined) ?? {}) }
  const set = useCallback((f: FilterState) => {
    setLocal(f)
    void setSetting('currentFilter', f)
  }, [])
  return [value, set]
}

/** "#/game/abc" → ['game','abc'] */
export function useRoute(): string[] {
  const read = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const on = () => setRoute(read())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export function go(path: string) {
  location.hash = '#/' + path
}

export function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null)
  const [w, setW] = useState(600)
  useEffect(() => {
    if (!el) return
    setW(Math.max(200, el.getBoundingClientRect().width))
    const ro = new ResizeObserver((es) => setW(Math.max(200, es[0].contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [setEl, w]
}

let toastTimer: number | undefined
export function toast(msg: string) {
  let el = document.querySelector('.toast') as HTMLDivElement | null
  if (!el) {
    el = document.createElement('div')
    el.className = 'toast'
    document.body.appendChild(el)
  }
  el.textContent = msg
  el.style.display = 'block'
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => el && (el.style.display = 'none'), 3500)
}

export function fmtDate(iso: string, withYear = false) {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  const md = `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`
  return withYear ? `${d.getFullYear()}/${md}` : md
}

export function fmtDay(iso: string) {
  const d = new Date(iso)
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}

export function pct(r: number | null | undefined, digits = 1) {
  return r == null ? '—' : `${(r * 100).toFixed(digits)}%`
}
