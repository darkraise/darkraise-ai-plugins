// Where the cockpit stands (plan 2026-12-23-0010-cockpit-layout, D9 to D15): the pane, the card above the input or neither, and the pane over the whole window. Each card's drawing is cockpit-strip.test.mjs's.
import { expect, test } from 'claude-code/testing'
import type { Given, World } from './register.fixture'
import {
  ACCOUNT_FILE, attended, BAND, D1, GREEN, LANDING_VIEW, LANDS, MIDWAY, NOTE_TEXT, NOT_LANDED, ON, OTHER, OTHER_PIECE, PANE, PIECE_NOTE, PLAN_TEXT, READY, READ_AGAIN, REPORT, RUN,
  SECOND, SETTLE, START, TURN, UNMARKED, clock, detect, eachSecond, endsRun, hasKey, itemRowsOf, mainStep, mergedItems, noteTurn, paneOf, picks, presses as pressesHandOff, putLanding, real, record, rowText,
  run, runsIn, setOptions, setRuns, stopRowsOf, told, turn, turnEnd, uncommitted, without, world,
} from './register.fixture'
import { ICONS } from './icons.mjs'
import LAYOUT from './mockups.fixture.mjs'

type Size = { columns?: number; isFullscreen?: boolean; given?: Given; open?: string; band?: Record<string, unknown> }
/** The terminal as the tests make it narrower and wider: the host places an asked pane from 110 columns, one that nobody asked for from 144, and none on the main screen. */
let size = { columns: 80, isFullscreen: true, props: {} as Record<string, unknown> }
const band = () => $band(BAND(size.columns, size.isFullscreen, size.props))
let $band: (props: any) => Promise<any>
const fits = (w: World, isAsked: boolean) => (w.isPlaced = size.isFullscreen && size.columns >= (isAsked ? 110 : 144))
/** The host draws the band anew, and the cockpit answers it. */
async function drawn(w: World, over: Partial<typeof size> = {}, isAsked = false) {
  Object.assign(size, over)
  fits(w, isAsked)
  await (await band()).unmount()
  await w.clock.advance(SETTLE)
}
/** A session with somebody at its prompt in a terminal of its size, its band not drawn yet. */
async function begun($: any, on: any, { columns = 80, isFullscreen = true, given = {}, open = 'always', band: props = {} }: Size = {}) {
  const w = world(on, { files: MIDWAY, ...given })
  setOptions(w, { openAtStart: open as any })
  w.engine = $
  size = { columns, isFullscreen, props }
  $band = props => $.ui.mount(props)
  fits(w, false)
  await $.session.start(START)
  await clock.advance(0)
  return w
}
async function sits($: any, on: any, given: Size = {}) {
  const w = await begun($, on, given)
  await drawn(w)
  return w
}
/** What `work` comes to, the clock going on meanwhile: the card goes a moment before the pane is asked for. */
async function settles<T>(w: World, work: Promise<T>): Promise<T> {
  let isOver = false
  const end = () => void (isOver = true)
  void work.then(end, end)
  for (let i = 0; i < 20 && !isOver; i += 1) await w.clock.advance(100)
  return work
}
/** The command as typed in this terminal, where an owner's asking gives the pane its place from 110 columns on. */
async function types($: any, w: World, args = '') {
  fits(w, true)
  const { text } = (await settles(w, $.command.run({ ...run(args), presentation: { isFullscreen: size.isFullscreen, columns: size.columns } }))) as any
  await w.clock.advance(SETTLE)
  return text
}
const cardOf = async () => {
  const mounted = await band()
  const rows = await itemRowsOf(mounted, 'card-')
  await mounted.unmount()
  return rows
}
const textOf = (rows: any[]) => rows.map(row => row.map((one: any) => (Array.isArray(one) ? one[0] : `[${one.button}]`)).join('').trimEnd())
/** What stands: the pane by its place, the card, or both, which must never be. */
async function seatOf(w: World) {
  const card = (await cardOf()).length > 0 ? ['card'] : []
  const pane = w.isPaneUp && (w.isPlaced || w.isPaneWhole) ? [w.isPaneWhole ? 'whole' : 'pane'] : []
  return [...pane, ...card].join(' and ') || 'closed'
}
const presses = async (w: World, key: string) => {
  const mounted = await band()
  await settles(w, mounted.press({ key }))
  await mounted.unmount()
  await w.clock.advance(SETTLE)
}
/** The pane drawn over the whole window: in fullscreen in a place of its own, on the main screen as a block under the conversation. */
const WHOLE = (isFocused = true, columns = size.columns) => {
  const pane = PANE(columns - 5, 'full')
  return { ...pane, surface: 'terminal', viewport: { columns, rows: 40, isFullscreen: size.isFullscreen }, props: { ...pane.props, isFocused, placement: size.isFullscreen && isFocused ? 'full' : 'inline' } } as any
}

