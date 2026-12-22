import type { Plan, Report } from './model.mjs'

export type ItemKind = 'your check' | 'approval' | 'only yours' | 'push or release' | 'your file' | 'not done'
/** `affects`: null when its line names no phase and no ask and does not say nothing. `dropped`: why the owner ended it by hand. */
export type Item = { n: number; what: string; kind: ItemKind | null; why: string | null; affects: { phases: number[]; asks: number[] } | null; closing: string | null; dropped: string | null }
export type ItemState = 'open' | 'taken' | 'over' | 'dropped'
/** A list of items: `piece` is its plan's folder name, `deferred.md` for the old list. */
export type Source = { piece: string; items: readonly Item[] }
export type Take = { piece: string; items: number[] }
export type Taker = { piece: string; takes: Take[]; state: 'open' | 'taken' | 'over' }

export const KINDS: readonly ItemKind[]
export const OLD_LIST: string
export function itemsPath(planPath: string): string
export function parseItems(text: string): Item[]
export function takesOf(value: string | null): { takes: Take[]; unread: string[] }
export function takerOf(piece: string, plan: Plan, report: Report | null): Taker
export function itemStates<T extends Source>(sources: readonly T[], takers: readonly Taker[]): (Omit<T, 'items'> & { items: (Item & { state: ItemState })[] })[]
