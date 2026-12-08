import type { SkillPoint } from '../lib/stats'
import type { Phase, TimeClass } from '../lib/types'

export type PhaseKey = 'all' | Phase
export const TC_COLOR: Record<TimeClass, string> = { fast: '#e0703a', normal: '#3b7dd8', long: '#7a5bc7' }
export const MA_WINDOW = 20

export function valueOf(p: SkillPoint, phase: PhaseKey): number | null {
  if (!p.skill) return null
  return phase === 'all' ? p.skill.all.est : p.skill.phase[phase].n >= 5 ? p.skill.phase[phase].est : null
}

export function statsOfPhase(p: SkillPoint, phase: PhaseKey) {
  return phase === 'all' ? p.skill!.all : p.skill!.phase[phase]
}
