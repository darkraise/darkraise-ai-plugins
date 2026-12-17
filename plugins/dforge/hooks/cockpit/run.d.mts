import type { CockpitRun, CockpitRunStop } from '../../types'
import type { Plan, Stands } from './model.mjs'

export type Run = CockpitRun
/** What a main turn that ended left behind. */
export type Seen = {
  reason: string
  answer: string
  hasReport: boolean
  limit: { kind: string; resetsAt: number | null } | null
  isContextFull: boolean
  /** The note was written since the session began. */
  isNoteFresh: boolean
  /** The session stands in another checkout than the run's. */
  isMoved: boolean
  phasesDone: number
  head: string | null
}
export type Stop = { act: 'stop'; kind: CockpitRunStop; reason?: string; limit?: string; resetsAt?: number | null; isTurnOn?: true }
export type Step = { act: 'finish' | 'relay' | 'nudge' } | { act: 'retry'; wait: number } | Stop
export type OwnerStep = { act: 'fresh' | 'here' | 'unstop' }

export const STALE_MS: number
export const MORE_SESSIONS: number
/** The waits before each retry after an API error, in a row. */
export const RETRY_WAITS: readonly number[]
export const RETRY: string
export const NUDGE: string
export function plannedSessions(plan: Plan): number
export function newRun(input: { plan: string; owner: string; now: number; planned: number; phasesDone: number; head: string | null; ownerFiles: string[] }): Run
export function runFrom(value: unknown, now: number): Run | null
export function isTurnElsewhere(run: Run, now: number): boolean
export function fullLimit(limits: readonly { kind: string; percent: number; resetsAt: number | null }[]): { kind: string; resetsAt: number | null } | null
export function decide(run: Run, seen: Seen): Step
export function handoffPrompt(note: string, step: string | null): string
export function hasPrompt(answer: string, path: string): boolean
export function advance(run: Run, step: Step | OwnerStep, now: number, at?: { session?: string; phasesDone?: number; head?: string | null }): Run
export function goOn(run: Run, seen: { isTurnRunning: boolean; isSessionOpen: boolean }): 'unstop' | { here: boolean; fresh: true } | null
export function freshPrompt(run: Run, note: string | null): string
export function herePrompt(run: Run, edits?: readonly string[]): string
export function withOwnerEdits(run: Run, now: readonly string[]): Run
export function unknownFiles(run: Run, now: readonly string[]): string[]
export function newSessionPrompt(plan: string): string
export function startPick(input: unknown, result: unknown): { pick: 'auto' | 'new'; plan: string; isWorktree: boolean } | null
export function missedPick(input: unknown, result: unknown): 'auto' | 'new' | null
/** A plan's path, and where it is built as its Branch and Worktree lines say. */
type Place = { path: string; stands: Stands; worktree: string | null; branch: string | null }
/** `blocker`: the title of the plan in its way; null for none. */
type Start = Place & { isClosed: boolean; blocker: string | null }
export function standsWords(plan: Place): string | null
export function cannotBuild(plan: Start): string | null
export function refusalWords(why: string): string
export function cannotRun(plan: Start & { isTerminal: boolean; approved: string | null; hasReport: boolean; building: readonly number[] }): string | null
export function modeRefusal(mode: string | undefined): string | null
export function holdsPlan(path: string, plan: string): boolean
export function ownerFilesOf(changes: readonly { path: string }[] | undefined, plan: string): string[]
export function stopWords(run: Run, now: number): string
export function waitWords(run: Run): string
export function retryWords(retryAt: number, now: number): string
export function sessionWords(run: Run): string
export function earlierAgents(run: Run): { count: number; input: number; output: number } | null
export function choiceWords(n: number): string
export function statusText(run: Run, choices: number, now: number, retryAt?: number | null): string
