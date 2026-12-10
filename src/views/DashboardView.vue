<script setup lang="ts">
import { computed, ref } from 'vue'
import FilterBar from '../components/FilterBar.vue'
import MiniBoard from '../components/MiniBoard.vue'
import PhaseBars from '../components/PhaseBars.vue'
import RecentGrid from '../components/RecentGrid.vue'
import ResultBadge from '../components/ResultBadge.vue'
import SegButtons from '../components/SegButtons.vue'
import SkillChart from '../components/SkillChart.vue'
import { MA_WINDOW, TC_COLOR, valueOf, type PhaseKey } from '../components/skillChart'
import SourceTag from '../components/SourceTag.vue'
import StoneLabel from '../components/StoneLabel.vue'
import WinTrendChart from '../components/WinTrendChart.vue'
import { useAccounts, useAnalyses, useCurrentFilter, useGames, useGlobalIndex } from '../composables/data'
import { ago, fmtDate, pct } from '../composables/ui'
import { applyFilter } from '../lib/filter'
import { formatRank, formatRankShort } from '../lib/rank'
import { formatEst, gameSkill, MATCH_TOP, PHASE_LABEL } from '../lib/skill'
import {
  compareToUsual,
  formatUsualDiff,
  bestWinStreak,
  conditionalWinRates,
  currentStreak,
  frequentOpponents,
  mean,
  phaseLossShare,
  skillSeries,
  winLoss,
  type SkillPoint,
} from '../lib/stats'
import { SOURCE_LABEL, TIME_CLASS_LABEL, type Phase, type Source, type TimeClass } from '../lib/types'

const emit = defineEmits<{ add: [] }>()
const all = useGames()
const analyses = useAnalyses()
const accounts = useAccounts()
const filter = useCurrentFilter()
const skillX = ref<'count' | 'date'>('count')
const trendX = ref<'count' | 'date'>('count')
const phase = ref<PhaseKey>('all')

const games = computed(() => all.value ?? [])
const globalIndex = useGlobalIndex(all)
const result = computed(() => applyFilter(games.value, filter.value))
const allTags = computed(() => [...new Set(games.value.flatMap((g) => g.tags))].sort())
const sel = computed(() => result.value.games)
const points = computed(() => skillSeries(sel.value, analyses.value))

const wl = computed(() => winLoss(sel.value))
const prevWl = computed(() => winLoss(result.value.previous))
const streak = computed(() => currentStreak(sel.value))
const best = computed(() => bestWinStreak(sel.value))
const analyzedSel = computed(() => points.value.filter((p) => p.skill))
const blundersAvg = computed(() => mean(analyzedSel.value.map((p) => p.skill!.all.blunders)))
const prevBlunders = computed(() => mean(skillSeries(result.value.previous, analyses.value).filter((p) => p.skill).map((p) => p.skill!.all.blunders)))

// 推定棋力の要約（直近20局と、その前の20局）。日数ではなく局数で比べる
const relPts = computed(() => analyzedSel.value.filter((p) => p.skill!.reliable))
const last20 = computed(() => relPts.value.slice(-MA_WINDOW))
const prev20 = computed(() => relPts.value.slice(-2 * MA_WINDOW, -MA_WINDOW))
const st = (p: SkillPoint) => (phase.value === 'all' ? p.skill!.all : p.skill!.phase[phase.value as Phase])
const est = (ps: SkillPoint[]) => mean(ps.map((p) => valueOf(p, phase.value)).filter((v): v is number => v != null))
const avgLoss = (ps: SkillPoint[]) => mean(ps.map((p) => st(p).avgLoss))
const top3 = (ps: SkillPoint[]) => mean(ps.map((p) => st(p).matchRate).filter((v): v is number => v != null))
const summary = computed(() => ({
  e20: est(last20.value),
  ePrev: est(prev20.value),
  l20: avgLoss(last20.value),
  lPrev: avgLoss(prev20.value),
  t20: top3(last20.value),
  tPrev: top3(prev20.value),
}))
const tcs = computed(() => [...new Set(analyzedSel.value.map((p) => p.game.timeClass))] as TimeClass[])
const byTc = computed(() => tcs.value.map((tc) => ({ tc, v: est(relPts.value.filter((p) => p.game.timeClass === tc)) })))
const insight = computed(() => {
  let s = ''
  const fastV = byTc.value.find((x) => x.tc === 'fast')?.v
  const normV = byTc.value.find((x) => x.tc === 'normal')?.v
  if (fastV != null && normV != null) s += `早碁は通常の碁より平均で${Math.abs(normV - fastV).toFixed(1)}段${fastV < normV ? '低め' : '高め'}。`
  let bestP: SkillPoint | null = null
  for (const p of relPts.value) if ((valueOf(p, phase.value) ?? -99) > (bestP ? (valueOf(bestP, phase.value) ?? -99) : -99)) bestP = p
  if (bestP) {
    const d = new Date(bestP.game.playedAt)
    s += `最高は ${d.getMonth() + 1}/${d.getDate()} ${SOURCE_LABEL[bestP.game.source]} の${formatRank(valueOf(bestP, phase.value))}。`
  }
  return s
})

