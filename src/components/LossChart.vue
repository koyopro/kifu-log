<script setup lang="ts">
import { computed, ref } from 'vue'
import { useWidth } from '../composables/ui'
import { BLUNDER_THRESHOLD, MATCH_TOP } from '../lib/skill'
import type { MoveEval } from '../lib/types'

const props = defineProps<{ moves: MoveEval[]; total: number; current: number }>()
const emit = defineEmits<{ pick: [n: number] }>()
const el = ref<HTMLElement | null>(null)
const W = useWidth(el)
const H = 120
const max = computed(() => Math.max(5, ...props.moves.map((m) => Math.min(30, m.loss))))
const x = (n: number) => (W.value * (n - 0.5)) / Math.max(1, props.total)
const bw = computed(() => Math.max(1.5, W.value / Math.max(1, props.total) - 0.5))
const color = (m: MoveEval) => (m.loss >= BLUNDER_THRESHOLD ? '#c2473a' : (m.order != null ? m.order <= MATCH_TOP : m.top3) ? '#2f8a5b' : '#9bb3b6')
const thr = computed(() => H - (H * BLUNDER_THRESHOLD) / max.value)
</script>
<template>
  <div ref="el">
    <svg :width="W" :height="H + 16">
      <line :x1="0" :x2="W" :y1="H" :y2="H" stroke="#e7e1d4" />
      <line :x1="0" :x2="W" :y1="thr" :y2="thr" stroke="#c2473a" stroke-dasharray="3 3" opacity="0.4" />
      <template v-for="b in [80, 150]" :key="b">
        <line v-if="b < total" :x1="x(b) + bw / 2" :x2="x(b) + bw / 2" y1="0" :y2="H" stroke="#d8d0bf" stroke-dasharray="2 3" />
      </template>
      <rect
        v-for="m in moves"
        :key="m.moveNumber"
        :x="x(m.moveNumber) - bw / 2"
        :y="H - (H * Math.min(m.loss, max)) / max"
        :width="bw"
        :height="Math.max(1, (H * Math.min(m.loss, max)) / max)"
        :fill="color(m)"
        style="cursor: pointer"
        @click="emit('pick', m.moveNumber)"
      >
        <title>{{ m.moveNumber }}手目 損失 {{ m.loss.toFixed(1) }}目</title>
      </rect>
      <line :x1="x(current)" :x2="x(current)" y1="0" :y2="H" stroke="#d9a441" stroke-width="2" />
      <text x="2" :y="H + 13" font-size="10" fill="#8a857a">1</text>
      <text :x="W - 2" :y="H + 13" font-size="10" fill="#8a857a" text-anchor="end">{{ total }}手</text>
    </svg>
  </div>
</template>
