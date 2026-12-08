<script setup lang="ts">
import { computed } from 'vue'
import { boardAt } from '../lib/board'
import { parseSgf } from '../lib/sgf'
import type { Game } from '../lib/types'
import BoardSvg from './BoardSvg.vue'

const props = withDefaults(defineProps<{ game: Game; px?: number }>(), { px: 38 })
const cells = computed(() => {
  if (!props.game.sgf) return null
  try {
    const p = parseSgf(props.game.sgf)
    return boardAt(p, p.moves.length).cells
  } catch {
    return null
  }
})
</script>
<template>
  <BoardSvg v-if="cells" :size="game.boardSize" :cells="cells" :px="px" />
  <div v-else :style="{ width: px + 'px', height: px + 'px', background: '#efe4cc', borderRadius: '3px' }" />
</template>