// ---- The start (D9) ----

const STARTS: [string, Size, string][] = [
  ['fullscreen, 160 columns', { columns: 160 }, 'pane'],
  ['fullscreen, 144 columns', { columns: 144 }, 'pane'],
  ['fullscreen, 120 columns, never asked for', { columns: 120 }, 'card'],
  ['fullscreen, 109 columns', { columns: 109 }, 'card'],
  ['fullscreen, 44 columns', { columns: 44 }, 'card'],
  ['the main screen, 160 columns', { columns: 160, isFullscreen: false }, 'card'],
  ['Never', { columns: 160, open: 'never' }, 'closed'],
  ['With a plan, and one is there', { open: 'with-plan' }, 'card'],
  ['With a plan, and none is there', { open: 'with-plan', given: { files: {} } }, 'closed'],
]
for (const [name, given, seat] of STARTS)
  test(`seat: the start: ${name}: ${seat} (D9)`, async ($, on) => {
    const w = await sits($, on, given)
    expect([await seatOf(w), w.isPaneUp, w.toasts]).toEqual([seat, seat === 'pane', []])
    expect(w.logs.filter(text => /wider terminal/.test(text))).toEqual([])
  })

test('seat: with no drawing of the band the cockpit stays closed, its line up and nothing said, until the first one decides (D9)', async ($, on) => {
  const w = await begun($, on)
  setRuns(w, { '/repo': { ...RUN } })
  await eachSecond(w, 20_000)
  expect([w.isPaneUp, w.logs, w.calls.filter(call => call.startsWith('open '))]).toEqual([false, [], []])
  await drawn(w)
  expect([await seatOf(w), w.logs]).toEqual(['card', []])
})

test('seat: a session in the app or with nobody at its prompt opens its pane as ever, and has no card (D9)', async ($, on) => {
  const w = world(on)
  for (const start of [{ ...START, surface: 'desktop' }, { ...START, surface: null, isInteractive: false }]) {
    w.isPaneUp = false
    await $.session.start(start as any)
    await clock.advance(0)
    expect(w.isPaneUp).toBe(true)
    const mounted = await $.ui.mount({ ...BAND(80), surface: 'desktop' } as any)
    expect(await itemRowsOf(mounted, 'card-')).toEqual([])
    await mounted.unmount()
  }
})

test('seat: another surface that draws the band of a terminal\'s session gets no card (D9)', async ($, on) => {
  const w = await sits($, on)
  const mounted = await $.ui.mount({ ...BAND(80), surface: 'desktop' } as any)
  expect([await itemRowsOf(mounted, 'card-'), await seatOf(w)]).toEqual([[], 'card'])
})

test('seat: a clear keeps what stood, and what the owner had closed opens again as the setting says (D9)', async ($, on) => {
  const w = await sits($, on)
  const again = async (id: string) => {
    w.sessionId = id
    await $.session.start(START)
    await drawn(w)
    return seatOf(w)
  }
  expect(await again('s2')).toBe('card')
  expect([await types($, w), await seatOf(w)]).toEqual(['Cockpit closed.', 'closed'])
  expect(await again('s3')).toBe('card')
  setOptions(w, { openAtStart: 'never' })
  await w.clock.advance(SETTLE)
  expect(await again('s4')).toBe('card')
  await types($, w)
  expect(await again('s5')).toBe('closed')
})

