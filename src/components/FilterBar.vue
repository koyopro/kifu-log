<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSavedFilters } from '../composables/data'
import { deleteSavedFilter, putSavedFilter } from '../lib/db'
import { countDetailFilters, DEFAULT_FILTER, type FilterResult } from '../lib/filter'
import {
  ALL_SOURCES,
  END_REASON_LABEL,
  GAME_TYPE_LABEL,
  RULES_LABEL,
  SOURCE_COLOR,
  SOURCE_LABEL,
  TIME_CLASS_LABEL,
  type EndReason,
  type FilterState,
  type GameType,
  type Rules,
  type TimeClass,
} from '../lib/types'
import CheckChip from './CheckChip.vue'
import DropField from './DropField.vue'
import SegButtons from './SegButtons.vue'

const f = defineModel<FilterState>({ required: true })
const props = defineProps<{ result: FilterResult; total: number; allTags: string[] }>()
const saved = useSavedFilters()
const detailOpen = ref(true)

function toggle<T>(arr: T[], v: T): T[] {
  return arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]
}
const same = (a: FilterState, b: FilterState) => JSON.stringify({ ...DEFAULT_FILTER, ...a }) === JSON.stringify({ ...DEFAULT_FILTER, ...b })
const current = computed(() => saved.value.find((s) => same(s.filter, f.value)))
const set = (patch: Partial<FilterState>) => (f.value = { ...f.value, ...patch })
const nDetail = computed(() => countDetailFilters(f.value))
const day = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}
const span = computed(() => {
  const g = props.result.games
  return g.length ? `（${day(g[0].playedAt)} 〜 ${day(g[g.length - 1].playedAt)}）` : ''
})

async function saveAs() {
  const name = prompt('この条件の名前', current.value?.name ?? '')
  if (!name) return
  const existing = saved.value.find((s) => s.name === name)
  await putSavedFilter({ id: existing?.id ?? crypto.randomUUID(), name, filter: JSON.parse(JSON.stringify(f.value)) })
}
function removeCurrent() {
  const c = current.value
  if (c && confirm(`「${c.name}」を削除しますか？`)) void deleteSavedFilter(c.id)
}
function selectSaved(id: string) {
  const s = saved.value.find((x) => x.id === id)
  if (s) f.value = { ...DEFAULT_FILTER, ...s.filter }
}

const tagState = (t: string) => (f.value.excludeTags.includes(t) ? 'ex' : f.value.includeTags.includes(t) ? 'in' : 'any')
function setTag(t: string, v: 'any' | 'in' | 'ex') {
  set({
    includeTags: v === 'in' ? [...f.value.includeTags.filter((x) => x !== t), t] : f.value.includeTags.filter((x) => x !== t),
    excludeTags: v === 'ex' ? [...f.value.excludeTags.filter((x) => x !== t), t] : f.value.excludeTags.filter((x) => x !== t),
  })
}
const tagLabel = computed(() =>
  f.value.excludeTags.length ? `「${f.value.excludeTags.join('・')}」を除く` : f.value.includeTags.length ? `「${f.value.includeTags.join('・')}」のみ` : 'すべて',
)
const HANDICAP = { all: 'すべて', even: '互先', handicap: '置碁' } as const
const COLOR = { all: 'すべて', B: '黒番', W: '白番' } as const
const STRENGTH = { all: '棋力を問わない', stronger: '格上（1段以上上）', equal: '同格', weaker: '格下（1段以上下）' } as const
const STRENGTH_SHORT = { all: '', stronger: '格上', equal: '同格', weaker: '格下' } as const
const OUTCOME = { all: '', win: '勝ち', loss: '負け' } as const
const oppLabel = computed(() => [f.value.opponent.trim(), STRENGTH_SHORT[f.value.opponentStrength]].filter(Boolean).join('・') || 'すべて')
const resultLabel = computed(
  () =>
    [OUTCOME[f.value.outcome], f.value.endReasons.length === 5 ? '' : f.value.endReasons.map((r) => END_REASON_LABEL[r]).join('・')]
      .filter(Boolean)
      .join('・') || 'すべて',
)
const gameTypeKeys = Object.keys(GAME_TYPE_LABEL) as GameType[]
const endReasonKeys = Object.keys(END_REASON_LABEL) as EndReason[]
const rulesKeys = Object.keys(RULES_LABEL) as Rules[]
const timeKeys: TimeClass[] = ['fast', 'normal', 'long']
</script>

