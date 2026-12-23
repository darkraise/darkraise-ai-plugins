// How an auto run is judged (plan 2026-12-22-2351-runs-and-sessions, Phase 1): when it goes on by itself, what it lives through, and where it stops.
import { expect, test } from 'claude-code/testing'
import { NUDGE } from './run.mjs'
import type { Given, World } from './register.fixture'
import {
  FOLDER, PLAN_TEXT, HALF_BUILT, D1, LIMITS, detect, HOUR, LONG, passes, MINUTE, NEXT_PROMPT, READY, record, prompts, SETTLE, turn, builds, started,
  answered, asked, SHELL, turnWith, fullAt, failsWith, BUSY, always, TRIES, diskIsBack, paneOf, put, WAY, stopRowsOf, told, LANDING_VIEW, endsRun,
  lands, putLanded,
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

/** A run whose session met its 5-hour limit in the middle of the build: `left` until the reset. */
const waits = async ($: any, on: any, left = 4 * MINUTE, given: Given = {}) => {
  const w = await started($, on, given)
  fullAt(w, 'five_hour', left)
  await turn($, w, '', 'error', () => builds(w))
  return w
}
const PLAN_CHANGED = "the plan's text changed while it waited (you, or another session). Go on with /dforge:cockpit run, or press a in the cockpit."
const NOT_BY_ITSELF = (why: string) => `the auto run did not go on by itself: ${why}`

test('stood: a plan that somebody changed while the run waited is not gone on with by itself: told, and in the record (B3.60)', async ($, on) => {
  const w = await waits($, on)
  await passes(w, MINUTE)
  // Phase 3 is taken up elsewhere: its mark stays as it is, and the Log gets a line.
  put(w, D1, `${PLAN_TEXT}- 2026-12-15 · phase 3 · taken up after a break; the writer was kept\n`, w.clock.now())
  await passes(w, 5 * MINUTE)
  expect([record(w).state, record(w).kind, record(w).auto, w.clears, w.prompts.length]).toEqual(['stopped', 'limit', undefined, 1, 1])
  expect([w.logs, w.notices]).toEqual([[NOT_BY_ITSELF(PLAN_CHANGED)], [NOT_BY_ITSELF(PLAN_CHANGED)]])
  expect(deeds(w)).toEqual([{ act: 'stop', kind: 'limit' }, { act: 'refused', why: PLAN_CHANGED }])
  // It is the owner's now: nothing tries again, and their Go on takes it up.
  await passes(w, 10 * MINUTE)
  expect([w.logs.length, w.clears]).toEqual([1, 1])
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([record(w).state, w.clears]).toEqual(['running', 2])
})

for (const [what, act] of [
  ['an editor that saves the plan with other line ends and blanks', w => put(w, D1, `${PLAN_TEXT.replaceAll('\n', '  \r\n')}\r\n`, w.clock.now())],
  ['a commit of the owner\'s', w => void (w.detect = detect({ revision: 'feedbeef00112233' }))],
] as [string, (w: World) => void][])
  test(`stood: ${what} holds nothing back (B3.60)`, async ($, on) => {
    const w = await waits($, on)
    act(w)
    await passes(w, 6 * MINUTE)
    expect([record(w).state, w.clears, w.logs]).toEqual(['running', 2, []])
  })

test('stood: a turn of the stopped session itself moves the plan on, and the run with it (B3.60)', async ($, on) => {
  const w = await waits($, on, 6 * MINUTE)
  await passes(w, MINUTE)
  w.limits = LIMITS
  // A command that it left has ended, and woke it.
  await turn($, w, 'The gate has ended.', 'answer', () => builds(w, `${PLAN_TEXT}- 2026-12-15 · phase 3 · the gate passed\n`))
  await passes(w, 7 * MINUTE)
  expect([record(w).state, w.clears, w.logs]).toEqual(['running', 2, []])
})

test('stood: a plan that could not be read as the turn ended is held against nobody (B3.60)', async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => builds(w))
  expect(record(w).stood).toBeDefined()
  fullAt(w, 'five_hour', 4 * MINUTE)
  await turn($, w, '', 'error', () => {
    builds(w, HALF_BUILT)
    w.failRead.add(`/repo/${D1}`)
  })
  await passes(w, MINUTE)
  w.failRead.clear()
  expect([record(w).kind, record(w).stood]).toEqual(['limit', undefined])
  await passes(w, 5 * MINUTE)
  expect([record(w).state, w.clears, w.logs]).toEqual(['running', 3, []])
})

test('API errors: an outage of three hours in the night, then an answer: the run goes on, and nobody is woken (B3.69, B3.70)', LONG, async ($, on) => {
  const w = await started($, on)
  for (const minutes of [1, 5, 15, 30, 60, 60]) {
    // The figures say that a limit is nearly full, and the API that it is reached.
    w.limits = [{ kind: 'five_hour', percentUsed: 99.6, resetsAt: new Date(w.clock.now() + 4 * HOUR).toISOString() }]
    await failsWith($, w, 'rate_limit')
    expect(record(w).state).toBe('running')
    await passes(w, minutes * MINUTE)
    expect(prompts(w).at(-1)).toBe('Continue.')
  }
  await turn($, w, READY, 'answer', () => builds(w))
  expect([record(w).state, record(w).retries, w.clears, w.notices, w.logs]).toEqual(['running', 0, 2, [], []])
  expect(deeds(w)).toEqual([...Array(6).fill({ act: 'retry', why: 'rate_limit' }), { act: 'relay' }])
})

