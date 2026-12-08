<script setup lang="ts">
defineProps<{ on: boolean; label: string; color?: string }>()
defineEmits<{ toggle: [] }>()
</script>
<template>
  <button type="button" :class="['fchip', { off: !on }]" @click="$emit('toggle')">
    <span class="cb" :style="on ? { background: color ?? 'var(--dark)', borderColor: color ?? 'var(--dark)' } : undefined">{{ on ? '✓' : '' }}</span>
    {{ label }}
  </button>
</template>
