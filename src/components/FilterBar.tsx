import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSavedFilters } from '../data'
import { db } from '../lib/db'
import { countDetailFilters, DEFAULT_FILTER, type FilterResult } from '../lib/filter'
import {
  ALL_SOURCES,
  END_REASON_LABEL,
  GAME_TYPE_LABEL,
  RULES_LABEL,
  SOURCE_COLOR,
  SOURCE_LABEL,
  TIME_CLASS_LABEL,
  type EndReason,
  type FilterState,
  type GameType,
  type Rules,
  type TimeClass,
} from '../lib/types'
import { Check, Seg } from './bits'

function toggle<T>(arr: T[], v: T): T[] {
  return arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]
}

const same = (a: FilterState, b: FilterState) => JSON.stringify(a) === JSON.stringify(b)

function Drop({ k, v, active, children }: { k: string; v: string; active: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const on = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', on)
    return () => document.removeEventListener('mousedown', on)
  }, [open])
  return (
    <div ref={ref} style={{ position: 'relative', minWidth: 0 }}>
      <button type="button" className={`dd ${active ? 'active' : ''}`} style={{ width: '100%' }} onClick={() => setOpen(!open)}>
        <div className="k">{k}</div>
        <div className="v">{v} ▾</div>
      </button>
      {open && <div className="pop">{children}</div>}
    </div>
  )
}

