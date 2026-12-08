import { useMemo } from 'react'
import { boardAt, BLACK, EMPTY } from '../lib/board'
import { coordToXY, parseSgf } from '../lib/sgf'
import { SOURCE_COLOR, SOURCE_SHORT, type Color, type Game, type Source } from '../lib/types'

export function SourceTag({ source }: { source: Source }) {
  return (
    <span className="tag" style={{ background: SOURCE_COLOR[source] }}>
      {SOURCE_SHORT[source]}
    </span>
  )
}

export function ResultBadge({ game }: { game: Game }) {
  const label = { win: '勝', loss: '負', draw: '持', unknown: '—' }[game.outcome]
  return (
    <>
      <span className={`res ${game.outcome}`}>{label}</span>{' '}
      <span style={{ fontSize: 11, color: 'var(--mute)' }}>{game.resultText}</span>
    </>
  )
}

export function StoneLabel({ color }: { color: Color }) {
  return (
    <span style={{ whiteSpace: 'nowrap' }}>
      <i className="st" style={{ background: color === 'B' ? '#111' : '#fff' }} />
      {color === 'B' ? '黒' : '白'}
    </span>
  )
}

export function Check({
  on,
  label,
  color,
  onClick,
}: {
  on: boolean
  label: string
  color?: string
  onClick: () => void
}) {
  const c = color ?? 'var(--dark)'
  return (
    <button type="button" className={`fchip ${on ? '' : 'off'}`} onClick={onClick}>
      <span className="cb" style={on ? { background: c, borderColor: c } : undefined}>
        {on ? '✓' : ''}
      </span>
      {label}
    </button>
  )
}

export function Seg<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T
  options: [T, string][]
  onChange: (v: T) => void
}) {
  return (
    <span className="seg">
      {options.map(([v, l]) => (
        <button key={v} type="button" className={v === value ? 'on' : ''} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </span>
  )
}

/** 盤面のSVG。stones は size*size の配列（0/1/2） */
export function BoardSvg({
  size,
  cells,
  px,
  marks = [],
  last,
  onClick,
}: {
  size: number
  cells: number[]
  px: number
  marks?: { coord: string; color: string; label?: string }[]
  last?: string
  onClick?: (x: number, y: number) => void
}) {
  const pad = px / (size + 1)
  const st = (px - 2 * pad) / (size - 1)
  const pos = (i: number) => pad + i * st
  const hoshi =
    size === 19
      ? [3, 9, 15]
      : size === 13
        ? [3, 6, 9]
        : size === 9
          ? [2, 4, 6]
          : []
  const lastXY = last ? coordToXY(last) : null
  return (
    <svg
      width={px}
      height={px}
      style={{ display: 'block', cursor: onClick ? 'pointer' : undefined }}
      onClick={
        onClick
          ? (e) => {
              const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
              const x = Math.round((e.clientX - r.left - pad) / st)
              const y = Math.round((e.clientY - r.top - pad) / st)
              if (x >= 0 && y >= 0 && x < size && y < size) onClick(x, y)
            }
          : undefined
      }
    >
      <rect width={px} height={px} rx={3} fill="#e2b96f" />
      {Array.from({ length: size }, (_, i) => (
        <g key={i}>
          <line x1={pad} x2={px - pad} y1={pos(i)} y2={pos(i)} stroke="#6b4f26" strokeWidth={px > 100 ? 0.8 : 0.4} />
          <line y1={pad} y2={px - pad} x1={pos(i)} x2={pos(i)} stroke="#6b4f26" strokeWidth={px > 100 ? 0.8 : 0.4} />
        </g>
      ))}
      {px > 100 &&
        hoshi.flatMap((a) => hoshi.map((b) => <circle key={`${a}-${b}`} cx={pos(a)} cy={pos(b)} r={st * 0.12} fill="#6b4f26" />))}
      {cells.map((c, i) =>
        c === EMPTY ? null : (
          <circle
            key={i}
            cx={pos(i % size)}
            cy={pos(Math.floor(i / size))}
            r={st * 0.47}
            fill={c === BLACK ? '#111' : '#fafafa'}
            stroke="#333"
            strokeWidth={c === BLACK ? 0 : 0.5}
          />
        ),
      )}
      {lastXY && (
        <circle
          cx={pos(lastXY[0])}
          cy={pos(lastXY[1])}
          r={st * 0.2}
          fill="none"
          stroke={cells[lastXY[1] * size + lastXY[0]] === BLACK ? '#fff' : '#111'}
          strokeWidth={1.5}
        />
      )}
      {marks.map((m, k) => {
        const xy = coordToXY(m.coord)
        if (!xy) return null
        return (
          <g key={k}>
            <circle cx={pos(xy[0])} cy={pos(xy[1])} r={st * 0.42} fill="none" stroke={m.color} strokeWidth={2} strokeDasharray="3 2" />
            {m.label && (
              <text x={pos(xy[0])} y={pos(xy[1]) + 4} textAnchor="middle" fontSize={st * 0.5} fill={m.color} fontWeight="bold">
                {m.label}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

/** 終局図のサムネイル */
export function MiniBoard({ game, px = 38 }: { game: Game; px?: number }) {
  const cells = useMemo(() => {
    if (!game.sgf) return null
    try {
      const p = parseSgf(game.sgf)
      return boardAt(p, p.moves.length).cells
    } catch {
      return null
    }
  }, [game.sgf])
  if (!cells) return <div style={{ width: px, height: px, background: '#efe4cc', borderRadius: 3 }} />
  return <BoardSvg size={game.boardSize} cells={cells} px={px} />
}
