// Types for strip.mjs.
import type { IconsOfSet } from './icons.mjs'
import type { Glance } from './status.mjs'
import type { Run } from './view.mjs'

/** What the host leaves the card: its cells, five fewer than the terminal's columns, and its rows. */
export type Room = { columns: number; maxRows: number }
export function isFramed(room: Room): boolean
export function stripRows(glance: Glance, room: Room & { command?: string }, ic?: IconsOfSet): Run[][]
