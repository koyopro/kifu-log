<script setup lang="ts">
import { computed } from 'vue'
import { PHASE_LABEL, PHASE_RANGES } from '../lib/skill'
import type { Phase } from '../lib/types'

const props = defineProps<{ share: Record<Phase, number> }>()
const colors: Record<Phase, string> = { opening: '#9bb3b6', middle: '#c2473a', end: '#d9a441' }
const max = computed(() => Math.max(...Object.values(props.share), 0.01))
const rows = computed(() =>
  (['opening', 'middle', 'end'] as Phase[]).map((p) => {
    const [a, b] = PHASE_RANGES[p]
    return { p, label: `${PHASE_LABEL[p]} ${a}-${b === Infinity ? '' : b}`, v: props.share[p] }
  }),
)
</script>
<template>
  <div style="display: flex; flex-direction: column; gap: 12px">
    <div v-for="r in rows" :key="r.p" class="row">
      <span style="width: 90px; font-size: 12px">{{ r.label }}</span>
      <div class="bar" style="flex: 1; height: 18px">
        <div :style="{ width: (r.v / max) * 100 + '%', background: colors[r.p], borderRadius: '4px' }" />
      </div>
      <b style="width: 40px; text-align: right; font-size: 12px">{{ Math.round(r.v * 100) }}%</b>
    </div>
  </div>
</template>
