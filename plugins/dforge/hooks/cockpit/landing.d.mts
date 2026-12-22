import type { Item } from './deferred.mjs'
import type { LandsBy, Plan, Report } from './model.mjs'

/** A line of a plan's Approvals. `times`: null for as often as needed. `words`: what a tool's input must hold. */
export type Approval = { n: number; command: string | null; tool: string | null; words: string[]; times: number | null; limit: string; answer: 'approved' | 'rejected' | null }
export type Kept = Approval & { used: number }
/** One plan's file: the owner's answers as a session of their own last read them, with their uses. */
export type Landing = { root: string; piece: string; path: string; title: string; landsBy: LandsBy | null; approvals: Kept[] }
/** `isOnCi`: a gate still runs there. `why`: what kept the branch. */
export type Outcome = { kind: 'land' | 'closed' | 'kept' | 'open'; by: LandsBy | null; isOnCi: boolean; why: string | null }

export const LANDINGS_FOLDER: string
export function landingName(mainRoot: string, piece: string): string
export function landingText(record: Landing): string
export function landingFrom(text: string): Landing | null
/** `at` is counted from 0. */
export function approvalsOf(text: string): (Approval & { at: number })[]
export function answersTaken<T extends Landing>(before: T | null, text: string, facts: { root: string; piece: string; path: string; title: string }): T
export function withUse<T extends Landing>(record: T, index: number): T
export function approvalsLeft(record: Landing | null, text: string): (Approval & { at: number; left: number | null })[]
export function verdictOf(record: Landing | null, text: string, call: { tool: string; [field: string]: unknown }): { use: number } | { refuse: string } | null
export function outcomeOf(plan: Plan, report: Report | null, items: readonly Item[]): Outcome | null
export function coversTip(head: string | null, tip: string | null, files: readonly string[] | null, folder: string): boolean
