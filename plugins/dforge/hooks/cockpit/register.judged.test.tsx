// How an auto run is judged (plan 2026-12-22-2351-runs-and-sessions, Phase 1): when it goes on by itself, what it lives through, and where it stops.
import { expect, test } from 'claude-code/testing'
import { NUDGE, waitingNudge } from './run.mjs'
import type { Given, World } from './register.fixture'
import {
  NOW, FOLDER, PLAN_TEXT, REPORT_TEXT, BUILT, HALF_BUILT, UNMARKED, D1, NOTE, REPORT, LIMITS, detect, CLEAN, setRuns, world, START, TURN,
  sessionStart, turnEnd, run, HOUR, LONG, passes, spawns, ends, stepNo, mainStep, MINUTE, DONE, ownerTypes, NEXT_PROMPT, READY, record, prompts,
  SETTLE, says, turn, builds, started, answered, asked, SHELL, turnWith, clockOf, fullAt, failsWith, WAIT_LINE, askText, BUSY, always, TRIES,
  diskIsBack, MIDWAY, RUN, paneOf, ON, HERE, put, WAY, stopRowsOf, next, starts, stopsWith, writesWhole, MEND, LANDS, TO_BUILD, rm, told,
  LANDING_VIEW, endsRun, lands, putLanded, set_stepNo, SECOND, CSV, GREEN, MERGE_CLAIM, OWN_CLOSE, NOT_LANDED, TO_MEND, MERGED_SAID, claimOf, claimsIt, closes,
  shell, branchIs, edits, uncommitted, pressKey, cardText,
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

test('stood: a Go on by itself that you got ahead of is no news (B3.60)', async ($, on) => {
  const w = await waits($, on)
  let release = () => {}
  w.onMode = () => {
    w.onMode = null
    w.hold = new Promise<void>(resolve => (release = resolve))
  }
  await passes(w, 5 * MINUTE)
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  w.hold = null
  release()
  await passes(w, SETTLE)
  expect([record(w).kind, w.clears, w.notices]).toEqual(['owner', 1, []])
  expect(w.logs).toEqual([NOT_BY_ITSELF('you stopped it or went on with it meanwhile.')])
})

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

/** What the cockpit of another session makes of the wait, once its owner goes on with the plan there (register.told.test.tsx, B3.49). */
const goesOnElsewhere = (w: World) => {
  const { auto: _, waitsIn: __, ...left } = record(w)
  setRuns(w, { '/repo': { ...left, did: [...left.did, { at: w.clock.now(), act: 'refused', why: 'you went on with it in another session.' }] } })
}

test('stood: a wait that its owner ended by going on with the plan in another session is not taken up at the reset, though the plan stands as it did (B3.60)', async ($, on) => {
  const w = await waits($, on)
  await passes(w, MINUTE)
  goesOnElsewhere(w)
  // It has committed and changed files since, and written nothing into the plan.
  w.detect = detect({ revision: 'feedbeef00112233' })
  w.status = uncommitted('src/export/writer.ts')
  await passes(w, MINUTE)
  expect(w.line).toMatch(/^dforge auto run stopped: 5-hour limit reached, resets in \dm · go on with \/dforge:cockpit run$/)
  await passes(w, 10 * MINUTE)
  expect([record(w).state, record(w).kind, w.clears, w.prompts.length]).toEqual(['stopped', 'limit', 1, 1])
  expect([w.logs, w.notices]).toEqual([[], ['The 5-hour limit has reset: go on with /dforge:cockpit run']])
})

test('stood: ended so while the reset is being taken up, it is not taken up either (B3.60)', async ($, on) => {
  const w = await waits($, on)
  w.onMode = () => {
    w.onMode = null
    goesOnElsewhere(w)
  }
  await passes(w, 5 * MINUTE)
  expect([w.onMode, record(w).state, w.clears, w.prompts.length]).toEqual([null, 'stopped', 1, 1])
  expect(w.logs).toEqual([NOT_BY_ITSELF('you stopped it or went on with it meanwhile.')])
})

for (const [what, ends] of [
  ['going on with it elsewhere', goesOnElsewhere],
  ['a Stop pressed elsewhere', w => setRuns(w, { '/repo': { ...record(w), kind: 'owner', limit: undefined, auto: undefined, waitsIn: undefined, stoppedAt: undefined, resetsAt: undefined } })],
] as [string, (w: World) => void][])
  test(`stood: nor one that ${what} ended between the look at the reset and the take-up (B3.60)`, async ($, on) => {
    const w = await waits($, on)
    const { resetsAt } = record(w)
    let isEnded = false
    // The draft is the last thing that is read before the take-up begins.
    Object.defineProperty(w, 'draft', {
      get: () => {
        if (!isEnded && w.clock.now() >= resetsAt) {
          isEnded = true
          ends(w)
        }
        return ''
      },
    })
    await passes(w, 5 * MINUTE)
    expect([isEnded, record(w).state, record(w).auto, w.clears, w.prompts.length]).toEqual([true, 'stopped', undefined, 1, 1])
    expect(w.logs).toEqual([NOT_BY_ITSELF('you stopped it or went on with it meanwhile.')])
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
  const why = 'the cockpit could not start its next step: its plan could not be read'
  const line = `dforge auto run stopped: ${why} · go on with /dforge:cockpit run`
  expect([w.line, w.notices, stopRowsOf(w)]).toEqual([line, [line], [[`Auto run stopped: ${why}.\n${WAY}`, WAY]]])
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

test('gates: a hand-off beside a command that is not the run\'s, a server of the owner\'s, waits for it no longer than before (B3.30)', LONG, async ($, on) => {
  const w = await started($, on)
  builds(w)
  await turnWith($, w, [{ ...SHELL, description: 'the dev server' }], READY)
  await passes(w, 18 * MINUTE)
  expect(w.clears).toBe(1)
  await passes(w, 3 * MINUTE)
  expect([record(w).state, w.clears, w.killed]).toEqual(['running', 2, []])
  // Nor does the report, which ends the run whatever its session says.
  put(w, D1, BUILT(PLAN_TEXT), w.clock.now())
  put(w, REPORT, REPORT_TEXT, w.clock.now())
  await turnWith($, w, [{ ...SHELL, description: 'the dev server' }], 'Verified.')
  await passes(w, 21 * MINUTE)
  expect(record(w).state).toBe('finished')
})

test('gates: a landing by itself waits for its gates as long as the rules allow them (E3.132)', LONG, async ($, on) => {
  const w = await endsRun($, on)
  await turnWith($, w, [{ ...SHELL, description: 'the gates' }], 'main was merged in; the gates run again.')
  await passes(w, 46 * MINUTE)
  expect([prompts(w).length, told(w)]).toEqual([2, LANDING_VIEW])
  await lands($, w, 'Landed: def5678', () => putLanded(w))
  expect(told(w).state).toBe('landed')
})

// ---- A fresh load of this plugin in the run's own session (B3.118) ----

/** The host starts this plugin's hooks anew: an update that is loaded, or a worker that was lost. What the plugin itself knew is gone. */
const loadsAnew = async ($: any, w: World) => {
  await sessionStart($, START)
  await w.clock.advance(SETTLE)
}
/** The same as its owner types it right behind a turn: the session is busy with the host's own command, and idle once that is over. */
const reloads = async ($: any, w: World) => {
  await says($, w, 'busy')
  await loadsAnew($, w)
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
}
/** While `isCut` is set the host never answers such an event: the plugin goes no further there, as one does that a fresh load has taken the place of. */
const cutsOff = (on: any, event = 'turn.complete', which: object = { reason: /./ }) => {
  const host = { isCut: false }
  on(event, which, (_: unknown, e: any, next: any) => (host.isCut ? new Promise(() => {}) : next(e)))
  return host
}
/** The turn ends, and the plugin is loaded anew before it is through with that end. */
const loadsInTheEnd = async ($: any, w: World, host: { isCut: boolean }, answer: string, reason = 'answer') => {
  host.isCut = true
  void $.turn.complete({ ...TURN, answer, reason, isAborted: reason === 'aborted' }).catch(() => undefined)
  await w.clock.advance(0)
  host.isCut = false
  await says($, w, 'idle')
  await loadsAnew($, w)
}
/** A turn of the run is under way, and what its first request had to do is done. */
const inTurn = async ($: any, w: World) => {
  await says($, w, 'busy')
  await mainStep($)
  await w.clock.advance(0)
}
/** From when `isNew` is set the host holds nothing of this plugin's, as in a new process. */
const inNewProcess = (on: any) => {
  const host = { isNew: false }
  on('state.get', { plugin: 'dforge', key: 'known' }, async (_: unknown, e: any, next: any) => {
    const kept = await next(e)
    return host.isNew ? { value: { ...kept.value, value: null } } : kept
  })
  return host
}

test('loaded anew: in the middle of a turn, the run goes on at its end (B3.118)', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await loadsAnew($, w)
  expect([record(w).state, w.line]).toEqual(['running', 'dforge auto run · session 1 of 3'])
  await mainStep($)
  builds(w)
  await turnEnd($, { ...TURN, answer: READY })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).sessions.length, prompts(w).at(-1), w.notices, w.logs]).toEqual(['running', 2, NEXT_PROMPT, [], []])
})

