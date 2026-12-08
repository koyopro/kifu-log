import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

/** 要素の幅を追いかける（グラフの描画用） */
export function useWidth(el: Ref<HTMLElement | null>, fallback = 600) {
  const width = ref(fallback)
  let ro: ResizeObserver | null = null
  onMounted(() => {
    if (!el.value) return
    width.value = Math.max(200, el.value.getBoundingClientRect().width)
    ro = new ResizeObserver((es) => (width.value = Math.max(200, es[0].contentRect.width)))
    ro.observe(el.value)
  })
  onBeforeUnmount(() => ro?.disconnect())
  return width
}

const toastMsg = ref('')
let timer: number | undefined
export function toast(msg: string) {
  toastMsg.value = msg
  clearTimeout(timer)
  timer = window.setTimeout(() => (toastMsg.value = ''), 4000)
}
export const useToast = () => toastMsg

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

export function ago(iso: string) {
  const m = (Date.now() - new Date(iso).getTime()) / 60000
  if (m < 1) return 'たった今'
  if (m < 60) return `${Math.round(m)}分前`
  if (m < 60 * 24) return `${Math.round(m / 60)}時間前`
  const d = Math.round(m / 60 / 24)
  return d === 1 ? '昨日' : `${d}日前`
}
