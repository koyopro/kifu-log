import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { BoardSvg, ResultBadge, SourceTag, StoneLabel } from '../components/bits'
import { fmtDate, go, toast, useWidth } from '../data'
import { boardAt } from '../lib/board'
import { db, deleteGame } from '../lib/db'
import { formatRank, formatRankShort } from '../lib/rank'
import { BLUNDER_THRESHOLD, gameSkill, PHASE_LABEL } from '../lib/skill'
import { coordToGtp, parseSgf } from '../lib/sgf'
import {
  END_REASON_LABEL,
  GAME_TYPE_LABEL,
  RULES_LABEL,
  TIME_CLASS_LABEL,
  type Game,
  type GameType,
  type MoveEval,
  type Phase,
  type TimeClass,
} from '../lib/types'

function LossChart({ moves, total, current, onPick }: { moves: MoveEval[]; total: number; current: number; onPick: (n: number) => void }) {
  const [ref, W] = useWidth()
  const H = 120
  const max = Math.max(5, ...moves.map((m) => Math.min(30, m.loss)))
  const x = (n: number) => (W * (n - 0.5)) / Math.max(1, total)
  const bw = Math.max(1.5, W / Math.max(1, total) - 0.5)
  return (
    <div ref={ref}>
      <svg width={W} height={H + 16}>
        <line x1={0} x2={W} y1={H} y2={H} stroke="#e7e1d4" />
        <line x1={0} x2={W} y1={H - (H * BLUNDER_THRESHOLD) / max} y2={H - (H * BLUNDER_THRESHOLD) / max} stroke="#c2473a" strokeDasharray="3 3" opacity={0.4} />
        {[80, 150].map((n) => n < total && <line key={n} x1={x(n) + bw / 2} x2={x(n) + bw / 2} y1={0} y2={H} stroke="#d8d0bf" strokeDasharray="2 3" />)}
        {moves.map((m) => {
          const h = (H * Math.min(m.loss, max)) / max
          return (
            <rect
              key={m.moveNumber}
              x={x(m.moveNumber) - bw / 2}
              y={H - h}
              width={bw}
              height={Math.max(1, h)}
              fill={m.loss >= BLUNDER_THRESHOLD ? '#c2473a' : m.top3 ? '#2f8a5b' : '#9bb3b6'}
              style={{ cursor: 'pointer' }}
              onClick={() => onPick(m.moveNumber)}
            >
              <title>{`${m.moveNumber}手目 損失 ${m.loss.toFixed(1)}目${m.top3 ? '（AI候補内）' : ''}`}</title>
            </rect>
          )
        })}
        <line x1={x(current)} x2={x(current)} y1={0} y2={H} stroke="#d9a441" strokeWidth={2} />
        <text x={2} y={H + 13} fontSize={10} fill="#8a857a">
          1
        </text>
        <text x={W - 2} y={H + 13} fontSize={10} fill="#8a857a" textAnchor="end">
          {total}手
        </text>
      </svg>
    </div>
  )
}

