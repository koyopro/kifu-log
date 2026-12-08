<script setup lang="ts">
import { ref } from 'vue'
import SourceTag from '../components/SourceTag.vue'
import { useAccounts } from '../composables/data'
import { addOgsAccount, ogsState, syncAllOgs } from '../composables/ogsSync'
import { ago, toast } from '../composables/ui'
import { deleteAccount, putAccount } from '../lib/db'
import { SOURCE_LABEL, type Source } from '../lib/types'

const accounts = useAccounts()
const source = ref<Source>('ogs')
const username = ref('')
const error = ref('')
const busy = ref(false)
const SOURCES: Source[] = ['ogs', 'fox', 'tygem', 'playgo', 'other']

async function add() {
  error.value = ''
  const name = username.value.trim()
  if (!name) return
  busy.value = true
  try {
    if (source.value === 'ogs') {
      await addOgsAccount(name)
      username.value = ''
      toast('OGSのアカウントを登録しました。対局を取り込みます')
      await syncAllOgs()
    } else {
      await putAccount({ source: source.value, username: name })
      username.value = ''
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="wrap">
    <div class="card span8">
      <h3>対局場の連携 <small>自分のアカウント名を登録しておくと、SGFを取り込むときに手番を自動で判別します</small></h3>
      <table>
        <thead><tr><th>対局場</th><th>アカウント名</th><th>同期</th><th></th></tr></thead>
        <tbody>
          <tr v-for="a in accounts" :key="a.key">
            <td><SourceTag :source="a.source" /></td>
            <td><b>{{ a.username }}</b></td>
            <td class="muted small">
              <template v-if="a.source === 'ogs'">自動同期 ・ {{ a.lastSyncAt ? ago(a.lastSyncAt) : '未同期' }}</template>
              <template v-else>SGFを取り込み</template>
            </td>
            <td style="text-align: right"><button class="btn danger small" @click="deleteAccount(a.key)">削除</button></td>
          </tr>
          <tr v-if="!accounts.length"><td colspan="4" class="muted">まだ登録がありません</td></tr>
        </tbody>
      </table>
      <div class="row" style="margin-top: 14px">
        <select v-model="source" class="inp">
          <option v-for="s in SOURCES" :key="s" :value="s">{{ SOURCE_LABEL[s] }}</option>
        </select>
        <input v-model="username" class="inp" style="flex: 1" placeholder="アカウント名" @keydown.enter="add" />
        <button class="btn" :disabled="busy" @click="add">登録</button>
      </div>
      <div v-if="error" class="error" style="margin-top: 6px">{{ error }}</div>
    </div>
    <div class="card span4">
      <h3>OGS の同期</h3>
      <p class="small muted" style="line-height: 1.7">
        OGSは公開APIから対局を読み込みます（ログインは不要です）。この画面を開いたときと、ボタンを押したときに新しい対局を取り込みます。
      </p>
      <button class="btn" style="margin-top: 10px" :disabled="ogsState.running || !accounts.some((a) => a.source === 'ogs')" @click="syncAllOgs">
        {{ ogsState.running ? '同期中…' : '今すぐ同期' }}
      </button>
      <div class="small" style="margin-top: 8px">{{ ogsState.message }}</div>
      <div v-if="ogsState.error" class="error">{{ ogsState.error }}</div>
      <h3 style="margin-top: 18px">野狐・東洋囲碁・PlayGo.gg</h3>
      <p class="small muted" style="line-height: 1.7">
        各アプリの棋譜をSGFで書き出して、「＋ 対局を追加」から取り込んでください。同じ対局を何度取り込んでも重複しません。
      </p>
    </div>
  </div>
</template>
