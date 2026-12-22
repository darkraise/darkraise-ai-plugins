// Where the cockpit keeps what it keeps (plan 2026-12-22-2340-where-data-lives): the one settings file of every session, what a
// profile's old store gives to it, and a start that needs neither.
import { expect, test } from 'claude-code/testing'
import type { World } from './register.fixture'
import {
  NOW, PLAN_TEXT, OTHER, D1, SECOND, HOME, world, START, sessionStart, run, headline, label, opened, shownTitle, inSettings, LONG, MINUTE, mainStep, answered, noted,
  always, put, itemRowsOf, paneOf, SETTINGS, setOptions, optionsSet,
} from './register.fixture'

/** The copies kept of files that could not be read, and what each holds. */
const asides = (w: World) => Object.entries(w.files).filter(([path]) => path.includes('.broken-')).map(([path, file]) => [path.replace(/-\d{8}-\d{6}-/, '-<then>-'), file.text])
/** The file as another session writes it, whatever stood there. */
const leaves = (w: World, options: Record<string, unknown>) => put(w, SETTINGS, JSON.stringify(options))
const ZEROS = '\0'.repeat(64)
const UNREAD = `${SETTINGS} cannot be read. Until it can be, or you change a setting, the defaults hold.`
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

test('settings: a clear empties what the mod holds, and with the pane closed the budget still holds at the next step', async ($, on) => {
  const w = world(on, { options: { openAtStart: 'never', budget: 35 } })
  let isEmptied = false
  on('state.get', { plugin: 'dforge', key: 'options' }, async (_: unknown, e: any, next: any) => (isEmptied ? { value: { value: undefined, version: 0 } } : next(e)))
  on('state.set', { plugin: 'dforge', key: 'options' }, async (_: unknown, e: any, next: any) => {
    isEmptied = false
    return next(e)
  })
  await sessionStart($, START)
  isEmptied = true
  w.sessionId = 's2'
  await mainStep($)
  expect(w.said()[0]).toBe(noted(35, '350k'))
  expect(isEmptied).toBe(false)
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
  expect([w.calls.filter(call => call.startsWith('write ')), w.logs]).toEqual([[], []])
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
  expect(await headline(pane, 'context')).toBe('38% of 1M')
  await pressSlowly(pane, w, 'repo-title')
  expect(await label(pane, 'repo-title')).toBe('▸ Repo')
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
  expect([await label(pane, 'repo-title'), w.logs.length]).toEqual(['▸ Repo', 1])
  put(w, SETTINGS, '')
  await w.clock.advance(3000)
  put(w, SETTINGS, '{"collapsed":["re')
  await w.clock.advance(3000)
  expect([await label(pane, 'repo-title'), w.logs.length]).toEqual(['▸ Repo', 2])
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

test('plans: a pick that the store does not take shows its plan at once all the same (G3.49)', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
  const pane = await opened($)
  w.failProject = always
  await pane.press({ key: 'plan-next' })
  expect([await shownTitle(pane), w.logs]).toEqual(['Other plan', []])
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

test('taking over: a store that cannot be read is asked again at the next start', async ($, on) => {
  const w = world(on)
  w.isStoreBroken = true
  await startsAs($, w, 'p1', { budget: 35 })
  expect([SETTINGS in w.files, w.isPaneUp, w.logs]).toEqual([false, true, []])
  w.isStoreBroken = false
  await startsAs($, w, 'p1b', { budget: 35 })
  expect(optionsSet(w)).toEqual({ budget: 35 })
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

test('taking over: a session that nobody sees goes by its profile\'s options and leaves the giving to one that is seen', async ($, on) => {
  const w = world(on, { options: { budget: 60 } })
  await startsAs($, w, 'p1', { budget: 35, limits: false }, { ...START, surface: null, isInteractive: false })
  const pane = await paneOf($)
  await pane.press({ key: 'pane-settings' })
  expect([await label(pane, 'option-limits'), optionsSet(w), 'givenAt' in w.stored, w.logs]).toEqual(['· shown in Account', { budget: 60 }, false, []])
})

// ---- A start needs none of it (D9), and says when the pane waits for room (D10) ----

/** Whether the poll runs: a pane that is drawn asks for its folder each second. */
async function ticks(w: World): Promise<boolean> {
  const before = w.calls.length
  await w.clock.advance(MINUTE)
  return w.calls.length - before > 100
}

for (const openAtStart of ['always', 'with-plan']) {
  test(`start: with a store that answers no call the pane opens (${openAtStart}), shows its plan and goes on, and nothing is said (G3.35)`, async ($, on) => {
    const w = world(on, { options: { openAtStart } })
    w.isStoreBroken = true
    await startsSlowly($, w)
    expect([w.isPaneUp, w.logs]).toEqual([true, []])
    const pane = await paneOf($)
    await w.clock.advance(1000)
    expect(await shownTitle(pane)).toBe('Export orders to CSV')
    expect([await ticks(w), w.logs]).toEqual([true, []])
  })
}

test('start: a store and a settings file of zeros at once: the pane opens and goes on, and one line is said', async ($, on) => {
  const w = world(on)
  put(w, SETTINGS, ZEROS)
  w.isStoreBroken = true
  await startsSlowly($, w)
  expect([w.isPaneUp, await ticks(w), w.logs]).toEqual([true, true, [UNREAD]])
  await mainStep($)
  expect(w.said()).toEqual([])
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
      on('state.get', { plugin: 'dforge', key: 'away' }, (_: unknown, e: any, next: any) => (isDown ? { deny: 'not yet' } : next(e)))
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

test('start: the poll begins ahead of whatever else may fail, and fills a pane that is opened later (G3.35)', async ($, on) => {
  const w = world(on)
  on('state.set', { plugin: 'dforge', key: 'view' }, () => ({ deny: 'not now' }))
  await sessionStart($, START).catch(() => undefined)
  expect(w.isPaneUp).toBe(false)
  w.isPaneUp = true
  await w.clock.advance(1000)
  expect([await shownTitle(await paneOf($)), await ticks(w)]).toEqual(['Export orders to CSV', true])
})

test('start: a store that fails while the pane is open leaves the plan that was picked and the one its run shows', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } }, stored: { plans: { '/repo': SECOND } } })
  const pane = await opened($)
  expect(await shownTitle(pane)).toBe('Other plan')
  w.isStoreBroken = true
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
