<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import BoardSvg from '../components/BoardSvg.vue'
import LossChart from '../components/LossChart.vue'
import ResultBadge from '../components/ResultBadge.vue'
import SourceTag from '../components/SourceTag.vue'
import StoneLabel from '../components/StoneLabel.vue'
import { analyzer, enqueue } from '../composables/analyzer'
import { useLive } from '../composables/live'
import { useAnalyses, useGames } from '../composables/data'
import { compareToUsual, formatUsualDiff } from '../lib/stats'
import { fmtDate, toast } from '../composables/ui'
import { boardAt } from '../lib/board'
import { canAnalyze } from '../lib/browserAnalysis'
import { db, deleteGame, updateGame } from '../lib/db'
import { formatRank, formatRankShort } from '../lib/rank'
import { BLUNDER_THRESHOLD, formatEst, gameSkill, MATCH_TOP, MIN_RATED_MOVES, PHASE_LABEL } from '../lib/skill'
import { coordToGtp, parseSgf } from '../lib/sgf'
import { END_REASON_LABEL, GAME_TYPE_LABEL, RULES_LABEL, TIME_CLASS_LABEL, type GameType, type Outcome, type Phase, type TimeClass } from '../lib/types'

const props = defineProps<{ id: string }>()
const router = useRouter()
const game = useLive(() => db.games.get(props.id).then((g) => g ?? null), [() => props.id])
const analysis = useLive(() => db.analyses.get(props.id), [() => props.id])
const parsed = computed(() => {
  if (!game.value?.sgf) return null
  try {
    return parseSgf(game.value.sgf)
  } catch {
    return null
  }
})
const n = ref<number | null>(null)
watch(() => props.id, () => (n.value = null))
const total = computed(() => parsed.value?.moves.length ?? 0)
const cur = computed(() => n.value ?? total.value)
const board = computed(() => (parsed.value ? boardAt(parsed.value, cur.value) : null))
const skill = computed(() => (analysis.value ? gameSkill(analysis.value) : null))
const allGames = useGames()
const allAnalyses = useAnalyses()
/** 普段（それより前の直近 20 局の推定の平均）との比較 */
const usual = computed(() => compareToUsual(props.id, allGames.value ?? [], allAnalyses.value))
const rangeText = (r: [number, number] | null) => {
  if (!r) return ''
  const [a, b] = [formatRankShort(r[0]), formatRankShort(r[1])]
  return a === b ? `${a}前後` : `${a}〜${b}`
}
const evalAt = computed(() => analysis.value?.moves.find((m) => m.moveNumber === cur.value))
const evalNext = computed(() => analysis.value?.moves.find((m) => m.moveNumber === cur.value + 1))
const blunders = computed(() => (analysis.value?.moves ?? []).filter((m) => m.loss >= BLUNDER_THRESHOLD).sort((a, b) => b.loss - a.loss).slice(0, 8))
const lastMove = computed(() => (parsed.value && cur.value > 0 ? parsed.value.moves[cur.value - 1].coord : undefined))
const marks = computed(() => (evalNext.value?.best && evalNext.value.best !== evalNext.value.played ? [{ coord: evalNext.value.best, color: '#2f8a5b', label: 'AI' }] : []))
const moveText = computed(() => {
  const p = parsed.value
  if (!p || cur.value === 0) return ''
  const m = p.moves[cur.value - 1]
  let s = `${cur.value}手目 ${m.color === 'B' ? '黒' : '白'} ${coordToGtp(m.coord, p.size)}`
  if (evalAt.value) s += ` ・ 損失 ${evalAt.value.loss.toFixed(1)}目`
  return s
})
const analyzing = computed(() => analyzer.currentId === props.id)

function onKey(e: KeyboardEvent) {
  if ((e.target as HTMLElement).closest('input,textarea,select')) return
  if (e.key === 'ArrowRight') n.value = Math.min(total.value, cur.value + 1)
  if (e.key === 'ArrowLeft') n.value = Math.max(0, cur.value - 1)
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))

const update = (patch: Parameters<typeof updateGame>[1]) => updateGame(props.id, patch)
function setTags(v: string) {
  void update({ tags: v.split(/[,、，]/).map((t) => t.trim()).filter(Boolean) })
}
async function remove() {
  if (!confirm('この対局を削除しますか？')) return
  await deleteGame(props.id)
  toast('削除しました')
  router.push('/games')
}
function download() {
  if (!game.value?.sgf) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([game.value.sgf], { type: 'application/x-go-sgf' }))
  a.download = `${game.value.playedAt.slice(0, 10)}_${game.value.opponentName}.sgf`
  a.click()
}
const phases: Phase[] = ['opening', 'middle', 'end']
const OUTCOME: Record<Outcome, string> = { win: '勝ち', loss: '負け', draw: '持碁', unknown: '不明' }
</script>

