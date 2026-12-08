import { describe, expect, it } from 'vitest'
import { parseSgf, parseSgfCollection, gtpToCoord, coordToGtp } from '../sgf'
import { parseRank, formatRank, fromOgsRanking } from '../rank'
import { importSgfText, parseResult, detectSource } from '../importSgf'
import { Board, boardAt, BLACK, EMPTY } from '../board'
import { classifyTime, parseSgfTime } from '../timeClass'
import { applyFilter, DEFAULT_FILTER } from '../filter'
import { estimateRank, movingAverage, gameSkill } from '../skill'
import { computeMoveEvals, positionsFromKataGo } from '../analysis'
import { currentStreak, bestWinStreak, winLoss } from '../stats'
import { gameFromOgs, parseTimeControl, syncOgs } from '../ogs'
import { generateDemo } from '../demo'
import type { Game } from '../types'

const SGF = `(;GM[1]FF[4]SZ[19]PB[yoshi]PW[rival]BR[3d]WR[4d]KM[6.5]RE[W+3.5]DT[2026-12-07]
TM[600]OT[3x30 byo-yomi]RU[Japanese]PC[OGS: https://online-go.com/game/12345]
;B[pd];W[dp](;B[pq];W[dd])(;B[dc]))`

describe('sgf', () => {
  it('本譜を読む', () => {
    const p = parseSgf(SGF)
    expect(p.size).toBe(19)
    expect(p.moves.map((m) => m.coord)).toEqual(['pd', 'dp', 'pq', 'dd'])
    expect(p.root.PB[0]).toBe('yoshi')
  })
  it('エスケープとコメント', () => {
    const p = parseSgf('(;GM[1]C[a\\]b\\\\c];B[aa]C[x])')
    expect(p.root.C[0]).toBe('a]b\\c')
    expect(p.moves).toHaveLength(1)
  })
  it('複数対局', () => {
    expect(parseSgfCollection('(;SZ[9];B[aa])(;SZ[13];B[bb])')).toHaveLength(2)
  })
  it('GTP変換', () => {
    expect(gtpToCoord('Q16', 19)).toBe('pd')
    expect(coordToGtp('pd', 19)).toBe('Q16')
    expect(gtpToCoord('pass', 19)).toBe('')
    expect(gtpToCoord('J10', 19)).toBe('ij')
  })
})

describe('rank', () => {
  it('表記を読む', () => {
    expect(parseRank('5d')).toBe(5)
    expect(parseRank('3k')).toBe(-2)
    expect(parseRank('四段')).toBe(4)
    expect(parseRank('1級')).toBe(0)
    expect(parseRank('5段')).toBe(5)
    expect(parseRank('?')).toBeUndefined()
    expect(fromOgsRanking(30)).toBe(1)
  })
  it('0.1段単位で表示', () => {
    expect(formatRank(3.04)).toBe('3.0段')
    expect(formatRank(0.5)).toBe('0.5級')
    expect(formatRank(-1.2)).toBe('2.2級')
  })
})

describe('importSgf', () => {
  it('自分の手番と結果', () => {
    const [r] = importSgfText(SGF, { source: 'auto', myNames: ['Yoshi'] })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.game.source).toBe('ogs')
    expect(r.game.sourceId).toBe('12345')
    expect(r.game.myColor).toBe('B')
    expect(r.game.outcome).toBe('loss')
    expect(r.game.endReason).toBe('score')
    expect(r.game.myRank).toBe(3)
    expect(r.game.opponentRank).toBe(4)
    expect(r.game.timeClass).toBe('fast')
    expect(r.game.rules).toBe('japanese')
  })
  it('名前が合わなければ失敗', () => {
    const [r] = importSgfText(SGF, { source: 'auto', myNames: ['someone'] })
    expect(r.ok).toBe(false)
  })
  it('結果表記', () => {
    expect(parseResult('B+R')).toMatchObject({ winner: 'B', endReason: 'resign' })
    expect(parseResult('W+T')).toMatchObject({ winner: 'W', endReason: 'time' })
    expect(parseResult('黑中盘胜')).toMatchObject({ winner: 'B', endReason: 'resign' })
    expect(parseResult('白胜3又1/4子')).toMatchObject({ winner: 'W', endReason: 'score' })
  })
  it('対局場の推定', () => {
    expect(detectSource(parseSgf('(;PC[野狐围棋];B[aa])'))).toBe('fox')
    expect(detectSource(parseSgf('(;AP[Tygem];B[aa])'))).toBe('tygem')
  })
})

