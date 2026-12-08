import { useMemo, useState } from 'react'
import { MiniBoard, ResultBadge, SourceTag, StoneLabel } from '../components/bits'
import { fmtDate, go, useAnalyses, useGames } from '../data'
import { formatRank, formatRankShort } from '../lib/rank'
import { gameSkill } from '../lib/skill'
import { TIME_CLASS_LABEL } from '../lib/types'

const PAGE = 50

export function Games({ query }: { query: string }) {
  const games = useGames()
  const analyses = useAnalyses()
  const [page, setPage] = useState(0)
  const globalIndex = useMemo(() => new Map((games ?? []).map((g, i) => [g.id, i + 1])), [games])
  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    const all = (games ?? []).slice().reverse()
    if (!q) return all
    return all.filter(
      (g) =>
        g.opponentName.toLowerCase().includes(q) ||
        g.tags.some((t) => t.toLowerCase().includes(q)) ||
        g.playedAt.slice(0, 10).includes(q) ||
        fmtDate(g.playedAt, true).includes(q) ||
        (g.note ?? '').toLowerCase().includes(q),
    )
  }, [games, query])
  if (!games) return null
  const pages = Math.max(1, Math.ceil(list.length / PAGE))
  const shown = list.slice(page * PAGE, page * PAGE + PAGE)
  return (
    <div className="wrap">
      <div className="card span12">
        <h3>
          対局一覧 <small>{query ? `「${query}」の検索結果 ${list.length}局` : `${list.length}局`}</small>
        </h3>
        <table>
          <thead>
            <tr>
              <th></th>
              <th>#</th>
              <th>日時</th>
              <th>サイト</th>
              <th>相手</th>
              <th>手番</th>
              <th>結果</th>
              <th>盤</th>
              <th>持ち時間</th>
              <th>推定棋力</th>
              <th>手数</th>
              <th>タグ</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((g) => {
              const a = analyses.get(g.id)
              const s = a ? gameSkill(a) : null
              return (
                <tr key={g.id} className="click" onClick={() => go(`game/${g.id}`)}>
                  <td>
                    <MiniBoard game={g} px={30} />
                  </td>
                  <td className="muted">{globalIndex.get(g.id)}</td>
                  <td className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                    {fmtDate(g.playedAt, true)}
                  </td>
                  <td>
                    <SourceTag source={g.source} />
                  </td>
                  <td>
                    <b>{g.opponentName}</b> <span className="muted">{formatRankShort(g.opponentRank)}</span>
                  </td>
                  <td>
                    <StoneLabel color={g.myColor} />
                    {g.handicap > 0 && <span className="muted"> {g.handicap}子</span>}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <ResultBadge game={g} />
                  </td>
                  <td>{g.boardSize}</td>
                  <td>{TIME_CLASS_LABEL[g.timeClass]}</td>
                  <td>
                    <b style={{ opacity: s && !s.reliable ? 0.5 : 1 }}>{s ? formatRank(s.all.est) : '—'}</b>
                  </td>
                  <td>{g.moveCount}</td>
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
        {pages > 1 && (
          <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
            <button className="btn sub small" disabled={page === 0} onClick={() => setPage(page - 1)}>
              ← 新しい
            </button>
            <span className="muted">
              {page + 1} / {pages}
            </span>
            <button className="btn sub small" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
              古い →
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
