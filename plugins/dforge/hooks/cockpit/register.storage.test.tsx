// Where the cockpit keeps what it keeps (plan 2026-12-22-2340-where-data-lives): the one settings file of every session, a
// project's data in the project, what a profile's old store gives to both, and a start that needs none of it.
import { expect, test } from 'claude-code/testing'
import { checkoutName } from './kept.mjs'
import type { World } from './register.fixture'
import {
  NOW, PLAN_TEXT, OTHER, D1, SECOND, HOME, world, START, sessionStart, run, headline, label, opened, shownTitle, inSettings, LONG, MINUTE, mainStep, answered, noted,
  always, put, itemRowsOf, paneOf, SETTINGS, setOptions, optionsSet, HOUR, repoRows, fetchesNoRefs, sizesOf, setSizes, setPicked, pickedOf, fetchedOf,
  keptIn, makesWorktree, WORKTREE, stands, linked, edits, buildsPhase, IN_WORKTREE, UNMARKED, PIECE_PLAN, PIECE_TEXT, DONE, closedSession, detect,
  BEHIND_MAIN, STATE, CLEAN, DEAD, FOLDER, LIVE_THERE, MIDWAY, OLD_RUN, READY, REPORT_TEXT, SETTLE, TURN, builds, oldRunSession, passes, picks,
  record, rowText, runSession, runsFileOf, runsOf, says, setRuns, settles, started, turn, turnEnd, asked, ASIDE, DAY, CLOSED_OTHER, OVER,
  startedThere, recordAt, NOTE, NOTE_TEXT, MAIN_COPY, BG_SESSION, inWorktree, RUN, CLOSED, eachSecond, OLD_STORE,
} from './register.fixture'

/** The copies kept of files that could not be read, and what each holds. */
const asides = (w: World) => Object.entries(w.files).filter(([path]) => path.includes('.broken-')).map(([path, file]) => [path.replace(/-\d{8}-\d{6}-/, '-<then>-'), file.text])
/** The file as another session writes it, whatever stood there. */
const leaves = (w: World, options: Record<string, unknown>) => put(w, SETTINGS, JSON.stringify(options))
const ZEROS = '\0'.repeat(64)
const UNREAD = `${SETTINGS} cannot be read. Until it can be, or you change a setting, the defaults hold.`
const storeUnread = (where = OLD_STORE) => `${where} cannot be read. Until it can be, or you delete it, what it holds of this profile's settings, picks and runs from dforge 6.16 or older is not taken over, and each start asks for it again.`
const notChanged = (why: string) => `nothing was changed: ${SETTINGS} could not be written (${why}). Ask again.`
/** Past every wait of a reading, a writing over and a disk that refuses. */
const PATIENCE = 12_000

/** A start or a press that has waits of its own: the clock goes on until it has ended, however. */
async function waited(w: World, work: Promise<unknown>): Promise<void> {
  let isOver = false
  const end = () => void (isOver = true)
  const ended = work.then(end, end)
  for (let at = 0; at < PATIENCE && !isOver; at += 500) await w.clock.advance(500)
  return ended
}
const startsSlowly = ($: any, w: World, input: Record<string, unknown> = START) => waited(w, sessionStart($, input))
const pressSlowly = (pane: any, w: World, key: string) => waited(w, pane.press({ key }))
const reads = (w: World) => w.calls.filter(call => call === 'settings read').length

/** The next session of the owner's under another Claude profile: that one's store, and what every profile shares. */
async function startsAs($: any, w: World, id: string, store: Record<string, unknown>, input: Record<string, unknown> = START) {
  w.stored = store
  w.versions = {}
  w.sessionId = id
  w.isPaneUp = false
  await startsSlowly($, w, input)
  await w.clock.advance(1000)
}
/** The options that the mod holds: with `isEmpty` set nothing stands there until they are written again, as after a clear and in a new session. */
function heldOptions(on: any): { isEmpty: boolean } {
  const held = { isEmpty: false }
  on('state.get', { plugin: 'dforge', key: 'options' }, async (_: unknown, e: any, next: any) => (held.isEmpty ? { value: { value: undefined, version: 0 } } : next(e)))
  on('state.set', { plugin: 'dforge', key: 'options' }, async (_: unknown, e: any, next: any) => {
    held.isEmpty = false
    return next(e)
  })
  return held
}

// ---- One settings file, for every session of the owner's (D8) ----

test('settings: one file under the home folder holds them for every profile, and nothing goes into the store (A3.28)', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'budget-lower' })
  await pane.press({ key: 'card-agents' })
  expect([SETTINGS, optionsSet(w)]).toEqual([`${HOME}/.darkraise/dforge/settings.json`, { budget: 45, hidden: ['agents'] }])
  expect([w.stored.budget, w.stored.hidden]).toEqual([undefined, undefined])
  const before = reads(w)
  await startsAs($, w, 'p2', {})
  expect(reads(w)).toBeGreaterThan(before)
  await pane.press({ key: 'pane-settings' })
  expect([(await pane.find({ key: 'budget-value' }))?.text.trim(), await label(pane, 'card-agents')]).toEqual(['45%', '· Agents'])
})

test('settings: what the owner pressed stands in the file, a default too, and what a later dforge keeps there stays', async ($, on) => {
  const w = world(on, { options: { budget: 45, later: { of: 'another version' } } })
  const pane = await inSettings($)
  await pane.press({ key: 'budget-raise' })
  expect(optionsSet(w)).toEqual({ budget: 50, later: { of: 'another version' } })
})

test('settings: two sessions that each hide or fold a card keep both (A3.01, G3.60)', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  // Another session's presses, a moment before this one's.
  setOptions(w, { hidden: ['agents'], collapsed: ['context'] })
  await pane.press({ key: 'card-repo' })
  expect(optionsSet(w).hidden).toEqual(['agents', 'repo'])
  setOptions(w, { collapsed: ['context', 'plans'] })
  await pane.press({ key: 'settings-back' })
  await pane.press({ key: 'account-title' })
  expect(optionsSet(w).collapsed).toEqual(['account', 'context', 'plans'])
  // The press opens the card that is drawn folded: one that another session has just opened stays open.
  setOptions(w, { collapsed: ['context'] })
  await pane.press({ key: 'account-title' })
  expect(optionsSet(w).collapsed).toEqual(['context'])
})

test('settings: two sessions that press at the same moment lose neither press', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  w.onWrite = () => setOptions(w, { limits: false })
  await pane.press({ key: 'budget-lower' })
  expect(optionsSet(w)).toEqual({ limits: false, budget: 45 })
})

test('settings: the last card shown stays, also when another session hid the others', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  setOptions(w, { hidden: ['account', 'context', 'agents', 'plans'] })
  await pane.press({ key: 'card-repo' })
  expect([w.toasts.at(-1), optionsSet(w).hidden]).toEqual(['Keep one card shown', ['account', 'context', 'agents', 'plans']])
})

test('settings: one that another session changes holds here within a second, and the file is read only when it changed (A3.35)', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  setOptions(w, { hidden: ['repo'], collapsed: ['account'] })
  await w.clock.advance(1000)
  expect([await pane.find({ key: 'repo' }), await label(pane, 'account-title')]).toEqual([undefined, expect.stringMatching(/^▸/)])
  const before = reads(w)
  await w.clock.advance(20_000)
  await mainStep($)
  expect(reads(w)).toBe(before)
  delete w.files[SETTINGS]
  await w.clock.advance(1000)
  expect(await pane.find({ key: 'repo' })).toBeDefined()
})

test('settings: the view shows what stands in the file as it opens, by its button and by the command (A3.35)', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  setOptions(w, { fetch: true })
  await pane.press({ key: 'pane-settings' })
  expect(await label(pane, 'option-fetch')).toBe('✓ every 15 min')
  await pane.press({ key: 'settings-back' })
  setOptions(w, { fetch: false })
  await $.command.run(run('settings'))
  expect(await label(pane, 'option-fetch')).toBe('· every 15 min')
})

test('Fetch remote: turned off in another session, a fetch that comes due here is not made (A3.35)', LONG, async ($, on) => {
  const w = world(on, { fetchedAt: NOW - 14 * MINUTE, options: { fetch: true } })
  await opened($)
  await w.clock.advance(50_000)
  setOptions(w, { fetch: false })
  await w.clock.advance(2 * MINUTE)
  expect(w.fetches.length).toBe(0)
  setOptions(w, { fetch: true })
  await w.clock.advance(MINUTE)
  expect(w.fetches.length).toBe(1)
})

test('settings: a file that is a link into the owner\'s dotfiles is read, changed and looked at where it leads', async ($, on) => {
  const dotfile = `${HOME}/dotfiles/dforge.json`
  const w = world(on, { files: { [D1]: PLAN_TEXT, [dotfile]: '{"budget":35}' }, real: { [SETTINGS]: dotfile } })
  const pane = await inSettings($)
  const budget = async () => (await pane.find({ key: 'budget-value' }))?.text.trim()
  expect(await budget()).toBe('35%')
  await pressSlowly(pane, w, 'budget-lower')
  expect([await budget(), keptIn(w, dotfile), SETTINGS in w.files, w.logs]).toEqual(['30%', { budget: 30 }, false, []])
  put(w, dotfile, '{"budget":60}')
  await w.clock.advance(1000)
  expect(await budget()).toBe('60%')
})

// Where such a drive leads is a network location, and the engine touches none.
test('settings: with the home folder on a network drive the file is taken where the owner names it, not where the drive leads', async ($, on) => {
  on('fs.stat', { path: /settings\.json$/ }, async (_: unknown, e: any, next: any) => {
    const { value } = await next(e)
    return { value: e.resolve ? { ...value, realPath: `//server/homes${SETTINGS}` } : value }
  })
  const w = world(on, { options: { budget: 35 } })
  const pane = await inSettings($)
  await pressSlowly(pane, w, 'budget-lower')
  expect([(await pane.find({ key: 'budget-value' }))?.text.trim(), optionsSet(w), w.logs]).toEqual(['30%', { budget: 30 }, []])
})

// As Claude Code 2.1.357 answers for a link that leads onto a mapped drive: it reads through the link, and refuses each call by the name of the network.
test('settings: a file that is a link onto a network drive still holds', async ($, on) => {
  for (const event of ['fs.stat', 'fs.read', 'fs.write', 'fs.exists'] as const) on(event, { path: /^[\\/]{2}/ }, (_: unknown, e: any) => ({ deny: `${e.path} refused: a network location is not reached from here` }))
  on('fs.stat', { path: /settings\.json$/ }, async (_: unknown, e: any, next: any) => {
    const { value } = await next(e)
    return { value: { ...value, isLink: true, ...(e.resolve ? { realPath: '\\\\server\\shared\\dforge.json' } : {}) } }
  })
  const w = world(on, { options: { budget: 35, openAtStart: 'never' } })
  await waited(w, sessionStart($, START))
  await mainStep($)
  expect([w.isPaneUp, w.said()[0], w.logs]).toEqual([false, noted(35, '350k'), []])
})