// ---- Narrower, wider, the command (D10, D11) ----

test('seat: at 120 columns, never asked: the card; the command docks the pane in its place; the command again closes it (D11)', async ($, on) => {
  const w = await sits($, on, { columns: 120 })
  expect(await seatOf(w)).toBe('card')
  expect([await types($, w), await seatOf(w)]).toEqual(['Cockpit opened.', 'pane'])
  expect(w.calls).toContain('open dforge-cockpit focus')
  expect([await types($, w), await seatOf(w)]).toEqual(['Cockpit closed.', 'closed'])
})

test('seat: at 80 columns the command puts the card away and back, and never asks for a pane (D11)', async ($, on) => {
  const w = await sits($, on)
  expect([await types($, w), await seatOf(w)]).toEqual(['Cockpit closed.', 'closed'])
  expect([await types($, w), await seatOf(w)]).toEqual(['Cockpit opened.', 'card'])
  expect(w.calls.filter(call => call.startsWith('open '))).toEqual([])
})

test('seat: made narrower the pane gives way to the card, made wide enough again the card to the pane, and never do both stand (D10)', async ($, on) => {
  const w = await sits($, on, { columns: 160 })
  await types($, w, 'settings')
  const pane = await $.ui.mount({ ...PANE(75), surface: 'terminal', viewport: { columns: 80, rows: 40, isFullscreen: true }, props: { ...PANE(75).props, placement: 'inline' } } as any)
  await pane.unmount()
  await w.clock.advance(SETTLE)
  expect([await seatOf(w), w.isPaneUp]).toEqual(['card', false])
  await drawn(w, { columns: 80 })
  expect(await seatOf(w)).toBe('card')
  const asked = () => w.calls.filter(call => call.startsWith('open ')).length
  const before = asked()
  // Held back at 110 it is asked for once, and closed again: it would come up beside the card by itself.
  await drawn(w, { columns: 120 })
  await drawn(w, { columns: 125 })
  expect([await seatOf(w), asked() - before, w.isPaneUp]).toEqual(['card', 1, false])
  // Narrow again and wide again, it is asked for once more.
  await drawn(w, { columns: 80 })
  await drawn(w, { columns: 120 })
  expect([await seatOf(w), asked() - before]).toEqual(['card', 2])
  await drawn(w, { columns: 150 })
  expect([await seatOf(w), asked() - before]).toEqual(['pane', 3])
})

test('seat: a pane made narrower on a page of its own comes back with its cards (D10)', async ($, on) => {
  const w = await sits($, on, { columns: 160 })
  await types($, w, 'settings')
  const pane = await $.ui.mount({ ...PANE(75), surface: 'terminal', props: { ...PANE(75).props, placement: 'inline' } } as any)
  await w.clock.advance(SETTLE)
  expect([await seatOf(w), await hasKey(pane, 'settings-back'), await hasKey(pane, 'plans')]).toEqual(['card', false, true])
})

test('seat: what a typed command says of the terminal counts before the band is drawn (D11)', async ($, on) => {
  const w = await begun($, on, { open: 'never' })
  expect(await types($, w)).toBe('Cockpit opened.')
  expect(w.calls.filter(call => call.startsWith('open '))).toEqual([])
  expect(await seatOf(w)).toBe('card')
})

test('seat: a dock that the host refuses though it was asked for leaves the card, and a page opens over the whole window (D11, D12)', async ($, on) => {
  const w = await sits($, on, { columns: 80 })
  size.columns = 120
  await (await band()).unmount()
  const refuses = async (args: string) => (await settles(w, $.command.run(run(args))) as any).text
  expect([await refuses(''), await seatOf(w)]).toEqual(['Cockpit opened.', 'card'])
  expect([await refuses('settings'), await seatOf(w)]).toEqual(['Cockpit opened.', 'whole'])
})

