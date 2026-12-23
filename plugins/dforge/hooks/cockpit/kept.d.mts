import type { CockpitRun } from '../../types'
import type { PlanSizes } from './handoff.mjs'

type Values = Record<string, unknown>
/** Where a joined run stands: its key in the checkout's file, as runsFromFile gives it, or in the store of an older dforge. */
export type Origin = { at: 'file' | 'store'; key: string; isAside: boolean; record: CockpitRun }
export type Joined = { file: Values; runs: Values; origins: Record<string, Origin>; hidden: Origin[] }

/** What stands with a project: the picked plan of each checkout by the name it goes by, the sizes of built phases, the last good fetch. */
export type Cockpit = { picked: Record<string, string>; sizes: PlanSizes[]; fetchedAt: number | null }

export const SETTINGS_FILE: string
export const STATE_FOLDER: string
export function cockpitFile(mainRoot: string): string
export function runsFile(mainRoot: string, name: string): string
export function copyFile(path: string): string
export function checkoutName(mainRoot: string, at: string): string
export function parseKept(text: string): Record<string, unknown> | null
export function keptText(value: Record<string, unknown>): string
export function cockpitFrom(value: Record<string, unknown>): Cockpit
export function actedFrom(value: Record<string, unknown>, seen?: Record<string, number>): Record<string, number>
/** Each map by its key in the store: a checkout's root, or a repository's git folder. */
export function olderCockpit(
  stored: Record<'plans' | 'sizes' | 'fetched', Record<string, unknown>>,
  place: { main: string; at: string; name: string },
): { value: Cockpit; keys: Record<'plans' | 'sizes' | 'fetched', string[]> } | null
export function withOlderCockpit(file: Record<string, unknown>, older: Cockpit): Record<string, unknown>
/** `value`: a checkout's file, `{ run, aside }`; each record is checked by whoever reads it. */
export function runsFromFile(value: Record<string, unknown>, root: string): Record<string, unknown>
export function runsToFile(runs: Readonly<Record<string, unknown>>, root: string): { run: unknown; aside: Record<string, unknown> }
export function isOnlyStamped(before: Values, after: Values): boolean
export function standIn(run: CockpitRun, writtenAt: number, now: number): CockpitRun
export function joinRuns(file: Values, stored: Values, root: string, now: number, isOurs?: boolean): Joined
export function splitRuns(joined: Joined, next: Values, root: string, now: number): { file: { run: unknown; aside: Values }; taken: Origin[]; spent: Origin[]; lost: CockpitRun[] }
export function isInUse(from: Origin | undefined, now: number, session: string): boolean
export function staysThere(from: Origin | undefined, now: number, session: string, isPress: boolean): boolean
export function runsUnreadWords(path: string, copiedAt: number | null, now: number): string
export function goneWords(path: string): string
export function lostWords(run: CockpitRun, now: number): string
export function brokenName(path: string, now: number, session: string): string
export function asideWords(path: string, aside: string): string
export function olderUnreadWords(error: unknown, folder: string): string
export function cockpitUnreadWords(path: string): string
