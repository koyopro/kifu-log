import { useMemo, useState } from 'react'
import { MiniBoard, ResultBadge, Seg, SourceTag, StoneLabel } from '../components/bits'
import { PhaseBars, RecentGrid, WinTrendChart } from '../components/charts'
import { FilterBar } from '../components/FilterBar'
import { SkillChart, SkillLegend, valueOf, type PhaseKey } from '../components/SkillChart'
import { fmtDate, go, pct, useAccounts, useAnalyses, useCurrentFilter, useGames } from '../data'
import { applyFilter } from '../lib/filter'
import { formatRank, formatRankShort } from '../lib/rank'
import { gameSkill } from '../lib/skill'
import {
  bestWinStreak,
  conditionalWinRates,
  currentStreak,
  frequentOpponents,
  mean,
  phaseLossShare,
  skillSeries,
  winLoss,
} from '../lib/stats'
import { SOURCE_LABEL, TIME_CLASS_LABEL, type Source, type TimeClass } from '../lib/types'

function ago(iso: string) {
  const m = (Date.now() - new Date(iso).getTime()) / 60000
  if (m < 60) return `${Math.max(1, Math.round(m))}分前`
  if (m < 60 * 24) return `${Math.round(m / 60)}時間前`
  const d = Math.round(m / 60 / 24)
  return d === 1 ? '昨日' : `${d}日前`
}

function Delta({ v, unit, invert = false, digits = 1 }: { v: number | null; unit: string; invert?: boolean; digits?: number }) {
  if (v == null || Number.isNaN(v)) return null
  const good = invert ? v < 0 : v > 0
  return (
    <span className={good ? 'up' : 'dn'} style={{ fontSize: 12 }}>
      {v > 0 ? '▲' : '▼'}
      {Math.abs(v).toFixed(digits)}
      {unit}
    </span>
  )
}