test('loaded anew: while it waits for a limit, the run goes on at the reset (B3.118)', async ($, on) => {
  const w = await waits($, on)
  await passes(w, MINUTE)
  await loadsAnew($, w)
  expect(w.line).toMatch(WAIT_LINE)
  await passes(w, 4 * MINUTE)
  expect([record(w).state, w.clears, w.logs]).toEqual(['running', 2, []])
})

test('loaded anew: between two turns, with a gate still running: the run waits for it as long as before (B3.118)', LONG, async ($, on) => {
  const w = await started($, on)
  await inTurn($, w)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [SHELL] } as any)
  await turnEnd($, { ...TURN, answer: 'The gate runs.' })
  await says($, w, 'idle')
  const by = w.clock.now() + 50 * MINUTE
  await passes(w, 10 * MINUTE)
  await loadsAnew($, w)
  expect(w.line).toBe(`dforge auto run waits for 1 shell · goes on by ${clockOf(w, by)} at the latest`)
  // Plans says it too, not that the run works (X1).
  await answered($, '')
  const pane = await paneOf($)
  await passes(w, 1000)
  expect(await cardText(pane, 'plans')).toContain(`auto run 1 of 3 waits for 1 shell, goes on by ${clockOf(w, by)} at the latest`)
  await passes(w, 38 * MINUTE)
  expect([record(w).state, w.prompts.length, w.notices]).toEqual(['running', 1, []])
  // The gate never ends: its session is asked at the time that it would have been.
  await passes(w, 2 * MINUTE)
  expect([record(w).state, prompts(w).at(-1)]).toEqual(['running', waitingNudge('1 shell')])
})

test('loaded anew: three times in a row, the run has lost nothing (B3.118)', async ($, on) => {
  const w = await started($, on)
  await inTurn($, w)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [SHELL] } as any)
  await turnEnd($, { ...TURN, answer: 'The gate runs.' })
  await says($, w, 'idle')
  const line = `dforge auto run waits for 1 shell · goes on by ${clockOf(w, w.clock.now() + 50 * MINUTE)} at the latest`
  for (let n = 0; n < 3; n += 1) await loadsAnew($, w)
  expect(w.line).toBe(line)
})

test('loaded anew: after an API error, the turn is tried again at its time (B3.118)', LONG, async ($, on) => {
  const w = await started($, on)
  await failsWith($, w, 'overloaded')
  await passes(w, MINUTE)
  await failsWith($, w, 'overloaded')
  await passes(w, 2 * MINUTE)
  await loadsAnew($, w)
  expect(w.line).toBe('dforge auto run · API error, tries again in 3m')
  await passes(w, 2 * MINUTE)
  expect([record(w).state, w.prompts.length]).toEqual(['running', 2])
  await passes(w, MINUTE)
  expect([record(w).state, w.prompts.length, prompts(w).at(-1), w.notices]).toEqual(['running', 3, 'Continue.', []])
})

test('loaded anew: in the second between a hand-off and its judgement, the next session starts all the same (B3.118)', async ($, on) => {
  const w = await started($, on)
  await inTurn($, w)
  builds(w)
  await turnEnd($, { ...TURN, answer: READY })
  await says($, w, 'idle')
  // The host raises an idle session's state to nobody anew.
  await loadsAnew($, w)
  await w.clock.advance(2 * SETTLE)
  expect([record(w).state, record(w).sessions.length, w.clears]).toEqual(['running', 2, 2])
})

test('loaded anew: before the plugin is through with the end of a phase, the next session starts all the same, and once (B3.118)', async ($, on) => {
  const host = cutsOff(on)
  const w = await started($, on)
  await inTurn($, w)
  builds(w)
  await loadsInTheEnd($, w, host, READY)
  await w.clock.advance(3 * SETTLE)
  expect([record(w).state, record(w).sessions.length, w.clears, prompts(w).slice(1), w.notices]).toEqual(['running', 2, 2, [NEXT_PROMPT], []])
})

