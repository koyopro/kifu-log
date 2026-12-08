<script setup lang="ts">
import { computed, ref } from 'vue'
import { me } from '../composables/auth'
import { useAccounts } from '../composables/data'
import { toast } from '../composables/ui'
import { addGames, setLocal } from '../lib/db'
import { decodeSgfBytes } from '../lib/decode'
import { importSgfText } from '../lib/importSgf'
import { kifuLabNewUrl, type PendingReal, type RealGameForm } from '../lib/kifuLab'
import { ALL_SOURCES, GAME_TYPE_LABEL, SOURCE_LABEL, TIME_CLASS_LABEL, type Color, type Game, type GameType, type Source, type TimeClass } from '../lib/types'

const emit = defineEmits<{ close: [] }>()
const tab = ref<'sgf' | 'real'>('sgf')

// ---- SGF ----
interface Pending {
  file: string
  text: string
  black: string
  white: string
  color: Color | 'skip'
  game?: Game
  error?: string
}
const accounts = useAccounts()
const source = ref<Source | 'auto'>('auto')
const namesInput = ref<string | null>(null)
const tags = ref('')
const items = ref<Pending[]>([])
const over = ref(false)
const paste = ref('')
const nameList = computed(() => namesInput.value ?? [...new Set(accounts.value.map((a) => a.username))].join(', '))
const splitList = (s: string) => s.split(/[,、]/).map((x) => x.trim()).filter(Boolean)

function build(file: string, text: string): Pending[] {
  return importSgfText(text, { source: source.value, myNames: splitList(nameList.value), tags: splitList(tags.value) }).map((r) =>
    r.ok
      ? {
          file,
          text,
          black: r.game.myColor === 'B' ? r.game.myName : r.game.opponentName,
          white: r.game.myColor === 'W' ? r.game.myName : r.game.opponentName,
          color: r.game.myColor,
          game: r.game,
        }
      : { file, text, black: r.black ?? '', white: r.white ?? '', color: 'skip', error: r.reason },
  )
}
async function addFiles(files: FileList | File[]) {
  const out: Pending[] = []
  for (const f of Array.from(files)) out.push(...build(f.name, decodeSgfBytes(await f.arrayBuffer())))
  items.value = [...items.value, ...out]
}
function recolor(i: number, color: Color | 'skip') {
  const it = items.value[i]
  if (color === 'skip') {
    items.value[i] = { ...it, color }
    return
  }
  const [r] = importSgfText(it.text, { source: source.value, myNames: [], fallbackColor: color, tags: splitList(tags.value) })
  if (r.ok) items.value[i] = { ...it, color, game: r.game, error: undefined }
}
const ready = computed(() => items.value.filter((i) => i.color !== 'skip' && i.game))
async function saveSgf() {
  const r = await addGames(ready.value.map((i) => i.game!))
  toast(`${r.added}局を追加しました${r.skipped ? `（取り込み済みの${r.skipped}局は飛ばしました）` : ''}`)
  emit('close')
}

