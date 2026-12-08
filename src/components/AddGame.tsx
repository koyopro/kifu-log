import { useMemo, useState } from 'react'
import { toast, useAccounts } from '../data'
import { addGames } from '../lib/db'
import { decodeSgfBytes } from '../lib/decode'
import { importSgfText } from '../lib/importSgf'
import { parseRank } from '../lib/rank'
import { parseSgf } from '../lib/sgf'
import {
  ALL_SOURCES,
  END_REASON_LABEL,
  GAME_TYPE_LABEL,
  SOURCE_LABEL,
  TIME_CLASS_LABEL,
  type Color,
  type EndReason,
  type Game,
  type GameType,
  type Outcome,
  type Source,
  type TimeClass,
} from '../lib/types'

interface Pending {
  file: string
  black: string
  white: string
  color: Color | 'skip'
  game?: Game
  text: string
  error?: string
}

function SgfImport({ onDone }: { onDone: () => void }) {
  const accounts = useAccounts()
  const [source, setSource] = useState<Source | 'auto'>('auto')
  const [names, setNames] = useState<string | null>(null)
  const [tags, setTags] = useState('')
  const [items, setItems] = useState<Pending[]>([])
  const [over, setOver] = useState(false)
  const [paste, setPaste] = useState('')
  const nameList = names ?? accounts.map((a) => a.username).join(', ')

  const build = (file: string, text: string): Pending[] => {
    const myNames = nameList.split(/[,、]/).map((s) => s.trim()).filter(Boolean)
    const tagList = tags.split(/[,、]/).map((s) => s.trim()).filter(Boolean)
    const rs = importSgfText(text, { source, myNames, tags: tagList })
    return rs.map((r) => {
      if (r.ok) return { file, text, black: r.game.myColor === 'B' ? r.game.myName : r.game.opponentName, white: r.game.myColor === 'W' ? r.game.myName : r.game.opponentName, color: r.game.myColor, game: r.game }
      return { file, text, black: r.black ?? '', white: r.white ?? '', color: 'skip', error: r.reason }
    })
  }

  const addFiles = async (files: FileList | File[]) => {
    const out: Pending[] = []
    for (const f of Array.from(files)) {
      const text = decodeSgfBytes(await f.arrayBuffer())
      out.push(...build(f.name, text))
    }
    setItems((prev) => [...prev, ...out])
  }

  const recolor = (i: number, color: Color | 'skip') => {
    setItems((prev) =>
      prev.map((it, k) => {
        if (k !== i) return it
        if (color === 'skip') return { ...it, color }
        const tagList = tags.split(/[,、]/).map((s) => s.trim()).filter(Boolean)
        const [r] = importSgfText(it.text, { source, myNames: [], fallbackColor: color, tags: tagList })
        return r.ok ? { ...it, color, game: r.game, error: undefined } : it
      }),
    )
  }

  const ready = items.filter((i) => i.color !== 'skip' && i.game)
  const save = async () => {
    const r = await addGames(ready.map((i) => i.game!))
    toast(`${r.added}局を追加しました${r.skipped ? `（取り込み済みの${r.skipped}局は飛ばしました）` : ''}`)
    onDone()
  }

  return (
    <>
      <div className="grid3">
        <label className="field">
          対局場
          <select value={source} onChange={(e) => setSource(e.target.value as Source | 'auto')}>
            <option value="auto">自動判別</option>
            {ALL_SOURCES.map((s) => (
              <option key={s} value={s}>
                {SOURCE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          自分のアカウント名（カンマ区切り）
          <input value={nameList} onChange={(e) => setNames(e.target.value)} placeholder="例: yoshi_go, よしだ" />
        </label>
        <label className="field">
          付けるタグ
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="例: 大会, 指導碁" />
        </label>
      </div>
      <label
        className={`drop ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          void addFiles(e.dataTransfer.files)
        }}
      >
        SGFファイルをここにドロップ（複数可）
        <br />
        <span style={{ textDecoration: 'underline', cursor: 'pointer' }}>またはファイルを選ぶ</span>
        <input type="file" accept=".sgf,.txt" multiple hidden onChange={(e) => e.target.files && void addFiles(e.target.files)} />
      </label>
      <div className="row">
        <textarea className="inp" style={{ flex: 1, height: 54 }} placeholder="SGFのテキストを貼り付け" value={paste} onChange={(e) => setPaste(e.target.value)} />
        <button
          className="btn sub"
          disabled={!paste.trim()}
          onClick={() => {
            setItems((p) => [...p, ...build('貼り付け', paste)])
            setPaste('')
          }}
        >
          読み込む
        </button>
      </div>
      {items.length > 0 && (
        <div style={{ maxHeight: 280, overflow: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>ファイル</th>
                <th>日付</th>
                <th>黒</th>
                <th>白</th>
                <th>結果</th>
                <th>自分</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={i}>
                  <td style={{ fontSize: 11, maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.file}</td>
                  <td style={{ fontSize: 12 }}>{it.game ? it.game.playedAt.slice(0, 10) : '—'}</td>
                  <td>{it.black}</td>
                  <td>{it.white}</td>
                  <td style={{ fontSize: 12 }}>{it.game?.resultText ?? ''}</td>
                  <td>
                    <select className="inp" value={it.color} onChange={(e) => recolor(i, e.target.value as Color | 'skip')} style={it.error ? { borderColor: '#c2473a' } : undefined}>
                      <option value="skip">{it.error ? '選んでください' : '取り込まない'}</option>
                      <option value="B">黒</option>
                      <option value="W">白</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        {items.some((i) => i.error) && <span className="muted" style={{ marginRight: 'auto', fontSize: 12 }}>名前で手番が分からない対局は、自分の色を選んでください。</span>}
        <button className="btn" disabled={ready.length === 0} onClick={save}>
          {ready.length}局を取り込む
        </button>
      </div>
    </>
  )
}

function ManualEntry({ onDone }: { onDone: () => void }) {
  const now = new Date()
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  const [f, setF] = useState({
    playedAt: local,
    opponentName: '',
    opponentRank: '',
    myRank: '',
    myColor: 'B' as Color,
    boardSize: 19,
    handicap: 0,
    komi: '6.5',
    outcome: 'win' as Outcome,
    endReason: 'resign' as EndReason,
    margin: '',
    timeClass: 'normal' as TimeClass,
    gameType: 'free' as GameType,
    tags: '',
    moveCount: '',
    note: '',
    sgf: '',
  })
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch })
  const sgfInfo = useMemo(() => {
    if (!f.sgf.trim()) return null
    try {
      return parseSgf(f.sgf)
    } catch {
      return null
    }
  }, [f.sgf])

  const save = async () => {
    const winner: Color = f.outcome === 'win' ? f.myColor : f.myColor === 'B' ? 'W' : 'B'
    const resultText =
      f.outcome === 'draw' ? '持碁' : f.endReason === 'resign' ? `${winner}+R` : f.endReason === 'time' ? `${winner}+T` : `${winner}+${f.margin || ''}`.replace(/\+$/, '')
    const g: Game = {
      id: crypto.randomUUID(),
      source: 'real',
      playedAt: new Date(f.playedAt).toISOString(),
      boardSize: sgfInfo?.size ?? f.boardSize,
      myColor: f.myColor,
      myName: '自分',
      myRank: parseRank(f.myRank),
      opponentName: f.opponentName.trim() || '不明',
      opponentRank: parseRank(f.opponentRank),
      outcome: f.outcome,
      resultText,
      endReason: f.outcome === 'draw' ? 'score' : f.endReason,
      komi: parseFloat(f.komi) || undefined,
      handicap: f.handicap,
      timeClass: f.timeClass,
      gameType: f.gameType,
      tags: f.tags.split(/[,、]/).map((s) => s.trim()).filter(Boolean),
      moveCount: sgfInfo?.moves.length ?? (parseInt(f.moveCount, 10) || 0),
      sgf: sgfInfo ? f.sgf : undefined,
      note: f.note || undefined,
      createdAt: new Date().toISOString(),
    }
    await addGames([g])
    toast('対局を追加しました')
    onDone()
  }

  return (
    <>
      <div className="grid4">
        <label className="field">
          日時
          <input type="datetime-local" value={f.playedAt} onChange={(e) => set({ playedAt: e.target.value })} />
        </label>
        <label className="field">
          相手
          <input value={f.opponentName} onChange={(e) => set({ opponentName: e.target.value })} placeholder="田中 誠" />
        </label>
        <label className="field">
          相手の段級位
          <input value={f.opponentRank} onChange={(e) => set({ opponentRank: e.target.value })} placeholder="四段 / 3k" />
        </label>
        <label className="field">
          自分の段級位
          <input value={f.myRank} onChange={(e) => set({ myRank: e.target.value })} placeholder="三段" />
        </label>
        <label className="field">
          手番
          <select value={f.myColor} onChange={(e) => set({ myColor: e.target.value as Color })}>
            <option value="B">黒</option>
            <option value="W">白</option>
          </select>
        </label>
        <label className="field">
          盤
          <select value={f.boardSize} onChange={(e) => set({ boardSize: Number(e.target.value) })}>
            {[19, 13, 9].map((n) => (
              <option key={n} value={n}>
                {n}路
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          置石
          <select value={f.handicap} onChange={(e) => set({ handicap: Number(e.target.value) })}>
            <option value={0}>互先</option>
            {[2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
              <option key={n} value={n}>
                {n}子
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          コミ
          <input value={f.komi} onChange={(e) => set({ komi: e.target.value })} />
        </label>
        <label className="field">
          結果
          <select value={f.outcome} onChange={(e) => set({ outcome: e.target.value as Outcome })}>
            <option value="win">勝ち</option>
            <option value="loss">負け</option>
            <option value="draw">持碁</option>
          </select>
        </label>
        <label className="field">
          終局
          <select value={f.endReason} onChange={(e) => set({ endReason: e.target.value as EndReason })}>
            {(['resign', 'score', 'time', 'other'] as EndReason[]).map((r) => (
              <option key={r} value={r}>
                {END_REASON_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        {f.endReason === 'score' && (
          <label className="field">
            目数差
            <input value={f.margin} onChange={(e) => set({ margin: e.target.value })} placeholder="3.5" />
          </label>
        )}
        <label className="field">
          持ち時間
          <select value={f.timeClass} onChange={(e) => set({ timeClass: e.target.value as TimeClass })}>
            {Object.entries(TIME_CLASS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          対局種別
          <select value={f.gameType} onChange={(e) => set({ gameType: e.target.value as GameType })}>
            {Object.entries(GAME_TYPE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          手数（棋譜が無い場合）
          <input value={f.moveCount} onChange={(e) => set({ moveCount: e.target.value })} placeholder="176" />
        </label>
        <label className="field">
          タグ
          <input value={f.tags} onChange={(e) => set({ tags: e.target.value })} placeholder="碁会所, 大会" />
        </label>
      </div>
      <label className="field">
        棋譜（任意・SGFを貼り付け）{sgfInfo && <span className="up">{sgfInfo.moves.length}手を読み込みました</span>}
        <textarea rows={3} value={f.sgf} onChange={(e) => set({ sgf: e.target.value })} />
      </label>
      <label className="field">
        メモ
        <textarea rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} />
      </label>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" onClick={save}>
          追加する
        </button>
      </div>
    </>
  )
}

export function AddGame({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'sgf' | 'manual'>('sgf')
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>対局を追加</h2>
          <button className="btn sub small" onClick={onClose}>
            閉じる
          </button>
        </div>
        <div className="tabs">
          <button className={tab === 'sgf' ? 'on' : ''} onClick={() => setTab('sgf')}>
            SGFを取り込む（野狐・東洋囲碁・PlayGo.gg など）
          </button>
          <button className={tab === 'manual' ? 'on' : ''} onClick={() => setTab('manual')}>
            リアル対局を入力
          </button>
        </div>
        {tab === 'sgf' ? <SgfImport onDone={onClose} /> : <ManualEntry onDone={onClose} />}
        <div className="muted" style={{ fontSize: 12 }}>
          OGSは「アカウント連携」でアカウント名を登録すると自動で取り込めます。
        </div>
      </div>
    </div>
  )
}
