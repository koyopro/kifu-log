<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AddGameDialog from './components/AddGameDialog.vue'
import { analyzer } from './composables/analyzer'
import { logout, me, offline } from './composables/auth'
import { syncAllOgs } from './composables/ogsSync'
import { useToast } from './composables/ui'
import { db } from './lib/db'
import { startAutoSync, SyncError } from './lib/sync'

const route = useRoute()
const router = useRouter()
const toastMsg = useToast()
const adding = ref(false)
const menu = ref(false)
const q = ref('')
const syncState = ref<'idle' | 'error'>('idle')

let stopSync: (() => void) | null = null
watch(
  () => me.value?.user?.id,
  (id) => {
    stopSync?.()
    stopSync = null
    if (!id) return
    stopSync = startAutoSync(
      (e) => {
        syncState.value = 'error'
        if (e instanceof SyncError && e.status === 401) {
          me.value = { user: null }
          router.replace('/login')
        }
      },
      () => (syncState.value = 'idle'),
    )
    // OGS は開いたときに新しい対局を取りに行く（30分以内に同期していれば何もしない）
    void db.accounts
      .where('source')
      .equals('ogs')
      .toArray()
      .then((as) => {
        if (as.some((a) => !a.lastSyncAt || Date.now() - new Date(a.lastSyncAt).getTime() > 30 * 60e3)) void syncAllOgs()
      })
  },
  { immediate: true },
)
onBeforeUnmount(() => stopSync?.())

const nav = [
  ['/', 'ホーム'],
  ['/games', '対局一覧'],
  ['/analysis', 'AI解析'],
  ['/accounts', '対局場の連携'],
] as const
const isOn = (p: string) => (p === '/' ? route.path === '/' : route.path.startsWith(p))
function search() {
  router.push({ path: '/games', query: q.value.trim() ? { q: q.value.trim() } : {} })
}
async function doLogout() {
  menu.value = false
  await logout()
  router.replace('/login')
}
</script>

<template>
  <template v-if="me?.user">
    <header class="top">
      <RouterLink to="/" class="logo"><i />碁録</RouterLink>
      <nav class="nav">
        <RouterLink v-for="[p, l] in nav" :key="p" :to="p" :class="{ on: isOn(p) }">
          {{ l }}<span v-if="p === '/analysis' && analyzer.running" class="dot" style="background: var(--gold); margin-left: 6px" />
        </RouterLink>
      </nav>
      <input v-model="q" class="search" placeholder="🔍 相手・日付・タグで検索" @keydown.enter="search" />
      <button class="btn" @click="adding = true">＋ 対局を追加</button>
      <div style="position: relative">
        <button class="avatar" :title="me.user.username" @click="menu = !menu">{{ me.user.username.slice(0, 1).toUpperCase() }}</button>
        <div v-if="menu" class="menu" @click="menu = false">
          <span class="muted small" style="padding: 6px 10px">{{ me.user.username }}<template v-if="syncState === 'error'"> ・ 同期できていません</template></span>
          <RouterLink to="/settings">設定・端末の追加</RouterLink>
          <button @click.stop="doLogout">ログアウト</button>
        </div>
      </div>
    </header>
    <div v-if="offline" class="offline">オフラインです。この端末の控えを表示しています。変更は通信が戻ったときに同期します。</div>
  </template>
  <RouterView v-slot="{ Component }">
    <component :is="Component" @add="adding = true" />
  </RouterView>
  <AddGameDialog v-if="adding" @close="adding = false" />
  <div v-if="toastMsg" class="toast">{{ toastMsg }}</div>
</template>