describe('board', () => {
  it('石を取る', () => {
    const b = new Board(9)
    b.play('B', 1, 0)
    b.play('W', 0, 0)
    expect(b.play('B', 0, 1)).toBe(true)
    expect(b.get(0, 0)).toBe(EMPTY)
    expect(b.captures.B).toBe(1)
  })
  it('コウと自殺手', () => {
    const b = new Board(9)
    // 黒: (1,0)(0,1)(2,1)(1,2)  白: (2,0)(3,1)(2,2) → (1,1)黒を取ったあとコウ
    for (const [x, y] of [[1, 0], [0, 1], [1, 2]]) b.place(x, y, BLACK)
    for (const [x, y] of [[2, 0], [3, 1], [2, 2]]) b.place(x, y, 2)
    b.place(2, 1, BLACK)
    expect(b.play('W', 1, 1)).toBe(true) // 黒(2,1)を取る
    expect(b.get(2, 1)).toBe(EMPTY)
    expect(b.play('B', 2, 1)).toBe(false) // コウ
    const s = new Board(9)
    s.place(1, 0, 2); s.place(0, 1, 2)
    expect(s.play('B', 0, 0)).toBe(false)
  })
  it('boardAt', () => {
    const b = boardAt(parseSgf(SGF), 2)
    expect(b.get(15, 3)).toBe(BLACK)
  })
})

describe('time', () => {
  it('分類', () => {
    expect(classifyTime(parseSgfTime('600', '3x30 byo-yomi')!)).toBe('fast')
    expect(classifyTime(parseSgfTime('1200', '3x30 byo-yomi')!)).toBe('normal')
    expect(classifyTime(parseSgfTime('3600', '5x60 byo-yomi')!)).toBe('long')
    expect(classifyTime({ main: 86400 * 3, system: 'correspondence' })).toBe('long')
  })
})

describe('skill', () => {
  it('損失が少ないほど高く、0.1段単位', () => {
    const a = estimateRank(0.6, 0.6)
    const b = estimateRank(1.2, 0.5)
    expect(a).toBeGreaterThan(b)
    expect(Math.round(a * 10)).toBeCloseTo(a * 10)
  })
  it('移動平均はnullを飛ばす', () => {
    expect(movingAverage([1, null, 3, 5], 2)).toEqual([1, 1, 2, 4])
  })
  it('序盤中盤終盤', () => {
    const s = gameSkill({
      gameId: 'x', engine: 'lite', analyzedAt: '',
      moves: [
        { moveNumber: 1, loss: 1, top3: true, played: '', best: '' },
        { moveNumber: 100, loss: 3, top3: false, played: '', best: '' },
        { moveNumber: 200, loss: 6, top3: false, played: '', best: '' },
      ],
    })
    expect(s.phase.middle.avgLoss).toBe(3)
    expect(s.all.blunders).toBe(1)
    expect(s.reliable).toBe(false)
  })
})

describe('analysis', () => {
  const p = parseSgf('(;SZ[19];B[pd];W[dp];B[pp];W[dd])')
  it('損失と一致', () => {
    const pos = [
      { scoreLeadBlack: 0.5, candidates: ['pd', 'dd'] },
      { scoreLeadBlack: 0.4, candidates: ['dp'] },
      { scoreLeadBlack: 0.6, candidates: ['dd', 'pq'] },
      { scoreLeadBlack: -2.0, candidates: [] },
      { scoreLeadBlack: -1.0, candidates: [] },
    ]
    const ev = computeMoveEvals(p, pos, 'B')
    expect(ev).toHaveLength(2)
    expect(ev[0]).toMatchObject({ moveNumber: 1, loss: 0.1, top3: true })
    expect(ev[1]).toMatchObject({ moveNumber: 3, loss: 2.6, top3: false, best: 'dd' })
    const evW = computeMoveEvals(p, pos, 'W')
    expect(evW[0].loss).toBe(0.2) // 白が打って黒の差が0.2広がった
  })
  it('KataGo応答の向き', () => {
    const res = [
      { turnNumber: 0, rootInfo: { scoreLead: 1, currentPlayer: 'B' as const }, moveInfos: [{ move: 'Q16', order: 0 }] },
      { turnNumber: 1, rootInfo: { scoreLead: -0.5, currentPlayer: 'W' as const }, moveInfos: [] },
    ]
    const side = positionsFromKataGo(p, res, 'sidetomove')
    expect(side[0]!.scoreLeadBlack).toBe(1)
    expect(side[1]!.scoreLeadBlack).toBe(0.5)
    expect(side[0]!.candidates[0]).toBe('pd')
    const black = positionsFromKataGo(p, res, 'black')
    expect(black[1]!.scoreLeadBlack).toBe(-0.5)
  })
})