test('settings: a clear empties what the mod holds, and with the pane closed the budget still holds at the next step', async ($, on) => {
  const w = world(on, { options: { openAtStart: 'never', budget: 35 } })
  const held = heldOptions(on)
  await sessionStart($, START)
  held.isEmpty = true
  w.sessionId = 's2'
  await mainStep($)
  expect(w.said()[0]).toBe(noted(35, '350k'))
  expect(held.isEmpty).toBe(false)
})

test('settings: with no home folder they last as long as the session, the view says so, and nothing is written (D8)', async ($, on) => {
  const w = world(on, { env: {} })
  const pane = await inSettings($)
  const view = async () => (await itemRowsOf(pane, 'settings-row-')).flat().map(one => (Array.isArray(one) ? one[0] : '')).join(' ')
  expect(await view()).toContain('No home folder: these settings last as long as this session.')
  await pane.press({ key: 'budget-lower' })
  await pane.press({ key: 'card-agents' })
  expect([(await pane.find({ key: 'budget-value' }))?.text.trim(), await label(pane, 'card-agents')]).toEqual(['45%', '· Agents'])
  await mainStep($)
  expect(w.said()[0]).toBe(noted(45, '450k'))
  await pane.press({ key: 'options-reset' })
  await pane.press({ key: 'reset-confirm' })
  expect((await pane.find({ key: 'budget-value' }))?.text.trim()).toBe('50%')
  expect([w.calls.filter(call => call.startsWith('write ') && !call.startsWith(`write ${STATE}/`)), w.logs]).toEqual([[], []])
})

// ---- A file that cannot be read is not one that is not there (D5) ----

test('settings: a file in the middle of its writing is read once it is whole', async ($, on) => {
  const w = world(on)
  put(w, SETTINGS, '{\n  "openAtSt')
  const starting = $.session.start(START)
  await w.clock.advance(150)
  leaves(w, { openAtStart: 'never' })
  await waited(w, starting)
  await w.clock.advance(2000)
  expect([w.isPaneUp, w.logs, asides(w)]).toEqual([false, [], []])
})

test('settings: zeros in place of the file: the defaults hold, one line says so, and the next press writes it anew with a copy beside', async ($, on) => {
  const w = world(on)
  put(w, SETTINGS, ZEROS)
  await startsSlowly($, w)
  await w.clock.advance(60_000)
  expect([w.isPaneUp, w.logs]).toEqual([true, [UNREAD]])
  const pane = await paneOf($)
  expect(await headline(pane, 'context')).toBe('380k of 500k')
  await pressSlowly(pane, w, 'repo-title')
  expect(await label(pane, 'repo-title')).toBe('▸ acme/orders')
  expect(optionsSet(w)).toEqual({ collapsed: ['repo'] })
  expect(asides(w)).toEqual([[`${SETTINGS}.broken-<then>-s1`, ZEROS]])
  const [aside] = Object.keys(w.files).filter(path => path.includes('.broken-'))
  expect(w.logs).toEqual([UNREAD, `${SETTINGS} could not be read and was written anew. What stood in it is kept as ${aside}.`])
})

test('settings: a file that goes bad while the session is open leaves what is drawn, and a press keeps the other settings', async ($, on) => {
  const w = world(on, { options: { budget: 35, hidden: ['agents'], reset: true } })
  const pane = await opened($)
  put(w, SETTINGS, '{ "budget": 35, "hidden": [], }')
  await w.clock.advance(5000)
  expect(w.logs).toEqual([`${SETTINGS} cannot be read. Until it can be, or you change a setting, this session keeps the settings it has.`])
  await mainStep($)
  expect(w.said()[0]).toBe(noted(35, '350k'))
  await pressSlowly(pane, w, 'repo-title')
  expect(optionsSet(w)).toEqual({ budget: 35, hidden: ['agents'], reset: true, collapsed: ['repo'] })
  expect(asides(w)).toEqual([[`${SETTINGS}.broken-<then>-s1`, '{ "budget": 35, "hidden": [], }']])
})

test('settings: a broken file that is mended is read again, and one line is said each time it breaks', async ($, on) => {
  const w = world(on)
  put(w, SETTINGS, '{')
  await startsSlowly($, w)
  put(w, SETTINGS, '{"collapsed":["repo"]}')
  await w.clock.advance(1000)
  const pane = await paneOf($)
  expect([await label(pane, 'repo-title'), w.logs.length]).toEqual(['▸ acme/orders', 1])
  put(w, SETTINGS, '')
  await w.clock.advance(3000)
  put(w, SETTINGS, '{"collapsed":["re')
  await w.clock.advance(3000)
  expect([await label(pane, 'repo-title'), w.logs.length]).toEqual(['▸ acme/orders', 2])
})

test('settings: of two sessions that mend the file the first one counts, and the other leaves no copy', async ($, on) => {
  const w = world(on)
  put(w, SETTINGS, ZEROS)
  await startsSlowly($, w)
  const pane = await paneOf($)
  // The other session's press is through between this one's copy and its write.
  w.onCopy = () => leaves(w, { budget: 40 })
  await pressSlowly(pane, w, 'repo-title')
  expect([optionsSet(w), asides(w), w.logs]).toEqual([{ budget: 40, collapsed: ['repo'] }, [], [UNREAD]])
})

test('settings: a file that another session has in hand is not written over: it stood otherwise half a second later', async ($, on) => {
  const w = world(on)
  put(w, SETTINGS, ZEROS)
  await startsSlowly($, w)
  const pane = await paneOf($)
  const pressing = pane.press({ key: 'repo-title' })
  await w.clock.advance(800)
  put(w, SETTINGS, '{"budg')
  await w.clock.advance(400)
  leaves(w, { budget: 40 })
  await waited(w, pressing)
  expect([optionsSet(w), w.calls.filter(call => call.startsWith('copy ')), w.logs]).toEqual([{ budget: 40, collapsed: ['repo'] }, [], [UNREAD]])
})

test('settings: a file that is there and may not be read is no missing one: nothing is written over it', async ($, on) => {
  const w = world(on, { options: { budget: 35 } })
  w.failRead.add(SETTINGS)
  await startsSlowly($, w)
  const pane = await paneOf($)
  await pressSlowly(pane, w, 'repo-title')
  expect([optionsSet(w), asides(w), w.logs]).toEqual([{ budget: 35 }, [], [UNREAD, notChanged('it cannot be read')]])
  // Until whoever holds it lets go, the poll asks once a second and waits for nothing.
  const before = reads(w)
  await w.clock.advance(10_000)
  expect(reads(w) - before).toBe(10)
  // Then it is read, though it stands as it did.
  w.failRead.clear()
  await w.clock.advance(3000)
  await mainStep($)
  expect(w.said()[0]).toBe(noted(35, '350k'))
})

test('settings: a write that the disk refuses is tried again, and one that it cuts half way loses nothing', async ($, on) => {
  const w = world(on, { options: { budget: 35, hidden: ['agents'] } })
  const pane = await opened($)
  w.failWrite = true
  const pressing = pane.press({ key: 'repo-title' })
  await w.clock.advance(250)
  w.failWrite = false
  await waited(w, pressing)
  expect(optionsSet(w)).toEqual({ budget: 35, hidden: ['agents'], collapsed: ['repo'] })
  w.cutWrites = 1
  await pressSlowly(pane, w, 'account-title')
  expect([optionsSet(w), asides(w), w.logs]).toEqual([{ budget: 35, hidden: ['agents'], collapsed: ['account', 'repo'] }, [], []])
})

test('settings: over a broken file a write that is cut half way keeps the copy, and tells of it once', async ($, on) => {
  const w = world(on)
  put(w, SETTINGS, ZEROS)
  await startsSlowly($, w)
  const pane = await paneOf($)
  w.cutWrites = 1
  await pressSlowly(pane, w, 'repo-title')
  expect([optionsSet(w), asides(w), w.logs.length]).toEqual([{ collapsed: ['repo'] }, [[`${SETTINGS}.broken-<then>-s1`, ZEROS]], 2])
})

// ---- A press that did nothing says so ----

test('settings: a press that the disk does not take says so, and leaves what is drawn (G3.49)', async ($, on) => {
  const w = world(on, { options: { budget: 40 } })
  const pane = await opened($)
  w.failWrite = true
  const drawn = async (...keys: string[]) => Promise.all(keys.map(key => label(pane, key)))
  const cards = await drawn('repo-title', 'plans-title')
  for (const key of ['repo-title', 'plans-title']) await pressSlowly(pane, w, key)
  expect(await drawn('repo-title', 'plans-title')).toEqual(cards)
  await pane.press({ key: 'pane-settings' })
  const settings = ['open-never', 'card-repo', 'option-fetch', 'option-limits']
  const before = await drawn(...settings)
  for (const key of settings) await pressSlowly(pane, w, key)
  expect(await drawn(...settings)).toEqual(before)
  await pressSlowly(pane, w, 'budget-lower')
  await pane.press({ key: 'options-reset' })
  await pressSlowly(pane, w, 'reset-confirm')
  expect(w.logs).toEqual(Array.from({ length: 8 }, () => notChanged('EPERM')))
  expect([optionsSet(w), w.fetches]).toEqual([{ budget: 40 }, []])
  // The disk takes it again: the same press goes through, and nothing is said.
  w.failWrite = false
  await pane.press({ key: 'reset-confirm' })
  expect([optionsSet(w), w.logs.length]).toEqual([{ reset: true }, 8])
})

// No press on a setting: what was asked for is the list.
for (const [name, args, stands] of [['the Deferred list', 'deferred', 'deferred'], ['the list of handoffs', 'resume', '2 handoffs']] as const) {
  test(`plans: ${name} opens in the folded card where the disk does not take that it is unfolded, and stays`, async ($, on) => {
    const w = world(on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [`${FOLDER}/2026-12-01-other.handoff.md`]: NOTE_TEXT }, options: { collapsed: ['plans', 'repo'], budget: 35 } })
    const pane = await opened($)
    w.failWrite = SETTINGS
    const said = answered($, args)
    await waited(w, said)
    // The settings are looked at each second meanwhile.
    await w.clock.advance(5000)
    expect([await said, await headline(pane, 'plans'), await label(pane, 'repo-title'), w.logs]).toEqual(['Cockpit opened.', stands, '▸ acme/orders', []])
    expect(optionsSet(w)).toEqual({ collapsed: ['plans', 'repo'], budget: 35 })
    // Folding it again is what the file holds, and needs no write.
    await pressSlowly(pane, w, 'plans-title')
    expect([await label(pane, 'plans-title'), w.logs]).toEqual(['▸ Plans', []])
  })
}

test('plans: a pick that the disk does not take shows its plan at once all the same (G3.49)', async ($, on) => {
  const w = world(on, { files: TWO_PLANS })
  const pane = await opened($)
  w.failWrite = true
  await pane.press({ key: 'plan-next' })
  expect([await shownTitle(pane), w.logs, pickedOf(w)]).toEqual(['Other plan', [], {}])
})

// ---- A project's data stands with the project (D2 to D4): the picked plans, the sizes of phases, the last fetch ----

