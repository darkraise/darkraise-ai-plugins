// The lists that stand in the plan's place, and the designs without a plan (plan 2026-12-23-0010-cockpit-layout, D5, RM-4, RM-26).
import { expect, test } from 'claude-code/testing'
import type { World } from './register.fixture'
import {
  D1, IN_PIECE, NOTE, NOTE_TEXT, OTHER, PLAN_TEXT, ROADMAP, RUN, SECOND, SETTLE, TURN, WORKTREE, answered, buttonsOf, cardText, defers, headline, mainStep, place, placedAt, pressKey, prompts, put, rowText, says, setRuns, turnEnd,
} from './register.fixture'

const design = (title: string, status: string, ...rows: string[]) =>
  [`# ${title}`, '', `**Status:** ${status}`, '', '## Asked', '', '1. a', ...(rows.length === 0 ? [] : ['', '## Roadmap', '', '| Part | Asks | Areas it changes | Depends on | Folder |', '|---|---|---|---|---|', ...rows])].join('\n')
const at = (piece: string) => IN_PIECE(piece, 'design.md')
const NURSERY_PIECE = '2026-12-21-0900-nursery'
const NURSERY = at(NURSERY_PIECE)
const PROGRAMME = at('2026-12-20-0900-programme')
const DESIGNS = {
  [NURSERY]: design('Nursery characters', 'not planned'),
  [PROGRAMME]: design('The programme', 'partly planned — 1 of 3 parts', '| 1 The store | 1 | a | - | `docs/dforge/work/2026-12-20-1000-store` |', '| 2 The list | 1 | a | 3 | |', '| 3 The layout | 1 | a | 1 | |'),
  [at('2026-12-19-0900-done')]: design('Done long ago', 'planned — plan.md'),
  [at('2026-12-18-0900-old')]: '# Older than the line\n\n## Asked\n\n1. a',
}
const PLAN_NURSERY = `Plan ${NURSERY} with dforge:planning.`
const plans = async (pane: any) => (await rowText(pane, 'plans')).map(row => row.trim().replace(/ {2,}/g, '  '))
const designs = async (pane: any) => (await plans(pane)).filter(row => row.startsWith('📐'))
const rings = (w: World) => w.calls.filter(one => one.startsWith('focus ')).map(one => one.slice('focus '.length))
/** The kit of Claude Code 2.1.345 raises no ui.focus of a plugin's own: there are none to compare in it. */
const expectRings = (seen: string[], wanted: unknown[]) => void (seen.length > 0 && expect(seen).toEqual(wanted))
/** The rings put where no such button is drawn: the kit reports them as placed, and Claude Code loses them. */
const lost = (w: World, pane: any) => {
  const missing: string[] = []
  w.atRing = async key => void ((await pane.find({ key })) === undefined && missing.push(key))
  return missing
}

test('designs: what is settled and not planned shows unasked, by its Status line: each with its Plan, beside an open plan their count and Show (C3.76)', async ($, on) => {
  const { w, pane } = await defers($, on, DESIGNS)
  expect(await designs(pane)).toEqual(['📐 Nursery characters · not planned', '📐 The programme · 2 parts to plan'])
  expect(await buttonsOf(pane)).toEqual(['Plan', 'Plan'])
  // Its line is written anew: its folder is looked at as those of the plans are.
  put(w, NURSERY, design('Nursery characters', 'planned — plan.md'), w.clock.now())
  await w.clock.advance(30_000)
  expect(await designs(pane)).toEqual(['📐 The programme · 2 parts to plan'])
  put(w, NURSERY, design('Nursery characters', 'not planned'), w.clock.now())
  put(w, D1, PLAN_TEXT, w.clock.now())
  await turnEnd($, TURN)
  await w.clock.advance(30_000)
  expect([await designs(pane), (await buttonsOf(pane)).at(-1)]).toEqual([['📐 2 designs to plan'], 'Show'])
})

test('designs: none where its plan stands beside it, and none in a linked worktree, where nothing is planned (D5)', async ($, on) => {
  const { w, pane } = await defers($, on, { ...DESIGNS, [IN_PIECE(NURSERY_PIECE)]: PLAN_TEXT, [`${WORKTREE}/${NURSERY}`]: DESIGNS[NURSERY]!, [`${WORKTREE}/${D1}`]: PLAN_TEXT, [`${WORKTREE}/.git`]: 'gitdir: /repo/.git/worktrees/export-csv\n' })
  expect(await designs(pane)).toEqual(['📐 1 design to plan'])
  placedAt(w, WORKTREE)
  await turnEnd($, TURN)
  await w.clock.advance(30_000)
  expect([(await plans(pane))[0], await designs(pane)]).toEqual(['Export orders to CSV', []])
})

test('Plan of a design: sends the prompt that plans it, of a design in parts the first whose needs are met, once for two presses (A11)', async ($, on) => {
  const { w, pane } = await defers($, on, DESIGNS)
  await Promise.all([pane.press({ key: `plan-${NURSERY}` }), pane.press({ key: `plan-${NURSERY}` })])
  await w.clock.advance(SETTLE)
  expect([prompts(w), w.clears, w.prompts.at(-1)!.asUser]).toEqual([[PLAN_NURSERY], 0, true])
  await turnEnd($, TURN)
  await says($, w, 'idle')
  await pressKey(pane, w, `plan-${PROGRAMME}`)
  expect(prompts(w).at(-1)).toBe(`Plan ${PROGRAMME} part 3 with dforge:planning.`)
})