<template>
  <div class="card span12" style="padding: 12px 18px">
    <div class="row wrap-row" style="gap: 16px">
      <b>集計対象</b>
      <select class="inp dark" :value="current?.id ?? ''" @change="selectSaved(($event.target as HTMLSelectElement).value)">
        <option value="">{{ current ? '' : '（保存していない条件）' }}</option>
        <option v-for="s in saved" :key="s.id" :value="s.id">★ {{ s.name }}</option>
      </select>
      <span v-if="saved.length" class="muted small">
        保存済み:
        <button v-for="s in saved" :key="s.id" type="button" class="link" @click="selectSaved(s.id)">{{ s.name }}</button>
      </span>
      <div class="muted small" style="margin-left: auto; text-align: right">
        対象 <b style="color: var(--ink); font-size: 14px">{{ result.games.length }}局</b>{{ span }}<br />
        全{{ total }}局のうち、条件に合わない {{ result.excluded }}局を除外中
      </div>
      <button class="inp" type="button" @click="saveAs">名前を付けて保存</button>
      <button v-if="current" class="inp" type="button" style="color: var(--loss)" @click="removeCurrent">削除</button>
      <button class="inp muted" type="button" @click="f = { ...DEFAULT_FILTER }">リセット</button>
    </div>
    <div class="hr" />
    <div class="row wrap-row" style="row-gap: 8px">
      <span class="flabel">対局場</span>
      <div class="row" style="gap: 5px">
        <CheckChip v-for="s in ALL_SOURCES" :key="s" :on="f.sources.includes(s)" :label="SOURCE_LABEL[s]" :color="SOURCE_COLOR[s]" @toggle="set({ sources: toggle(f.sources, s) })" />
      </div>
      <span class="vsep" />
      <span class="flabel">範囲</span>
      <SegButtons :model-value="f.rangeMode" :options="[['count', '直近N局'], ['date', '日付']]" @update:model-value="set({ rangeMode: $event })" />
      <span v-if="f.rangeMode === 'count'" class="inp">
        直近
        <input type="number" min="1" :value="f.lastN" style="width: 56px; border: 0; font-weight: bold" @change="set({ lastN: Math.max(1, Number(($event.target as HTMLInputElement).value) || 1) })" />
        局
      </span>
      <span v-else class="row" style="gap: 4px">
        <input type="date" class="inp" :value="f.dateFrom ?? ''" @change="set({ dateFrom: ($event.target as HTMLInputElement).value || undefined })" />
        〜
        <input type="date" class="inp" :value="f.dateTo ?? ''" @change="set({ dateTo: ($event.target as HTMLInputElement).value || undefined })" />
      </span>
      <span class="vsep" />
      <span class="flabel">盤面</span>
      <div class="row" style="gap: 5px">
        <CheckChip v-for="n in [19, 13, 9]" :key="n" :on="f.boardSizes.includes(n)" :label="`${n}路`" @toggle="set({ boardSizes: toggle(f.boardSizes, n) })" />
      </div>
      <span class="vsep" />
      <span class="flabel">持ち時間</span>
      <div class="row" style="gap: 5px">
        <CheckChip v-for="t in timeKeys" :key="t" :on="f.timeClasses.includes(t)" :label="TIME_CLASS_LABEL[t]" @toggle="set({ timeClasses: toggle(f.timeClasses, t) })" />
      </div>
    </div>
    <div class="detail">
      <div class="row" style="justify-content: space-between; font-size: 12px" :style="{ marginBottom: detailOpen ? '6px' : 0 }">
        <span><b>詳細フィルタ</b> <span v-if="nDetail" class="badge">{{ nDetail }}件 適用中</span></span>
        <button type="button" class="link muted" @click="detailOpen = !detailOpen">{{ detailOpen ? '閉じる ▴' : '開く ▾' }}</button>
      </div>
      <div v-if="detailOpen" class="grid8">
        <DropField k="タグ" :v="tagLabel" :active="f.includeTags.length + f.excludeTags.length > 0">
          <span v-if="!allTags.length" class="muted">タグはまだありません</span>
          <div v-for="t in allTags" :key="t" class="row" style="justify-content: space-between">
            <span>{{ t }}</span>
            <SegButtons :model-value="tagState(t)" :options="[['any', '問わない'], ['in', '含む'], ['ex', '除く']]" @update:model-value="setTag(t, $event)" />
          </div>
        </DropField>
        <DropField k="手合" :v="HANDICAP[f.handicap]" :active="f.handicap !== 'all'">
          <label v-for="(l, v) in HANDICAP" :key="v"><input type="radio" :checked="f.handicap === v" @change="set({ handicap: v })" />{{ l }}</label>
        </DropField>
        <DropField k="手番" :v="COLOR[f.color]" :active="f.color !== 'all'">
          <label v-for="(l, v) in COLOR" :key="v"><input type="radio" :checked="f.color === v" @change="set({ color: v })" />{{ l }}</label>
        </DropField>
        <DropField
          k="対局種別"
          :v="f.gameTypes.length === 4 ? 'すべて' : f.gameTypes.map((g) => GAME_TYPE_LABEL[g]).join('・') || 'なし'"
          :active="f.gameTypes.length !== 4"
        >
          <label v-for="g in gameTypeKeys" :key="g"><input type="checkbox" :checked="f.gameTypes.includes(g)" @change="set({ gameTypes: toggle(f.gameTypes, g) })" />{{ GAME_TYPE_LABEL[g] }}</label>
        </DropField>
        <DropField k="相手" :v="oppLabel" :active="!!f.opponent.trim() || f.opponentStrength !== 'all'">
          <input class="inp" placeholder="名前で絞り込み" :value="f.opponent" @input="set({ opponent: ($event.target as HTMLInputElement).value })" />
          <label v-for="(l, v) in STRENGTH" :key="v"><input type="radio" :checked="f.opponentStrength === v" @change="set({ opponentStrength: v })" />{{ l }}</label>
        </DropField>
        <DropField k="結果・終局" :v="resultLabel" :active="f.outcome !== 'all' || f.endReasons.length !== 5">
          <SegButtons :model-value="f.outcome" :options="[['all', 'すべて'], ['win', '勝ち'], ['loss', '負け']]" @update:model-value="set({ outcome: $event })" />
          <label v-for="r in endReasonKeys" :key="r"><input type="checkbox" :checked="f.endReasons.includes(r)" @change="set({ endReasons: toggle(f.endReasons, r) })" />{{ END_REASON_LABEL[r] }}</label>
        </DropField>
        <DropField k="手数" :v="f.minMoves > 0 ? `${f.minMoves}手以上` : 'すべて'" :active="f.minMoves > 0">
          <label v-for="n in [0, 50, 80, 100, 150]" :key="n"><input type="radio" :checked="f.minMoves === n" @change="set({ minMoves: n })" />{{ n ? `${n}手以上` : 'すべて' }}</label>
        </DropField>
        <DropField k="ルール" :v="f.rules.length ? f.rules.map((r) => RULES_LABEL[r]).join('・') : 'すべて'" :active="f.rules.length > 0">
          <label v-for="r in rulesKeys" :key="r"><input type="checkbox" :checked="f.rules.includes(r)" @change="set({ rules: toggle(f.rules, r) })" />{{ RULES_LABEL[r] }}</label>
        </DropField>
      </div>
    </div>
  </div>
</template>
