// The cockpit in the desktop app (plan 2026-12-23-0011-cockpit-desktop, Phase 1): its own look, and the pane that opens as the app joins. Each state's picture is held on the desktop beside the terminal, by the tests `… on desktop` of the other files.
import { expect, test } from 'claude-code/testing'
import { APP } from './palette.mjs'
import type { World } from './register.fixture'
import {
  CARD_KEYS, D1, DIRTY, HALF_BUILT, NOTE, NOTE_TEXT, NOW, OTHER, PANE, PLAN_TEXT, SECOND, START, STEP, answered, appRowsOf, appWords, childrenOf, described, expectAppsOwn, headline, itemRowsOf, itemsIn,
  leaves, nodesIn, plainWords, run, sessionStart, setOptions, spawns, stepTurn, world,
} from './register.fixture'
import { MOVED } from './mock.fixture.mjs'

const PLANS = { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } }
/** A session with something in every card: a shell and an agent run, a limit warns, Repo has changes. */
async function busy($: any, on: any) {
  const w = world(on, { files: PLANS, status: DIRTY })
  await sessionStart($, START)
  await stepTurn($, { ...STEP, model: 'claude-opus-5-5[1m]', effort: 'high' })
  await spawns($, w, 'a', "Write the writer's tests", 'general-purpose')
  await leaves($, w, [described('b1', 'Run every suite')])
  await w.clock.advance(90_000)
  return w
}
const keyed = (node: any, end: string) => nodesIn(node).filter(one => String(one.key ?? one.props?.key ?? '').endsWith(end))
// What a surface alone has: the terminal's buttons that start a run or clear the conversation.
const TERMINALS = ['[Auto run]', '[Go on]', '[Resume]', '[Hand off]']

test('the desktop says what the terminal says: each card, headline and row in the same words and the same order, but for the buttons that need a terminal', async ($, on) => {
  await busy($, on)
  const saysOn = async (surface: 'terminal' | 'desktop') => {
    const pane = await $.ui.mount({ ...PANE(), surface })
    const wordsOf = (node: any) => (surface === 'desktop' ? appWords(node) : plainWords(itemsIn(node)))
    const says: unknown[] = [wordsOf(await pane.find({ key: 'header' }))]
    for (const key of CARD_KEYS) {
      const rows = (surface === 'desktop' ? await appRowsOf(pane, `${key}-row-`) : (await itemRowsOf(pane, `${key}-row-`)).map(plainWords)).map(row => row.filter(one => !TERMINALS.includes(one)))
      says.push([key, (await headline(pane, key))?.trim(), rows.filter(row => row.length > 0)])
    }
    await pane.unmount()
    return says
  }
  const terminal = await saysOn('terminal')
  expect(terminal.length).toBe(CARD_KEYS.length + 1)
  expect(await saysOn('desktop')).toEqual(terminal)
})

test("the desktop's tree: bars and rules are Boxes, the bars in whole percent, right ends the layout's, ages and headlines small, colours the theme's; on the pages too", async ($, on) => {
  await busy($, on)
  const pane = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  expectAppsOwn(await pane.find({ key: 'header' }), 'header')
  for (const key of CARD_KEYS.filter(one => MOVED.has(one))) {
    const card = (await pane.find({ key }))!
    // The account's own colour stands on its frame alone.
    expectAppsOwn(key === 'account' ? { type: 'Box', children: childrenOf(card) } : card, key)
    expect([key, card.props.paddingX, card.props.paddingY, card.props.gap]).toEqual([key, 'md', 'sm', 'xs'])
  }
  const row = async (key: string) => (await pane.find({ key })) as any
  const limit = await row('account-row-1')
  expect(keyed(limit, '-bar-on').map(one => [one.props.width, one.props.backgroundColor])).toEqual([['22%', APP.green]])
  // Their label and their figure take the cells that the terminal gives them, so that the bars of a card begin and end on one line.
  expect([keyed(limit, '-label')[0].props.minWidth, keyed(limit, '-figure')[0].props.minWidth]).toEqual([4, 7])
  const agents = await row('agents-row-0')
  expect([agents.props.justifyContent, keyed(agents, '-right').map(one => appWords(one))]).toEqual(['space-between', [['1m30s']]])
  expect(nodesIn(keyed(agents, '-right')[0]).some(one => one.props?.size === 'footnote')).toBe(true)
  expect(nodesIn(await row('agents-headline')).some(one => one.props?.size === 'footnote')).toBe(true)
  expect(keyed(await row('agents-row-1'), '-kind-0').map(one => one.props.width)).toEqual(['100%'])
  // A rule is a thin Box, as wide as its card.
  const rules = childrenOf(await row('plans')).filter((one: any) => one.props?.height === 0.05)
  expect([rules.length > 0, rules.every((one: any) => one.props.backgroundColor === APP.track), JSON.stringify(await row('plans')).includes('─')]).toEqual([true, true, false])
  // The terminal alone scrolls a part of a pane, and no blank row stands between two of a page.
  expect([(await row('page')).props.gap, await row('page-rest')]).toEqual(['md', undefined])
  await pane.press({ key: 'pane-settings' })
  expectAppsOwn(await row('page'), 'settings')
  expect((await appRowsOf(pane, 'settings-row-')).filter(words => words.length === 0)).toEqual([])
  await answered($, 'run')
  expectAppsOwn(await row('page'), 'question')
  const asks = await appRowsOf(pane, 'run-row-')
  expect([asks[0], asks.filter(words => words.length === 0)]).toEqual([['dforge', '·', 'auto', 'run', '[Back]'], []])
  await pane.unmount()
})

const JOINS = { surface: 'desktop', clientId: 'desktop:1' }
const opens = (w: World) => w.calls.filter(one => one.startsWith('open dforge-cockpit')).length
/** A session that has no window yet; then the app joins it twice. */
async function joined($: any, on: any, { options = {}, files = {}, start = {}, isUp = false, before }: { options?: Record<string, unknown>; files?: Record<string, any>; start?: Record<string, unknown>; isUp?: boolean; before?: ($: any) => Promise<unknown> }) {
  const w = world(on, { files })
  setOptions(w, options)
  w.isPlaced = false
  w.waitsFor = 'no-surface'
  await sessionStart($, { ...START, surface: null, ...start })
  w.isPlaced = true
  w.isPaneUp = isUp
  await before?.($)
  const from = opens(w)
  await $.session.attach({ surface: 'mobile', clientId: 'mobile:1' })
  expect(opens(w)).toBe(from)
  for (let n = 0; n < 2; n += 1) {
    await $.session.attach(JOINS)
    await w.clock.advance(0)
    // One that the app has no seat for is not asked for again as its window comes back.
    w.isPaneUp = isUp
  }
  return opens(w) - from
}
for (const [name, given, count] of [
  ['with Always it opens, once', { options: { openAtStart: 'always' } }, 1],
  ['with With a plan it opens where one is open', { options: { openAtStart: 'with-plan' }, files: { [D1]: HALF_BUILT } }, 1],
  ['with With a plan it stays closed where none is', { options: { openAtStart: 'with-plan' } }, 0],
  ['with Never it stays closed', { options: { openAtStart: 'never' } }, 0],
  ['one that stands already is not asked for again', { isUp: true }, 0],
  ['one that its owner closed stays closed', { before: ($: any) => $.command.run(run()).then(() => $.command.run(run())) }, 0],
  ["a terminal's session that the app looks at is left alone", { start: { surface: 'terminal' } }, 0],
] as const) {
  test(`the app joins a session: ${name}`, async ($, on) => {
    expect(await joined($, on, given as any)).toBe(count)
  })
}
