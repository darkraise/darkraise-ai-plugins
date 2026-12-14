import type { CockpitOptions, OpenAtStart } from '../../types'

export const OPEN_AT_START: OpenAtStart[]
export const DEFAULTS: Readonly<CockpitOptions>
export function optionsFrom(stored: Record<string, unknown>): CockpitOptions
