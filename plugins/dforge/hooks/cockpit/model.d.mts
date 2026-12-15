export type Phase = { n: number; name: string; done: boolean }
export type Session = { k: number; phases: number[] | 'verify' }
export type Plan = {
  title: string
  asks: number
  panel: { confirmed: number; refuted: number } | 'done' | null
  approved: string | null
  phases: Phase[] | null
  marked: boolean
  sessions: Session[]
  problems: string[]
}
export type Current = number | 'built' | null
export type Handoff = { n: number | null; date: string | null; next: string | null; done: number; notVerified: number; gaps: number }
export type Report = { rows: { n: number; asked: string; result: 'done and checked' | 'not verified' | 'gap' }[]; gates: { pass: number; fail: number } } | { error: string }
export type ReportSummary = { done: number; notVerified: number; gap: number; total: number; gatesPass: number; gatesTotal: number; finished: boolean }
export type PlanEntry = { path: string; mtimeMs: number; noteMtimeMs?: number; report?: { finished: boolean } | null }

export function isPlan(name: string, head: string): boolean
export function parsePlan(text: string): Plan
export function currentPhase(phases: Phase[] | null): Current
export function sessionOf(sessions: Session[], current: Current): { k: number; of: number; phases: number[] | 'verify' } | null
export function parseHandoff(text: string): Handoff | null
export function findReport(planName: string, entries: string[], heads: Record<string, string>): string | null
export function parseReport(text: string): Report
export function reportSummary(report: Exclude<Report, { error: string }>): ReportSummary
export function isFinished(report: Report | null): boolean
export function planOrder(plans: PlanEntry[]): string[]
export function isInFlight(plan: Plan, report: Report | null, hasNote: boolean): boolean
export const PLANS_FOLDER: string
export type Choice = { n: number; name: string }
export function choicesOf(text: string): Choice[]