test('seat: a pane that went with a clear counts as closed, with Never too: what waits here is told (D9, B3.58)', async ($, on) => {
  const w = await sits($, on, { columns: 160, open: 'never' })
  await types($, w)
  expect(await seatOf(w)).toBe('pane')
  w.logs.length = 0
  w.isPaneUp = false
  await $.session.start(START)
  await drawn(w)
  await eachSecond(w, 5000)
  expect([await seatOf(w), w.logs]).toEqual(['closed', ['1 handoff waits here · /dforge:cockpit resume']])
})

test('seat: started narrow and made wide the card gives way to the pane, but not on the main screen (D10)', async ($, on) => {
  const w = await sits($, on, { columns: 60, isFullscreen: false })
  await drawn(w, { columns: 200 })
  expect([await seatOf(w), w.calls.filter(call => call.startsWith('open '))]).toEqual(['card', []])
  await drawn(w, { isFullscreen: true })
  expect(await seatOf(w)).toBe('pane')
})

test('seat: the band is the host\'s own while a survey stands in it, and with the cockpit closed', async ($, on) => {
  const w = await sits($, on, { band: { hasSurvey: true } })
  expect(await cardOf()).toEqual([])
  size.props = {}
  expect((await cardOf()).length).toBeGreaterThan(0)
  await types($, w)
  expect(await cardOf()).toEqual([])
})

// ---- The card's buttons (D7, D12) ----

test('card: its hint is the command that is heard in the middle of a turn, and the long one where that name is another\'s (D6)', async ($, on) => {
  const w = await sits($, on, { columns: 109 })
  const hint = async () => / (\/\S+ full) /.exec(textOf(await cardOf()).at(-1)!)?.[1]
  expect(await hint()).toBe('/cockpit full')
  w.takenNames = ['cockpit']
  await $.session.start(START)
  await drawn(w)
  expect(await hint()).toBe('/dforge:cockpit full')
})

const picture = (key: string) => (LAYOUT as any)[key]['card 80'][0].rows.map((row: any[]) => mergedItems(row.map(one => (Array.isArray(one) ? [one[0], real(one[1])] : one))))
test('card: its picture before anything is read, and once it is the plan with its one button in the same four rows (X20, D6)', async ($, on) => {
  const w = await begun($, on, { open: 'never' })
  // Typed as the session has just begun, and drawn before anything is read.
  await (await band()).unmount()
  await $.command.run({ ...run(), presentation: { isFullscreen: true, columns: 80 } })
  const first = await cardOf()
  await clock.advance(0)
  const rows = await cardOf()
  expect([rows.length, textOf(rows)[1]!.includes('Export orders to C…'), await buttonsIn()]).toEqual([4, true, ['Resume']])
  expect(first.map(mergedItems)).toEqual(picture('X20'))
})

test('card: its icons are those that are picked in the settings, in whichever session (D1, D17)', async ($, on) => {
  const w = await sits($, on)
  for (const [at, icons] of [[1, 'nerd'], [2, 'plain'], [0, 'picture']] as const) {
    setOptions(w, { icons })
    await eachSecond(w, READ_AGAIN)
    const words = textOf(await cardOf()).join(' ')
    expect([icons, ...[0, 1, 2].filter(one => words.includes(`${ICONS.plans[one]} Export`))]).toEqual([icons, at])
  }
})

test('card: its Stop beside a landing ends that landing, and the card says so at once (RM-17, RM-20)', async ($, on) => {
  const w = await sits($, on, { given: { files: { [D1]: LANDS('merge'), [REPORT]: GREEN }, detect: detect({ mainRoot: '/repo' }) } })
  putLanding(w, { landing: { ...LANDING_VIEW, at: w.clock.now() } })
  await eachSecond(w, READ_AGAIN)
  expect(textOf(await cardOf()).join(' ')).toContain('landing')
  const card = await band()
  await card.press({ key: 'run-stop' })
  await card.unmount()
  await w.clock.advance(0)
  expect([told(w), textOf(await cardOf()).join(' ').includes('not landed')]).toEqual([NOT_LANDED('you stopped it'), true])
})

