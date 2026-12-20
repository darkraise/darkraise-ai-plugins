/** The session that went on from a note, and when. */
export type Claim = { session: string; at: number }

export const CLAIMS_FOLDER: string
export function claimName(path: string, content: string): string
export function claimText(session: string, at: number): string
export function claimFrom(text: string): Claim | null
export function claimWords(claim: Claim | null, now: number): string
export function staleClaims(files: readonly { name: string; kind: string; mtimeMs: number }[], now: number): string[]