const COCKPIT = `${STATE}/cockpit.json`
const TWO_PLANS = { [D1]: PLAN_TEXT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } }
/** What stands in the project's folder, but for the copies of files that could not be read. */
const inState = (w: World) => Object.keys(w.files).filter(path => path.startsWith(`${STATE}/`) && !path.includes('.broken-')).sort()
/** What the planner is told of the phases built so far; null for nothing. */
const planner = async ($: any) => /dforge: the (?:one|last) .*? at most/.exec((await $.skill.prompt({ skill: 'dforge:planning', text: 'Plan.', frontmatter: {}, source: 'plugin', pluginName: 'dforge' })).text)?.[0] ?? null
const UNREAD_PROJECT = `${COCKPIT} cannot be read. Until it can be, or you step to another plan, the cockpit keeps no pick, no size of a phase and no fetch time there.`

test('project: the pick, the sizes and the last fetch stand in one file with the project, which Git does not see, and nothing goes into the store (A1)', async ($, on) => {
  const w = world(on, { files: { ...TWO_PLANS, [PIECE_PLAN]: { text: PIECE_TEXT, mtimeMs: NOW - 99_000 } }, shellAnswer: DONE, window: 200_000 })
  const pane = await opened($)
  await pane.press({ key: 'plan-next' })
  await buildsPhase($, w, 3, 20_000, 45_000)
  expect(keptIn(w, COCKPIT)).toEqual({ fetchedAt: w.fetchedAt, picked: { main: SECOND }, sizes: [{ plan: PIECE_PLAN, phases: { 3: { tokens: 25_000, done: true } } }] })
  expect([inState(w), w.files[`${STATE}/.gitignore`]!.text, w.stored]).toEqual([[`${STATE}/.gitignore`, COCKPIT], '*\n', {}])
})

test('project: another session in the checkout, under any profile, shows the plan that was picked', async ($, on) => {
  const w = world(on, { files: TWO_PLANS })
  // What a session picked goes with it: the file tells it to the next one.
  let isNew = false
  on('state.get', { plugin: 'dforge', key: 'plan' }, async (_: unknown, e: any, next: any) => (isNew ? { value: { value: undefined, version: 0 } } : next(e)))
  const pane = await opened($)
  await pane.press({ key: 'plan-next' })
  isNew = true
  await startsAs($, w, 'p2', {})
  expect(await shownTitle(pane)).toBe('Other plan')
})

test('project: a phase built in a worktree is told to the planner in the main checkout, and the other way round (A3.56, G3.156)', async ($, on) => {
  const w = await closedSession($, on, { shellAnswer: DONE, window: 1_000_000 })
  makesWorktree(w)
  stands(w, WORKTREE)
  await sessionStart($, START)
  const marks = async (tokens: number, mark: string) => {
    w.tokens = tokens
    await mainStep($)
    await edits($, w, `${WORKTREE}/${D1}`, IN_WORKTREE(UNMARKED).replace('Parse the order query', `Parse the order query (${mark})`), { tool: 'Edit', file_path: `${WORKTREE}/${D1}` })
  }
  await marks(40_000, 'building from 1a2b3c4')
  await marks(160_000, 'done')
  const said = 'dforge: the one phase built in this repository took 120k tokens in the middle and 120k at most'
  expect(await planner($)).toBe(said)
  stands(w, '/repo')
  await sessionStart($, START)
  await mainStep($)
  expect([await planner($), w.files[`${WORKTREE}/.dforge/cockpit.json`]]).toEqual([said, undefined])
})

