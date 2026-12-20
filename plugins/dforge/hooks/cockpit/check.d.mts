import type { Plan } from './model.mjs'

export type FileKind = 'plan' | 'design' | 'verify'
/** `line` is counted from 1. */
export type Problem = { line: number; words: string }

export function kindOf(path: string): FileKind | null
export function problemsOf(kind: FileKind, text: string, given?: { plan?: Plan | null }): Problem[]
export function checkWords(path: string, problems: readonly Problem[]): string | null
