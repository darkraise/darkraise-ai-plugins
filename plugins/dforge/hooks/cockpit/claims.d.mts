/** The session that went on from a note, and when. */
export type Claim = { session: string; at: number }

export const CLAIMS_FOLDER: string
export function keyName(text: string): string
export function claimName(path: string, content: string): string
export function claimText(session: string, at: number): string
export function claimFrom(text: string): Claim | null
export function timeWords(at: number, now: number): string
export function claimWords(claim: Claim | null, now: number): string
export function staleClaims(files: readonly { name: string; kind: string; mtimeMs: number }[], now: number): string[]
export function mergeClaimName(mainRoot: string): string
export const MERGE_STALE_MS: number
export function isMergeStale(claim: Claim | null, now: number): boolean
export function landingHereWords(claim: Claim): string
export function mergeClaimWords(claim: Claim, now?: number): string
export function mergeTurnWords(claim: Claim, now?: number): string
export function mergeTakenWords(claim: Claim | null, now: number): string
export function mergeLostWords(claim: Claim): string
export function moreWords(more: readonly string[]): string | null
export function moreAgainWords(words: string): string
export function moreTurnWords(more: readonly string[], copy: string): string
export function closeWhereWords(mainRoot: string): string