test("card: the row of a stop names for Dismiss what works beside the card: the command forgets the run (A1)", async ($, on) => {
  const w = await sits($, on, { given: { files: { [D1]: UNMARKED } } })
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  await turn($, w, READY)
  expect([await seatOf(w), record(w).state]).toEqual(['card', 'stopped'])
  const named = / · Dismiss: \/dforge:cockpit (\w+)$/.exec(stopRowsOf(w)[0]![1]!)?.[1]
  expect([named, await types($, w, named), record(w)]).toEqual(['stop', 'Auto run dismissed.', null])
})

const REFUSED = 'not resumed: the input holds text you have not sent.'
const DEFERS = { [`docs/dforge/deferred.md`]: '# Deferred\n\n## 1. A second format\n\nKind: idea\nWhy: later\nAffects: nothing\nClosing it takes: a word\n' }
/** Each button that the card can have: what the session holds, and what a press comes to, the same from the card and from the pane. */
const PRESSES: [string, string, Given, (w: World) => unknown, (w: World, rows: string) => unknown, unknown][] = [
  ['Resume', 'resume', {}, () => undefined, w => [w.clears, w.logs], [1, []]],
  ['Resume, refused', 'resume', {}, w => (w.draft = 'and then'), w => [w.clears, w.logs], [0, [REFUSED]]],
  ['Handoffs', 'handoffs', { files: { [PIECE_NOTE]: NOTE_TEXT, [OTHER_PIECE]: NOTE_TEXT } }, () => undefined, (w, rows) => [w.clears, /Resume/.test(rows)], [0, true]],
  ['Auto run', 'run-ask', { files: { [D1]: UNMARKED } }, () => undefined, (w, rows) => [record(w) ?? null, /Start/.test(rows)], [null, true]],
  ['Go on', 'run-ask', {}, w => setRuns(w, { '/repo': { ...RUN, state: 'stopped', kind: 'owner', leftFiles: [] } }), (w, rows) => [record(w).state, /Fresh session/.test(rows)], ['stopped', true]],
  ['Stop', 'run-stop', {}, w => setRuns(w, { '/repo': RUN }), w => record(w).state, 'stopped'],
  ['Deferred', 'deferred', { files: { ...DEFERS } }, () => undefined, (w, rows) => /A second format/.test(rows), true],
]
for (const where of ['card', 'pane'] as const)
  // The pane has the list of handoffs in the plan's place itself, and no button for it.
  for (const [name, key, given, act, effect, expected] of PRESSES.filter(([one]) => where === 'card' || one !== 'Handoffs'))
    test(`press: ${name}: from the ${where} (D7)`, async ($, on) => {
      const w = await sits($, on, { columns: where === 'card' ? 80 : 160, given })
      act(w)
      await w.clock.advance(SETTLE)
      const pane = where === 'pane' ? await paneOf($) : null
      if (where === 'card') await presses(w, key)
      else await pane!.press({ key })
      await w.clock.advance(SETTLE)
      const view = pane ?? (await $.ui.mount(WHOLE()))
      expect(effect(w, wordsOf(await view.drawn()))).toEqual(expected)
    })
const wordsOf = (node: any) => runsIn(node).map(([text]) => text).join('') + JSON.stringify(node)

test('card: a value of the host that it cannot take leaves the band to the host, and the card comes back with the next one (D6)', async ($, on) => {
  const w = await sits($, on)
  const { limits } = w
  w.limits = [{ percentUsed: 12 } as any]
  await turnEnd($, TURN)
  expect(await cardOf()).toEqual([])
  w.limits = limits
  await turnEnd($, TURN)
  expect((await cardOf()).length).toBe(4)
})

// ---- The pane over the whole window (D11 to D13) ----