<template>
  <div v-if="game === null" class="wrap"><div class="card span12 empty">対局が見つかりません</div></div>
  <div v-else-if="game" class="wrap">
    <div class="span12 row" style="justify-content: space-between">
      <div class="row">
        <button class="btn sub small" @click="router.back()">← 戻る</button>
        <h2 style="font-size: 18px">vs {{ game.opponentName }} <span class="muted" style="font-size: 13px">{{ formatRankShort(game.opponentRank) }}</span></h2>
        <SourceTag :source="game.source" />
        <ResultBadge :game="game" />
        <span class="muted">{{ fmtDate(game.playedAt, true) }}</span>
      </div>
      <div class="row">
        <a v-if="game.kifuEditUrl" class="btn sub small" :href="game.kifuEditUrl" target="_blank" rel="noopener">スマート棋譜で開く</a>
        <button v-if="game.sgf" class="btn sub small" @click="download">SGFを保存</button>
        <button class="btn danger small" @click="remove">削除</button>
      </div>
    </div>

    <div class="card span7">
      <template v-if="parsed && board">
        <div style="display: flex; justify-content: center">
          <BoardSvg :size="parsed.size" :cells="board.cells" :px="520" :last="lastMove" :marks="marks" />
        </div>
        <div class="row" style="margin-top: 10px">
          <button class="btn sub small" @click="n = 0">|◀</button>
          <button class="btn sub small" @click="n = Math.max(0, cur - 1)">◀</button>
          <input type="range" min="0" :max="total" :value="cur" style="flex: 1" @input="n = Number(($event.target as HTMLInputElement).value)" />
          <button class="btn sub small" @click="n = Math.min(total, cur + 1)">▶</button>
          <button class="btn sub small" @click="n = total">▶|</button>
          <span style="width: 70px; text-align: right">{{ cur }}手目</span>
        </div>
        <div class="muted small" style="margin-top: 6px">
          {{ moveText }}<template v-if="marks.length"> ／ 次の手でAIが推す手を緑の円で表示</template> ・ ←→キーで移動
        </div>
      </template>
      <div v-else class="empty">棋譜がありません</div>
    </div>

    <div class="span5" style="display: flex; flex-direction: column; gap: 16px">
      <div class="card">
        <h3>
          AI解析
          <small>{{ analysis ? `${analysis.engine === 'lite' ? '軽量評価' : '標準解析'}${analysis.engineInfo ? ` ・ ${analysis.engineInfo}` : ''}` : '未解析' }}</small>
        </h3>
        <template v-if="skill && analysis">
          <div class="row" style="align-items: baseline; gap: 16px">
            <div>
              <div class="muted small">この局の出来（推定棋力）</div>
              <div style="font-size: 26px; font-weight: bold">
                <span :title="skill.all.est == null && skill.all.basis === 'agreement' ? `数えた手が${skill.all.counted}手で、判定に要る${MIN_RATED_MOVES}手に足りません（一手目と勝負がついた後の手は数えません）` : ''">{{ formatEst(skill.all) }}</span><span v-if="!skill.reliable && skill.all.est != null" style="font-size: 12px; color: #aaa"> 参考値</span>
                <span v-if="skill.all.estRange" class="muted" style="font-size: 12px; font-weight: normal" title="1局の手数から見込まれるぶれ幅">（{{ rangeText(skill.all.estRange) }}）</span>
              </div>
              <div v-if="usual" class="small" :title="`この対局より前の${usual.count}局の推定の平均と比べています`">
                普段（{{ formatRank(usual.usual) }}）より <b :style="{ color: usual.diff >= 0.5 ? '#2f8a5b' : usual.diff <= -0.5 ? '#c2473a' : undefined }">{{ formatUsualDiff(usual.diff) }}</b>
              </div>
            </div>
            <div class="small">
              平均損失 <b>{{ skill.all.avgLoss.toFixed(2) }}目</b>/手<br />
              <template v-if="skill.all.matchRate != null"><span :title="`打った手が AI の候補の上位${MATCH_TOP}手以内に入っていた割合`">AI一致率 <b>{{ Math.round(skill.all.matchRate * 100) }}%</b></span> ・ </template>悪手 <b>{{ skill.all.blunders }}</b>
            </div>
          </div>
          <table style="margin-top: 8px">
            <tbody>
              <template v-for="p in phases" :key="p">
                <tr v-if="skill.phase[p].n">
                  <td>{{ PHASE_LABEL[p] }}</td>
                  <td>{{ formatEst(skill.phase[p]) }}</td>
                  <td class="muted">{{ skill.phase[p].avgLoss.toFixed(2) }}目/手</td>
                  <td class="muted">{{ skill.phase[p].n }}手</td>
                </tr>
              </template>
            </tbody>
          </table>
          <div style="margin-top: 10px">
            <LossChart :moves="analysis.moves" :total="total || analysis.moves.at(-1)!.moveNumber" :current="cur" @pick="n = $event" />
          </div>
          <div v-if="blunders.length" class="small" style="margin-top: 6px">
            大きな悪手:
            <button v-for="b in blunders" :key="b.moveNumber" class="chip" style="border: 0; cursor: pointer" @click="n = b.moveNumber - 1">
              {{ b.moveNumber }}手目 −{{ b.loss.toFixed(1) }}
            </button>
          </div>
          <button v-if="canAnalyze(game)" class="btn sub small" style="margin-top: 10px" :disabled="analyzing" @click="enqueue([game.id])">解析し直す</button>
        </template>
        <template v-else>
          <div v-if="analyzing" class="small">
            解析中… {{ analyzer.move }}/{{ analyzer.moves }}局面
            <div class="progress" style="margin-top: 6px"><div :style="{ width: (analyzer.move / Math.max(1, analyzer.moves)) * 100 + '%' }" /></div>
          </div>
          <div v-else-if="canAnalyze(game)" class="row">
            <span class="muted">未解析です。</span>
            <button class="btn small" @click="enqueue([game.id])">このブラウザで解析する</button>
          </div>
          <div v-else class="muted">棋譜が無いため解析できません。</div>
          <div v-if="analyzer.error" class="error" style="margin-top: 6px">解析できませんでした: {{ analyzer.error }}</div>
        </template>
      </div>

      <div class="card">
        <h3>対局情報</h3>
        <div class="grid2">
          <div class="field">手番<div><StoneLabel :color="game.myColor" /> {{ game.myName }} <span v-if="game.myRank != null" class="muted">{{ formatRankShort(game.myRank) }}</span></div></div>
          <div class="field">終局<div>{{ END_REASON_LABEL[game.endReason] }} ・ {{ game.moveCount }}手</div></div>
          <div class="field">
            手合・ルール
            <div>
              {{ game.boardSize }}路 ・ {{ game.handicap ? `${game.handicap}子局` : '互先' }}<template v-if="game.komi != null"> ・ コミ{{ game.komi }}</template>
              <template v-if="game.rules"> ・ {{ RULES_LABEL[game.rules] }}</template>
            </div>
          </div>
          <label class="field">
            結果
            <select :value="game.outcome" @change="update({ outcome: ($event.target as HTMLSelectElement).value as Outcome })">
              <option v-for="(l, k) in OUTCOME" :key="k" :value="k">{{ l }}</option>
            </select>
          </label>
          <label class="field">
            持ち時間 <span v-if="game.timeText">（{{ game.timeText }}）</span>
            <select :value="game.timeClass" @change="update({ timeClass: ($event.target as HTMLSelectElement).value as TimeClass })">
              <option v-for="(l, k) in TIME_CLASS_LABEL" :key="k" :value="k">{{ l }}</option>
            </select>
          </label>
          <label class="field">
            対局種別
            <select :value="game.gameType" @change="update({ gameType: ($event.target as HTMLSelectElement).value as GameType })">
              <option v-for="(l, k) in GAME_TYPE_LABEL" :key="k" :value="k">{{ l }}</option>
            </select>
          </label>
        </div>
        <label class="field" style="margin-top: 10px">
          タグ（読点・カンマ区切り）
          <input :key="game.id + game.tags.join()" :value="game.tags.join('、')" @change="setTags(($event.target as HTMLInputElement).value)" />
        </label>
        <label class="field" style="margin-top: 10px">
          メモ
          <textarea :key="game.id" rows="3" :value="game.note ?? ''" @change="update({ note: ($event.target as HTMLTextAreaElement).value })" />
        </label>
        <div v-if="game.kifuShareUrl" class="small" style="margin-top: 8px">閲覧用URL: <a :href="game.kifuShareUrl" target="_blank" rel="noopener">{{ game.kifuShareUrl }}</a></div>
      </div>
    </div>
  </div>
</template>
