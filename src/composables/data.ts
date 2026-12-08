import { computed, ref, watch, type Ref } from 'vue'
import { db, getLocal, setLocal } from '../lib/db'
import { DEFAULT_FILTER, sortByDate } from '../lib/filter'
import type { Analysis, FilterState, Game } from '../lib/types'
import { useLive } from './live'

/** 全対局（古い順） */
export function useGames(): Ref<Game[] | undefined> {
  const raw = useLive(() => db.games.toArray())
  return computed(() => (raw.value ? sortByDate(raw.value) : undefined))
}

export function useAnalyses(): Ref<Map<string, Analysis>> {
  const list = useLive(() => db.analyses.toArray())
  return computed(() => new Map((list.value ?? []).map((a) => [a.gameId, a])))
}

export function useAccounts() {
  const list = useLive(() => db.accounts.toArray())
  return computed(() => list.value ?? [])
}

export function useSavedFilters() {
  const list = useLive(() => db.savedFilters.toArray())
  return computed(() => (list.value ?? []).slice().sort((a, b) => a.name.localeCompare(b.name)))
}

/** ダッシュボードの集計対象。この端末だけに覚えておく（端末ごとに見たいものが違うため） */
export function useCurrentFilter() {
  const filter = ref<FilterState>({ ...DEFAULT_FILTER })
  let loaded = false
  getLocal<Partial<FilterState>>('currentFilter', {}).then((v) => {
    filter.value = { ...DEFAULT_FILTER, ...v }
    loaded = true
  })
  watch(
    filter,
    (v) => {
      if (loaded) void setLocal('currentFilter', JSON.parse(JSON.stringify(v)))
    },
    { deep: true },
  )
  return filter
}

/** 全対局での通し番号（1始まり） */
export function useGlobalIndex(games: Ref<Game[] | undefined>) {
  return computed(() => new Map((games.value ?? []).map((g, i) => [g.id, i + 1])))
}
