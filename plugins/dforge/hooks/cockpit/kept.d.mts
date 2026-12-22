import type { PlanSizes } from './handoff.mjs'

/** What stands with a project: the picked plan of each checkout by the name it goes by, the sizes of built phases, the last good fetch. */
export type Cockpit = { picked: Record<string, string>; sizes: PlanSizes[]; fetchedAt: number | null }

export const SETTINGS_FILE: string
export const STATE_FOLDER: string
export function cockpitFile(mainRoot: string): string
export function checkoutName(mainRoot: string, at: string): string
export function parseKept(text: string): Record<string, unknown> | null
export function keptText(value: Record<string, unknown>): string
export function cockpitFrom(value: Record<string, unknown>): Cockpit
/** Each map by its key in the store: a checkout's root, or a repository's git folder. */
export function olderCockpit(
  stored: Record<'plans' | 'sizes' | 'fetched', Record<string, unknown>>,
  place: { main: string; at: string; name: string },
): { value: Cockpit; keys: Record<'plans' | 'sizes' | 'fetched', string[]> } | null
export function withOlderCockpit(file: Record<string, unknown>, older: Cockpit): Record<string, unknown>
/** `value`: a checkout's file, `{ run, aside }`; each record is checked by whoever reads it. */
export function runsFromFile(value: Record<string, unknown>, root: string): Record<string, unknown>
export function runsToFile(runs: Readonly<Record<string, unknown>>, root: string): { run: unknown; aside: Record<string, unknown> }
export function brokenName(path: string, now: number, session: string): string
export function asideWords(path: string, aside: string): string
export function cockpitUnreadWords(path: string): string
