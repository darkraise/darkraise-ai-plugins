// The cockpit's own files on the disk (plan 2026-12-22-2340-where-data-lives,
// D1): the one place that reads and changes them. A write is not one step, so a
// reading is patient, and what cannot be read is never taken for nothing (D5).
// Past an import the engine follows `$` into function declarations alone.
import { SETTINGS_FILE, STATE_FOLDER, asideWords, brokenName, keptText, parseKept } from './kept.mjs'
import { folderKey } from './model.mjs'

export type Values = Record<string, unknown>
/** A file as it stands. `version`: what a change goes in by, 0 where nothing is, null where the disk names none; `writtenAt`: when it was last written, null where it does not say. */
export type Kept = Stat & ({ is: 'there' | 'none'; value: Values } | { is: 'unreadable'; value: null })
type Stat = { version: number | null; writtenAt: number | null }
/** Why something is not kept or not known, in words for the owner. */
export class Refused extends Error {}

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

/**
 * The settings of every session; null with no home folder, where they last as
 * long as the session (D8). For a link, as into the owner's dotfiles, the file it
 * leads to: a conditional write follows none, and a link's version is its own.
 * One onto a network drive stays the link: the engine reads through it, and
 * refuses the network's own name.
 */
export async function settingsPath($: any): Promise<string | null> {
  const home = await homeOf($)
  if (home === '') return null
  const path = `${home}/${SETTINGS_FILE}`
  const stat = await $.fs.stat(path, { resolve: true }).catch(() => null)
  const real = stat?.isLink && stat.realPath ? slash(stat.realPath) : path
  return real.startsWith('//') ? path : real
}

/** Why the disk refused a call, as the engine ends its words: `… failed: ENOENT`; null for words of another kind. */
export const errnoOf = (error: unknown): string | null => / failed: (E[A-Z0-9]+)$/.exec(String((error as { message?: unknown } | null)?.message))?.[1] ?? null

async function statOf($: any, path: string): Promise<Stat> {
  try {
    const { version, mtimeMs } = await $.fs.stat(path)
    return { version: version ?? null, writtenAt: mtimeMs ?? null }
  } catch (error) {
    return { version: errnoOf(error) === 'ENOENT' ? 0 : null, writtenAt: null }
  }
}

/** Where a file stands, without its text: 0 for none, null when the disk does not say. */
export async function versionOf($: any, path: string): Promise<number | null> {
  return (await statOf($, path)).version
}

/** Each file as this process last found or left it. */
const found = new Map<string, Kept>()
/** What stood in it when it could last be read, or was written here: that stays once it has gone or broken. */
const stood = new Map<string, Values>()

function remember(path: string, kept: Kept): Kept {
  found.set(path, kept)
  if (kept.is === 'there') stood.set(path, kept.value)
  return kept
}