test('project: each checkout has a pick of its own, all in the main checkout\'s file', async ($, on) => {
  const w = world(on, { files: { ...TWO_PLANS, [`${WORKTREE}/${D1}`]: PLAN_TEXT, [`${WORKTREE}/${SECOND}`]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
  linked(w, WORKTREE)
  setPicked(w, { '/repo': D1 })
  stands(w, WORKTREE)
  const pane = await opened($)
  await pane.press({ key: 'plan-next' })
  expect([await shownTitle(pane), pickedOf(w)]).toEqual(['Other plan', { '/repo': D1, [WORKTREE]: SECOND }])
  stands(w, '/repo')
  await startsAs($, w, 's2', {})
  // The session's own pick was the worktree's: here the file's counts once that is forgotten.
  expect(keptIn(w, COCKPIT).picked.main).toBe(D1)
})

test('project: one that does not use dforge gets no folder, and its fetch time lasts as long as the session (D4)', LONG, async ($, on) => {
  const w = world(on, { ...BEHIND_MAIN, files: {}, options: { fetch: true } })
  w.onFetch = fetchesNoRefs(w)
  const pane = await opened($)
  await w.clock.advance(2 * MINUTE)
  expect([w.fetches.length, inState(w)]).toEqual([1, []])
  expect(await repoRows(pane)).toContain('fetched 2m ago')
})

test('project: in a worktree whose main checkout Git does not name nothing is kept, and it is asked again at the next look (R8)', async ($, on) => {
  const w = world(on, { files: { ...TWO_PLANS, [`${WORKTREE}/${D1}`]: PLAN_TEXT, [`${WORKTREE}/${SECOND}`]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
  linked(w, WORKTREE)
  w.sessionRoot = WORKTREE
  w.failVcs = true
  const pane = await opened($)
  await pane.press({ key: 'plan-next' })
  expect([await shownTitle(pane), w.calls.filter(call => call.startsWith('write '))]).toEqual(['Other plan', []])
  // Git answers, and names no main checkout: the same.
  w.failVcs = false
  w.detect = detect({ root: WORKTREE, mainRoot: null })
  await pane.press({ key: 'plan-next' })
  expect(w.calls.filter(call => call.startsWith('write '))).toEqual([])
  stands(w, WORKTREE)
  await pane.press({ key: 'plan-next' })
  expect(pickedOf(w)).toEqual({ [WORKTREE]: SECOND })
})

test('project: a worktree reached through a link is one with itself (R13)', async ($, on) => {
  const outside = '/work/shop-csv'
  const w = world(on, { files: { ...TWO_PLANS, [`/linked/${D1}`]: PLAN_TEXT, [`/linked/${SECOND}`]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } }, real: { '/linked': outside } })
  for (const root of ['/linked', outside]) linked(w, root)
  for (const path of [D1, SECOND]) put(w, `${outside}/${path}`, w.files[`/linked/${path}`]!.text, w.files[`/linked/${path}`]!.mtimeMs)
  w.sessionRoot = '/linked'
  w.detect = (path: string) => detect({ root: path, mainRoot: '/repo' })
  const pane = await opened($)
  await pane.press({ key: 'plan-next' })
  expect(Object.keys(keptIn(w, COCKPIT).picked)).toEqual([checkoutName('/repo', outside)])
})

for (const folder of [STATE, `${STATE}/runs`]) {
  test(`project: nothing is written where ${folder} is a link, and one line says so (D7a)`, async ($, on) => {
    const w = world(on, { files: TWO_PLANS, real: { [folder]: '/elsewhere/state' } })
    const pane = await opened($)
    for (let n = 0; n < 2; n += 1) await pane.press({ key: 'plan-next' })
    await pane.press({ key: 'plan-next' })
    await w.clock.advance(MINUTE)
    expect(await shownTitle(pane)).toBe('Other plan')
    expect([w.calls.filter(call => call.startsWith('write ')), w.logs]).toEqual([[], [`${folder} is a link, and the cockpit keeps nothing behind one.`]])
  })
}

test('project: zeros in place of the file: told once, no size and no fetch goes over it, and a step to another plan writes it anew with a copy beside (D5, R7)', async ($, on) => {
  const w = world(on, { files: { ...TWO_PLANS, [PIECE_PLAN]: { text: PIECE_TEXT, mtimeMs: NOW - 99_000 } }, shellAnswer: DONE, window: 200_000 })
  put(w, COCKPIT, ZEROS)
  await startsSlowly($, w)
  await w.clock.advance(5000)
  const building = buildsPhase($, w, 3, 20_000, 45_000)
  await waited(w, building)
  await w.clock.advance(MINUTE)
  expect([w.files[COCKPIT]!.text, w.logs]).toEqual([ZEROS, [UNREAD_PROJECT]])
  const pane = await paneOf($)
  await pressSlowly(pane, w, 'plan-next')
  // The press has answered; the file is tried a few times more before it is written anew.
  await w.clock.advance(5000)
  expect([await shownTitle(pane), pickedOf(w)]).toEqual(['Other plan', { '/repo': SECOND }])
  expect(asides(w)).toEqual([[`${COCKPIT}.broken-<then>-s1`, ZEROS]])
  expect(w.logs.length).toBe(2)
})

test('project: a file that goes bad while the session is open leaves what it knew, and the next step to another plan keeps the rest', async ($, on) => {
  const w = world(on, { files: TWO_PLANS })
  setSizes(w, { '/repo': [{ plan: D1, phases: { 1: { tokens: 50_000, done: true } } }] })
  const pane = await opened($)
  put(w, COCKPIT, '{"picked":')
  await w.clock.advance(5000)
  await pressSlowly(pane, w, 'plan-next')
  // The press has answered; the file is tried a few times more before it is written anew.
  await w.clock.advance(5000)
  expect([pickedOf(w), sizesOf(w)]).toEqual([{ '/repo': SECOND }, [{ plan: D1, phases: { 1: { tokens: 50_000, done: true } } }]])
})

test('project: two sessions that write the file at the same moment lose nothing', async ($, on) => {
  const w = world(on, { files: TWO_PLANS })
  const pane = await opened($)
  w.onWrite = () => setSizes(w, { '/repo': [{ plan: D1, phases: { 1: { tokens: 50_000, done: true } } }] })
  await pane.press({ key: 'plan-next' })
  expect([pickedOf(w), sizesOf(w).length]).toEqual([{ '/repo': SECOND }, 1])
})

test('project: once Git has cleaned the folder away it is made anew, hidden as before', async ($, on) => {
  const w = world(on, { files: TWO_PLANS })
  const pane = await opened($)
  for (const path of inState(w)) delete w.files[path]
  w.dirs.delete(STATE)
  await w.clock.advance(5000)
  await pane.press({ key: 'plan-next' })
  expect([inState(w), pickedOf(w)]).toEqual([[`${STATE}/.gitignore`, COCKPIT], { '/repo': SECOND }])
})

const IGNORE = `${STATE}/.gitignore`
for (const [name, text, after] of [['zeros', '\0\0', '*\n'], ['nothing', '', '*\n'], ['the owner\'s own patterns', 'runs/\n', 'runs/\n']] as const) {
  test(`project: its .gitignore holds ${name}: ${after === text ? 'it stays' : 'that hides nothing, as a power cut leaves it, and it is written anew'} (D2)`, async ($, on) => {
    const w = world(on, { files: TWO_PLANS })
    put(w, IGNORE, text)
    const pane = await opened($)
    await pane.press({ key: 'plan-next' })
    expect([w.files[IGNORE]!.text, pickedOf(w)]).toEqual([after, { '/repo': SECOND }])
  })
}

test('project: a .gitignore that a full disk left empty is written with the next change of the same session (D2)', async ($, on) => {
  const w = world(on, { files: TWO_PLANS })
  w.failWrite = IGNORE
  const pane = await opened($)
  expect(inState(w)).toEqual([COCKPIT])
  // The refused write had made the file.
  put(w, IGNORE, '')
  w.failWrite = false
  await pane.press({ key: 'plan-next' })
  expect([w.files[IGNORE]!.text, pickedOf(w)]).toEqual(['*\n', { '/repo': SECOND }])
})

// ---- A checkout's auto runs stand with the project too (D2, D3, D5 to D7b) ----

const RUNS = `${STATE}/runs/main.json`
const COPY = `${STATE}/runs/main.last.json`
const OTHERS = { [D1]: UNMARKED, [SECOND]: OTHER('Other plan') }
/** The runs in a file of the cockpit's: each plan with its state, the checkout's own first, then those set aside. */
const inFile = (w: World, path = RUNS) => {
  const { run: own, aside = {} } = keptIn(w, path)
  return [own, ...(Object.values(aside) as any[])].map(one => (one ? [one.plan, one.state] : null))
}
/** What the owner was told, but for the moment in the name of a copy. */
const told = (w: World) => w.logs.map(one => one.replace(/-\d{8}-\d{6}-/g, '-<then>-'))
const anew = (path: string, id = 's1') => `${path} could not be read and was written anew. What stood in it is kept as ${path}.broken-<then>-${id}.`
const ON_ELSEWHERE = 'A run is on in another session.'
/** The owner starts D1 as an auto run by the command. */
async function starts($: any, w: World, path = D1): Promise<string> {
  const said = answered($, `run ${path}`)
  await waited(w, said)
  await w.clock.advance(SETTLE)
  return said
}

test('runs: a run stands in a file of its checkout, with a copy of its last change beside it, and nothing goes into the store (A1, D6)', async ($, on) => {
  const w = await started($, on)
  expect([inState(w), inFile(w), w.stored]).toEqual([[`${STATE}/.gitignore`, RUNS, COPY], [[D1, 'running']], {}])
  const copied = w.files[COPY]!.text
  expect(copied).toBe(w.files[RUNS]!.text)
  // The minute's stamp is no change: it is the write that a power cut hits.
  await w.clock.advance(2 * MINUTE)
  expect([record(w).stampedAt - NOW > MINUTE, w.files[COPY]!.text]).toEqual([true, copied])
  await turn($, w, 'Auto run stopped: it needs a key.')
  expect([inFile(w), inFile(w, COPY)]).toEqual([[[D1, 'stopped']], [[D1, 'stopped']]])
})

test('runs: one in a worktree stands in the main checkout\'s folder, made there though that one has no plan of dforge\'s (D2, R14)', async ($, on) => {
  const w = await runSession($, on)
  makesWorktree(w)
  for (const path of Object.keys(w.files)) if (path.startsWith('/repo/docs/')) delete w.files[path]
  for (const dir of [...w.dirs]) if (dir.startsWith('/repo/docs')) w.dirs.delete(dir)
  stands(w, WORKTREE)
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([inFile(w, runsFileOf(WORKTREE)), Object.keys(w.files).filter(path => path.startsWith(`${WORKTREE}/.dforge`))]).toEqual([[[D1, 'running']], []])
})

test('runs: a submodule, whose .git is a file, is its own main checkout, as the engine names it (R8)', async ($, on) => {
  const w = await runSession($, on, { detect: detect({ mainRoot: '/repo' }) })
  w.dirs.delete('/repo/.git')
  put(w, '/repo/.git', 'gitdir: ../.git/modules/repo\n')
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([w.logs, inFile(w)]).toEqual([[], [[D1, 'running']]])
})

test('runs: what a later dforge keeps in the file stays, whatever a run becomes', async ($, on) => {
  const w = await runSession($, on)
  put(w, RUNS, JSON.stringify({ run: null, aside: {}, later: { a: 1 } }))
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect([inFile(w), keptIn(w, RUNS).later]).toEqual([[[D1, 'stopped']], { a: 1 }])
})

test('runs: one in a state that a later dforge gave it is on in that session while it is stamped, and is left as it stands; then it is closed (A3.42)', async ($, on) => {
  const theirs = { ...DEAD, state: 'paused', stampedAt: NOW - MINUTE, until: NOW + HOUR }
  const w = world(on, { files: MIDWAY, status: CLEAN })
  setRuns(w, { '/repo': theirs })
  await sessionStart($, START)
  const pane = await paneOf($)
  await w.clock.advance(1000)
  expect((await rowText(pane, 'plans')).join('\n')).toContain('auto run in another session')
  expect(await answered($, 'run')).toBe(ON_ELSEWHERE)
  expect(await starts($, w)).toBe(`Auto run not started: ${ON_ELSEWHERE}`)
  expect([w.clears, keptIn(w, RUNS).run]).toEqual([0, theirs])
  await passes(w, 3 * MINUTE)
  await answered($, 'run')
  await w.clock.advance(0)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(5000)
  expect([inFile(w), record(w).owner]).toEqual([[[D1, 'running']], 'n1'])
})

/** The record of a run whose session a power cut ended: its file is zeros, written at `writtenAt`, its copy as the last change left it. */
const cutShort = (w: World, writtenAt: number) => {
  const at = writtenAt - 9 * MINUTE
  put(w, COPY, JSON.stringify({ run: { ...DEAD, state: 'running', stampedAt: at }, aside: { [SECOND]: OLD_RUN } }), at)
  put(w, RUNS, ZEROS, writtenAt)
  return at
}
const hm = (at: number) => [new Date(at).getHours(), new Date(at).getMinutes()].map(n => String(n).padStart(2, '0')).join(':')

test('runs: a record cut short: for three minutes nobody starts beside it, then its copy reads as stopped and Go on takes it up (D6, R3)', async ($, on) => {
  const w = world(on, { files: MIDWAY, status: CLEAN })
  const copiedAt = cutShort(w, NOW - MINUTE)
  await startsSlowly($, w)
  await w.clock.advance(1000)
  const pane = await paneOf($)
  expect((await rowText(pane, 'plans')).join('\n')).toContain('auto run in another session')
  expect(w.logs).toEqual([`${RUNS} cannot be read. The auto runs of this checkout are shown as ${COPY} has them, from ${hm(copiedAt)}.`])
  expect(await answered($, 'run')).toBe(ON_ELSEWHERE)
  expect(await starts($, w)).toBe(`Auto run not started: ${ON_ELSEWHERE}`)
  expect([w.clears, w.logs.slice(1)]).toEqual([0, []])
  await passes(w, 3 * MINUTE)
  expect((await rowText(pane, 'plans')).join('\n')).toContain('stopped')
  expect([w.files[RUNS]!.text, asides(w)]).toEqual([ZEROS, []])
  await answered($, 'run')
  await w.clock.advance(0)
  await pressSlowly(pane, w, 'run-fresh')
  await w.clock.advance(5000)
  expect([inFile(w), record(w).owner, asides(w)]).toEqual([[[D1, 'running'], [SECOND, 'stopped']], 'n1', [[`${RUNS}.broken-<then>-s1`, ZEROS]]])
  expect(told(w).at(-1)).toBe(anew(RUNS))
})

test('runs: a Stop pressed while the copy stands in for a run that may be on is written where that session reads it (R3, R7)', async ($, on) => {
  const w = world(on, { files: MIDWAY, status: CLEAN })
  cutShort(w, NOW - MINUTE)
  await startsSlowly($, w)
  const said = answered($, 'stop')
  await waited(w, said)
  expect([await said, inFile(w), record(w).kind]).toEqual(['Auto run stopped.', [[D1, 'stopped'], [SECOND, 'stopped']], 'owner'])
})

test('runs: a run set aside, dismissed while the copy stands in for a run that may be on: that run goes into the file as the copy has it (R3, R7)', async ($, on) => {
  const w = world(on, { files: OTHERS, status: CLEAN })
  const [mine, copiedAt] = [{ ...OLD_RUN, plan: D1 }, NOW - 9 * MINUTE]
  put(w, COPY, JSON.stringify({ run: mine, aside: { [SECOND]: OLD_RUN } }), copiedAt)
  put(w, RUNS, ZEROS, NOW - MINUTE)
  await startsSlowly($, w)
  await w.clock.advance(1000)
  const pane = await paneOf($)
  await pane.press({ key: 'plan-next' })
  expect((await rowText(pane, 'plans')).join('\n')).toContain('⏳ run set aside')
  await pressSlowly(pane, w, 'run-dismiss')
  await w.clock.advance(1000)
  expect([inFile(w), record(w), inFile(w, COPY)]).toEqual([[[D1, 'stopped']], mine, [[D1, 'stopped']]])
})

test('runs: the session that holds a run whose record breaks writes it anew at its next beat, from what it knew (D5, R3)', async ($, on) => {
  const w = await started($, on)
  setRuns(w, { ...runsOf(w), [`/repo#aside:${SECOND}`]: OLD_RUN })
  await w.clock.advance(1000)
  put(w, RUNS, ZEROS)
  put(w, COPY, ZEROS)
  await w.clock.advance(2000)
  expect(w.logs).toEqual([])
  await passes(w, 2 * MINUTE)
  expect([inFile(w), record(w).owner, asides(w), told(w)]).toEqual([[[D1, 'running'], [SECOND, 'stopped']], 'n1', [[`${RUNS}.broken-<then>-n1`, ZEROS]], [anew(RUNS, 'n1')]])
  expect(inFile(w, COPY)).toEqual([[D1, 'running'], [SECOND, 'stopped']])
  // The run itself saw nothing of it.
  await turn($, w, READY, 'answer', () => builds(w))
  expect([w.clears, record(w).owner]).toEqual([2, 'n2'])
})

test('runs: a record that breaks again after it was mended is told of again', async ($, on) => {
  const w = world(on)
  await opened($)
  const unread = async () => {
    put(w, RUNS, ZEROS)
    await w.clock.advance(3000)
    return w.logs.filter(one => one.includes('cannot be read')).length
  }
  expect(await unread()).toBe(1)
  setRuns(w, { '/repo': OLD_RUN })
  await w.clock.advance(1000)
  expect(await unread()).toBe(2)
})

test('Fetch remote: none is made while nobody can tell whether an auto run is on', LONG, async ($, on) => {
  const w = world(on, { fetchedAt: NOW - 14 * MINUTE, options: { fetch: true } })
  put(w, RUNS, ZEROS, NOW + MINUTE)
  await startsSlowly($, w)
  await w.clock.advance(2 * MINUTE)
  expect(w.fetches.length).toBe(0)
  await w.clock.advance(4 * MINUTE)
  expect(w.fetches.length).toBe(1)
})

test('runs: with no copy either nobody knows of a run: none starts for three minutes, then one does, from nothing, and both files are named (R7)', async ($, on) => {
  const w = world(on, { files: { [D1]: UNMARKED }, status: CLEAN })
  put(w, RUNS, ZEROS, NOW - MINUTE)
  put(w, COPY, ZEROS, NOW - MINUTE)
  await startsSlowly($, w)
  const said = `${RUNS} cannot be read, nor its copy, ${COPY}. Until it can be, or you start an auto run here, no earlier one of this checkout is known.`
  expect(await starts($, w)).toBe(`Auto run not started: ${RUNS} cannot be read and was written a moment ago, so an auto run may be on here in another session: three minutes will tell.`)
  await w.clock.advance(3 * MINUTE)
  expect([w.clears, w.files[RUNS]!.text, w.logs]).toEqual([0, ZEROS, [said]])
  await starts($, w)
  await w.clock.advance(5000)
  expect([inFile(w), asides(w).length, told(w)]).toEqual([[[D1, 'running']], 1, [said, anew(RUNS)]])
})

test('runs: a plan kept to follow a run does not start over a record that cannot be read (R7)', async ($, on) => {
  const w = await oldRunSession($, on)
  w.cockpitSays = 'Go on with it first'
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  put(w, `${FOLDER}/2026-12-01-other.verify.md`, REPORT_TEXT.replace(D1, SECOND))
  // The record of the run that finished is whole in its copy, and cut in its file.
  let hasFinished = false
  w.failProject = runs => {
    if (runs['/repo']?.state === 'finished') hasFinished = true
    return false
  }
  await says($, w, 'busy')
  await mainStep($)
  await turnEnd($, { ...TURN, answer: 'Verified.' })
  await says($, w, 'idle')
  for (let n = 0; n < 40 && !hasFinished; n += 1) await w.clock.advance(50)
  put(w, RUNS, ZEROS)
  await w.clock.advance(5000)
  expect([hasFinished, w.clears, w.files[RUNS]!.text, w.logs.at(-1)]).toEqual([true, 1, ZEROS, 'Auto run not started: the auto runs on record here cannot be read.'])
})

/** Git cleans everything away that it does not keep, as `git clean -fdx` does. */
const cleans = (w: World) => {
  for (const path of Object.keys(w.files)) if (path.startsWith(`${STATE}/`)) delete w.files[path]
  for (const dir of [...w.dirs]) if (dir.startsWith(STATE)) w.dirs.delete(dir)
}
const WENT = `${RUNS} had gone, as \`git clean -fdx\` takes it. The auto run goes on, and its record was written anew.`

test('runs: Git cleans the record of a live run away: its session writes it anew within a second, the runs set aside too, and says so once (D7, R4)', async ($, on) => {
  const w = await started($, on)
  setRuns(w, { ...runsOf(w), [`/repo#aside:${SECOND}`]: OLD_RUN })
  await w.clock.advance(1000)
  const before = w.files[RUNS]!.text
  cleans(w)
  await w.clock.advance(1000)
  expect([w.files[RUNS]!.text, w.files[COPY]!.text, inState(w), w.logs]).toEqual([before, before, [`${STATE}/.gitignore`, RUNS, COPY], [WENT]])
  cleans(w)
  await w.clock.advance(1000)
  expect([w.files[RUNS]!.text, w.logs]).toEqual([before, [WENT]])
})

test('runs: a turn that cleans the record away is judged all the same, and the next session joins (D7, R4)', async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => {
    builds(w)
    cleans(w)
  })
  expect([w.clears, record(w).owner, record(w).state, w.logs]).toEqual([2, 'n2', 'running', [WENT]])
})

for (const [name, breaks, said] of [
  ['taken away by Git', cleans, () => WENT],
  ['cut short', (w: World) => put(w, RUNS, ZEROS), () => anew(RUNS, 'n1')],
] as [string, (w: World) => void, () => string][]) {
  test(`runs: a record ${name} while the conversation is cleared for a first start: the run starts all the same, and the owner is told (D7, R4)`, async ($, on) => {
    const w = await runSession($, on)
    w.onClear = async () => breaks(w)
    await picks($, w, 'Auto run')
    const ends = turn($, w, 'The cockpit starts it.')
    await waited(w, ends)
    await w.clock.advance(5000)
    expect([w.clears, w.prompts.length, inFile(w), record(w)?.owner, told(w)]).toEqual([1, 1, [[D1, 'running']], 'n1', [said()]])
  })
}

test('runs: a record that another session writes in the place of one that has gone is left alone (D7, R4)', async ($, on) => {
  const w = await started($, on)
  cleans(w)
  w.onWrite = () => setRuns(w, { '/repo': LIVE })
  await w.clock.advance(1000)
  expect([record(w).owner, w.logs]).toEqual(['theirs', []])
})

test('runs: Git takes the record away in the middle of a change: the run goes on from what stood there, hidden as before (D7, R4)', async ($, on) => {
  const w = await started($, on)
  setRuns(w, { ...runsOf(w), [`/repo#aside:${SECOND}`]: OLD_RUN })
  await w.clock.advance(1000)
  w.onWrite = () => cleans(w)
  await w.clock.advance(MINUTE)
  const both = [[D1, 'running'], [SECOND, 'stopped']]
  expect([inFile(w), inFile(w, COPY), w.logs]).toEqual([both, both, []])
  // The next write, a minute later at most, finds that Git sees the folder.
  await w.clock.advance(MINUTE)
  expect(inState(w)).toEqual([`${STATE}/.gitignore`, RUNS, COPY])
  await turn($, w, READY, 'answer', () => builds(w))
  expect([w.clears, record(w).owner]).toEqual([2, 'n2'])
})

test('runs: only a run that is on comes back: none that was stopped or dismissed, and none into a checkout that is gone (D7, R4)', async ($, on) => {
  const w = await started($, on)
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  cleans(w)
  await w.clock.advance(MINUTE)
  expect([inState(w), await answered($, 'stop')]).toEqual([[], 'No auto run and no landing is on here.'])
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  cleans(w)
  w.dirs.delete('/repo')
  await w.clock.advance(MINUTE)
  expect([inState(w), w.logs]).toEqual([[], []])
})

for (const folder of [STATE, `${STATE}/runs`]) {
  test(`runs: none starts where ${folder} is a link, and the refusal says so (D7a)`, async ($, on) => {
    const w = await runSession($, on, { real: { [folder]: '/elsewhere/state' } })
    await starts($, w)
    expect([w.logs, w.clears, w.calls.filter(call => call.startsWith('write ') && !call.startsWith(`write ${HOME}/`))]).toEqual([[`Auto run not started: ${folder} is a link, and the cockpit keeps nothing behind one.`], 0, []])
  })
}

const LIVE = { ...LIVE_THERE, stampedAt: NOW }

test('runs: two profiles that start at the same moment: the one whose claim was written over gives way (D7b)', async ($, on) => {
  const w = await runSession($, on, { files: OTHERS })
  w.onWritten = () => setRuns(w, { '/repo': LIVE })
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([w.logs, w.clears, w.prompts, record(w).owner]).toEqual([[`Auto run not started: ${ON_ELSEWHERE}`], 0, [], 'theirs'])
  // A Go on gives way in the same words as to one that came first.
  setRuns(w, { '/repo': { ...OLD_RUN, plan: D1 } })
  w.onWritten = () => setRuns(w, { '/repo': { ...LIVE, plan: D1 } })
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([w.logs.at(-1), w.clears, record(w).owner]).toEqual(['Auto run not started: it is no longer stopped.', 0, 'theirs'])
})

test('runs: a Stop that the stamp of a session under another profile goes over is written once more (D7b)', async ($, on) => {
  const w = await runSession($, on, { files: OTHERS })
  setRuns(w, { '/repo': LIVE })
  w.onWritten = () => setRuns(w, { '/repo': { ...LIVE, stampedAt: NOW + 5 } })
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect([record(w).state, record(w).kind, record(w).owner]).toEqual(['stopped', 'owner', 'theirs'])
})

test('runs: a copy that the disk does not take is written with the next beat, and the run is none the worse (R12)', async ($, on) => {
  const w = await runSession($, on)
  w.failWrite = COPY
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([inFile(w), COPY in w.files, w.prompts.length, w.logs]).toEqual([[[D1, 'running']], false, 1, []])
  w.failWrite = false
  await w.clock.advance(MINUTE)
  expect(inFile(w, COPY)).toEqual([[D1, 'running']])
  // After a stop no run is followed any more: the beat goes on for the copy alone.
  w.failWrite = COPY
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect(inFile(w, COPY)).toEqual([[D1, 'running']])
  w.failWrite = false
  await w.clock.advance(MINUTE)
  expect(inFile(w, COPY)).toEqual([[D1, 'stopped']])
  // Nor after a Dismiss, whether this session held the run or not.
  for (const run of [undefined, { ...OLD_RUN, owner: 'gone' }]) {
    if (run !== undefined) setRuns(w, { '/repo': run })
    w.failWrite = COPY
    expect(await answered($, 'stop')).toBe('Auto run dismissed.')
    expect([inFile(w), inFile(w, COPY)]).toEqual([[null], [[D1, 'stopped']]])
    w.failWrite = false
    await w.clock.advance(MINUTE)
    expect(inFile(w, COPY)).toEqual([null])
    put(w, COPY, JSON.stringify({ run: { ...OLD_RUN, plan: D1 } }))
  }
})

const NOT_NAMED = `Git does not say which repository ${WORKTREE} belongs to.`

test('runs: in a worktree whose main checkout Git does not name none starts, and nothing is written (R8)', async ($, on) => {
  const w = await runSession($, on)
  makesWorktree(w)
  w.sessionRoot = WORKTREE
  w.failVcs = true
  setRuns(w, { [WORKTREE]: { ...LIVE, plan: D1 } })
  const before = w.files[runsFileOf(WORKTREE)]!.text
  expect([await starts($, w), w.clears]).toEqual([`Auto run not started: ${NOT_NAMED}`, 0])
  expect(await answered($, 'stop')).toBe(`Not stopped: ${NOT_NAMED}`)
  expect([w.files[runsFileOf(WORKTREE)]!.text, Object.keys(w.files).filter(path => path.startsWith(`${WORKTREE}/.dforge`))]).toEqual([before, []])
})

test('runs: a worktree that is a link: the main checkout\'s pane finds the run that its session keeps (R13)', async ($, on) => {
  const w = await runSession($, on, { detect: MAIN_COPY, real: { [WORKTREE]: '/elsewhere/tree' } })
  inWorktree(w)
  w.agentsList = [BG_SESSION]
  put(w, `${STATE}/runs/${checkoutName('/repo', '/elsewhere/tree')}.json`, JSON.stringify({ run: { ...RUN, owner: '5f3a9c1e-0000' }, aside: {} }))
  await answered($, '')
  await w.clock.advance(5000)
  expect((await rowText(await paneOf($), 'plans')).join('\n')).toContain('▶ auto run · session 2 of 3 · in the background')
})

test('runs: a session that knows its worktree goes on with its run while Git does not answer (R8)', async ($, on) => {
  const w = await startedThere($, on)
  // What its start said of the landing is not of Git.
  w.logs.length = 0
  w.failVcs = true
  await turn($, w, READY, 'answer', () => {
    put(w, `${WORKTREE}/${D1}`, IN_WORKTREE(PLAN_TEXT))
    put(w, `${WORKTREE}/${NOTE}`, NOTE_TEXT, NOW + 30 * DAY)
  })
  const joinedAt = recordAt(w, WORKTREE).stampedAt
  await w.clock.advance(MINUTE)
  expect([w.clears, w.logs]).toEqual([2, []])
  expect([recordAt(w, WORKTREE).state, recordAt(w, WORKTREE).owner, recordAt(w, WORKTREE).stampedAt > joinedAt]).toEqual(['running', 'n2', true])
})

// ---- What each profile's old store gives (D12) ----

const NEVER = { openAtStart: 'never' }
const GAVE_WAY = `this profile's own settings gave way to ${SETTINGS}, which every profile shares now: `

test('taking over: each profile gives the options that the file lacks, once, and one line names those that gave way (A4)', async ($, on) => {
  const w = world(on)
  // A profile in which nothing was ever set starts first.
  await startsAs($, w, 'p1', {})
  expect([SETTINGS in w.files, 'givenAt' in w.stored]).toEqual([false, false])
  const working = { budget: 35, hidden: ['repo'] }
  await startsAs($, w, 'p2', { ...working })
  expect([optionsSet(w), w.logs]).toEqual([{ budget: 35, hidden: ['repo'] }, []])
  // An older dforge of that profile goes on by its store.
  expect(w.stored).toMatchObject({ ...working, givenAt: expect.any(Number) })
  await startsAs($, w, 'p3', { budget: 60, hidden: ['repo'], ...NEVER })
  expect(optionsSet(w)).toEqual({ budget: 35, hidden: ['repo'], openAtStart: 'never' })
  expect(w.logs).toEqual([`${GAVE_WAY}handoff budget 35% (was 60%).`])
  // At that very start what it gives holds already.
  expect(w.isPaneUp).toBe(false)
  await startsAs($, w, 'p4', { fetch: false, limits: true })
  await startsAs($, w, 'p5', { collapsed: ['plans'] })
  expect(optionsSet(w)).toEqual({ budget: 35, hidden: ['repo'], openAtStart: 'never', fetch: false, limits: true, collapsed: ['plans'] })
  expect(w.logs.length).toBe(1)
})

test('taking over: a profile gives once, whatever its store says later', async ($, on) => {
  const w = world(on)
  await startsAs($, w, 's1', { budget: 35 })
  expect(optionsSet(w)).toEqual({ budget: 35 })
  // An older session of the same profile presses, and the file goes its own way.
  const store = { ...w.stored, budget: 90, limits: false }
  leaves(w, { budget: 40 })
  await startsAs($, w, 's2', store)
  delete w.files[SETTINGS]
  await startsAs($, w, 's3', store)
  expect([SETTINGS in w.files, w.logs]).toEqual([false, []])
})

test('taking over: none after a Reset, and nothing is said', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await pane.press({ key: 'options-reset' })
  await pane.press({ key: 'reset-confirm' })
  await startsAs($, w, 'p2', { budget: 35, hidden: ['repo'] })
  expect([optionsSet(w), w.logs, await headline(pane, 'repo')]).toEqual([{ reset: true }, [], '● dirty'])
  expect(w.stored.givenAt).toEqual(expect.any(Number))
})

test('taking over: a store that cannot be read is told of once, by its file, and asked again at the next start (A3)', async ($, on) => {
  const w = world(on)
  w.isStoreBroken = true
  // Nobody would read the line of a session that nobody sees: it is left to the next one.
  await startsAs($, w, 'p0', { budget: 35 }, { ...START, surface: null, isInteractive: false })
  expect(w.logs).toEqual([])
  await startsAs($, w, 'p1', { budget: 35 })
  expect([SETTINGS in w.files, w.isPaneUp, w.logs]).toEqual([false, true, [storeUnread()]])
  await startsAs($, w, 'p1b', { budget: 35 })
  w.isStoreBroken = false
  await startsAs($, w, 'p1c', { budget: 35 })
  expect([optionsSet(w), w.logs]).toEqual([{ budget: 35 }, [storeUnread()]])
})

for (const [whose, configDir, folder] of [
  ['of a profile', 'C:\\Users\\dev\\.claude-work\\', 'C:/Users/dev/.claude-work'],
  ['of the home folder', '', `${HOME}/.claude`],
] as const) {
  test(`taking over: a store that the host refuses without its file's name is told of by the folder ${whose} (A3)`, async ($, on) => {
    const w = world(on, { env: { HOME, CLAUDE_CONFIG_DIR: configDir }, isStoreBroken: true, storeSays: 'not now' })
    // Git does not say whose checkout this is, so only what goes over to the settings asks the store.
    w.failStat.add('/repo/.git')
    w.failVcs = true
    await sessionStart($, START)
    expect(w.logs).toEqual([storeUnread(`dforge's file in ${folder}/plugins/store/`)])
  })
}

test('taking over: a store that cannot be read is told of too where the look for the picks alone meets it (A3)', async ($, on) => {
  const w = world(on, { isStoreBroken: true })
  // Nothing is added to settings that cannot be read, nor is a store asked for runs beside a record that may be one's at work.
  for (const path of [SETTINGS, RUNS]) put(w, path, ZEROS)
  await startsSlowly($, w)
  expect(w.logs).toContain(storeUnread())
})

test('taking over: nothing goes into a settings file that cannot be read; the next start gives', async ($, on) => {
  const w = world(on)
  put(w, SETTINGS, ZEROS)
  await startsAs($, w, 'p1', { budget: 35 })
  expect([w.files[SETTINGS]!.text, asides(w), 'givenAt' in w.stored]).toEqual([ZEROS, [], false])
  leaves(w, { limits: false })
  await startsAs($, w, 'p1b', w.stored)
  expect(optionsSet(w)).toEqual({ limits: false, budget: 35 })
})

test('taking over: a disk that takes no file leaves the options in force in this session, and is asked again', async ($, on) => {
  const w = world(on)
  w.failWrite = true
  await startsAs($, w, 'p1', { budget: 35, ...NEVER })
  await w.clock.advance(30_000)
  await mainStep($)
  expect([w.isPaneUp, w.said()[0], 'givenAt' in w.stored]).toEqual([false, noted(35, '350k'), false])
  w.failWrite = false
  await startsAs($, w, 'p1b', w.stored)
  expect(optionsSet(w)).toEqual({ budget: 35, openAtStart: 'never' })
})

test('taking over: with no home folder a profile\'s options hold in each of its sessions anew, and a press in that session alone', async ($, on) => {
  const w = world(on, { env: {}, stored: { budget: 35, ...NEVER, givenAt: 5 } })
  const held = heldOptions(on)
  await sessionStart($, START)
  await mainStep($)
  expect([w.isPaneUp, w.said()[0]]).toEqual([false, noted(35, '350k')])
  const pane = await inSettings($)
  const budget = async () => (await pane.find({ key: 'budget-value' }))?.text.trim()
  await pane.press({ key: 'budget-raise' })
  expect(await budget()).toBe('40%')
  held.isEmpty = true
  await startsAs($, w, 's2', w.stored)
  await pane.press({ key: 'pane-settings' })
  expect([await budget(), w.stored, w.logs]).toEqual(['35%', { budget: 35, ...NEVER, givenAt: 5 }, []])
})

test('taking over: with no home folder a press stays when the plugin is loaded anew in its session, and through a clear after that (D8)', async ($, on) => {
  const w = world(on, { env: {}, stored: { budget: 35, givenAt: 5 } })
  const held = heldOptions(on)
  const pane = await inSettings($)
  const budget = async () => (await pane.find({ key: 'budget-value' }))?.text.trim()
  await pane.press({ key: 'budget-raise' })
  // A fresh load of the plugin raises the start again, and what it had drawn still stands.
  await sessionStart($, START)
  await pane.press({ key: 'pane-settings' })
  expect(await budget()).toBe('40%')
  // A clear raises none, and empties it.
  held.isEmpty = true
  w.sessionId = 's2'
  await w.clock.advance(1000)
  expect([await budget(), w.logs]).toEqual(['40%', []])
})

test('taking over: a session that nobody sees goes by its profile\'s options and leaves the giving to one that is seen', async ($, on) => {
  const w = world(on, { options: { budget: 60 } })
  await startsAs($, w, 'p1', { budget: 35, limits: false }, { ...START, surface: null, isInteractive: false })
  const pane = await paneOf($)
  await pane.press({ key: 'pane-settings' })
  expect([await label(pane, 'option-limits'), optionsSet(w), 'givenAt' in w.stored, w.logs]).toEqual(['· shown in Account', { budget: 60 }, false, []])
})

const GONE_TREE = '/repo/.claude/worktrees/2026-12-01-gone'
const OLDER = {
  plans: { '/repo': SECOND, '/other': D1 },
  sizes: { '/repo': [{ plan: D1, phases: { 1: { tokens: 50_000, done: true } } }], [GONE_TREE]: [{ plan: SECOND, phases: { 1: { tokens: 90_000, done: true } } }], '/other': [] },
  fetched: { '/repo/.git': NOW - HOUR, '/other/.git': 5 },
}

test('taking over: the pick, the sizes of every checkout of the project, a removed one\'s too, and the last fetch go into its file and out of the store (D12, R15)', async ($, on) => {
  const w = world(on, { ...BEHIND_MAIN, files: TWO_PLANS, stored: { ...OLDER }, fetchedAt: null })
  const pane = await opened($)
  // It shows at the first look, whatever becomes of the file.
  expect(await shownTitle(pane)).toBe('Other plan')
  expect(await repoRows(pane)).toContain('fetched 1h ago')
  await w.clock.advance(1000)
  expect([pickedOf(w), fetchedOf(w), sizesOf(w).map((one: any) => one.plan)]).toEqual([{ '/repo': SECOND }, { '/repo/.git': NOW - HOUR }, [D1, SECOND]])
  expect(await planner($)).toContain('the last 2 phases built in this repository took 70k tokens in the middle and 90k at most')
  // What is another project's stays for that one.
  expect(w.stored).toEqual({ plans: { '/other': D1 }, sizes: { '/other': [] }, fetched: { '/other/.git': 5 } })
  expect(w.logs).toEqual([])
})

test('taking over: what the project\'s file has already stands, and a second profile adds what it lacks', async ($, on) => {
  const w = world(on, { files: TWO_PLANS })
  setPicked(w, { '/repo': D1 })
  setSizes(w, { '/repo': [{ plan: D1, phases: { 1: { tokens: 60_000, done: true } } }] })
  await startsAs($, w, 'p2', { ...OLDER })
  expect([pickedOf(w), sizesOf(w)]).toEqual([{ '/repo': D1 }, [{ plan: SECOND, phases: { 1: { tokens: 90_000, done: true } } }, { plan: D1, phases: { 1: { tokens: 60_000, done: true } } }]])
  expect(Object.keys(w.stored.plans as object)).toEqual(['/other'])
})

test('taking over: a store that keeps what was taken is asked again by the next session, and nothing is doubled (R2)', async ($, on) => {
  const w = world(on, { files: TWO_PLANS, stored: { ...OLDER } })
  w.failStore = always
  await startsSlowly($, w)
  await w.clock.advance(5000)
  expect([pickedOf(w), Object.keys(w.stored.plans as object)]).toEqual([{ '/repo': SECOND }, ['/repo', '/other']])
  const pane = await paneOf($)
  await pane.press({ key: 'plan-next' })
  const written = w.files[COCKPIT]!.text
  w.failStore = null
  await startsAs($, w, 's2', w.stored)
  await w.clock.advance(1000)
  expect([w.files[COCKPIT]!.text, w.stored]).toEqual([written, { plans: { '/other': D1 }, sizes: { '/other': [] }, fetched: { '/other/.git': 5 } }])
})

test('taking over: a project\'s file that cannot be read is left alone, what the store holds shows all the same and stays there', async ($, on) => {
  const w = world(on, { files: TWO_PLANS, stored: { ...OLDER } })
  put(w, COCKPIT, ZEROS)
  await startsSlowly($, w)
  await w.clock.advance(5000)
  expect([await shownTitle(await paneOf($)), w.files[COCKPIT]!.text, w.stored.plans]).toEqual(['Other plan', ZEROS, OLDER.plans])
})

// ---- The auto runs that a session of an older dforge keeps in its profile's store (D12) ----

/** The runs of the store: each key with its plan and its state. */
const inStore = (w: World) => Object.entries((w.stored.runs ?? {}) as Record<string, any>).map(([key, one]) => [key, one.plan, one.state])
const IN_OLDER = 'the auto run on record here is in the hands of a session that was opened before dforge was updated: stop it first, or ask again in three minutes.'

test('taking over: a stopped run and one set aside show at once and stay where they are; each goes into the project\'s file, or away, with a press on it (A4, R5)', async ($, on) => {
  const stored = { runs: { '/repo': { ...OLD_RUN, plan: D1, leftFiles: [] }, [ASIDE]: OLD_RUN, '/other': LIVE_THERE } }
  const w = world(on, { files: TWO_PLANS, status: CLEAN, stored })
  w.engine = $
  const pane = await opened($)
  await passes(w, 5 * MINUTE)
  expect((await rowText(pane, 'plans')).join('\n')).toContain('stopped, needs you')
  expect([RUNS in w.files, inStore(w).length]).toEqual([false, 3])
  await answered($, 'run')
  await w.clock.advance(0)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([inFile(w), inStore(w).map(([key]) => key), w.prompts.length]).toEqual([[[D1, 'running']], [ASIDE, '/other'], 1])
  await pane.press({ key: 'plan-next' })
  await pane.press({ key: 'run-dismiss' })
  await w.clock.advance(0)
  expect([inFile(w), inStore(w).map(([key]) => key), w.logs]).toEqual([[[D1, 'running']], ['/other'], [`the auto run of ${SECOND} set aside was dismissed.`]])
})

test('taking over: two versions in one checkout: the run of a session opened before the update shows, holds back every start, and only a Stop goes to it (A4, R1, R5, R10)', async ($, on) => {
  const w = await runSession($, on, { files: { ...OTHERS, [PIECE_PLAN]: { text: OTHER('A third plan'), mtimeMs: NOW - 99_000 } }, status: CLEAN })
  // The project has its file long before that session starts its run.
  setRuns(w, { '/repo': { ...OLD_RUN, plan: D1, leftFiles: [] } })
  const mine = w.files[RUNS]!.text
  await w.clock.advance(MINUTE)
  // The line of a start with the pane closed names it (F3.321).
  expect(w.logs.splice(0).length).toBe(1)
  const theirs = { ...LIVE_THERE, stampedAt: w.clock.now() }
  w.stored.runs = { '/repo': theirs }
  const pane = await paneOf($)
  await pane.press({ key: 'pane-refresh' })
  await w.clock.advance(1000)
  // Its plan says so, and this version's own run waits aside.
  expect((await rowText(pane, 'plans')).join('\n')).toContain('⏳ run set aside')
  await pane.press({ key: 'plan-next' })
  expect((await rowText(pane, 'plans')).join('\n')).toContain('auto run in another session')
  expect(await answered($, 'run')).toBe(ON_ELSEWHERE)
  for (const path of [PIECE_PLAN, D1]) expect(await starts($, w, path)).toBe(`Auto run not started: ${ON_ELSEWHERE}`)
  expect([w.clears, w.logs]).toEqual([0, []])
  expect([w.files[RUNS]!.text, w.stored.runs]).toEqual([mine, { '/repo': theirs }])
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect([w.files[RUNS]!.text, inStore(w)]).toEqual([mine, [['/repo', SECOND, 'stopped']]])
  // That session may still finish its turn; once its next beat says that it has, the run is in nobody's hands.
  expect(await answered($, 'stop')).toBe('Not dismissed: its last session still finishes its turn. Dismiss it once that ends.')
  w.stored.runs = { '/repo': { ...OLD_RUN, stampedAt: w.clock.now() } }
  expect([await answered($, 'stop'), inStore(w), w.files[RUNS]!.text]).toEqual(['Auto run dismissed.', [], mine])
  // What stood behind it is the checkout's run again.
  expect([await answered($, 'stop'), inFile(w)]).toEqual(['Auto run dismissed.', [null]])
})

for (const [name, over] of [
  ['closed a moment ago', { state: 'stopped', kind: 'closed', stampedAt: NOW - 5000 }],
  ['killed four minutes ago', { stampedAt: NOW - 4 * MINUTE }],
] as [string, Record<string, unknown>][]) {
  test(`taking over: a run whose session was ${name} is taken up from the store at once, and is never doubled (A4)`, async ($, on) => {
    const w = await runSession($, on, { status: CLEAN, stored: { runs: { '/repo': { ...LIVE_THERE, plan: D1, leftFiles: [], ...over } } } })
    const pane = await asked($, w)
    await pane.press({ key: 'run-fresh' })
    await w.clock.advance(SETTLE)
    expect([inFile(w), record(w).owner, inStore(w)]).toEqual([[[D1, 'running']], 'n1', []])
  })
}

test('taking over: a wait that an older session carries on by itself, and a run that it may still land, are neither taken up nor written over (R5, R10)', async ($, on) => {
  const w = await runSession($, on, { files: OTHERS, status: CLEAN })
  const theirs = (over: Record<string, unknown>) => void (w.stored.runs = { '/repo': { ...OLD_RUN, kind: undefined, reason: undefined, stampedAt: w.clock.now(), ...over } })
  theirs({ kind: 'limit', limit: 'five_hour', resetsAt: NOW + HOUR, auto: true })
  expect(await answered($, 'run')).toBe(`Auto run not started: ${IN_OLDER}`)
  // Its Stop goes to that session; then nothing of the run goes on there.
  expect([await answered($, 'stop'), inStore(w)]).toEqual(['Auto run stopped.', [['/repo', SECOND, 'stopped']]])
  expect([await answered($, 'stop'), inStore(w)]).toEqual(['Auto run dismissed.', []])
  theirs({ state: 'finished' })
  await starts($, w)
  expect([w.clears, w.logs, inStore(w)]).toEqual([0, [`Auto run not started: ${IN_OLDER}`], [['/repo', SECOND, 'finished']]])
  expect(await answered($, 'stop')).toBe(`Not dismissed: ${IN_OLDER}`)
  await w.clock.advance(4 * MINUTE)
  await starts($, w)
  expect([w.clears, inFile(w), inStore(w)]).toEqual([1, [[D1, 'running']], []])
})

test('taking over: a store that breaks while a start is under way beside an older session\'s run holds nothing back, and is told of in the conversation that the run begins in (A3)', async ($, on) => {
  const w = await runSession($, on, { files: OTHERS, status: CLEAN })
  // The press finds nothing on. Then an older session starts its run, and the start's first look is the one that meets the zeros.
  await answered($, `run ${D1}`)
  w.onMode = () => {
    w.stored.runs = { '/repo': { ...LIVE_THERE, stampedAt: w.clock.now() } }
    w.isStoreBroken = true
  }
  let beforeClear: string[] = []
  w.onClear = async () => void (beforeClear = [...w.logs])
  await w.clock.advance(SETTLE)
  expect([w.clears, inFile(w), beforeClear, w.logs]).toEqual([1, [[D1, 'running']], [], [storeUnread()]])
})

test('taking over: a second profile\'s runs go beside those of the file, each once: of another plan set aside, of the same plan the later one, and the other is named (R2)', async ($, on) => {
  const w = world(on, { files: { ...TWO_PLANS, [PIECE_PLAN]: { text: PIECE_TEXT, mtimeMs: NOW - 99_000 } }, status: CLEAN })
  const at = NOW - 2 * DAY
  setRuns(w, { '/repo': { ...OLD_RUN, plan: D1, stampedAt: at }, [ASIDE]: { ...OLD_RUN, stampedAt: at - HOUR } })
  await startsAs($, w, 'p2', { runs: { '/repo': { ...OLD_RUN, plan: PIECE_PLAN, stampedAt: at - MINUTE }, [ASIDE]: { ...OLD_RUN, owner: 'second', sessions: [{ id: 'second' }], stampedAt: at } } })
  await w.clock.advance(1000)
  expect([inFile(w).sort(), inStore(w)]).toEqual([[[D1, 'stopped'], [SECOND, 'stopped'], [PIECE_PLAN, 'stopped']].sort(), []])
  expect(keptIn(w, RUNS).aside[SECOND].owner).toBe('second')
  expect(w.logs.length).toBe(1)
  expect(w.logs[0]).toStartWith(`two auto runs of ${SECOND} were on record for this checkout. The later one counts; the other, last at work at ${hm(at - HOUR)}`)
})

test('taking over: a run that the file has too is only taken out of the store (R2)', async ($, on) => {
  const w = world(on, { files: TWO_PLANS, status: CLEAN })
  setRuns(w, { '/repo': { ...OLD_RUN, plan: D1 } })
  const before = w.files[RUNS]!.text
  await startsAs($, w, 's1', { runs: { 'd:/elsewhere': LIVE_THERE, '/repo': { ...OLD_RUN, plan: D1 } } })
  expect([w.files[RUNS]!.text, inStore(w).length, w.logs]).toEqual([before, 1, []])
})

test('taking over: what the store does not give up counts no more here, is asked for again after a minute, and is never doubled (R2)', async ($, on) => {
  const w = await runSession($, on, { status: CLEAN, stored: { runs: { '/repo': { ...OLD_RUN, plan: D1, leftFiles: [] } } } })
  let asked = 0
  w.failStore = (_, isRead) => {
    if (!isRead) asked += 1
    return !isRead
  }
  const said = answered($, 'stop')
  await waited(w, said)
  expect([await said, inStore(w).length]).toEqual(['Auto run dismissed.', 1])
  const before = asked
  expect(await answered($, 'stop')).toBe('No auto run and no landing is on here.')
  await w.clock.advance(5000)
  expect(asked).toBe(before)
  w.failStore = null
  await w.clock.advance(2 * MINUTE)
  await answered($, 'stop')
  await w.clock.advance(1000)
  expect([inStore(w), RUNS in w.files]).toEqual([[], false])
})

test('taking over: a run that nobody stamped for a day goes into the file by itself, and one whose plan is over goes for good, told once', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: CLOSED_OTHER }, status: CLEAN, stored: { runs: { '/repo': { ...OLD_RUN, plan: D1, stampedAt: NOW - DAY }, [ASIDE]: { ...OLD_RUN, stampedAt: NOW - DAY } } } })
  await sessionStart($, START)
  await w.clock.advance(2000)
  expect([inFile(w), inStore(w), w.logs]).toEqual([[[D1, 'stopped']], [], [OVER('its plan is closed')]])
})

