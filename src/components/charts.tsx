import { go, useWidth } from '../data'
import { PHASE_LABEL, PHASE_RANGES } from '../lib/skill'
import { rollingWinRate } from '../lib/stats'
import type { Game, Phase } from '../lib/types'

export function WinTrendChart({ games, globalIndex, xMode }: { games: Game[]; globalIndex: Map<string, number>; xMode: 'count' | 'date' }) {
  const [ref, W] = useWidth()
  const H = 240
  const L = 40
  const R = 14
  const T = 10
  const B = 44
  const n = games.length
  if (n === 0) return <div ref={ref} className="empty">対象の対局がありません</div>
  const t0 = new Date(games[0].playedAt).getTime()
  const t1 = new Date(games[n - 1].playedAt).getTime()
  const x = (i: number) =>
    xMode === 'date'
      ? L + ((W - L - R) * (new Date(games[i].playedAt).getTime() - t0)) / Math.max(1, t1 - t0)
      : L + ((W - L - R) * i) / Math.max(1, n - 1)
  const y = (v: number) => T + (H - T - B) * (1 - (v - 0.2) / 0.6)
  const clampY = (v: number) => y(Math.max(0.2, Math.min(0.8, v)))
  const r20 = rollingWinRate(games, 20)
  const r50 = rollingWinRate(games, 50)
  const path = (arr: (number | null)[], from: number) => {
    let d = ''
    let pen = false
    arr.forEach((v, i) => {
      if (v == null || i < from) return
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${clampY(v).toFixed(1)} `
      pen = true
    })
    return d
  }
  const bw = Math.max(1, (W - L - R) / n - 0.6)
  const step = Math.max(1, Math.round(n / 6))
  const last = r20[n - 1]
  return (
    <div ref={ref}>
      <svg width={W} height={H}>
        {[0.2, 0.35, 0.5, 0.65, 0.8].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#eee7d8" />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="#8a857a">
              {Math.round(v * 100)}%
            </text>
          </g>
        ))}
        <line x1={L} x2={W - R} y1={y(0.5)} y2={y(0.5)} stroke="#c2473a" strokeDasharray="4 4" opacity={0.5} />
        {n >= 50 && <path d={path(r50, 15)} fill="none" stroke="#9bb3b6" strokeWidth={2} />}
        <path d={path(r20, Math.min(8, n - 1))} fill="none" stroke="#1f2a2e" strokeWidth={2.5} strokeLinejoin="round" />
        {games.map((g, i) =>
          g.outcome === 'win' || g.outcome === 'loss' ? (
            <rect
              key={g.id}
              x={x(i) - bw / 2}
              y={g.outcome === 'win' ? H - B + 8 : H - B + 16}
              width={bw}
              height={8}
              fill={g.outcome === 'win' ? '#2f8a5b' : '#c2473a'}
              opacity={0.8}
              style={{ cursor: 'pointer' }}
              onClick={() => go(`game/${g.id}`)}
            >
              <title>{`${globalIndex.get(g.id)}局目 vs ${g.opponentName}`}</title>
            </rect>
          ) : null,
        )}
        {xMode === 'count'
          ? games.map((g, i) =>
              i % step === 0 || i === n - 1 ? (
                <text key={g.id} x={x(i)} y={H - 4} textAnchor={i === n - 1 ? 'end' : 'middle'} fontSize={11} fill="#8a857a">
                  {globalIndex.get(g.id)}
                  {i === n - 1 ? '局目' : ''}
                </text>
              ) : null,
            )
          : [0, 0.25, 0.5, 0.75, 1].map((r) => {
              const t = new Date(t0 + (t1 - t0) * r)
              return (
                <text key={r} x={L + (W - L - R) * r} y={H - 4} textAnchor={r === 1 ? 'end' : r === 0 ? 'start' : 'middle'} fontSize={11} fill="#8a857a">
                  {`${t.getMonth() + 1}/${t.getDate()}`}
                </text>
              )
            })}
        {last != null && (
          <g>
            <circle cx={x(n - 1)} cy={clampY(last)} r={4} fill="#fff" stroke="#1f2a2e" strokeWidth={2} />
            <rect x={x(n - 1) - 112} y={clampY(last) - 30} width={104} height={20} rx={4} fill="#1f2a2e" />
            <text x={x(n - 1) - 60} y={clampY(last) - 16} textAnchor="middle" fontSize={11} fill="#fff">
              直近20局 {Math.round(last * 100)}%
            </text>
          </g>
        )}
      </svg>
    </div>
  )
}

export function PhaseBars({ share }: { share: Record<Phase, number> }) {
  const colors: Record<Phase, string> = { opening: '#9bb3b6', middle: '#c2473a', end: '#d9a441' }
  const max = Math.max(...Object.values(share), 0.01)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {(['opening', 'middle', 'end'] as Phase[]).map((p) => {
        const [a, b] = PHASE_RANGES[p]
        return (
          <div key={p} className="row">
            <span style={{ width: 90, fontSize: 12 }}>
              {PHASE_LABEL[p]} {a}-{b === Infinity ? '' : b}
            </span>
            <div className="bar" style={{ flex: 1, height: 18 }}>
              <div style={{ width: `${(share[p] / max) * 100}%`, background: colors[p], borderRadius: 4 }} />
            </div>
            <b style={{ width: 40, textAlign: 'right', fontSize: 12 }}>{Math.round(share[p] * 100)}%</b>
          </div>
        )
      })}
    </div>
  )
}

/** 直近100局の勝敗を1行20局で並べる。濃い色は通常以上、薄い色は早碁 */
export function RecentGrid({ games, globalIndex }: { games: Game[]; globalIndex: Map<string, number> }) {
  const cell = 22
  const g = 3
  const L = 58
  const C = 20
  const rows: Game[][] = []
  for (let i = 0; i < games.length; i += C) rows.push(games.slice(i, i + C))
  // 現在の連勝・連敗の範囲
  let streakFrom = games.length
  const lastOutcome = games[games.length - 1]?.outcome
  if (lastOutcome === 'win' || lastOutcome === 'loss') {
    while (streakFrom > 0 && games[streakFrom - 1].outcome === lastOutcome) streakFrom--
  }
  const W = L + C * (cell + g) + 8 + 70
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${rows.length * (cell + g) + 24}`} style={{ maxWidth: W }}>
      {rows.map((row, r) => {
        const wins = row.filter((x) => x.outcome === 'win').length
        const losses = row.filter((x) => x.outcome === 'loss').length
        return (
          <g key={r}>
            <text x={0} y={4 + r * (cell + g) + 15} fontSize={10} fill="#8a857a">
              {globalIndex.get(row[0].id)}〜
            </text>
            {row.map((gm, c) => {
              const i = r * C + c
              const fill = gm.outcome === 'win' ? '#2f8a5b' : gm.outcome === 'loss' ? '#c2473a' : '#bbb'
              const inStreak = i >= streakFrom
              return (
                <rect
                  key={gm.id}
                  x={L + c * (cell + g) + (c >= 10 ? 8 : 0)}
                  y={4 + r * (cell + g)}
                  width={cell}
                  height={cell}
                  rx={4}
                  fill={fill}
                  opacity={gm.timeClass === 'fast' ? 0.5 : 0.9}
                  stroke={inStreak ? '#d9a441' : 'none'}
                  strokeWidth={inStreak ? 2.5 : 0}
                  style={{ cursor: 'pointer' }}
                  onClick={() => go(`game/${gm.id}`)}
                >
                  <title>{`${globalIndex.get(gm.id)}局目 vs ${gm.opponentName} ${gm.resultText}`}</title>
                </rect>
              )
            })}
            <text x={L + C * (cell + g) + 16} y={4 + r * (cell + g) + 15} fontSize={12} fill="#5b564c">
              {wins}勝{losses}敗
            </text>
          </g>
        )
      })}
      {streakFrom < games.length && (
        <text x={L} y={4 + rows.length * (cell + g) + 14} fontSize={11} fill="#8a857a">
          枠内：現在の{games.length - streakFrom}連{lastOutcome === 'win' ? '勝' : '敗'}
        </text>
      )}
    </svg>
  )
}