function mk(i: number, o: Partial<Game> = {}): Game {
  return {
    id: String(i), source: 'ogs', playedAt: new Date(2026, 0, 1 + i).toISOString(), boardSize: 19,
    myColor: 'B', myName: 'me', opponentName: 'op', outcome: i % 3 ? 'win' : 'loss', resultText: '',
    endReason: 'resign', handicap: 0, timeClass: 'fast', gameType: 'rated', tags: [], moveCount: 150,
    createdAt: '', ...o,
  }
}

describe('filter & stats', () => {
  const games = Array.from({ length: 30 }, (_, i) => mk(i, i % 5 === 0 ? { boardSize: 9 } : {}))
  it('直近N局と除外数', () => {
    const r = applyFilter(games, { ...DEFAULT_FILTER, lastN: 10 })
    expect(r.games).toHaveLength(10)
    expect(r.excluded).toBe(6)
    expect(r.previous).toHaveLength(10)
    expect(r.games[9].id).toBe('29')
  })
  it('日付範囲', () => {
    const r = applyFilter(games, { ...DEFAULT_FILTER, rangeMode: 'date', dateFrom: '2026-01-10', dateTo: '2026-01-15' })
    expect(r.games.every((g) => g.playedAt >= new Date(2026, 0, 10).toISOString())).toBe(true)
  })
  it('タグ除外', () => {
    const gs = [mk(1, { tags: ['指導碁'] }), mk(2)]
    expect(applyFilter(gs, { ...DEFAULT_FILTER, excludeTags: ['指導碁'] }).games).toHaveLength(1)
  })
  it('連勝', () => {
    const gs = [mk(0, { outcome: 'loss' }), mk(1, { outcome: 'win' }), mk(2, { outcome: 'win' })]
    expect(currentStreak(gs)).toEqual({ kind: 'win', length: 2 })
    expect(bestWinStreak(gs).length).toBe(2)
    expect(winLoss(gs).rate).toBeCloseTo(2 / 3)
  })
})

describe('ogs', () => {
  const item = {
    id: 999,
    players: { black: { id: 1, username: 'me', ranking: 31 }, white: { id: 2, username: 'opp', ranking: 32 } },
    width: 19, height: 19, rules: 'japanese', ranked: true, handicap: 0, komi: '6.5',
    time_control_parameters: JSON.stringify({ system: 'byoyomi', main_time: 1200, period_time: 30, periods: 5, speed: 'live' }),
    ended: '2026-12-07T12:00:00Z', outcome: 'Resignation', black_lost: false, white_lost: true,
  }
  const sgf = '(;SZ[19]PB[me]PW[opp]RE[B+R];B[pd];W[dd];B[pp])'
  it('一覧+SGFから対局', () => {
    const g = gameFromOgs(item, sgf, 1)!
    expect(g.outcome).toBe('win')
    expect(g.endReason).toBe('resign')
    expect(g.timeClass).toBe('normal')
    expect(g.myRank).toBe(2)
    expect(g.sourceId).toBe('999')
  })
  it('持ち時間', () => {
    expect(parseTimeControl({ system: 'fischer', initial_time: 300, time_increment: 5, speed: 'blitz' }).setting).toMatchObject({ main: 300, period: 5 })
  })
  it('既知の対局で止まる', async () => {
    const pages: Record<string, unknown> = {
      list: { next: null, results: [item, { ...item, id: 998 }, { ...item, id: 997 }] },
    }
    const calls: string[] = []
    const f = async (url: string) => {
      calls.push(url)
      if (url.includes('/sgf')) return new Response(sgf)
      return new Response(JSON.stringify(pages.list))
    }
    const out = await syncOgs({ playerId: 1, known: new Set(['998']), fetchImpl: f, delayMs: 0 })
    expect(out.map((g) => g.sourceId)).toEqual(['999'])
    expect(calls.filter((c) => c.includes('/sgf'))).toHaveLength(1)
  })
})

describe('demo', () => {
  it('作れる', () => {
    const d = generateDemo(40, 3)
    expect(d.games).toHaveLength(40)
    expect(d.analyses.length).toBeGreaterThan(30)
  })
})