test('taking over: of two runs whose plans are over the project\'s own goes at once, and that of an older session waits its day (R5)', async ($, on) => {
  const w = world(on, { files: { [D1]: CLOSED(PLAN_TEXT, '2026-12-15 — done'), [SECOND]: CLOSED_OTHER }, status: CLEAN, stored: { runs: { [ASIDE]: OLD_RUN } } })
  setRuns(w, { '/repo': { ...OLD_RUN, plan: D1 } })
  await sessionStart($, START)
  await w.clock.advance(2000)
  expect([inFile(w), inStore(w).length, w.logs]).toEqual([[null], 1, ['the auto run of "Export orders to CSV" is over: its plan is closed.']])
})

test('taking over: a session that nobody sees moves nothing by itself', async ($, on) => {
  const runs = { '/repo': { ...OLD_RUN, plan: D1, stampedAt: NOW - DAY } }
  const w = world(on, { files: TWO_PLANS, status: CLEAN, stored: { runs } })
  await sessionStart($, { ...START, surface: null, isInteractive: false })
  await w.clock.advance(5000)
  expect([RUNS in w.files, w.stored.runs]).toEqual([false, runs])
})

test('taking over: the project\'s file cannot be read: a press on the store\'s run writes it anew, and nothing by itself does (R7)', async ($, on) => {
  const w = world(on, { files: TWO_PLANS, status: CLEAN, stored: { runs: { '/repo': { ...OLD_RUN, plan: D1, stampedAt: NOW - DAY } } } })
  put(w, RUNS, ZEROS, NOW - HOUR)
  await startsSlowly($, w)
  await w.clock.advance(5000)
  expect([w.files[RUNS]!.text, inStore(w).length]).toEqual([ZEROS, 1])
  await answered($, 'run')
  await w.clock.advance(0)
  await pressSlowly(await paneOf($), w, 'run-fresh')
  await w.clock.advance(5000)
  expect([inFile(w), inStore(w), asides(w).length]).toEqual([[[D1, 'running']], [], 1])
})