test('loaded anew: before it is through with the end of a turn that left a gate running, the run waits for that gate as long as before (B3.118)', async ($, on) => {
  const host = cutsOff(on)
  const w = await started($, on)
  await inTurn($, w)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [SHELL] } as any)
  const by = w.clock.now() + 50 * MINUTE
  await loadsInTheEnd($, w, host, 'The gate runs.')
  await w.clock.advance(SETTLE)
  expect([w.line, record(w).state, w.prompts.length]).toEqual([`dforge auto run waits for 1 shell · goes on by ${clockOf(w, by)} at the latest`, 'running', 1])
})

test('loaded anew: before it is through with a turn that an API error ended, the turn is tried again at its time (B3.118)', async ($, on) => {
  const host = cutsOff(on)
  const w = await started($, on)
  await inTurn($, w)
  await $.classic.StopFailure({ error: 'overloaded' } as any)
  await loadsInTheEnd($, w, host, '', 'error')
  await w.clock.advance(SETTLE)
  expect([w.line, deeds(w)]).toEqual(['dforge auto run · API error, tries again in 1m', [{ act: 'retry', why: 'overloaded' }]])
})

test('loaded anew: in the turn that a gate\'s end began, the run waits for that gate no more (B3.118)', async ($, on) => {
  const w = await started($, on)
  await inTurn($, w)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [SHELL] } as any)
  await turnEnd($, { ...TURN, answer: 'The gate runs.' })
  await says($, w, 'idle')
  await w.clock.advance(MINUTE)
  await inTurn($, w)
  await loadsAnew($, w)
  expect(w.line).toBe('dforge auto run · session 1 of 3')
})

test('loaded anew: a command that the session started is still its own, and asked about at its hand-off (B3.118)', async ($, on) => {
  const w = await started($, on)
  await inTurn($, w)
  await starts($, w, SHELL)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [SHELL] } as any)
  await turnEnd($, { ...TURN, answer: 'The gate runs.' })
  await says($, w, 'idle')
  await loadsAnew($, w)
  await inTurn($, w)
  builds(w)
  expect(await stopsWith($, [SHELL], READY)).toStartWith('dforge: these commands of yours still run in the background:\n- b1 · npm test · ')
})

test('loaded anew: at a permission prompt, the owner is told after a minute as they would have been (B3.118)', async ($, on) => {
  const w = await started($, on)
  await inTurn($, w)
  await says($, w, 'waiting', 'permission prompt')
  await loadsAnew($, w)
  expect(w.notices).toEqual([])
  await passes(w, MINUTE)
  expect([record(w).state, w.notices]).toEqual(['waiting', ['dforge auto run waits for you: a permission prompt is open']])
})

test('loaded anew: a turn that the owner\'s Stop came to is the run\'s to its end: a used up approval is refused in it (B3.118)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
  await inTurn($, w)
  expect(await answered($, 'stop')).toBe('Auto run stopped. This session still finishes its turn.')
  await loadsAnew($, w)
  expect((await rm($)).deny).toBeUndefined()
  expect((await rm($)).deny).toContain('is used up, 1 of 1')
})