export function Dashboard({ onAdd }: { onAdd: () => void }) {
  const all = useGames()
  const analyses = useAnalyses()
  const accounts = useAccounts()
  const [filter, setFilter] = useCurrentFilter()
  const [skillX, setSkillX] = useState<'count' | 'date'>('count')
  const [trendX, setTrendX] = useState<'count' | 'date'>('count')
  const [phase, setPhase] = useState<PhaseKey>('all')

  const games = all ?? []
  const globalIndex = useMemo(() => new Map(games.map((g, i) => [g.id, i + 1])), [games])
  const result = useMemo(() => applyFilter(games, filter), [games, filter])
  const allTags = useMemo(() => [...new Set(games.flatMap((g) => g.tags))].sort(), [games])
  const sel = result.games
  const points = useMemo(() => skillSeries(sel, analyses), [sel, analyses])

  if (!all) return null
  if (games.length === 0) {
    return (
      <div className="wrap">
        <div className="card span12 empty">
          <h2 style={{ marginBottom: 10 }}>ようこそ、碁録へ</h2>
          あちこちの対局場で打った碁を1か所にまとめて、棋力の推移を見られるようにします。
          <br />
          まずは対局を追加してください。OGSはアカウント名だけで同期でき、野狐・東洋囲碁・PlayGo.gg はSGFを取り込めます。
          <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
            <button className="btn" onClick={onAdd}>
              ＋ 対局を追加
            </button>
            <button className="btn sub" onClick={() => go('accounts')}>
              アカウント連携
            </button>
          </div>
        </div>
      </div>
    )
  }

  // KPI
  const wl = winLoss(sel)
  const prevWl = winLoss(result.previous)
  const streak = currentStreak(sel)
  const best = bestWinStreak(sel)
  const analyzedSel = points.filter((p) => p.skill)
  const blundersAvg = mean(analyzedSel.map((p) => p.skill!.all.blunders))
  const prevPoints = skillSeries(result.previous, analyses).filter((p) => p.skill)
  const prevBlunders = mean(prevPoints.map((p) => p.skill!.all.blunders))

  // 推定棋力の要約（直近20局とその前の20局）
  const relPts = analyzedSel.filter((p) => p.skill!.reliable)
  const last20 = relPts.slice(-20)
  const prev20 = relPts.slice(-40, -20)
  const est = (ps: typeof relPts) => mean(ps.map((p) => valueOf(p, phase)).filter((v): v is number => v != null))
  const avgLoss = (ps: typeof relPts) => mean(ps.map((p) => (phase === 'all' ? p.skill!.all : p.skill!.phase[phase]).avgLoss))
  const top3 = (ps: typeof relPts) => mean(ps.map((p) => (phase === 'all' ? p.skill!.all : p.skill!.phase[phase]).top3Rate))
  const e20 = est(last20)
  const ePrev = est(prev20)
  const l20 = avgLoss(last20)
  const lPrev = avgLoss(prev20)
  const t20 = top3(last20)
  const tPrev = top3(prev20)
  const tcs = [...new Set(analyzedSel.map((p) => p.game.timeClass))] as TimeClass[]
  const byTc = tcs.map((tc) => ({ tc, v: est(relPts.filter((p) => p.game.timeClass === tc)) }))
  const bestGame = relPts.reduce<(typeof relPts)[number] | null>((b, p) => ((valueOf(p, phase) ?? -99) > (b ? (valueOf(b, phase) ?? -99) : -99) ? p : b), null)
  let insight = ''
  const fastV = byTc.find((x) => x.tc === 'fast')?.v
  const normV = byTc.find((x) => x.tc === 'normal')?.v
  if (fastV != null && normV != null) insight += `早碁は通常の碁より平均で${Math.abs(normV - fastV).toFixed(1)}段${fastV < normV ? '低め' : '高め'}。`
  if (bestGame) {
    const d = new Date(bestGame.game.playedAt)
    insight += `最高は ${d.getMonth() + 1}/${d.getDate()} ${SOURCE_LABEL[bestGame.game.source]} の${formatRank(valueOf(bestGame, phase))}。`
  }

  const share = phaseLossShare(points)
  const conds = conditionalWinRates(sel)
  const condInsight = (() => {
    const pairs = conds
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
  })()

  // 同期状況
  const sources = [...new Set(games.map((g) => g.source))] as Source[]
  const syncChips = sources.map((s) => {
    const acc = accounts.find((a) => a.source === s && a.lastSyncAt)
    const lastAdded = games.filter((g) => g.source === s).reduce((m, g) => (g.createdAt > m ? g.createdAt : m), '')
    const label =
      s === 'ogs' && acc?.lastSyncAt ? `OGS 同期 ${ago(acc.lastSyncAt)}` : `${SOURCE_LABEL[s]} ${s === 'real' ? '入力' : '取込'} ${lastAdded ? ago(lastAdded) : '—'}`
    const stale = lastAdded ? Date.now() - new Date(lastAdded).getTime() > 14 * 86400e3 : true
    return { s, label, color: stale ? '#d9a441' : '#2f8a5b' }
  })

  const now = new Date()
  const monthGames = games.filter((g) => {
    const d = new Date(g.playedAt)
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
  })
  const monthAnalyzed = monthGames.filter((g) => analyses.has(g.id)).length
  const recent = sel.slice(-8).reverse()
  const opps = frequentOpponents(sel)
  const youbi = '日月火水木金土'[now.getDay()]

  return (
    <div className="wrap">
      <div className="hello span12">
        <div>
          <h1>おかえりなさい</h1>
          <p>
            {now.getFullYear()}年{now.getMonth() + 1}月{now.getDate()}日（{youbi}）・ 今月は {monthGames.length} 局（うち AI解析済み {monthAnalyzed}局）
          </p>
        </div>
        <div className="sync">
          {syncChips.map((c) => (
            <span key={c.s}>
              <i className="dot" style={{ background: c.color }} />
              {c.label}
            </span>
          ))}
        </div>
      </div>

      <FilterBar filter={filter} setFilter={setFilter} result={result} total={games.length} allTags={allTags} />

      <div className="card kpi span3">
        <div className="l">対象の対局数</div>
        <div className="v">{sel.length}</div>
        <div className="d">全 {games.length.toLocaleString()}局 のうち</div>
      </div>
      <div className="card kpi span3">
        <div className="l">対象の勝率</div>
        <div className="v">{pct(wl.rate)}</div>
        <div className="d">
          {wl.wins}勝{wl.losses}敗
          {prevWl.rate != null && wl.rate != null && result.previous.length >= 10 && (
            <>
              {' '}
              ・ その前の{result.previous.length}局比 <Delta v={(wl.rate - prevWl.rate) * 100} unit="pt" />
            </>
          )}
        </div>
      </div>
      <div className="card kpi span3">
        <div className="l">現在の連勝</div>
        <div className="v">{streak.kind ? `${streak.length} 連${streak.kind === 'win' ? '勝' : '敗'}` : '—'}</div>
        <div className="d">
          最高記録 {best.length}連勝
          {best.endedAt && `（${new Date(best.endedAt).getFullYear()}年${new Date(best.endedAt).getMonth() + 1}月）`}
        </div>
      </div>
      <div className="card kpi span3">
        <div className="l">AI解析済み</div>
        <div className="v">
          {analyzedSel.length} <span style={{ fontSize: 16, color: 'var(--sub)' }}>/ {sel.length}局</span>
        </div>
        <div className="d">
          平均悪手 <b>{blundersAvg != null ? blundersAvg.toFixed(1) : '—'}</b>手/局{' '}
          {blundersAvg != null && prevBlunders != null && <Delta v={blundersAvg - prevBlunders} unit="" invert />}
        </div>
      </div>

      <div className="card span12">
        <h3>
          <span className="row" style={{ gap: 12 }}>
            1局ごとの推定棋力
            <Seg value={skillX} options={[['count', '局数'], ['date', '期間']]} onChange={setSkillX} />
            <small>KataGo解析の損失目数・AI一致率から換算（換算表は暫定）</small>
          </span>
          <span className="pills">
            {(['all', 'opening', 'middle', 'end'] as PhaseKey[]).map((p) => (
              <button key={p} className={phase === p ? 'on' : ''} onClick={() => setPhase(p)}>
                {{ all: '全体', opening: '序盤', middle: '中盤', end: '終盤' }[p]}
              </button>
            ))}
          </span>
        </h3>
        <div style={{ display: 'flex', gap: 20 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <SkillLegend timeClasses={tcs} />
            <SkillChart points={points} globalIndex={globalIndex} xMode={skillX} phase={phase} />
          </div>
          <div style={{ width: 220, borderLeft: '1px solid #eee7d8', paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>
                直近{last20.length}局の平均
              </div>
              <div style={{ fontSize: 26, fontWeight: 'bold' }}>
                {formatRank(e20)} <span style={{ fontSize: 14, color: 'var(--sub)' }}>相当</span>
              </div>
              {e20 != null && ePrev != null && (
                <div style={{ fontSize: 12 }}>
                  その前の{prev20.length}局 {formatRank(ePrev)} から <Delta v={e20 - ePrev} unit="段" />
                </div>
              )}
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>1手あたり平均損失</div>
              <div style={{ fontSize: 18, fontWeight: 'bold' }}>
                {l20 != null ? `${l20.toFixed(2)}目` : '—'} {l20 != null && lPrev != null && <Delta v={l20 - lPrev} unit="" invert digits={2} />}
              </div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>AI一致率（上位3手）</div>
              <div style={{ fontSize: 18, fontWeight: 'bold' }}>
                {pct(t20)} {t20 != null && tPrev != null && <Delta v={(t20 - tPrev) * 100} unit="pt" />}
              </div>
            </div>
            {byTc.length > 1 && (
              <div style={{ fontSize: 12 }}>
                {byTc.map((x) => (
                  <div key={x.tc} className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="muted">{TIME_CLASS_LABEL[x.tc]}の平均</span>
                    <b>{formatRank(x.v)}</b>
                  </div>
                ))}
              </div>
            )}
            {insight && <div className="hint">💡 {insight}</div>}
          </div>
        </div>
      </div>

      <div className="card span8">
        <h3>
          <span className="row" style={{ gap: 12 }}>
            勝率の推移
            <Seg value={trendX} options={[['count', '局数'], ['date', '期間']]} onChange={setTrendX} />
          </span>
          <small>集計対象に連動（{sel.length}局）</small>
        </h3>
        <div className="legend" style={{ marginBottom: 6 }}>
          <span>
            <svg width="22" height="8">
              <line x1="0" x2="22" y1="4" y2="4" stroke="#1f2a2e" strokeWidth="3" />
            </svg>
            20局移動勝率
          </span>
          <span>
            <svg width="22" height="8">
              <line x1="0" x2="22" y1="4" y2="4" stroke="#9bb3b6" strokeWidth="2" />
            </svg>
            50局移動勝率
          </span>
          <span>
            <i className="dot" style={{ background: '#2f8a5b', borderRadius: 1 }} />
            勝ち
          </span>
          <span>
            <i className="dot" style={{ background: '#c2473a', borderRadius: 1 }} />
            負け
          </span>
        </div>
        <WinTrendChart games={sel} globalIndex={globalIndex} xMode={trendX} />
      </div>

      <div className="card span4">
        <h3>
          条件別の勝率 <small>集計対象に連動（{sel.length}局）</small>
        </h3>
        {conds.map((c) => (
          <div key={c.label} style={{ marginBottom: 12 }}>
            <div className="muted" style={{ fontSize: 12, marginBottom: 5 }}>
              {c.label}
            </div>
            {c.rows
              .filter((r) => r.wl.wins + r.wl.losses > 0)
              .map((r, k) => (
                <div key={r.label} className="row" style={{ gap: 8, marginBottom: 4 }}>
                  <span style={{ width: 34, fontSize: 12 }}>{r.label}</span>
                  <div className="bar" style={{ flex: 1, height: 12 }}>
                    <div style={{ width: `${(r.wl.rate ?? 0) * 100}%`, background: k === 0 ? '#1f2a2e' : k === 1 ? '#9bb3b6' : '#c9b98f' }} />
                  </div>
                  <b style={{ width: 34, textAlign: 'right', fontSize: 12 }}>{pct(r.wl.rate, 0)}</b>
                  <span className="muted" style={{ width: 40, fontSize: 11, textAlign: 'right' }}>
                    {r.wl.wins + r.wl.losses}局
                  </span>
                </div>
              ))}
          </div>
        ))}
        {condInsight && <div className="hint">💡 {condInsight}</div>}
      </div>

      <div className="card span8">
        <h3>
          最近の対局{' '}
          <small>
            <a href="#/games">すべて見る →</a>
          </small>
        </h3>
        <table>
          <thead>
            <tr>
              <th></th>
              <th>日時</th>
              <th>サイト</th>
              <th>相手</th>
              <th>手番</th>
              <th>結果</th>
              <th>推定棋力</th>
              <th>手数</th>
              <th>AI解析</th>
              <th>タグ</th>
            </tr>
          </thead>
          <tbody>
            {recent.map((g) => {
              const a = analyses.get(g.id)
              const s = a ? gameSkill(a) : null
              return (
                <tr key={g.id} className="click" onClick={() => go(`game/${g.id}`)}>
                  <td>
                    <MiniBoard game={g} />
                  </td>
                  <td className="muted" style={{ fontSize: 12 }}>
                    {fmtDate(g.playedAt)}
                  </td>
                  <td>
                    <SourceTag source={g.source} />
                  </td>
                  <td>
                    <b>{g.opponentName}</b> <span style={{ color: 'var(--mute)', fontSize: 12 }}>{formatRankShort(g.opponentRank)}</span>
                  </td>
                  <td>
                    <StoneLabel color={g.myColor} />
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <ResultBadge game={g} />
                  </td>
                  <td>
                    <b style={{ opacity: s && !s.reliable ? 0.5 : 1 }}>{s ? formatRank(s.all.est) : '—'}</b>
                  </td>
                  <td>{g.moveCount}</td>
                  <td style={{ fontSize: 11, color: 'var(--sub)' }}>{s ? `📈 悪手 ${s.all.blunders}` : <span style={{ color: '#d9a441' }}>⏳ 未解析</span>}</td>
                  <td>
                    {g.tags.map((t) => (
                      <span key={t} className="chip">
                        {t}
                      </span>
                    ))}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="span4" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="card">
          <h3>
            損しやすい局面 <small>集計対象に連動 ・ AI解析</small>
          </h3>
          {share ? (
            <>
              <PhaseBars share={share} />
              <div className="hint" style={{ marginTop: 10 }}>
                💡 損失の合計のうち、
                {(() => {
                  const top = (Object.entries(share) as [keyof typeof share, number][]).sort((a, b) => b[1] - a[1])[0]
                  return `${{ opening: '序盤', middle: '中盤', end: '終盤' }[top[0]]}が ${Math.round(top[1] * 100)}% を占めています。`
                })()}
              </div>
            </>
          ) : (
            <div className="muted">解析済みの対局がありません</div>
          )}
        </div>
        <div className="card">
          <h3>
            よく当たる相手 <small>集計対象に連動</small>
          </h3>
          <table>
            <thead>
              <tr>
                <th>相手</th>
                <th>サイト</th>
                <th>対局</th>
                <th>成績</th>
                <th style={{ width: 80 }}></th>
              </tr>
            </thead>
            <tbody>
              {opps.map((o) => (
                <tr key={o.name}>
                  <td>
                    <b>{o.name}</b>
                  </td>
                  <td>
                    {o.sources.map((s) => (
                      <SourceTag key={s} source={s} />
                    ))}
                  </td>
                  <td>{o.games}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {o.wl.wins}勝{o.wl.losses}敗
                  </td>
                  <td>
                    <div className="bar">
                      <div style={{ width: `${(o.wl.rate ?? 0) * 100}%`, background: '#2f8a5b' }} />
                      <div style={{ width: `${(1 - (o.wl.rate ?? 0)) * 100}%`, background: '#e6a79f' }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card span12">
        <h3>
          直近{Math.min(100, sel.length)}局の勝敗 <small>1行20局 ・ 濃い色は通常・長考、薄い色は早碁 ・ クリックで対局へ</small>
        </h3>
        {sel.length > 0 && <RecentGrid games={sel.slice(-100)} globalIndex={globalIndex} />}
      </div>
    </div>
  )
}