export function GameDetail({ id }: { id: string }) {
  const game = useLiveQuery(() => db.games.get(id), [id])
  const analysis = useLiveQuery(() => db.analyses.get(id), [id])
  const parsed = useMemo(() => {
    if (!game?.sgf) return null
    try {
      return parseSgf(game.sgf)
    } catch {
      return null
    }
  }, [game?.sgf])
  const [n, setN] = useState<number | null>(null)
  const total = parsed?.moves.length ?? 0
  const cur = n ?? total
  const board = useMemo(() => (parsed ? boardAt(parsed, cur) : null), [parsed, cur])
  const skill = analysis ? gameSkill(analysis) : null

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return
      if (e.key === 'ArrowRight') setN((v) => Math.min(total, (v ?? total) + 1))
      if (e.key === 'ArrowLeft') setN((v) => Math.max(0, (v ?? total) - 1))
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [total])

  if (game === undefined) return null
  if (game === null) return <div className="wrap"><div className="card span12 empty">対局が見つかりません</div></div>

  const update = (patch: Partial<Game>) => db.games.update(game.id, patch)
  const evalAt = analysis?.moves.find((m) => m.moveNumber === cur)
  const evalNext = analysis?.moves.find((m) => m.moveNumber === cur + 1)
  const blunders = (analysis?.moves ?? []).filter((m) => m.loss >= BLUNDER_THRESHOLD).sort((a, b) => b.loss - a.loss).slice(0, 8)
  const lastMove = parsed && cur > 0 ? parsed.moves[cur - 1].coord : undefined

  const download = () => {
    if (!game.sgf) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([game.sgf], { type: 'application/x-go-sgf' }))
    a.download = `${game.playedAt.slice(0, 10)}_${game.opponentName}.sgf`
    a.click()
  }

  return (
    <div className="wrap">
      <div className="span12 row" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <button className="btn sub small" onClick={() => history.back()}>
            ← 戻る
          </button>
          <h2 style={{ fontSize: 18 }}>
            vs {game.opponentName} <span className="muted" style={{ fontSize: 13 }}>{formatRankShort(game.opponentRank)}</span>
          </h2>
          <SourceTag source={game.source} />
          <ResultBadge game={game} />
          <span className="muted">{fmtDate(game.playedAt, true)}</span>
        </div>
        <div className="row">
          {game.sgf && (
            <button className="btn sub small" onClick={download}>
              SGFを保存
            </button>
          )}
          <button
            className="btn danger small"
            onClick={async () => {
              if (!confirm('この対局を削除しますか？')) return
              await deleteGame(game.id)
              toast('削除しました')
              go('games')
            }}
          >
            削除
          </button>
        </div>
      </div>

      <div className="card span7">
        {parsed && board ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <BoardSvg
                size={parsed.size}
                cells={board.cells}
                px={520}
                last={lastMove}
                marks={
                  evalNext && evalNext.best && evalNext.best !== evalNext.played
                    ? [{ coord: evalNext.best, color: '#2f8a5b', label: 'AI' }]
                    : []
                }
              />
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn sub small" onClick={() => setN(0)}>
                |◀
              </button>
              <button className="btn sub small" onClick={() => setN(Math.max(0, cur - 1))}>
                ◀
              </button>
              <input type="range" min={0} max={total} value={cur} onChange={(e) => setN(Number(e.target.value))} style={{ flex: 1 }} />
              <button className="btn sub small" onClick={() => setN(Math.min(total, cur + 1))}>
                ▶
              </button>
              <button className="btn sub small" onClick={() => setN(total)}>
                ▶|
              </button>
              <span style={{ width: 70, textAlign: 'right' }}>{cur}手目</span>
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
              {cur > 0 && `${cur}手目 ${parsed.moves[cur - 1].color === 'B' ? '黒' : '白'} ${coordToGtp(parsed.moves[cur - 1].coord, parsed.size)}`}
              {evalAt && ` ・ 損失 ${evalAt.loss.toFixed(1)}目${evalAt.top3 ? '（AI候補内）' : ''} ・ AIの最善 ${coordToGtp(evalAt.best, parsed.size)}`}
              {evalNext && ` ／ 次の自分の手でAIが推す手を緑の円で表示`}
              ・ ←→キーで移動
            </div>
          </>
        ) : (
          <div className="empty">棋譜がありません（手入力の対局）</div>
        )}
      </div>

      <div className="span5" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="card">
          <h3>
            AI解析{' '}
            <small>
              {analysis ? `${analysis.engine === 'lite' ? '軽量評価' : '標準解析'}${analysis.engineInfo ? ` ・ ${analysis.engineInfo}` : ''}` : '未解析'}
            </small>
          </h3>
          {skill ? (
            <>
              <div className="row" style={{ alignItems: 'baseline', gap: 16 }}>
                <div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    この局の推定棋力
                  </div>
                  <div style={{ fontSize: 26, fontWeight: 'bold' }}>
                    {formatRank(skill.all.est)}
                    {!skill.reliable && <span style={{ fontSize: 12, color: '#aaa' }}> 参考値</span>}
                  </div>
                </div>
                <div style={{ fontSize: 12 }}>
                  平均損失 <b>{skill.all.avgLoss.toFixed(2)}目</b>/手
                  <br />
                  AI一致率 <b>{Math.round(skill.all.top3Rate * 100)}%</b> ・ 悪手 <b>{skill.all.blunders}</b>
                </div>
              </div>
              <table style={{ marginTop: 8 }}>
                <tbody>
                  {(['opening', 'middle', 'end'] as Phase[]).map((p) =>
                    skill.phase[p].n ? (
                      <tr key={p}>
                        <td>{PHASE_LABEL[p]}</td>
                        <td>{formatRank(skill.phase[p].est)}</td>
                        <td className="muted">{skill.phase[p].avgLoss.toFixed(2)}目/手</td>
                        <td className="muted">一致 {Math.round(skill.phase[p].top3Rate * 100)}%</td>
                        <td className="muted">{skill.phase[p].n}手</td>
                      </tr>
                    ) : null,
                  )}
                </tbody>
              </table>
              <div style={{ marginTop: 10 }}>
                <LossChart moves={analysis!.moves} total={total || analysis!.moves.at(-1)!.moveNumber} current={cur} onPick={(m) => setN(m)} />
              </div>
              {blunders.length > 0 && (
                <div style={{ fontSize: 12, marginTop: 6 }}>
                  大きな悪手:{' '}
                  {blunders.map((b) => (
                    <button key={b.moveNumber} className="chip" style={{ border: 0, cursor: 'pointer' }} onClick={() => setN(b.moveNumber - 1)}>
                      {b.moveNumber}手目 −{b.loss.toFixed(1)}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="muted">
              {game.sgf ? (
                <>
                  未解析です。<a href="#/analysis">AI解析</a>から解析できます。
                </>
              ) : (
                '棋譜が無いため解析できません。'
              )}
            </div>
          )}
        </div>

        <div className="card">
          <h3>対局情報</h3>
          <div className="grid2">
            <div className="field">
              手番
              <div>
                <StoneLabel color={game.myColor} /> {game.myName}
                {game.myRank != null && <span className="muted"> {formatRankShort(game.myRank)}</span>}
              </div>
            </div>
            <div className="field">
              終局
              <div>
                {END_REASON_LABEL[game.endReason]} ・ {game.moveCount}手
              </div>
            </div>
            <div className="field">
              手合・ルール
              <div>
                {game.boardSize}路 ・ {game.handicap ? `${game.handicap}子局` : '互先'}
                {game.komi != null && ` ・ コミ${game.komi}`}
                {game.rules && ` ・ ${RULES_LABEL[game.rules]}`}
              </div>
            </div>
            <label className="field">
              持ち時間 {game.timeText && <span>（{game.timeText}）</span>}
              <select value={game.timeClass} onChange={(e) => update({ timeClass: e.target.value as TimeClass })}>
                {Object.entries(TIME_CLASS_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              対局種別
              <select value={game.gameType} onChange={(e) => update({ gameType: e.target.value as GameType })}>
                {Object.entries(GAME_TYPE_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              タグ（読点・カンマ区切り）
              <input
                defaultValue={game.tags.join('、')}
                onBlur={(e) =>
                  update({
                    tags: e.target.value
                      .split(/[,、，]/)
                      .map((t) => t.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>
          </div>
          <label className="field" style={{ marginTop: 10 }}>
            メモ
            <textarea rows={3} defaultValue={game.note ?? ''} onBlur={(e) => update({ note: e.target.value })} />
          </label>
        </div>
      </div>
    </div>
  )
}