// ---- A start needs none of it (D9), and says when the pane waits for room (D10) ----

/** Whether the poll runs: a pane that is drawn asks for its folder each second. */
async function ticks(w: World): Promise<boolean> {
  const before = w.calls.length
  await eachSecond(w, MINUTE)
  return w.calls.length - before > 100
}

for (const openAtStart of ['always', 'with-plan']) {
  test(`start: with a store that answers no call the pane opens (${openAtStart}), shows its plan and goes on, and one line names the store (G3.35)`, async ($, on) => {
    const w = world(on, { options: { openAtStart } })
    w.isStoreBroken = true
    await startsSlowly($, w)
    expect([w.isPaneUp, w.logs]).toEqual([true, [storeUnread()]])
    const pane = await paneOf($)
    await w.clock.advance(1000)
    expect(await shownTitle(pane)).toBe('Export orders to CSV')
    expect([await ticks(w), w.logs]).toEqual([true, [storeUnread()]])
  })
}

test('start: a store and a settings file of zeros at once: the pane opens and goes on, and one line is said of each', async ($, on) => {
  const w = world(on)
  put(w, SETTINGS, ZEROS)
  w.isStoreBroken = true
  await startsSlowly($, w)
  expect([w.isPaneUp, await ticks(w), w.logs.sort()]).toEqual([true, true, [storeUnread(), UNREAD].sort()])
  await mainStep($)
  expect(w.said()).toEqual([])
})

