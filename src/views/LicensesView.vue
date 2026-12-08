<script setup lang="ts">
import { LICENSE_NOTICES } from '../licenses'
</script>
<template>
  <div class="wrap">
    <div class="card span12">
      <h3>ライセンス表示</h3>
      <div v-for="l in LICENSE_NOTICES" :key="l.name" style="margin-bottom: 18px">
        <b>{{ l.name }}</b> <span class="muted small">{{ l.license }}</span>
        <div class="small">{{ l.usage }} ・ <a :href="l.url" target="_blank" rel="noopener">{{ l.url }}</a></div>
        <pre style="white-space: pre-wrap; font-size: 11px; background: #faf7f0; padding: 8px; border-radius: 6px; margin-top: 4px; max-height: 200px; overflow: auto">{{ l.text }}</pre>
      </div>
    </div>
  </div>
</template>
