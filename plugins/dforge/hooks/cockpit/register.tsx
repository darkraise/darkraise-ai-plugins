import { atom, read, update } from 'claude-code'
import type { Register, TurnUsage } from 'claude-code'

import type { CockpitContext, CockpitEngine, CockpitHandoff, CockpitOptions, CockpitRemote, CockpitRepo, CockpitShown, CockpitSnapshot, CockpitTokens, CockpitUsage, CockpitView } from '../../types'
import { accountFrom, modelName } from './account.mjs'
import type { Account } from './account.mjs'
import { kTokens } from './meter.mjs'
import { paint, paletteFor } from './palette.mjs'
import { PLANS_FOLDER, findReport, isFinished, isInFlight, isPlan, parseHandoff, parsePlan, parseReport, planOrder } from './model.mjs'
import type { PlanEntry } from './model.mjs'
import { repoFrom } from './repo.mjs'
import { BUDGET, CARDS, DEFAULT_OPTIONS, ESCAPE_FOCUS, OPEN_AT_START, effectiveBudget, escapeStep, optionsFrom, stepBudget } from './settings.mjs'
import type { CardKey } from './settings.mjs'
import { NARROW, TITLES, accountCard, contextCard, dueLines, noPlansCard, plansCard, repoCard, switcherText, windowLabel, withoutControls, wrap } from './view.mjs'

// The cockpit: a read-only pane over the account, the context, the plan in
// hand, its verification report and the repository. It reads files and asks the
// engine; it writes no file and runs no process.

type Run = { text: string; color?: string; bold?: boolean; dim?: boolean }
type Card = { key: string; title: string; icon: string; color: string; headline: Run[]; rows: Run[][] }

const PANE = 'dforge-cockpit'
const COMMAND = 'dforge:cockpit'
const COLUMNS = 56
const POLL_MS = 1000
const REPO_MS = 5000
const MINUTE_MS = 60_000
const OLD_FOLDER = 'docs/plans'
// The desktop's card fill, a faint gray that lifts a card off the pane.
const FILL = '#8080800f'
const ACCENT = 'magenta'

const viewAtom = atom({ plugin: 'dforge', key: 'view' } as const, 'cards' as CockpitView)
const planAtom = atom({ plugin: 'dforge', key: 'plan' } as const, null as string | null)
// Bump a tag when its value's fields change: a reload keeps the old value.
const snapshotAtom = atom({ plugin: 'dforge', key: 'snapshot' } as const, null as CockpitSnapshot | null, { shape: 'snapshot-3' })
const optionsAtom = atom({ plugin: 'dforge', key: 'options' } as const, { ...DEFAULT_OPTIONS } as CockpitOptions, { shape: 'options-2' })
const contextAtom = atom({ plugin: 'dforge', key: 'context' } as const, null as CockpitContext | null)
const usageAtom = atom({ plugin: 'dforge', key: 'usage' } as const, { limits: [], hasReply: false } as CockpitUsage)
// What the session's requests took in and put out, kept with the transcript as the handoff state is.
const tokensAtom = atom({ plugin: 'dforge', key: 'tokens' } as const, { input: 0, cached: 0, output: 0 } as CockpitTokens)
const accountAtom = atom({ plugin: 'dforge', key: 'account' } as const, null as Account | null)
const engineAtom = atom({ plugin: 'dforge', key: 'engine' } as const, null as CockpitEngine | null)
const remoteAtom = atom({ plugin: 'dforge', key: 'remote' } as const, { clients: [], setting: null } as CockpitRemote)
// The theme `/config` names, for the palette.
const themeAtom = atom({ plugin: 'dforge', key: 'theme' } as const, null as string | null)
const repoAtom = atom({ plugin: 'dforge', key: 'repo' } as const, null as CockpitRepo | null)
// The time the limit rows are drawn at, moved on each minute (UX-9).
const minuteAtom = atom({ plugin: 'dforge', key: 'minute' } as const, 0)
// What the model was told of the budget (UX-10). Every write keeps it with the
// transcript, so a resume brings it back and /clear starts without it.
const handoffAtom = atom({ plugin: 'dforge', key: 'handoff' } as const, { told: false, noted: null } as CockpitHandoff)

let timer: { cancel: () => void } | null = null
let sessionId = ''
// Whether the pane was placed at the last tick: a pane placed late is read as on open.
let wasPlaced = false
let root = ''
// The session's root that `root` was found from: /cd and a worktree move it.
let rootStart = ''
// The budget presses, one after another, so overlapping ones each count.
let budgetPress: Promise<void> = Promise.resolve()
// What the folder looked like at the last reading, so an unchanged one is not reread.
let signature = ''
let lastRepoAt = 0
// How long the last repository read took: a slow one is repeated less often (P2).
let lastRepoMs = 0
let lastMinute = -1
// The repository read in flight: one at a time, a second caller waits for it.
let repoRead: Promise<void> | null = null
// Each file's text by path, kept while its mtime holds.
const texts = new Map<string, { mtimeMs: number; text: string }>()

const slash = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')
// An atom is written only when its value changed, so an unchanged reading draws nothing.
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

async function loadOptions($: any): Promise<CockpitOptions> {
  const stored: Record<string, unknown> = {}
  for (const key of ['hidden', 'limits', 'openAtStart', 'collapsed', 'budget']) stored[key] = await $.store.get(key)
  const options = optionsFrom(stored) as CockpitOptions
  await update($, optionsAtom, () => options)
  return options
}

async function storedMap($: any, key: string): Promise<Record<string, string>> {
  const value = await $.store.get(key)
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, string>) : {}
}

