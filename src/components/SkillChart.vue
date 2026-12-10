<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { fmtDay, useWidth } from '../composables/ui'
import { formatRank } from '../lib/rank'
import { movingAverage, PHASE_LABEL } from '../lib/skill'
import type { SkillPoint } from '../lib/stats'
import { SOURCE_LABEL, TIME_CLASS_LABEL, type TimeClass } from '../lib/types'
import { MA_WINDOW, statsOfPhase, TC_COLOR, valueOf, type PhaseKey } from './skillChart'

const props = defineProps<{
  points: SkillPoint[]
  globalIndex: Map<string, number>
  xMode: 'count' | 'date'
  phase: PhaseKey
}>()
const router = useRouter()
const el = ref<HTMLElement | null>(null)
const W = useWidth(el)
const hover = ref<number | null>(null)
const H = 270
const L = 48
const R = 14
const T = 10
const B = 28

const analyzed = computed(() => props.points.filter((p) => p.skill))
const vals = computed(() => analyzed.value.map((p) => valueOf(p, props.phase)))
const reliableVals = computed(() => analyzed.value.map((p, i) => (p.skill!.reliable ? vals.value[i] : null)))
const timeClasses = computed(() => [...new Set(analyzed.value.map((p) => p.game.timeClass))] as TimeClass[])
const overall = computed(() => movingAverage(reliableVals.value, MA_WINDOW))
const byTc = computed(() =>
  timeClasses.value.map((tc) => ({
    tc,
    series: movingAverage(
      analyzed.value.map((p, i) => (p.game.timeClass === tc ? reliableVals.value[i] : null)),
      MA_WINDOW,
    ).map((v, i) => (analyzed.value[i].game.timeClass === tc ? v : null)),
  })),
)

