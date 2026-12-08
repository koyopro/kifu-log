<script setup lang="ts">
import { SOURCE_COLOR, SOURCE_SHORT, type Source } from '../lib/types'
defineProps<{ source: Source }>()
</script>
<template>
  <span class="tag" :style="{ background: SOURCE_COLOR[source] }">{{ SOURCE_SHORT[source] }}</span>
</template>
