<script setup lang="ts">
import type { Color } from '../lib/types'
defineProps<{ color: Color }>()
</script>
<template>
  <span class="nowrap"><i class="st" :style="{ background: color === 'B' ? '#111' : '#fff' }" />{{ color === 'B' ? '黒' : '白' }}</span>
</template>
