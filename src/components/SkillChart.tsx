import { useMemo, useState } from 'react'
import { fmtDay, go, useWidth } from '../data'
import { formatRank } from '../lib/rank'
import { movingAverage, PHASE_LABEL } from '../lib/skill'
import type { SkillPoint } from '../lib/stats'
import { SOURCE_LABEL, TIME_CLASS_LABEL, type Phase, type TimeClass } from '../lib/types'

const TC_COLOR: Record<TimeClass, string> = { fast: '#e0703a', normal: '#3b7dd8', long: '#7a5bc7' }
const WINDOW = 20

export type PhaseKey = 'all' | Phase

export function valueOf(p: SkillPoint, phase: PhaseKey): number | null {
  if (!p.skill) return null
  return phase === 'all' ? p.skill.all.est : p.skill.phase[phase].n >= 5 ? p.skill.phase[phase].est : null
}

/** 1局ごとの推定棋力。xMode=count は対象内の局の並び、date は日付 */
export function SkillChart({
  points,
  globalIndex,
  xMode,
  phase,
}: {
  points: SkillPoint[]
  /** game.id → 全対局での通し番号（1始まり） */
  globalIndex: Map<string, number>
  xMode: 'count' | 'date'
  phase: PhaseKey
}) {
  const [ref, W] = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const H = 270
  const L = 48
  const R = 14
  const T = 10
  const B = 28

  const analyzed = points.filter((p) => p.skill)
  const vals = analyzed.map((p) => valueOf(p, phase))
  const reliableVals = analyzed.map((p, i) => (p.skill!.reliable ? vals[i] : null))
  const timeClasses = [...new Set(analyzed.map((p) => p.game.timeClass))] as TimeClass[]

  const series = useMemo(() => {
    const overall = movingAverage(reliableVals, WINDOW)
    const byTc = Object.fromEntries(
      timeClasses.map((tc) => [
        tc,
        movingAverage(
          analyzed.map((p, i) => (p.game.timeClass === tc ? reliableVals[i] : null)),
          WINDOW,
        ).map((v, i) => (analyzed[i].game.timeClass === tc || i === analyzed.length - 1 ? v : null)),
      ]),
    ) as Record<TimeClass, (number | null)[]>
    return { overall, byTc }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, phase])

  if (analyzed.length === 0) {
    return (
      <div ref={ref} className="empty">
        解析済みの対局がありません。
        <br />
        「AI解析」から解析すると、ここに1局ごとの推定棋力が表示されます。
      </div>
    )
  }

  const present = vals.filter((v): v is number => v != null)
  let lo = Math.floor(Math.min(...present, ...(series.overall.filter((v) => v != null) as number[])) - 0.5)
  let hi = Math.ceil(Math.max(...present) + 0.5)
  if (hi - lo < 4) {
    const c = (hi + lo) / 2
    lo = Math.floor(c - 2)
    hi = Math.ceil(c + 2)
  }
  const y = (v: number) => T + (H - T - B) * (1 - (v - lo) / (hi - lo))
  const n = analyzed.length
  const t0 = new Date(analyzed[0].game.playedAt).getTime()
  const t1 = new Date(analyzed[n - 1].game.playedAt).getTime()
  const x = (i: number) => {
    if (xMode === 'date') {
      const t = new Date(analyzed[i].game.playedAt).getTime()
      return L + ((W - L - R) * (t - t0)) / Math.max(1, t1 - t0)
    }
    return L + ((W - L - R) * i) / Math.max(1, n - 1)
  }
  const ticks: number[] = []
  for (let v = lo; v <= hi; v++) ticks.push(v)
  const step = Math.max(1, Math.round(n / 6))
  const path = (arr: (number | null)[]) => {
    let d = ''
    let pen = false
    arr.forEach((v, i) => {
      if (v == null) return
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `
      pen = true
    })
    return d
  }
  // 局数モードでは長い休みを点線で示す
  const breaks: { i: number; label: string }[] = []
  if (xMode === 'count') {
    for (let i = 1; i < n; i++) {
      const gap = new Date(analyzed[i].game.playedAt).getTime() - new Date(analyzed[i - 1].game.playedAt).getTime()
      if (gap > 10 * 86400e3) {
        const a = new Date(analyzed[i - 1].game.playedAt)
        const b = new Date(analyzed[i].game.playedAt)
        breaks.push({ i, label: `${a.getMonth() + 1}/${a.getDate()}〜${b.getMonth() + 1}/${b.getDate()} 休み` })
      }
    }
  }
  const lastI = n - 1
  const lastMa = series.overall[lastI]
  const hp = hover != null ? analyzed[hover] : null
  const hv = hover != null ? vals[hover] : null

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg width={W} height={H} onMouseLeave={() => setHover(null)}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#eee7d8" />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="#8a857a">
              {v >= 1 ? `${v}段` : `${1 - v}級`}
            </text>
          </g>
        ))}
        {breaks.map((b) => (
          <g key={b.i}>
            <line x1={x(b.i) - 2} x2={x(b.i) - 2} y1={T} y2={H - B} stroke="#b3a98f" strokeDasharray="2 3" />
            <text x={x(b.i) + 2} y={H - B - 6} fontSize={10} fill="#9a917c">
              {b.label}
            </text>
          </g>
        ))}
        {analyzed.map((p, i) => {
          const v = vals[i]
          if (v == null) return null
          const c = TC_COLOR[p.game.timeClass]
          const rel = p.skill!.reliable
          return (
            <circle
              key={p.game.id}
              cx={x(i)}
              cy={y(v)}
              r={hover === i ? 5.5 : 3.6}
              fill={rel ? c : 'none'}
              stroke={c}
              strokeWidth={rel ? 0 : 1.2}
              opacity={rel ? 0.55 : 0.45}
            />
          )
        })}
        {timeClasses.map((tc) => (
          <path key={tc} d={path(series.byTc[tc])} fill="none" stroke={TC_COLOR[tc]} strokeWidth={3} strokeLinejoin="round" />
        ))}
        <path d={path(series.overall)} fill="none" stroke="#1f2a2e" strokeWidth={1.5} strokeDasharray="5 4" opacity={0.7} />
        {lastMa != null && (
          <g>
            <circle cx={x(lastI)} cy={y(lastMa)} r={5} fill="#d9a441" stroke="#1f2a2e" strokeWidth={2} />
            <rect x={x(lastI) - 108} y={y(lastMa) - 34} width={100} height={22} rx={4} fill="#1f2a2e" />
            <text x={x(lastI) - 58} y={y(lastMa) - 19} textAnchor="middle" fontSize={11} fill="#fff">
              現在 {formatRank(lastMa)}
            </text>
          </g>
        )}
        {xMode === 'count'
          ? analyzed.map((p, i) =>
              i % step === 0 || i === lastI ? (
                <text key={i} x={x(i)} y={H - 8} fontSize={11} fill="#8a857a" textAnchor={i === lastI ? 'end' : 'middle'}>
                  {globalIndex.get(p.game.id)}
                  {i === lastI ? '局目' : ''}
                </text>
              ) : null,
            )
          : [0, 0.2, 0.4, 0.6, 0.8, 1].map((r) => {
              const t = new Date(t0 + (t1 - t0) * r)
              return (
                <text key={r} x={L + (W - L - R) * r} y={H - 8} fontSize={11} fill="#8a857a" textAnchor={r === 1 ? 'end' : r === 0 ? 'start' : 'middle'}>
                  {`${t.getFullYear() % 100}/${t.getMonth() + 1}/${t.getDate()}`}
                </text>
              )
            })}
        {/* ホバー用の透明な帯 */}
        {analyzed.map((p, i) => {
          const x0 = i === 0 ? L : (x(i - 1) + x(i)) / 2
          const x1 = i === lastI ? W - R : (x(i) + x(i + 1)) / 2
          return (
            <rect
              key={p.game.id}
              x={x0}
              y={T}
              width={Math.max(0.5, x1 - x0)}
              height={H - T - B}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onClick={() => go(`game/${p.game.id}`)}
              style={{ cursor: 'pointer' }}
            />
          )
        })}
      </svg>
      {hp && hv != null && (
        <div className="tip" style={{ left: Math.min(W - 200, Math.max(0, x(hover!) - 90)), top: Math.min(H - 80, y(hv) + 12) }}>
          <div className="muted">
            {globalIndex.get(hp.game.id)}局目 ・ {fmtDay(hp.game.playedAt)} ・ {SOURCE_LABEL[hp.game.source]} ・ {TIME_CLASS_LABEL[hp.game.timeClass]}
          </div>
          <div style={{ fontSize: 14, fontWeight: 'bold', margin: '2px 0' }}>
            推定 {formatRank(hv)}
            {phase !== 'all' && <span style={{ fontSize: 11, fontWeight: 'normal' }}>（{PHASE_LABEL[phase]}）</span>}
            {!hp.skill!.reliable && <span style={{ fontSize: 11, fontWeight: 'normal', color: '#aaa' }}> 参考値</span>}
          </div>
          <div className="muted">
            vs {hp.game.opponentName} ・ {hp.game.outcome === 'win' ? '勝ち' : hp.game.outcome === 'loss' ? '負け' : '—'} ・ 平均損失{' '}
            {(phase === 'all' ? hp.skill!.all : hp.skill!.phase[phase]).avgLoss.toFixed(2)}目/手 ・ 一致率{' '}
            {Math.round((phase === 'all' ? hp.skill!.all : hp.skill!.phase[phase]).top3Rate * 100)}%
          </div>
        </div>
      )}
    </div>
  )
}

export function SkillLegend({ timeClasses }: { timeClasses: TimeClass[] }) {
  return (
    <div className="legend" style={{ marginBottom: 4 }}>
      {timeClasses.map((tc) => (
        <span key={tc}>
          <i className="dot" style={{ background: TC_COLOR[tc] }} />
          {TIME_CLASS_LABEL[tc]}
        </span>
      ))}
      <span style={{ color: '#aaa' }}>○ 着手40手未満（参考値）</span>
      {timeClasses.map((tc) => (
        <span key={'ma' + tc}>
          <svg width="22" height="8">
            <line x1="0" x2="22" y1="4" y2="4" stroke={TC_COLOR[tc]} strokeWidth="3" />
          </svg>
          {TIME_CLASS_LABEL[tc]}の{WINDOW}局平均
        </span>
      ))}
      <span>
        <svg width="22" height="8">
          <line x1="0" x2="22" y1="4" y2="4" stroke="#1f2a2e" strokeWidth="1.5" strokeDasharray="5 4" />
        </svg>
        全体
      </span>
    </div>
  )
}