// ---- リアル対局（スマート棋譜で記録） ----
const today = new Date()
const real = ref<RealGameForm & { timeClass: TimeClass; gameType: GameType; tags: string }>({
  date: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`,
  myName: me.value?.user?.username ?? '',
  myRank: '',
  opponentName: '',
  opponentRank: '',
  myColor: 'B',
  size: 19,
  handicap: 0,
  komi: '6.5',
  timeClass: 'normal',
  gameType: 'free',
  tags: '',
})
async function startReal() {
  const ref = crypto.randomUUID()
  const r = real.value
  const pending: PendingReal = {
    ref,
    myColor: r.myColor,
    myName: r.myName,
    timeClass: r.timeClass,
    gameType: r.gameType,
    tags: splitList(r.tags),
    createdAt: new Date().toISOString(),
  }
  await setLocal(`pendingReal:${ref}`, pending)
  location.href = kifuLabNewUrl(r, `${location.origin}/import/kifu-lab`, ref)
}
</script>

<template>
  <div class="modal-bg" @mousedown.self="emit('close')">
    <div class="modal">
      <div class="row" style="justify-content: space-between">
        <h2>対局を追加</h2>
        <button class="btn sub small" @click="emit('close')">閉じる</button>
      </div>
      <div class="tabs">
        <button :class="{ on: tab === 'sgf' }" @click="tab = 'sgf'">SGFを取り込む（野狐・東洋囲碁・PlayGo.gg など）</button>
        <button :class="{ on: tab === 'real' }" @click="tab = 'real'">リアル対局を記録</button>
      </div>

      <template v-if="tab === 'sgf'">
        <div class="grid3">
          <label class="field">
            対局場
            <select v-model="source">
              <option value="auto">自動判別</option>
              <option v-for="s in ALL_SOURCES" :key="s" :value="s">{{ SOURCE_LABEL[s] }}</option>
            </select>
          </label>
          <label class="field">
            自分のアカウント名（カンマ区切り）
            <input :value="nameList" placeholder="例: yoshi_go, よしだ" @input="namesInput = ($event.target as HTMLInputElement).value" />
          </label>
          <label class="field">付けるタグ<input v-model="tags" placeholder="例: 大会, 指導碁" /></label>
        </div>
        <label :class="['drop', { over }]" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="over = false; addFiles($event.dataTransfer!.files)">
          SGFファイルをここにドロップ（複数可）<br />
          <span style="text-decoration: underline; cursor: pointer">またはファイルを選ぶ</span>
          <input type="file" accept=".sgf,.txt" multiple hidden @change="($event.target as HTMLInputElement).files && addFiles(($event.target as HTMLInputElement).files!)" />
        </label>
        <div class="row">
          <textarea v-model="paste" class="inp" style="flex: 1; height: 54px" placeholder="SGFのテキストを貼り付け" />
          <button class="btn sub" :disabled="!paste.trim()" @click="items = [...items, ...build('貼り付け', paste)]; paste = ''">読み込む</button>
        </div>
        <div v-if="items.length" style="max-height: 280px; overflow: auto">
          <table>
            <thead><tr><th>ファイル</th><th>日付</th><th>黒</th><th>白</th><th>結果</th><th>自分</th></tr></thead>
            <tbody>
              <tr v-for="(it, i) in items" :key="i">
                <td class="small" style="max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ it.file }}</td>
                <td class="small">{{ it.game ? it.game.playedAt.slice(0, 10) : '—' }}</td>
                <td>{{ it.black }}</td>
                <td>{{ it.white }}</td>
                <td class="small">{{ it.game?.resultText ?? '' }}</td>
                <td>
                  <select class="inp" :value="it.color" :style="it.error ? { borderColor: '#c2473a' } : undefined" @change="recolor(i, ($event.target as HTMLSelectElement).value as Color | 'skip')">
                    <option value="skip">{{ it.error ? '選んでください' : '取り込まない' }}</option>
                    <option value="B">黒</option>
                    <option value="W">白</option>
                  </select>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="row" style="justify-content: flex-end">
          <span v-if="items.some((i) => i.error)" class="muted small" style="margin-right: auto">名前で手番が分からない対局は、自分の色を選んでください。</span>
          <button class="btn" :disabled="!ready.length" @click="saveSgf">{{ ready.length }}局を取り込む</button>
        </div>
      </template>

      <template v-else>
        <p class="muted small">
          リアル対局の棋譜はスマート棋譜で並べます。対局者を入れて始めると、スマート棋譜が開きます。並べ終わったら「対局管理へ送る」を押すと、ここに戻って取り込まれます。
        </p>
        <div class="grid4">
          <label class="field">日付<input v-model="real.date" type="date" /></label>
          <label class="field">自分の名前<input v-model="real.myName" /></label>
          <label class="field">自分の段級位<input v-model="real.myRank" placeholder="三段" /></label>
          <label class="field">
            手番
            <select v-model="real.myColor"><option value="B">黒</option><option value="W">白</option></select>
          </label>
          <label class="field">相手<input v-model="real.opponentName" placeholder="田中 誠" /></label>
          <label class="field">相手の段級位<input v-model="real.opponentRank" placeholder="四段 / 3k" /></label>
          <label class="field">
            盤
            <select v-model.number="real.size"><option v-for="n in [19, 13, 9]" :key="n" :value="n">{{ n }}路</option></select>
          </label>
          <label class="field">
            手合
            <select v-model.number="real.handicap">
              <option :value="0">互先</option>
              <option :value="1">定先</option>
              <option v-for="n in [2, 3, 4, 5, 6, 7, 8, 9]" :key="n" :value="n">{{ n }}子</option>
            </select>
          </label>
          <label class="field">コミ<input v-model="real.komi" /></label>
          <label class="field">
            持ち時間
            <select v-model="real.timeClass"><option v-for="(l, k) in TIME_CLASS_LABEL" :key="k" :value="k">{{ l }}</option></select>
          </label>
          <label class="field">
            対局種別
            <select v-model="real.gameType"><option v-for="(l, k) in GAME_TYPE_LABEL" :key="k" :value="k">{{ l }}</option></select>
          </label>
          <label class="field">タグ<input v-model="real.tags" placeholder="碁会所, 大会" /></label>
        </div>
        <div class="row" style="justify-content: flex-end">
          <button class="btn" :disabled="!real.opponentName.trim() || !real.myName.trim()" @click="startReal">スマート棋譜で記録を始める</button>
        </div>
      </template>
      <div class="muted small">OGSは「対局場の連携」でアカウント名を登録すると自動で取り込めます。</div>
    </div>
  </div>
</template>
