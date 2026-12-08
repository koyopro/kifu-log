<script setup lang="ts">
import { browserSupportsWebAuthn } from '@simplewebauthn/browser'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { login, me, recoveryLogin, redeemLinkCode, register } from '../composables/auth'

const router = useRouter()
const route = useRoute()
const mode = ref<'login' | 'register' | 'link' | 'recover'>('login')
const username = ref('')
const code = ref('')
const error = ref('')
const busy = ref(false)
const codes = ref<string[] | null>(null)
const supported = browserSupportsWebAuthn()
const googleMsg = computed(() => {
  const g = route.query.google
  if (g === 'notlinked') return 'このGoogleアカウントは、まだどのユーザーにも紐付けられていません。パスキーでログインしてから、設定で紐付けてください。'
  if (g === 'expired') return 'Googleでのログインの有効期限が切れました。もう一度やり直してください。'
  return ''
})

async function run(f: () => Promise<unknown>) {
  error.value = ''
  busy.value = true
  try {
    await f()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}
const done = () => router.replace(typeof route.query.next === 'string' ? route.query.next : '/')
const doLogin = () => run(async () => (await login(), done()))
const doRegister = () => run(async () => (codes.value = await register(username.value.trim())))
const doLink = () => run(async () => (await redeemLinkCode(code.value), done()))
const doRecover = () => run(async () => (await recoveryLogin(username.value.trim(), code.value), router.replace('/settings?recovered=1')))
function copyCodes() {
  void navigator.clipboard.writeText(codes.value!.join('\n'))
}
</script>

<template>
  <div class="wrap">
    <div class="card span12 center-card">
      <div class="logo-big"><i />碁録</div>
      <template v-if="codes">
        <h2>リカバリーコードを控えてください</h2>
        <p class="small" style="line-height: 1.7">
          すべての端末をなくしたときに、ユーザー名とこのコードでログインし直せます。メールアドレスを預からないので、復旧の手段はこれだけです。
          各コードは1回だけ使えます。この画面を閉じると二度と表示できません（設定から作り直すことはできます）。
        </p>
        <div class="codes"><span v-for="c in codes" :key="c">{{ c }}</span></div>
        <div class="row">
          <button class="btn sub" @click="copyCodes">コピー</button>
          <button class="btn" style="margin-left: auto" @click="done">控えたので始める</button>
        </div>
      </template>
      <template v-else>
        <div v-if="!supported" class="error">このブラウザはパスキーに対応していません。新しいブラウザでお試しください。</div>
        <div v-if="googleMsg" class="hint">{{ googleMsg }}</div>
        <div class="tabs">
          <button :class="{ on: mode === 'login' }" @click="mode = 'login'">ログイン</button>
          <button :class="{ on: mode === 'register' }" @click="mode = 'register'">はじめて使う</button>
          <button :class="{ on: mode === 'link' }" @click="mode = 'link'">端末を追加</button>
          <button :class="{ on: mode === 'recover' }" @click="mode = 'recover'">復旧</button>
        </div>
        <template v-if="mode === 'login'">
          <p class="small muted">この端末（またはスマホ）に保存したパスキーでログインします。</p>
          <button class="btn" :disabled="busy || !supported" @click="doLogin">パスキーでログイン</button>
          <a v-if="me?.googleAvailable" class="btn sub" href="/api/auth/google-start?mode=login" style="text-align: center; text-decoration: none">Googleでログイン（紐付け済みの方）</a>
        </template>
        <template v-else-if="mode === 'register'">
          <p class="small muted" style="line-height: 1.7">ユーザー名を決めて、この端末にパスキーを作ります。メールアドレスや名前は預かりません。</p>
          <label class="field">ユーザー名（2〜24文字。あとで他の人に見えることはありません）<input v-model="username" autocomplete="username webauthn" @keydown.enter="doRegister" /></label>
          <button class="btn" :disabled="busy || !supported || username.trim().length < 2" @click="doRegister">パスキーを作って始める</button>
        </template>
        <template v-else-if="mode === 'link'">
          <p class="small muted" style="line-height: 1.7">
            ログイン済みの端末で「設定 → この端末を追加」を開くと、8文字のコードが出ます。それをここに入れると、この端末用のパスキーが作られます。
            （iPhoneとMacのように同じ系列の端末なら、パスキーは自動で共有されるので、この手順は要りません）
          </p>
          <label class="field">コード<input v-model="code" placeholder="ABCD-EFGH" autocomplete="one-time-code" @keydown.enter="doLink" /></label>
          <button class="btn" :disabled="busy || !supported || code.trim().length < 8" @click="doLink">この端末を追加</button>
        </template>
        <template v-else>
          <p class="small muted">登録のときに控えたリカバリーコードでログインします。ログインしたら、この端末のパスキーを作り直してください。</p>
          <label class="field">ユーザー名<input v-model="username" /></label>
          <label class="field">リカバリーコード<input v-model="code" placeholder="ABCDE-FGHJK" /></label>
          <button class="btn" :disabled="busy || !username.trim() || !code.trim()" @click="doRecover">ログイン</button>
        </template>
        <div v-if="error" class="error">{{ error }}</div>
      </template>
    </div>
  </div>
</template>
