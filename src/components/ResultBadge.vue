<script setup lang="ts">
import type { Game } from '../lib/types'
defineProps<{ game: Game }>()
const LABEL = { win: '勝', loss: '負', draw: '持', unknown: '—' } as const
</script>
<template>
  <span class="nowrap">
    <span :class="['res', game.outcome]">{{ LABEL[game.outcome] }}</span>
    <span class="res-text">{{ game.resultText }}</span>
  </span>
</template>
