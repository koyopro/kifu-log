import { liveQuery, type Subscription } from 'dexie'
import { onScopeDispose, shallowRef, watch, type Ref, type WatchSource } from 'vue'

/** IndexedDB の内容を追いかける ref。中身が変わると自動で読み直す */
export function useLive<T>(query: () => T | Promise<T>, deps: WatchSource[] = []): Ref<T | undefined> {
  const value = shallowRef<T>()
  let sub: Subscription | null = null
  const start = () => {
    sub?.unsubscribe()
    sub = liveQuery(query).subscribe({
      next: (v) => (value.value = v),
      error: (e) => console.error(e),
    })
  }
  if (deps.length) watch(deps, start, { immediate: true })
  else start()
  onScopeDispose(() => sub?.unsubscribe())
  return value
}