// The repository root: the nearest folder at or above the session's root that
// holds .git, else the session's root.
async function findRoot($: any, start: string): Promise<string> {
  for (let dir = start; ; ) {
    if (await $.fs.exists(`${dir}/.git`).catch(() => false)) return dir
    const parent = dir.replace(/\/[^/]*$/, '')
    if (parent === dir || parent === '' || /^[A-Za-z]:$/.test(dir)) return start
    dir = parent
  }
}

/** The repository root now. When the session moved to another, the old one's readings are dropped. */
async function currentRoot($: any): Promise<string> {
  const start = slash(await $.session.root())
  if (root !== '' && start === rootStart) return root
  const found = await findRoot($, start)
  const left = root
  root = found
  rootStart = start
  if (left !== '' && left !== found) {
    signature = ''
    lastRepoAt = 0
    texts.clear()
    await update($, snapshotAtom, () => null)
    await update($, repoAtom, () => null)
  }
  return root
}

async function textOf($: any, path: string, mtimeMs: number): Promise<string> {
  const kept = texts.get(path)
  if (kept !== undefined && kept.mtimeMs === mtimeMs) return kept.text
  const text = await $.fs.read(path)
  texts.set(path, { mtimeMs, text })
  return text
}

type Listing = { folder: string; files: { name: string; mtimeMs: number }[] }

async function listFolder($: any, at: string, folder: string): Promise<Listing> {
  const entries = await $.fs.list(`${at}/${folder}`)
  const files = entries.filter((one: any) => one.kind === 'file').map((one: any) => ({ name: one.name, mtimeMs: one.mtimeMs }))
  return { folder: `${at}/${folder}`, files }
}

async function plansIn($: any, listing: Listing): Promise<{ names: string[]; heads: Record<string, string>; failed: Set<string> }> {
  const heads: Record<string, string> = {}
  const failed = new Set<string>()
  for (const file of listing.files.filter(one => one.name.endsWith('.md'))) {
    heads[file.name] = await textOf($, `${listing.folder}/${file.name}`, file.mtimeMs).catch(() => {
      failed.add(file.name)
      return ''
    })
  }
  return { names: Object.keys(heads).filter(name => isPlan(name, heads[name] ?? '')), heads, failed }
}

// The plans left in dforge 6.0's folder, which dforge no longer reads (C11).
async function countOldPlans($: any, at: string): Promise<number> {
  try {
    return (await plansIn($, await listFolder($, at, OLD_FOLDER))).names.length
  } catch {
    return 0
  }
}

const EMPTY = (oldPlans: number): CockpitSnapshot => ({ plans: [], finished: [], shown: null, oldPlans, isStale: false })

/** Reads the plans folder, docs/dforge/plans under the repository root, and the shown plan's files. */
async function readFiles($: any, isForced = false): Promise<void> {
  const at = await currentRoot($)
  // A reading of a root the session has left since is dropped.
  const keep = async (value: CockpitSnapshot) => {
    if (root === at && !same(await read($, snapshotAtom), value)) await update($, snapshotAtom, () => value)
  }
  const before = await read($, snapshotAtom)
  let listing: Listing
  try {
    listing = await listFolder($, at, PLANS_FOLDER)
  } catch {
    // A folder that held the shown plan and can no longer be read keeps its last reading.
    if (before?.shown) {
      await keep({ ...before, isStale: true, shown: { ...before.shown, error: 'not found' } })
      return
    }
    signature = ''
    await keep(EMPTY(await countOldPlans($, at)))
    return
  }
  // The listing is compared before any text is looked at: most ticks end here.
  const sign = JSON.stringify(listing.files)
  const chosen = await read($, planAtom)
  if (!isForced && sign === signature && before !== null && !before.isStale && before.shown?.path === (chosen ?? before.shown?.path)) return
  const { names, heads, failed } = await plansIn($, listing)
  // A file that could not be read is tried again at the next tick.
  signature = failed.size > 0 ? '' : sign

  const byName = new Map(listing.files.map(one => [one.name, one]))
  const entries: PlanEntry[] = names.map(name => {
    const note = byName.get(name.replace(/\.md$/, '.handoff.md'))
    const reportName = findReport(name, [...byName.keys()], heads)
    const report = reportName === null ? null : { finished: isFinished(parseReport(heads[reportName] ?? '')) }
    return { path: `${PLANS_FOLDER}/${name}`, mtimeMs: byName.get(name)!.mtimeMs, ...(note ? { noteMtimeMs: note.mtimeMs } : {}), report }
  })
  const plans = planOrder(entries)
  // The shown plan, listed but no longer readable, keeps its place: it is drawn stale (C6).
  const lost = before?.shown?.path
  if (lost !== undefined && failed.has(lost.split('/').pop()!) && !plans.includes(lost)) {
    plans.splice(Math.min(Math.max(0, before!.plans.indexOf(lost)), plans.length), 0, lost)
  }
  const finished = entries.filter(one => one.report?.finished).map(one => one.path)
  const started = (await storedMap($, 'plans'))[at]
  const path = [chosen, started].find(one => one && plans.includes(one)) ?? plans[0]
  if (path === undefined) {
    await keep(EMPTY(await countOldPlans($, at)))
    return
  }
  const name = path.split('/').pop()!
  const folderPath = listing.folder
  const last = before?.shown?.path === path ? before.shown : null
  let shown: CockpitShown

  try {
    const plan = parsePlan(await textOf($, `${folderPath}/${name}`, byName.get(name)!.mtimeMs))
    const noteName = name.replace(/\.md$/, '.handoff.md')
    // A note that cannot be read again keeps its last reading, stale.
    const noteText = byName.has(noteName) ? await textOf($, `${folderPath}/${noteName}`, byName.get(noteName)!.mtimeMs).catch(() => null) : ''
    const note = noteText === null ? (last?.note ?? null) : parseHandoff(noteText)
    const reportName = findReport(name, [...byName.keys()], heads)
    let report = null
    if (reportName !== null) {
      report = await textOf($, `${folderPath}/${reportName}`, byName.get(reportName)!.mtimeMs).then(parseReport, () => ({ error: 'could not read' }))
    }
    shown = { path, plan, error: null, note, ...(noteText === null ? { isNoteStale: true } : {}), report, reportPath: reportName === null ? null : `${PLANS_FOLDER}/${reportName}` }
  } catch {
    shown = { path, plan: last?.plan ?? null, error: 'unreadable', note: last?.note ?? null, report: last?.report ?? null, reportPath: last?.reportPath ?? null }
  }

  await keep({ plans, finished, shown, oldPlans: 0, isStale: shown.error !== null || shown.isNoteStale === true })
}