test('Plan of a design: past three quarters of the budget the conversation is cleared first (D5)', async ($, on) => {
  const { w, pane } = await defers($, on, DESIGNS, {}, { tokens: 400_000 })
  await pressKey(pane, w, `plan-${NURSERY}`)
  expect([w.clears, prompts(w)]).toEqual([1, [PLAN_NURSERY]])
})

test('Plan of a design: what refuses Plan them refuses it, under the rows and in the list, and nothing is sent or cleared (D5, G3.51)', async ($, on) => {
  const { w, pane } = await defers($, on, DESIGNS, {}, { tokens: 400_000 })
  const refused = async (why: string) => {
    await pressKey(pane, w, `plan-${NURSERY}`)
    expect(await cardText(pane, 'plans')).toContain(`× Not planned: ${why}`)
  }
  await says($, w, 'busy')
  await mainStep($)
  await refused('this session is still working.')
  await turnEnd($, TURN)
  await says($, w, 'idle')
  w.draft = 'half a thought'
  await refused('the input holds text you have not sent.')
  w.draft = ''
  setRuns(w, { '/repo': { ...RUN, plan: SECOND, owner: 'other', stampedAt: w.clock.now() } })
  await refused('the auto run of')
  setRuns(w, {})
  // The file counts as it stands now, not as it was drawn.
  put(w, NURSERY, design('Nursery characters', 'dropped — not worth it'), w.clock.now())
  await refused('its design no longer waits for a plan.')
  expect([prompts(w), w.clears]).toEqual([[], 0])
})

test('designs: Show turns the card into their list, five a page; the ring goes to its first Plan and back to Show, and the arrows lead to the plan (D5, RM-4)', async ($, on) => {
  const more = Object.fromEntries(['a', 'b', 'c', 'd'].map((name, i) => [at(`2026-12-1${i}-0900-${name}`), design(`Idea ${name}`, 'not planned')]))
  const { w, pane } = await defers($, on, { ...DESIGNS, ...more, [D1]: PLAN_TEXT })
  const missing = lost(w, pane)
  await pressKey(pane, w, 'deferred-designs')
  expect([await headline(pane, 'plans'), await place(pane), (await buttonsOf(pane)).slice(-2)]).toEqual(['6 to plan', '1 plan', ['Close list', 'More']])
  // A press refused in the list says so there.
  w.draft = 'half a thought'
  await pressKey(pane, w, `plan-${(await designPaths(w))[0]}`)
  expect((await plans(pane)).at(-1)).toMatch(/not sent\.$|sent\.$/)
  await pressKey(pane, w, 'handoffs-more-designs')
  expect([await headline(pane, 'plans'), await buttonsOf(pane), (await cardText(pane, 'plans')).includes('×')]).toEqual(['6 of 6 to plan', ['Plan', 'Close list', 'More'], false])
  await pressKey(pane, w, 'deferred-close-designs')
  expect((await plans(pane))[0]).toBe('Export orders to CSV')
  await pressKey(pane, w, 'deferred-designs')
  expect(await headline(pane, 'plans')).toBe('6 to plan')
  await pressKey(pane, w, 'plan-next')
  expect((await plans(pane))[0]).toBe('Export orders to CSV')
  expectRings(rings(w).slice(-3), [`plan-${(await designPaths(w))[0]}`, 'deferred-designs', `plan-${(await designPaths(w))[0]}`])
  expect(missing).toEqual([])
})
const designPaths = async (w: World): Promise<string[]> => (w.snapshot?.designs ?? []).map((one: any) => one.path)

const TWO_NOTES = { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [SECOND]: OTHER('Other'), [SECOND.replace('.md', '.handoff.md')]: NOTE_TEXT }

test('handoffs: the list has its way out written on it, and the ring goes to its first Resume and back to Handoffs (RM-4, RM-26)', async ($, on) => {
  const { w, pane } = await defers($, on, TWO_NOTES)
  const missing = lost(w, pane)
  // In a new conversation it stands there by itself.
  for (const press of ['', 'handoffs']) {
    if (press !== '') await pressKey(pane, w, press)
    expect([await headline(pane, 'plans'), await buttonsOf(pane)]).toEqual(['2 handoffs', ['Resume', 'Resume', 'Close list']])
    await pressKey(pane, w, 'deferred-close-handoffs')
    expect([(await plans(pane))[0], (await buttonsOf(pane)).at(-1)]).toEqual(['Export orders to CSV', 'Handoffs'])
  }
  expectRings(rings(w), ['handoffs', expect.stringMatching(/^resume-docs/), 'handoffs'])
  expect(missing).toEqual([])
})

test('a list opened by its command takes the keys from the prompt, also where the pane stands already: the ring is on its first button', async ($, on) => {
  const { w, pane } = await defers($, on, { ...ROADMAP, ...DESIGNS, ...TWO_NOTES })
  const missing = lost(w, pane)
  const asks: string[] = []
  for (const command of ['deferred', 'resume']) {
    w.calls.length = 0
    expect(await answered($, command)).toBe('Cockpit opened.')
    expect(w.calls.filter(one => one.startsWith('open '))).toEqual(['open dforge-cockpit focus'])
    asks.push(...rings(w))
  }
  expectRings(asks, [expect.stringMatching(/^pick-/), expect.stringMatching(/^resume-/)])
  expect(missing).toEqual([])
})
