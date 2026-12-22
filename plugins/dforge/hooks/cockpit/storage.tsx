// The cockpit's own files on the disk (plan 2026-12-22-2340-where-data-lives,
// D1): the one place that reads and changes them. A write is not one step, so a
// reading is patient, and what cannot be read is never taken for nothing (D5).
// Past an import the engine follows `$` into function declarations alone.
import { SETTINGS_FILE, asideWords, brokenName, keptText, parseKept } from './kept.mjs'

export type Values = Record<string, unknown>
/** A file as it stands. `version`: what a change goes in by, 0 where nothing is, null where the disk names none. */
export type Kept = { version: number | null } & ({ is: 'there' | 'none'; value: Values } | { is: 'unreadable'; value: null })

/** How often a change is made anew that another session's got ahead of. */
export const WRITE_TRIES = 8
/** The waits before a text that does not parse is read again: it may be in the middle of its writing. */
const READ_WAITS = [50, 150, 400]
/** How long it then has to stand as it does before it is written over. */
const BROKEN_MS = 500

export const slash = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')

/** The owner's home folder; empty when the shell names none. */
export async function homeOf($: any): Promise<string> {
  return slash(String((await $.env.get('HOME')) || (await $.env.get('USERPROFILE')) || ''))
}

/** The settings of every session; null with no home folder, where they last as long as the session (D8). */
export async function settingsPath($: any): Promise<string | null> {
  const home = await homeOf($)
  return home === '' ? null : `${home}/${SETTINGS_FILE}`
}

/** Why the disk refused a call, as the engine ends its words: `… failed: ENOENT`; null for words of another kind. */
const errnoOf = (error: unknown): string | null => / failed: (E[A-Z0-9]+)$/.exec(String((error as { message?: unknown } | null)?.message))?.[1] ?? null

/** Where a file stands, without its text: 0 for none, null when the disk does not say. */
export async function versionOf($: any, path: string): Promise<number | null> {
  try {
    return (await $.fs.stat(path)).version ?? null
  } catch (error) {
    return errnoOf(error) === 'ENOENT' ? 0 : null
  }
}

/** One look: where the file stands, then its text, so that a write in between is a miss for whoever changes it by that version. */
async function lookAt($: any, path: string): Promise<Kept> {
  const version = await versionOf($, path)
  if (version === 0) return { is: 'none', value: {}, version }
  const text: string | null = await $.fs.read(path).catch(() => null)
  if (text === null) return { is: 'unreadable', value: null, version: null }
  const value = parseKept(text)
  return value === null ? { is: 'unreadable', value, version } : { is: 'there', value, version }
}

/** A file as it stands, looked at again after each of `waits` while it cannot be read (D5). */
export async function readKept($: any, path: string, waits: readonly number[] = READ_WAITS): Promise<Kept> {
  let kept = await lookAt($, path)
  for (const wait of waits) {
    if (kept.is !== 'unreadable') break
    await $.clock.sleep(wait)
    kept = await lookAt($, path)
  }
  return kept
}

/** How a write ended: `refused`, why the disk did not take it, absent when another session was only first; `isCut`, that it left the file changed all the same. */
type Written = { isSet: boolean; refused?: string; isCut?: boolean }

const refusal = (error: unknown): string => errnoOf(error) ?? 'the disk refused'

async function writeAt($: any, path: string, value: Values, version: number): Promise<Written> {
  try {
    const { isSet } = await $.fs.write(path, keptText(value), { ifVersion: version })
    return { isSet }
  } catch (error) {
    return { isSet: false, refused: refusal(error), isCut: (await versionOf($, path)) !== version }
  }
}

/** Writes over a file that cannot be read, once it has stood at `version` for half a second more: a copy of it stays beside, and the owner is told where. */
async function writeOver($: any, path: string, value: Values, version: number): Promise<Written> {
  await $.clock.sleep(BROKEN_MS)
  const kept = await lookAt($, path)
  if (kept.is !== 'unreadable' || kept.version !== version) return { isSet: false }
  const aside = brokenName(path, await $.clock.now(), await $.session.id())
  try {
    await $.fs.copy(path, aside)
  } catch (error) {
    return { isSet: false, refused: refusal(error) }
  }
  const written = await writeAt($, path, value, version)
  if (written.isSet || written.isCut) $.ui.log(asideWords(path, aside))
  else await $.fs.remove(aside).catch(() => undefined)
  return written
}

/**
 * Changes a file with compare-and-set, for every session writes it: `change`
 * answers what is to stand there, or undefined to leave it. Answers what then
 * stands. A disk that refuses is asked again after each of `waits`; then this
 * throws, in words for the owner. A file that cannot be read is written over
 * only for a change that is owed: `instead` answers what it is made from (D5).
 */
export async function changeKept($: any, path: string, change: (value: Values, now: number) => Values | undefined, waits: readonly number[], instead?: () => Values): Promise<Values> {
  // What stood there before a write of this change that the disk cut short: nobody else's is lost with the rest of it.
  let stood: Values | null = null
  let why = 'other sessions keep writing it'
  for (let misses = 0, failures = 0; misses < WRITE_TRIES; ) {
    const { is, version, value: read } = await readKept($, path)
    const value: Values | null = read ?? stood ?? instead?.() ?? null
    if (value === null || version === null) why = 'it cannot be read'
    else {
      const next = change(value, await $.clock.now())
      if (next === undefined) return value
      const written = is === 'unreadable' && stood === null ? await writeOver($, path, next, version) : await writeAt($, path, next, version)
      if (written.isSet) return next
      if (written.isCut) stood = value
      if (written.refused === undefined) {
        misses += 1
        continue
      }
      why = written.refused
    }
    if (failures === waits.length) break
    await $.clock.sleep(waits[failures]!)
    failures += 1
  }
  throw new Error(`${path} could not be written (${why}).`)
}