async function readContext($: any, withBreakdown = false): Promise<void> {
  const before = await read($, contextAtom)
  let figures: any
  try {
    figures = await $.session.usage()
  } catch (error) {
    if (before !== null && !before.isStale) await update($, contextAtom, () => ({ ...before, isStale: true }))
    throw error
  }
  let compactAt = before?.compactAt ?? null
  if (withBreakdown) {
    try {
      const detail = (await $.session.usage({ breakdown: 'summary' })).context.breakdown
      if (detail !== undefined) compactAt = detail.isAutoCompactEnabled ? (detail.autoCompactThreshold ?? null) : null
    } catch {
      // No breakdown on this host: the meter shows the budget alone.
    }
  }
  const context: CockpitContext = { ...(typeof figures.context.tokens === 'number' ? { tokens: figures.context.tokens } : {}), window: figures.context.window, compactAt }
  if (!same(before, context)) await update($, contextAtom, () => context)
  const limits = (figures.rateLimits ?? []).map((one: any) => {
    const resetsAt = typeof one.resetsAt === 'string' ? Date.parse(one.resetsAt) : NaN
    return { kind: one.kind, percent: one.percentUsed, resetsAt: Number.isFinite(resetsAt) ? resetsAt : null }
  })
  const usage = await read($, usageAtom)
  const next: CockpitUsage = { limits, hasReply: usage.hasReply || limits.length > 0 }
  if (!same(usage, next)) await update($, usageAtom, () => next)
}

// The account file of CLAUDE_CONFIG_DIR, else of home: once a session.
async function readAccount($: any): Promise<void> {
  const home = slash(String((await $.env.get('HOME')) || (await $.env.get('USERPROFILE')) || ''))
  const configDir = String((await $.env.get('CLAUDE_CONFIG_DIR')) || '')
  const before = await read($, accountAtom)
  let file: unknown = null
  try {
    file = JSON.parse(await $.fs.read(`${slash(configDir) || home}/.claude.json`))
  } catch {
    // Never read: the card is gray, with no limit rows (C7). Read before: that reading stays, stale.
  }
  const value = file === null && before?.isRead ? { ...before, isStale: true } : accountFrom(file, configDir, home)
  if (!same(await read($, accountAtom), value)) await update($, accountAtom, () => value)
}

// The session's model, and the effort the last step sent while that model
// holds, else the effort setting.
async function readEngine($: any): Promise<void> {
  let model: string | null = null
  let effort: string | null = null
  try {
    model = (await $.session.model()) || null
  } catch {
    // The first request names it.
  }
  try {
    const level = ((await $.settings.read()) as { effortLevel?: unknown }).effortLevel
    effort = typeof level === 'string' ? level : null
  } catch {
    // The first request names it.
  }
  const before = await read($, engineAtom)
  const isHeld = before?.model != null && (model === null || modelName(model) === modelName(before.model))
  const value = isHeld ? { model: before.model, effort: before.effort ?? effort } : { model, effort }
  if (!same(await read($, engineAtom), value)) await update($, engineAtom, () => value)
}

// The /config rows "Enable Remote Control for all sessions" and "Theme".
async function readRemote($: any): Promise<void> {
  try {
    const rows = await $.config.list()
    const row = rows.find((one: any) => one.key === 'remoteControl')
    const theme = rows.find((one: any) => one.key === 'theme')?.value
    const named = typeof theme === 'string' ? theme : null
    if ((await read($, themeAtom)) !== named) await update($, themeAtom, () => named)
    const remote = await read($, remoteAtom)
    const value = { ...remote, setting: row === undefined ? null : String(row.value) }
    if (!same(await read($, remoteAtom), value)) await update($, remoteAtom, () => value)
  } catch {
    // Attach and detach still keep the clients.
  }
}

const isUnknown = (answer: any) => answer !== null && typeof answer === 'object' && typeof answer.unknown === 'string'

// The repository as the engine reads it: no process. A failed read keeps the last reading, stale.
function readRepo($: any): Promise<void> {
  if (repoRead !== null) return repoRead
  let startedAt = 0
  repoRead = (async () => {
    startedAt = lastRepoAt = await $.clock.now()
    const at = await currentRoot($)
    // An answer about a root the session has left since is dropped.
    const keep = async (value: CockpitRepo) => {
      if (root === at && !same(await read($, repoAtom), value)) await update($, repoAtom, () => value)
    }
    const before = await read($, repoAtom)
    let session = null
    try {
      session = await $.session.repo()
    } catch {
      // The name falls back to the origin or the root folder.
    }
    try {
      const detect = await $.vcs.detect({ path: at })
      const status = detect === null || isUnknown(detect) ? detect : await $.vcs.status({ path: at })
      await keep({ ...repoFrom(session, detect, status), failed: false })
    } catch {
      const kept = before !== null && before.state === null && before.repo !== null
      await keep(kept ? { ...before, failed: true } : { ...repoFrom(session, undefined, undefined), failed: false })
    }
  })().finally(async () => {
    repoRead = null
    lastRepoMs = (await $.clock.now()) - startedAt
  })
  return repoRead
}