test('whole view: from the card, which goes first, and then the pane is asked for with the keys, once more where it has none (D12)', async ($, on) => {
  const w = await sits($, on, { given: { files: { [D1]: ON('dforge/other', UNMARKED) } } })
  w.keepsKeys = true
  expect(await buttonsIn()).toEqual(['Open'])
  await presses(w, 'open')
  expect(w.calls.filter(call => call.startsWith('open '))).toEqual(Array(2).fill('open dforge-cockpit focus full escape'))
  expect(await seatOf(w)).toBe('whole')
})

// No kit raises a key or a closing by the person: Escape itself is seen in the real terminal (evidence/screens/phase-5-*).
test('whole view: by the command; a typed word takes its keys, and the card is back in its place, with nothing left of the settings (D11)', async ($, on) => {
  const w = await sits($, on, { isFullscreen: false })
  expect([await types($, w, 'settings'), await seatOf(w)]).toEqual(['Cockpit opened.', 'whole'])
  // The first drawing comes before the keys do.
  for (const isFocused of [false, true]) await (await $.ui.mount(WHOLE(isFocused))).unmount()
  await w.clock.advance(SETTLE)
  expect(await seatOf(w)).toBe('whole')
  await (await $.ui.mount(WHOLE(false))).unmount()
  await w.clock.advance(SETTLE)
  expect([await seatOf(w), w.isPaneUp]).toEqual(['card', false])
  await types($, w, 'full')
  const pane = await $.ui.mount(WHOLE())
  expect([await hasKey(pane, 'settings-back'), await hasKey(pane, 'plans')]).toEqual([false, true])
})

test('whole view: where a pane docks the host puts it back in its dock, and there it stays (D11)', async ($, on) => {
  const w = await sits($, on, { columns: 160 })
  expect(await types($, w, 'full')).toBe('Cockpit opened.')
  expect(w.calls).toContain('open dforge-cockpit focus full')
  await (await $.ui.mount(WHOLE())).unmount()
  w.isPaneWhole = false
  await (await $.ui.mount({ ...PANE(), surface: 'terminal' } as any)).unmount()
  await w.clock.advance(SETTLE)
  expect([await seatOf(w), w.isPaneUp]).toEqual(['pane', true])
  expect(await types($, w)).toBe('Cockpit closed.')
})

test('whole view: a refused press leaves it open with the words under its header, until the next press; one that acts closes it first (F1b, D11)', async ($, on) => {
  const upAtClear: boolean[] = []
  const w = await sits($, on)
  w.onClear = async () => void upAtClear.push(w.isPaneUp)
  await types($, w, 'full')
  const pane = await $.ui.mount(WHOLE())
  const said = async () => textOf(await itemRowsOf(pane, 'covered-'))
  w.draft = 'and then'
  await pane.press({ key: 'resume' })
  await w.clock.advance(SETTLE)
  expect([await said(), w.logs, await seatOf(w)]).toEqual([['▲ ' + REFUSED], [REFUSED], 'whole'])
  await pane.press({ key: 'pane-settings' })
  await w.clock.advance(SETTLE)
  expect(await said()).toEqual([])
  await pane.press({ key: 'settings-back' })
  w.draft = ''
  await settles(w, pane.press({ key: 'resume' }))
  await w.clock.advance(SETTLE)
  expect([w.clears, upAtClear, await seatOf(w)]).toEqual([1, [false], 'card'])
})

test('whole view: a prompt that goes in ends it: the hand-off of a press there, and a landing that waited (D11)', async ($, on) => {
  const w = await sits($, on, { given: { tokens: 900_000 } })
  await mainStep($)
  await turnEnd($, TURN)
  await types($, w, 'full')
  const pane = await $.ui.mount(WHOLE())
  await settles(w, pane.press({ key: 'hand-off' }))
  await w.clock.advance(SETTLE)
  expect([w.prompts.length, await seatOf(w)]).toEqual([1, 'card'])
})

