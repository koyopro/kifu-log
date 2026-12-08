<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
defineProps<{ k: string; v: string; active: boolean }>()
const open = ref(false)
const root = ref<HTMLElement | null>(null)
const onDoc = (e: MouseEvent) => {
  if (root.value && !root.value.contains(e.target as Node)) open.value = false
}
watch(open, (o) => (o ? document.addEventListener('mousedown', onDoc) : document.removeEventListener('mousedown', onDoc)))
onBeforeUnmount(() => document.removeEventListener('mousedown', onDoc))
</script>
<template>
  <div ref="root" style="position: relative; min-width: 0">
    <button type="button" :class="['dd', { active }]" style="width: 100%" @click="open = !open">
      <div class="k">{{ k }}</div>
      <div class="v">{{ v }} ▾</div>
    </button>
    <div v-if="open" class="pop"><slot /></div>
  </div>
</template>