test('start: all that the cockpit keeps is zeros, the store too: the pane opens, each file is told of once, and an auto run starts from nothing (A3, R7)', async ($, on) => {
  const w = world(on, { files: { [D1]: UNMARKED }, status: CLEAN })
  for (const path of [SETTINGS, COCKPIT, RUNS, COPY]) put(w, path, ZEROS, NOW - HOUR)
  w.isStoreBroken = true
  await startsSlowly($, w)
  expect([w.isPaneUp, await ticks(w), await shownTitle(await paneOf($))]).toEqual([true, true, 'Export orders to CSV'])
  await w.clock.advance(MINUTE)
  expect(w.logs.map(one => one.split(' cannot be read')[0]).sort()).toEqual([COCKPIT, OLD_STORE, RUNS, SETTINGS].sort())
  await starts($, w)
  await w.clock.advance(5000)
  expect([inFile(w), w.prompts.length, asides(w)]).toEqual([[[D1, 'running']], 1, [[`${RUNS}.broken-<then>-s1`, ZEROS]]])
})

test('start: with no home folder the pane opens and goes on, and nothing is said', async ($, on) => {
  const w = world(on, { env: {} })
  await sessionStart($, START)
  expect([w.isPaneUp, await ticks(w), w.logs]).toEqual([true, true, []])
})

