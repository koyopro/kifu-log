<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import type { Game } from '../lib/types'

/** 直近100局の勝敗を1行20局で並べる。濃い色は通常・長考、薄い色は早碁 */
const props = defineProps<{ games: Game[]; globalIndex: Map<string, number> }>()
const router = useRouter()
const cell = 22
const g = 3
const L = 58
const C = 20
const rows = computed(() => {
  const out: Game[][] = []
  for (let i = 0; i < props.games.length; i += C) out.push(props.games.slice(i, i + C))
  return out
})
const streak = computed(() => {
  const gs = props.games
  const lastOutcome = gs[gs.length - 1]?.outcome
  let from = gs.length
  if (lastOutcome === 'win' || lastOutcome === 'loss') while (from > 0 && gs[from - 1].outcome === lastOutcome) from--
  return { from, kind: lastOutcome }
})
const W = L + C * (cell + g) + 8 + 70
const fill = (o: Game['outcome']) => (o === 'win' ? '#2f8a5b' : o === 'loss' ? '#c2473a' : '#bbb')
</script>
<template>
  <svg width="100%" :viewBox="`0 0 ${W} ${rows.length * (cell + g) + 24}`" :style="{ maxWidth: W + 'px' }">
    <g v-for="(row, r) in rows" :key="r">
      <text :x="0" :y="4 + r * (cell + g) + 15" font-size="10" fill="#8a857a">{{ globalIndex.get(row[0].id) }}〜</text>
      <rect
        v-for="(gm, c) in row"
        :key="gm.id"
        :x="L + c * (cell + g) + (c >= 10 ? 8 : 0)"
        :y="4 + r * (cell + g)"
        :width="cell"
        :height="cell"
        rx="4"
        :fill="fill(gm.outcome)"
        :opacity="gm.timeClass === 'fast' ? 0.5 : 0.9"
        :stroke="r * C + c >= streak.from ? '#d9a441' : 'none'"
        :stroke-width="r * C + c >= streak.from ? 2.5 : 0"
        style="cursor: pointer"
        @click="router.push(`/games/${gm.id}`)"
      >
        <title>{{ globalIndex.get(gm.id) }}局目 vs {{ gm.opponentName }} {{ gm.resultText }}</title>
      </rect>
      <text :x="L + C * (cell + g) + 16" :y="4 + r * (cell + g) + 15" font-size="12" fill="#5b564c">
        {{ row.filter((x) => x.outcome === 'win').length }}勝{{ row.filter((x) => x.outcome === 'loss').length }}敗
      </text>
    </g>
    <text v-if="streak.from < games.length" :x="L" :y="4 + rows.length * (cell + g) + 14" font-size="11" fill="#8a857a">
      枠内：現在の{{ games.length - streak.from }}連{{ streak.kind === 'win' ? '勝' : '敗' }}
    </text>
  </svg>
</template>