const range = computed(() => {
  // 外れ値（ランダムに打った碁など）で縦軸が伸びないよう、上下 2% は端に寄せて描く
  const present = [...vals.value, ...overall.value].filter((v): v is number => v != null).sort((a, b) => a - b)
  if (!present.length) return { lo: 0, hi: 4 }
  const q = (r: number) => present[Math.min(present.length - 1, Math.max(0, Math.round((present.length - 1) * r)))]
  let lo = Math.floor(q(0.02) - 0.5)
  let hi = Math.ceil(q(0.98) + 0.5)
  if (hi - lo < 4) {
    const c = (hi + lo) / 2
    lo = Math.floor(c - 2)
    hi = Math.ceil(c + 2)
  }
  return { lo, hi }
})
const y = (v: number) => {
  const c = Math.max(range.value.lo, Math.min(range.value.hi, v))
  return T + (H - T - B) * (1 - (c - range.value.lo) / (range.value.hi - range.value.lo))
}
const n = computed(() => analyzed.value.length)
const t0 = computed(() => (n.value ? new Date(analyzed.value[0].game.playedAt).getTime() : 0))
const t1 = computed(() => (n.value ? new Date(analyzed.value[n.value - 1].game.playedAt).getTime() : 0))
function x(i: number) {
  if (props.xMode === 'date') {
    const t = new Date(analyzed.value[i].game.playedAt).getTime()
    return L + ((W.value - L - R) * (t - t0.value)) / Math.max(1, t1.value - t0.value)
  }
  return L + ((W.value - L - R) * i) / Math.max(1, n.value - 1)
}
function path(arr: (number | null)[]) {
  let d = ''
  let pen = false
  arr.forEach((v, i) => {
    if (v == null) return
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `
    pen = true
  })
  return d
}
const ticks = computed(() => {
  const out: number[] = []
  const stepV = Math.max(1, Math.ceil((range.value.hi - range.value.lo) / 9))
  for (let v = range.value.lo; v <= range.value.hi; v += stepV) out.push(v)
  return out
})
const step = computed(() => Math.max(1, Math.round(n.value / 6)))
/** 局数モードでは長く打たなかった期間を点線で示す */
const breaks = computed(() => {
  if (props.xMode !== 'count') return []
  const out: { i: number; label: string }[] = []
  const a = analyzed.value
  for (let i = 1; i < a.length; i++) {
    const p = new Date(a[i - 1].game.playedAt)
    const q = new Date(a[i].game.playedAt)
    const tooClose = out.length > 0 && x(i) - x(out[out.length - 1].i) < 110
    if (q.getTime() - p.getTime() > 10 * 86400e3 && !tooClose) out.push({ i, label: `${p.getMonth() + 1}/${p.getDate()}〜${q.getMonth() + 1}/${q.getDate()} 休み` })
  }
  return out
})
const lastMa = computed(() => overall.value[n.value - 1] ?? null)
const dateTicks = computed(() =>
  [0, 0.2, 0.4, 0.6, 0.8, 1].map((r) => {
    const t = new Date(t0.value + (t1.value - t0.value) * r)
    return { r, label: `${t.getFullYear() % 100}/${t.getMonth() + 1}/${t.getDate()}` }
  }),
)
const hp = computed(() => (hover.value != null ? analyzed.value[hover.value] : null))
const hv = computed(() => (hover.value != null ? vals.value[hover.value] : null))
const tip = computed(() => {
  if (!hp.value || hv.value == null) return null
  const s = statsOfPhase(hp.value, props.phase)
  const g = hp.value.game
  return {
    left: Math.min(W.value - 260, Math.max(0, x(hover.value!) - 90)),
    top: Math.min(H - 80, y(hv.value) + 12),
    head: `${props.globalIndex.get(g.id)}局目 ・ ${fmtDay(g.playedAt)} ・ ${SOURCE_LABEL[g.source]} ・ ${TIME_CLASS_LABEL[g.timeClass]}`,
    est: formatRank(hv.value),
    phase: props.phase === 'all' ? '' : `（${PHASE_LABEL[props.phase]}）`,
    reliable: hp.value.skill!.reliable,
    foot: `vs ${g.opponentName} ・ ${g.outcome === 'win' ? '勝ち' : g.outcome === 'loss' ? '負け' : '—'} ・ 平均損失 ${s.avgLoss.toFixed(2)}目/手${s.matchRate != null ? ` ・ 一致率 ${Math.round(s.matchRate * 100)}%` : ''}`,
  }
})
function band(i: number) {
  const x0 = i === 0 ? L : (x(i - 1) + x(i)) / 2
  const x1 = i === n.value - 1 ? W.value - R : (x(i) + x(i + 1)) / 2
  return { x: x0, w: Math.max(0.5, x1 - x0) }
}
</script>

<template>
  <div ref="el" style="position: relative">
    <div v-if="!n" class="empty">
      解析済みの対局がありません。<br />
      「AI解析」から解析すると、ここに1局ごとの推定棋力が表示されます。
    </div>
    <template v-else>
      <svg :width="W" :height="H" @mouseleave="hover = null">
        <g v-for="v in ticks" :key="v">
          <line :x1="L" :x2="W - R" :y1="y(v)" :y2="y(v)" stroke="#eee7d8" />
          <text :x="L - 8" :y="y(v) + 4" text-anchor="end" font-size="11" fill="#8a857a">{{ v >= 1 ? `${v}段` : `${1 - v}級` }}</text>
        </g>
        <g v-for="b in breaks" :key="'b' + b.i">
          <line :x1="x(b.i) - 2" :x2="x(b.i) - 2" :y1="T" :y2="H - B" stroke="#b3a98f" stroke-dasharray="2 3" />
          <text :x="x(b.i) + 2" :y="H - B - 6" font-size="10" fill="#9a917c">{{ b.label }}</text>
        </g>
        <template v-for="(p, i) in analyzed" :key="p.game.id">
          <circle
            v-if="vals[i] != null"
            :cx="x(i)"
            :cy="y(vals[i]!)"
            :r="hover === i ? 5.5 : 3.6"
            :fill="p.skill!.reliable ? TC_COLOR[p.game.timeClass] : 'none'"
            :stroke="TC_COLOR[p.game.timeClass]"
            :stroke-width="p.skill!.reliable ? 0 : 1.2"
            :opacity="p.skill!.reliable ? 0.55 : 0.45"
          />
        </template>
        <path v-for="s in byTc" :key="s.tc" :d="path(s.series)" fill="none" :stroke="TC_COLOR[s.tc]" stroke-width="3" stroke-linejoin="round" />
        <path :d="path(overall)" fill="none" stroke="#1f2a2e" stroke-width="1.5" stroke-dasharray="5 4" opacity="0.7" />
        <g v-if="lastMa != null">
          <circle :cx="x(n - 1)" :cy="y(lastMa)" r="5" fill="#d9a441" stroke="#1f2a2e" stroke-width="2" />
          <rect :x="x(n - 1) - 108" :y="y(lastMa) - 34" width="100" height="22" rx="4" fill="#1f2a2e" />
          <text :x="x(n - 1) - 58" :y="y(lastMa) - 19" text-anchor="middle" font-size="11" fill="#fff">現在 {{ formatRank(lastMa) }}</text>
        </g>
        <template v-if="xMode === 'count'">
          <template v-for="(p, i) in analyzed" :key="'t' + p.game.id">
            <text v-if="i % step === 0 || i === n - 1" :x="x(i)" :y="H - 8" font-size="11" fill="#8a857a" :text-anchor="i === n - 1 ? 'end' : 'middle'">
              {{ globalIndex.get(p.game.id) }}{{ i === n - 1 ? '局目' : '' }}
            </text>
          </template>
        </template>
        <template v-else>
          <text
            v-for="t in dateTicks"
            :key="t.r"
            :x="L + (W - L - R) * t.r"
            :y="H - 8"
            font-size="11"
            fill="#8a857a"
            :text-anchor="t.r === 1 ? 'end' : t.r === 0 ? 'start' : 'middle'"
          >
            {{ t.label }}
          </text>
        </template>
        <rect
          v-for="(p, i) in analyzed"
          :key="'h' + p.game.id"
          :x="band(i).x"
          :y="T"
          :width="band(i).w"
          :height="H - T - B"
          fill="transparent"
          style="cursor: pointer"
          @mouseenter="hover = i"
          @click="router.push(`/games/${p.game.id}`)"
        />
      </svg>
      <div v-if="tip" class="tip" :style="{ left: tip.left + 'px', top: tip.top + 'px' }">
        <div class="muted">{{ tip.head }}</div>
        <div style="font-size: 14px; font-weight: bold; margin: 2px 0">
          推定 {{ tip.est }}<span style="font-size: 11px; font-weight: normal">{{ tip.phase }}</span>
          <span v-if="!tip.reliable" style="font-size: 11px; font-weight: normal; color: #aaa"> 参考値</span>
        </div>
        <div class="muted">{{ tip.foot }}</div>
      </div>
    </template>
  </div>
</template>
