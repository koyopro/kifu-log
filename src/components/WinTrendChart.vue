<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useWidth } from '../composables/ui'
import { rollingWinRate } from '../lib/stats'
import type { Game } from '../lib/types'

const props = defineProps<{ games: Game[]; globalIndex: Map<string, number>; xMode: 'count' | 'date' }>()
const router = useRouter()
const el = ref<HTMLElement | null>(null)
const W = useWidth(el)
const H = 240
const L = 40
const R = 14
const T = 10
const B = 44
const n = computed(() => props.games.length)
const t0 = computed(() => (n.value ? new Date(props.games[0].playedAt).getTime() : 0))
const t1 = computed(() => (n.value ? new Date(props.games[n.value - 1].playedAt).getTime() : 0))
const x = (i: number) =>
  props.xMode === 'date'
    ? L + ((W.value - L - R) * (new Date(props.games[i].playedAt).getTime() - t0.value)) / Math.max(1, t1.value - t0.value)
    : L + ((W.value - L - R) * i) / Math.max(1, n.value - 1)
const y = (v: number) => T + (H - T - B) * (1 - (v - 0.2) / 0.6)
const cy = (v: number) => y(Math.max(0.2, Math.min(0.8, v)))
const r20 = computed(() => rollingWinRate(props.games, 20))
const r50 = computed(() => rollingWinRate(props.games, 50))
function path(arr: (number | null)[], from: number) {
  let d = ''
  let pen = false
  arr.forEach((v, i) => {
    if (v == null || i < from) return
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${cy(v).toFixed(1)} `
    pen = true
  })
  return d
}
const bw = computed(() => Math.max(1, (W.value - L - R) / Math.max(1, n.value) - 0.6))
const step = computed(() => Math.max(1, Math.round(n.value / 6)))
const last = computed(() => r20.value[n.value - 1] ?? null)
const dateTicks = computed(() =>
  [0, 0.25, 0.5, 0.75, 1].map((r) => {
    const t = new Date(t0.value + (t1.value - t0.value) * r)
    return { r, label: `${t.getMonth() + 1}/${t.getDate()}` }
  }),
)
</script>
<template>
  <div ref="el">
    <div v-if="!n" class="empty">対象の対局がありません</div>
    <svg v-else :width="W" :height="H">
      <g v-for="v in [0.2, 0.35, 0.5, 0.65, 0.8]" :key="v">
        <line :x1="L" :x2="W - R" :y1="y(v)" :y2="y(v)" stroke="#eee7d8" />
        <text :x="L - 8" :y="y(v) + 4" text-anchor="end" font-size="11" fill="#8a857a">{{ Math.round(v * 100) }}%</text>
      </g>
      <line :x1="L" :x2="W - R" :y1="y(0.5)" :y2="y(0.5)" stroke="#c2473a" stroke-dasharray="4 4" opacity="0.5" />
      <path v-if="n >= 50" :d="path(r50, 15)" fill="none" stroke="#9bb3b6" stroke-width="2" />
      <path :d="path(r20, Math.min(8, n - 1))" fill="none" stroke="#1f2a2e" stroke-width="2.5" stroke-linejoin="round" />
      <template v-for="(g, i) in games" :key="g.id">
        <rect
          v-if="g.outcome === 'win' || g.outcome === 'loss'"
          :x="x(i) - bw / 2"
          :y="g.outcome === 'win' ? H - B + 8 : H - B + 16"
          :width="bw"
          height="8"
          :fill="g.outcome === 'win' ? '#2f8a5b' : '#c2473a'"
          opacity="0.8"
          style="cursor: pointer"
          @click="router.push(`/games/${g.id}`)"
        >
          <title>{{ globalIndex.get(g.id) }}局目 vs {{ g.opponentName }}</title>
        </rect>
      </template>
      <template v-if="xMode === 'count'">
        <template v-for="(g, i) in games" :key="'t' + g.id">
          <text v-if="i % step === 0 || i === n - 1" :x="x(i)" :y="H - 4" :text-anchor="i === n - 1 ? 'end' : 'middle'" font-size="11" fill="#8a857a">
            {{ globalIndex.get(g.id) }}{{ i === n - 1 ? '局目' : '' }}
          </text>
        </template>
      </template>
      <template v-else>
        <text v-for="t in dateTicks" :key="t.r" :x="L + (W - L - R) * t.r" :y="H - 4" :text-anchor="t.r === 1 ? 'end' : t.r === 0 ? 'start' : 'middle'" font-size="11" fill="#8a857a">
          {{ t.label }}
        </text>
      </template>
      <g v-if="last != null">
        <circle :cx="x(n - 1)" :cy="cy(last)" r="4" fill="#fff" stroke="#1f2a2e" stroke-width="2" />
        <rect :x="x(n - 1) - 112" :y="cy(last) - 30" width="104" height="20" rx="4" fill="#1f2a2e" />
        <text :x="x(n - 1) - 60" :y="cy(last) - 16" text-anchor="middle" font-size="11" fill="#fff">直近20局 {{ Math.round(last * 100) }}%</text>
      </g>
    </svg>
  </div>
</template>
