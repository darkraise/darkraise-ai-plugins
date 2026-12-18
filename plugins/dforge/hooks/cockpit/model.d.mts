/** `building` is the commit the phase's work started from, or true when its mark names none. */
export type Phase = { n: number; name: string; done: boolean; building: string | true | null }
export type Session = { k: number; phases: number[] | 'verify'; parallel: boolean }
export type Plan = {
  title: string
  asks: number
  panel: { confirmed: number; refuted: number } | 'done' | null
  approved: string | null
  closed: { date: string | null; why: string } | null
  worktree: string | null
  /** Where it is built; the line is written when the build starts. */
  branch: string | null
  phases: Phase[] | null
  marked: boolean
  sessions: Session[]
  problems: string[]
}
export type Current = number | 'built' | null
export type Handoff = { n: number | null; date: string | null; next: string | null; step: string | null; done: number; notVerified: number; gaps: number }
export type Report = { rows: { n: number; asked: string; result: 'done and checked' | 'not verified' | 'gap' }[]; gates: { pass: number; fail: number; ci: number } } | { error: string }
export type ReportSummary = { done: number; notVerified: number; gap: number; total: number; gatesPass: number; gatesOnCi: number; gatesTotal: number; finished: boolean }
export type PlanEntry = { path: string; mtimeMs: number; noteMtimeMs?: number; report?: object | null }

export function isPlan(name: string, head: string): boolean
export function parsePlan(text: string): Plan
/** The plan problem of a `## Sessions` with text and no session read. */
export const SESSIONS_NOT_READ: string
export function buildingPhases(phases: Phase[] | null): number[]
export function currentPhases(phases: Phase[] | null): number[]
export function currentPhase(phases: Phase[] | null): Current
export type Stands = 'here' | 'elsewhere' | 'gone'
export function worktreeFolder(plan: { worktree: string }, mainRoot: string): string
/** `branch`: the checkout's; null on a detached head, undefined outside Git. */
export function standsIn(plan: { worktree: string | null; branch?: string | null }, root: string, mainRoot: string, isThere: boolean, branch?: string | null): Stands
/** A plan as the rule of one build in a checkout sees it. */
export type Built = { path: string; plan: Plan; report: Report | null }
export function inTheWay<T extends Built>(pieces: readonly T[], piece: Built, branch: string | null | undefined): T | null
export function phaseWords(numbers: readonly number[]): string
type Place = { name: string; folder: string; note: string; report: string; isOld: boolean }
export function placeOf(path: string): Place
export function pieceName(path: string): string
/** A folder of the repository, its path from the root, with the text of its Markdown files by name. */
export type Listed = { folder: string; files: readonly { name: string; mtimeMs: number }[]; heads?: Record<string, string> }
type At = { path: string; mtimeMs: number }
export type Piece = { name: string; plan: At | null; note: At | null; report: At | null; isOld: boolean }
export function piecesIn(listings: readonly Listed[]): Piece[]
export function sessionOf(sessions: Session[], current: Current): (Session & { of: number }) | null
export function parseHandoff(text: string): Handoff | null
export function findReport(planName: string, entries: string[], heads: Record<string, string>): string | null
export function parseReport(text: string): Report
export function reportSummary(report: Exclude<Report, { error: string }>): ReportSummary
export function isClosed(plan: Plan, report: Report | null): boolean
export function planOrder(plans: PlanEntry[]): string[]
export function isInFlight(plan: Plan, report: Report | null, hasNote: boolean): boolean
export const WORK_FOLDER: string
export const PLANS_FOLDER: string
export type Choice = { n: number; name: string }
export function choicesOf(text: string): Choice[]
export type NoteName = { folder: string | null; name: string; isEnd: boolean }
export function noteNames(text: string): NoteName[]
export function namesNote(text: string, path: string): boolean
export function namedNote<T extends { path: string; mtimeMs: number }>(fresh: readonly T[], names: readonly NoteName[]): T | null
