<script setup lang="ts">
import { computed } from 'vue'
import { analyzer, enqueue, stop } from '../composables/analyzer'
import { useAnalyses, useGames } from '../composables/data'
import { canAnalyze } from '../lib/browserAnalysis'
import { KATAGO_MODEL } from '../analysis/model'

const games = useGames()
const analyses = useAnalyses()
const pending = computed(() => (games.value ?? []).filter((g) => canAnalyze(g) && !analyses.value.has(g.id)).reverse())
const mb = (b: number) => (b / 1024 / 1024).toFixed(1)
const isMobile = /iPhone|iPad|Android/.test(navigator.userAgent)
</script>
<template>
  <div class="wrap">
    <div class="card span8">
      <h3>AI解析 <small>このブラウザで KataGo を動かして解析します（データはサーバーに同期されます）</small></h3>
      <div class="row" style="gap: 16px; margin-bottom: 12px">
        <div>
          <div class="muted small">未解析</div>
          <div style="font-size: 26px; font-weight: bold">{{ pending.length }}<span class="muted" style="font-size: 14px">局</span></div>
        </div>
        <div>
          <div class="muted small">解析済み</div>
          <div style="font-size: 26px; font-weight: bold">{{ analyses.size }}<span class="muted" style="font-size: 14px">局</span></div>
        </div>
        <div style="margin-left: auto" class="row">
          <button v-if="!analyzer.running" class="btn" :disabled="!pending.length" @click="enqueue(pending.map((g) => g.id))">未解析をすべて解析</button>
          <button v-else class="btn sub" @click="stop">止める</button>
        </div>
      </div>
      <div v-if="isMobile" class="hint" style="margin-bottom: 10px">スマホでは時間がかかり、電池も減りやすいので、まとめての解析はPCをおすすめします。</div>
      <div v-if="analyzer.running" style="margin-bottom: 12px">
        <div v-if="analyzer.model.total && analyzer.model.loaded < analyzer.model.total" class="small">
          AIを読み込み中… {{ mb(analyzer.model.loaded) }} / {{ mb(analyzer.model.total) }} MB（初回だけ）
          <div class="progress" style="margin-top: 4px"><div :style="{ width: (analyzer.model.loaded / analyzer.model.total) * 100 + '%' }" /></div>
        </div>
        <div v-else class="small">
          {{ analyzer.done + 1 }} / {{ analyzer.total }}局目を解析中… {{ analyzer.move }}/{{ analyzer.moves }}局面
          <div class="progress" style="margin-top: 4px"><div :style="{ width: (analyzer.move / Math.max(1, analyzer.moves)) * 100 + '%' }" /></div>
        </div>
      </div>
      <div v-if="analyzer.error" class="error">{{ analyzer.error }}</div>
      <table>
        <thead><tr><th>日時</th><th>相手</th><th>手数</th><th></th></tr></thead>
        <tbody>
          <tr v-for="g in pending.slice(0, 30)" :key="g.id">
            <td class="small muted">{{ g.playedAt.slice(0, 10) }}</td>
            <td>{{ g.opponentName }}</td>
            <td>{{ g.moveCount }}</td>
            <td style="text-align: right">
              <span v-if="analyzer.currentId === g.id" class="small">解析中…</span>
              <span v-else-if="analyzer.queue.includes(g.id)" class="small muted">順番待ち</span>
              <button v-else class="btn sub small" @click="enqueue([g.id])">解析</button>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="pending.length > 30" class="muted small" style="margin-top: 6px">ほか {{ pending.length - 30 }}局</div>
    </div>
    <div class="card span4">
      <h3>解析の方法</h3>
      <div class="small" style="line-height: 1.8">
        <p>各局面を {{ KATAGO_MODEL.name }} で1回ずつ評価し（探索はしません）、自分の着手の前後で目数がどれだけ減ったかを「損失」として数えます。1局ごとの推定棋力は、打った手を AI が次の一手としてどれだけ有力と見ていたか（AI一致度）から、野狐囲碁の段級位で換算します（スマート棋譜と同じ測り方）。この方式より前に解析した対局は、解析し直すまで平均損失から換算した値のままです。</p>
        <p style="margin-top: 8px">軽量な評価なので1局ごとの値は0.3〜0.5段ほどぶれます。推移は20局の移動平均で見てください。自分の手（一手目と勝負がついた後を除く）が50手未満の局は「判定不能」、80手未満の局は「参考値」とし、普段との比較には80手以上の局だけを使います。換算表はまだ暫定で、実際の棋譜で調整していく予定です。</p>
        <p style="margin-top: 8px">「AI一致率」は、打った手が AI の次の一手の候補で上位10手以内に入っていた割合です（参考表示。PlayGo の一致率に近い見え方になるようにしています）。推定棋力は一致したかどうかではなく、打った手に AI がつけた確率の高さ（AI一致度）から計算しています。</p>
      </div>
    </div>
  </div>
</template>
