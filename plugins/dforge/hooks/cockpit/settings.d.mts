import type { CockpitView, OpenAtStart } from '../../types'

export type CardKey = 'account' | 'context' | 'plans' | 'verify' | 'repo'
export type Options = { hidden: CardKey[]; limits: boolean; openAtStart: OpenAtStart; collapsed: CardKey[]; budget: number }

export const OPEN_AT_START: OpenAtStart[]
export const ESCAPE_FOCUS: Readonly<Record<'settings' | 'cards', string>>
export function escapeStep(view: CockpitView): 'settings' | 'cards' | null
export const CARDS: readonly CardKey[]
export const BUDGET: Readonly<{ least: number; most: number; step: number; half: number }>
export const DEFAULT_OPTIONS: Readonly<Options>
export function optionsFrom(stored: Record<string, unknown>): Options
export function stepBudget(budget: number, by: number): { budget: number } | { refused: string }
export function effectiveBudget(budget: number, compactPct: number | null | undefined): number
