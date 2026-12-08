// 動作確認用のサンプルデータ。実データと区別するため "サンプル" タグを付ける。

import { Board } from './board'
import { buildSgf, xyToCoord, type SgfMove } from './sgf'
import { LOSS_TABLE } from './skill'
import type { Analysis, Color, Game, GameType, Source, TimeClass } from './types'

export const DEMO_TAG = 'サンプル'

function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

const OPPONENTS: [string, Source, number][] = [
  ['白龍子', 'fox', 5],
  ['碁好き太郎', 'fox', 4],
  ['星読み', 'fox', 3],
  ['tsumego_cat', 'ogs', 3],
  ['Kuroneko', 'ogs', 2],
  ['shusaku_fan', 'ogs', 4],
  ['hoshi_77', 'tygem', 4],
  ['komi65', 'tygem', 2],
  ['playgo_taro', 'playgo', 3],
  ['田中 誠', 'real', 4],
  ['佐藤 健', 'real', 2],
]

function randomMoves(size: number, n: number, rnd: () => number): SgfMove[] {
  const b = new Board(size)
  const moves: SgfMove[] = []
  let color: Color = 'B'
  let tries = 0
  while (moves.length < n && tries < n * 20) {
    tries++
    // 序盤は隅・辺寄りに
    const spread = moves.length < 30 ? 0.35 : 1
    const c = (size - 1) / 2
    const x = Math.round(c + (rnd() * 2 - 1) * c * (rnd() < spread ? 1 : 0.9))
    const y = Math.round(c + (rnd() * 2 - 1) * c)
    if (x < 0 || y < 0 || x >= size || y >= size) continue
    if (!b.play(color, x, y)) continue
    moves.push({ color, coord: xyToCoord(x, y) })
    color = color === 'B' ? 'W' : 'B'
  }
  return moves
}

function lossForRank(rank: number): number {
  // LOSS_TABLE の逆引き
  for (let i = 1; i < LOSS_TABLE.length; i++) {
    const [l0, r0] = LOSS_TABLE[i - 1]
    const [l1, r1] = LOSS_TABLE[i]
    if (rank <= r0 && rank >= r1) return l0 + ((l1 - l0) * (r0 - rank)) / (r0 - r1)
  }
  return rank > LOSS_TABLE[0][1] ? LOSS_TABLE[0][0] : LOSS_TABLE[LOSS_TABLE.length - 1][0]
}

export function generateDemo(count = 420, seed = 11): { games: Game[]; analyses: Analysis[] } {
  const rnd = rng(seed)
  const games: Game[] = []
  const analyses: Analysis[] = []
  const now = Date.now()
  // 約10か月分、休みの期間を2回入れる
  let t = now - 300 * 86400e3
  for (let i = 0; i < count; i++) {
    const gap = rnd() < 0.01 ? 12 * 86400e3 : rnd() * 1.2 * 86400e3 * (300 / count)
    t = Math.min(now - (count - i) * 60e3, t + gap)
    const progress = i / count
    const trueSkill = 1.6 + 1.6 * progress + 0.3 * Math.sin(i / 25)
    const [opp, source, oppRank] = OPPONENTS[Math.floor(rnd() * OPPONENTS.length)]
    const tc: TimeClass = source === 'real' ? 'normal' : rnd() < 0.6 ? 'fast' : rnd() < 0.9 ? 'normal' : 'long'
    const perf = trueSkill + (tc === 'fast' ? -0.5 : 0.3) + (rnd() + rnd() + rnd() - 1.5) * 0.6
    const board = rnd() < 0.92 ? 19 : rnd() < 0.5 ? 13 : 9
    const myColor: Color = rnd() < 0.5 ? 'B' : 'W'
    const winP = 1 / (1 + Math.exp(-(perf - oppRank + 0.6) * 0.9))
    const win = rnd() < winP
    const nMoves = board === 19 ? Math.floor(60 + rnd() * 240) : Math.floor(30 + rnd() * 70)
    const moves = randomMoves(board, nMoves, rnd)
    const resign = rnd() < 0.55
    const winner: Color = win ? myColor : myColor === 'B' ? 'W' : 'B'
    const timeout = !resign && rnd() < 0.08
    const resultText = resign ? `${winner}+R` : timeout ? `${winner}+T` : `${winner}+${(Math.floor(rnd() * 20) + 0.5).toFixed(1)}`
    const handicap = source === 'real' && rnd() < 0.3 ? 2 + Math.floor(rnd() * 3) : 0
    const gameType: GameType =
      source === 'real' ? (rnd() < 0.2 ? 'teaching' : rnd() < 0.3 ? 'tournament' : 'free') : rnd() < 0.85 ? 'rated' : 'free'
    const tags = [DEMO_TAG]
    if (gameType === 'teaching') tags.push('指導碁')
    if (timeout) tags.push('時間切れ')
    const id = `demo-${seed}-${i}`
    const myName = source === 'ogs' ? 'yoshi_go' : source === 'real' ? '自分' : 'よしだ'
    const playedAt = new Date(t).toISOString()
    const root = {
      GM: ['1'], FF: ['4'], SZ: [String(board)],
      PB: [myColor === 'B' ? myName : opp], PW: [myColor === 'W' ? myName : opp],
      RE: [resultText], KM: [handicap ? '0.5' : '6.5'], DT: [playedAt.slice(0, 10)],
    }
    games.push({
      id,
      source,
      sourceId: id,
      playedAt,
      boardSize: board,
      myColor,
      myName,
      myRank: Math.round(trueSkill),
      opponentName: opp,
      opponentRank: oppRank,
      outcome: win ? 'win' : 'loss',
      resultText,
      endReason: resign ? 'resign' : timeout ? 'time' : 'score',
      komi: handicap ? 0.5 : 6.5,
      handicap,
      rules: source === 'fox' ? 'chinese' : 'japanese',
      timeClass: tc,
      timeText: tc === 'fast' ? '5分 30秒×3' : tc === 'normal' ? '20分 30秒×3' : '60分 60秒×5',
      gameType,
      tags,
      moveCount: moves.length,
      sgf: buildSgf(root, moves),
      createdAt: playedAt,
    })
    // 最近の数局は未解析にしておく
    if (i < count - 2 || rnd() < 0.3) {
      const mean = lossForRank(perf)
      analyses.push({
        gameId: id,
        engine: 'lite',
        analyzedAt: playedAt,
        engineInfo: 'サンプル',
        moves: moves
          .map((m, k) => ({ m, k }))
          .filter(({ m }) => m.color === myColor)
          .map(({ m, k }) => {
            const phaseMul = k < 80 ? 0.6 : k < 150 ? 1.35 : 1.0
            const loss = -Math.log(1 - rnd() * 0.999) * mean * phaseMul
            return {
              moveNumber: k + 1,
              loss: Math.round(loss * 100) / 100,
              top3: rnd() < Math.max(0.2, 0.9 - loss * 0.3),
              played: m.coord,
              best: m.coord,
            }
          }),
      })
    }
  }
  // 最後の対局が2時間前になるようにずらす
  const shift = now - 2 * 3600e3 - new Date(games[games.length - 1].playedAt).getTime()
  for (const g of games) {
    g.playedAt = new Date(new Date(g.playedAt).getTime() + shift).toISOString()
    g.createdAt = g.playedAt
  }
  return { games, analyses }
}