test('loaded anew: in a turn that answers the owner, the run still waits for them at its end (B3.118)', async ($, on) => {
  const w = await started($, on)
  await ownerTypes($, 'how far are you?')
  await says($, w, 'busy')
  await mainStep($)
  await loadsAnew($, w)
  await turnEnd($, { ...TURN, answer: 'Phase 1 is half done.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).waitingFor, w.prompts.length]).toEqual(['waiting', 'you', 1])
})

test('loaded anew: a stopped run keeps its line and its way on here (B3.118)', async ($, on) => {
  const w = await started($, on)
  await turn($, w, 'Auto run stopped: Phase 3 needs the S3 key.')
  const { line } = w
  await loadsAnew($, w)
  expect([w.line, w.notices.length, stopRowsOf(w).length]).toEqual([line, 1, 1])
  const pane = await asked($, w)
  expect(await askText(pane)).toContain('[Go on here]  [Fresh session]  [Cancel]')
})

// ---- The same in the middle of the landing that follows a run (F3.70, E3.105, E3.153) ----

/** A run whose report is in and whose branch lands: the landing's turn is under way. */
const inLanding = async ($: any, on: any, given: Parameters<typeof endsRun>[2] = {}) => {
  const w = await endsRun($, on, given)
  await inTurn($, w)
  return w
}
const FOLLOWS = PLAN_TEXT.replace('# Export orders to CSV', '# Other plan').replace(/ \(done\)/g, '')

test('loaded anew: in the turn that lands, its claim is held on, a long gate is waited for, and the plan kept to follow starts at the end (B3.118)', LONG, async ($, on) => {
  const w = await inLanding($, on, { files: { [D1]: LANDS('merge', UNMARKED), [SECOND]: FOLLOWS }, act: w => setRuns(w, { '/repo': { ...record(w), then: SECOND } }) })
  for (let n = 0; n < 2; n += 1) {
    await loadsAnew($, w)
    await passes(w, 12 * MINUTE)
    // Nobody else takes the claim over, and nobody is asked how the landing ended.
    expect([told(w), w.clock.now() - claimOf(w).at <= MINUTE, prompts(w).length]).toEqual([LANDING_VIEW, true, 2])
  }
  putLanded(w)
  await turnEnd($, { ...TURN, answer: 'Merged.\n\nLanded: def5678' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([told(w).state, claimOf(w), w.notices.at(-1)]).toEqual(['landed', null, MERGED_SAID])
  await w.clock.advance(SETTLE)
  expect(prompts(w).at(-1)).toContain(`Build ${SECOND}`)
})

test('loaded anew: between the turn that lands and its judgement, what it said counts (B3.118)', async ($, on) => {
  const w = await inLanding($, on)
  await turnEnd($, { ...TURN, answer: 'Not landed: the merge has conflicts in src/export.ts' })
  await says($, w, 'idle')
  await w.clock.advance(0)
  await loadsAnew($, w)
  await w.clock.advance(SETTLE)
  expect([told(w), claimOf(w), prompts(w).length]).toEqual([TO_MEND('the merge has conflicts in src/export.ts'), null, 2])
})

test('loaded anew: before the plugin is through with the end of the turn that lands, what that turn said counts, and nobody is asked for it (B3.118)', async ($, on) => {
  const host = cutsOff(on)
  const w = await inLanding($, on)
  await loadsInTheEnd($, w, host, 'Not landed: the merge has conflicts in src/export.ts')
  await w.clock.advance(SETTLE)
  expect([told(w), claimOf(w), prompts(w).length]).toEqual([TO_MEND('the merge has conflicts in src/export.ts'), null, 2])
})

test('loaded anew: before it is through with a landing that its owner cut short with Escape, nothing more is sent for it (B3.118, F3.70)', async ($, on) => {
  const host = cutsOff(on)
  const w = await inLanding($, on)
  await loadsInTheEnd($, w, host, '', 'aborted')
  await passes(w, 5 * MINUTE)
  expect(prompts(w).length).toBe(2)
})

test('loaded anew: in the middle of the judgement of what the turn that lands said, it is judged from the start, and told once (B3.118)', async ($, on) => {
  const host = cutsOff(on, 'fs.remove', { path: /claims.merge-\w+\.json$/ })
  const w = await inLanding($, on)
  await turnEnd($, { ...TURN, answer: 'Not landed: the merge has conflicts in src/export.ts' })
  await says($, w, 'idle')
  const { length } = w.notices
  // It is cut off as it gives the claim back, before it says anywhere how the landing ended.
  host.isCut = true
  await w.clock.advance(SETTLE)
  expect(told(w)).toEqual(LANDING_VIEW)
  host.isCut = false
  await loadsAnew($, w)
  await w.clock.advance(SETTLE)
  expect([told(w), claimOf(w), prompts(w).length, w.notices.length - length]).toEqual([TO_MEND('the merge has conflicts in src/export.ts'), null, 2, 1])
})

test("loaded anew: by the host's own command right behind the turn that lands: that command is no turn, so what was said is judged, the claim given back and the plan kept to follow started (B3.118)", async ($, on) => {
  const w = await inLanding($, on, { files: { [D1]: LANDS('merge', UNMARKED), [SECOND]: FOLLOWS }, act: w => setRuns(w, { '/repo': { ...record(w), then: SECOND } }) })
  await turnEnd($, { ...TURN, answer: 'Not landed: the merge has conflicts in src/export.ts' })
  await says($, w, 'idle')
  await reloads($, w)
  await w.clock.advance(SETTLE)
  expect([told(w), claimOf(w), prompts(w).slice(2)]).toEqual([TO_MEND('the merge has conflicts in src/export.ts'), null, [expect.stringContaining(`Build ${SECOND}`)]])
})

test('loaded anew: behind the turn that lands, while an agent of it works on: what was said is judged all the same (B3.118)', async ($, on) => {
  const w = await inLanding($, on)
  await turnEnd($, { ...TURN, answer: 'Not landed: the merge has conflicts in src/export.ts' })
  // The host calls the session busy as long as that agent runs.
  await loadsAnew($, w)
  await w.clock.advance(SETTLE)
  expect([told(w), claimOf(w), prompts(w).length]).toEqual([TO_MEND('the merge has conflicts in src/export.ts'), null, 2])
})

for (const [how, loads] of [['', loadsAnew], [", also by the host's own command", reloads]] as [string, typeof loadsAnew][])
  test(`loaded anew${how}: a landing that waits for another one goes out once that has ended, and is told of once (B3.118)`, async ($, on) => {
    const w = await endsRun($, on, { act: w => claimsIt(w) })
    const { state } = told(w)
    await loads($, w)
    await w.clock.advance(MINUTE)
    expect([state, told(w).state, closes(w)]).toEqual(['waiting', 'waiting', []])
    delete w.files[MERGE_CLAIM]
    await w.clock.advance(MINUTE)
    expect([closes(w), told(w), w.logs.filter(one => one.includes('waits to land')).length]).toEqual([[OWN_CLOSE()], LANDING_VIEW, 1])
  })

test('loaded anew: what is heard of the session while the host is still asked what it does is the newer word (B3.118)', async ($, on) => {
  const w = await endsRun($, on, { act: w => claimsIt(w) })
  await says($, w, 'busy')
  w.onInfo = () => says($, w, 'idle')
  await loadsAnew($, w)
  delete w.files[MERGE_CLAIM]
  await w.clock.advance(MINUTE)
  expect([w.onInfo, closes(w), told(w)]).toEqual([null, [OWN_CLOSE()], LANDING_VIEW])
})

test("loaded anew: by the host's own command, once the owner has stopped a landing: the auto run that they ask for next starts (B3.118)", async ($, on) => {
  const w = await inLanding($, on, { files: { [D1]: LANDS('merge', UNMARKED), [SECOND]: FOLLOWS } })
  await answered($, 'stop')
  await turnEnd($, { ...TURN, answer: 'I landed nothing.' })
  await says($, w, 'idle')
  await reloads($, w)
  expect(await answered($, `run ${SECOND}`)).toBe(`Auto run starting: ${SECOND}.`)
  await w.clock.advance(SETTLE)
  expect([record(w).plan, record(w).state]).toEqual([SECOND, 'running'])
})

test("loaded anew: what the owner stopped lands nothing in the turn that still runs, before its next step nor after it (B3.118, F3.70)", async ($, on) => {
  const w = await inLanding($, on, { shellAnswer: DONE })
  const merges = async () => (await shell($, { command: 'git merge --ff-only dforge/x', timeout: undefined })).deny
  await answered($, 'stop')
  await w.clock.advance(0)
  await loadsAnew($, w)
  expect(await merges()).toContain('the owner stopped this landing')
  await mainStep($)
  expect(await merges()).toContain('the owner stopped this landing')
  await turnEnd($, { ...TURN, answer: 'I landed nothing.' })
  await says($, w, 'idle')
  await w.clock.advance(MINUTE)
  expect([told(w), claimOf(w), prompts(w).length]).toEqual([NOT_LANDED('you stopped it'), null, 2])
})

test('loaded anew: in the conversation that was cleared for the landing, before its turn begins, it goes on (B3.118)', async ($, on: any) => {
  // The clear for it takes its time, as in a real session.
  let clock: World['clock'] | null = null
  on('command.run', { command: 'clear' }, async (_: unknown, e: any, next: any) => {
    await clock?.sleep(20)
    return next(e)
  })
  const w = await endsRun($, on, { act: w => Object.assign(w, { tokens: 900_000 }) && (clock = w.clock) })
  await w.clock.advance(SETTLE)
  expect([w.clears, closes(w).length]).toEqual([2, 1])
  await loadsAnew($, w)
  await inTurn($, w)
  putLanded(w)
  await turnEnd($, { ...TURN, answer: 'Merged.\n\nLanded: def5678' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([told(w), claimOf(w), w.notices.at(-1), prompts(w).length]).toEqual([{ state: 'landed', by: 'merge', into: 'main' }, null, MERGED_SAID, 2])
})

for (const [name, act] of [
  ['their next press', async ($: any, w: World) => {
    await answered($, '')
    const pane = await paneOf($)
    await w.clock.advance(SETTLE)
    await pressKey(pane, w, 'land-merge')
    await w.clock.advance(SETTLE)
    expect(closes(w).length).toBe(2)
  }],
  ['a conversation that they left, and came back to', async ($: any, w: World) => {
    const left = w.sessionId
    await $.command.run({ command: 'clear' })
    w.sessionId = left
  }],
] as [string, ($: any, w: World) => Promise<void>][])
  test(`loaded anew: the owner's stop of a landing holds no longer than to ${name}: no merge of theirs is refused for it (B3.118, F3.70)`, async ($, on) => {
    const w = await inLanding($, on, { shellAnswer: DONE })
    const merges = async () => (await shell($, { command: 'git merge --ff-only dforge/x', timeout: undefined })).deny
    await answered($, 'stop')
    await turnEnd($, { ...TURN, answer: 'I landed nothing.' })
    await says($, w, 'idle')
    await w.clock.advance(MINUTE)
    await act($, w)
    await inTurn($, w)
    expect(await merges()).toBeUndefined()
    await loadsAnew($, w)
    expect(await merges()).toBeUndefined()
  })

test('stop: one that comes while the host still takes the landing down for a new load: no Close goes in after it, and the conversation is not cleared (B3.118, F3.70)', async ($, on) => {
  let act: (() => Promise<unknown>) | null = null
  on('state.set', { plugin: 'dforge', key: 'carried' }, async (_: unknown, e: any, next: any) => {
    const now = JSON.stringify(e).includes('"isSent":true') ? act : null
    if (now !== null) act = null
    await now?.()
    return next(e)
  })
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) }, tokens: 100_000 })
  branchIs(w)
  act = () => answered($, 'stop')
  await turn($, w, 'Verified.', 'answer', () => {
    put(w, D1, LANDS('merge'), NOW + 1000)
    put(w, REPORT, GREEN, NOW + 1000)
    w.tokens = 900_000
  })
  const { clears } = w
  await w.clock.advance(SETTLE)
  await w.clock.advance(SETTLE)
  expect([act, told(w), closes(w), w.clears - clears]).toEqual([null, NOT_LANDED('you stopped it'), [], 0])
})

test('loaded anew: at a permission prompt of the landing its owner is told after a minute, and it goes on from there (B3.118, E3.153)', async ($, on) => {
  const w = await inLanding($, on)
  await says($, w, 'waiting', 'permission prompt')
  await loadsAnew($, w)
  await w.clock.advance(MINUTE)
  expect([told(w), w.notices.at(-1)]).toEqual([{ state: 'waiting', why: 'a permission prompt is open' }, `"${CSV}" waits to land: a permission prompt is open.`])
  await says($, w, 'busy')
  await w.clock.advance(MINUTE)
  expect(told(w)).toEqual(LANDING_VIEW)
})

test('loaded anew: a landing over whose turn the owner typed stays theirs: nobody is asked how it ended (B3.118, G3.94)', async ($, on) => {
  const w = await inLanding($, on)
  await ownerTypes($, 'wait: which commit do you merge?')
  await w.clock.advance(0)
  await loadsAnew($, w)
  await turnEnd($, { ...TURN, answer: 'b0b1b2b3. I wait for your word.' })
  await says($, w, 'idle')
  await w.clock.advance(MINUTE)
  expect([told(w), prompts(w).length]).toEqual([NOT_LANDED('you went on in its session'), 2])
})

for (const [name, act, why] of [
  ['a file that a session of the run wrote, and no commit holds, keeps the branch', () => {}, TO_MEND('src/export/zip.ts is not committed where it was built')],
  ['words of the owner after the report keep it too', ($: any) => ownerTypes($, 'show me the report'), NOT_LANDED('you went on in its session')],
] as [string, ($: any) => unknown, object][])
  test(`loaded anew: in the run's last turn, ${name} (B3.118, E3.105, G3.94)`, async ($, on) => {
    const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) }, tokens: 100_000 })
    branchIs(w)
    await inTurn($, w)
    await edits($, w, 'src/export/zip.ts', 'x', { tool: 'Write', file_path: '/repo/src/export/zip.ts', content: 'x' })
    put(w, D1, LANDS('merge'), NOW + 1000)
    put(w, REPORT, GREEN, NOW + 1000)
    w.status = uncommitted('src/export/zip.ts')
    await act($)
    await w.clock.advance(0)
    await loadsAnew($, w)
    await turnEnd($, { ...TURN, answer: 'Verified.' })
    await says($, w, 'idle')
    await w.clock.advance(2 * SETTLE)
    expect([told(w), prompts(w).length]).toEqual([why, 1])
  })

