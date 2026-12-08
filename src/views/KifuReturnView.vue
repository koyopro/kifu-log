<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from '../composables/ui'
import { db, getLocal, putGame } from '../lib/db'
import { gameFromKifuReturn, parseKifuReturn, type KifuReturn, type PendingReal } from '../lib/kifuLab'
import type { Color } from '../lib/types'
import { KIFU_RETURN_KEY } from '../router'

/** スマート棋譜の「対局管理へ送る」で戻ってくるページ（/import/kifu-lab#sgf=…） */
const router = useRouter()
const error = ref('')
const ask = ref<{ black?: string; white?: string } | null>(null)
let data: KifuReturn | null = null
let pending: PendingReal | null = null

async function save(color?: Color) {
  if (!data) return
  const p = color ? { ...(pending ?? { ref: data.ref ?? '', myName: '', timeClass: 'normal', gameType: 'free', tags: [], createdAt: '' }), myColor: color } : pending
  const names = (await db.accounts.toArray()).map((a) => a.username)
  const g = gameFromKifuReturn(data, p as PendingReal | null, names)
  if ('error' in g) {
    ask.value = { black: g.black, white: g.white }
    return
  }
  const r = await putGame(g)
  if (data.ref) await db.local.delete(`pendingReal:${data.ref}`)
  toast(
    (r === 'added' ? 'リアル対局を取り込みました' : 'スマート棋譜の内容で更新しました') +
      (data.edit ? '' : '（スマート棋譜側の保存に失敗したため、編集URLはありません）'),
  )
  router.replace(`/games/${g.id}`)
}

onMounted(async () => {
  // main.ts が起動時にフラグメントを sessionStorage に移している（ログイン画面を挟んでも失わないように）
  data = parseKifuReturn(sessionStorage.getItem(KIFU_RETURN_KEY) ?? location.hash)
  sessionStorage.removeItem(KIFU_RETURN_KEY)
  if (!data) {
    error.value = '棋譜を受け取れませんでした。スマート棋譜からもう一度送ってください。'
    return
  }
  pending = data.ref ? await getLocal<PendingReal | null>(`pendingReal:${data.ref}`, null) : null
  await save()
})
</script>
<template>
  <div class="wrap">
    <div class="card span12 center-card">
      <h2>スマート棋譜から取り込み</h2>
      <div v-if="error" class="error">{{ error }}</div>
      <template v-else-if="ask">
        <p>この棋譜で自分はどちらでしたか？</p>
        <div class="row">
          <button class="btn sub" @click="save('B')">黒（{{ ask.black || '黒番' }}）</button>
          <button class="btn sub" @click="save('W')">白（{{ ask.white || '白番' }}）</button>
        </div>
      </template>
      <div v-else class="muted">取り込んでいます…</div>
    </div>
  </div>
</template>
