import type { Plan, Report } from './model.mjs'

export type ItemKind = 'your check' | 'approval' | 'only yours' | 'push or release' | 'your file' | 'not done' | 'later'
/** `affects`: null when its line names no phase and no ask and does not say nothing. `judged`: the seat that confirmed its kind, null for none. `dropped`: why the owner ended it by hand. */
export type Item = { n: number; what: string; kind: ItemKind | null; why: string | null; affects: { phases: number[]; asks: number[] } | null; closing: string | null; judged: string | null; dropped: string | null }
export type ItemState = 'open' | 'taken' | 'over' | 'dropped'
/** A list of items: `piece` is its plan's folder name, `deferred.md` for the old list. */
export type Source = { piece: string; items: readonly Item[] }
export type Take = { piece: string; items: number[] }
export type Taker = { piece: string; takes: Take[]; state: 'open' | 'taken' | 'over' }

export const KINDS: readonly ItemKind[]
export const OLD_LIST: string
export function itemsPath(planPath: string): string
export function parseItems(text: string): Item[]
/** `at` is counted from 0. */
export function readItems(text: string): { at: number; item: Item }[]
export function isItemHead(line: string): boolean
export function takesOf(value: string | null): { takes: Take[]; unread: string[] }
export function takerOf(piece: string, plan: Plan, report: Report | null): Taker
export function itemStates<T extends Source>(sources: readonly T[], takers: readonly Taker[]): (Omit<T, 'items'> & { items: (Item & { state: ItemState })[] })[]

/** A plan as it was found, its path from its checkout's root. */
export type Listed = { path: string; plan: Plan; report: Report | null; items: readonly Item[] | null }
/** A branch of dforge's that has not landed: the folder it is checked out in, null for none, and the plans found there. */
export type Place<T extends Listed = Listed> = { branch: string; folder: string | null; found: readonly T[] }
/** The open items of one plan. `list`: their file, from the root of the checkout where they are planned. `branch`, `folder`: of a kept branch, null for any other. */
export type Group = { piece: string; title: string; list: string; isKept: boolean; branch: string | null; folder: string | null; isBuilt: boolean; items: Pick<Item, 'n' | 'what' | 'kind'>[] }
export function plansOnce<T extends Listed>(main: readonly T[], places: readonly Place<T>[]): T[]
export function deferredGroups(plans: readonly Listed[], places: readonly Place[], old: readonly Item[]): Group[]
export function deferredCount(groups: readonly Group[], piece: string | null): { own: number; items: number; plans: number }
export function itemNumbers(plans: readonly Listed[], old: readonly Item[]): Map<string, number[]>
export function pickKey(piece: string, n: number): string
export function pickedGroups(groups: readonly Group[], picks: readonly string[]): Group[]
/** `hasLetGo`: the pick let others go. */
export function pickOne(groups: readonly Group[], picks: readonly string[], key: string): { picks: string[]; hasLetGo: boolean }
export function planItemsPrompt(groups: readonly Group[], isAway?: boolean): string