test('a new process: a run whose conversation is open twice stays with the session that builds it (B3.118)', async ($, on) => {
  const host = inNewProcess(on)
  const w = await started($, on)
  host.isNew = true
  // `claude --continue` in a second terminal, which may open on a dialog of the host's: the first one stamps the record each minute.
  w.doing = { status: 'waiting', waitingFor: 'dialog open' }
  await loadsAnew($, w)
  for (let n = 0; n < 5; n += 1) {
    expect([record(w).state, w.line]).toEqual(['running', undefined])
    setRuns(w, { '/repo': { ...record(w), stampedAt: w.clock.now() } })
    await passes(w, MINUTE)
  }
  // Closing it again ends nothing either.
  await $.session.end({ reason: 'prompt_input_exit', sessionId: w.sessionId, resume: { id: w.sessionId } } as any)
  await w.clock.advance(SETTLE)
  expect([record(w).state, w.prompts.length, w.notices, w.logs]).toEqual(['running', 1, [], []])
})

test('a new process: a run whose own died in a turn is told as stopped once nobody has stamped it for a minute (B3.118)', async ($, on) => {
  const host = inNewProcess(on)
  const w = await started($, on)
  host.isNew = true
  await loadsAnew($, w)
  await passes(w, 2 * MINUTE)
  expect([record(w).state, record(w).kind, w.prompts.length]).toEqual(['stopped', 'closed', 1])
  expect(w.notices).toEqual(['dforge auto run stopped: its session closed · go on with /dforge:cockpit run'])
  // Nobody took a list of its files: Go on asks whose they are.
  expect(record(w).leftFiles).toBeUndefined()
})