export function FilterBar({
  filter,
  setFilter,
  result,
  total,
  allTags,
}: {
  filter: FilterState
  setFilter: (f: FilterState) => void
  result: FilterResult
  total: number
  allTags: string[]
}) {
  const saved = useSavedFilters()
  const [detailOpen, setDetailOpen] = useState(true)
  const current = saved.find((s) => same(s.filter, filter))
  const f = filter
  const set = (patch: Partial<FilterState>) => setFilter({ ...f, ...patch })
  const nDetail = countDetailFilters(f)
  const first = result.games[0]
  const last = result.games[result.games.length - 1]
  const day = (iso: string) => {
    const d = new Date(iso)
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
  }

  const saveAs = async () => {
    const name = prompt('この条件の名前', current?.name ?? '')
    if (!name) return
    const existing = saved.find((s) => s.name === name)
    await db.savedFilters.put({ id: existing?.id ?? crypto.randomUUID(), name, filter: f })
  }

  const tagLabel = f.excludeTags.length
    ? `「${f.excludeTags.join('・')}」を除く`
    : f.includeTags.length
      ? `「${f.includeTags.join('・')}」のみ`
      : 'すべて'

  return (
    <div className="card span12" style={{ padding: '12px 18px' }}>
      <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 'bold' }}>集計対象</span>
        <select
          className="inp"
          style={{ background: 'var(--dark)', color: '#fff', borderColor: 'var(--dark)' }}
          value={current?.id ?? ''}
          onChange={(e) => {
            const s = saved.find((x) => x.id === e.target.value)
            if (s) setFilter({ ...DEFAULT_FILTER, ...s.filter })
          }}
        >
          <option value="">{current ? '' : '（未保存の条件）'}</option>
          {saved.map((s) => (
            <option key={s.id} value={s.id}>
              ★ {s.name}
            </option>
          ))}
        </select>
        {saved.length > 0 && (
          <span style={{ fontSize: 12, color: 'var(--sub)' }}>
            保存済み:{' '}
            {saved.map((s) => (
              <button
                key={s.id}
                type="button"
                style={{ background: 'none', border: 0, textDecoration: 'underline', marginRight: 10, fontSize: 12 }}
                onClick={() => setFilter({ ...DEFAULT_FILTER, ...s.filter })}
              >
                {s.name}
              </button>
            ))}
          </span>
        )}
        <div style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--sub)', textAlign: 'right' }}>
          対象 <b style={{ color: 'var(--ink)', fontSize: 14 }}>{result.games.length}局</b>
          {first && last && `（${day(first.playedAt)} 〜 ${day(last.playedAt)}）`}
          <br />
          全{total}局のうち、条件に合わない {result.excluded}局を除外中
        </div>
        <button className="inp" type="button" onClick={saveAs}>
          名前を付けて保存
        </button>
        {current && (
          <button
            className="inp"
            type="button"
            style={{ color: 'var(--loss)' }}
            onClick={() => confirm(`「${current.name}」を削除しますか？`) && db.savedFilters.delete(current.id)}
          >
            削除
          </button>
        )}
        <button className="inp" type="button" style={{ color: 'var(--sub)' }} onClick={() => setFilter(DEFAULT_FILTER)}>
          リセット
        </button>
      </div>
      <div style={{ height: 1, background: '#efe9dc', margin: '10px -18px' }} />
      <div className="row" style={{ flexWrap: 'wrap', rowGap: 8 }}>
        <span className="flabel">対局場</span>
        <div className="row" style={{ gap: 5 }}>
          {ALL_SOURCES.map((s) => (
            <Check
              key={s}
              on={f.sources.includes(s)}
              label={SOURCE_LABEL[s]}
              color={SOURCE_COLOR[s]}
              onClick={() => set({ sources: toggle(f.sources, s) })}
            />
          ))}
        </div>
        <span className="vsep" />
        <span className="flabel">範囲</span>
        <Seg
          value={f.rangeMode}
          options={[
            ['count', '直近N局'],
            ['date', '日付'],
          ]}
          onChange={(v) => set({ rangeMode: v })}
        />
        {f.rangeMode === 'count' ? (
          <span className="inp">
            直近{' '}
            <input
              type="number"
              min={1}
              value={f.lastN}
              onChange={(e) => set({ lastN: Math.max(1, Number(e.target.value) || 1) })}
              style={{ width: 56, border: 0, fontWeight: 'bold' }}
            />{' '}
            局
          </span>
        ) : (
          <span className="row" style={{ gap: 4 }}>
            <input type="date" className="inp" value={f.dateFrom ?? ''} onChange={(e) => set({ dateFrom: e.target.value || undefined })} />
            〜
            <input type="date" className="inp" value={f.dateTo ?? ''} onChange={(e) => set({ dateTo: e.target.value || undefined })} />
          </span>
        )}
        <span className="vsep" />
        <span className="flabel">盤面</span>
        <div className="row" style={{ gap: 5 }}>
          {[19, 13, 9].map((n) => (
            <Check key={n} on={f.boardSizes.includes(n)} label={`${n}路`} onClick={() => set({ boardSizes: toggle(f.boardSizes, n) })} />
          ))}
        </div>
        <span className="vsep" />
        <span className="flabel">持ち時間</span>
        <div className="row" style={{ gap: 5 }}>
          {(['fast', 'normal', 'long'] as TimeClass[]).map((t) => (
            <Check key={t} on={f.timeClasses.includes(t)} label={TIME_CLASS_LABEL[t]} onClick={() => set({ timeClasses: toggle(f.timeClasses, t) })} />
          ))}
        </div>
      </div>
      <div style={{ background: '#faf7f0', border: '1px solid #efe9dc', borderRadius: 8, marginTop: 10, padding: '8px 12px 10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: detailOpen ? 6 : 0 }}>
          <span>
            <b>詳細フィルタ</b>{' '}
            {nDetail > 0 && (
              <span style={{ background: 'var(--gold)', color: '#fff', borderRadius: 8, padding: '0 6px', marginLeft: 4 }}>{nDetail}件 適用中</span>
            )}
          </span>
          <button type="button" style={{ background: 'none', border: 0, color: 'var(--sub)', fontSize: 12 }} onClick={() => setDetailOpen(!detailOpen)}>
            {detailOpen ? '閉じる ▴' : '開く ▾'}
          </button>
        </div>
        {detailOpen && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8,1fr)', gap: 8 }}>
            <Drop k="タグ" v={tagLabel} active={f.includeTags.length + f.excludeTags.length > 0}>
              {allTags.length === 0 && <span className="muted">タグはまだありません</span>}
              {allTags.map((t) => {
                const state = f.excludeTags.includes(t) ? 'ex' : f.includeTags.includes(t) ? 'in' : ''
                return (
                  <div key={t} className="row" style={{ justifyContent: 'space-between' }}>
                    <span>{t}</span>
                    <Seg
                      value={state || 'any'}
                      options={[
                        ['any', '問わない'],
                        ['in', '含む'],
                        ['ex', '除く'],
                      ]}
                      onChange={(v) =>
                        set({
                          includeTags: v === 'in' ? [...f.includeTags.filter((x) => x !== t), t] : f.includeTags.filter((x) => x !== t),
                          excludeTags: v === 'ex' ? [...f.excludeTags.filter((x) => x !== t), t] : f.excludeTags.filter((x) => x !== t),
                        })
                      }
                    />
                  </div>
                )
              })}
            </Drop>
            <Drop k="手合" v={{ all: 'すべて', even: '互先', handicap: '置碁' }[f.handicap]} active={f.handicap !== 'all'}>
              {(['all', 'even', 'handicap'] as const).map((v) => (
                <label key={v}>
                  <input type="radio" checked={f.handicap === v} onChange={() => set({ handicap: v })} />
                  {{ all: 'すべて', even: '互先', handicap: '置碁' }[v]}
                </label>
              ))}
            </Drop>
            <Drop k="手番" v={{ all: 'すべて', B: '黒番', W: '白番' }[f.color]} active={f.color !== 'all'}>
              {(['all', 'B', 'W'] as const).map((v) => (
                <label key={v}>
                  <input type="radio" checked={f.color === v} onChange={() => set({ color: v })} />
                  {{ all: 'すべて', B: '黒番', W: '白番' }[v]}
                </label>
              ))}
            </Drop>
            <Drop
              k="対局種別"
              v={f.gameTypes.length === 4 ? 'すべて' : f.gameTypes.map((g) => GAME_TYPE_LABEL[g]).join('・') || 'なし'}
              active={f.gameTypes.length !== 4}
            >
              {(Object.keys(GAME_TYPE_LABEL) as GameType[]).map((g) => (
                <label key={g}>
                  <input type="checkbox" checked={f.gameTypes.includes(g)} onChange={() => set({ gameTypes: toggle(f.gameTypes, g) })} />
                  {GAME_TYPE_LABEL[g]}
                </label>
              ))}
            </Drop>
            <Drop
              k="相手"
              v={[f.opponent.trim(), { all: '', stronger: '格上', equal: '同格', weaker: '格下' }[f.opponentStrength]].filter(Boolean).join('・') || 'すべて'}
              active={!!f.opponent.trim() || f.opponentStrength !== 'all'}
            >
              <input className="inp" placeholder="名前で絞り込み" value={f.opponent} onChange={(e) => set({ opponent: e.target.value })} />
              {(['all', 'stronger', 'equal', 'weaker'] as const).map((v) => (
                <label key={v}>
                  <input type="radio" checked={f.opponentStrength === v} onChange={() => set({ opponentStrength: v })} />
                  {{ all: '棋力を問わない', stronger: '格上（1段以上上）', equal: '同格', weaker: '格下（1段以上下）' }[v]}
                </label>
              ))}
            </Drop>
            <Drop
              k="結果・終局"
              v={
                [{ all: '', win: '勝ち', loss: '負け' }[f.outcome], f.endReasons.length === 5 ? '' : f.endReasons.map((r) => END_REASON_LABEL[r]).join('・')]
                  .filter(Boolean)
                  .join('・') || 'すべて'
              }
              active={f.outcome !== 'all' || f.endReasons.length !== 5}
            >
              <Seg
                value={f.outcome}
                options={[
                  ['all', 'すべて'],
                  ['win', '勝ち'],
                  ['loss', '負け'],
                ]}
                onChange={(v) => set({ outcome: v })}
              />
              {(Object.keys(END_REASON_LABEL) as EndReason[]).map((r) => (
                <label key={r}>
                  <input type="checkbox" checked={f.endReasons.includes(r)} onChange={() => set({ endReasons: toggle(f.endReasons, r) })} />
                  {END_REASON_LABEL[r]}
                </label>
              ))}
            </Drop>
            <Drop k="手数" v={f.minMoves > 0 ? `${f.minMoves}手以上` : 'すべて'} active={f.minMoves > 0}>
              {[0, 50, 80, 100, 150].map((n) => (
                <label key={n}>
                  <input type="radio" checked={f.minMoves === n} onChange={() => set({ minMoves: n })} />
                  {n ? `${n}手以上` : 'すべて'}
                </label>
              ))}
            </Drop>
            <Drop k="ルール" v={f.rules.length ? f.rules.map((r) => RULES_LABEL[r]).join('・') : 'すべて'} active={f.rules.length > 0}>
              {(Object.keys(RULES_LABEL) as Rules[]).map((r) => (
                <label key={r}>
                  <input type="checkbox" checked={f.rules.includes(r)} onChange={() => set({ rules: toggle(f.rules, r) })} />
                  {RULES_LABEL[r]}
                </label>
              ))}
            </Drop>
          </div>
        )}
      </div>
    </div>
  )
}