test('API errors: a login that has run out stops the run at once, with its cause in the line, the notice and the row (D3.54, D3.55)', async ($, on) => {
  const w = await started($, on)
  await failsWith($, w, 'authentication_failed')
  const why = 'the login has run out or was refused: /login'
  expect([record(w).state, record(w).kind, record(w).why, w.prompts.length]).toEqual(['stopped', 'error', 'authentication_failed', 1])
  expect([w.line, w.notices]).toEqual([`dforge auto run stopped: ${why} · go on with /dforge:cockpit run`, [`dforge auto run stopped: ${why} · go on with /dforge:cockpit run`]])
  expect(stopRowsOf(w)).toEqual([[`Auto run stopped: ${why}.\n${WAY}`, WAY]])
  await passes(w, 10 * MINUTE)
  expect(w.prompts.length).toBe(1)
  // Signed in again the owner goes on, in the conversation that is open.
  const pane = await asked($, w)
  await pane.press({ key: 'run-here' })
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).why, prompts(w).at(-1)]).toEqual(['running', undefined, 'Go on with the auto run. What stopped it was: an API error.'])
})

const HOLDS: [string, (w: World) => void][] = [
  ['its folder cannot be listed', w => void w.failList.add(`/repo/${FOLDER}`)],
  ['plan.md alone cannot be read', w => void w.failRead.add(`/repo/${D1}`)],
]
const frees = (w: World) => {
  w.failList.clear()
  w.failRead.clear()
}
for (const [what, holds] of HOLDS) {
  test(`held plan: ${what} for two seconds as a session hands off: the run goes on (B3.54)`, async ($, on) => {
    const w = await started($, on)
    await turn($, w, READY, 'answer', () => {
      builds(w)
      holds(w)
    })
    await w.clock.advance(SETTLE)
    frees(w)
    await w.clock.advance(10 * SETTLE)
    expect([record(w).state, record(w).sessions.length, prompts(w).at(-1)]).toEqual(['running', 2, NEXT_PROMPT])
  })

  test(`held plan: ${what} at a limit's reset: the run is taken up all the same (B3.54)`, async ($, on) => {
    const w = await waits($, on)
    await passes(w, 3 * MINUTE)
    // Saved anew with the same words, so that it has to be read again.
    put(w, D1, PLAN_TEXT, w.clock.now())
    holds(w)
    // The first beat past the reset, and two seconds more.
    const { resetsAt } = record(w)
    while (record(w).stampedAt < resetsAt) await w.clock.advance(SETTLE)
    await w.clock.advance(2 * SETTLE)
    expect([record(w).state, w.clears]).toEqual(['stopped', 1])
    frees(w)
    await w.clock.advance(10 * SETTLE)
    expect([record(w).state, w.clears, w.logs]).toEqual(['running', 2, []])
  })
}

test('held plan: one that stays out of reach stops the run at a hand-off, and that is what is said of it (B3.54, D3.55)', async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => {
    builds(w)
    w.failRead.add(`/repo/${D1}`)
  })
  await w.clock.advance(10 * SETTLE)
  expect([record(w).state, record(w).kind, w.clears]).toEqual(['stopped', 'cockpit', 1])
  expect(deeds(w)).toEqual([{ act: 'stop', kind: 'cockpit', why: 'its plan could not be read.' }])
})

for (const minutes of [45, 90])
  test(`gates: a run whose session waits for its own gate of ${minutes} minutes goes on when it ends (B3.30)`, LONG, async ($, on) => {
    const w = await started($, on)
    const endsAt = w.clock.now() + minutes * MINUTE
    await turnWith($, w, [SHELL], 'The gate runs in the background; its end wakes me.')
    if (minutes > 50) {
      await passes(w, 49 * MINUTE)
      expect(w.prompts.length).toBe(1)
      await passes(w, 2 * MINUTE)
      // Asked once, it may say that it waits on: a hand-off here would have the gate stopped.
      expect(prompts(w).at(-1)).toBe(`${NUDGE} If you still wait for what runs in the background (1 shell), say that in one line and end the turn: the run waits for it.`)
      await turnWith($, w, [SHELL], 'The gate still runs.')
    }
    await passes(w, endsAt - w.clock.now())
    expect([record(w).state, w.prompts.length, w.killed]).toEqual(['running', minutes > 50 ? 2 : 1, []])
    await turn($, w, READY, 'answer', () => builds(w))
    expect([record(w).state, w.clears, w.notices]).toEqual(['running', 2, []])
  })

test('gates: a landing by itself waits for its gates as long as the rules allow them (E3.132)', LONG, async ($, on) => {
  const w = await endsRun($, on)
  await turnWith($, w, [{ ...SHELL, description: 'the gates' }], 'main was merged in; the gates run again.')
  await passes(w, 46 * MINUTE)
  expect([prompts(w).length, told(w)]).toEqual([2, LANDING_VIEW])
  await lands($, w, 'Landed: def5678', () => putLanded(w))
  expect(told(w).state).toBe('landed')
})