test('a new process: a run that died with the machine is told in its own conversation, opened again hours later, once (F3.321)', async ($, on) => {
  const host = inNewProcess(on)
  const w = await started($, on)
  host.isNew = true
  setRuns(w, { '/repo': { ...record(w), stampedAt: w.clock.now() - 8 * 60 * MINUTE } })
  await loadsAnew($, w)
  await passes(w, 2 * MINUTE)
  await loadsAnew($, w)
  await passes(w, 2 * MINUTE)
  expect([record(w).state, record(w).kind, w.prompts.length]).toEqual(['stopped', 'closed', 1])
  expect(w.notices).toEqual(['dforge auto run stopped: its session closed · go on with /dforge:cockpit run'])
})

test('a new process: a stopped run whose last turn still runs in the other terminal is not gone on with beside it (B3.118)', async ($, on) => {
  const host = inNewProcess(on)
  const w = await started($, on)
  await inTurn($, w)
  expect(await answered($, 'stop')).toBe('Auto run stopped. This session still finishes its turn.')
  host.isNew = true
  w.doing = { status: 'idle' }
  await loadsAnew($, w)
  expect(record(w).isTurnOn).toBe(true)
  expect(await answered($, 'run')).toBe('Its last session still finishes its turn: go on once that ends.')
  // The first terminal stamps it as long as the turn runs; gone, it holds nothing up for more than three minutes.
  await passes(w, 4 * MINUTE)
  expect(await answered($, 'run')).toBe('Cockpit opened.')
})

test('a new process: a wait is carried on in the conversation that was resumed, once, whoever else has it open (B3.118)', async ($, on) => {
  const host = inNewProcess(on)
  const w = await waits($, on)
  await passes(w, MINUTE)
  host.isNew = true
  await loadsAnew($, w)
  expect(w.line).toMatch(WAIT_LINE)
  await passes(w, 5 * MINUTE)
  expect([record(w).state, w.clears]).toEqual(['running', 2])
})

test('a new process: a record that cannot be read at its start is asked for again a minute later (B3.118)', async ($, on) => {
  const w = world(on, { files: MIDWAY, status: CLEAN, options: { openAtStart: 'never' } })
  w.engine = $
  setRuns(w, { '/repo': { ...RUN, state: 'stopped', kind: 'limit', limit: 'five_hour', resetsAt: NOW + 2.5 * MINUTE, auto: true, waitsIn: 's1' } })
  // Git does not say whose checkout it is, and nothing is known of its runs then.
  w.failStat.add('/repo/.git')
  w.failVcs = true
  await loadsAnew($, w)
  expect(w.line).toBeUndefined()
  w.failStat.clear()
  w.failVcs = false
  await passes(w, MINUTE)
  expect(w.line).toMatch(WAIT_LINE)
  await passes(w, 2 * MINUTE)
  expect([record(w).state, w.clears]).toEqual(['running', 1])
})

test('limit: what the owner types while the run waits makes the stop theirs at once, and a fresh load does not take it back (B3.118)', async ($, on) => {
  const w = await waits($, on)
  await ownerTypes($, 'what now?')
  await turn($, w, 'It waits for the limit.')
  expect([record(w).auto, record(w).takenUp]).toEqual([undefined, undefined])
  expect(w.line).toMatch(/^dforge auto run stopped: 5-hour limit reached, resets in \dm · go on with \/dforge:cockpit run$/)
  expect(deeds(w).at(-1)).toEqual({ act: 'refused', why: 'you typed in its session.' })
  await loadsAnew($, w)
  await passes(w, 6 * MINUTE)
  expect([record(w).state, w.clears, w.notices]).toEqual(['stopped', 1, ['The 5-hour limit has reset: go on with /dforge:cockpit run']])
})

// ---- Where a run's commits go (D3.66, B3.91) ----

const AWAY = `the checkout is on main, and the plan is built on ${HERE}`
const commitsOn = (branch: string | null, n: number, over: Record<string, unknown> = {}) => detect({ branch, revision: `c${n}c${n}c${n}c${n}00000000`, ...over })
/** A session of the run commits a phase on `branch`, marks it and hands off, its note right for where it stands. */
const handsOffOn = ($: any, w: World, branch: string | null, text = PLAN_TEXT, n = 1, over: Record<string, unknown> = {}) =>
  turn($, w, READY, 'answer', () => {
    builds(w, text)
    w.detect = commitsOn(branch, n, over)
    writesWhole(w)
  })

test('branch: somebody switched the checkout while a phase was built: the run stops at the hand-off and says what to do (D3.66)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) } })
  await handsOffOn($, w, 'main', LANDS('merge', PLAN_TEXT))
  expect([record(w).state, record(w).kind, w.clears, w.prompts.length]).toEqual(['stopped', 'branch', 1, 1])
  const line = `dforge auto run stopped: ${AWAY} · switch to ${HERE}, then go on with /dforge:cockpit run`
  expect([w.line, w.notices]).toEqual([line, [line]])
  const way = `Switch to ${HERE}, then go on: /dforge:cockpit run, or press a in the cockpit · Dismiss: d`
  expect(stopRowsOf(w)).toEqual([[`Auto run stopped: ${AWAY}.\n${way}`, way]])
  // Nothing goes on from here; from the plan's own branch it does, and looks for the commits first.
  expect(await answered($, 'run')).toBe(`Built on ${HERE}: start it there.`)
  w.detect = commitsOn(HERE, 2)
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([record(w).state, w.clears]).toEqual(['running', 2])
  expect(prompts(w).at(-1)).toContain(`This checkout stood on main as the last session handed off, and the plan is built on ${HERE}: the run stopped for it.`)
  expect(prompts(w).at(-1)).toContain('The last session of this run ended early. Commits after a1b2c3d4e5f60718 and every other uncommitted change are its work')
})

test('branch: a commit checked out in its place stops the run too, for a detached head has a commit and no branch (D3.66)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) } })
  await handsOffOn($, w, null, LANDS('merge', PLAN_TEXT))
  expect([record(w).state, record(w).sessions.length, w.notices]).toEqual(['stopped', 1, [`dforge auto run stopped: the checkout is on a detached head, and the plan is built on ${HERE} · switch to ${HERE}, then go on with /dforge:cockpit run`]])
})

test('branch: on the plan\'s own one the run goes on, and a turn that only looks at another commit is no hand-off (D3.66)', LONG, async ($, on) => {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) } })
  // Verify times the base: a detached head, and a turn that ends on the gate.
  w.detect = commitsOn(null, 9)
  await turnWith($, w, [SHELL], 'The baseline runs.')
  await failsWith($, w, 'overloaded')
  expect([record(w).state, record(w).retries]).toEqual(['running', 1])
  await handsOffOn($, w, HERE, LANDS('merge', PLAN_TEXT))
  expect([record(w).state, record(w).sessions.length, w.notices]).toEqual(['running', 2, []])
})

