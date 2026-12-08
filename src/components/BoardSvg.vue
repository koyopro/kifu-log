<script setup lang="ts">
import { computed } from 'vue'
import { BLACK, EMPTY } from '../lib/board'
import { coordToXY } from '../lib/sgf'

const props = withDefaults(
  defineProps<{
    size: number
    cells: number[]
    px: number
    marks?: { coord: string; color: string; label?: string }[]
    last?: string
  }>(),
  { marks: () => [] },
)
const pad = computed(() => props.px / (props.size + 1))
const st = computed(() => (props.px - 2 * pad.value) / (props.size - 1))
const pos = (i: number) => pad.value + i * st.value
const hoshi = computed(() => (props.size === 19 ? [3, 9, 15] : props.size === 13 ? [3, 6, 9] : props.size === 9 ? [2, 4, 6] : []))
const stones = computed(() =>
  props.cells.flatMap((c, i) => (c === EMPTY ? [] : [{ i, x: pos(i % props.size), y: pos(Math.floor(i / props.size)), black: c === BLACK }])),
)
const lastXY = computed(() => (props.last ? coordToXY(props.last) : null))
const markXY = computed(() => props.marks.flatMap((m) => {
  const xy = coordToXY(m.coord)
  return xy ? [{ ...m, x: pos(xy[0]), y: pos(xy[1]) }] : []
}))
const lw = computed(() => (props.px > 100 ? 0.8 : 0.4))
</script>
<template>
  <svg :width="px" :height="px" :viewBox="`0 0 ${px} ${px}`" style="display: block; max-width: 100%; height: auto">
    <rect :width="px" :height="px" rx="3" fill="#e2b96f" />
    <g stroke="#6b4f26" :stroke-width="lw">
      <template v-for="i in size" :key="i">
        <line :x1="pad" :x2="px - pad" :y1="pos(i - 1)" :y2="pos(i - 1)" />
        <line :y1="pad" :y2="px - pad" :x1="pos(i - 1)" :x2="pos(i - 1)" />
      </template>
    </g>
    <template v-if="px > 100">
      <template v-for="a in hoshi" :key="a">
        <circle v-for="b in hoshi" :key="b" :cx="pos(a)" :cy="pos(b)" :r="st * 0.12" fill="#6b4f26" />
      </template>
    </template>
    <circle
      v-for="s in stones"
      :key="s.i"
      :cx="s.x"
      :cy="s.y"
      :r="st * 0.47"
      :fill="s.black ? '#111' : '#fafafa'"
      stroke="#333"
      :stroke-width="s.black ? 0 : 0.5"
    />
    <circle
      v-if="lastXY"
      :cx="pos(lastXY[0])"
      :cy="pos(lastXY[1])"
      :r="st * 0.2"
      fill="none"
      :stroke="cells[lastXY[1] * size + lastXY[0]] === BLACK ? '#fff' : '#111'"
      stroke-width="1.5"
    />
    <g v-for="(m, k) in markXY" :key="k">
      <circle :cx="m.x" :cy="m.y" :r="st * 0.42" fill="none" :stroke="m.color" stroke-width="2" stroke-dasharray="3 2" />
      <text v-if="m.label" :x="m.x" :y="m.y + 4" text-anchor="middle" :font-size="st * 0.5" :fill="m.color" font-weight="bold">{{ m.label }}</text>
    </g>
  </svg>
</template>
