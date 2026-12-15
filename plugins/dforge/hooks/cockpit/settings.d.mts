import type { CockpitOptions, CockpitView, OpenAtStart } from '../../types'

export const OPEN_AT_START: OpenAtStart[]
export const DEFAULTS: Readonly<CockpitOptions>
export function optionsFrom(stored: Record<string, unknown>): CockpitOptions
export function toggleCard(cards: string[], key: string): string[] | null
export function cleanFolder(text: string): string | null
export function escapeStep(view: CockpitView, isFieldOpen: boolean): 'close-field' | 'settings' | 'cards' | null
export const ESCAPE_FOCUS: Readonly<Record<'close-field' | 'settings' | 'cards', string>>

export type CardKey = 'account' | 'context' | 'plans' | 'verify' | 'repo'
export type Options = { hidden: CardKey[]; limits: boolean; openAtStart: OpenAtStart; collapsed: CardKey[]; budget: number }
export const CARD_ORDER: readonly CardKey[]
export const BUDGET: Readonly<{ least: number; most: number; step: number; half: number }>
export const DEFAULT_OPTIONS: Readonly<Options>
export function readOptions(stored: Record<string, unknown>): Options
export function stepBudget(budget: number, by: number): { budget: number } | { refused: string }
export function effectiveBudget(budget: number, compactPct: number | null | undefined): number