// What the engine answers while another program holds the checkout's HEAD: a detached one has its commit.
const HEAD_HELD = detect({ branch: null, revision: null })

test('branch: a HEAD that another program holds as the session hands off is no other branch (D3.66, B3.54)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) } })
  await turn($, w, READY, 'answer', () => {
    builds(w, LANDS('merge', PLAN_TEXT))
    w.detect = HEAD_HELD
  })
  expect([record(w).state, record(w).sessions.length, prompts(w).at(-1), w.notices]).toEqual(['running', 2, NEXT_PROMPT, []])
})

test('branch: nor at a limit\'s reset, where the run is taken up all the same (D3.66, B3.54)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) } })
  fullAt(w, 'five_hour', 4 * MINUTE)
  await turn($, w, '', 'error', () => builds(w, LANDS('merge', PLAN_TEXT)))
  w.detect = HEAD_HELD
  await passes(w, 5 * MINUTE)
  expect([record(w).state, w.clears, w.logs]).toEqual(['running', 2, []])
})

test('branch: a session that committed on main with no Branch line stops the run after one phase, and Go on has the next one make the branch (B3.91)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: UNMARKED }, detect: commitsOn('main', 0) })
  await handsOffOn($, w, 'main')
  const why = 'its commits stand on main, and the plan has no Branch line'
  expect([record(w).state, record(w).kind, record(w).sessions.length, w.line]).toEqual(['stopped', 'branch', 1, `dforge auto run stopped: ${why} · go on with /dforge:cockpit run`])
  // It handed off: what the next session does counts from here.
  expect([record(w).phasesDone, record(w).head]).toEqual([2, 'c1c1c1c100000000'])
  expect(stopRowsOf(w)[0]![0]).toStartWith(`Auto run stopped: ${why}. To build on there, write **Branch:** main under the plan's Approved line first.\nGo on, and the next session makes the plan's branch from them: `)
  const pane = await asked($, w)
  expect((await askText(pane)).join(' ').replace(/\s+/g, ' ')).toContain("What is built stands on the default branch. A fresh session first makes the plan's branch from there and takes it along.")
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  const next = prompts(w).at(-1)!
  expect(next).toContain("Make `dforge/2026-12-10-export-csv` from the present commit, switch to it, and write under the plan's \"**Approved:**\" line `**Branch:** dforge/2026-12-10-export-csv` and `**From:** main at c0c0c0c`")
  expect(next).not.toContain('what it asked of them is done')
  expect(next).not.toContain('ended early')
  // It does, and the run goes on to its end.
  await handsOffOn($, w, 'dforge/2026-12-10-export-csv', ON('dforge/2026-12-10-export-csv', BUILT(PLAN_TEXT)), 2)
  expect([record(w).state, record(w).sessions.length]).toEqual(['running', 3])
})

test('branch: with phases built on main before the run its Go on names no commit for the From line, for the present one lies behind them (B3.91)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: PLAN_TEXT }, detect: commitsOn('main', 0) })
  await handsOffOn($, w, 'main', BUILT(PLAN_TEXT))
  expect([record(w).state, record(w).kind]).toEqual(['stopped', 'branch'])
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect(prompts(w).at(-1)).toContain('`**From:** main at <the sha7 of the commit before its first one>`')
})

for (const [what, text, at, isOn] of [
  ['on a branch of the owner\'s with no line', PLAN_TEXT, ['feat/mine', {}], true],
  ['on main, which the plan names', ON('main', PLAN_TEXT), ['main', {}], true],
  ['on master, in a repository with no remote', PLAN_TEXT, ['master', { defaultBranch: null, remote: null }], false],
  ['on main, where a remote was added by hand and names no default', PLAN_TEXT, ['main', { defaultBranch: null }], false],
  ['on main, where the remote\'s default is another', PLAN_TEXT, ['main', { defaultBranch: 'develop' }], true],
] as [string, string, [string, Record<string, unknown>], boolean][])
  test(`branch: a session that commits ${what} ${isOn ? 'hands the run on' : 'stops it'} (B3.91)`, async ($, on) => {
    const [branch, over] = at
    const w = await started($, on, { files: { [D1]: text.replaceAll(' (done)', '') }, detect: commitsOn(branch, 0, over) })
    await handsOffOn($, w, branch, text, 1, over)
    expect([record(w).state, record(w).sessions.length]).toEqual(isOn ? ['running', 2] : ['stopped', 1])
  })

test('branch: a hand-off with nothing committed yet goes on, and the next session is told to make the branch (B3.91)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: UNMARKED }, detect: commitsOn('main', 0) })
  await handsOffOn($, w, 'main', PLAN_TEXT, 0)
  expect([record(w).state, record(w).sessions.length]).toEqual(['running', 2])
  expect(prompts(w).at(-1)).toContain('what is built of it stands on main, the default branch. Make `dforge/2026-12-10-export-csv` from the present commit')
})

// ---- Nobody is at the prompt (B3.72) ----

/** The model calls the question dialog, which its owner would answer. */
const asksDialog = async ($: any, w: World): Promise<any> => {
  w.dialog = { answers: { 'Comma or semicolon?': 'Comma' } }
  return $.tool.call({ tool: 'AskUserQuestion', tool_use_id: `q${set_stepNo(stepNo + 1)}`, questions: [{ question: 'Comma or semicolon?', header: 'Delimiter', multiSelect: false, options: [] }] })
}
const NOT_ASKED = "dforge: this is an auto run and nobody is at the prompt, so the question was not asked. Take the option you would recommend and write it in the plan's Log as an Owner choice, or defer it as an item, as dforge:handoff's auto-run.md says; then go on."

test('asks: a dialog in a run\'s own turn is refused at once with what to do, though its record cannot be read (B3.72)', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  expect((await asksDialog($, w)).deny).toBe(NOT_ASKED)
  const files = ['.dforge/runs/main.json', '.dforge/runs/main.last.json'].map(path => [path, w.files[`/repo/${path}`]!.text] as const)
  for (const [path] of files) put(w, path, '\0\0\0', w.clock.now())
  expect((await asksDialog($, w)).deny).toBe(NOT_ASKED)
  for (const [path, text] of files) put(w, path, text, w.clock.now())
  // The turn goes on with it, and the run with the turn.
  await turnEnd($, { ...TURN, answer: 'It takes the comma.' })
  expect([record(w).state, w.notices]).toEqual(['running', []])
})

test('asks: after a fresh load of the plugin in the middle of a run\'s turn too (B3.72, B3.118)', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await loadsAnew($, w)
  expect((await asksDialog($, w)).deny).toBe(NOT_ASKED)
})

