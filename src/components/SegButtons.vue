<script setup lang="ts" generic="T extends string">
defineProps<{ modelValue: T; options: [T, string][] }>()
defineEmits<{ 'update:modelValue': [v: T] }>()
</script>
<template>
  <span class="seg">
    <button v-for="[v, l] in options" :key="v" type="button" :class="{ on: v === modelValue }" @click="$emit('update:modelValue', v)">{{ l }}</button>
  </span>
</template>
