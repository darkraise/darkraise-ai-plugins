import type { Handoff, Plan, Report } from './model.mjs'

export type Run = { text: string; color?: string; bold?: boolean; dim?: boolean }
export type Card = { key: string; title: string; color: string; headline: Run[]; rows: Run[][] }

export const CARDS: string[]
export const TITLES: Record<string, string>
export const COLORS: Record<string, string>
export const NARROW: number
export function wrap(text: string, width: number): string[]
export function shortPath(path: string, width: number): string
export function windowLabel(tokens: number): string
export function switcherText(index: number, count: number, isFinished?: boolean): string
export function emptyPlanCard(input: { folders: string[]; isSet: boolean }, width: number): Card
export function planCard(input: { plan: Plan; path: string }, width: number): Card
export function unreadPlanCard(input: { path: string; why: string; readAt: string }, width: number): Card
export function phaseWindow(phases: NonNullable<Plan['phases']>, current: number | 'built' | null): { shown: NonNullable<Plan['phases']>; before: number; after: number }
export function phasesCard(input: { plan: Plan }, width: number): Card
export function handoffCard(input: { plan: Plan; note: Handoff | null; notePath: string; context: { tokens?: number; window: number } | null }, width: number): Card
export function verifyCard(input: { report: Report | null; reportPath: string | null }, width: number): Card
export function logCard(input: { plan: Plan }, width: number): Card
export function isPastLine(context: { tokens?: number; window: number } | null): boolean
export function meterRuns(context: { tokens: number; window: number; compactAt?: number | null }, width: number): Run[]
export function contextCard(input: { context: { tokens?: number; window: number; compactAt?: number | null } | null; limits: { kind: string; percent: number }[]; showLimits: boolean }, width: number): Card
export function clockText(ms: number, isShort?: boolean): string