test('asks: a turn that the owner typed into, a run they stopped and a session with no run keep the dialog (B3.72)', async ($, on) => {
  const w = await started($, on)
  const isAsked = async () => (await asksDialog($, w)).deny === undefined
  await ownerTypes($, 'which delimiter do we use?')
  await says($, w, 'busy')
  await mainStep($)
  expect(await isAsked()).toBe(true)
  await turnEnd($, { ...TURN, answer: 'Comma.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  // "go on" is the run's word: the turn it starts asks nobody, until the owner stops the run in it.
  await ownerTypes($, 'go on')
  await says($, w, 'busy')
  await mainStep($)
  expect(await isAsked()).toBe(false)
  expect(await answered($, 'stop')).toBe('Auto run stopped. This session still finishes its turn.')
  expect(await isAsked()).toBe(true)
  await turnEnd($, { ...TURN, answer: 'Done.' })
  await says($, w, 'idle')
  await says($, w, 'busy')
  await mainStep($)
  expect(await isAsked()).toBe(true)
})

test('asks: in the landing after a run a dialog is refused with how a landing ends (B3.72)', async ($, on) => {
  const w = await endsRun($, on)
  await says($, w, 'busy')
  await mainStep($)
  expect((await asksDialog($, w)).deny).toBe('dforge: the cockpit sent this landing and nobody is at the prompt, so the question was not asked. When the branch cannot land without the answer, land nothing and end with `Not landed: <why>`.')
})

// ---- A question above the closing line (B3.35, D3.83) ----

const ASKED_ROW = "- what your last message asks, which nobody reads: write it under the note's `## Open questions`, its options with the one you recommend first"
const handsOffWith = (above: string) => `${above}\n\n\`Continue from ${NOTE}: phase 3, answer "what now?" in the export.\``

test('asks: a question above the closing line is sent back once, for the note, and then the run goes on (B3.35, D3.83)', async ($, on) => {
  const w = await started($, on)
  const asking = handsOffWith('Phase 2 is done. Should the old export table be dropped, or kept for a release?')
  await turn($, w, asking, 'answer', () => builds(w))
  expect([record(w).sessions.length, w.clears, prompts(w).at(-1)]).toEqual([1, 1, MEND(ASKED_ROW)])
  // Whatever it answers: one that asks again has been told.
  await turn($, w, asking)
  expect([record(w).state, record(w).sessions.length, prompts(w).at(-1), w.notices]).toEqual(['running', 2, NEXT_PROMPT, []])
  // The next session is told again first.
  await turn($, w, asking, 'answer', () => builds(w, BUILT(PLAN_TEXT)))
  expect([record(w).sessions.length, prompts(w).at(-1)]).toEqual([2, MEND(ASKED_ROW)])
})

test('asks: a question that is only quoted, or stands in the next step, holds no hand-off up (B3.35)', async ($, on) => {
  const w = await started($, on)
  await turn($, w, handsOffWith('Phase 2 is done: the test "does Excel open it?" passes, and `a ? b : c` is gone.'), 'answer', () => builds(w))
  expect([record(w).sessions.length, w.clears, prompts(w).at(-1)]).toEqual([2, 2, NEXT_PROMPT])
})

test('asks: with a note that lacks something the session hears of both at once (B3.35)', async ($, on) => {
  const w = await started($, on)
  await turn($, w, handsOffWith('Keep the table?'), 'answer', () => {
    builds(w)
    writesWhole(w, text => text.replace(/\*\*Resume:\*\*[^\n]*\n/, ''))
  })
  expect(prompts(w).at(-1)).toBe(MEND(`- its \`**Resume:**\` line, as dforge:handoff's note.md has it\n${ASKED_ROW}`))
  // The note stays so: that stops the run, by what it lacks and not by the question.
  await turn($, w, handsOffWith('Keep the table?'))
  expect([record(w).state, record(w).kind, record(w).reason]).toEqual(['stopped', 'note', 'the Resume line'])
})

// ---- An agent that never ends (B3.31) ----

/** A main turn of the run that ends on `tasks`, one of them an agent: the host says busy while it works. */
const waitsForAgents = async ($: any, w: World, tasks: unknown[] = []) => {
  await says($, w, 'busy')
  await mainStep($)
  await spawns($, w, 'a1', 'Review the diff')
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: 'a1', type: 'subagent', status: 'running', description: 'Review the diff' }, ...tasks] } as any)
  await turnEnd($, { ...TURN, answer: 'The reviewer reads; I wait for it.' })
}

test('agents: a run whose session waits for one for over an hour tells its owner once, and goes on waiting (B3.31)', LONG, async ($, on) => {
  const w = await started($, on)
  await waitsForAgents($, w)
  await passes(w, 59 * MINUTE)
  expect(w.notices).toEqual([])
  await passes(w, 2 * MINUTE)
  const said = 'dforge auto run has waited for 1 agent for over an hour'
  expect([w.notices, record(w).state, w.prompts.length]).toEqual([[said], 'running', 1])
  await passes(w, 180 * MINUTE)
  expect([w.notices.length, record(w).state]).toEqual([1, 'running'])
  // The next turn that waits so long is told of again, by all that it waits for.
  await waitsForAgents($, w, [SHELL])
  await passes(w, 61 * MINUTE)
  expect(w.notices).toEqual([said, 'dforge auto run has waited for 1 agent, 1 shell for over an hour'])
})

test('agents: one that has just ended is waited for no more (B3.31)', LONG, async ($, on) => {
  const w = await started($, on)
  await waitsForAgents($, w)
  await passes(w, 59 * MINUTE)
  await ends($, w, 'a1')
  await says($, w, 'idle')
  await passes(w, 1.5 * MINUTE)
  expect([record(w).state, w.notices]).toEqual(['running', []])
})

test('agents: nothing is told of a run that waits for its owner, for its own command or for the API (B3.31)', LONG, async ($, on) => {
  const w = await started($, on)
  await ownerTypes($, 'how far are you?')
  await turn($, w, 'Half way.')
  await passes(w, 70 * MINUTE)
  expect([record(w).waitingFor, w.notices]).toEqual(['you', []])
  // "a background shell alone is idle", as the host says it.
  await turnWith($, w, [SHELL], 'The gate runs.')
  await passes(w, 49 * MINUTE)
  await turnWith($, w, [SHELL], 'It still runs.')
  await passes(w, 49 * MINUTE)
  for (const minutes of [1, 5, 15, 30, 60]) {
    await failsWith($, w, 'overloaded')
    await passes(w, minutes * MINUTE)
  }
  expect([record(w).state, w.notices]).toEqual(['running', []])
})
