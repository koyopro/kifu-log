<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import MiniBoard from '../components/MiniBoard.vue'
import ResultBadge from '../components/ResultBadge.vue'
import SourceTag from '../components/SourceTag.vue'
import StoneLabel from '../components/StoneLabel.vue'
import { useAnalyses, useGames, useGlobalIndex } from '../composables/data'
import { fmtDate } from '../composables/ui'
import { formatRank, formatRankShort } from '../lib/rank'
import { gameSkill } from '../lib/skill'
import { TIME_CLASS_LABEL } from '../lib/types'

const props = defineProps<{ q?: string }>()
const PAGE = 50
const games = useGames()
const analyses = useAnalyses()
const globalIndex = useGlobalIndex(games)
const page = ref(0)
watch(() => props.q, () => (page.value = 0))
const list = computed(() => {
  const q = (props.q ?? '').trim().toLowerCase()
  const all = (games.value ?? []).slice().reverse()
  if (!q) return all
  return all.filter(
    (g) =>
      g.opponentName.toLowerCase().includes(q) ||
      g.tags.some((t) => t.toLowerCase().includes(q)) ||
      g.playedAt.slice(0, 10).includes(q) ||
      fmtDate(g.playedAt, true).includes(q) ||
      (g.note ?? '').toLowerCase().includes(q),
  )
})
const pages = computed(() => Math.max(1, Math.ceil(list.value.length / PAGE)))
const shown = computed(() =>
  list.value.slice(page.value * PAGE, page.value * PAGE + PAGE).map((g) => {
    const a = analyses.value.get(g.id)
    return { g, s: a ? gameSkill(a) : null }
  }),
)
</script>
<template>
  <div class="wrap">
    <div class="card span12">
      <h3>対局一覧 <small>{{ q ? `「${q}」の検索結果 ${list.length}局` : `${list.length}局` }}</small></h3>
      <table>
        <thead>
          <tr><th></th><th>#</th><th>日時</th><th>サイト</th><th>相手</th><th>手番</th><th>結果</th><th>盤</th><th>持ち時間</th><th>推定棋力</th><th>手数</th><th>タグ</th></tr>
        </thead>
        <tbody>
          <tr v-for="{ g, s } in shown" :key="g.id" class="click" @click="$router.push(`/games/${g.id}`)">
            <td><MiniBoard :game="g" :px="30" /></td>
            <td class="muted">{{ globalIndex.get(g.id) }}</td>
            <td class="muted small nowrap">{{ fmtDate(g.playedAt, true) }}</td>
            <td><SourceTag :source="g.source" /></td>
            <td><b>{{ g.opponentName }}</b> <span class="muted">{{ formatRankShort(g.opponentRank) }}</span></td>
            <td><StoneLabel :color="g.myColor" /><span v-if="g.handicap > 0" class="muted"> {{ g.handicap }}子</span></td>
            <td><ResultBadge :game="g" /></td>
            <td>{{ g.boardSize }}</td>
            <td>{{ TIME_CLASS_LABEL[g.timeClass] }}</td>
            <td><b :style="{ opacity: s && !s.reliable ? 0.5 : 1 }">{{ s ? formatRank(s.all.est) : '—' }}</b></td>
            <td>{{ g.moveCount }}</td>
            <td><span v-for="t in g.tags" :key="t" class="chip">{{ t }}</span></td>
          </tr>
        </tbody>
      </table>
      <div v-if="pages > 1" class="row" style="justify-content: center; margin-top: 12px">
        <button class="btn sub small" :disabled="page === 0" @click="page--">← 新しい</button>
        <span class="muted">{{ page + 1 }} / {{ pages }}</span>
        <button class="btn sub small" :disabled="page >= pages - 1" @click="page++">古い →</button>
      </div>
    </div>
  </div>
</template>
