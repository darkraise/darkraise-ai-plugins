import type { Account, RemoteClient } from './account.mjs'
import type { Current, Handoff, Phase, Plan, Report } from './model.mjs'
import type { RepoReading, RepoState } from './repo.mjs'

export type Run = { text: string; color?: string; bold?: boolean; dim?: boolean }
export type Card = { key: string; title: string; color: string; headline: Run[]; rows: Run[][] }
export type Limit = { kind: string; percent: number; resetsAt: number | null }
export type Engine = { model: string | null; effort: string | null }
export type Remote = { clients: readonly RemoteClient[]; setting: string | null }
export type ContextReading = { tokens?: number; window: number; compactAt?: number | null; isStale?: boolean }

export const TITLES: Record<string, string>
export const COLORS: Record<string, string>
export const NARROW: number
export function wrap(text: string, width: number): string[]
export function shortPath(path: string, width: number): string
export function windowLabel(tokens: number): string
export function switcherText(index: number, count: number, isFinished?: boolean): string
export function phaseWindow(phases: Phase[], current: Current): { shown: Phase[]; before: number; after: number }
export function withoutControls<T>(value: T): T
export function wrapRuns(runs: Run[], width: number): Run[][]
export function accountCard(
  input: { account: Account & { isStale?: boolean }; engine: Engine | null; remote: Remote | null; limits: Limit[]; hasReply: boolean; now: number; showLimits: boolean },
  width: number,
): Card
export function budgetMeterRuns(context: { tokens: number; window: number; compactAt?: number | null }, effective: number, width: number): Run[]
export function dueLines(plan: Plan, report: Report | null): [string, string] | null
export function contextCard(input: { context: ContextReading | null; budget: number; effective: number; due: [string, string] | null }, width: number): Card
export function phaseBar(phases: Phase[], current: Current, width: number): Run[]
export function plansCard(input: { plan: Plan | null; path: string; note: Handoff | null; error: string | null; last: Plan | null; isNoteStale?: boolean }, width: number): Card
export function noPlansCard(input: { oldPlans: number }, width: number): Card
export function verifyCard(input: { report: Report | null; reportPath: string | null }, width: number): Card
export function repoCard(input: { repo: RepoReading | null; failed: boolean; state: RepoState }, width: number): Card