/** A run has ended with its branch waiting to land, in a terminal of 80 columns with the card up. */
async function waitsToLand($: any, on: any) {
  const w = await endsRun($, on, { draft: 'and then' })
  size = { columns: 80, isFullscreen: true, props: {} }
  $band = props => $.ui.mount(props)
  await drawn(w)
  await types($, w)
  return w
}
test('whole view: a landing that waited for the input and goes out by itself ends it too (D11)', async ($, on) => {
  const w = await waitsToLand($, on)
  await types($, w, 'full')
  w.draft = ''
  const before = w.prompts.length
  await w.clock.advance(2 * 60_000)
  expect([w.prompts.length - before, await seatOf(w)]).toEqual([1, 'card'])
})

test('card: Stop stops the landing that waits, not the run that has ended (RM-17)', async ($, on) => {
  const w = await waitsToLand($, on)
  expect([told(w).state, await buttonsIn()]).toEqual(['waiting', ['Stop']])
  await presses(w, 'run-stop')
  expect(told(w)).toMatchObject({ state: 'not landed', why: 'you stopped it' })
})

test('whole view: 80 cells at most, every card unfolded, its buttons with the host\'s keys, p and n for the arrows; the plan\'s whole name (F1, D13)', async ($, on) => {
  const name = 'Rebuild the nursery character pipeline and its shared wardrobe assets'
  const w = await sits($, on, { columns: 109, given: { files: { [D1]: PLAN_TEXT.replace('Export orders to CSV', name), [SECOND]: OTHER('Other plan') } } })
  setOptions(w, { collapsed: ['plans', 'context', 'repo', 'account'] })
  await w.clock.advance(SETTLE)
  w.detect = detect({ revision: 'b0b0b0b0' })
  w.calls.length = 0
  await types($, w, 'full')
  const pane = await $.ui.mount(WHOLE())
  await w.clock.advance(SETTLE)
  expect((await pane.find({ key: 'page' }))?.props.width).toBe(80)
  expect((await rowText(pane, 'repo')).join(' ')).toContain('feat/export-csv')
  // Of a folded Repo the branch's upstream is not asked for.
  expect(w.calls.filter(call => call.startsWith('process git branch --list')).length).toBeGreaterThan(0)
  const keyOf = async (key: string) => (await pane.find({ key }))?.props.hotkey
  expect([await keyOf('plan-previous'), await keyOf('plan-next'), await keyOf('pane-settings'), await keyOf('pane-refresh')]).toEqual(['p', 'n', 's', 'r'])
  await pane.unmount()
  const narrow = await $.ui.mount(WHOLE(true, 45))
  expect((await rowText(narrow, 'plans')).slice(0, 3).map(row => row.trim())).toEqual(['Rebuild the nursery character', 'pipeline and its shared wardrobe', 'assets'])
  await narrow.unmount()
  const docked = await $.ui.mount({ ...PANE(), surface: 'terminal' } as any)
  expect((await docked.find({ key: 'plan-previous' }))?.props.hotkey).toBe(undefined)
})

// ---- The line under the input, and what is read (D14, D15) ----

const R3 = (LAYOUT as any).R3.line[0].text.replace('2 of 3 · 1 choice', '1 of 3')
test('line: the line under the input stands where no row of the cockpit says the same: closed, a folded card, one without its frame, a pane without Plans (D14)', async ($, on) => {
  const w = await sits($, on, { given: { files: { [D1]: UNMARKED } } })
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  await drawn(w)
  const seen: Record<string, unknown> = { card: w.line }
  const folds = async (name: string, props: object, columns = 80) => {
    await drawn(w, { columns, props: props as any })
    seen[name] = w.line
  }
  await folds('folded', { isCollapsed: true })
  await folds('unfolded', {})
  await folds('no frame, narrow', {}, 44)
  await folds('no frame, low', { maxRows: 2 })
  await folds('framed', {})
  await types($, w)
  seen.closed = w.line
  await types($, w)
  await drawn(w, { columns: 160 })
  seen.pane = w.line
  setOptions(w, { hidden: ['plans'] })
  await w.clock.advance(SETTLE)
  seen['no Plans'] = w.line
  expect(seen).toEqual({ card: undefined, folded: R3, unfolded: undefined, 'no frame, narrow': R3, 'no frame, low': R3, framed: undefined, closed: R3, pane: undefined, 'no Plans': R3 })
})