/** What a start asks for, refused until the answer is called. */
const REFUSED: [string, (w: World, on: any) => () => void][] = [
  [
    "the mod's own state",
    (_, on) => {
      let isDown = true
      on('state.get', { plugin: 'dforge', key: ['away', 'view', 'options'] }, (_: unknown, e: any, next: any) => (isDown ? { deny: 'not yet' } : next(e)))
      return () => (isDown = false)
    },
  ],
  [
    "the session's id",
    w => {
      const refuses = () => {
        throw new Error('not yet')
      }
      Object.defineProperty(w, 'sessionId', { configurable: true, get: refuses })
      return () => Object.defineProperty(w, 'sessionId', { value: 's1', writable: true })
    },
  ],
]
for (const [name, refuse] of REFUSED) {
  test(`start: ${name} cannot be read: the pane opens, and is filled once it can (D9)`, async ($, on) => {
    const w = world(on)
    const answer = refuse(w, on)
    await sessionStart($, START)
    expect(w.isPaneUp).toBe(true)
    answer()
    await w.clock.advance(1000)
    expect([await shownTitle(await paneOf($)), await ticks(w)]).toEqual(['Export orders to CSV', true])
  })
}

test('start: the pane opens and is filled though its view cannot be set (G3.35)', async ($, on) => {
  const w = world(on)
  on('state.set', { plugin: 'dforge', key: 'view' }, () => ({ deny: 'not now' }))
  await sessionStart($, START)
  expect(w.isPaneUp).toBe(true)
  await w.clock.advance(1000)
  expect([await shownTitle(await paneOf($)), await ticks(w)]).toEqual(['Export orders to CSV', true])
})

test('start: the poll begins ahead of whatever else may take its time, and fills a pane that is opened later (D9)', async ($, on) => {
  const w = world(on)
  on('state.set', { plugin: 'dforge', key: 'view' }, async (_: unknown, e: any, next: any) => {
    await w.clock.sleep(5000)
    return next(e)
  })
  const starting = $.session.start(START)
  await w.clock.advance(1000)
  expect(w.isPaneUp).toBe(false)
  w.isPaneUp = true
  await w.clock.advance(1000)
  expect(await shownTitle(await paneOf($))).toBe('Export orders to CSV')
  expect(await ticks(w)).toBe(true)
  await starting
})

for (const [openAtStart, isOpen] of [['with-plan', true], ['never', false]] as const) {
  test(`start: with the mod's own state not to be read the settings file still says when the pane opens (${openAtStart}) (D9)`, async ($, on) => {
    const w = world(on, { options: { openAtStart } })
    // Nobody can tell then whether a plan is here: it counts as one.
    on('state.get', { plugin: 'dforge', key: ['options', 'snapshot'] }, () => ({ deny: 'not now' }))
    await sessionStart($, START)
    expect(w.isPaneUp).toBe(isOpen)
  })
}

test('start: a store and a file that fail while the pane is open leave the plan that was picked and the one its run shows', async ($, on) => {
  const w = world(on, { files: TWO_PLANS })
  setPicked(w, { '/repo': SECOND })
  const pane = await opened($)
  expect(await shownTitle(pane)).toBe('Other plan')
  w.isStoreBroken = true
  put(w, COCKPIT, ZEROS)
  put(w, D1, PLAN_TEXT.replace('Streaming writer', 'Streaming writer (done)'))
  await w.clock.advance(1000)
  expect(await shownTitle(pane)).toBe('Other plan')
})

test('start: Always opens the pane at every start, also where the owner had closed it (D11)', async ($, on) => {
  const w = world(on)
  await sessionStart($, START)
  expect([await answered($, ''), w.isPaneUp]).toEqual(['Cockpit closed.', false])
  w.sessionId = 's2'
  await sessionStart($, START)
  expect(w.isPaneUp).toBe(true)
})
test('start: Never keeps the pane closed, with a plan there too, until the command opens it (D11)', async ($, on) => {
  const w = world(on, { options: { openAtStart: 'never' } })
  await sessionStart($, START)
  await w.clock.advance(MINUTE)
  expect([w.isPaneUp, w.logs]).toEqual([false, []])
  await answered($, '')
  expect(w.isPaneUp).toBe(true)
})

const WAITS = 'The cockpit waits for a wider terminal. /dforge:cockpit opens it now.'
const NO_SURFACE = 'no-surface: nothing draws in this session yet'
const NARROW: [string, Partial<World> & { options?: Record<string, unknown> }, Record<string, unknown>, string[]][] = [
  ['Always', {}, START, [WAITS]],
  ['With a plan, and one is there', { options: { openAtStart: 'with-plan' } }, START, [WAITS]],
  ['Never', { options: { openAtStart: 'never' } }, START, []],
  ['no surface yet', { waitsFor: NO_SURFACE }, START, []],
  ['a session that nobody sees', {}, { ...START, surface: null, isInteractive: false }, []],
  ['the desktop', {}, { ...START, surface: 'desktop' }, []],
]
for (const [name, given, input, said] of NARROW) {
  test(`start: a terminal too narrow for the pane is told of once: ${name}: ${said.length > 0 ? 'told' : 'nothing'} (D10)`, async ($, on) => {
    const w = world(on, { ...given, isPlaced: false } as any)
    await sessionStart($, input)
    await w.clock.advance(MINUTE)
    await mainStep($)
    expect(w.logs).toEqual(said)
  })
}

test('start: With a plan and none there, the pane is not opened and nothing is said of its room (D10)', async ($, on) => {
  const w = world(on, { files: {}, isPlaced: false, options: { openAtStart: 'with-plan' } })
  await sessionStart($, START)
  expect(w.logs).toEqual([])
})
