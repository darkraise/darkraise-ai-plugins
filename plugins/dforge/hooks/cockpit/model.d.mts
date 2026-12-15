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
  phases: Phase[] | null
  marked: boolean
  sessions: Session[]
  problems: string[]
}
export type Current = number | 'built' | null
export type Handoff = { n: number | null; date: string | null; next: string | null; done: number; notVerified: number; gaps: number }
export type Report = { rows: { n: number; asked: string; result: 'done and checked' | 'not verified' | 'gap' }[]; gates: { pass: number; fail: number; ci: number } } | { error: string }
export type ReportSummary = { done: number; notVerified: number; gap: number; total: number; gatesPass: number; gatesOnCi: number; gatesTotal: number; finished: boolean }
export type PlanEntry = { path: string; mtimeMs: number; noteMtimeMs?: number; report?: object | null }
/** `closedOn` is the day on the Closed line; `closedAt` when the plan, or the report that closed it, was written. */
export type ClosedEntry = { path: string; closedOn: string | null; closedAt: number }

export function isPlan(name: string, head: string): boolean
export function parsePlan(text: string): Plan
export function buildingPhases(phases: Phase[] | null): number[]
export function currentPhases(phases: Phase[] | null): number[]
export function currentPhase(phases: Phase[] | null): Current
export type Stands = 'here' | 'elsewhere' | 'gone'
export function worktreeFolder(plan: { worktree: string }, mainRoot: string): string
export function standsIn(plan: { worktree: string | null }, root: string, mainRoot: string, isThere: boolean): Stands
export function phaseWords(numbers: readonly number[]): string
export function planName(path: string): string
export function sessionOf(sessions: Session[], current: Current): (Session & { of: number }) | null
export function parseHandoff(text: string): Handoff | null
export function findReport(planName: string, entries: string[], heads: Record<string, string>): string | null
export function parseReport(text: string): Report
export function reportSummary(report: Exclude<Report, { error: string }>): ReportSummary
export function isClosed(plan: Plan, report: Report | null): boolean
export function closedOrder(plans: ClosedEntry[]): string[]
export function planOrder(plans: PlanEntry[]): string[]
export function isInFlight(plan: Plan, report: Report | null, hasNote: boolean): boolean
export const PLANS_FOLDER: string
export type Choice = { n: number; name: string }
export function choicesOf(text: string): Choice[]
