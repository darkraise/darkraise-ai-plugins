import type { Item } from './deferred.mjs'
import type { Plan } from './model.mjs'

export type FileKind = 'plan' | 'design' | 'verify' | 'deferred'
/** `line` is counted from 1. `isOwners`: only the owner answers it. */
export type Problem = { line: number; words: string; isOwners?: true }

export function kindOf(path: string): FileKind | null
export function problemsOf(kind: FileKind, text: string, given?: { plan?: Plan | null; known?: ReadonlyMap<string, readonly number[]> | null; items?: readonly Item[] | null; isOwnerHere?: boolean; isInGit?: boolean }): Problem[]
export function checkWords(path: string, problems: readonly Problem[]): string | null
