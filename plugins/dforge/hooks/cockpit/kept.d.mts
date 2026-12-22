export const SETTINGS_FILE: string
export const STATE_FOLDER: string
export function checkoutName(mainRoot: string, at: string): string
export function parseKept(text: string): Record<string, unknown> | null
export function keptText(value: Record<string, unknown>): string
/** `value`: a checkout's file, `{ run, aside }`; each record is checked by whoever reads it. */
export function runsFromFile(value: Record<string, unknown>, root: string): Record<string, unknown>
export function runsToFile(runs: Readonly<Record<string, unknown>>, root: string): { run: unknown; aside: Record<string, unknown> }
export function brokenName(path: string, now: number, session: string): string
export function asideWords(path: string, aside: string): string