async function redrawMinute($: any): Promise<void> {
  const now = await $.clock.now()
  lastMinute = Math.floor(now / MINUTE_MS)
  const value = now
  if (!same(await read($, minuteAtom), value)) await update($, minuteAtom, () => value)
}

// ---- UX-10: the budget reaches the model, decided at main-loop steps ----

/** The kept state as read back: the transcript file can be edited, so each field is checked. */
function handoffFrom(value: unknown): CockpitHandoff {
  const kept = (value ?? {}) as Partial<CockpitHandoff>
  const noted = kept.noted
  return { told: kept.told === true, noted: typeof noted === 'number' && optionsFrom({ budget: noted }).budget === noted ? noted : null }
}

function budgetNote(effective: number, window: number): string {
  if (effective === BUDGET.half) return 'dforge: the handoff budget is back to half the window.'
  return `dforge: the handoff budget is ${effective}% of the context window (${kTokens((effective * window) / 100)}); hand off at a phase end past it.`
}

function budgetReminder(tokens: number, line: number, titles: string[]): string {
  const plan = titles.length === 1 ? titles[0] : titles.length === 2 ? `${titles[0]} or ${titles[1]}` : `one of ${titles.length} plans in flight`
  return `dforge: the context is past the handoff budget (${kTokens(tokens)} of ${kTokens(line)}). If you are building or verifying ${plan}, finish the phase in hand (or the Verify step), commit it, run dforge:handoff and stop.`
}

/** The titles of the plans in flight, in the switcher's order: approved, no report, a phase done or a note. */
async function plansInFlight($: any): Promise<string[]> {
  let listing: Listing
  try {
    listing = await listFolder($, await currentRoot($), PLANS_FOLDER)
  } catch {
    return []
  }
  const { names, heads } = await plansIn($, listing)
  const byName = new Map(listing.files.map(one => [one.name, one]))
  const titles = new Map<string, string>()
  const entries: PlanEntry[] = []
  for (const name of names) {
    const note = byName.get(name.replace(/\.md$/, '.handoff.md'))
    const reportName = findReport(name, [...byName.keys()], heads)
    const plan = parsePlan(heads[name] ?? '')
    if (!isInFlight(plan, reportName === null ? null : parseReport(heads[reportName] ?? ''), note !== undefined)) continue
    const path = `${PLANS_FOLDER}/${name}`
    titles.set(path, String(withoutControls(plan.title)))
    entries.push({ path, mtimeMs: byName.get(name)!.mtimeMs, ...(note ? { noteMtimeMs: note.mtimeMs } : {}), report: null })
  }
  return planOrder(entries).map(path => titles.get(path)!)
}

/** Appends one row for the model; false when the session refused it. */
async function tell($: any, text: string): Promise<boolean> {
  try {
    const answer = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })
    return !(answer !== null && typeof answer === 'object' && 'deny' in answer)
  } catch {
    return false
  }
}

/**
 * At a main-loop step, placed or not: one usage call and one store read. The
 * note says a budget that differs from the last one noted (none counts as
 * half); the reminder is a latch, told once above the budget while a plan is
 * in flight, re-armed at or under it. A refused append is tried again.
 */
async function decideAtStep($: any): Promise<void> {
  const budget = optionsFrom({ budget: await $.store.get('budget') }).budget
  if ((await read($, optionsAtom)).budget !== budget) await update($, optionsAtom, now => ({ ...now, budget }))
  await readContext($)
  const context = await read($, contextAtom)
  if (context === null) return
  const effective = effectiveBudget(budget, compactPct(context))
  const before = handoffFrom(await read($, handoffAtom))
  let { told, noted } = before
  if (effective !== (noted ?? BUDGET.half) && (await tell($, budgetNote(effective, context.window)))) noted = effective
  if (typeof context.tokens === 'number') {
    const line = (effective * context.window) / 100
    if (context.tokens <= line) {
      told = false
    } else if (!told) {
      const titles = await plansInFlight($)
      if (titles.length > 0 && (await tell($, budgetReminder(context.tokens, line, titles)))) told = true
    }
  }
  if (told !== before.told || noted !== before.noted) await update($, handoffAtom, () => ({ told, noted }), { lasts: 'transcript' })
}

/** The kept counts as read back: the transcript file can be edited, so each is checked. */
function tokensFrom(value: unknown): CockpitTokens {
  const kept = (value ?? {}) as Partial<CockpitTokens>
  const count = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0)
  return { input: count(kept.input), cached: count(kept.cached), output: count(kept.output) }
}

/** Adds one request's tokens, the main loop's or a subagent's: cached and cache-written input count as input. */
async function countTokens($: any, usage: TurnUsage): Promise<void> {
  const input = usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens
  await update(
    $,
    tokensAtom,
    kept => {
      const now = tokensFrom(kept)
      return { input: now.input + input, cached: now.cached + usage.cache_read_input_tokens, output: now.output + usage.output_tokens }
    },
    { lasts: 'transcript' },
  )
}

/** A main-loop step: the model and effort its request goes out with, then the budget (UX-10). */
async function stepped($: any, e: { model: string; effort?: unknown }): Promise<void> {
  const value = { model: e.model, effort: typeof e.effort === 'string' ? e.effort : null }
  if (!same(await read($, engineAtom), value)) await update($, engineAtom, () => value)
  await decideAtStep($)
}

/** A compaction that stands makes the model forget the note: it is said again when not half. */
async function forgetNote($: any): Promise<void> {
  const before = handoffFrom(await read($, handoffAtom))
  if (before.noted !== null) await update($, handoffAtom, () => ({ ...before, noted: null }), { lasts: 'transcript' })
}

/** Every reading at once: on open, on a session switch, and on Refresh. */
async function readAll($: any): Promise<void> {
  const reading = [readFiles($, true), readContext($, true), readAccount($), readEngine($), readRemote($), readRepo($), redrawMinute($)]
  await Promise.all(reading.map(one => one.catch(() => undefined)))
}

