/** One thing a note lacks: `words` as the cockpit shows it, `detail` as the session is told it. `isSoft`: it alone stops no run. */
export type NoteGap = { kind: 'where' | 'resume' | 'file' | 'plan' | 'next' | 'asked'; words: string; detail: string; isSoft?: true }
export type NoteFacts = {
  root: string
  /** Null on a detached head, undefined outside Git. */
  branch: string | null | undefined
  /** Null with no commit yet. */
  head: string | null
  /** The note's path from the root, and its plan's; null for work with no plan. */
  note: string
  plan: string | null
  /** The plan's text: its Log may list the owner's files. */
  planText?: string
  /** What is uncommitted; null when Git cannot be read. */
  changes: readonly string[] | null
  ownerFiles?: readonly string[]
}
export function noteLacks(text: string, facts: NoteFacts): NoteGap[] | null
export function lacksWords(gaps: readonly NoteGap[]): string
export function lacksRows(gaps: readonly NoteGap[]): string
export const ASKED_GAP: NoteGap
export function runLacks(gaps: readonly NoteGap[] | null): { words: string; isSoft: boolean } | null
export function mendPrompt(note: string, gaps: readonly NoteGap[]): string
export function pressPrompt(of: { plan: string | null; transcript?: string; gaps?: readonly NoteGap[] }): string

export function workNamed(text: string, current?: string | null): string[]
export function worksInWork(text: string): boolean
export function madeWork(text: string, before: readonly string[], after: readonly string[]): string | null
export function promptWork(text: string, root: string): string | null
export function planIn(piece: string): string
export function pieceOf(plan: string): string
type Marked = { n: number; done: boolean; building: string | true | null }
export function marksMade(before: readonly Marked[] | null, after: readonly Marked[] | null): { begun: number | null; ended: number[] }

/** One plan's phases by number, the tokens each took over all its sessions. */
export type PlanSizes = { plan: string; phases: Record<string, { tokens: number; done?: true }> }
export function sizesFrom(stored: unknown): PlanSizes[]
export function withPhase(stored: unknown, phase: { plan: string; n: number; tokens: number; isDone: boolean }): PlanSizes[]
export function phaseSizes(stored: unknown): { count: number; middle: number; largest: number } | null
export function largestPhase(stored: unknown, plan: string): number
export function sizesWords(stored: unknown, window: number | null | undefined): string | null

/** `plan`: the title of the one the session is on; `others`: those in flight here when it is on none. `isAttended`: someone is at the prompt. */
export type Told = { tokens: number; line: number; plan: string | null; isVerify?: boolean; others?: readonly string[]; isTerminal: boolean; isAttended: boolean; isOffered?: boolean }
export function budgetWords(told: Told): string | null
export function secondWords(told: Told): string | null
type Size = { tokens: number; largest: number; line: number }
export function isNextTooBig(size: Size): boolean
export function phaseEndWords(size: Size): string
export const RUN_GOES_ON: string
export function compactedWords(paths: { plan?: string | null; note?: string | null; design?: string | null }): string | null
export function transcriptWords(path: string): string
export function groupFiles(changes: readonly string[], known: { ownerFiles: readonly string[]; written: readonly string[]; before: readonly string[] }): { ours: string[]; unknown: string[] }
