// How an auto run is judged (plan 2026-12-22-2351-runs-and-sessions, Phase 1): when it goes on by itself, what it lives through, and where it stops.
import { expect, test } from 'claude-code/testing'
import type { World } from './register.fixture'
import {
  passes, MINUTE, READY, record, SETTLE, turn, builds, started, answered, failsWith, BUSY, always, TRIES, diskIsBack, paneOf,
} from './register.fixture'

/** What was done with the run, as its record has it: each with its kind and why, without its time. */
const deeds = (w: World) => (record(w).did ?? []).map(({ at: _, ...deed }: any) => deed)

test('deeds: a step that the cockpit could not take names its cause in the record (B3.77)', async ($, on) => {
  const w = await started($, on)
  await failsWith($, w, 'overloaded')
  expect(deeds(w)).toEqual([{ act: 'retry', why: 'overloaded' }])
  await turn($, w, 'Done.')
  // The disk refuses while the turn is judged: the stop is owed, and says why once it is written.
  w.failProject = always
  await turn($, w, READY, 'answer', () => builds(w))
  await w.clock.advance(TRIES)
  await diskIsBack(w)
  expect(deeds(w).slice(1)).toEqual([{ act: 'nudge' }, { act: 'stop', kind: 'cockpit', why: BUSY }])
})

for (const [what, act, why] of [
  ['a conversation that cannot be cleared', (w: World) => void (w.failClears = 2), 'the conversation could not be cleared.'],
  ['a disk that refuses the next session', (w: World) => void (w.onClear = async () => void (w.failProject = always)), BUSY],
] as [string, (w: World) => void, string][])
  test(`deeds: ${what} is the cause of the stop (B3.77)`, async ($, on) => {
    const w = await started($, on)
    act(w)
    await turn($, w, READY, 'answer', () => builds(w))
    await w.clock.advance(TRIES)
    await diskIsBack(w)
    expect(deeds(w).at(-1)).toEqual({ act: 'stop', kind: 'cockpit', why })
  })

test('deeds: a prompt that does not go in, and a run that nothing moves, are told apart (B3.77)', async ($, on) => {
  const w = await started($, on)
  await passes(w, 3 * MINUTE)
  expect(deeds(w)).toEqual([{ act: 'stop', kind: 'cockpit', why: 'its session stood still, and nothing would have started it again.' }])
  await answered($, 'run')
  const pane = await paneOf($)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  w.dropPrompts = true
  await turn($, w, 'Done.')
  expect(deeds(w).slice(1)).toEqual([{ act: 'fresh' }, { act: 'nudge' }, { act: 'stop', kind: 'cockpit', why: 'its prompt did not go in.' }])
})