/** Work a hook starts and does not wait for: the session goes on, the reading follows (D7). */
function later($: any, work: () => Promise<unknown>): void {
  $.clock.after(0, () => void work().catch(() => undefined))
}

async function isPlaced($: any): Promise<boolean> {
  return (await $.ui.panes()).some((pane: any) => pane.id === PANE && pane.isPlaced)
}

// A session switch (/clear, /resume) empties the mod's state without a
// session.start: everything is read again when the session id changes.
async function checkSession($: any): Promise<boolean> {
  const id = await $.session.id()
  if (id === sessionId) return false
  sessionId = id
  signature = ''
  root = ''
  rootStart = ''
  lastRepoAt = 0
  texts.clear()
  await loadOptions($)
  return true
}

async function tick($: any): Promise<void> {
  if (!(await isPlaced($))) {
    wasPlaced = false
    return
  }
  // A new session, or a pane that was waiting and is now placed, is read in full.
  const isFresh = (await checkSession($)) || !wasPlaced
  wasPlaced = true
  if (isFresh) return readAll($)
  await readFiles($).catch(() => undefined)
  const now = await $.clock.now()
  if (now - lastRepoAt >= Math.max(REPO_MS, 20 * lastRepoMs)) await readRepo($).catch(() => undefined)
  if (Math.floor(now / MINUTE_MS) !== lastMinute) await redrawMinute($)
}

// What each card draws from, to name the cards a Refresh changed.
async function readings($: any): Promise<Record<CardKey, string>> {
  const snapshot = await read($, snapshotAtom)
  return {
    account: JSON.stringify([await read($, accountAtom), await read($, engineAtom), await read($, remoteAtom), await read($, usageAtom)]),
    context: JSON.stringify(await read($, contextAtom)),
    plans: JSON.stringify([snapshot?.plans, snapshot?.oldPlans, snapshot?.isStale, snapshot?.shown]),
    repo: JSON.stringify(await read($, repoAtom)),
  }
}

async function refreshNow($: any): Promise<string> {
  await $.ui.toast('Rereading…')
  const before = await readings($)
  await readAll($)
  const after = await readings($)
  const changed = CARDS.filter(key => before[key] !== after[key]).map(key => TITLES[key])
  return changed.length === 0 ? 'Reread: no change' : `Reread: ${changed.join(', ')} changed`
}

async function openPane($: any, isAsked: boolean): Promise<{ isPlaced: boolean; reason?: string }> {
  const opened = await $.ui.open({ id: PANE, title: 'dforge', columns: COLUMNS, ...(isAsked ? { focus: true } : {}) })
  if (opened.isPlaced) {
    wasPlaced = true
    await checkSession($)
    later($, () => readAll($))
  }
  return opened
}

async function step($: any, by: 1 | -1): Promise<void> {
  const snapshot = await read($, snapshotAtom)
  if (!snapshot || snapshot.plans.length < 2) return
  const at = Math.max(0, snapshot.plans.indexOf(snapshot.shown?.path ?? ''))
  const next = snapshot.plans[(at + by + snapshot.plans.length) % snapshot.plans.length]
  await update($, planAtom, () => next)
  await $.store.set('plans', { ...(await storedMap($, 'plans')), [root]: next })
  await readFiles($, true)
}

async function toggleCollapsed($: any, key: CardKey): Promise<void> {
  const options = await read($, optionsAtom)
  const collapsed = options.collapsed.includes(key) ? options.collapsed.filter(one => one !== key) : CARDS.filter(one => one === key || options.collapsed.includes(one))
  await setOption($, 'collapsed', collapsed)
}

// Reset deletes the new keys and the old ones (D8).
const OPTION_KEYS = ['hidden', 'limits', 'openAtStart', 'collapsed', 'budget', 'cards', 'folders'] as const
const OPEN_LABELS: Record<string, string> = { never: 'Never', 'with-plan': 'With a plan', always: 'Always' }
const RESET_QUESTION = 'Reset every option to the defaults? The handoff budget goes back to 50%.'

async function setOption<K extends keyof CockpitOptions>($: any, key: K, value: CockpitOptions[K]): Promise<void> {
  await $.store.set(key, value)
  await update($, optionsAtom, now => ({ ...now, [key]: value }))
}

async function showView($: any, view: CockpitView): Promise<void> {
  await update($, viewAtom, () => view)
}

const focus = ($: any, key: string) => $.ui.focus({ requestId: PANE, key }).catch(() => undefined)

// Back to the cards, the focus on the button that left them (UX-4).
async function backToCards($: any): Promise<void> {
  await showView($, 'cards')
  await focus($, 'pane-settings')
}

async function toggleCardShown($: any, key: CardKey): Promise<void> {
  const { hidden } = await read($, optionsAtom)
  const next = hidden.includes(key) ? hidden.filter(one => one !== key) : CARDS.filter(one => one === key || hidden.includes(one))
  if (next.length === CARDS.length) {
    await $.ui.toast('Keep one card shown')
    return
  }
  await setOption($, 'hidden', next)
}

// The budget steps by 5%; at an end it stays and a toast says why. The focus stays on the button (UX-7).
function stepBudgetBy($: any, by: number, key: string): Promise<void> {
  const press = async () => {
    const next = stepBudget((await read($, optionsAtom)).budget, by)
    if ('refused' in next) await $.ui.toast(next.refused)
    else await setOption($, 'budget', next.budget)
    await focus($, key)
  }
  budgetPress = budgetPress.then(press, press)
  return budgetPress
}

async function resetOptions($: any): Promise<void> {
  for (const key of OPTION_KEYS) await $.store.delete(key)
  await update($, optionsAtom, () => ({ ...DEFAULT_OPTIONS, hidden: [], collapsed: [] }))
  await showView($, 'settings')
  await focus($, 'options-reset')
}