/** One look: where the file stands, then its text, so that a write in between is a miss for whoever changes it by that version. */
async function lookAt($: any, path: string): Promise<Kept> {
  const last = found.get(path)
  const kept = await (async (): Promise<Kept> => {
    const stat = await statOf($, path)
    if (stat.version === 0) return { is: 'none', value: {}, ...stat }
    const text: string | null = await $.fs.read(path).catch(() => null)
    if (text === null) return { is: 'unreadable', value: null, ...stat, version: null }
    const value = parseKept(text)
    return value === null ? { is: 'unreadable', value, ...stat } : { is: 'there', value, ...stat }
  })()
  // One that a write from here overtook tells of the past.
  return found.get(path) === last ? remember(path, kept) : kept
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

/** The same for whoever asks again and again: read only where the file has changed since, and with no patience for one that could not be read then. */
export async function lookKept($: any, path: string): Promise<Kept> {
  const last = found.get(path)
  if (last !== undefined && last.version !== null && (await versionOf($, path)) === last.version) return last
  return readKept($, path, last?.is === 'unreadable' ? [] : undefined)
}

/** What stood in a file when this process could last read it, or wrote it; null for one that it never could. */
export const lastKept = (path: string): Values | null => stood.get(path) ?? null

/** The folders of a project's data that this process has made ready, by their main checkout. */
const ready = new Set<string>()

/**
 * Has the .gitignore at `path` hide its folder from Git; whether it does. A
 * blank one, as a power cut or a full disk leaves it, hides nothing and counts
 * as none; with any other text it is the owner's.
 */
async function hide($: any, path: string): Promise<boolean> {
  const { version } = await statOf($, path)
  const text: string | null = version === 0 ? '' : await $.fs.read(path).catch(() => null)
  if (version === null || text === null) return false
  return /[^\0\s]/.test(text) || $.fs.write(path, '*\n', { ifVersion: version }).then((one: any) => one.isSet, () => false)
}

/**
 * Makes the folder of a project's data ready for a write: no link stands on the
 * way to it (D7a), for a repository can ship one, and Git sees nothing of what
 * is in it (D2). Made ready anew once it was taken away, as `git clean -fdx`
 * takes the whole folder.
 */
export async function readyState($: any, main: string): Promise<void> {
  const state = `${main}/${STATE_FOLDER}`
  const ignore = `${state}/.gitignore`
  if (ready.has(main) && (await $.fs.exists(ignore).catch(() => false))) return
  for (const folder of [state, `${state}/runs`]) {
    const real = await $.fs.stat(folder, { resolve: true }).then(
      (one: any) => one.realPath,
      (error: unknown) => (errnoOf(error) === 'ENOENT' ? folder : undefined),
    )
    if (typeof real !== 'string') throw new Refused(`${folder} cannot be looked at.`)
    if (folderKey(slash(real)) !== folderKey(folder)) throw new Refused(`${folder} is a link, and the cockpit keeps nothing behind one.`)
  }
  if (await hide($, ignore)) ready.add(main)
}

/** How a write ended: `refused`, why the disk did not take it, absent when another session was only first; `isCut`, that it left the file changed all the same. */
type Written = { isSet: boolean; refused?: string; isCut?: boolean }

const refusal = (error: unknown): string => errnoOf(error) ?? 'the disk refused'

async function writeAt($: any, path: string, value: Values, version: number): Promise<Written> {
  try {
    const { isSet, version: now } = await $.fs.write(path, keptText(value), { ifVersion: version })
    if (isSet) remember(path, { is: 'there', value, version: now, writtenAt: await $.clock.now() })
    return { isSet }
  } catch (error) {
    return { isSet: false, refused: refusal(error), isCut: (await versionOf($, path)) !== version }
  }
}

/** Puts `value` into a file whatever stands there, or, with version 0, only where nothing does; whether the disk took it. */
export async function putKept($: any, path: string, value: Values, version?: number): Promise<boolean> {
  const at = version ?? (await versionOf($, path))
  return at !== null && (await writeAt($, path, value, at)).isSet
}

/** Writes over a file that cannot be read, once it has stood at `version` for half a second more: a copy of it stays beside, and the owner is told where. */
export async function writeOver($: any, path: string, value: Values, version: number): Promise<Written> {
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
 * stands, and whether this change made it so. A disk that refuses is asked again
 * after each of `waits`; then this throws, in words for the owner. A file that
 * cannot be read is written over only for a change that is owed: `instead`
 * answers what it is made from (D5).
 */
export async function changeKept($: any, path: string, change: (value: Values, now: number) => Values | undefined, waits: readonly number[], instead?: () => Values): Promise<{ value: Values; isChanged: boolean }> {
  // What stood there before a write of this change that the disk cut short: nobody else's is lost with the rest of it.
  let stood: Values | null = null
  let why = 'other sessions keep writing it'
  for (let misses = 0, failures = 0; misses < WRITE_TRIES; ) {
    const { is, version, value: read } = await readKept($, path)
    const value: Values | null = read ?? stood ?? instead?.() ?? null
    if (value === null || version === null) why = 'it cannot be read'
    else {
      const next = change(value, await $.clock.now())
      if (next === undefined) return { value, isChanged: false }
      const written = is === 'unreadable' && stood === null ? await writeOver($, path, next, version) : await writeAt($, path, next, version)
      if (written.isSet) return { value: next, isChanged: true }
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
  throw new Refused(`${path} could not be written (${why}).`)
}
