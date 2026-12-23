// Types for pages.mjs.
import type { IconSet, IconsOfSet } from './icons.mjs'
import type { Options, Safety, Switch } from './settings.mjs'
import type { Run } from './view.mjs'

/** What the host says of this session's window, and the point of its compaction in percent of it; null before the first reply. */
export type Figures = { window: number; compact: number | null } | null
/** How wide a page is, and whether it stands in the whole view, where the host writes a button's key before its word. */
export type Room = { width: number; isWhole?: boolean }
/** The marks of a choice of one: picked, not picked. */
export type Radios = readonly string[]

export const RADIOS: Radios
export function titleRow(titles: readonly string[], back: Run, width: number, isWhole?: boolean): Run[]
export function settingsRows(facts: { options: Options; figures: Figures; wired: readonly Switch[]; radios: Radios; hasHome: boolean }, room: Room, ic?: IconsOfSet): Run[][]
export function resetRows(room: Room): Run[][]
export function iconsRows(facts: { picked: IconSet; radios?: Radios }, room: Room): Run[][]
export function automaticRows(facts: { options: Options; figures: Figures; wired: readonly Switch[]; acted: Partial<Record<Switch | Safety, number>> | null; now: number; paused: 'hidden' | 'folded' | null }, room: Room): Run[][]