/** The compaction point in percent of the window, when known. */
function compactPct(context: CockpitContext | null): number | null {
  return context !== null && typeof context.compactAt === 'number' && context.compactAt < context.window ? Math.round((context.compactAt / context.window) * 100) : null
}

function drawRuns(table: any, key: string, runs: Run[]) {
  const { Text } = table
  return runs.map((one, index) => (
    <Text key={`${key}-${index}`} color={paint(table.palette, one.color)} bold={one.bold} dimColor={one.dim}>
      {one.text}
    </Text>
  ))
}

// A filled chip: dark text on a colour, for a title.
function drawChip(table: any, color: string, text: string) {
  const { Text } = table
  return (
    <Text color={table.palette.ink} backgroundColor={paint(table.palette, color)} bold>
      {` ${text} `}
    </Text>
  )
}

// A rounded frame in the card's colour: its title button and headline on the
// first row, its rows below, each already cut to the frame by the view.
function drawCard(table: any, card: Card, isCollapsed: boolean, onToggle: () => unknown) {
  const { Box, Button, Text } = table
  const label = `${isCollapsed ? '▸' : '▾'} ${card.title}`
  return (
    <Box key={card.key} flexDirection="column" borderStyle="round" borderColor={paint(table.palette, card.color)} backgroundColor={table.isDesktop ? FILL : undefined} paddingX={1}>
      <Box key={`${card.key}-head`} flexDirection="row" justifyContent="space-between">
        <Button key={`${card.key}-title`} label={label} plain hover={{ bold: true }} onPress={onToggle}>
          <Text color={paint(table.palette, card.color)}>{isCollapsed ? '▸ ' : '▾ '}</Text>
          {drawChip(table, card.color, `${card.icon} ${card.title}`)}
        </Button>
        <Box key={`${card.key}-headline`}>
          <Text wrap="truncate-end">{drawRuns(table, `${card.key}-headline`, card.headline)}</Text>
        </Box>
      </Box>
      {!isCollapsed &&
        card.rows.map((row, index) => (
          <Box key={`${card.key}-row-${index}`}>
            <Text wrap="truncate-end">{drawRuns(table, `${card.key}-row-${index}`, row)}</Text>
          </Box>
        ))}
    </Box>
  )
}