const share = computed(() => phaseLossShare(points.value))
const shareTop = computed(() => {
  if (!share.value) return ''
  const top = (Object.entries(share.value) as [Phase, number][]).sort((a, b) => b[1] - a[1])[0]
  return `損失の合計のうち、${PHASE_LABEL[top[0]]}が ${Math.round(top[1] * 100)}% を占めています。`
})
const conds = computed(() => conditionalWinRates(sel.value))
const condInsight = computed(() => {
  const pairs = conds.value
    .map((c) => {
      const rows = c.rows.filter((r) => r.wl.wins + r.wl.losses >= 10 && r.wl.rate != null)
      if (rows.length < 2) return null
      const lo = rows.reduce((a, b) => (a.wl.rate! < b.wl.rate! ? a : b))
      const hi = rows.reduce((a, b) => (a.wl.rate! > b.wl.rate! ? a : b))
      return { lo: lo.label, diff: hi.wl.rate! - lo.wl.rate! }
    })
    .filter((x): x is { lo: string; diff: number } => !!x && x.diff >= 0.05)
    .sort((a, b) => b.diff - a.diff)
    .slice(0, 2)
  return pairs.length ? `${pairs.map((p) => p.lo).join('と')}で勝率が落ちやすい傾向` : ''
})

const syncChips = computed(() => {
  const sources = [...new Set(games.value.map((g) => g.source))] as Source[]
  return sources.map((s) => {
    const acc = accounts.value.find((a) => a.source === s && a.lastSyncAt)
    const lastAdded = games.value.filter((g) => g.source === s).reduce((m, g) => (g.createdAt > m ? g.createdAt : m), '')
    const label =
      s === 'ogs' && acc?.lastSyncAt ? `OGS 同期 ${ago(acc.lastSyncAt)}` : `${SOURCE_LABEL[s]} ${s === 'real' ? '記録' : '取込'} ${lastAdded ? ago(lastAdded) : '—'}`
    const stale = lastAdded ? Date.now() - new Date(lastAdded).getTime() > 14 * 86400e3 : true
    return { s, label, color: stale ? '#d9a441' : '#2f8a5b' }
  })
})
const now = new Date()
const today = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日（${'日月火水木金土'[now.getDay()]}）`
const month = computed(() => {
  const gs = games.value.filter((g) => {
    const d = new Date(g.playedAt)
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
  })
  return { n: gs.length, analyzed: gs.filter((g) => analyses.value.has(g.id)).length }
})
const recent = computed(() =>
  sel.value
    .slice(-8)
    .reverse()
    .map((g) => {
      const a = analyses.value.get(g.id)
      return { g, s: a ? gameSkill(a) : null, u: compareToUsual(g.id, games.value, analyses.value) }
    }),
)
const opps = computed(() => frequentOpponents(sel.value))
const condColors = ['#1f2a2e', '#9bb3b6', '#c9b98f']
const delta = (v: number | null | undefined, invert = false) => (v == null || Number.isNaN(v) ? null : { up: v > 0, good: invert ? v < 0 : v > 0, abs: Math.abs(v) })
const bestMonth = computed(() => (best.value.endedAt ? `（${new Date(best.value.endedAt).getFullYear()}年${new Date(best.value.endedAt).getMonth() + 1}月）` : ''))
</script>

<template>
  <div v-if="all" class="wrap">
    <div v-if="!games.length" class="card span12 empty">
      <h2 style="margin-bottom: 10px">ようこそ</h2>
      あちこちの対局場で打った碁を1か所にまとめて、棋力の推移を見られるようにします。<br />
      OGSはアカウント名を登録するだけで同期できます。野狐・東洋囲碁・PlayGo.gg はSGFを取り込み、リアル対局はスマート棋譜で記録します。
      <div class="row" style="justify-content: center; margin-top: 16px">
        <button class="btn" @click="emit('add')">＋ 対局を追加</button>
        <RouterLink class="btn sub" to="/accounts">対局場の連携</RouterLink>
      </div>
    </div>
    <template v-else>
      <div class="hello span12">
        <div>
          <h1>おかえりなさい</h1>
          <p>{{ today }} ・ 今月は {{ month.n }} 局（うち AI解析済み {{ month.analyzed }}局）</p>
        </div>
        <div class="sync">
          <span v-for="c in syncChips" :key="c.s"><i class="dot" :style="{ background: c.color }" />{{ c.label }}</span>
        </div>
      </div>

      <FilterBar v-model="filter" :result="result" :total="games.length" :all-tags="allTags" />

      <div class="card kpi span3">
        <div class="l">対象の対局数</div>
        <div class="v">{{ sel.length }}</div>
        <div class="d">全 {{ games.length.toLocaleString() }}局 のうち</div>
      </div>
      <div class="card kpi span3">
        <div class="l">対象の勝率</div>
        <div class="v">{{ pct(wl.rate) }}</div>
        <div class="d">
          {{ wl.wins }}勝{{ wl.losses }}敗
          <template v-if="prevWl.rate != null && wl.rate != null && result.previous.length >= 10">
            ・ その前の{{ result.previous.length }}局比
            <span :class="(wl.rate - prevWl.rate) >= 0 ? 'up' : 'dn'">{{ wl.rate >= prevWl.rate ? '▲' : '▼' }}{{ Math.abs((wl.rate - prevWl.rate) * 100).toFixed(1) }}pt</span>
          </template>
        </div>
      </div>
      <div class="card kpi span3">
        <div class="l">現在の連勝</div>
        <div class="v">{{ streak.kind ? `${streak.length} 連${streak.kind === 'win' ? '勝' : '敗'}` : '—' }}</div>
        <div class="d">最高記録 {{ best.length }}連勝{{ bestMonth }}</div>
      </div>
      <div class="card kpi span3">
        <div class="l">AI解析済み</div>
        <div class="v">{{ analyzedSel.length }} <span style="font-size: 16px; color: var(--sub)">/ {{ sel.length }}局</span></div>
        <div class="d">
          平均悪手 <b>{{ blundersAvg != null ? blundersAvg.toFixed(1) : '—' }}</b>手/局
          <span v-if="delta(blundersAvg != null && prevBlunders != null ? blundersAvg - prevBlunders : null, true)" :class="blundersAvg! <= prevBlunders! ? 'up' : 'dn'">
            {{ blundersAvg! >= prevBlunders! ? '▲' : '▼' }}{{ Math.abs(blundersAvg! - prevBlunders!).toFixed(1) }}
          </span>
        </div>
      </div>

      <div class="card span12">
        <h3>
          <span class="row" style="gap: 12px">
            1局ごとの推定棋力
            <SegButtons v-model="skillX" :options="[['count', '局数'], ['date', '期間']]" />
            <small>KataGo解析の損失目数から換算（換算表は暫定）</small>
          </span>
          <span class="pills">
            <button v-for="p in (['all', 'opening', 'middle', 'end'] as PhaseKey[])" :key="p" :class="{ on: phase === p }" @click="phase = p">
              {{ { all: '全体', opening: '序盤', middle: '中盤', end: '終盤' }[p] }}
            </button>
          </span>
        </h3>
        <div style="display: flex; gap: 20px">
          <div style="flex: 1; min-width: 0">
            <div class="legend" style="margin-bottom: 4px">
              <span v-for="tc in tcs" :key="tc"><i class="dot" :style="{ background: TC_COLOR[tc] }" />{{ TIME_CLASS_LABEL[tc] }}</span>
              <span style="color: #aaa">○ 着手40手未満（参考値）</span>
              <span v-for="tc in tcs" :key="'ma' + tc">
                <svg width="22" height="8"><line x1="0" x2="22" y1="4" y2="4" :stroke="TC_COLOR[tc]" stroke-width="3" /></svg>{{ TIME_CLASS_LABEL[tc] }}の{{ MA_WINDOW }}局平均
              </span>
              <span><svg width="22" height="8"><line x1="0" x2="22" y1="4" y2="4" stroke="#1f2a2e" stroke-width="1.5" stroke-dasharray="5 4" /></svg>全体</span>
            </div>
            <SkillChart :points="points" :global-index="globalIndex" :x-mode="skillX" :phase="phase" />
          </div>
          <div class="side-stat" style="width: 220px; border-left: 1px solid #eee7d8; padding-left: 18px; display: flex; flex-direction: column; gap: 12px">
            <div>
              <div class="k">直近{{ last20.length }}局の平均</div>
              <div style="font-size: 26px; font-weight: bold">{{ formatRank(summary.e20) }} <span style="font-size: 14px; color: var(--sub)">相当</span></div>
              <div v-if="summary.e20 != null && summary.ePrev != null" class="small">
                その前の{{ prev20.length }}局 {{ formatRank(summary.ePrev) }} から
                <span :class="summary.e20 >= summary.ePrev ? 'up' : 'dn'">{{ summary.e20 >= summary.ePrev ? '▲' : '▼' }}{{ Math.abs(summary.e20 - summary.ePrev).toFixed(1) }}段</span>
              </div>
            </div>
            <div>
              <div class="k">1手あたり平均損失</div>
              <div style="font-size: 18px; font-weight: bold">
                {{ summary.l20 != null ? `${summary.l20.toFixed(2)}目` : '—' }}
                <span v-if="summary.l20 != null && summary.lPrev != null" :class="summary.l20 <= summary.lPrev ? 'up' : 'dn'" style="font-size: 12px">
                  {{ summary.l20 >= summary.lPrev ? '▲' : '▼' }}{{ Math.abs(summary.l20 - summary.lPrev).toFixed(2) }}
                </span>
              </div>
            </div>
            <div v-if="summary.t20 != null">
              <div class="k">AI一致率（上位{{ MATCH_TOP }}手）</div>
              <div style="font-size: 18px; font-weight: bold">{{ pct(summary.t20) }}</div>
            </div>
            <div v-if="byTc.length > 1" class="small">
              <div v-for="x in byTc" :key="x.tc" class="row" style="justify-content: space-between">
                <span class="muted">{{ TIME_CLASS_LABEL[x.tc] }}の平均</span><b>{{ formatRank(x.v) }}</b>
              </div>
            </div>
            <div v-if="insight" class="hint">💡 {{ insight }}</div>
          </div>
        </div>
      </div>

      <div class="card span8">
        <h3>
          <span class="row" style="gap: 12px">勝率の推移 <SegButtons v-model="trendX" :options="[['count', '局数'], ['date', '期間']]" /></span>
          <small>集計対象に連動（{{ sel.length }}局）</small>
        </h3>
        <div class="legend" style="margin-bottom: 6px">
          <span><svg width="22" height="8"><line x1="0" x2="22" y1="4" y2="4" stroke="#1f2a2e" stroke-width="3" /></svg>20局移動勝率</span>
          <span><svg width="22" height="8"><line x1="0" x2="22" y1="4" y2="4" stroke="#9bb3b6" stroke-width="2" /></svg>50局移動勝率</span>
          <span><i class="dot" style="background: #2f8a5b; border-radius: 1px" />勝ち</span>
          <span><i class="dot" style="background: #c2473a; border-radius: 1px" />負け</span>
        </div>
        <WinTrendChart :games="sel" :global-index="globalIndex" :x-mode="trendX" />
      </div>

      <div class="card span4">
        <h3>条件別の勝率 <small>集計対象に連動（{{ sel.length }}局）</small></h3>
        <div v-for="c in conds" :key="c.label" style="margin-bottom: 12px">
          <div class="muted small" style="margin-bottom: 5px">{{ c.label }}</div>
          <template v-for="(r, k) in c.rows" :key="r.label">
            <div v-if="r.wl.wins + r.wl.losses > 0" class="row" style="gap: 8px; margin-bottom: 4px">
              <span style="width: 34px; font-size: 12px">{{ r.label }}</span>
              <div class="bar" style="flex: 1; height: 12px"><div :style="{ width: (r.wl.rate ?? 0) * 100 + '%', background: condColors[k] }" /></div>
              <b style="width: 34px; text-align: right; font-size: 12px">{{ pct(r.wl.rate, 0) }}</b>
              <span class="muted" style="width: 40px; font-size: 11px; text-align: right">{{ r.wl.wins + r.wl.losses }}局</span>
            </div>
          </template>
        </div>
        <div v-if="condInsight" class="hint">💡 {{ condInsight }}</div>
      </div>

      <div class="card span8">
        <h3>最近の対局 <small><RouterLink to="/games">すべて見る →</RouterLink></small></h3>
        <table>
          <thead>
            <tr><th></th><th>日時</th><th>サイト</th><th>相手</th><th>手番</th><th>結果</th><th>推定棋力</th><th>手数</th><th>AI解析</th><th>タグ</th></tr>
          </thead>
          <tbody>
            <tr v-for="{ g, s, u } in recent" :key="g.id" class="click" @click="$router.push(`/games/${g.id}`)">
              <td><MiniBoard :game="g" /></td>
              <td class="muted small">{{ fmtDate(g.playedAt) }}</td>
              <td><SourceTag :source="g.source" /></td>
              <td><b>{{ g.opponentName }}</b> <span class="muted small">{{ formatRankShort(g.opponentRank) }}</span></td>
              <td><StoneLabel :color="g.myColor" /></td>
              <td><ResultBadge :game="g" /></td>
              <td>
                <b :style="{ opacity: s && !s.reliable ? 0.5 : 1 }">{{ s ? formatEst(s.all) : '—' }}</b>
                <div v-if="u" class="small" :style="{ color: u.diff >= 0.5 ? '#2f8a5b' : u.diff <= -0.5 ? '#c2473a' : '#999' }" title="この対局より前の直近20局の推定の平均と比べて">
                  普段より{{ formatUsualDiff(u.diff) === '普段どおり' ? ' ±0' : formatUsualDiff(u.diff) }}
                </div>
              </td>
              <td>{{ g.moveCount }}</td>
              <td class="muted" style="font-size: 11px">
                <template v-if="s">📈 悪手 {{ s.all.blunders }}</template>
                <span v-else style="color: #d9a441">⏳ 未解析</span>
              </td>
              <td><span v-for="t in g.tags" :key="t" class="chip">{{ t }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="span4" style="display: flex; flex-direction: column; gap: 16px">
        <div class="card">
          <h3>損しやすい局面 <small>集計対象に連動 ・ AI解析</small></h3>
          <template v-if="share">
            <PhaseBars :share="share" />
            <div class="hint" style="margin-top: 10px">💡 {{ shareTop }}</div>
          </template>
          <div v-else class="muted">解析済みの対局がありません</div>
        </div>
        <div class="card">
          <h3>よく当たる相手 <small>集計対象に連動</small></h3>
          <table>
            <thead><tr><th>相手</th><th>サイト</th><th>対局</th><th>成績</th><th style="width: 80px"></th></tr></thead>
            <tbody>
              <tr v-for="o in opps" :key="o.name">
                <td><b>{{ o.name }}</b></td>
                <td><SourceTag v-for="s in o.sources" :key="s" :source="s" /></td>
                <td>{{ o.games }}</td>
                <td class="nowrap">{{ o.wl.wins }}勝{{ o.wl.losses }}敗</td>
                <td>
                  <div class="bar">
                    <div :style="{ width: (o.wl.rate ?? 0) * 100 + '%', background: '#2f8a5b' }" />
                    <div :style="{ width: (1 - (o.wl.rate ?? 0)) * 100 + '%', background: '#e6a79f' }" />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card span12">
        <h3>直近{{ Math.min(100, sel.length) }}局の勝敗 <small>1行20局 ・ 濃い色は通常・長考、薄い色は早碁 ・ クリックで対局へ</small></h3>
        <RecentGrid v-if="sel.length" :games="sel.slice(-100)" :global-index="globalIndex" />
      </div>
    </template>
  </div>
</template>

