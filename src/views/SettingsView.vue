<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { addPasskey, api, logout, me, refreshMe } from '../composables/auth'
import { ago, fmtDate, toast } from '../composables/ui'
import { addGames, db, deleteGames, exportAll, importAll, putAnalyses } from '../lib/db'
import { DEMO_TAG, generateDemo } from '../lib/demo'

const route = useRoute()
const router = useRouter()
const error = ref('')
const codes = ref<string[] | null>(null)
const link = ref<{ code: string; until: number } | null>(null)
const nowMs = ref(Date.now())
let tick: number | undefined
onMounted(() => {
  void refreshMe()
  tick = window.setInterval(() => (nowMs.value = Date.now()), 1000)
})
onBeforeUnmount(() => clearInterval(tick))
const linkLeft = computed(() => (link.value ? Math.max(0, Math.round((link.value.until - nowMs.value) / 1000)) : 0))
const googleMsg = computed(
  () => ({ linked: 'Googleアカウントを紐付けました', used: 'そのGoogleアカウントは別のユーザーに紐付いています' })[String(route.query.google)] ?? '',
)

async function run(f: () => Promise<unknown>) {
  error.value = ''
  try {
    await f()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}
const add = () => run(async () => (await addPasskey(), toast('この端末のパスキーを登録しました')))
const rename = (id: string, name: string) => run(async () => (await api('passkey-rename', { id, name }), await refreshMe()))
const removeKey = (id: string) => confirm('このパスキーを削除しますか？') && run(async () => (await api('passkey-delete', { id }), await refreshMe()))
const createLink = () =>
  run(async () => {
    const r = await api<{ code: string; expiresInSec: number }>('link-create', {})
    link.value = { code: r.code, until: Date.now() + r.expiresInSec * 1000 }
  })
const regenerate = () =>
  confirm('リカバリーコードを作り直しますか？ いまのコードは使えなくなります。') &&
  run(async () => {
    codes.value = (await api<{ recoveryCodes: string[] }>('recovery-regenerate', {})).recoveryCodes
    await refreshMe()
  })
const endSession = (id: string) => run(async () => (await api('session-delete', { id }), await refreshMe()))
const unlinkGoogle = () => confirm('Googleの紐付けを外しますか？') && run(async () => (await api('google-unlink', {}), await refreshMe()))
const doLogout = () => run(async () => (await logout(), router.replace('/login')))
const deleteAll = () => {
  const name = prompt(`アカウントとすべての対局データを削除します。元に戻せません。\n確認のためユーザー名「${me.value?.user?.username}」を入力してください。`)
  if (!name) return
  void run(async () => (await api('delete-account', { username: name }), await logout(), router.replace('/login')))
}

async function exportJson() {
  const data = await exportAll()
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
  a.download = `goroku-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
}
async function importJson(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  await run(async () => {
    const data = JSON.parse(await file.text())
    if (data.format !== 'goroku-backup') throw new Error('碁録のバックアップファイルではありません')
    await importAll(data)
    toast(`${data.games.length}局を読み込みました`)
  })
}
async function addDemo() {
  const d = generateDemo()
  await addGames(d.games)
  await putAnalyses(d.analyses)
  toast(`サンプルを${d.games.length}局追加しました`)
}
async function removeDemo() {
  const ids = (await db.games.where('tags').equals(DEMO_TAG).toArray()).map((g) => g.id)
  await deleteGames(ids)
  toast(`サンプルを${ids.length}局削除しました`)
}
</script>

<template>
  <div v-if="me?.user" class="wrap">
    <div v-if="route.query.recovered" class="card span12 hint">
      リカバリーコードでログインしました。この端末のパスキーを登録しておくと、次からはパスキーでログインできます。
      <button class="btn small" style="margin-left: 10px" @click="add">この端末のパスキーを登録</button>
    </div>
    <div v-if="googleMsg" class="card span12 hint">{{ googleMsg }}</div>
    <div v-if="error" class="card span12 error">{{ error }}</div>

    <div class="card span6">
      <h3>アカウント <small>{{ me.user.username }}</small></h3>
      <p class="small muted" style="line-height: 1.7">メールアドレスや氏名は預かっていません。ログインはパスキー、復旧はリカバリーコードで行います。</p>
      <h3 style="margin-top: 14px">パスキー</h3>
      <table>
        <tbody>
          <tr v-for="p in me.passkeys" :key="p.id">
            <td><input class="inp" :value="p.name" placeholder="名前なし" @change="rename(p.id, ($event.target as HTMLInputElement).value)" /></td>
            <td class="muted small">{{ p.backed_up ? '同期されるパスキー' : 'この端末だけ' }}</td>
            <td class="muted small">{{ p.last_used_at ? `${ago(p.last_used_at)}に使用` : '未使用' }}</td>
            <td style="text-align: right"><button class="btn danger small" @click="removeKey(p.id)">削除</button></td>
          </tr>
        </tbody>
      </table>
      <div class="row" style="margin-top: 10px">
        <button class="btn sub small" @click="add">この端末のパスキーを登録</button>
      </div>
      <h3 style="margin-top: 18px">別の端末を追加</h3>
      <p class="small muted" style="line-height: 1.7">
        iPhoneとMac、AndroidとChromeのように同じ系列の端末なら、パスキーは自動で共有されます。系列が違う端末（iPhoneとWindowsなど）では、ここでコードを出して、新しい端末の「端末を追加」に入れてください。
      </p>
      <div v-if="link && linkLeft > 0" class="row" style="margin-top: 6px">
        <span class="codes" style="grid-template-columns: 1fr; font-size: 22px; letter-spacing: 2px">{{ link.code }}</span>
        <span class="muted small">あと {{ Math.floor(linkLeft / 60) }}:{{ String(linkLeft % 60).padStart(2, '0') }}</span>
      </div>
      <button v-else class="btn sub small" style="margin-top: 6px" @click="createLink">コードを出す</button>
    </div>

    <div class="card span6">
      <h3>リカバリーコード <small>残り {{ me.recoveryCodesLeft }} 個</small></h3>
      <p class="small muted">すべての端末をなくしたときに使います。残りが少なくなったら作り直してください。</p>
      <div v-if="codes" class="codes" style="margin-top: 8px"><span v-for="c in codes" :key="c">{{ c }}</span></div>
      <button class="btn sub small" style="margin-top: 8px" @click="regenerate">作り直す</button>

      <h3 style="margin-top: 18px">Google ログイン <small>任意</small></h3>
      <template v-if="me.googleAvailable">
        <p class="small muted" style="line-height: 1.7">紐付けると、パスキーが使えない端末でもGoogleでログインできます。受け取るのはGoogleの識別子だけで、メールアドレスや名前は受け取りません。</p>
        <div class="row" style="margin-top: 6px">
          <template v-if="me.googleLinked">
            <span class="up small">紐付け済み</span>
            <button class="btn danger small" @click="unlinkGoogle">外す</button>
          </template>
          <a v-else class="btn sub small" href="/api/auth/google-start?mode=link" style="text-decoration: none">Googleアカウントを紐付ける</a>
        </div>
      </template>
      <p v-else class="small muted">このサーバーではGoogleログインが設定されていません。</p>

      <h3 style="margin-top: 18px">ログイン中の端末</h3>
      <table>
        <tbody>
          <tr v-for="s in me.sessions" :key="s.id">
            <td>{{ s.label }} <span v-if="s.current" class="chip">この端末</span></td>
            <td class="muted small">{{ fmtDate(s.lastSeenAt, true) }}</td>
            <td style="text-align: right"><button v-if="!s.current" class="btn sub small" @click="endSession(s.id)">ログアウトさせる</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="card span6">
      <h3>データ</h3>
      <div class="row wrap-row">
        <button class="btn sub small" @click="exportJson">すべて書き出す（JSON）</button>
        <label class="btn sub small" style="cursor: pointer">書き出したJSONを読み込む<input type="file" accept=".json" hidden @change="importJson" /></label>
      </div>
      <h3 style="margin-top: 18px">サンプルデータ</h3>
      <p class="small muted">画面の動きを試すための架空の対局です。「{{ DEMO_TAG }}」タグが付き、まとめて削除できます。</p>
      <div class="row" style="margin-top: 6px">
        <button class="btn sub small" @click="addDemo">サンプルを追加</button>
        <button class="btn sub small" @click="removeDemo">サンプルを削除</button>
      </div>
    </div>

    <div class="card span6">
      <h3>ログアウト・退会</h3>
      <div class="row">
        <button class="btn sub small" @click="doLogout">ログアウト</button>
        <button class="btn danger small" style="margin-left: auto" @click="deleteAll">アカウントを削除</button>
      </div>
      <p class="small muted" style="margin-top: 10px"><RouterLink to="/licenses">ライセンス表示</RouterLink></p>
    </div>
  </div>
</template>