test('line: beside a card without its frame it is the reason of a run that another session has, as the frame would hold it (D14, A5)', async ($, on) => {
  const w = await sits($, on, { columns: 44 })
  setRuns(w, { '/repo': { ...RUN, owner: 's9', state: 'stopped', kind: 'session', reason: 'Sign in to the test account, then Go on' } })
  await eachSecond(w, READ_AGAIN)
  const seen: unknown[] = []
  for (const over of [{ columns: 44 }, { columns: 80 }, { props: { maxRows: 2 } }]) {
    await drawn(w, over)
    seen.push(w.line)
  }
  const reason = 'dforge Sign in to the test account, then Go on'
  expect(seen).toEqual([reason, undefined, reason])
})

test('line: beside a card without its frame a landing has one too, at work and once it did not land (D14)', async ($, on) => {
  const w = await sits($, on, { columns: 44, given: { files: { [D1]: LANDS('merge'), [REPORT]: GREEN }, detect: detect({ mainRoot: '/repo' }) } })
  for (const [landing, said] of [[LANDING_VIEW, 'merge into main'], [NOT_LANDED('a conflict in src/read.ts'), 'a conflict in src/read.ts']] as const) {
    putLanding(w, { landing: { ...landing, at: w.clock.now() } })
    await eachSecond(w, READ_AGAIN)
    await drawn(w)
    expect(w.line).toBe(`dforge ${said}`)
  }
})

test('line: beside a card without its frame what a note lacks is said in whole, not as a bare name (D14)', async ($, on) => {
  const { w, pane: docked } = await attended($, on, { status: uncommitted('src/b.ts') })
  await pressesHandOff($, w)
  await noteTurn($, w, { change: without('`src/b.ts`', 'one file') })
  await docked.unmount()
  $band = props => $.ui.mount(props)
  const pane = await $.ui.mount({ ...PANE(39), surface: 'terminal', viewport: { columns: 44, rows: 40, isFullscreen: true }, props: { ...PANE(39).props, placement: 'inline' } } as any)
  await pane.unmount()
  await w.clock.advance(SETTLE)
  await drawn(w, { columns: 44, isFullscreen: true, props: {} })
  expect([await seatOf(w), w.line]).toEqual(['card', 'dforge the note lacks: src/b.ts'])
})

test('line: what is only to be picked up, a note or a deferred item, has no line beside a card without its frame (D14)', async ($, on) => {
  const w = await sits($, on, { columns: 44, given: { files: { ...MIDWAY, ...DEFERS } } })
  await eachSecond(w, READ_AGAIN)
  await drawn(w)
  expect([await seatOf(w), w.line]).toEqual(['card', undefined])
})

test('read: closed or folded by the host\'s own sign the cockpit reads as little as ever, and all of it once it stands again (D15)', async ($, on) => {
  const w = await sits($, on)
  const reads = async () => {
    w.calls.length = 0
    await eachSecond(w, 5000)
    return w.calls.some(call => /^(list|vcs\.)/.test(call))
  }
  expect(await reads()).toBe(true)
  await drawn(w, { props: { isCollapsed: true } })
  expect(await reads()).toBe(false)
  await drawn(w, { props: {} })
  expect(await reads()).toBe(true)
  await types($, w)
  expect(await reads()).toBe(false)
})

test('line: what waits here is told once the seat is decided and closed, never beside a card, which says it (B3.58, D9)', async ($, on) => {
  const w = await sits($, on)
  await eachSecond(w, 20_000)
  expect(w.logs).toEqual([])
  setOptions(w, { openAtStart: 'never' })
  await types($, w)
  await $.session.start(START)
  await drawn(w)
  await eachSecond(w, 10_000)
  expect(w.logs).toEqual(['1 handoff waits here · /dforge:cockpit resume'])
})
const buttonsIn = async () => (await cardOf()).flat().flatMap((one: any) => (Array.isArray(one) ? [] : [one.button]))
