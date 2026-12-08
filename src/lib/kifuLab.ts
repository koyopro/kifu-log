// スマート棋譜（kifu-lab）との連携。
// リアル対局は向こうで記録してもらい、「対局管理へ送る」で SGF と編集URLが戻ってくる。
//   開く:   <kifu-lab>/new?pb&pw&br&wr&dt&km&ha&sz&return&ref
//   戻る:   <return>#sgf=…&edit=…&share=…&ref=…（値は encodeURIComponent。保存に失敗すると edit/share は無い）

import { importSgfText, stableGameId } from './importSgf'
import type { Color, Game, GameType, TimeClass } from './types'

export const KIFU_LAB_ORIGIN = (import.meta.env?.VITE_KIFU_LAB_ORIGIN as string | undefined) ?? 'https://kifu.tsumego.jp'

/** 記録を始める前に控えておく、この対局の情報（SGF に入らないもの） */
export interface PendingReal {
  ref: string
  myColor: Color
  myName: string
  timeClass: TimeClass
  gameType: GameType
  tags: string[]
  createdAt: string
}

export interface RealGameForm {
  date: string // YYYY-MM-DD
  myName: string
  myRank: string
  opponentName: string
  opponentRank: string
  myColor: Color
  size: number
  /** 0 = 互先, 1 = 定先, 2〜9 = 置石 */
  handicap: number
  komi: string
}

export function kifuLabNewUrl(f: RealGameForm, returnUrl: string, ref: string, origin = KIFU_LAB_ORIGIN): string {
  const black = f.myColor === 'B'
  const p = new URLSearchParams()
  p.set('pb', black ? f.myName : f.opponentName)
  p.set('pw', black ? f.opponentName : f.myName)
  const br = black ? f.myRank : f.opponentRank
  const wr = black ? f.opponentRank : f.myRank
  if (br) p.set('br', br)
  if (wr) p.set('wr', wr)
  if (f.date) p.set('dt', f.date)
  if (f.komi) p.set('km', f.komi)
  p.set('ha', String(f.handicap))
  p.set('sz', String(f.size))
  p.set('return', returnUrl)
  p.set('ref', ref)
  return `${origin}/new?${p}`
}

export interface KifuReturn {
  sgf: string
  edit?: string
  share?: string
  ref?: string
}

/** 戻ってきたURLのフラグメントを読む */
export function parseKifuReturn(hash: string): KifuReturn | null {
  const p = new URLSearchParams(hash.replace(/^#/, ''))
  const sgf = p.get('sgf')
  if (!sgf) return null
  const url = (v: string | null) => (v && /^https:\/\//.test(v) ? v : undefined)
  return { sgf, edit: url(p.get('edit')), share: url(p.get('share')), ref: p.get('ref') ?? undefined }
}

/** 戻ってきた棋譜を Game にする。同じ ref で送り直されたら同じIDになり、上書きされる */
export function gameFromKifuReturn(r: KifuReturn, pending: PendingReal | null, myNames: string[]): Game | { error: string; black?: string; white?: string } {
  const [res] = importSgfText(r.sgf, {
    source: 'real',
    myNames: pending ? [pending.myName, ...myNames] : myNames,
    fallbackColor: pending?.myColor,
    gameType: pending?.gameType ?? 'free',
    tags: pending?.tags ?? [],
  })
  if (!res.ok) return { error: res.reason, black: res.black, white: res.white }
  const key = r.ref ?? r.edit
  return {
    ...res.game,
    id: key ? stableGameId('real', key) : res.game.id,
    sourceId: key ?? res.game.sourceId,
    timeClass: pending?.timeClass ?? 'normal',
    timeText: undefined,
    kifuEditUrl: r.edit,
    kifuShareUrl: r.share,
  }
}
