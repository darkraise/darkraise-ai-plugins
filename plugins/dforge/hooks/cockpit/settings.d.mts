import type { CockpitOptions, CockpitView, OpenAtStart } from '../../types'

export const OPEN_AT_START: OpenAtStart[]
export const DEFAULTS: Readonly<CockpitOptions>
export function optionsFrom(stored: Record<string, unknown>): CockpitOptions
export function toggleCard(cards: string[], key: string): string[] | null
export function cleanFolder(text: string): string | null
export function escapeStep(view: CockpitView, isFieldOpen: boolean): 'close-field' | 'settings' | 'cards' | null
export const ESCAPE_FOCUS: Readonly<Record<'close-field' | 'settings' | 'cards', string>>