// The settings view (T1–T4): the cockpit's own options, each stored at once.
// Every row is one Box keyed settings-row-<n>, in the order the mockups draw.
async function drawSettings($: any, table: any, columns: number) {
  const { Box, Button, Text } = table
  const isNarrow = columns < NARROW
  const options = await read($, optionsAtom)
  const rows: unknown[] = []
  const row = (children: unknown, props: Record<string, unknown> = {}) => {
    rows.push(
      <Box key={`settings-row-${rows.length}`} flexDirection="row" {...props}>
        {children}
      </Box>,
    )
  }
  const blank = () => row(<Text> </Text>)
  row([
    <Box key="settings-title" flexGrow={1}>
      {drawChip(table, ACCENT, 'dforge · settings')}
    </Box>,
    <Button key="settings-back" label="Back" hotkey="b" plain onPress={() => backToCards($)} />,
  ])

  if ((await read($, viewAtom)) === 'reset') {
    for (const text of wrap(RESET_QUESTION, columns)) row(<Text>{text}</Text>)
    row(
      [
        <Button key="reset-confirm" label="Reset options" onPress={() => resetOptions($)}>
          <Text color={table.palette.red} bold>
            Reset options
          </Text>
        </Button>,
        <Button
          key="reset-keep"
          label="Keep them"
          hotkey="k"
          onPress={async () => {
            await showView($, 'settings')
            await focus($, 'options-reset')
          }}
        />,
      ],
      { columnGap: 2 },
    )
    return <Box flexDirection="column">{rows}</Box>
  }

  const indent = isNarrow ? 2 : 15
  const heading = (key: string, text: string) => (
    <Box key={key} width={isNarrow ? undefined : indent}>
      <Text color={table.palette.cyan} bold>
        {text}
      </Text>
    </Box>
  )
  const toggle = (key: string, isOn: boolean, text: string, onPress: () => unknown) => (
    <Button key={key} label={`${isOn ? '✓' : '·'} ${text}`} plain onPress={onPress}>
      <Text color={isOn ? table.palette.green : undefined} bold={isOn} dimColor={!isOn}>
        {isOn ? '✓ ' : '· '}
      </Text>
      <Text dimColor={!isOn}>{text}</Text>
    </Button>
  )
  const [on, off] = table.isDesktop ? ['◉', '○'] : ['(•)', '( )']
  const radios = OPEN_AT_START.map(value => {
    const isOn = options.openAtStart === value
    return (
      <Button key={`open-${value}`} label={`${isOn ? on : off} ${OPEN_LABELS[value]}`} plain onPress={() => setOption($, 'openAtStart', value)}>
        <Text color={isOn ? paint(table.palette, ACCENT) : undefined} bold={isOn} dimColor={!isOn}>{`${isOn ? on : off} `}</Text>
        <Text>{OPEN_LABELS[value]}</Text>
      </Button>
    )
  })
  const limits = toggle('option-limits', options.limits, 'shown in Account', () => setOption($, 'limits', !options.limits))
  const budget = [
    <Button key="budget-lower" label="lower" hotkey="-" onPress={() => stepBudgetBy($, -BUDGET.step, 'budget-lower')} />,
    <Box key="budget-value">
      <Text color={table.palette.yellow} bold>{` ${options.budget}% `}</Text>
    </Box>,
    <Button key="budget-raise" label="raise" hotkey="+" onPress={() => stepBudgetBy($, BUDGET.step, 'budget-raise')} />,
  ]
  // The budget in tokens on this session's window, the compaction point, and the hold under it (UX-7).
  const context = await read($, contextAtom)
  const compact = compactPct(context)
  const effective = effectiveBudget(options.budget, compact)
  const tail =
    context === null
      ? null
      : [`${kTokens((effective * context.window) / 100)} of ${windowLabel(context.window)}`, compact === null ? '' : `compaction ${compact}%`, effective === options.budget ? '' : `held at ${effective}%`]
          .filter(Boolean)
          .join(' · ')
  const tailRow = () => {
    if (tail !== null) {
      row(
        <Box key="budget-tokens">
          <Text dimColor>{tail}</Text>
        </Box>,
        { paddingLeft: indent },
      )
    }
  }

  blank()
  row(
    <Text color={table.palette.cyan} bold>
      Cards shown
    </Text>,
  )
  const perRow = isNarrow ? 2 : 3
  for (let i = 0; i < CARDS.length; i += perRow) {
    row(
      CARDS.slice(i, i + perRow).map(key => (
        <Box key={`card-${key}-cell`} width={12}>
          {toggle(`card-${key}`, !options.hidden.includes(key), TITLES[key]!, () => toggleCardShown($, key))}
        </Box>
      )),
      { paddingLeft: 2 },
    )
  }
  if (isNarrow) {
    row(heading('settings-limits-label', 'Usage limits'))
    row(limits, { paddingLeft: 2 })
    row(heading('settings-budget-label', 'Handoff budget'))
    row(budget, { paddingLeft: 2 })
    tailRow()
    row(heading('settings-open-label', 'Open at start'))
    for (const radio of radios) row(radio, { paddingLeft: 2 })
    row(heading('settings-folder-label', 'Plans folder'))
    row(
      <Box key="folder-value">
        <Text>{PLANS_FOLDER}</Text>
        <Text dimColor> (fixed)</Text>
      </Box>,
      { paddingLeft: 2 },
    )
  } else {
    row([heading('settings-limits-label', 'Usage limits'), limits])
    row([heading('settings-budget-label', 'Handoff budget'), ...budget])
    tailRow()
    row([
      heading('settings-open-label', 'Open at start'),
      <Box key="settings-open-choices" flexDirection="row" columnGap={2}>
        {radios}
      </Box>,
    ])
    row([
      heading('settings-folder-label', 'Plans folder'),
      <Box key="folder-value">
        <Text>{PLANS_FOLDER}</Text>
        <Text dimColor> · fixed by dforge</Text>
      </Box>,
    ])
  }
  blank()
  row(<Button key="options-reset" label="Reset options" hotkey="o" plain onPress={() => showView($, 'reset')} />, { justifyContent: 'flex-end' })
  return <Box flexDirection="column">{rows}</Box>
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    sessionId = ''
    wasPlaced = false
    await checkSession($)
    // A session starts on the cards, whatever view the last one left.
    await showView($, 'cards')
    const options = await read($, optionsAtom)

    if (options.openAtStart === 'always') {
      await openPane($, false).catch(() => undefined)
    } else if (options.openAtStart === 'with-plan') {
      // The one reading made while the pane is closed: is there a plan to show?
      await readFiles($, true).catch(() => undefined)
      if (((await read($, snapshotAtom))?.plans.length ?? 0) > 0) await openPane($, false).catch(() => undefined)
    }

    timer?.cancel()
    timer = $.clock.every(POLL_MS, () => tick($).catch(() => undefined))
    return started
  })

  // A main-loop turn's end: an answered one is a reply, and while placed the context and the repository are read.
  on('turn.complete', async ($, e, next) => {
    const completed = await next(e)
    if (e.agentId === undefined) {
      const usage = await read($, usageAtom)
      // An interrupted or failed turn is no reply: the limits are still unknown.
      if (!usage.hasReply && e.reason === 'answer') await update($, usageAtom, () => ({ ...usage, hasReply: true }))
      later($, async () => {
        if (!(await isPlaced($))) return
        await Promise.all([readContext($, true).catch(() => undefined), readRepo($).catch(() => undefined)])
      })
    }
    return completed
  })

  // The model and effort the main loop's requests go out with, and, placed or
  // not, the context and the budget the model is told of (UX-10). Every loop's
  // requests, a subagent's too, count into the tokens.
  on('turn.step', async function* ($, e, next) {
    // Beside the request, not ahead of it: what is said here rides the next one anyway.
    const deciding = e.agentId === undefined ? stepped($, e).catch(() => undefined) : undefined
    const answered = yield* next(e)
    await deciding
    if (answered.usage) await countTokens($, answered.usage).catch(() => undefined)
    return answered
  })

  // A compaction of the main conversation that stands (not a precompute, not
  // a skip) forgets the note.
  on('session.compact', async ($, e, next) => {
    const compacted = await next(e)
    if (e.agentId === undefined && e.trigger !== 'precompute' && compacted.messages !== undefined) await forgetNote($).catch(() => undefined)
    return compacted
  }).catch(($, e, next) => next(e))

  // Remote Control clients joining and leaving; the terminal raises neither.
  on('session.attach', async ($, e, next) => {
    const joined = await next(e)
    const remote = await read($, remoteAtom)
    const value = { ...remote, clients: [...remote.clients.filter(one => one.id !== e.clientId), { id: e.clientId, surface: e.surface }] }
    if (!same(await read($, remoteAtom), value)) await update($, remoteAtom, () => value)
    return joined
  }).catch(($, e, next) => next(e))

  on('session.detach', async ($, e, next) => {
    const left = await next(e)
    const remote = await read($, remoteAtom)
    const value = { ...remote, clients: remote.clients.filter(one => one.id !== e.clientId) }
    if (!same(await read($, remoteAtom), value)) await update($, remoteAtom, () => value)
    return left
  }).catch(($, e, next) => next(e))

  on('command.run', { command: COMMAND }, async ($, e) => {
    const args = (e.args ?? '').trim()
    if (args === 'settings') {
      await showView($, 'settings')
      // A pane waiting for room is not open to the person: asking places it.
      if (await isPlaced($)) return { text: 'Cockpit opened.' }
      const opened = await openPane($, true)
      return { text: opened.isPlaced ? 'Cockpit opened.' : `Cockpit waiting: ${opened.reason ?? 'no surface placed it'}` }
    }
    if (args !== '') return { text: 'Usage: /dforge:cockpit [settings]' }

    if (await isPlaced($)) {
      await $.ui.close({ id: PANE })
      return { text: 'Cockpit closed.' }
    }

    await showView($, 'cards')
    const opened = await openPane($, true)
    return { text: opened.isPlaced ? 'Cockpit opened.' : `Cockpit waiting: ${opened.reason ?? 'no surface placed it'}` }
  }).catch(($, e, next) => next(e))

  // Escape steps back: out of the Reset question, out of the settings.
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'escape' }, async ($, e, next) => {
    const back = escapeStep(await read($, viewAtom))
    if (back === null) return next(e)
    await showView($, back)
    // Escape hands the keys back to the prompt even when taken: an open asked
    // from this hook takes them again, then the ring lands where the step left (UX-4, UX-8).
    await $.ui.open({ id: PANE, title: 'dforge', columns: COLUMNS, focus: true }).catch(() => undefined)
    await focus($, ESCAPE_FOCUS[back])
    return {}
  })

  // "=" raises the budget too, for keyboards where "+" needs Shift (UX-7).
  on('ui.key', { component: 'Pane', requestId: PANE, key: '=' }, async ($, e, next) => {
    if ((await read($, viewAtom)) !== 'settings') return next(e)
    await stepBudgetBy($, BUDGET.step, 'budget-raise')
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const columns = e.props.bodyColumns
    const elements = $.ui.resolve(e) as any
    const width = Math.max(10, columns - 4)
    const isNarrow = columns < NARROW
    // Asked for at once: each read is a trip to the engine (D8).
    const [view, snapshot, options, context, account, usage, repo, engine, remote, minute, spent, theme] = await Promise.all([
      read($, viewAtom),
      read($, snapshotAtom),
      read($, optionsAtom),
      read($, contextAtom),
      read($, accountAtom),
      read($, usageAtom),
      read($, repoAtom),
      read($, engineAtom),
      read($, remoteAtom),
      read($, minuteAtom),
      read($, tokensAtom),
      read($, themeAtom),
    ])
    const table = { ...elements, isDesktop: e.surface === 'desktop', palette: paletteFor(theme) }
    const { Box, Button, Text } = table
    if (view !== 'cards') return drawSettings($, table, columns)
    const shown = snapshot?.shown ?? null
    const count = snapshot?.plans.length ?? 0
    const at = shown === null ? 0 : Math.max(0, snapshot!.plans.indexOf(shown.path))
    const isShownFinished = shown !== null && (snapshot!.finished ?? []).includes(shown.path)
    const readable = shown?.plan && shown.error === null ? shown.plan : null
    const effective = effectiveBudget(options.budget, compactPct(context))
    const isShownInFlight = readable !== null && isInFlight(readable, shown!.report, shown!.note !== null)

    const built: Record<CardKey, Card | null> = {
      account:
        account === null
          ? null
          : accountCard(
              { account, engine, remote, limits: usage.limits, hasReply: usage.hasReply, now: minute, showLimits: options.limits },
              width,
            ),
      context: contextCard({ context, budget: options.budget, effective, due: isShownInFlight ? dueLines(readable!, shown!.report) : null, spent: tokensFrom(spent) }, width),
      plans:
        snapshot === null
          ? null
          : shown === null
            ? noPlansCard({ oldPlans: snapshot.oldPlans }, width)
            : plansCard({ plan: shown.error === null ? shown.plan : null, path: shown.path, note: shown.note, error: shown.error, last: shown.plan, isNoteStale: shown.isNoteStale, report: shown.report, reportPath: shown.reportPath }, width),
      repo: repo === null ? null : repoCard({ repo: repo.repo, failed: repo.failed, state: repo.state }, width),
    }
    const cards = CARDS.filter(key => !options.hidden.includes(key))
      .map(key => built[key])
      .filter((card): card is Card => card !== null)

    return (
      <Box flexDirection="column">
        <Box key="header" flexDirection="row" justifyContent="space-between">
          <Box key="header-left" flexDirection="row">
            <Box key="header-name">
              {drawChip(table, ACCENT, 'dforge')}
            </Box>
            {count > 1 && (
              <Button key="plan-previous" label="◂" hotkey="[" plain onPress={() => step($, -1)}>
                <Text color={paint(table.palette, ACCENT)}>◂</Text>
              </Button>
            )}
            <Box key="header-switcher">
              <Text>{` ${switcherText(at, count, isShownFinished)}${count > 1 ? ' ' : ''}`}</Text>
            </Box>
            {count > 1 && (
              <Button key="plan-next" label="▸" hotkey="]" plain onPress={() => step($, 1)}>
                <Text color={paint(table.palette, ACCENT)}>▸</Text>
              </Button>
            )}
          </Box>
          <Box key="header-right" flexDirection="row" columnGap={1}>
            <Button key="pane-settings" label={isNarrow ? 's' : 'Settings'} hotkey="s" plain onPress={() => showView($, 'settings')} />
            <Button key="pane-refresh" label={isNarrow ? 'r' : 'Refresh'} hotkey="r" plain onPress={async () => $.ui.toast(await refreshNow($))} />
          </Box>
        </Box>
        {cards.map(card => drawCard(table, card, options.collapsed.includes(card.key as CardKey), () => toggleCollapsed($, card.key as CardKey)))}
      </Box>
    )
  })
}
