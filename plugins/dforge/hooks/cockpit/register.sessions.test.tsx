import type { CommandRunInput } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { claimName, claimText, mergeClaimName, mergeClaimWords, mergeTurnWords, closeWhereWords } from './claims.mjs'
import { landingName } from './landing.mjs'
import { PALETTES, paint } from './palette.mjs'
import { BACKGROUND_WHY, NUDGE, PLANNING_LINE } from './run.mjs'
import type { File, World, Given } from './register.fixture'
import {
  NOW, FOLDER, PLAN_TEXT, NOTE_TEXT, REPORT_TEXT, FINISHED_REPORT, BUILT, CLOSED, UNMARKED, OTHER, OLDER, D1, NOTE, REPORT, SECOND, HOME, detect, status,
  CLEAN, world, START, TURN, STEP, stepTurn, clock, sessionStart, turnEnd, run, PANE, real, runsIn, words, itemRowsOf, rowsOf, rowText, headline, label, place,
  opened, expectState, start, HOUR, DAY, LONG, passes, spawns, ends, background, described, leaves, moved, shownTitle, inSettings, DUE, OFFER, past,
  remind, remindPlain, NOTE_DUE, remindOwn, stopInside, noted, HALF, CSV, stepNo, mainStep, crossesAgain, closedSession, shellText, taskEnds, MINUTE,
  wakeWords, wakeUps, SERVER, waitsFor, awayWords, usesSkill, ownerWrites, working, endsWith, opens, breaksOff, HELD, DONE, shell, ROW, GO_ON_LINE,
  ROOT_NOTE, OTHER_NOTE, writtenAt, writesNote, ownerTypes, handsOff, turnSays, START_PROMPT, MAKE_BRANCH, FIRST_PROMPT, NEXT_PROMPT, READY, LABELS,
  QUESTION, record, prompts, SETTLE, runSession, says, turn, builds, wholeNote, picks, isSentBack, started, answered, asked, turnWith, WATCH, CI, fullAt,
  changed, DEAD, askText, named, doneIn, RUN, paneOf, withRun, WORKTREE, recordAt, stands, startedThere, WORK, PIECE, PIECE_PLAN, PIECE_NOTE,
  PIECE_REPORT, STUDIO, ON, HERE, put, listsOf, listedNotes, PICKED_AUTO, sends, OLD_RUN, OLD_REASON, ASIDE, oldRunSession, settles, runsOf, SPELLED, LIVE_THERE,
  bare, CLAIMS, claims, resumable, resumes, NOTE_AT, REFUSED, REFUSALS, LATE, UNLISTED, DESIGN, PLAN_NEXT, VERIFIED, next, panedWith, hasKey,
  PIECE_QUESTIONS, OTHER_REPORT, SUB_PIECE, SUB_PLAN, DROPPED, STILL_ON, READS, JUDGE_LIMIT, JUDGE_STOPPED, judges, changes, GATE, DEV, starts, stopsWith,
  heldTurn, heldRunTurn, wokenTurn, STOPPED_LINE, listOf, reports, agentLeaves, edits, BUILDING, DONE_TOO, PIECE_TEXT, sizesOf, onPiece, crossesAgainTo,
  buildsPhase, tooBig, compacts, clearedTo, uncommitted, NAMES_FILE, commits, HAND_SAID, TALK, TALK_NOTE, PRESS, attended, handRow, handButtons, presses,
  notes, noteTurn, LACKS, WHERE_LINE, without, asks, told, lands, set_stepNo, setOptions, optionsSet, setRuns, pickedOf, setSizes, cachedBy, buttonsOf, NO_STEP,
  listedHandoffs, pressKey, pickItem, MAIN_COPY, ROADMAP,
} from './register.fixture'


test('UX-10: control characters in a plan title never reach the model', async ($, on) => {
  const w = await closedSession($, on, { tokens: 560_000, files: { [D1]: PLAN_TEXT.replace('# Export orders to CSV', '# Export\u001b[2J\u202E orders to CSV') } })
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', `"${CSV}"`)])
})

test('UX-10: with the pane closed the reminder names the plans of the root the session moved to', async ($, on) => {
  const w = await closedSession($, on, { tokens: 560_000 })
  await mainStep($)
  moved(w, '/wt')
  w.tokens = 300_000
  await mainStep($)
  w.tokens = 560_000
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', `"${CSV}"`), remind('560k', '500k', '"Moved plan"')])
})

test('UX-10: one reminder above the budget with the pane closed, and none again until a reading at or under it', async ($, on) => {
  const w = await closedSession($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT }, tokens: 560_000 })
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', `"${CSV}"`)])
  const lists = w.calls.filter(call => call.startsWith('list ')).length
  w.tokens = 600_000
  await mainStep($)
  expect(w.said().length).toBe(1)
  // Told: the folder is not listed again.
  expect(w.calls.filter(call => call.startsWith('list ')).length).toBe(lists)
  w.tokens = 500_000
  await mainStep($)
  expect(w.said().length).toBe(1)
  w.tokens = 510_000
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', `"${CSV}"`), remind('510k', '500k', `"${CSV}"`)])
  expect(w.calls.filter(call => /^vcs\.|^session\.repo|^write |^process /.test(call))).toEqual([])
})

test('UX-10: a crossing in a turn\'s last reply reminds at the next turn\'s first step', async ($, on) => {
  const w = await closedSession($, on, { tokens: 400_000 })
  await mainStep($)
  expect(w.said()).toEqual([])
  w.tokens = 560_000
  await turnEnd($, TURN)
  expect(w.said()).toEqual([])
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', `"${CSV}"`)])
})

test('UX-10: with no token reading (a fresh or compacted context) nothing, until a reading', async ($, on) => {
  const w = await closedSession($, on, { tokens: undefined })
  await mainStep($)
  expect(w.said()).toEqual([])
  w.tokens = 560_000
  await mainStep($)
  expect(w.said().length).toBe(1)
  await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'a', toolUses: [] }] } as any)
  w.tokens = undefined
  await mainStep($)
  w.tokens = 300_000
  await mainStep($)
  expect(w.said().length).toBe(1)
  w.tokens = 560_000
  await mainStep($)
  expect(w.said().length).toBe(2)
})

test('UX-10: the reminder names one plan, two, or a count past two', async ($, on) => {
  const w = await closedSession($, on, { tokens: 560_000 })
  const again = async () => {
    w.tokens = 300_000
    await mainStep($)
    w.tokens = 560_000
    await mainStep($)
  }
  await mainStep($)
  w.files[`/repo/${SECOND}`] = { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 }
  await again()
  w.files[`/repo/${FOLDER}/2026-11-20-third.md`] = { text: OTHER('Third plan'), mtimeMs: NOW - 99_000 }
  await again()
  expect(w.said()).toEqual([remind('560k', '500k', `"${CSV}"`), remind('560k', '500k', `"${CSV}" or "Other plan"`), remind('560k', '500k', 'one of the 3 plans in flight here')])
})

test('UX-10: a subagent\'s step decides nothing', async ($, on) => {
  const w = await closedSession($, on, { tokens: 560_000 })
  await stepTurn($, { ...STEP, agentId: 'agent-1' })
  expect(w.said()).toEqual([])
  expect(w.calls.filter(call => call === 'usage')).toEqual([])
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', `"${CSV}"`)])
})

test('UX-10: an unapproved plan, an unmarked one or one with a report is not in flight; one that comes into flight is named at the next crossing', async ($, on) => {
  const w = await closedSession($, on, {
    tokens: 560_000,
    files: {
      [D1]: UNMARKED,
      [`${FOLDER}/2026-11-02-importer.md`]: { text: OLDER.replace('## Milestone 1: Queue', '## Phases\n\n### Phase 1: Queue (done)'), mtimeMs: NOW - 99_000 },
      [`${FOLDER}/2026-12-05-done.md`]: { text: OTHER('Done plan'), mtimeMs: NOW - 80_000 },
      [`${FOLDER}/2026-12-05-done.verify.md`]: { text: FINISHED_REPORT.replace('2026-12-10-export-csv.md', '2026-12-05-done.md'), mtimeMs: NOW - 70_000 },
    },
  })
  await mainStep($)
  await mainStep($)
  expect(w.said()).toEqual([remindPlain('560k', '500k')])
  w.files[`/repo/${NOTE}`] = { text: NOTE_TEXT, mtimeMs: NOW }
  await crossesAgain($, w)
  expect(w.said()).toEqual([remindPlain('560k', '500k'), remind('560k', '500k', `"${CSV}"`)])
})

test('UX-10: a budget lowered under the context reminds at the next step; one raised above it re-arms', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  await mainStep($)
  expect(w.said()).toEqual([])
  for (let i = 0; i < 3; i += 1) await pane.press({ key: 'budget-lower' })
  expect(w.said()).toEqual([])
  await mainStep($)
  expect(w.said()).toEqual([noted(35, '350k'), remind('380k', '350k', `"${CSV}"`)])
  await pane.press({ key: 'budget-raise' })
  await mainStep($)
  await pane.press({ key: 'budget-lower' })
  await mainStep($)
  expect(w.said()).toEqual([noted(35, '350k'), remind('380k', '350k', `"${CSV}"`), noted(40, '400k'), noted(35, '350k'), remind('380k', '350k', `"${CSV}"`)])
})

test('UX-10: a refused append is told again at the next step', async ($, on) => {
  const w = await closedSession($, on, { tokens: 450_000 })
  setOptions(w, { budget: 40 })
  w.denyAppend = true
  await mainStep($)
  expect(w.said()).toEqual([])
  w.denyAppend = false
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k'), remind('450k', '400k', `"${CSV}"`)])
})

test('UX-10: the note, none at 50%, one with the last value after presses, back to half, and again after a compaction', async ($, on) => {
  const w = world(on)
  const pane = await inSettings($)
  const compact = (input: Record<string, unknown>) => $.session.compact({ messages: [{ role: 'user', text: 'a', toolUses: [] }], ...input } as any)
  await mainStep($)
  expect(w.said()).toEqual([])
  for (let i = 0; i < 3; i += 1) await pane.press({ key: 'budget-lower' })
  await pane.press({ key: 'budget-raise' })
  await mainStep($)
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k')])
  await pane.press({ key: 'budget-raise' })
  await pane.press({ key: 'budget-raise' })
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k'), HALF])
  await pane.press({ key: 'budget-lower' })
  await pane.press({ key: 'budget-lower' })
  await mainStep($)
  expect(w.said().length).toBe(3)
  // A precompute, a skipped compaction and a subagent's compaction forget nothing.
  await compact({ trigger: 'precompute' })
  w.skipCompact = true
  await compact({ trigger: 'manual' }).catch(() => undefined)
  w.skipCompact = false
  await compact({ trigger: 'auto', agentId: 'agent-1' })
  await mainStep($)
  expect(w.said().length).toBe(3)
  await compact({ trigger: 'auto' })
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k'), HALF, noted(40, '400k'), noted(40, '400k')])
})

test('UX-10: a budget stored by another session is used at the next step', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  setOptions(w, { budget: 40 })
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k')])
  expect(await headline(pane, 'context')).toBe('▲ 380k of 400k')
})

test('shells: a command in the background stands there from its start, in a turn and between two, with an age that moves, until its end is heard (plan 2026-12-23-0010-cockpit-layout, D2)', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await stepTurn($, STEP)
  await $.tool.run({ tool: 'Bash', tool_use_id: 'u1', command: 'b1', description: 'Run the tests', run_in_background: true } as any)
  await w.clock.advance(30_000)
  expect([await headline(pane, 'shells'), await shellText(pane)]).toEqual(['1 running', ['● Run the tests 30s']])
  // The session waits for it between two turns alone, and so the card above the input will say.
  const waits = () => w.waitingSets.at(-1)?.value?.shown.map((one: any) => one.name) ?? []
  expect(waits()).toEqual([])
  const tests = [described('b1', 'Run the tests')]
  await $.classic.Stop({ stop_hook_active: false, background_tasks: tests } as any)
  await turnEnd($, TURN)
  await w.clock.advance(11_000)
  expect([await shellText(pane), waits()]).toEqual([['● Run the tests 40s'], ['Run the tests']])
  await mainStep($)
  await w.clock.advance(4000)
  expect([await shellText(pane), waits()]).toEqual([['● Run the tests 45s'], []])
  // Cut short before it says what is left: what ran before still does, until its end is heard (plan 2026-12-20-1946-cockpit-bugs, D7).
  await turnEnd($, { ...TURN, reason: 'aborted', isAborted: true })
  await w.clock.advance(1000)
  expect([await shellText(pane), waits()]).toEqual([['● Run the tests 45s'], ['Run the tests']])
  await mainStep($)
  await taskEnds($, 'b1')
  await w.clock.advance(1000)
  expect(await pane.find({ key: 'shells' })).toBeUndefined()
})

test('shells: a call in the foreground stands there after ten seconds, a question to the owner or not, a subagent\'s never (plan 2026-12-23-0010-cockpit-layout, D2)', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await mainStep($)
  const call = $.tool.run({ tool: 'PowerShell', tool_use_id: 'u1', command: 'npm test' } as any)
  const theirs = $.tool.run({ tool: 'Bash', tool_use_id: 'u2', command: 'theirs', agentId: 'a' } as any)
  await w.clock.advance(9000)
  expect(await shellText(pane)).toEqual([])
  await w.clock.advance(2000)
  expect(await shellText(pane)).toEqual(['● npm test 10s'])
  // What the session waits for is another matter: with a question open it waits for the owner.
  const counts = () => w.waitingSets.at(-1)?.value?.counts ?? null
  await says($, w, 'waiting', 'permission prompt')
  await w.clock.advance(1000)
  expect([await shellText(pane), counts()]).toEqual([['● npm test 10s'], null])
  await says($, w, 'busy')
  // An agent is Agents' alone.
  const agent = $.tool.run({ tool: 'Agent', tool_use_id: 'u3', description: 'Review', prompt: 'x' } as any)
  await w.clock.advance(10_000)
  expect([await shellText(pane), counts()]).toEqual([['● npm test 20s'], [['agent', 1], ['shell', 1]]])
  w.finish['npm test']!()
  w.finish.theirs!()
  w.finish.Review!()
  await Promise.all([call, theirs, agent])
  await w.clock.advance(1000)
  expect([await shellText(pane), counts()]).toEqual([[], null])
})

test("waiting: a cleared conversation waits for nothing of the last one's", async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await leaves($, w, [background('b1', 'npm test')])
  await w.clock.advance(1000)
  expect((await shellText(pane)).length).toBe(1)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } } as any)
  await w.clock.advance(1000)
  expect(await shellText(pane)).toEqual([])
})

test('waiting: an ended task leaves', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await leaves($, w, [background('b1', 'npm test'), background('b2', 'npm run dev')])
  await w.clock.advance(1000)
  expect([await headline(pane, 'shells'), await shellText(pane)]).toEqual(['2 running', ['● npm test 0s', '● npm run dev 0s']])
  await taskEnds($, 'b2')
  await w.clock.advance(1000)
  expect(await shellText(pane)).toEqual(['● npm test 0s'])
  // A row of a task this session does not wait for changes nothing.
  await taskEnds($, 'b9')
  await w.clock.advance(1000)
  expect(await shellText(pane)).toEqual(['● npm test 5s'])
  await taskEnds($, 'b1', 'killed')
  await w.clock.advance(1000)
  expect([await shellText(pane), w.waitingSets.at(-1)?.value]).toEqual([[], null])
  // The engine's list with an ended task in it: that one is not waited for.
  await leaves($, w, [{ ...background('b3', 'npm test'), status: 'completed' }])
  await w.clock.advance(1000)
  expect(await shellText(pane)).toEqual([])
})

test('waiting: an ended task wakes nothing', LONG, async ($, on) => {
  const w = await waitsFor($, on, {}, [SERVER, background('b2', 'npm test')])
  await taskEnds($, 'b1', 'failed')
  await taskEnds($, 'b2', 'killed')
  await w.clock.advance(12 * MINUTE)
  expect(wakeUps(w)).toEqual([])
})

test("waiting: a command's text is never stored", async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await leaves($, w, [background('b1', 'deploy --token s3cret')])
  await w.clock.advance(5000)
  expect((await shellText(pane)).join('')).toContain('deploy s3cret')
  expect(JSON.stringify([w.stored, w.agentSets, w.tokenSets])).not.toContain('s3cret')
  // The two values that hold it are the session's own: no write of them lasts.
  for (const sets of [w.waitingSets, w.shellSets]) {
    expect(JSON.stringify(sets)).toContain('s3cret')
    for (const one of sets) expect(one.lasts).toBe(undefined)
  }
})

test('UX-10: a resume brings told and noted back, and every write of them lasts with the transcript', async ($, on) => {
  const w = await closedSession($, on, { tokens: 450_000 })
  setOptions(w, { budget: 40 })
  await mainStep($)
  expect(w.said()).toEqual([noted(40, '400k'), remind('450k', '400k', `"${CSV}"`)])
  w.sessionId = 's2'
  await sessionStart($, START)
  await mainStep($)
  expect(w.said().length).toBe(2)
  w.tokens = 300_000
  await mainStep($)
  await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'a', toolUses: [] }] } as any)
  await mainStep($)
  expect(w.said().length).toBe(3)
  expect(w.sets.length).toBeGreaterThanOrEqual(3)
  for (const one of w.sets) expect(one.lasts).toBe('transcript')
})

test('wake-up: one at 50 minutes, ten before the cache expires, with the pane closed', LONG, async ($, on) => {
  const w = await waitsFor($, on, { life: 60 })
  await passes(w, 50 * MINUTE - 1000)
  expect(wakeUps(w)).toEqual([])
  await passes(w, 1000)
  expect(wakeUps(w)).toEqual([wakeWords(50, '1 shell')])
  // One that started no turn is not repeated.
  await passes(w, 12 * MINUTE)
  expect(wakeUps(w).length).toBe(1)
})

test('watch: no wake-up for a comment watch alone', LONG, async ($, on) => {
  const w = await waitsFor($, on, {}, [WATCH])
  await w.clock.advance(20 * MINUTE)
  expect(wakeUps(w)).toEqual([])
})

test('wake-up: three in a row and no fourth, also when work that ended started a turn between them; from zero once the owner writes', LONG, async ($, on) => {
  const w = await waitsFor($, on)
  await passes(w, 5 * MINUTE)
  await leaves($, w, [SERVER, background('b2', 'npm test')])
  await passes(w, 2 * MINUTE)
  expect(wakeUps(w).length).toBe(1)
  // b2 ends: its turn renews the cache by itself.
  await leaves($, w, [SERVER])
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w)).toEqual([wakeWords(5, '1 shell'), wakeWords(5, '1 shell')])
  await leaves($, w, [SERVER])
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w).at(-1)).toBe(wakeWords(10, '1 shell'))
  await leaves($, w, [SERVER])
  await passes(w, 16 * MINUTE)
  expect(wakeUps(w).length).toBe(3)
  await $.prompt.submit({ text: 'a task ended', origin: { kind: 'task-notification' } } as any)
  await leaves($, w, [SERVER])
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w).length).toBe(3)
  await $.prompt.submit({ text: 'go on', origin: { kind: 'composer' } } as any)
  await leaves($, w, [SERVER])
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w).length).toBe(4)
})

test('wake-up: a request between turns moves the expiry, and the timer with it', async ($, on) => {
  const w = await waitsFor($, on)
  await passes(w, 3 * MINUTE)
  w.expiresAt = w.clock.now() + 15 * MINUTE
  await passes(w, 5 * MINUTE - 1000)
  expect(wakeUps(w)).toEqual([])
  await passes(w, 1000)
  expect(wakeUps(w)).toEqual([wakeWords(8, '1 shell')])
})

test('wake-up: for an agent too, while the engine says busy for it, and none for one that ended unheard', async ($, on) => {
  const w = await closedSession($, on, { ttl: '1h', life: 15 })
  const agent = { id: 'a', type: 'subagent', status: 'running', description: 'Build phase 3' }
  await spawns($, w, 'a', 'Build phase 3')
  await leaves($, w, [agent])
  w.doing = { status: 'busy' }
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w)).toEqual([wakeWords(5, '1 agent')])
  await leaves($, w, [agent])
  w.agents = w.agents.map(one => ({ ...one, status: 'killed' }))
  await passes(w, 6 * MINUTE)
  expect(wakeUps(w).length).toBe(1)
})

test('wake-up: none while a question is open; one once it is closed, and none after the cache expired', LONG, async ($, on) => {
  const w = await waitsFor($, on)
  await says($, w, 'waiting', 'dialog open')
  await passes(w, 7 * MINUTE)
  expect(wakeUps(w)).toEqual([])
  await says($, w, 'idle')
  await passes(w, MINUTE)
  expect(wakeUps(w).length).toBe(1)
  await leaves($, w, [SERVER])
  await says($, w, 'waiting', 'dialog open')
  await passes(w, 16 * MINUTE)
  await says($, w, 'idle')
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w).length).toBe(1)
})

test('wake-up: none once the work has ended, nor for an interrupted turn or a failed one', LONG, async ($, on) => {
  const w = await waitsFor($, on)
  await passes(w, 2 * MINUTE)
  await leaves($, w, [])
  await passes(w, 6 * MINUTE)
  expect(wakeUps(w)).toEqual([])
  for (const reason of ['aborted', 'error']) {
    // The timer of the turn before is pending as this one begins.
    await leaves($, w, [SERVER])
    await passes(w, MINUTE)
    await mainStep($)
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [SERVER] } as any)
    await turnEnd($, { ...TURN, reason, isAborted: reason === 'aborted' })
    await passes(w, 6 * MINUTE)
    expect({ reason, wakeUps: wakeUps(w) }).toEqual({ reason, wakeUps: [] })
  }
})

for (const [what, given] of [
  ['of five minutes', { ttl: '5m', life: 5 }],
  ['the host does not report', { ttl: null }],
] as const) {
  test(`wake-up: none for a cache ${what}`, async ($, on) => {
    const w = await waitsFor($, on, given)
    await passes(w, 6 * MINUTE)
    expect(wakeUps(w)).toEqual([])
  })
}

test('wake-up: none once the cache has expired, as on a machine that slept', async ($, on) => {
  const w = await waitsFor($, on)
  w.expiresAt = w.clock.now() + 4 * MINUTE
  await passes(w, 8 * MINUTE)
  expect(wakeUps(w)).toEqual([])
})

test('wake-up: none in an auto run, which looks after its own session', async ($, on) => {
  const w = await started($, on, { ttl: '1h', life: 15 })
  await leaves($, w, [SERVER])
  await passes(w, 6 * MINUTE)
  expect(wakeUps(w)).toEqual([])
})

test('wake-up: one in the conversation of a run that was stopped', async ($, on) => {
  const w = await started($, on, { ttl: '1h', life: 15 })
  await answered($, 'stop')
  await leaves($, w, [SERVER])
  await passes(w, 5 * MINUTE)
  expect([record(w).state, wakeUps(w)]).toEqual(['stopped', [wakeWords(5, '1 shell')]])
})

test('wake-up: one after the turn that finished a run and left work, judged only when the timer is set', LONG, async ($, on) => {
  const w = await started($, on, { ttl: '1h', life: 60 })
  w.files[`/repo/${REPORT}`] = { text: REPORT_TEXT, mtimeMs: NOW + 99_999 }
  await leaves($, w, [SERVER])
  await passes(w, 50 * MINUTE)
  expect([record(w).state, wakeUps(w)]).toEqual(['finished', [wakeWords(50, '1 shell')]])
})

test('wake-up: none in a session that is not interactive', async ($, on) => {
  const w = world(on, { ttl: '1h', life: 15 })
  setOptions(w, { openAtStart: 'never' })
  await sessionStart($, { ...START, isInteractive: false })
  await leaves($, w, [SERVER])
  await passes(w, 6 * MINUTE)
  expect(wakeUps(w)).toEqual([])
})

test('wake-up: the timer and the count go with the conversation', LONG, async ($, on) => {
  const w = await waitsFor($, on)
  await passes(w, 3 * MINUTE)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } } as any)
  await passes(w, 4 * MINUTE)
  expect(wakeUps(w)).toEqual([])
  for (let n = 1; n <= 3; n += 1) {
    await leaves($, w, [SERVER])
    await passes(w, 5 * MINUTE)
    expect(wakeUps(w).length).toBe(n)
  }
  await $.session.end({ reason: 'clear', sessionId: 's2', resume: { id: 's2' } } as any)
  await leaves($, w, [SERVER])
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w).length).toBe(4)
})

test('wake-up: one that does not go in is not counted, and leaves the next turn its reminder', LONG, async ($, on) => {
  const w = await waitsFor($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT }, dropPrompts: true })
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w)).toEqual([])
  w.dropPrompts = false
  w.tokens = 560_000
  for (let n = 1; n <= 3; n += 1) {
    await leaves($, w, [SERVER])
    if (n === 1) expect(w.said()).toEqual([remind('560k', '500k', `"${CSV}"`)])
    await passes(w, 5 * MINUTE)
    expect(wakeUps(w).length).toBe(n)
  }
})

test('wake-up: no budget reminder in its turn, and the reminder in the next one', async ($, on) => {
  const w = await waitsFor($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  await passes(w, 5 * MINUTE)
  w.tokens = 560_000
  await leaves($, w, [SERVER])
  expect([wakeUps(w).length, w.said()]).toEqual([1, []])
  await leaves($, w, [SERVER])
  expect(w.said()).toEqual([remind('560k', '500k', `"${CSV}"`)])
})

test('away, dialog: closed ten minutes before the cache expires, with the words the skill knows', async ($, on) => {
  const w = await working($, on)
  const call = await opens($, w)
  await passes(w, 2 * MINUTE - 1000)
  expect(call.result).toBe(undefined)
  await passes(w, 1000)
  expect(call.result).toEqual({ deny: awayWords(2, true) })
  expect(w.prompts).toEqual([])
})

test('away, dialog: answered in time its answer is the one read, the start question\'s pick too, and nothing follows', LONG, async ($, on) => {
  const w = await runSession($, on, { ttl: '1h' })
  await usesSkill($, 'dforge:planning')
  const questions = [{ question: QUESTION, header: 'Build', multiSelect: false, options: LABELS.map(label => ({ label, description: 'x' })) }]
  const call = await opens($, w, {}, questions)
  await passes(w, 2 * MINUTE - 1000)
  const result = { questions, answers: { [QUESTION]: 'Auto run' } }
  w.answer(result)
  await passes(w, 0)
  expect(call.result).toEqual({ result, context: [PICKED_AUTO] })
  await says($, w, 'busy')
  await turnEnd($, { ...TURN, answer: 'The cockpit starts it.' })
  await says($, w, 'idle')
  await passes(w, SETTLE)
  expect([w.clears, record(w).state]).toEqual([1, 'running'])
})

test('away, dialog: an answer given between the timer and the close wins', async ($, on) => {
  const w = await working($, on)
  const call = await opens($, w)
  await passes(w, MINUTE)
  // The mode is the last thing asked for before the close.
  w.onMode = () => w.answer({ answers: { x: 'Comma' } })
  await passes(w, MINUTE)
  expect(call.result).toEqual({ result: { answers: { x: 'Comma' } } })
})

test('away, dialog: stays open while an agent runs, and is closed a minute after it ended at the latest', LONG, async ($, on) => {
  const w = await working($, on)
  await spawns($, w, 'a', 'Build phase 3')
  const call = await opens($, w)
  await passes(w, 4 * MINUTE)
  expect(call.result).toBe(undefined)
  await ends($, w, 'a')
  await passes(w, MINUTE)
  expect(call.result).toEqual({ deny: awayWords(5, true) })
  expect(wakeUps(w)).toEqual([])
})

test('away, dialog: an agent that outlasts the cache leaves it open', LONG, async ($, on) => {
  const w = await working($, on)
  await spawns($, w, 'a', 'Build phase 3')
  const call = await opens($, w)
  w.expiresAt = w.clock.now() + 3 * MINUTE
  await passes(w, 4 * MINUTE)
  await ends($, w, 'a')
  await passes(w, 2 * MINUTE)
  expect(call.result).toBe(undefined)
})

for (const mode of ['default', 'acceptEdits', 'plan', 'dontAsk', undefined]) {
  test(`away: nothing in the mode ${mode}, not a dialog nor a question in chat`, LONG, async ($, on) => {
    const w = await working($, on, { mode: mode as any })
    const call = await opens($, w)
    await passes(w, 3 * MINUTE)
    expect(call.result).toBe(undefined)
    w.answer()
    await says($, w, 'idle')
    await endsWith($, 'Comma or semicolon?')
    await passes(w, 14 * MINUTE)
    expect(wakeUps(w)).toEqual([])
  })
}

test('away, dialog: the mode counts as it is when the time comes', async ($, on) => {
  const w = await working($, on, { mode: 'default' })
  const call = await opens($, w)
  await passes(w, MINUTE)
  w.mode = 'bypassPermissions'
  await passes(w, MINUTE)
  expect(call.result).toEqual({ deny: awayWords(2, true) })
})

for (const [what, given, over] of [
  ['in a conversation with no dforge skill', { skill: false }, {}],
  ['of a subagent', {}, { agentId: 'a' }],
  ['in a session that is not interactive', { isInteractive: false }, {}],
  ['with a cache of five minutes', { ttl: '5m', life: 5 }, {}],
  ['with a cache the host does not report', { ttl: null }, {}],
] as const) {
  test(`away, dialog: stays open ${what}`, LONG, async ($, on) => {
    const { skill = true, isInteractive = true, ...rest } = given as any
    const w = world(on, { ttl: '1h', life: 15, ...rest })
    setOptions(w, { openAtStart: 'never' })
    await sessionStart($, { ...START, isInteractive })
    await usesSkill($, 'dforge:planning', skill ? 'dforge' : 'other')
    const call = await opens($, w, over)
    await passes(w, 3 * MINUTE)
    expect(call.result).toBe(undefined)
  })
}

test('away, dialog: stays open once the cache has expired, as on a machine that slept', async ($, on) => {
  const w = await working($, on)
  const call = await opens($, w)
  w.expiresAt = w.clock.now() + 30_000
  await passes(w, 3 * MINUTE)
  expect(call.result).toBe(undefined)
})

test('away: nothing in an auto run of this session: its dialog is refused before it opens, and one in a turn of the owner\'s stays open', LONG, async ($, on) => {
  const w = await started($, on, { ttl: '1h' })
  await usesSkill($)
  const refused = await opens($, w)
  expect(refused.result.deny).toStartWith('dforge: this is an auto run and nobody is at the prompt')
  await endsWith($, 'It takes the comma.')
  await ownerTypes($, 'ask me')
  const call = await opens($, w)
  await passes(w, 3 * MINUTE)
  expect([call.result, record(w).state]).toEqual([undefined, 'waiting'])
})

test('away: nothing while another session runs one in the checkout; once that session is gone, the handoff', LONG, async ($, on) => {
  const w = await working($, on)
  const lives = () => setRuns(w, { '/repo': { plan: SECOND, owner: 'else', stampedAt: w.clock.now(), state: 'running', planned: 2, cap: 5, sessions: [{ id: 'else' }], phasesDone: 0, head: null, ownerFiles: [], retries: 0, nudged: false } })
  await endsWith($, 'Comma or semicolon?')
  for (let minute = 0; minute < 8; minute += 1) {
    lives()
    await passes(w, MINUTE)
  }
  expect(wakeUps(w)).toEqual([])
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w).length).toBe(1)
})

test('away: one handoff until the owner answers or writes; a dialog the engine resolved is no answer', LONG, async ($, on) => {
  const w = await working($, on)
  const first = await opens($, w)
  await passes(w, 2 * MINUTE)
  expect(first.result.deny).toBe(awayWords(2, true))
  await says($, w, 'idle')
  await endsWith($, 'Handed off. Comma or semicolon?')
  await passes(w, 14 * MINUTE)
  expect(wakeUps(w)).toEqual([])

  const second = await opens($, w)
  await passes(w, 3 * MINUTE)
  expect(second.result).toBe(undefined)
  w.answer({ answers: {}, afkTimeoutMs: 60_000 })
  const third = await opens($, w)
  await passes(w, 3 * MINUTE)
  expect(third.result).toBe(undefined)
  w.answer({ answers: { x: 'Comma' } })
  const fourth = await opens($, w)
  await passes(w, 2 * MINUTE)
  expect(fourth.result).toEqual({ deny: awayWords(2, true) })
  for (const { lasts } of w.awaySets) expect(lasts).toBe('transcript')
})

test('away: no budget reminder in the turn that hands off, and the reminder in the next one', LONG, async ($, on) => {
  const w = await working($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  await opens($, w)
  await passes(w, 2 * MINUTE)
  w.tokens = 560_000
  await mainStep($)
  await turnEnd($, TURN)
  expect(w.said()).toEqual([])
  await mainStep($)
  expect(w.said()).toEqual([remind('560k', '500k', `"${CSV}"`)])
})

test('away, chat: one prompt at 50 minutes after an answer that asks, and no second', LONG, async ($, on) => {
  const w = await working($, on, { life: 60 })
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 50 * MINUTE - 1000)
  expect(wakeUps(w)).toEqual([])
  await passes(w, 1000)
  expect(wakeUps(w)).toEqual([awayWords(50)])
  await endsWith($, 'Shall I go on?')
  await passes(w, 59 * MINUTE)
  expect(wakeUps(w).length).toBe(1)
  await ownerWrites($)
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 50 * MINUTE)
  expect(wakeUps(w)).toEqual([awayWords(50), awayWords(50)])
})

test('away, chat: none after an answer that asks nothing, an interrupted turn, or a conversation with no dforge skill', LONG, async ($, on) => {
  const w = await closedSession($, on, { ttl: '1h', life: 15 })
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 14 * MINUTE)
  await usesSkill($, 'review', 'other')
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 14 * MINUTE)
  await usesSkill($)
  await endsWith($, 'Done: `a ? b : c` is fixed.')
  await passes(w, 14 * MINUTE)
  await endsWith($, 'Comma or semicolon?', [], { reason: 'aborted', isAborted: true })
  await passes(w, 14 * MINUTE)
  expect(wakeUps(w)).toEqual([])
})

test('away, chat: none once the owner wrote, and none while a draft stands in the box', LONG, async ($, on) => {
  const w = await working($, on)
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 4 * MINUTE)
  await ownerWrites($, 'comma')
  await endsWith($, 'Done.')
  await passes(w, 14 * MINUTE)
  expect(wakeUps(w)).toEqual([])

  await endsWith($, 'Anything else?')
  w.draft = 'yes, the'
  await passes(w, 7 * MINUTE)
  expect(wakeUps(w)).toEqual([])
  w.draft = ''
  await passes(w, MINUTE)
  expect(wakeUps(w)).toEqual([awayWords(8)])
})

test('away, chat: what the owner typed while the turn ran answers its question once the next turn begins', LONG, async ($, on) => {
  const w = await working($, on)
  await mainStep($)
  await ownerWrites($, 'use the comma')
  await turnEnd($, { ...TURN, answer: 'Comma or semicolon?' })
  await endsWith($, 'Done, with the comma.')
  await passes(w, 14 * MINUTE)
  expect(wakeUps(w)).toEqual([])
})

test('away, chat: none in a session that is not interactive, nor after a clear', LONG, async ($, on) => {
  const w = world(on, { ttl: '1h', life: 15 })
  setOptions(w, { openAtStart: 'never' })
  await sessionStart($, { ...START, isInteractive: false })
  await usesSkill($)
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 14 * MINUTE)
  await sessionStart($, START)
  await usesSkill($)
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 2 * MINUTE)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } } as any)
  await passes(w, 12 * MINUTE)
  expect(wakeUps(w)).toEqual([])
})

test('away, chat: the question still stands after a resume', LONG, async ($, on) => {
  const w = await working($, on)
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 2 * MINUTE)
  // The mod is loaded again: what it kept with the transcript is all it has.
  await sessionStart($, START)
  await passes(w, 3 * MINUTE)
  expect(wakeUps(w)).toEqual([awayWords(5)])
})

test('away, chat: a shell left running gets its three wake-ups first, then the question is handed off', LONG, async ($, on) => {
  const w = await working($, on)
  await endsWith($, 'Comma or semicolon?', [SERVER])
  for (let n = 1; n <= 3; n += 1) {
    await passes(w, 5 * MINUTE)
    expect(wakeUps(w).at(-1)).toBe(wakeWords(5 * n, '1 shell'))
    await endsWith($, 'It still runs.', [SERVER])
  }
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w).length).toBe(4)
  expect(wakeUps(w).at(-1)).toBe(awayWords(20))
})

test('away, chat: an agent that ends after 20 minutes starts a turn, and the handoff comes 50 minutes after it', LONG, async ($, on) => {
  const w = await working($, on, { life: 60 })
  await spawns($, w, 'a', 'Build phase 3')
  await endsWith($, 'Comma or semicolon?', [{ id: 'a', type: 'subagent', status: 'running', description: 'Build phase 3' }])
  await passes(w, 20 * MINUTE)
  await ends($, w, 'a')
  await endsWith($, 'The agent is done.')
  await passes(w, 50 * MINUTE - 1000)
  expect(wakeUps(w)).toEqual([])
  await passes(w, 1000)
  expect(wakeUps(w)).toEqual([awayWords(70)])
})

test('away, chat: a prompt that does not go in is not counted', LONG, async ($, on) => {
  const w = await working($, on, { dropPrompts: true })
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 5 * MINUTE)
  w.dropPrompts = false
  await endsWith($, 'A task ended.')
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w)).toEqual([awayWords(10)])
})

test('away, chat: nothing after three wake-ups and the handoff, though the work still runs', LONG, async ($, on) => {
  const w = await working($, on)
  await endsWith($, 'Comma or semicolon?', [SERVER])
  for (let n = 1; n <= 4; n += 1) {
    await passes(w, 5 * MINUTE)
    await endsWith($, 'It still runs.', [SERVER])
  }
  expect(wakeUps(w).at(-1)).toBe(awayWords(20))
  await passes(w, 14 * MINUTE)
  expect(wakeUps(w).length).toBe(4)
})

test('away, chat: a wake-up that asks is a question too, and the handoff follows at the next expiry', LONG, async ($, on) => {
  const w = await working($, on)
  await endsWith($, 'The server is up.', [SERVER])
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w)).toEqual([wakeWords(5, '1 shell')])
  await endsWith($, 'It has ended. Shall I start it again?')
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w).slice(1)).toEqual([awayWords(5)])
})

for (const first of [true, false]) {
  test(`away, dialog: closed over a shell, three wake-ups at most come after it, with the true minutes, ${first ? 'in the first turn' : 'in a later one'}`, LONG, async ($, on) => {
    const w = await working($, on)
    if (!first) {
      await endsWith($, 'The server is up.')
      await passes(w, 3 * MINUTE)
    }
    const call = await opens($, w)
    await passes(w, 2 * MINUTE)
    expect(call.result).toEqual({ deny: awayWords(2, true) })
    await says($, w, 'idle')
    for (let n = 1; n <= 4; n += 1) {
      // The first is the request that reads the refusal and hands off, in the same turn.
      await endsWith($, n === 1 ? 'Handed off.' : 'It still runs.', [SERVER])
      await passes(w, 2 * MINUTE)
      const count = Math.min(n, 3)
      expect(wakeUps(w)).toEqual([2, 4, 6].slice(0, count).map(minutes => wakeWords(minutes, '1 shell')))
    }
  })
}

test('away, chat: a turn that fails under an open question drops nothing: the next look comes five minutes later, not before', LONG, async ($, on) => {
  const w = await working($, on, { life: 60 })
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 50 * MINUTE)
  expect(wakeUps(w)).toEqual([awayWords(50)])
  // The handoff's own turn fails: it is tried again in the same window, once.
  await breaksOff($, w, 'error')
  await passes(w, 5 * MINUTE - 1000)
  expect(wakeUps(w).length).toBe(1)
  await passes(w, 1000)
  expect(wakeUps(w)).toEqual([awayWords(50), awayWords(55)])
  await breaksOff($, w, 'error')
  await passes(w, 20 * MINUTE)
  expect(wakeUps(w).length).toBe(2)
})

test('away, chat: a failed wake-up and a failed turn of a task are followed by the next step, five minutes on at the earliest', LONG, async ($, on) => {
  const w = await working($, on, { life: 60 })
  await endsWith($, 'Comma or semicolon?', [SERVER])
  await passes(w, 50 * MINUTE)
  expect(wakeUps(w)).toEqual([wakeWords(50, '1 shell')])
  await breaksOff($, w, 'error')
  await passes(w, 5 * MINUTE - 1000)
  expect(wakeUps(w).length).toBe(1)
  await passes(w, 1000)
  expect(wakeUps(w).slice(1)).toEqual([awayWords(55)])

  await ownerWrites($)
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 20 * MINUTE)
  await breaksOff($, w, 'error')
  await passes(w, 30 * MINUTE - 1000)
  expect(wakeUps(w).length).toBe(2)
  await passes(w, 1000)
  expect(wakeUps(w).slice(2)).toEqual([awayWords(50)])
})

test('away, chat: after an interrupted turn nothing comes in that window; after one that renewed the cache, 50 minutes later', LONG, async ($, on) => {
  const w = await working($, on, { life: 60 })
  await endsWith($, 'Comma or semicolon?', [SERVER])
  await passes(w, 50 * MINUTE)
  expect(wakeUps(w).length).toBe(1)
  await breaksOff($, w, 'aborted')
  await passes(w, 20 * MINUTE)
  expect(wakeUps(w).length).toBe(1)

  await ownerWrites($)
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 30 * MINUTE)
  await breaksOff($, w, 'aborted', true)
  await passes(w, 50 * MINUTE - 1000)
  expect(wakeUps(w).length).toBe(1)
  await passes(w, 1000)
  expect(wakeUps(w).slice(1)).toEqual([awayWords(80)])
})

test('away, dialog: a handoff whose turn failed is tried again, as a question open since the dialog was', LONG, async ($, on) => {
  const w = await working($, on)
  const call = await opens($, w)
  await passes(w, 2 * MINUTE)
  expect(call.result).toEqual({ deny: awayWords(2, true) })
  await says($, w, 'idle')
  await turnEnd($, { ...TURN, answer: '', reason: 'error' })
  await passes(w, 5 * MINUTE - 1000)
  expect(wakeUps(w)).toEqual([])
  await passes(w, 1000)
  expect(wakeUps(w)).toEqual([awayWords(7)])
  for (const { lasts } of w.awaySets) expect(lasts).toBe('transcript')
})

test('away: a handoff that the model refuses is not asked for again', LONG, async ($, on) => {
  const w = await working($, on)
  await endsWith($, 'Comma or semicolon?')
  await passes(w, 5 * MINUTE)
  await endsWith($, '', [], { reason: 'refusal' })
  await passes(w, 14 * MINUTE)
  expect(wakeUps(w)).toEqual([awayWords(5)])
})

test('wake-up: again after the owner answered a dialog, though three were spent', LONG, async ($, on) => {
  const w = await working($, on)
  for (let n = 1; n <= 3; n += 1) {
    await endsWith($, 'It still runs.', [SERVER])
    await passes(w, 5 * MINUTE)
  }
  expect(wakeUps(w).length).toBe(3)
  await opens($, w)
  w.answer({ answers: { x: 'Comma' } })
  await passes(w, 0)
  await says($, w, 'idle')
  await endsWith($, 'With the comma, then.', [SERVER])
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w).length).toBe(4)
})

test('foreground: a call of the main agent that asks for more than 2 minutes goes out with 2', async ($, on) => {
  const w = await closedSession($, on, { shellAnswer: DONE, mode: 'default' })
  await shell($)
  await shell($, { tool: 'PowerShell', timeout: 120_001 })
  expect(w.ran).toEqual([{ tool: 'Bash', timeout: 120_000 }, { tool: 'PowerShell', timeout: 120_000 }])
})

test('foreground: a short call, one in the background and a subagent\'s are left as they are', async ($, on) => {
  const w = await closedSession($, on, { shellAnswer: DONE, mode: 'bypassPermissions' })
  await shell($, { timeout: 60_000 })
  await shell($, { timeout: 120_000 })
  await shell($, { timeout: undefined })
  await shell($, { run_in_background: true })
  await shell($, { agentId: 'a' })
  expect(w.ran.map(one => one.timeout)).toEqual([60_000, 120_000, undefined, 600_000, 600_000])
})

test('foreground: left alone in a session that is not interactive', async ($, on) => {
  const w = world(on, { shellAnswer: DONE, mode: 'default' })
  await sessionStart($, { ...START, isInteractive: false })
  await shell($)
  expect(w.ran.map(one => one.timeout)).toEqual([600_000])
})

test('foreground: left alone where background tasks are disabled, since the host would kill it', async ($, on) => {
  const w = await closedSession($, on, { shellAnswer: DONE, mode: 'default', env: { HOME, CLAUDE_CONFIG_DIR: '', CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' } })
  await shell($)
  expect(w.ran.map(one => one.timeout)).toEqual([600_000])
})

test('foreground: after a cut call that was killed the next one is left alone; after one that failed by itself it is not', async ($, on) => {
  const w = await closedSession($, on, { shellAnswer: DONE, mode: 'default' })
  w.shellAnswer = { isError: true, result: 'Error: Exit code 1\nTests failed', text: 'Exit code 1\nTests failed' }
  await shell($)
  w.shellAnswer = { isError: true, result: 'Error: Exit code 143\nCommand timed out after 2m 0s', text: 'Exit code 143\nCommand timed out after 2m 0s' }
  await shell($)
  await shell($)
  expect(w.ran.map(one => one.timeout)).toEqual([120_000, 120_000, 600_000])
})

for (const mode of ['auto', 'plan']) {
  test(`foreground: in ${mode} mode, where a changed call would be refused, the model is told to send it again`, async ($, on) => {
    const w = await closedSession($, on, { shellAnswer: DONE, mode })
    expect((await shell($)).deny).toBe(HELD)
    expect(w.ran).toEqual([])
    await shell($, { timeout: 120_000 })
    await shell($, { agentId: 'a' })
    expect(w.ran.map(one => one.timeout)).toEqual([120_000, 600_000])
  })
}

test('next row: waits for a hand-off and the work', async ($, on) => {
  const w = await handsOff($, on)
  // A turn that names the note and leaves a shell running: no row until the shell's end is heard.
  await writesNote($, w)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [SERVER] } as any)
  await turnSays($, `Handed off: ${NOTE}.`)
  await w.clock.advance(5000)
  expect(w.said()).toEqual([])
  await taskEnds($, 'b1')
  await w.clock.advance(1000)
  expect((w.rows() as any[]).map(row => [row.message.type, row.message.name, row.message.data])).toEqual([['system', 'dforge.next', undefined]])
  // Once: the turn its end starts shows it no more.
  await mainStep($)
  await turnSays($, 'The CI run is green.')
  expect(w.said()).toEqual([ROW])
  // Left running and ended by a turn of its own: the row comes at that turn's end.
  await ownerTypes($)
  await w.clock.advance(MINUTE)
  await mainStep($)
  await writesNote($, w)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [SERVER] } as any)
  await turnSays($, `Handed off: ${NOTE}.`)
  expect(w.said()).toEqual([ROW])
  await mainStep($)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as any)
  await turnSays($, 'The CI run is green.')
  expect(w.said()).toEqual([ROW, ROW])
  // A note written and not named hands nothing off, and an answer after it brings no row.
  await ownerTypes($)
  await w.clock.advance(MINUTE)
  await mainStep($)
  await writesNote($, w)
  await turnSays($, 'Phase 2 is committed and the note is written.')
  await mainStep($)
  await turnSays($, 'The CI run is green.')
  expect(w.said()).toEqual([ROW, ROW])
})

test('watch: a comment watch holds no next step of a run, and a CI monitor still does', async ($, on) => {
  const w = await started($, on)
  await turnWith($, w, [CI], READY)
  expect(w.clears).toBe(1)
  await mainStep($)
  builds(w)
  await turnWith($, w, [WATCH], READY)
  expect([w.clears, prompts(w).at(-1)]).toEqual([2, NEXT_PROMPT])
})

test('watch: it is no wait in the pane, and the handoff row shows beside it; a CI monitor is, and holds the row back', async ($, on) => {
  const w = await handsOff($, on)
  const pane = await paneOf($)
  await answered($, '')
  await writesNote($, w)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [CI, WATCH] } as any)
  await turnSays($, `Handed off: ${NOTE}.`)
  await w.clock.advance(1000)
  expect([await shellText(pane), w.said()]).toEqual([['● the CI run 0s', '1 monitor', '👀 comments on an artifact · only watching'], []])
  await mainStep($)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [WATCH] } as any)
  await turnSays($, 'The CI run is green.')
  await w.clock.advance(1000)
  expect([await shellText(pane), w.said()]).toEqual([['👀 comments on an artifact'], [ROW]])
})

test('/dforge:cockpit run asks in the pane before it starts, and Cancel starts nothing', async ($, on) => {
  const w = await runSession($, on)
  let pane = await asked($, w)
  await pane.press({ key: 'run-cancel' })
  expect(await pane.find({ key: 'run-start' })).toBe(undefined)
  expect(w.clears).toBe(0)
  await pane.unmount()
  pane = await asked($, w)
  await pane.press({ key: 'run-start' })
  await w.clock.advance(SETTLE)
  expect([w.clears, prompts(w), record(w).state]).toEqual([1, [FIRST_PROMPT], 'running'])
  expect(await answered($, 'run')).toBe('The auto run is on: session 1 of 3.')
})

test('/dforge:cockpit run starts a half-built plan from its note', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  const pane = await asked($, w)
  await pane.press({ key: 'run-start' })
  await w.clock.advance(SETTLE)
  expect([prompts(w), record(w).planned, record(w).phasesDone]).toEqual([[NEXT_PROMPT], 2, 2])
})

test('/dforge:cockpit run says why it cannot, and plan mode shows no Start', async ($, on) => {
  const w = await runSession($, on, { files: {} })
  expect(await answered($, 'run')).toBe('No open plan in docs/dforge.')
  w.files[`/repo/${D1}`] = { text: UNMARKED, mtimeMs: NOW }
  w.dirs.add(`/repo/${FOLDER}`)
  w.mode = 'plan'
  const pane = await asked($, w)
  expect(await pane.find({ key: 'run-start' })).toBe(undefined)
  expect((await itemRowsOf(pane, 'run-row-')).map(row => row.map(one => (Array.isArray(one) ? one[0] : `[${one.button}]`)).join(''))).toContain('× Plan mode cannot build. Change it with shift+tab, then')
  w.files[`/repo/${REPORT}`] = { text: REPORT_TEXT, mtimeMs: NOW }
  expect(await answered($, 'run')).toBe('It has a report.')
  await sessionStart($, { ...START, surface: 'desktop' })
  expect(await answered($, 'run')).toBe('Only in the terminal.')
  expect(await answered($, 'stop')).toBe('No auto run and no landing is on here.')
  expect(await answered($, 'nonsense')).toBe('Usage: /dforge:cockpit [settings | run [<plan>] | stop | resume | handoff | deferred]')
})

test('the time to a limit\'s reset is drawn again each minute in the row', async ($, on) => {
  const w = await withRun($, on, { state: 'stopped', kind: 'limit', limit: 'five_hour', resetsAt: NOW + 7_800_000 })
  const pane = await paneOf($)
  expect(await rowText(pane, 'plans')).toContain('   5-hour limit reached, resets in 2h10m')
  await w.clock.advance(60_000)
  expect(await rowText(pane, 'plans')).toContain('   5-hour limit reached, resets in 2h9m')
})

test('work: the Plans card reads a plan from its own folder, with its note and its report', async ($, on) => {
  const w = world(on, { files: { [PIECE_PLAN]: STUDIO(PLAN_TEXT), [PIECE_NOTE]: NOTE_TEXT, [`${WORK}/${PIECE}/design.md`]: OTHER('A design is no plan'), [`${WORK}/2026-12-16-0900-idea/design.md`]: OTHER('Nor here') } })
  const pane = await opened($)
  expect((await rowText(pane, 'plans'))[0]).toBe('Studio roadmap')
  expect([await place(pane), await headline(pane, 'plans')]).toEqual(['', '2 of 4'])
  expect((await rowText(pane, 'plans')).join('\n')).toContain('write the streaming writer test')
  put(w, PIECE_PLAN, STUDIO(BUILT(PLAN_TEXT)), NOW + 1)
  put(w, PIECE_REPORT, REPORT_TEXT, NOW + 1)
  await w.clock.advance(1000)
  expect(await headline(pane, 'plans')).toBe('4 of 6 asks')
  put(w, PIECE_REPORT, FINISHED_REPORT, NOW + 2)
  await w.clock.advance(1000)
  expect(await rowText(pane, 'plans')).toEqual(['Say what you want to build.'])
})

test('work: a plan of the older layout and one in a folder of its own stand side by side', async ($, on) => {
  const w = world(on, { files: { [D1]: { text: PLAN_TEXT, mtimeMs: NOW - 2000 }, [PIECE_PLAN]: { text: STUDIO(PLAN_TEXT), mtimeMs: NOW - 1000 } } })
  const pane = await opened($)
  expect([await place(pane), (await rowText(pane, 'plans'))[0]]).toEqual(['1 of 2', 'Studio roadmap'])
  await pane.press({ key: 'plan-next' })
  expect((await rowText(pane, 'plans'))[0]).toBe('Export orders to CSV')
  await pane.press({ key: 'plan-next' })
  expect(pickedOf(w)).toEqual({ '/repo': PIECE_PLAN })
  // The folder of the older layout may go: the other one is read on.
  delete w.files[`/repo/${D1}`]
  w.dirs.delete(`/repo/${FOLDER}`)
  await w.clock.advance(1000)
  expect([await place(pane), (await rowText(pane, 'plans'))[0]]).toEqual(['', 'Studio roadmap'])
})

test('work: a folder that can no longer be read keeps its plan, stale, and is tried again', async ($, on) => {
  const w = world(on, { files: { [PIECE_PLAN]: STUDIO(PLAN_TEXT) } })
  const pane = await opened($)
  for (const folder of [`/repo/${WORK}/${PIECE}`, `/repo/${WORK}`]) {
    w.failList.add(folder)
    await w.clock.advance(1000)
    expect([await headline(pane, 'plans'), (await rowText(pane, 'plans'))[0]]).toEqual(['stale', 'Studio roadmap'])
    w.failList.clear()
    await w.clock.advance(1000)
    expect(await headline(pane, 'plans')).toBe('2 of 4')
  }
})

test('work: a branch that is slow to read holds the card no longer than the folder, and is asked less often', async ($, on) => {
  const w = world(on, { files: { [PIECE_PLAN]: STUDIO(ON(HERE, PLAN_TEXT)) }, status: CLEAN })
  const pane = await opened($)
  let release = () => {}
  w.hold = new Promise(resolve => (release = resolve))
  await w.clock.advance(1000)
  put(w, PIECE_PLAN, STUDIO(ON(HERE, PLAN_TEXT)).replace('# Studio roadmap', '# A new title'))
  await w.clock.advance(2000)
  expect((await rowText(pane, 'plans'))[0]).toBe('A new title')
  w.hold = null
  release()
  await w.clock.advance(0)
  // Three seconds it took: nobody asks for the branch alone for a minute.
  const before = w.calls.length
  await w.clock.advance(20_000)
  const calls = w.calls.slice(before)
  expect(calls.filter(call => call === 'vcs.detect').length - calls.filter(call => call === 'vcs.status').length).toBe(0)
})

test('work: an auto run goes over three sessions to its report, its own files never the owner\'s', async ($, on) => {
  const w = await runSession($, on, { files: { [PIECE_PLAN]: STUDIO(UNMARKED) }, status: { changes: [{ path: `${WORK}/${PIECE}/`, state: 'untracked' }, { path: 'src/a.ts', state: 'modified' }], unpublished: 0 } })
  await picks($, w, 'Auto run', {}, 'Build', `How should ${PIECE_PLAN} be built?`)
  await turn($, w, 'The cockpit starts it.')
  expect(record(w)).toMatchObject({ plan: PIECE_PLAN, owner: 'n1', state: 'running', planned: 3, ownerFiles: ['src/a.ts'] })
  expect(prompts(w).at(-1)).toContain(`Build ${PIECE_PLAN} as an auto run`)
  const built = [STUDIO(ON(HERE, PLAN_TEXT)), STUDIO(ON(HERE, BUILT(PLAN_TEXT)))]
  for (const [n, text] of built.entries()) {
    await turn($, w, `Built.\n\n\`Continue from /repo/${PIECE_NOTE}: go on.\``, 'answer', () => {
      put(w, PIECE_PLAN, text, NOW + n + 1)
      commits(w)
      put(w, PIECE_NOTE, wholeNote(w, PIECE_PLAN), NOW + 30 * DAY + n)
    })
    expect([record(w).owner, record(w).state]).toEqual([`n${n + 2}`, 'running'])
    expect(prompts(w).at(-1)).toContain(`Continue from ${PIECE_NOTE} as an auto run`)
  }
  await turn($, w, 'Verified.', 'answer', () => {
    delete w.files[`/repo/${PIECE_NOTE}`]
    put(w, PIECE_REPORT, REPORT_TEXT, NOW + 9)
  })
  expect([record(w).state, w.clears]).toEqual(['finished', 3])
  expect(doneIn(w)).toEqual([])
})

test('notes: those of open plans, of questions, of folders with no plan and in folders of plans/, the newest first; none of a plan that is closed or has a report', async ($, on) => {
  const QUESTIONS = PIECE_NOTE.replace('handoff.md', 'questions.handoff.md')
  const IDEA = `${WORK}/2026-12-13-0800-nursery-characters/handoff.md`
  const SUB = `${FOLDER}/2026-12-10-plant-physics`
  const at = (text: string, i: number): File => ({ text, mtimeMs: NOW - 60_000 * i })
  const w = world(on, {
    files: {
      [D1]: PLAN_TEXT, [NOTE]: at(NOTE_TEXT, 1),
      [PIECE_PLAN]: STUDIO(PLAN_TEXT), [PIECE_NOTE]: at(NOTE_TEXT.replace('handoff 2', 'handoff 5'), 2), [QUESTIONS]: at(NOTE_TEXT, 3),
      [IDEA]: at(NOTE_TEXT, 4),
      [`${SUB}/plan.md`]: OTHER('Plant physics'), [`${SUB}/handoff.md`]: at('No heading here.\n', 5), [`${SUB}/2026-12-11-notes.md`]: 'x',
      [SECOND]: CLOSED(OTHER('Closed one').replace('2026-12-01', '2026-12-10'), '2026-12-11 — done'), [OTHER_NOTE]: at(NOTE_TEXT, 6),
      [`${WORK}/2026-12-01-0900-verified/plan.md`]: OTHER('Verified'), [`${WORK}/2026-12-01-0900-verified/verify.md`]: REPORT_TEXT, [`${WORK}/2026-12-01-0900-verified/handoff.md`]: at(NOTE_TEXT, 7),
      // Nobody here wrote it.
      [ROOT_NOTE]: at(NOTE_TEXT, 0),
    },
  })
  await opened($)
  const SUB_ROW = [`${SUB}/handoff.md`, 'Plant physics', null, `${SUB}/plan.md`, false]
  const rows = [[NOTE, CSV, 2, D1, false], [PIECE_NOTE, 'Studio roadmap', 5, PIECE_PLAN, false], [QUESTIONS, 'Studio roadmap', 2, PIECE_PLAN, true], [IDEA, 'nursery-characters', 2, null, false], SUB_ROW]
  expect(listedNotes(w)).toEqual(rows)
  expect(w.snapshot.notes[0]).toEqual({ path: NOTE, mtimeMs: NOW - 60_000, name: CSV, n: 2, date: '2026-12-12', step: 'Phase 3: write the streaming writer test', plan: D1, isQuestions: false })
  // The plan beside it is one of the cockpit's too, and nothing else of its folder is read.
  expect([w.snapshot.plans.includes(`${SUB}/plan.md`), w.calls.some(call => call.endsWith('2026-12-11-notes.md'))]).toEqual([true, false])
  put(w, `${SUB}/plan.md`, OTHER('Plant physics').replace('**Approved:** 2026-12-01', '**Approved:** 2026-12-01\n**Closed:** 2026-12-14 — done'), NOW + 1)
  await w.clock.advance(1000)
  expect(listedNotes(w)).toEqual(rows.slice(0, -1))
})

test('notes: a folder with a note is listed at every look; one that goes leaves, and with no open plan they are still there', async ($, on) => {
  const IDEA = `${WORK}/2026-12-13-0800-nursery-characters/handoff.md`
  const w = world(on, { files: { [IDEA]: NOTE_TEXT, [`${WORK}/2026-12-13-0900-other/design.md`]: '# An idea\n' } })
  await opened($)
  expect([w.snapshot.shown, listedNotes(w).length]).toEqual([null, 1])
  put(w, IDEA, NOTE_TEXT.replace('handoff 2', 'handoff 3'))
  await w.clock.advance(1000)
  expect(listedNotes(w)[0][2]).toBe(3)
  const from = w.calls.length
  await w.clock.advance(1000)
  expect(listsOf(w, from).filter(one => one.startsWith(`${WORK}/`))).toEqual([`${WORK}/2026-12-13-0800-nursery-characters`])
  delete w.files[`/repo/${IDEA}`]
  await w.clock.advance(1000)
  expect(listedNotes(w)).toEqual([])
})

test('notes: one that cannot be read is read again the next second, its time unchanged', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, [PIECE_NOTE]: NOTE_TEXT }, failRead: new Set([`/repo/${PIECE_NOTE}`]) })
  await opened($)
  expect(listedNotes(w)).toEqual([[PIECE_NOTE, 'studio-roadmap', null, null, false]])
  w.failRead.clear()
  await w.clock.advance(1000)
  expect(listedNotes(w)).toEqual([[PIECE_NOTE, 'studio-roadmap', 2, null, false]])
})

test("notes: HANDOFF.md at the root when this conversation wrote it, after the owner's next prompt too, until another session writes it", async ($, on) => {
  const w = await handsOff($, on, { files: { [ROOT_NOTE]: NOTE_TEXT } })
  await answered($, '')
  await w.clock.advance(1000)
  expect(listedNotes(w)).toEqual([])
  await writesNote($, w, ROOT_NOTE)
  await ownerTypes($)
  await w.clock.advance(1000)
  expect(listedNotes(w)).toEqual([[ROOT_NOTE, ROOT_NOTE, 2, null, false]])
  put(w, ROOT_NOTE, NOTE_TEXT, writtenAt + 1)
  await w.clock.advance(1000)
  expect(listedNotes(w)).toEqual([])
})

// D4: what the owner must read stays in the conversation.
test('lines: a refused press shows in the question until the next press, and in the transcript', async ($, on) => {
  const w = await runSession($, on)
  w.failClears = 2
  const pane = await asked($, w)
  await pane.press({ key: 'run-start' })
  await w.clock.advance(SETTLE + 2000)
  expect((await askText(pane)).at(-1)).toBe('Not started: the conversation could not be cleared.')
  expect(w.logs.at(-1)).toBe('Auto run not started: the conversation could not be cleared.')
  await pane.press({ key: 'run-start' })
  expect((await askText(pane)).some(row => row.startsWith('Not started:'))).toBe(false)
  await w.clock.advance(SETTLE)
  expect([w.clears, record(w)?.state, w.toasts]).toEqual([1, 'running', []])
})

test('lines: a Stop, a Go on and a Dismiss pressed in the pane each write a line', async ($, on) => {
  const w = await started($, on)
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(1000)
  await pane.press({ key: 'run-stop' })
  await w.clock.advance(SETTLE)
  expect(w.logs.at(-1)).toBe('Auto run stopped.')
  await pane.press({ key: 'run-ask' })
  await w.clock.advance(0)
  await pane.press({ key: 'run-here' })
  await w.clock.advance(SETTLE)
  expect([record(w).state, w.logs.at(-1)]).toEqual(['running', 'the auto run goes on here.'])
  await pane.press({ key: 'run-stop' })
  await w.clock.advance(SETTLE)
  await pane.press({ key: 'run-dismiss' })
  await w.clock.advance(SETTLE)
  expect([record(w), w.logs.at(-1), w.toasts]).toEqual([null, 'Auto run dismissed.', []])
})

test('resume: clears and sends the whole prompt as the owner, once', async ($, on) => {
  const w = await resumable($, on)
  expect(await answered($, 'resume')).toBe(`Clearing, then: ${ROW}`)
  // The engine refuses one command inside another: nothing is cleared before this one is over.
  expect(w.clears).toBe(0)
  await w.clock.advance(SETTLE)
  expect([w.clears, w.prompts, w.logs, w.draft]).toEqual([1, [{ text: ROW, asUser: true }], [], ''])
  expect(claims(w)).toEqual(['n1'])
  await w.clock.advance(MINUTE)
  expect([w.clears, w.prompts.length]).toEqual([1, 1])
})
for (const [name, why, given, act] of REFUSALS) {
  test(`resume: refused, ${name}`, async ($, on) => {
    const w = await resumable($, on, given)
    await act?.($, w)
    await w.clock.advance(0)
    expect(await resumes($, w)).toBe(REFUSED(why))
    expect([w.clears, w.prompts, claims(w)]).toEqual([0, [], []])
  })
}
for (const [name, why, act, given] of LATE) {
  test(`resume: refused, ${name} after the press`, async ($, on) => {
    const w = await resumable($, on, given)
    expect(await answered($, 'resume')).toBe(`Clearing, then: ${ROW}`)
    await act($, w)
    await w.clock.advance(SETTLE + 5000)
    expect([w.logs, w.clears, w.prompts, claims(w)]).toEqual([[`not resumed: ${why}`], 0, [], []])
    // The wish is gone with it.
    await w.clock.advance(MINUTE)
    expect([w.logs.length, w.clears]).toEqual([1, 0])
  })
}

test('resume: refused, a start is on its way: a second press while the first is, and one while a pick waits for the mode', async ($, on) => {
  const w = await resumable($, on, { files: { [D1]: UNMARKED, [NOTE]: NOTE_TEXT } })
  await answered($, 'resume')
  expect(await answered($, 'resume')).toBe(REFUSED('a start is already on its way.'))
  await w.clock.advance(SETTLE)
  expect(w.clears).toBe(1)
  w.mode = 'plan'
  await picks($, w, 'Auto run')
  await turn($, w, 'It waits for the mode.')
  expect(await resumes($, w)).toBe(REFUSED('a start is already on its way.'))
  expect(w.clears).toBe(1)
})

test('resume: refused, nothing of a turn that ran between the two tries of a clear', async ($, on) => {
  const w = await resumable($, on, { failClears: 1 })
  await answered($, 'resume')
  await w.clock.advance(SETTLE)
  await turn($, w, 'A short answer.')
  await w.clock.advance(5000)
  expect([w.clears, w.logs, claims(w)]).toEqual([0, ['not resumed: this session is still working.'], []])
})

// The engine runs a /clear it is asked for in a turn once that turn is over: none may be asked for then.
test('resume: refused, a prompt that is on its way to its turn: its first request has not come yet', async ($, on) => {
  const w = await resumable($, on)
  await answered($, 'resume')
  w.doing = { status: 'busy' }
  await ownerTypes($)
  await w.clock.advance(SETTLE + 5000)
  expect([w.clearCalls, w.logs, w.prompts, claims(w)]).toEqual([0, ['not resumed: this session is still working.'], [], []])
})

test('resume: refused, a prompt on its way between the two tries of a clear', async ($, on) => {
  const w = await resumable($, on, { failClears: 1 })
  await answered($, 'resume')
  await w.clock.advance(SETTLE)
  expect(w.clearCalls).toBe(1)
  w.doing = { status: 'busy' }
  await ownerTypes($)
  await w.clock.advance(5000)
  expect([w.clearCalls, w.logs, w.prompts, claims(w)]).toEqual([1, ['not resumed: this session is still working.'], [], []])
})

test('resume: goes on from a note of a checkout in another spelling, of one worktree with no Where line, of a stopped run and beside a comment watch', async ($, on) => {
  const w = await resumable($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_AT('d:\\REPO', 'feat/export-csv') }, sessionRoot: 'D:/repo', detect: SPELLED })
  setRuns(w, { '/repo': { ...OLD_RUN, plan: D1 } })
  await leaves($, w, [WATCH])
  await w.clock.advance(MINUTE)
  // The pane is closed: the session's start has named the run that stopped, ahead of the note that waits (F3.321).
  expect(w.logs.splice(0)).toEqual([`the auto run of "Export orders to CSV" stopped: ${OLD_REASON} · go on with /dforge:cockpit run`])
  expect(await resumes($, w)).toBe(`Clearing, then: ${ROW.replace('/repo/', 'D:/repo/')}`)
  expect([w.clears, w.logs, runsOf(w)]).toEqual([1, [], { '/repo': { ...OLD_RUN, plan: D1 } }])
  // The command is answered while the engine says that the session is busy with it, and may still stand in the box, in either form.
  for (const command of ['dforge:cockpit', 'cockpit']) {
    put(w, NOTE, NOTE_TEXT)
    w.doing = { status: 'busy' }
    w.draft = `/${command} resume`
    await answered($, 'resume', command === 'cockpit')
    w.doing = { status: 'idle' }
    await w.clock.advance(SETTLE)
  }
  expect([w.clears, w.logs]).toEqual([3, []])
})

test('resume: taken once: another session is told who and when, its second press goes on; a note written anew is free; your own second Resume asks nothing', async ($, on) => {
  const w = await resumable($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT }, sessionRoot: 'D:/repo', detect: SPELLED })
  const file = `${CLAIMS}/${claimName(`/repo/${NOTE}`, NOTE_TEXT)}`
  await resumes($, w)
  expect([w.clears, claims(w), file in w.files]).toEqual([1, ['n1'], true])
  await resumes($, w)
  expect([w.clears, w.logs, claims(w)]).toEqual([2, [], ['n2']])

  const at = new Date(NOW)
  const when = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  const claimed = (text: string) => {
    w.files[file] = { text, mtimeMs: w.clock.now() }
    w.fileVersions[file] = (w.fileVersions[file] ?? 1) + 1
  }
  claimed(JSON.stringify({ session: '4f2a9c', at: NOW }))
  await resumes($, w)
  const TOLD = `not resumed: session 4f2a… took this note at ${when}. Press again to take it all the same.`
  expect([w.clears, w.logs, claims(w)]).toEqual([2, [TOLD], ['4f2a9c']])
  // A third session took it meanwhile: the owner is told of that one first.
  claimed(JSON.stringify({ session: '77aa00', at: NOW }))
  await resumes($, w)
  expect([w.clears, w.logs.at(-1)]).toEqual([2, TOLD.replace('4f2a', '77aa')])
  await resumes($, w)
  expect([w.clears, w.logs.length, claims(w)]).toEqual([3, 2, ['n3']])

  // Empty, or half written: the first press is told, the second takes it.
  claimed('')
  await resumes($, w)
  expect([w.clears, w.logs.at(-1)]).toEqual([3, 'not resumed: another session is taking this note now. Press again to take it all the same.'])
  await resumes($, w)
  expect([w.clears, claims(w)]).toEqual([4, ['n4']])

  claimed(JSON.stringify({ session: '4f2a9c', at: NOW }))
  put(w, NOTE, `${NOTE_TEXT}\nOne line more.\n`)
  await resumes($, w)
  expect([w.clears, claims(w).sort()]).toEqual([5, ['4f2a9c', 'n5']])
})

test('resume: taken once: a clear that fails gives the claim back, whoever had it; one that cannot be written clears nothing and shows the line', async ($, on) => {
  const w = await resumable($, on)
  const file = `${CLAIMS}/${claimName(`/repo/${NOTE}`, NOTE_TEXT)}`
  const text = JSON.stringify({ session: '4f2a9c', at: NOW })
  w.files[file] = { text, mtimeMs: NOW }
  await resumes($, w)
  w.failClears = 2
  await answered($, 'resume')
  await w.clock.advance(SETTLE + 3000)
  expect([w.clears, w.files[file]?.text, w.logs.at(-1)]).toEqual([0, text, 'not resumed: the conversation could not be cleared.'])
  delete w.files[file]
  w.failWrite = true
  await resumes($, w)
  // The kit answers a write that throws in its own words.
  expect([w.clears, w.logs.at(-1)?.replace(/\(.+?\)/, '(why)')]).toEqual([0, `not resumed: the claim cannot be written (why). Type /clear, then paste: ${ROW}`])
})

test('resume: taken once: the claims of notes older than thirty days go, and no other file', async ($, on) => {
  const old = { text: '{}', mtimeMs: NOW - 31 * DAY }
  const w = await resumable($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [`${CLAIMS}/note-old.json`]: old, [`${CLAIMS}/note-new.json`]: { ...old, mtimeMs: NOW - DAY }, [`${CLAIMS}/build-old.json`]: old } })
  await resumes($, w)
  expect(Object.keys(w.files).filter(path => path.startsWith(CLAIMS)).map(path => path.slice(CLAIMS.length + 1)).sort()).toEqual(['build-old.json', claimName(`/repo/${NOTE}`, NOTE_TEXT), 'note-new.json'].sort())
})

test('resume: the prompt is kept: in the input after what is typed there, else as a line to copy; for New session too', async ($, on) => {
  const w = await resumable($, on, { dropPrompts: true })
  await answered($, 'resume')
  w.onClear = async () => void (w.draft = 'typed meanwhile')
  await w.clock.advance(SETTLE)
  const KEPT = 'the prompt did not go in. It is in your input.'
  expect([w.clears, w.draft, w.logs]).toEqual([1, `typed meanwhile\n${ROW}`, [KEPT]])
  w.draft = ''
  w.hasBox = false
  await resumes($, w)
  expect([w.clears, w.draft, w.logs.at(-1)]).toEqual([2, '', `the prompt did not go in. Paste this: ${ROW}`])
  const BUILD = `Build ${D1} (dforge:using-dforge).`
  for (const [hasBox, draft, log] of [[true, BUILD, KEPT], [false, '', `the prompt did not go in. Paste this: ${BUILD}`]] as const) {
    w.hasBox = hasBox
    w.draft = ''
    await picks($, w, 'New session')
    await turn($, w, 'The cockpit starts it.')
    expect([w.draft, w.logs.at(-1)]).toEqual([draft, log])
  }
})

test('resume: the command: the only note there is, with the pane closed; several open the list, none says so; only in the terminal', async ($, on) => {
  const w = await resumable($, on, { files: { [D1]: PLAN_TEXT }, options: { collapsed: ['plans'] } })
  expect(await answered($, 'resume')).toBe('No handoff note here.')
  put(w, NOTE, NOTE_TEXT)
  put(w, PIECE_NOTE, NOTE_TEXT)
  expect(await answered($, 'resume')).toBe('Cockpit opened.')
  expect([w.isPaneUp, w.clears, optionsSet(w).collapsed]).toEqual([true, 0, []])
  await sessionStart($, { ...START, surface: 'desktop' })
  expect(await answered($, 'resume')).toBe('Only in the terminal.')
})

test('resume: the command: the note this conversation wrote before the only other, and after the owner\'s next prompt too', async ($, on) => {
  const w = await handsOff($, on, { files: { [D1]: PLAN_TEXT, [PIECE_NOTE]: NOTE_TEXT }, status: CLEAN })
  await writesNote($, w)
  await turnSays($, READY)
  await ownerTypes($)
  await mainStep($)
  await turnSays($, 'Yes, it is committed.')
  w.doing = { status: 'idle' }
  expect(await resumes($, w)).toBe(`Clearing, then: ${ROW}`)
  expect([w.clears, prompts(w)]).toEqual([1, [ROW]])
})
for (const [name, path, files, said, sent] of UNLISTED) {
  test(`resume: the command: the note just written though the list leaves it out, ${name}`, async ($, on) => {
    const w = await handsOff($, on, { files: { [D1]: PLAN_TEXT, [PIECE_NOTE]: NOTE_TEXT, ...files }, status: CLEAN })
    await writesNote($, w, path)
    await turnSays($, READY)
    w.doing = { status: 'idle' }
    expect(await resumes($, w)).toBe(said)
    expect([w.clears, prompts(w)]).toEqual([sent.length, sent])
  })
}

test("resume: a note in a folder of plans/ goes on, and not once the plan beside it is closed", async ($, on) => {
  const SUB = `${FOLDER}/2026-12-10-plant-physics`
  const w = await runSession($, on, { files: { [`${SUB}/plan.md`]: PLAN_TEXT, [`${SUB}/handoff.md`]: NOTE_TEXT } })
  const row = ROW.replace(NOTE, `${SUB}/handoff.md`)
  expect(await answered($, 'resume')).toBe(`Clearing, then: ${row}`)
  put(w, `${SUB}/plan.md`, CLOSED(PLAN_TEXT, '2026-12-15 — done'))
  await w.clock.advance(SETTLE)
  expect([w.clears, w.logs]).toEqual([0, ['not resumed: its plan is closed.']])
  put(w, `${SUB}/plan.md`, PLAN_TEXT)
  await resumes($, w)
  expect(prompts(w)).toEqual([row])
})

test('resume: after a finish: the press clears and sends exactly the text in the backticks, with no claim', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: PLAN_TEXT, [REPORT]: REPORT_TEXT, [DESIGN]: '# A list\n' } })
  expect(await next($, w, VERIFIED(PLAN_NEXT, ' Shall I land it?'))).toBe(`Clearing, then: ${PLAN_NEXT}`)
  expect([w.clears, w.prompts, claims(w)]).toEqual([1, [{ text: PLAN_NEXT, asUser: true }], []])
  // The design went in the moment after the press.
  await turn($, w, VERIFIED(PLAN_NEXT))
  await answered($, 'resume')
  delete w.files[`/repo/${DESIGN}`]
  await w.clock.advance(SETTLE)
  expect([w.clears, w.logs]).toEqual([1, ['not resumed: the design it names is gone.']])
})

test('resume: only two forms: a line to copy, a file that is not there, more words, a closed plan, another branch and a worktree give none', async ($, on) => {
  const w = await runSession($, on, { files: { [PIECE_PLAN]: STUDIO(PLAN_TEXT), [DESIGN]: '# A list\n' } })
  const NONE = 'No handoff note here.'
  const BUILD = `Continue ${PIECE_PLAN} (dforge:using-dforge)`
  for (const text of [`Close ${D1}: accepted.`, 'cd /repo; claude', 'git push', 'gh pr create', `Plan ${WORK}/none/design.md with dforge:planning.`, 'Plan /etc/design.md with dforge:planning.', `${PLAN_NEXT} And then land it.`, `Build ${WORK}/none/plan.md`]) {
    expect({ text, said: await next($, w, VERIFIED(text)) }).toEqual({ text, said: NONE })
  }
  const plan = (change: (text: string) => string) => put(w, PIECE_PLAN, change(PLAN_TEXT))
  plan(text => CLOSED(text, '2026-12-15 — done'))
  expect(await next($, w, VERIFIED(BUILD))).toBe(NONE)
  plan(text => ON('feat/other', text))
  expect(await next($, w, VERIFIED(BUILD))).toBe(NONE)
  w.detect = detect({ mainRoot: '/main' })
  expect(await next($, w, VERIFIED(PLAN_NEXT))).toBe(NONE)
  expect(w.clears).toBe(0)
  // Here and open, it goes in; a plain answer after it would have taken it away.
  w.detect = detect()
  plan(text => text)
  await turn($, w, VERIFIED(BUILD))
  expect(await next($, w, 'You are welcome.')).toBe(NONE)
  expect(await next($, w, VERIFIED(BUILD))).toBe(`Clearing, then: ${BUILD}`)
  expect(prompts(w)).toEqual([BUILD])
})

test('resume: clears and sends from the pane: the note on show, with its whole next step', async ($, on) => {
  const LONG_STEP = 'Phase 3: write the streaming writer test, then the writer, and drive the download button at both widths'
  const { w, pane } = await panedWith($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT.replace('Phase 3: write the streaming writer test', LONG_STEP) } })
  const rows = await rowText(pane, 'plans')
  const at = rows.findIndex(row => row.startsWith('Phase 3: '))
  expect(rows.slice(at, at + 2).join(' ')).toBe(LONG_STEP)
  expect((await pane.find({ key: 'resume' })).props.hotkey).toBe('e')
  // A press that does nothing says why, and draws the note again (UX-5).
  w.draft = 'and then'
  put(w, NOTE, NOTE_TEXT)
  await pane.press({ key: 'resume' })
  expect([w.clears, w.logs, (await rowText(pane, 'plans')).includes('Phase 3: write the streaming writer test')]).toEqual([0, ['not resumed: the input holds text you have not sent.'], true])
  w.draft = ''
  await pane.press({ key: 'resume' })
  await w.clock.advance(SETTLE)
  expect([w.clears, prompts(w), w.logs.length]).toEqual([1, [ROW], 1])
})

test('resume: a note written anew since it was drawn is not sent, and is drawn as it is now', async ($, on) => {
  const { w, pane } = await panedWith($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  put(w, NOTE, NOTE_TEXT.replace('streaming writer', 'other'))
  await pane.press({ key: 'resume' })
  expect([w.clears, w.logs, (await rowText(pane, 'plans')).includes('Phase 3: write the other test')]).toEqual([0, ['not resumed: the note has changed: look again.'], true])
})

test('resume: the list: a new conversation with two notes shows both with a button each; the arrow shows the first plan, Handoffs the list again', async ($, on) => {
  const { w, pane } = await panedWith($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [PIECE_PLAN]: { text: STUDIO(PLAN_TEXT), mtimeMs: NOW - 90_000 }, [PIECE_NOTE]: { text: NOTE_TEXT.replace('Phase 3: write the streaming writer test', 'Phase 2: draw it'), mtimeMs: NOW - 2 * HOUR } } })
  expect([await headline(pane, 'plans'), await place(pane), await listedHandoffs(pane)]).toEqual(['2 handoffs', '2 plans', [`${CSV}: 1m ago`, 'Studio roadmap: 2h ago']])
  await pane.press({ key: 'plan-next' })
  expect([await place(pane), (await rowText(pane, 'plans'))[0], await hasKey(pane, 'resume')]).toEqual(['1 of 2', CSV, true])
  expect((await rowText(pane, 'plans')).at(-1)).toContain('+1 other handoff')
  await pane.press({ key: 'handoffs' })
  expect([await headline(pane, 'plans'), await hasKey(pane, 'resume')]).toEqual(['2 handoffs', false])
  // Each button sends its own note.
  await pane.press({ key: `resume-${PIECE_NOTE}` })
  await w.clock.advance(SETTLE)
  expect(prompts(w)).toEqual([`Continue from /repo/${PIECE_NOTE}: Phase 2: draw it.`])
})

test('RM-4: the ring stands on the first button of the list that Handoffs opened', async ($, on) => {
  const { w, pane } = await panedWith($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [PIECE_NOTE]: { text: NOTE_TEXT, mtimeMs: NOW - 2 * HOUR } } })
  const rings = () => w.calls.filter(one => one.startsWith('focus ')).map(one => one.slice('focus '.length))
  await pane.press({ key: 'pane-settings' })
  await pane.press({ key: 'settings-back' })
  await pane.press({ key: 'plan-next' })
  await pane.press({ key: 'handoffs' })
  expect((await rowText(pane, 'plans'))[0]).toBe('2 handoffs here')
  // The kit of Claude Code 2.1.345 raises no ui.focus of a plugin's own.
  if (rings().length === 0) return
  expect(rings()).toEqual(['settings-back', 'pane-settings', `resume-${NOTE}`])
})

test('RM-19: the note that a conversation went on from is in use there, by a press or by its line, until it is written anew', async ($, on) => {
  const { w, pane } = await panedWith($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  const seen = async () => [(await rowText(pane, 'plans')).some(row => row.endsWith('in use here')), await hasKey(pane, 'resume')]
  expect(await seen()).toEqual([false, true])
  await pane.press({ key: 'resume' })
  await w.clock.advance(SETTLE)
  expect([w.clears, await seen()]).toEqual([1, [true, false]])
  put(w, NOTE, NOTE_TEXT, NOW + 5)
  await w.clock.advance(1000)
  expect(await seen()).toEqual([false, true])
  await $.prompt.submit({ text: ROW, origin: { kind: 'composer' } } as any)
  await w.clock.advance(1000)
  expect(await seen()).toEqual([true, false])
})

test('resume: the list: not by itself after a turn, with a run on record or one note; alone with no open plan; five to a page', async ($, on) => {
  const TWO = { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [PIECE_NOTE]: NOTE_TEXT }
  const { w, pane } = await panedWith($, on, { files: TWO })
  // The plan by its first row, the list by its headline.
  const first = async () => ((await listedHandoffs(pane)).length > 0 ? headline(pane, 'plans') : (await rowText(pane, 'plans'))[0])
  expect(await first()).toBe('2 handoffs')
  setRuns(w, { '/repo': { ...RUN, state: 'stopped', kind: 'owner' } })
  await w.clock.advance(1000)
  expect(await first()).toBe(CSV)
  setRuns(w, {})
  await w.clock.advance(1000)
  expect(await first()).toBe('2 handoffs')
  w.usage = { input_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 5 }
  await mainStep($)
  await turnEnd($, TURN)
  expect(await first()).toBe(CSV)
  // No plan: one note alone is on show, and six go over two pages.
  delete w.files[`/repo/${D1}`]
  delete w.files[`/repo/${NOTE}`]
  await w.clock.advance(1000)
  expect([await first(), await hasKey(pane, 'resume'), await place(pane), await hasKey(pane, 'plan-next')]).toEqual(['1 handoff', true, '', false])
  for (const n of [1, 2, 3, 4, 5]) put(w, `${WORK}/2026-12-0${n}-0900-piece-${n}/handoff.md`, NOTE_TEXT)
  await turnEnd($, TURN)
  await w.clock.advance(1000)
  const count = async () => (await listedHandoffs(pane)).length
  expect([await first(), await count()]).toEqual(['6 handoffs', 5])
  await pane.press({ key: 'handoffs-more' })
  expect([await first(), await count()]).toEqual(['6 of 6 handoffs', 1])
  await pane.press({ key: 'handoffs-more' })
  expect([await first(), await count()]).toEqual(['6 handoffs', 5])
})

test('resume: the list: the command opens it, and a press there is the last word', async ($, on) => {
  const { w, pane } = await panedWith($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [PIECE_NOTE]: NOTE_TEXT } })
  await pane.press({ key: 'plan-next' })
  expect((await rowText(pane, 'plans'))[0]).toBe(CSV)
  expect(await answered($, 'resume')).toBe('Cockpit opened.')
  expect([await headline(pane, 'plans'), w.clears]).toEqual(['2 handoffs', 0])
})

test("notes: a questions note has its own row beside the plan's; one in a folder of plans/ is listed, and is gone once its plan is closed; none has a button on the desktop", async ($, on) => {
  const SUB = `${FOLDER}/2026-12-10-plant-physics`
  const files = { [PIECE_PLAN]: STUDIO(PLAN_TEXT), [PIECE_NOTE]: NOTE_TEXT, [PIECE_QUESTIONS]: { text: NOTE_TEXT, mtimeMs: NOW - 2 * MINUTE }, [`${SUB}/plan.md`]: PLAN_TEXT.replace(CSV, 'Plant physics'), [`${SUB}/handoff.md`]: { text: NOTE_TEXT, mtimeMs: NOW - HOUR } }
  const { w, pane } = await panedWith($, on, { files })
  expect(await listedHandoffs(pane)).toEqual(['Studio roadmap: 1m ago', 'Studio roadmap: questions for you, 2m ago', 'Plant physics: 1h ago'])
  const desktop = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  expect([await listedHandoffs(desktop), (await desktop.findAll({ type: 'Button' })).filter((one: any) => one.props.label === 'Resume').length]).toEqual([await listedHandoffs(pane), 0])
  put(w, `${SUB}/plan.md`, CLOSED(PLAN_TEXT, '2026-12-15 — done'))
  await w.clock.advance(1000)
  expect((await listedHandoffs(pane)).length).toBe(2)
})

test("notes: in use by the run while that plan's run is on, waits or goes on by itself; its Resume again once it has stopped", async ($, on) => {
  const { w, pane } = await panedWith($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [PIECE_NOTE]: NOTE_TEXT } })
  const isUsed = async () => (await rowText(pane, 'plans')).some(row => row.includes('in use by the run'))
  const USED: [Record<string, unknown>, boolean][] = [[{}, true], [{ owner: 'else' }, true], [{ state: 'waiting', waitingFor: 'you' }, true], [{ state: 'stopped', kind: 'limit', limit: 'five_hour', resetsAt: NOW + HOUR, auto: true, waitsIn: 's1' }, true], [{ state: 'stopped', kind: 'owner' }, false]]
  for (const [over, used] of USED) {
    setRuns(w, { '/repo': { ...RUN, ...over, stampedAt: w.clock.now() } })
    await w.clock.advance(1000)
    expect({ over, used: await isUsed(), button: await hasKey(pane, 'resume') }).toEqual({ over, used, button: !used })
  }
  setRuns(w, { '/repo': { ...RUN, stampedAt: w.clock.now() } })
  await w.clock.advance(1000)
  // The list says the same of that note, and the other keeps its button.
  await pane.press({ key: 'handoffs' })
  expect([await isUsed(), await hasKey(pane, `resume-${NOTE}`), await hasKey(pane, `resume-${PIECE_NOTE}`)]).toEqual([true, false, true])
})

test('resume: after a finish: Plans shows the next step with its Resume, the open question under it, and a line to copy with none', async ($, on) => {
  const { w, pane } = await panedWith($, on, { files: { [D1]: BUILT(PLAN_TEXT), [REPORT]: REPORT_TEXT, [DESIGN]: '# A list\n' } })
  const tail = async () => {
    const rows = (await rowText(pane, 'plans')).map(row => row.trim())
    const at = rows.findIndex(row => row.startsWith('📝 next step'))
    return at < 0 ? null : rows.slice(at + 1, rows.findIndex((row, i) => i > at && row.startsWith('──')))
  }
  await turn($, w, VERIFIED(PLAN_NEXT, ' Shall I land it?'))
  expect([(await tail())!.slice(0, -1).join(' ').replace(/([-/]) /g, '$1'), (await tail())!.at(-1), await hasKey(pane, 'resume')]).toEqual([PLAN_NEXT, '▲ A question above is still open.', true])
  await turn($, w, VERIFIED(`Close ${D1}: accepted.`))
  expect([(await tail())!.join(' ').includes('Close'), await hasKey(pane, 'resume')]).toEqual([true, false])
  await turn($, w, VERIFIED(PLAN_NEXT))
  expect((await tail())!.some(row => row.includes('still open'))).toBe(false)
  // A run that is on goes its own way.
  setRuns(w, { '/repo': { ...RUN, owner: 'else', stampedAt: w.clock.now() } })
  await w.clock.advance(1000)
  expect(await tail()).toBe(null)
  setRuns(w, {})
  await w.clock.advance(1000)
  // Beside another plan's note each has its own button, and the key is the next step's.
  put(w, NOTE, NOTE_TEXT)
  delete w.files[`/repo/${REPORT}`]
  await w.clock.advance(1000)
  expect([await hasKey(pane, `resume-${NOTE}`), (await pane.find({ key: `resume-${NOTE}` })).props.hotkey]).toEqual([true, undefined])
  await pane.press({ key: 'resume' })
  await w.clock.advance(SETTLE)
  expect(prompts(w)).toEqual([PLAN_NEXT])
})

test('watch: what only watches stands in Shells, dim and not counted, in a turn too and past a clear, until the watch ends', async ($, on) => {
  const { w, pane } = await panedWith($, on)
  const shells = async () => [await headline(pane, 'shells'), await shellText(pane)]
  expect(await pane.find({ key: 'shells' })).toBeUndefined()
  await leaves($, w, [WATCH, CI])
  await w.clock.advance(1000)
  expect(await shells()).toEqual(['1 running', ['● the CI run 0s', '1 monitor', '👀 comments on an artifact · only watching']])
  await leaves($, w, [WATCH])
  await mainStep($)
  await w.clock.advance(1000)
  const ALONE = ['only watching', ['👀 comments on an artifact']]
  expect([await shells(), (await rowsOf(pane, 'shells'))[0]]).toEqual([ALONE, [['👀 comments on an artifact', 'd']]])
  await turnEnd($, TURN)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } })
  w.sessionId = 's2'
  await w.clock.advance(1000)
  expect(await shells()).toEqual(ALONE)
  await taskEnds($, WATCH.id)
  await w.clock.advance(1000)
  expect(await pane.find({ key: 'shells' })).toBeUndefined()
})

test('folder plan: a plan.md in a folder of plans/ shows, starts, hands off from its note and finishes on its report', async ($, on) => {
  const w = await runSession($, on, { files: { [SUB_PLAN]: STUDIO(UNMARKED), [`${SUB_PIECE}/notes.md`]: PLAN_TEXT } })
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(1000)
  expect([await place(pane), await shownTitle(pane), w.snapshot.plans]).toEqual(['', 'Studio roadmap', [SUB_PLAN]])
  expect(await answered($, 'run')).toBe('Cockpit opened.')
  await pane.press({ key: 'run-start' })
  await w.clock.advance(SETTLE)
  expect([record(w)?.plan, prompts(w)]).toEqual([SUB_PLAN, [`${START_PROMPT.replace(D1, SUB_PLAN)}\n${MAKE_BRANCH(SUB_PIECE.split('/').at(-1))}\n${NO_STEP}`]])
  await turn($, w, READY.replace(NOTE, `${SUB_PIECE}/handoff.md`), 'answer', () => {
    put(w, SUB_PLAN, STUDIO(PLAN_TEXT))
    commits(w)
    put(w, `${SUB_PIECE}/handoff.md`, wholeNote(w, SUB_PLAN), w.clock.now() + 1)
  })
  expect([w.clears, prompts(w).at(-1)]).toEqual([2, NEXT_PROMPT.replace(NOTE, `${SUB_PIECE}/handoff.md`)])
  await turn($, w, 'Verified.', 'answer', () => put(w, `${SUB_PIECE}/verify.md`, REPORT_TEXT))
  expect([record(w)?.state, w.snapshot.shown?.reportPath]).toEqual(['finished', `${SUB_PIECE}/verify.md`])
})

test('folder plan: one with an Approved line and no asks shows, and Plans says what is not read', async ($, on) => {
  world(on, { files: { [SUB_PLAN]: '# The UI\n\n**Approved:** 2026-12-18\n\n## Phases\n\n### Phase 1: Only\n' } })
  const pane = await opened($)
  const rows = await rowText(pane, 'plans')
  expect([rows[0], rows.some(row => row.startsWith('× No asks read'))]).toEqual(['The UI', true])
})

test('check: after a Write or an Edit the model is told once what is not read of a plan, a design or a report, by line', async ($, on) => {
  // Its owner said how it lands: what they have not answered is told too (plan 2026-12-22-0422-runs-to-the-end, D15).
  const ANSWERED = STUDIO(PLAN_TEXT).replace('**Approved:** 2026-12-17', '**Approved:** 2026-12-17\n**Lands by:** keep')
  const w = await runSession($, on, { files: { [PIECE_PLAN]: ANSWERED } })
  const writes = async (path: string, text: string, over: Record<string, unknown> = {}) => {
    w.onRun = () => put(w, path, text)
    const called: any = await $.tool.call({ tool: 'Write', tool_use_id: `c${(set_stepNo(stepNo + 1))}`, file_path: path.startsWith('/') ? path : `/repo/${path}`, content: text, ...over })
    return (called.context ?? []).join('\n')
  }
  const LABELLED = ANSWERED.replace('**Asked:**', '**Asked**:')
  expect(await writes(PIECE_PLAN, ANSWERED)).toBe('')
  const said = await writes(PIECE_PLAN, LABELLED)
  expect(said).toContain(`dforge: the cockpit does not read these lines of ${PIECE_PLAN} as they stand.`)
  expect(said).toContain('- line 3: a label in another form: write "**Asked:**" at the start of the line')
  // Once, until they change: another edit, and one that puts a line right, say nothing; a new one is told with the rest.
  expect(await writes(PIECE_PLAN, `${LABELLED}\n- one more line\n`)).toBe('')
  const twice = LABELLED.replace('**Approved:** 2026-12-17', '**Approved:** yes')
  const more = await writes(PIECE_PLAN, twice, { tool: 'Edit', old_string: 'a', new_string: 'b' })
  expect([more.includes('"**Asked:**"'), more.includes('"**Approved:** 2026-12-20"')]).toEqual([true, true])
  expect(await writes(PIECE_PLAN, LABELLED)).toBe('')
  expect(await writes(PIECE_PLAN, ANSWERED)).toBe('')
  expect(await writes(PIECE_PLAN, LABELLED)).toBe(said)
  // A report is held against the asks of the plan beside it.
  expect(await writes(PIECE_REPORT, FINISHED_REPORT.replace(/\| 6 \|.*\n/, ''))).toContain('No row for ask 6')
  expect(await writes(`${WORK}/${PIECE}/design.md`, '# Studio\n')).toContain('No "**Status:**" line')
  // Another checkout's file is told of as well; a file that is none of the three is not, nor one that was not written.
  expect(await writes(`/elsewhere/${PIECE_PLAN}`, LABELLED)).toContain('- line 3: ')
  expect(await writes(`${WORK}/${PIECE}/notes.md`, LABELLED)).toBe('')
  put(w, PIECE_PLAN, ANSWERED)
  await writes(PIECE_PLAN, ANSWERED)
  w.writeAnswer = { deny: 'no' }
  expect(await writes(PIECE_PLAN, LABELLED)).toBe('')
})

test('check: what a shell writes is told as what a Write does, in each file of the piece, after an error too, and once (C3.47)', async ($, on) => {
  const ANSWERED = STUDIO(PLAN_TEXT).replace('**Approved:** 2026-12-17', '**Approved:** 2026-12-17\n**Lands by:** keep')
  const LIST = `${WORK}/${PIECE}/deferred.md`
  const w = await runSession($, on, { shellAnswer: DONE, files: { [PIECE_PLAN]: ANSWERED, [LIST]: '# Deferred\n\n### 1. An old one\n' } })
  const shells = async (path: string, text: string, over: Record<string, unknown> = {}) => ((await edits($, w, path, text, { tool: 'Bash', command: `cat > ${path} <<'EOF'`, timeout: 1000, ...over })).context ?? []).join('\n')
  const LABELLED = ANSWERED.replace('**Asked:**', '**Asked**:')
  const said = await shells(PIECE_PLAN, LABELLED)
  expect(said).toContain(`dforge: the cockpit does not read these lines of ${PIECE_PLAN} as they stand.`)
  expect(said).toContain('- line 3: a label in another form: write "**Asked:**" at the start of the line')
  // What it left as it was is not looked at.
  expect(said).not.toContain('deferred.md')
  // Told once, whichever tool the next change comes by; a command that only names the file changes nothing.
  expect(await shells(PIECE_PLAN, `${LABELLED}\n- one more line\n`, { tool: 'PowerShell', command: `Add-Content docs\\dforge\\work\\${PIECE}\\plan.md $line` })).toBe('')
  expect(((await edits($, w, PIECE_PLAN, LABELLED, { tool: 'Write', file_path: `/repo/${PIECE_PLAN}`, content: LABELLED })).context ?? []).length).toBe(0)
  w.onRun = () => {}
  expect((await shell($, { command: `cat ${PIECE_PLAN}`, timeout: 1000 })).context ?? []).toEqual([])
  // A mark in another form counts as none: a run would build the phase again (D3.12).
  expect(await shells(PIECE_PLAN, ANSWERED.replace(' (done)', ' (Done)'), { tool: 'PowerShell', command: `$plan -replace '\\(done\\)', '(Done)' | Set-Content ${PIECE_PLAN}` })).toContain('phase 1 counts as not begun')
  // From the piece's folder, by the name alone, and by a command that ends in an error.
  const faulty = FINISHED_REPORT.replace(/\| 6 \|.*\n/, '')
  w.shellAnswer = { ...DONE, isError: true }
  expect(await shells(PIECE_REPORT, faulty, { command: "cat > verify.md <<'EOF'" })).toContain('No row for ask 6')
  w.shellAnswer = DONE
  expect(await shells(LIST, '# Deferred\n\n### 3. Delete them\n', { command: "cat >> deferred.md <<'EOF'" })).toContain('- line 3: an item that is not read: write "## 3. <what>"')
  // An agent's own files are its caller's to look at, as before.
  expect(await shells(PIECE_REPORT, faulty.replace('| 5 |', '| 55 |'), { agentId: 'a' })).toBe('')
})

test('check: a file is told of once, however its path is spelled (C3.47)', async ($, on) => {
  const w = await runSession($, on, { shellAnswer: DONE, files: { [PIECE_PLAN]: STUDIO(PLAN_TEXT) }, sessionRoot: 'D:/repo', detect: SPELLED })
  const LABELLED = STUDIO(PLAN_TEXT).replace('**Asked:**', '**Asked**:')
  const said = async (call: Record<string, unknown>) => ((await edits($, w, PIECE_PLAN, LABELLED, call)).context ?? []).length
  expect(await said({ tool: 'Write', file_path: `d:\\repo\\${PIECE_PLAN.replaceAll('/', '\\')}`, content: LABELLED })).toBe(1)
  expect(await said({ tool: 'Bash', command: `cat > ${PIECE_PLAN} <<'EOF'`, timeout: 1000 })).toBe(0)
})

test('check: what a shell writes into a folder that it made is told too (C3.47)', async ($, on) => {
  const design = `${WORK}/2026-12-20-2353-bag-discount/design.md`
  const w = await runSession($, on, { shellAnswer: DONE, files: {} })
  const called: any = await edits($, w, design, '# Discount\n', { tool: 'Bash', command: `d=${WORK}/$(date +%Y-%m-%d-%H%M)-bag-discount; mkdir -p "$d" && cat > "$d/design.md" <<'EOF'`, timeout: 1000 })
  expect((called.context ?? []).join('\n')).toContain('No "**Status:**" line')
})

test('leftover: a report that a shell wrote ends its turn as a report too, with what it leaves running (C3.47)', async ($, on) => {
  const w = await closedSession($, on, { shellAnswer: DONE })
  await mainStep($)
  await edits($, w, PIECE_REPORT, FINISHED_REPORT, { tool: 'Bash', command: `cat > ${PIECE_REPORT} <<'EOF'`, timeout: 1000 })
  await starts($, w, GATE)
  const [list] = await heldTurn($, w, [GATE], VERIFIED(PLAN_NEXT), 'Nothing has to run on.')
  expect([list === undefined, w.killed]).toEqual([false, ['b1']])
})

test('path: a whole path keeps its folder: another checkout\'s plan is refused with that folder\'s name, and this one\'s starts', async ($, on) => {
  const w = await runSession($, on)
  for (const [path, folder] of [[`/work/other/${D1}`, '/work/other'], [`${WORKTREE}/${D1}`, WORKTREE], [`\\work\\other\\${D1.replaceAll('/', '\\')}`, '/work/other']]) {
    expect(bare(await answered($, `run ${path}`))).toBe(`Auto run not started: ${path!.replaceAll('\\', '/')} belongs to ${folder}: start it there.`)
  }
  await w.clock.advance(SETTLE)
  expect([w.clears, runsOf(w)]).toEqual([0, {}])
  expect(await answered($, `run /repo/${D1}`)).toBe(`Auto run starting: ${D1}.`)
  await w.clock.advance(SETTLE)
  expect([w.clears, record(w)?.plan]).toEqual([1, D1])
})

test('path: a folder that really is this checkout, by a link, is this one', async ($, on) => {
  const w = await runSession($, on, { real: { '/link': '/repo' } })
  w.dirs.add('/link')
  expect(await answered($, `run /link/${D1}`)).toBe(`Auto run starting: ${D1}.`)
})

test("path: a start dialog that names another checkout's plan goes back, and a pick in it starts nothing here", async ($, on) => {
  const w = await runSession($, on)
  const path = `/work/other/${D1}`
  const why = `${path} belongs to /work/other: start it there.`
  for (const _ of [1, 2]) expect(isSentBack(await picks($, w, 'Auto run', {}, 'Build', `How should ${path} be built?`), `Auto run cannot start: ${why}`)).toBe(true)
  const third = await picks($, w, 'Auto run', {}, 'Build', `How should ${path} be built?`)
  expect([third.deny, third.context?.length]).toEqual([undefined, 1])
  await turn($, w, 'It belongs elsewhere.')
  expect([w.clears, runsOf(w), w.logs]).toEqual([0, {}, [`Auto run not started: ${why}`]])
  // This checkout's own, by its whole path, is the plan here.
  const own = await picks($, w, 'Auto run', {}, 'Build', `How should /repo/${D1} be built?`)
  expect([own.deny, own.context]).toEqual([undefined, [PICKED_AUTO]])
})

for (const [what, why, leaves] of [
  ['Stop', 'you stopped it', ($: any) => answered($, 'stop')],
  ['/clear', 'its conversation was left', ($: any) => $.command.run({ command: 'clear' })],
  ['/resume', 'its conversation was left', ($: any, w: World) => $.session.end({ reason: 'resume', sessionId: w.sessionId, resume: { id: w.sessionId } })],
] as [string, string, ($: any, w: World) => Promise<unknown>][]) {
  test(`finding: ${what} drops a start that waits for plan mode`, async ($, on) => {
    const w = await runSession($, on)
    w.mode = 'plan'
    await picks($, w, 'Auto run')
    await turn($, w, 'The cockpit starts it once plan mode is off.')
    expect(w.line).toBe('dforge auto run starts once plan mode is off · type to cancel')
    const said = await leaves($, w)
    if (what === 'Stop') expect(said).toBe('Auto run stopped.')
    expect([w.line, w.logs.at(-1)]).toEqual([undefined, DROPPED(why)])
    const { clears } = w
    w.mode = 'default'
    await w.clock.advance(MINUTE)
    expect([w.clears, record(w), prompts(w)]).toEqual([clears, null, []])
  })
}

test('finding: Stop drops a start that waits for plan mode, and leaves the stopped run beside it; a Dismiss of that run leaves the start', async ($, on) => {
  const w = await oldRunSession($, on)
  w.mode = 'plan'
  const waits = async () => {
    await picks($, w, 'Auto run')
    await turn($, w, 'The cockpit starts it once plan mode is off.')
  }
  await waits()
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect([runsOf(w), w.logs.at(-1)]).toEqual([{ '/repo': OLD_RUN }, DROPPED('you stopped it')])
  await waits()
  // The plan shown is the one changed last.
  put(w, SECOND, OTHER('Other plan'), NOW + DAY)
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(1000)
  await pane.press({ key: 'run-dismiss' })
  await w.clock.advance(0)
  expect([runsOf(w), w.line]).toEqual([{}, 'dforge auto run starts once plan mode is off · type to cancel'])
  w.mode = 'default'
  await w.clock.advance(5000 + SETTLE)
  expect([w.clears, record(w)?.plan, record(w)?.state]).toEqual([1, D1, 'running'])
})

test("finding: an answer to Go on is for the run that was asked about, not for another one in the record's place", async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: UNMARKED, [SECOND]: OTHER('Other plan') } })
  const asking = { ...DEAD, state: 'stopped', kind: 'owner', leftFiles: [] }
  const others = [
    { ...asking, plan: SECOND },
    { ...asking, sessions: [{ id: 'g0' }, { id: 'gone' }] },
    { ...asking, owner: 'else', sessions: [{ id: 'else' }] },
  ]
  for (const other of others) {
    setRuns(w, { '/repo': asking })
    const pane = await asked($, w)
    setRuns(w, { '/repo': other })
    await pane.press({ key: 'run-fresh' })
    await w.clock.advance(SETTLE)
    expect([w.logs.at(-1), w.clears, record(w)]).toEqual(['Auto run not started: the run is no longer the one you were asked about. Ask again.', 0, other])
    await pane.unmount()
  }
})

for (const [why, ends] of [
  ['its plan is closed', w => put(w, D1, CLOSED(PLAN_TEXT, '2026-12-15 — given up'))],
  ['it has its report', w => put(w, REPORT, REPORT_TEXT)],
] as [string, (w: World) => void][]) {
  test(`finding: Go on starts no session once the plan is over: ${why}`, async ($, on) => {
    const w = await started($, on)
    fullAt(w, 'five_hour', 4 * MINUTE)
    await turn($, w, '', 'error')
    expect([record(w).state, record(w).auto]).toEqual(['stopped', true])
    ends(w)
    // The pane is closed: the cockpit's own Go on, at the limit's reset, is the first to look.
    await passes(w, 6 * MINUTE)
    expect([w.clears, prompts(w).length, record(w), w.line, w.logs]).toEqual([1, 1, null, undefined, [`the auto run of "${CSV}" is over: ${why}.`]])
  })
}

test('finding: Go on starts no session once the plan is gone, pressed, asked for or by itself', async ($, on) => {
  const w = await runSession($, on)
  const stopped = { ...DEAD, state: 'stopped', kind: 'owner', leftFiles: [] }
  setRuns(w, { '/repo': stopped })
  const pane = await asked($, w)
  delete w.files[`/repo/${D1}`]
  await pane.press({ key: 'run-fresh' })
  await passes(w, SETTLE)
  expect([w.clears, w.logs.at(-1), record(w)]).toEqual([0, `Auto run not started: ${D1} cannot be read.`, stopped])
  expect(await answered($, 'run')).toBe(`Auto run not started: ${D1} cannot be read.`)

  // The cockpit's own Go on at a limit's reset says it once, and leaves a plain stop.
  put(w, D1, UNMARKED)
  setRuns(w, {})
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  fullAt(w, 'five_hour', 4 * MINUTE)
  await turn($, w, '', 'error')
  expect(record(w).auto).toBe(true)
  delete w.files[`/repo/${D1}`]
  await passes(w, 6 * MINUTE)
  expect([w.clears, record(w).state, record(w).auto, w.logs.at(-1)]).toEqual([1, 'stopped', undefined, `the auto run did not go on by itself: ${D1} cannot be read.`])
})

test('finding: your Stop, pressed elsewhere while the conversation is cleared for a Go on, is not overwritten by the older stop', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: UNMARKED, [SECOND]: OTHER('Other plan') }, status: changed('src/half.ts') })
  const before = { ...DEAD, state: 'stopped', kind: 'session', reason: 'it needs the key', leftFiles: ['src/half.ts'], then: SECOND }
  // What Stop in another terminal makes of the record: that session cannot tell whether a turn runs here.
  const stopsElsewhere = () => {
    const { reason, then, ...live } = record(w)
    setRuns(w, { '/repo': { ...live, state: 'stopped', kind: 'owner', isTurnOn: true, stampedAt: w.clock.now() } })
  }
  for (const failClears of [0, 2]) {
    setRuns(w, { '/repo': before })
    w.failClears = failClears
    const pane = await asked($, w)
    if (failClears === 0) w.onClear = async () => stopsElsewhere()
    await pane.press({ key: 'run-fresh' })
    await w.clock.advance(SETTLE)
    // Between the two tries of a clear that is refused.
    if (failClears > 0) stopsElsewhere()
    await w.clock.advance(5000)
    const kept = record(w)
    expect([failClears, kept.state, kept.kind, kept.reason, kept.then, kept.isTurnOn, kept.leftFiles, kept.sessions]).toEqual([failClears, 'stopped', 'owner', undefined, undefined, undefined, ['src/half.ts'], before.sessions])
    expect(prompts(w)).toEqual([])
    await pane.unmount()
  }
})

test('finding: a plan kept to follow a run goes on with its own run set aside', async ($, on) => {
  const w = await oldRunSession($, on)
  const mine = { ...OLD_RUN, plan: D1, leftFiles: [], sessions: [{ id: 'm1', startedAt: 1 }] }
  setRuns(w, { '/repo': OLD_RUN, [`/repo#aside:${D1}`]: mine })
  w.cockpitSays = 'Go on with it first'
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  expect([record(w)?.plan, record(w)?.then]).toEqual([SECOND, D1])
  // Half built: a first run would be refused for it, its own goes on.
  put(w, D1, UNMARKED.replace('Streaming writer', 'Streaming writer (building from 1a2b3c4)'))
  put(w, OTHER_REPORT, REPORT_TEXT.replace(D1, SECOND))
  await settles($, w, 'Verified.')
  expect([w.clears, Object.keys(runsOf(w)), record(w)?.plan, record(w)?.state, record(w)?.sessions.map((one: any) => one.id)]).toEqual([2, ['/repo'], D1, 'running', ['m1', 'n2']])
})

test('finding: a stopped run picked here drops no live run that this session holds in another checkout', async ($, on) => {
  const w = await startedThere($, on)
  const live = recordAt(w, WORKTREE)
  stands(w, '/repo')
  put(w, SECOND, OTHER('Other plan'))
  const on1 = 'Auto run not started: The auto run is on: session 1 of 3.'
  for (const runs of [{ '/repo': OLD_RUN }, { [ASIDE]: OLD_RUN }]) {
    setRuns(w, { [WORKTREE]: live, ...runs })
    await picks($, w, 'Auto run', {}, 'Build', `How should ${SECOND} be built?`)
    await says($, w, 'idle')
    await turnEnd($, { ...TURN, answer: '', reason: 'answer' })
    await w.clock.advance(0)
    expect([w.clears, runsOf(w)]).toEqual([1, { [WORKTREE]: runsOf(w)[WORKTREE], ...runs }])
    await w.clock.advance(SETTLE)
    expect([w.clears, w.logs.at(-1), recordAt(w, WORKTREE)?.owner, Object.keys(runsOf(w))]).toEqual([1, on1, live.owner, [WORKTREE, ...Object.keys(runs)]])
  }
})

test('finding: a second Stop, or a Dismiss, leaves a run whose last turn still writes in another session', async ($, on) => {
  const w = await runSession($, on)
  const stopsIt = async () => {
    setRuns(w, { '/repo': { ...DEAD, owner: 'else', stampedAt: w.clock.now(), state: 'running', kind: undefined, sessions: [{ id: 'else' }] } })
    expect(await answered($, 'stop')).toBe('Auto run stopped.')
    expect([record(w).state, record(w).isTurnOn]).toEqual(['stopped', true])
  }
  await stopsIt()
  expect([await answered($, 'stop'), record(w)?.state]).toEqual([STILL_ON, 'stopped'])
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(1000)
  await pane.press({ key: 'run-dismiss' })
  await w.clock.advance(0)
  expect([w.logs.at(-1), record(w)?.state]).toEqual([STILL_ON, 'stopped'])
  // Its session says that the turn is over.
  const { isTurnOn: _, ...over } = record(w)
  setRuns(w, { '/repo': over })
  expect([await answered($, 'stop'), record(w)]).toEqual(['Auto run dismissed.', null])
  // One that is dead says nothing: three minutes after its last word the run can go.
  await stopsIt()
  await w.clock.advance(3 * MINUTE)
  expect(await answered($, 'stop')).toBe(STILL_ON)
  await w.clock.advance(1000)
  expect([await answered($, 'stop'), record(w)]).toEqual(['Auto run dismissed.', null])
})

test('finding: go on, typed where a run waits for you, takes the run on', async ($, on) => {
  const w = await started($, on)
  for (const words of ['go on', 'Go on, please.']) {
    await ownerTypes($, 'How far are you?')
    await turn($, w, 'Half way.')
    expect([record(w).state, record(w).waitingFor]).toEqual(['waiting', 'you'])
    const { length } = w.prompts
    await ownerTypes($, words)
    await turn($, w, 'The writer is built.')
    expect([record(w).state, record(w).waitingFor, prompts(w).slice(length)]).toEqual(['running', undefined, [NUDGE]])
  }
})

test("finding: a list of a stopped session's files that came too late for the stop is kept when it comes", async ($, on) => {
  const w = await started($, on)
  let comes = (_: unknown) => {}
  w.status = new Promise(resolve => (comes = resolve))
  const stopping = answered($, 'stop')
  await w.clock.advance(5000)
  expect([await stopping, record(w).state, record(w).leftFiles]).toEqual(['Auto run stopped.', 'stopped', undefined])
  await w.clock.advance(2 * MINUTE)
  expect(record(w).leftFiles).toBe(undefined)
  comes(changed('src/half.ts'))
  await w.clock.advance(MINUTE)
  expect(record(w).leftFiles).toEqual(['src/half.ts'])
})

test("finding: that list is no more the session's once another turn has begun in it: whose the files are is asked", async ($, on) => {
  const w = await started($, on)
  let comes = (_: unknown) => {}
  w.status = new Promise(resolve => (comes = resolve))
  const stopping = answered($, 'stop')
  await w.clock.advance(5000)
  await stopping
  await ownerTypes($, 'Rename it.')
  await says($, w, 'busy')
  await mainStep($)
  comes(changed('src/half.ts'))
  w.status = changed('src/half.ts', 'src/renamed.ts')
  await turnEnd($, { ...TURN, answer: 'Renamed.' })
  await says($, w, 'idle')
  await w.clock.advance(2 * MINUTE)
  expect([record(w).state, record(w).leftFiles]).toEqual(['stopped', undefined])
})

test('finding: Stop and Dismiss say that nothing was done when the run moved since it was drawn', async ($, on) => {
  const w = await started($, on)
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(1000)
  const live = record(w)
  for (const [state, why] of [['stopped', 'it has stopped already'], ['finished', 'it has finished']] as const) {
    const over = { ...live, state, ...(state === 'stopped' ? { kind: 'session', reason: 'it needs the key', leftFiles: [] } : {}) }
    setRuns(w, { '/repo': over })
    await pane.press({ key: 'run-stop' })
    await w.clock.advance(0)
    expect([w.logs.at(-1), record(w)]).toEqual([`Not stopped: ${why}.`, over])
    setRuns(w, { '/repo': live })
    await w.clock.advance(1000)
  }
  setRuns(w, { '/repo': { ...live, state: 'stopped', kind: 'session', reason: 'it needs the key', leftFiles: [] } })
  await w.clock.advance(1000)
  setRuns(w, { '/repo': live })
  await pane.press({ key: 'run-dismiss' })
  await w.clock.advance(0)
  expect([w.logs.at(-1), record(w).state]).toEqual(['Not dismissed: the auto run is on.', 'running'])
})

test('finding: Stop holds a fresh session that a full context is about to get, and keeps the run', async ($, on) => {
  const w = await started($, on)
  // What you type keeps the cockpit from going on by itself.
  w.draft = 'wait'
  w.stopReason = 'model_context_window_exceeded'
  await turn($, w, 'Half of it.')
  expect([record(w).state, record(w).kind, record(w).auto]).toEqual(['stopped', 'context', true])
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  w.draft = ''
  await w.clock.advance(2 * MINUTE)
  expect([record(w)?.state, record(w)?.kind, record(w)?.auto, w.clears]).toEqual(['stopped', 'owner', undefined, 1])
})

test('finding: run <plan> starts nothing outside the terminal, with the run of that plan stopped or set aside too', async ($, on) => {
  const w = world(on, { files: { [D1]: UNMARKED }, status: CLEAN })
  setOptions(w, { openAtStart: 'never' })
  w.engine = $
  await sessionStart($, { ...START, surface: 'desktop' })
  const stopped = { ...DEAD, state: 'stopped', kind: 'owner', leftFiles: [] }
  for (const runs of [{ '/repo': stopped }, { [`/repo#aside:${D1}`]: stopped }]) {
    setRuns(w, runs)
    expect(await answered($, `run ${D1}`)).toBe('Auto run not started: Only in the terminal.')
    await w.clock.advance(SETTLE)
    expect([w.clears, runsOf(w)]).toEqual([0, runs])
  }
})

test('finding: the line under the prompt says the stop at once, whatever was still being read for the line before', async ($, on) => {
  const w = await started($, on)
  let reads = () => {}
  const gate = new Promise<void>(resolve => (reads = resolve))
  // The plan has changed, so the line of the run that goes on waits for it to be read.
  put(w, D1, UNMARKED, NOW + DAY)
  w.holdRead = path => (path.endsWith(D1) ? gate : undefined)
  await says($, w, 'waiting', 'input needed')
  await says($, w, 'busy')
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect(w.line).toBe('dforge auto run stopped by you')
  reads()
  w.holdRead = null
  await w.clock.advance(1000)
  expect(w.line).toBe('dforge auto run stopped by you')
})

test('finding: after a Resume from the list Plans shows the plan that goes on', async ($, on) => {
  const { w, pane } = await panedWith($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [PIECE_PLAN]: { text: STUDIO(PLAN_TEXT), mtimeMs: NOW - 90_000 }, [PIECE_NOTE]: { text: NOTE_TEXT, mtimeMs: NOW - 2 * HOUR } } })
  const first = async () => (await rowText(pane, 'plans'))[0]
  for (const at of [CSV, 'Studio roadmap', CSV]) {
    await pane.press({ key: 'plan-next' })
    expect(await first()).toBe(at)
  }
  await pane.press({ key: 'handoffs' })
  await pane.press({ key: `resume-${PIECE_NOTE}` })
  await w.clock.advance(SETTLE)
  expect([w.clears, await first()]).toEqual([1, 'Studio roadmap'])
  // Kept for the checkout, as a plan that you pick is.
  expect(pickedOf(w)).toEqual({ '/repo': PIECE_PLAN })
})

test('judge: the files stay while one reads, in the whole checkout but for evidence/', async ($, on) => {
  const w = await closedSession($, on)
  expect(await changes($, `/repo/${D1}`)).toBe(undefined)
  await judges($, w)
  await passes(w, 1000)
  for (const path of [`/repo/${D1}`, '/repo/src/a.ts', 'src/a.ts', '/repo/evidence/a.md', '/repo/docs/dforge/work/x/evidence/../plan.md']) expect([path, await changes($, path)]).toEqual([path, READS])
  expect(await changes($, '/repo/src/a.ts', { tool: 'Write', content: 'x' })).toBe(READS)
  expect(await changes($, '/repo/src/a.ipynb', { tool: 'NotebookEdit' })).toBe(READS)
  // These it does not read, and another agent's work is its own.
  for (const path of ['/repo/docs/dforge/work/x/evidence/panel.md', '/repo/docs/dforge/work/x/evidence/drive/a.mjs', '/tmp/notes.md', '/repository/a.ts']) expect([path, await changes($, path)]).toEqual([path, undefined])
  expect(await changes($, '/repo/src/a.ts', { agentId: 'b' })).toBe(undefined)
})

test('judge: the files stay until the last one has answered; another agent holds nothing', async ($, on) => {
  const w = await closedSession($, on)
  await spawns($, w, 'a', 'Build phase 3', 'general-purpose')
  await judges($, w, 'n', 'judge-fable')
  await passes(w, 1000)
  expect(await changes($, '/repo/a.ts')).toBe(undefined)
  await judges($, w, 'j')
  await judges($, w, 'k', 'dforge:judge-opus')
  await passes(w, 1000)
  expect(await changes($, '/repo/a.ts')).toBe(READS)
  await ends($, w, 'j')
  expect(await changes($, '/repo/a.ts')).toBe(READS.replace('fable', 'opus'))
  await ends($, w, 'k', 'aborted')
  expect(await changes($, '/repo/a.ts')).toBe(undefined)
  // Asked again, it reads again.
  await spawns($, w, 'j', 'Review the plan', 'dforge:judge-fable', { resume: { agentId: 'j' } })
  expect(await changes($, '/repo/a.ts')).toBe(READS)
})

test('judge: the files stay no longer than it lives, whatever was heard of its end', async ($, on) => {
  const w = await closedSession($, on)
  await judges($, w)
  await passes(w, 1000)
  expect(await changes($, '/repo/a.ts')).toBe(READS)
  w.agents = []
  expect(await changes($, '/repo/a.ts')).toBe(undefined)
})

test('judge: the files stay for 45 minutes at most', LONG, async ($, on) => {
  const w = await closedSession($, on)
  await judges($, w)
  await passes(w, 45 * MINUTE - 1000)
  expect(await changes($, '/repo/a.ts')).toBe(READS)
  await passes(w, 1000)
  expect(await changes($, '/repo/a.ts')).toBe(undefined)
})

test("judge: its command in the background, or for more than two minutes, is refused; another agent's is not", async ($, on) => {
  const w = await closedSession($, on, { shellAnswer: DONE })
  await judges($, w)
  await spawns($, w, 'a', 'Build phase 3', 'general-purpose')
  for (const tool of ['Bash', 'PowerShell']) {
    expect((await shell($, { tool, agentId: 'j', command: 'sleep 300', run_in_background: true, timeout: undefined })).deny).toBe(JUDGE_LIMIT)
    expect((await shell($, { tool, agentId: 'j', timeout: 120_001 })).deny).toBe(JUDGE_LIMIT)
  }
  expect(w.ran).toEqual([])
  await shell($, { agentId: 'j', timeout: 120_000 })
  await shell($, { agentId: 'j', timeout: undefined })
  await shell($, { agentId: 'a' })
  await shell($, { agentId: 'a', run_in_background: true })
  expect(w.ran.map(one => one.timeout)).toEqual([120_000, undefined, 600_000, 600_000])
})

test("judge: a command that names no limit is refused where the host's own is longer", async ($, on) => {
  const w = await closedSession($, on, { shellAnswer: DONE, env: { HOME, CLAUDE_CONFIG_DIR: '', BASH_DEFAULT_TIMEOUT_MS: '600000' } })
  await judges($, w)
  expect((await shell($, { agentId: 'j', timeout: undefined })).deny).toBe(JUDGE_LIMIT)
  expect((await shell($, { agentId: 'j', timeout: 60_000 })).deny).toBe(undefined)
})

test("judge: a command that reaches its limit is stopped at once and it is told; another agent's goes on", async ($, on) => {
  const w = await closedSession($, on, { shellAnswer: { result: { backgroundTaskId: 'b7' } } })
  await judges($, w)
  await spawns($, w, 'a', 'Build phase 3', 'general-purpose')
  // What a hook here adds is in no `$.tool.call` of the kit's, so the run itself is asked.
  const told = async (over: Record<string, unknown>) => ((await $.tool.run({ tool: 'Bash', tool_use_id: `c${(set_stepNo(stepNo + 1))}`, command: 'find / -name x', timeout: 60_000, ...over })) as any).context ?? []
  expect([await told({ agentId: 'j' }), w.killed]).toEqual([[JUDGE_STOPPED], ['b7']])
  expect([await told({ agentId: 'j', tool: 'PowerShell' }), w.killed]).toEqual([[JUDGE_STOPPED], ['b7', 'b7']])
  expect([await told({ agentId: 'a' }), await told({}), w.killed.length]).toEqual([[], [], 2])
  // It ended by itself meanwhile: its own word of that comes.
  w.failKill = true
  expect(await told({ agentId: 'j' })).toEqual([])
})

test('leftover: at a hand-off of the run the command named runs on, the other is stopped and said, and the next session begins within a minute', async ($, on) => {
  const w = await started($, on)
  const [list, again] = await heldRunTurn($, w, [GATE, DEV], READY, 'Stays: b1 — it waits for CI')
  expect([list?.startsWith(listOf('b1 · Run the gate', 'b2 · Serve the app')), again]).toEqual([true, undefined])
  expect([w.killed, w.logs.filter(one => /running/.test(one))]).toEqual([['b2'], ['stopped what was left running: Serve the app', 'left running: Run the gate (it waits for CI)']])
  expect([w.clears, prompts(w).at(-1), record(w).state]).toEqual([2, NEXT_PROMPT, 'running'])
})

test('leftover: a command of another session, or that no call was heard for, is neither listed nor stopped', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  builds(w)
  expect(await heldTurn($, w, [GATE], READY, '')).toEqual([undefined])
  expect([w.killed, w.clears]).toEqual([[], 1])
  await says($, w, 'busy')
  await mainStep($)
  await starts($, w, DEV)
  const [list] = await heldTurn($, w, [GATE, DEV], READY, 'Nothing has to run on.')
  expect([list?.startsWith(listOf('b2 · Serve the app')), w.killed]).toEqual([true, ['b2']])
})

test('leftover: the list comes once a turn, and not for one that ends with neither a hand-off, a stop nor a report', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await starts($, w, GATE)
  expect(await heldTurn($, w, [GATE], 'The gate runs.', '')).toEqual([undefined])
  await says($, w, 'busy')
  await mainStep($)
  builds(w)
  const [list, again] = await heldTurn($, w, [GATE], READY, READY)
  expect([list === undefined, again, w.killed, w.clears]).toEqual([false, undefined, ['b1'], 2])
})

test('leftover: what the hand-off itself names runs on with no list', async ($, on) => {
  const w = await started($, on)
  expect(await heldRunTurn($, w, [GATE], READY.replace('\n\n', '\n\nStays: b1 — it waits for CI\n\n'), '')).toEqual([undefined])
  expect([w.killed, w.logs.filter(one => /running/.test(one)), w.clears]).toEqual([[], ['left running: Run the gate (it waits for CI)'], 2])
})

test('leftover: what the hand-off names and what the second answer names both run on, the rest is stopped', async ($, on) => {
  const w = await started($, on)
  const third = described('b3', 'Render it', 'node render.mjs')
  const [list] = await heldRunTurn($, w, [GATE, DEV, third], READY.replace('\n\n', '\n\nStays: b1 — it waits for CI\nStays: the old one — x\n\n'), 'Stays: b3 — it takes hours')
  expect([list?.startsWith(listOf('b2 · Serve the app', 'b3 · Render it')), w.killed]).toEqual([true, ['b2']])
})

test('leftover: a second answer without the last line still hands off, with its row and its button in an attended session', async ($, on) => {
  const w = await handsOff($, on)
  await writesNote($, w)
  await starts($, w, GATE)
  await heldTurn($, w, [GATE], `Handed off.\n\n\`${ROW}\``, 'The gate is not needed any more.')
  expect([w.killed, w.said(), w.logs]).toEqual([['b1'], [GO_ON_LINE], ['stopped what was left running: Run the gate']])
})

test('leftover: a stop stays a stop, also with the prompt under it and a second answer with the prompt alone', async ($, on) => {
  const w = await started($, on)
  await heldRunTurn($, w, [GATE], `${STOPPED_LINE}\n\`Continue from ${NOTE}: phase 3.\``, `\`Continue from ${NOTE}: phase 3.\``)
  expect([record(w).state, record(w).kind, record(w).reason, w.clears, w.killed]).toEqual(['stopped', 'session', "the key is the owner's.", 1, ['b1']])
})

test('leftover: a stop line in the second answer wins over a hand-off in the first', async ($, on) => {
  const w = await started($, on)
  await heldRunTurn($, w, [GATE], READY, STOPPED_LINE)
  expect([record(w).state, record(w).kind, w.clears]).toEqual(['stopped', 'session', 1])
})

test('leftover: after a report the next-step button and the open question are there', LONG, async ($, on) => {
  const w = await working($, on, { shellAnswer: DONE, mode: 'auto' })
  await mainStep($)
  await reports($, w)
  await starts($, w, GATE)
  const [list] = await heldTurn($, w, [GATE], VERIFIED(PLAN_NEXT, ' Shall I land it?'), 'Nothing has to run on.')
  expect([list === undefined, w.killed]).toEqual([false, ['b1']])
  // The question still stands: the owner is away, so the session hands off.
  w.expiresAt = w.clock.now() + 15 * MINUTE
  await w.clock.advance(16 * MINUTE)
  expect(prompts(w).filter(one => one.startsWith('dforge: the owner has not answered')).length).toBe(1)
  const pane = await paneOf($)
  await answered($, '')
  await w.clock.advance(1000)
  expect((await rowText(pane, 'plans')).join('\n')).toContain(PLAN_NEXT.slice(0, 20))
})

test('leftover: a report is asked about in the turn that wrote it, and not in the next', async ($, on) => {
  const w = await closedSession($, on, { shellAnswer: DONE })
  await mainStep($)
  await reports($, w)
  expect(await heldTurn($, w, [], VERIFIED(PLAN_NEXT), '')).toEqual([undefined])
  await ownerTypes($, 'Start the server.')
  await mainStep($)
  await starts($, w, DEV)
  expect(await heldTurn($, w, [DEV], 'It runs.', '')).toEqual([undefined])
  expect(w.killed).toEqual([])
})

test('leftover: a Stays line that matches nothing stops nothing, says so, and the run goes on', async ($, on) => {
  const w = await started($, on)
  await heldRunTurn($, w, [GATE, DEV], READY, 'Stays: vite — you use it')
  expect([w.killed, w.logs.filter(one => /running|stopped/.test(one)), w.clears]).toEqual([[], ['nothing was stopped: "Stays: vite" names nothing on the list', 'left running: Run the gate, Serve the app'], 2])
})

test('leftover: a kept command is like a watch: it blocks no Resume, holds no row, wakes nobody and only watches in Shells', LONG, async ($, on) => {
  const w = await handsOff($, on, { ttl: '1h', life: 60 })
  const pane = await paneOf($)
  await answered($, '')
  await writesNote($, w)
  await starts($, w, GATE)
  await heldTurn($, w, [GATE], `Handed off: ${NOTE}.\n\n\`Continue from /repo/${NOTE}\``, 'Stays: b1 — it waits for CI')
  expect([w.said().length, await headline(pane, 'shells'), await shellText(pane)]).toEqual([1, 'only watching', ['👀 Run the gate']])
  await passes(w, 55 * MINUTE)
  expect(wakeUps(w)).toEqual([])
  expect(await answered($, 'resume')).toStartWith('Clearing, then: ')
})

test('leftover: a kept command is not listed at the next hand-off of the run, while one the run left unheard of is', async ($, on) => {
  const w = await started($, on)
  await heldRunTurn($, w, [GATE], READY, 'Stays: b1 — it waits for CI')
  expect(w.clears).toBe(2)
  // The next session's turn starts a command and fails; the one after it hands off.
  await says($, w, 'busy')
  await mainStep($)
  await starts($, w, DEV)
  w.files[`/repo/${D1}`] = { text: BUILT(PLAN_TEXT), mtimeMs: NOW + 9999 }
  w.files[`/repo/${NOTE}`] = { text: wholeNote(w), mtimeMs: NOW + 40 * 86_400_000 }
  const [list] = await heldTurn($, w, [GATE, DEV], READY, 'Nothing has to run on.')
  expect([list?.startsWith(listOf('b2 · Serve the app')), w.killed, w.clears]).toEqual([true, ['b2'], 3])
})

test('leftover: a command that an earlier session of the run left is still the run\'s; one from before a clear of yours is not', async ($, on) => {
  const w = await started($, on)
  // A session whose window is full hands nothing off: its turn is not asked, and a fresh one goes on.
  await says($, w, 'busy')
  w.stopReason = 'model_context_window_exceeded'
  await mainStep($)
  await starts($, w, GATE)
  await turnEnd($, { ...TURN, answer: '', reason: 'error' })
  await says($, w, 'idle')
  w.stopReason = null
  await w.clock.advance(10_000)
  expect(w.clears).toBe(2)
  await says($, w, 'busy')
  await mainStep($)
  expect(await stopsWith($, [GATE], READY)).toContain('\n- b1 · Run the gate · 10s\n')
  await turnEnd($, { ...TURN, answer: '', reason: 'aborted', isAborted: true })
  w.sessionId = 'mine'
  await $.session.end({ reason: 'clear', sessionId: 'n2', resume: { id: 'n2' } } as any)
  await mainStep($)
  expect(await stopsWith($, [GATE], READY)).toBe(undefined)
})

test('leftover: an agent\'s command that is stopped wakes a turn, and the hand-off stands through it', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await agentLeaves($, w)
  builds(w)
  await heldTurn($, w, [GATE], READY, 'Nothing has to run on.')
  expect([w.killed, w.clears]).toEqual([['b1'], 1])
  await wokenTurn($, w, 'The agent says that its command was stopped.')
  expect([w.clears, prompts(w).at(-1), w.prompts.length]).toEqual([2, NEXT_PROMPT, 2])
})

test('leftover: with no turn woken by it the run goes on by itself within a minute', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await agentLeaves($, w)
  builds(w)
  await heldTurn($, w, [GATE], READY, 'Nothing has to run on.')
  await w.clock.advance(MINUTE)
  expect([w.clears, prompts(w).at(-1)]).toEqual([2, NEXT_PROMPT])
})

test('leftover: a stop stands through a woken turn, and a stop line in that turn wins over a hand-off', async ($, on) => {
  const w = await started($, on)
  for (const [first, woken, reason] of [[STOPPED_LINE, 'The agent has ended.', "the key is the owner's."], [READY, 'Auto run stopped: the agent broke it.', 'the agent broke it.']] as const) {
    await says($, w, 'busy')
    await mainStep($)
    await agentLeaves($, w)
    builds(w)
    await heldTurn($, w, [GATE], first, 'Nothing has to run on.')
    await wokenTurn($, w, woken)
    expect([record(w).state, record(w).reason, w.clears]).toEqual(['stopped', reason, 1])
    if (first !== STOPPED_LINE) continue
    // Gone on with here, the session's next ending is its own.
    const pane = await asked($, w)
    await pane.press({ key: 'run-here' })
    await w.clock.advance(SETTLE)
    expect(record(w).state).toBe('running')
  }
})

test('leftover: a report keeps its button through a woken turn, and a hand-off its row, which is drawn once', LONG, async ($, on) => {
  const w = await working($, on, { shellAnswer: DONE })
  await mainStep($)
  await reports($, w)
  await agentLeaves($, w)
  await heldTurn($, w, [GATE], VERIFIED(PLAN_NEXT), 'Nothing has to run on.')
  await wokenTurn($, w, 'The agent has ended.')
  expect(await answered($, 'resume')).toBe(`Clearing, then: ${PLAN_NEXT}`)
  await w.clock.advance(SETTLE)
  await ownerTypes($)
  await w.clock.advance(MINUTE)
  await mainStep($)
  await writesNote($, w)
  await agentLeaves($, w)
  await heldTurn($, w, [GATE], `Handed off: ${NOTE}.\n\n\`${ROW}\``, 'Nothing has to run on.')
  await wokenTurn($, w, 'The agent has ended.')
  await wokenTurn($, w, `It ended once more.\n\n\`${ROW}\``)
  expect(w.said()).toEqual([GO_ON_LINE])
})

test('leftover: your Escape in a woken turn stops the run, and your prompt takes the ending\'s place', async ($, on) => {
  const w = await started($, on)
  const leavesOne = async () => {
    await says($, w, 'busy')
    await mainStep($)
    await agentLeaves($, w)
    builds(w)
    await heldTurn($, w, [GATE], READY, 'Nothing has to run on.')
  }
  await leavesOne()
  await ownerTypes($, 'Wait: what did the agent find?')
  await turn($, w, 'It found nothing.')
  expect([record(w).state, record(w).waitingFor, w.clears]).toEqual(['waiting', 'you', 1])
  await leavesOne()
  await wokenTurn($, w, '', 'aborted')
  expect([record(w).state, record(w).kind, w.clears]).toEqual(['stopped', 'interrupted', 1])
})

test('leftover: a command of an agent that still works is not listed', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await spawns($, w, 'a', 'Build it', 'general-purpose')
  await starts($, w, GATE, 'a')
  expect(await heldTurn($, w, [{ id: 'a', type: 'subagent', status: 'running', description: 'Build it' }, GATE], READY, '')).toEqual([undefined])
  expect([w.killed, w.clears]).toEqual([[], 1])
})

test('leftover: once the last one that is not kept ends, the run goes on at once', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  builds(w)
  await heldTurn($, w, [GATE], READY, '')
  await w.clock.advance(MINUTE)
  expect(w.clears).toBe(1)
  await taskEnds($, 'b1')
  await w.clock.advance(SETTLE)
  expect([w.clears, prompts(w).at(-1)]).toEqual([2, NEXT_PROMPT])
})

test('leftover: a turn that failed or was cut short is not held, and what it left running is not forgotten', async ($, on) => {
  const w = await handsOff($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  await starts($, w, GATE)
  for (const reason of ['aborted', 'error']) {
    await turnSays($, '', { reason, isAborted: reason === 'aborted' })
    expect(await answered($, 'resume')).toBe('Not resumed: a background command still runs (b1).')
    await mainStep($)
  }
  expect(w.killed).toEqual([])
  await turnSays($, '', { reason: 'aborted', isAborted: true })
  await taskEnds($, 'b1')
  expect(await answered($, 'resume')).toStartWith('Clearing, then: ')
})

test('leftover: a held turn that is then cut short, or fails, does not forget what it left running', async ($, on) => {
  const w = await handsOff($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  await starts($, w, GATE)
  for (const reason of ['aborted', 'error']) {
    const [list] = await heldTurn($, w, [GATE], READY, '', { reason })
    expect([list === undefined, w.killed]).toEqual([false, []])
    expect(await answered($, 'resume')).toBe('Not resumed: a background command still runs (Run the gate).')
    await ownerTypes($)
    await w.clock.advance(MINUTE)
    await mainStep($)
  }
})

test('leftover: a turn that a kept command wakes and that has nothing for the owner leaves the button', LONG, async ($, on) => {
  const w = await working($, on, { shellAnswer: DONE, mode: 'auto' })
  await mainStep($)
  await reports($, w)
  await starts($, w, GATE)
  await heldTurn($, w, [GATE], VERIFIED(PLAN_NEXT), 'Stays: b1 — it waits for CI')
  await wokenTurn($, w, 'CI is still at work.', 'answer', [GATE])
  expect(await answered($, 'resume')).toBe(`Clearing, then: ${PLAN_NEXT}`)
})

test('leftover: the question of the turn that a kept command wakes is the owner\'s to answer', LONG, async ($, on) => {
  const w = await working($, on, { shellAnswer: DONE, mode: 'auto' })
  await mainStep($)
  await reports($, w)
  await starts($, w, GATE)
  await heldTurn($, w, [GATE], VERIFIED(PLAN_NEXT), 'Stays: b1 — it waits for CI')
  await taskEnds($, 'b1')
  await wokenTurn($, w, 'CI is green. Shall I merge it?')
  w.expiresAt = w.clock.now() + 15 * MINUTE
  await w.clock.advance(16 * MINUTE)
  expect(prompts(w).filter(one => one.startsWith('dforge: the owner has not answered')).length).toBe(1)
})

test('leftover: what the turn that a kept command wakes leaves running at its own hand-off is listed', async ($, on) => {
  const w = await handsOff($, on)
  await writesNote($, w)
  await starts($, w, GATE)
  await heldTurn($, w, [GATE], READY, 'Stays: b1 — it waits for CI')
  await taskEnds($, 'b1')
  await mainStep($)
  await writesNote($, w)
  await starts($, w, DEV)
  const [list] = await heldTurn($, w, [DEV], READY, 'Nothing has to run on.')
  expect([list?.startsWith(listOf('b2 · Serve the app')), w.killed]).toEqual([true, ['b2']])
})

test('leftover: a second answer that fails is tried again, and the hand-off still stands', async ($, on) => {
  const w = await started($, on)
  const [list] = await heldRunTurn($, w, [GATE], READY, '', { reason: 'error' })
  expect([list === undefined, w.killed, w.clears]).toEqual([false, [], 1])
  await w.clock.advance(MINUTE)
  await says($, w, 'busy')
  await mainStep($)
  expect(await stopsWith($, [GATE], 'Nothing has to run on.')).toBe(undefined)
  await turnEnd($, { ...TURN, answer: 'Nothing has to run on.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([w.killed, w.clears, prompts(w).at(-1)]).toEqual([['b1'], 2, NEXT_PROMPT])
})

test('leftover: a Monitor of the session is listed too, and a turn another hook holds is asked once it ends', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  w.shellAnswer = { result: { taskId: 'm1', timeoutMs: 0 } }
  await $.tool.call({ tool: 'Monitor', tool_use_id: 'm', description: 'the CI run', command: 'gh run watch 1', timeout_ms: 1000 })
  w.shellAnswer = null
  builds(w)
  const [list] = await heldTurn($, w, [CI], READY, 'Nothing has to run on.')
  expect([list?.startsWith(listOf('m1 · the CI run')), w.killed, w.clears]).toEqual([true, ['m1'], 2])
})

test('budget: a session on no plan is told once, in its own words, in the terminal, on the desktop and with nobody at the prompt', async ($, on) => {
  const w = world(on, { files: {}, tokens: 560_000 })
  setOptions(w, { openAtStart: 'never' })
  for (const [over, due] of [[{}, DUE], [{ surface: 'desktop' }, OFFER], [{ surface: null, isInteractive: false }, OFFER]] as const) {
    const before = w.said().length
    await sessionStart($, { ...START, ...over })
    await crossesAgain($, w)
    await mainStep($)
    expect(w.said().slice(before)).toEqual([remindPlain('560k', '500k', due)])
  }
})

for (const isOpen of [false, true]) {
  test(`budget: a session on a plan is told of that one alone, beside another in flight, with the pane ${isOpen ? 'open' : 'closed'}`, async ($, on) => {
    const files = { [PIECE_PLAN]: PIECE_TEXT, [D1]: PLAN_TEXT }
    const w = isOpen ? world(on, { files, shellAnswer: DONE }) : await closedSession($, on, { files, shellAnswer: DONE })
    if (isOpen) await opened($)
    await mainStep($)
    await edits($, w, PIECE_PLAN, BUILDING(3))
    w.tokens = 560_000
    await mainStep($)
    await mainStep($)
    expect(w.said()).toEqual([remindOwn('560k', '500k')])
  })
}

test('budget: the plan is the one the first prompt named, from its note or by its path, and none of another checkout', async ($, on) => {
  const w = await closedSession($, on, { files: { [PIECE_PLAN]: PIECE_TEXT, [PIECE_NOTE]: NOTE_TEXT, [D1]: PLAN_TEXT } })
  const both = remind('560k', '500k', `"Studio roadmap" or "${CSV}"`)
  for (const [text, words] of [
    [`Continue from /other/${PIECE_NOTE}: phase 3.`, both],
    [`Read ${PIECE_PLAN}`, both],
    [`Continue from /repo/${PIECE_NOTE}: phase 3, write it.`, remindOwn('560k', '500k')],
    [`Build ${D1} (dforge:using-dforge).`, remindOwn('560k', '500k')],
  ]) {
    await ownerTypes($, text)
    await crossesAgain($, w)
    expect(w.said().at(-1)).toBe(words!)
  }
  expect((w.sets.at(-1)!.value as any).plan).toBe(PIECE_PLAN)
})

test('budget: a plan that is closed or has its report is no plan of the session any more', async ($, on) => {
  const w = await onPiece($, on, { window: 1_000_000 })
  await ownerTypes($, `Build ${PIECE_PLAN} (dforge:using-dforge).`)
  put(w, PIECE_PLAN, CLOSED(PIECE_TEXT.replace('2026-12-17', '2026-12-10'), '2026-12-18 — done'))
  await crossesAgain($, w)
  expect(w.said()).toEqual([remindPlain('560k', '500k')])
})

test('budget: no scan at each request', async ($, on) => {
  const w = await closedSession($, on, { files: { [D1]: UNMARKED }, tokens: 510_000 })
  const lists = () => w.calls.filter(call => call === `list /repo/${FOLDER}`).length
  for (let n = 0; n < 20; n += 1) await mainStep($)
  expect([lists(), w.said().length]).toEqual([1, 1])
  w.denyAppend = true
  await crossesAgain($, w, 510_000)
  await mainStep($)
  await mainStep($)
  expect(lists()).toBe(2)
  w.denyAppend = false
  await mainStep($)
  expect([lists(), w.said().length]).toEqual([2, 2])
})

test('lines: past the second one a build is told to stop inside its phase, once, and a session on no plan is reminded again', async ($, on) => {
  const w = await onPiece($, on)
  setOptions(w, { budget: 35 })
  const at = async (tokens: number) => {
    w.tokens = tokens
    await mainStep($)
    return w.said().length
  }
  expect([await at(70_000), await at(71_000), await at(90_000), await at(91_000), await at(120_000)]).toEqual([1, 2, 2, 3, 3])
  expect(w.said()[2]).toBe(`dforge: the context is far past the handoff budget (91k of 70k). If you are building or verifying "Studio roadmap": s${stopInside('', '').split('). S')[1]} If not, f${DUE}`)
  await at(60_000)
  await edits($, w, PIECE_PLAN, BUILDING(3))
  expect([await at(71_000), await at(91_000), await at(95_000)]).toEqual([4, 5, 5])
  expect(w.said().slice(3)).toEqual([remindOwn('71k', '70k'), stopInside('91k', '70k')])
  // One step that passes both says the second alone.
  await at(60_000)
  expect(await at(92_000)).toBe(6)
  expect(w.said().at(-1)).toBe(stopInside('92k', '70k'))
})

test('lines: no second one where auto-compaction comes first, with the pane closed too, none at 95% or over, and none on an unknown size', async ($, on) => {
  const w = await onPiece($, on, { compactAt: 88_000, tokens: undefined })
  setOptions(w, { budget: 35 })
  await ownerTypes($, `Build ${PIECE_PLAN} (dforge:using-dforge).`)
  await mainStep($)
  const [note] = w.said()
  expect(w.said()).toEqual([note!])
  w.tokens = 71_000
  await mainStep($)
  w.tokens = 95_000
  await mainStep($)
  expect(w.said().slice(1)).toEqual([remindOwn('71k', '70k')])
  // Turned off between two turns: the next turn's first request hears of it.
  await turnEnd($, TURN)
  w.compactAt = undefined
  await mainStep($)
  expect(w.said().at(-1)).toBe(stopInside('95k', '70k'))
  await crossesAgainTo($, w, 191_000)
  expect(w.said().at(-1)).toBe(remindOwn('191k', '70k'))
})

test("lines: a slow reading at a turn's end does not take the next turn's compaction point back", async ($, on) => {
  const w = await onPiece($, on)
  setOptions(w, { budget: 35 })
  await ownerTypes($, `Build ${PIECE_PLAN} (dforge:using-dforge).`)
  await mainStep($)
  await edits($, w, PIECE_PLAN, BUILDING(3))
  let release = () => undefined as void
  w.holdUsage = new Promise<void>(done => (release = done))
  w.tokens = 45_000
  await turnEnd($, TURN)
  await w.clock.advance(1000)
  w.holdUsage = null
  w.compactAt = 88_000
  await mainStep($)
  release()
  await w.clock.advance(1000)
  w.tokens = 95_000
  await mainStep($)
  // Past the second line too, but auto-compaction comes before that.
  expect(w.said().at(-1)).toBe(remindOwn('95k', '70k'))
})

test('lines: Verify is told its own words', async ($, on) => {
  const w = await onPiece($, on, { files: { [PIECE_PLAN]: BUILT(PIECE_TEXT) } })
  setOptions(w, { budget: 35 })
  await ownerTypes($, `Build ${PIECE_PLAN} (dforge:using-dforge).`)
  for (const tokens of [71_000, 91_000]) {
    w.tokens = tokens
    await mainStep($)
  }
  expect(w.said()[1]).toBe(`${past('71k', '70k')} Finish the step of Verify in hand, commit its fixes, run dforge:handoff and stop. When only the report is left, write it now instead, and stop. ${NOTE_DUE}`)
  expect(w.said()[2]).toContain('Stop inside Verify now: commit its fixes, name in the note the gates and the findings')
})

test('size: a phase built over two sessions is kept with the sum of both, each from where it took it up', async ($, on) => {
  const w = await onPiece($, on)
  await edits($, w, PIECE_PLAN, BUILDING(3))
  w.tokens = 70_000
  await turnEnd($, TURN)
  expect(sizesOf(w)).toEqual([{ plan: PIECE_PLAN, phases: { 3: { tokens: 30_000 } } }])
  // The next session starts with what a fresh one has.
  await $.session.end({ reason: 'clear', sessionId: 's1' } as any)
  clearedTo(w, 's2')
  await ownerTypes($, `Continue from /repo/${PIECE_NOTE}: phase 3, go on.`)
  w.tokens = undefined
  await mainStep($)
  w.tokens = 25_000
  await mainStep($)
  w.tokens = 35_000
  await edits($, w, PIECE_PLAN, DONE_TOO(3, PIECE_TEXT))
  expect(sizesOf(w)).toEqual([{ plan: PIECE_PLAN, phases: { 3: { tokens: 40_000, done: true } } }])
})

test('size: what is read between two phases is the next one\'s, marked before the reading or after it', async ($, on) => {
  const w = await onPiece($, on)
  setOptions(w, { budget: 35 })
  const { text, context } = await buildsPhase($, w, 3, 40_000, 45_000)
  expect(context).toEqual([])
  // Its files read first, then the mark.
  const after = await buildsPhase($, w, 4, 57_000, 59_000, text)
  expect(after.context).toEqual([tooBig('59k', '14k', '70k')])
  expect(sizesOf(w)[0].phases).toEqual({ 3: { tokens: 5000, done: true }, 4: { tokens: 14_000, done: true } })
})

test('size: a phase marked done alone, never as being built, is counted from the end of the one before it', async ($, on) => {
  const w = await onPiece($, on)
  setOptions(w, { budget: 35 })
  const { text } = await buildsPhase($, w, 3, 40_000, 45_000)
  w.tokens = 57_000
  await edits($, w, PIECE_PLAN, DONE_TOO(4, text))
  expect(sizesOf(w)[0].phases[4]).toEqual({ tokens: 12_000, done: true })
})

test('size: after a compaction between two phases the next one is counted from its mark', async ($, on) => {
  const w = await onPiece($, on)
  const { text } = await buildsPhase($, w, 3, 40_000, 45_000)
  await compacts($)
  w.tokens = 50_000
  await mainStep($)
  await buildsPhase($, w, 4, 50_000, 52_000, text)
  expect(sizesOf(w)[0].phases[4]).toEqual({ tokens: 2000, done: true })
})

test('size: a compaction inside a phase loses none of what came before it', async ($, on) => {
  const w = await onPiece($, on)
  await edits($, w, PIECE_PLAN, BUILDING(3))
  w.tokens = 90_000
  await mainStep($)
  await compacts($)
  w.tokens = 30_000
  await mainStep($)
  w.tokens = 45_000
  await edits($, w, PIECE_PLAN, DONE_TOO(3, PIECE_TEXT))
  expect(sizesOf(w)[0].phases).toEqual({ 3: { tokens: 65_000, done: true } })
})

test('size: the planner hears the middle and the largest phase built in this repository', async ($, on) => {
  const w = await onPiece($, on, { window: 1_000_000 })
  const plans = async () => (await $.skill.prompt({ skill: 'dforge:planning', text: 'Plan.', frontmatter: {}, source: 'plugin', pluginName: 'dforge' } as any)).text
  expect(await plans()).not.toContain('phases built in this repository')
  setSizes(w, { '/repo': [{ plan: D1, phases: { 1: { tokens: 50_000, done: true }, 2: { tokens: 90_000, done: true }, 3: { tokens: 160_000, done: true } } }] })
  await mainStep($)
  expect(await plans()).toContain('dforge: the last 3 phases built in this repository took 90k tokens in the middle and 160k at most (15% of this window is 150k).')
})

test('compaction: the session is told once to read again the plan, the note and the design it was on', async ($, on) => {
  const design = `${WORK}/2026-12-16-0900-owner-list/design.md`
  const w = await onPiece($, on, { files: { [PIECE_PLAN]: PIECE_TEXT.replace('**Panel:**', `**Design:** ${design} · part A\n**Panel:**`), [PIECE_NOTE]: NOTE_TEXT, [design]: '# Owner list' } })
  await ownerTypes($, `Continue from /repo/${PIECE_NOTE}: phase 3.`)
  await mainStep($)
  await compacts($)
  const words = `dforge: this conversation was compacted. Before you go on, read again what it was on: the plan ${PIECE_PLAN}, the handoff note ${PIECE_NOTE}, the design ${design}.`
  expect(w.said()).toEqual([words])
  await mainStep($)
  await mainStep($)
  expect(w.said()).toEqual([words])
  await compacts($, 'auto')
  expect(w.said()).toEqual([words, words])
})

test('compaction: a talk whose folder a command made, its name built from the clock, is told of that design', async ($, on) => {
  const design = `${WORK}/2026-12-20-2353-bag-discount/design.md`
  const w = await onPiece($, on, { files: {} })
  await edits($, w, design, '# Discount', { tool: 'Bash', command: `d=${WORK}/$(date +%Y-%m-%d-%H%M)-bag-discount; mkdir -p ${WORK} && mkdir "$d" && cat > "$d/design.md" < x` })
  await compacts($)
  expect(w.said()).toEqual([`dforge: this conversation was compacted. Before you go on, read again what it was on: the design ${design}.`])
})

test('compaction: a talk is told of its design, a session on nothing of nothing, and one that is skipped says nothing', async ($, on) => {
  const design = `${WORK}/2026-12-20-0900-talk/design.md`
  const w = await onPiece($, on, { files: {} })
  await compacts($)
  await edits($, w, design, '# Talk', { tool: 'Write', file_path: `/repo/${design}`, content: '# Talk' })
  await compacts($, 'precompute')
  w.skipCompact = true
  await compacts($).catch(() => undefined)
  w.skipCompact = false
  expect(w.said()).toEqual([])
  await compacts($)
  expect(w.said()).toEqual([`dforge: this conversation was compacted. Before you go on, read again what it was on: the design ${design}.`])
})

test("compaction: one by hand takes the old context's figure along, and the hand-off that it asked for (plan 2026-12-22-2352-removing-pressing-showing, D7, G3.10)", async ($, on) => {
  const { w, pane } = await attended($, on, { tokens: 900_000 })
  const shown = async () => [await headline(pane, 'context'), await handButtons(pane)]
  const old = ['▲ 900k of 500k', ['Hand off']]
  await compacts($, 'precompute')
  expect(await shown()).toEqual(old)
  // The host swaps the conversation once every hook is done: until then it still has the old figure.
  await compacts($)
  expect(await shown()).toEqual(['no reading yet', []])
  w.tokens = undefined
  await w.clock.advance(MINUTE)
  expect(await shown()).toEqual(['no reading yet', []])
  w.tokens = 40_000
  await mainStep($)
  expect(await shown()).toEqual(['40k of 500k', []])
})
// The kit raises no ui.key: what `h` does is handKey's test in tests/dforge, and the key itself is driven in a real session.

for (const [how, press, given] of [
  ['its button', async (_: any, pane: any) => pane.press({ key: 'hand-off' }), {}],
  ['the command, with Context folded', async ($: any) => answered($, 'handoff'), { options: { collapsed: ['context'] } }],
] as [string, ($: any, pane: any) => Promise<any>, Given][]) {
  test(`hand off: one press, by ${how}`, async ($, on) => {
    const { w, pane } = await attended($, on, given)
    if (how === 'its button') expect([await handRow(pane), await handButtons(pane), (await pane.find({ key: 'hand-off' })).props.hotkey]).toEqual([['▲ hand off after phase 3'], ['Hand off'], 'h'])
    await press($, pane)
    await w.clock.advance(SETTLE)
    expect(w.prompts).toEqual([{ text: PRESS(D1), asUser: true }])
    if (how === 'its button') expect([await handRow(pane), await handButtons(pane)]).toEqual([['⏳ the session writes its note'], []])
    await noteTurn($, w)
    expect([w.clears, w.prompts.at(-1), w.prompts.length, w.logs, w.said().filter(text => /Go on|Continue/.test(text)), claims(w)]).toEqual([1, { text: ROW, asUser: true }, 2, [], [], ['n1']])
    w.tokens = 20_000
    await w.clock.advance(2000)
    expect(await handRow(pane)).toEqual([])
  })
}

test('hand off: a session that has handed off by itself has nothing to do in Context, and Resume is the way on, until its owner writes (X13)', async ($, on) => {
  const { w, pane } = await attended($, on, { status: uncommitted() })
  const shown = async () => [await handRow(pane), await handButtons(pane), await buttonsOf(pane)]
  expect(await shown()).toEqual([['▲ hand off after phase 3'], ['Hand off'], ['Auto run']])
  // A note that the answer does not name hands nothing off.
  w.usage = cachedBy(97)
  await noteTurn($, w, { answer: 'The note is on its way.' })
  expect((await shown())[0]).toEqual(['▲ hand off after phase 3'])
  await noteTurn($, w)
  expect(await shown()).toEqual([[], [], ['Auto run', 'Resume']])
  await pane.unmount()
  await expectState($, 'terminal', 'X13', cards => [cards[0]])
  await ownerTypes($, 'one more thing')
  await w.clock.advance(1000)
  expect(await handRow(await paneOf($))).toEqual(['▲ hand off after phase 3'])
})

/** A turn that no owner asked for: the news of a task. */
async function newsTurn($: any, w: World, answer: string) {
  await says($, w, 'busy')
  await $.prompt.submit({ text: 'an agent ended', origin: { kind: 'task-notification' } } as any)
  await turn($, w, answer)
}
for (const [what, act, isDue, given] of [
  ['works on', ($, w) => newsTurn($, w, 'Went on: phase 4 is built too.'), true, {}],
  ['ends with the prompt again', ($, w) => newsTurn($, w, READY), false, {}],
  ['is sent to plan an item under 75% of its budget', async ($, w, pane) => {
    await pressKey(pane, w, 'deferred')
    await pickItem(pane, w, PIECE, 1)
    await pressKey(pane, w, 'deferred-plan')
    expect([w.clears, prompts(w).length]).toEqual([0, 1])
    w.tokens = 560_000
    await turn($, w, 'The plan for the item is written.')
  }, true, { tokens: 300_000, detect: MAIN_COPY, files: { [D1]: PLAN_TEXT, ...ROADMAP } }],
] as [string, ($: any, w: World, pane: any) => Promise<unknown>, boolean, Given][]) {
  test(`hand off: a session that has handed off and then ${what}, with no word of its owner's, is ${isDue ? 'due again' : 'due nothing'}`, async ($, on) => {
    const { w, pane } = await attended($, on, { status: uncommitted(), ...given })
    await noteTurn($, w)
    expect([await handRow(pane), await handButtons(pane)]).toEqual([[], []])
    await act($, w, pane)
    await w.clock.advance(5000)
    expect([(await handRow(pane))[0]?.startsWith('▲ hand off') ?? false, await handButtons(pane)]).toEqual([isDue, isDue ? ['Hand off'] : []])
  })
}

test('hand off: the wake-up that keeps the cache beside an agent brings nothing back once the session has handed off', async ($, on) => {
  const { w, pane } = await attended($, on, { status: uncommitted(), ttl: '1h', life: 15 })
  await spawns($, w, 'a', 'Map the code')
  const agent = { id: 'a', type: 'subagent', status: 'running', description: 'Map the code' }
  await noteTurn($, w, { act: () => $.classic.Stop({ stop_hook_active: false, background_tasks: [agent] } as any) })
  await w.clock.advance(6 * MINUTE)
  expect(wakeUps(w).length).toBe(1)
  await turn($, w, 'The agent still runs.')
  await w.clock.advance(5000)
  expect([await handRow(pane), await handButtons(pane)]).toEqual([[], []])
})

test('hand off: under the budget by the command alone, with no button', async ($, on) => {
  const { w, pane } = await attended($, on, { tokens: 100_000 })
  expect([await handRow(pane), await handButtons(pane)]).toEqual([[], []])
  expect(await presses($, w)).toBe(HAND_SAID)
  await noteTurn($, w)
  expect([w.clears, prompts(w).at(-1)]).toEqual([1, ROW])
})

test('hand off: with Context hidden the command works; on the desktop there is no button and no command, and beside an auto run it says why', async ($, on) => {
  const { w, pane } = await attended($, on, { options: { hidden: ['context'] } })
  setRuns(w, { '/repo': { ...RUN, owner: 'else', stampedAt: w.clock.now() } })
  expect(await answered($, 'handoff')).toBe(`Not handed off: the auto run of "${CSV}" is on. Stop it first.`)
  setRuns(w, {})
  expect(await presses($, w)).toBe(HAND_SAID)
  await sessionStart($, { ...START, surface: 'desktop' })
  await w.clock.advance(1000)
  expect(await answered($, 'handoff')).toBe('Only in the terminal.')
  const desktop = await $.ui.mount({ ...PANE(), surface: 'desktop' })
  expect(await handButtons(desktop)).toEqual([])
  await pane.unmount()
})

test('hand off: a talk on no plan names its design.md, and goes on from the note in its own folder', async ($, on) => {
  const { w, pane } = await attended($, on, { plan: null, files: { [D1]: PLAN_TEXT, [`${TALK}/design.md`]: '# A talk\n' } })
  expect([await handRow(pane), await handButtons(pane)]).toEqual([[], ['Hand off']])
  expect(await presses($, w)).toBe(HAND_SAID)
  expect(prompts(w)).toEqual([PRESS(null)])
  await says($, w, 'busy')
  await mainStep($)
  await notes($, w, text => text, TALK_NOTE, null)
  await turnEnd($, { ...TURN, answer: READY.replace(NOTE, TALK_NOTE) })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([w.logs, w.clears, prompts(w).at(-1)]).toEqual([[], 1, ROW.replace(NOTE, TALK_NOTE)])
})
for (const [name, words, change, row] of [
  ['the folder', 'the folder', without('/repo · feat/export-csv', 'feat/export-csv'), WHERE_LINE],
  ['the right folder', 'the right folder', without('** /repo ·', '** /other ·'), WHERE_LINE],
  ['the branch', 'the branch', without(' · feat/export-csv'), WHERE_LINE],
  ['the right branch', 'the right branch', without('feat/export-csv', 'feat/other'), WHERE_LINE],
  ['the commit', 'the commit', without(' · a1b2c3d'), WHERE_LINE],
  ['the right commit', 'the right commit', without('a1b2c3d', 'fff0000'), WHERE_LINE],
  ['the Resume line', 'the Resume line', without(/\n\*\*Resume:\*\*.*/), "its `**Resume:**` line, as dforge:handoff's note.md has it"],
  ['an uncommitted file', 'src/b.ts', without('`src/b.ts`', 'one file'), NAMES_FILE('src/b.ts').slice(2)],
  ['the plan', 'the plan', without(/\n- The plan: .*/), `the plan's path: ${D1}`],
  ['the next step', 'the next step', without(/\n## Next[\s\S]*$/, '\n'), 'the next step: the first item under `## Next`'],
] as [string, string, (text: string) => string, string][]) {
  test(`hand off: lacks ${name}: nothing is cleared, Context names it, and the next press tells the session`, async ($, on) => {
    const { w, pane } = await attended($, on, { status: uncommitted('src/b.ts') })
    await presses($, w)
    await noteTurn($, w, { change: text => { const less = change(text); expect(less).not.toBe(text); return less } })
    expect([w.clears, w.logs, (await handRow(pane)).map(one => one.trim()).join(' '), await handButtons(pane)]).toEqual([0, [LACKS(words)], `▲ the note lacks: ${words}`, ['Hand off']])
    await pane.press({ key: 'hand-off' })
    await w.clock.advance(SETTLE)
    expect([prompts(w).at(-1), await handRow(pane)]).toEqual([PRESS(D1, `- ${row}`), ['⏳ the session writes its note']])
    await noteTurn($, w)
    expect([w.clears, w.logs.length, prompts(w).at(-1)]).toEqual([1, 1, ROW])
  })
}

test('hand off: lacks the asks, on no plan and with no design', async ($, on) => {
  const { w } = await attended($, on, { plan: null })
  await presses($, w)
  await says($, w, 'busy')
  await mainStep($)
  await notes($, w, without(/see \S*design\.md/), TALK_NOTE, null)
  await turnEnd($, { ...TURN, answer: READY.replace(NOTE, TALK_NOTE) })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([w.clears, w.logs]).toEqual([0, [LACKS('the asks')]])
})

test('hand off: lacks more than three: three are named and the session is told all; the row goes with your next prompt, or with a whole note', async ($, on) => {
  const { w, pane } = await attended($, on, { status: uncommitted('a.ts', 'b.ts', 'c.ts', 'd.ts') })
  await presses($, w)
  await noteTurn($, w, { change: without(/\n- Uncommitted: .*/) })
  expect(await handRow(pane)).toEqual(['▲ the note lacks: a.ts, b.ts, c.ts,', '  +1 more'])
  await presses($, w)
  expect(prompts(w).at(-1)).toBe(PRESS(D1, NAMES_FILE('a.ts, b.ts, c.ts, d.ts')))
  await noteTurn($, w, { change: without(/\n- Uncommitted: .*/) })
  // A turn of its own that mends it clears nothing, and takes the row away: the session has handed off, and Resume is the way on (X13).
  await noteTurn($, w)
  expect([w.clears, await handRow(pane), await buttonsOf(pane)]).toEqual([0, [], ['Auto run', 'Resume']])
  await presses($, w)
  await noteTurn($, w, { change: without(/\n- Uncommitted: .*/) })
  expect((await handRow(pane))[0]).toContain('the note lacks')
  await ownerTypes($)
  await w.clock.advance(0)
  expect(await handRow(pane)).toEqual(['▲ hand off after phase 3'])
})
for (const [name, why, run] of [
  ['a failed turn', 'the turn failed.', ($: any, w: World) => noteTurn($, w, { reason: 'error', answer: '' })],
  ['an Escape', 'the turn was interrupted.', ($: any, w: World) => noteTurn($, w, { reason: 'aborted', answer: '' })],
  ['your own prompt', 'you typed a prompt.', ($: any, w: World) => noteTurn($, w, { act: () => ownerTypes($, 'and the tests?') })],
  ['your prompt once the note is written', 'you typed a prompt.', async ($: any, w: World) => {
    await says($, w, 'busy')
    await mainStep($)
    await notes($, w)
    await turnEnd($, { ...TURN, answer: READY })
    await ownerTypes($)
    await says($, w, 'idle')
    await w.clock.advance(SETTLE)
  }],
  ['an answer that asks you something', 'it asks you something: answer, then press Hand off again.', ($: any, w: World) => noteTurn($, w, { answer: asks.replace('x/handoff.md', NOTE) })],
  ['a turn that named the note and then failed', 'the turn failed.', ($: any, w: World) => noteTurn($, w, { reason: 'error' })],
  ['a turn that named the note and was then interrupted', 'the turn was interrupted.', ($: any, w: World) => noteTurn($, w, { reason: 'aborted' })],
  ['no note', 'no note was written.', ($: any, w: World) => turn($, w, 'There is nothing to hand off.')],
  ['Git that cannot be read', 'Git cannot be read here.', ($: any, w: World) => noteTurn($, w, { act: () => void (w.status = { unknown: 'later' }) })],
  ['a HEAD that another program holds', 'Git cannot be read here.', ($: any, w: World) => noteTurn($, w, { act: () => void (w.detect = detect({ branch: null, revision: null })) })],
] as [string, string, ($: any, w: World) => Promise<unknown>][]) {
  test(`hand off: ${name} clears nothing and says why`, async ($, on) => {
    const { w, pane } = await attended($, on)
    await presses($, w)
    await run($, w)
    await w.clock.advance(10_000)
    expect([w.clears, w.logs, prompts(w).length, await handRow(pane), await handButtons(pane)]).toEqual([0, [`not handed off: ${why}`], 1, ['▲ hand off after phase 3'], ['Hand off']])
    // Nothing of that press is left: the next one goes through.
    Object.assign(w, { status: CLEAN, detect: detect() })
    expect(await presses($, w)).toBe(HAND_SAID)
    expect(prompts(w).at(-1)).toBe(PRESS(D1))
    await noteTurn($, w)
    expect([w.clears, prompts(w).at(-1)]).toEqual([1, ROW])
  })
}

test('hand off: while the note is written e and a and the commands start nothing, and say so', async ($, on) => {
  const { w, pane } = await attended($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  await presses($, w)
  const WRITING = 'a handoff is being written.'
  expect(await answered($, 'handoff')).toBe('A handoff is being written.')
  expect(await answered($, 'resume')).toBe(`Not resumed: ${WRITING}`)
  for (const args of ['run', `run ${D1}`]) expect(await answered($, args)).toBe(`Auto run not started: ${WRITING}`)
  await pane.press({ key: 'resume' })
  await pane.press({ key: 'run-ask' })
  await w.clock.advance(SETTLE)
  expect([w.logs, w.clears, prompts(w).length]).toEqual([[`not resumed: ${WRITING}`, `Auto run not started: ${WRITING}`], 0, 1])
  await noteTurn($, w)
  expect([w.clears, prompts(w).at(-1)]).toEqual([1, ROW])
})

for (const [name, why, act] of [
  ['text typed meanwhile', 'the input holds text you have not sent.', (_: any, w: World) => void (w.draft = 'and then')],
  ['an agent still running', 'Map the code still runs.', async ($: any, w: World) => {
    w.agents = [{ id: 'a1', status: 'running' }]
    await spawns($, w, 'a1', 'Map the code')
  }],
  ['a dialog', 'a dialog is open: answer it first.', (_: any, w: World) => void (w.doing = { status: 'waiting', waitingFor: 'dialog' })],
  ['an auto run', `the auto run of "${CSV}" is on. Stop it first.`, (_: any, w: World) => setRuns(w, { '/repo': { ...LIVE_THERE, plan: D1, stampedAt: w.clock.now() + DAY } })],
] as [string, string, ($: any, w: World) => unknown][]) {
  test(`hand off: refused, ${name} once the note is written`, async ($, on) => {
    const { w, pane } = await attended($, on)
    await presses($, w)
    await says($, w, 'busy')
    await mainStep($)
    await notes($, w)
    await turnEnd($, { ...TURN, answer: READY })
    await says($, w, 'idle')
    await act($, w)
    await w.clock.advance(SETTLE)
    expect([w.clears, w.logs, claims(w), (await handRow(pane))[0]]).toEqual([0, [`not handed off: ${why}`], [], '▲ hand off after phase 3'])
  })
}

test('hand off: refused, a claim of the note by another session', async ($, on) => {
  const { w } = await attended($, on)
  await presses($, w)
  await noteTurn($, w, { act: () => {
    const file = `${CLAIMS}/${claimName(`/repo/${NOTE}`, w.files[`/repo/${NOTE}`]!.text)}`
    w.files[file] = { text: JSON.stringify({ session: '4f2a9c', at: NOW }), mtimeMs: w.clock.now() }
  } })
  expect([w.clears, w.logs.map(text => text.replace(/\d\d:\d\d/, 'then')), claims(w)]).toEqual([0, ['not handed off: session 4f2a… took this note at then. Press again to take it all the same.'], ['4f2a9c']])
})

test('hand off: refused, a conversation that will not clear', async ($, on) => {
  const { w } = await attended($, on)
  await presses($, w)
  await noteTurn($, w, { act: () => void (w.failClears = 2) })
  await w.clock.advance(5000)
  expect([w.clears, w.logs]).toEqual([0, ['not handed off: the conversation could not be cleared.']])
})

for (const [name, why, act] of REFUSALS.filter(([name]) => ['a dialog', 'a turn', 'an agent', 'unsent text', 'a run that is on elsewhere'].includes(name)).map(([name, why, , act]) => [name, why, act] as const)) {
  test(`hand off: refused at the press, ${name}`, async ($, on) => {
    const { w } = await attended($, on)
    await act?.($, w)
    expect(await presses($, w)).toBe(`Not handed off: ${why}`)
    expect([w.clears, w.prompts]).toEqual([0, []])
  })
}

test('hand off: refused, what comes between the press and the prompt: your words in the box, and a turn that begins', async ($, on) => {
  const { w } = await attended($, on)
  await answered($, 'handoff')
  w.draft = 'and then'
  await w.clock.advance(SETTLE)
  w.draft = ''
  await answered($, 'handoff')
  await mainStep($)
  await w.clock.advance(SETTLE)
  expect([w.prompts, w.logs]).toEqual([[], ['not handed off: the input holds text you have not sent.', 'not handed off: this session is still working.']])
})

test('hand off: waits for what is stopped: a command is stopped or kept, and the conversation cleared after that', async ($, on) => {
  const { w } = await attended($, on)
  await starts($, w, GATE)
  await starts($, w, DEV)
  await leaves($, w, [GATE, DEV])
  await turnEnd($, { ...TURN, answer: 'Both run.' })
  // A command that runs stands in no press's way.
  expect(await presses($, w)).toBe(HAND_SAID)
  await says($, w, 'busy')
  await mainStep($)
  await starts($, w, GATE)
  await starts($, w, DEV)
  await notes($, w)
  const [list] = await heldTurn($, w, [GATE, DEV], 'The note is written.', 'Stays: b1 — it waits for CI')
  expect([list?.startsWith(listOf('b1 · Run the gate', 'b2 · Serve the app')), w.killed, w.clears, prompts(w).at(-1)]).toEqual([true, ['b2'], 1, ROW])
})

test("hand off: waits for what is stopped: an agent's command wakes its turn in the old conversation, never the new one", async ($, on) => {
  const { w, pane } = await attended($, on)
  await presses($, w)
  await says($, w, 'busy')
  await mainStep($)
  await starts($, w, GATE, 'a9')
  await notes($, w)
  await heldTurn($, w, [GATE], READY, 'It is not needed.')
  expect([w.killed, w.clears, await handRow(pane)]).toEqual([['b1'], 0, ['⏳ the session writes its note']])
  await says($, w, 'busy')
  await mainStep($)
  await w.clock.advance(20_000)
  expect(w.clears).toBe(0)
  await turnEnd($, { ...TURN, answer: 'The agent has ended. Anything else?' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([w.clears, prompts(w).at(-1), w.logs.filter(text => text.startsWith('not'))]).toEqual([1, ROW, []])
})

test('hand off: no budget word in the turn of the press, and the questions before it are the note\'s', async ($, on) => {
  const { w } = await attended($, on, { tokens: 100_000 })
  await turn($, w, 'Comma or semicolon?')
  await presses($, w)
  w.tokens = 560_000
  await noteTurn($, w)
  expect([w.said(), w.clears, prompts(w).at(-1)]).toEqual([[], 1, ROW])
})

for (const [name, key, at, given, act] of [
  ['on a plan', 'O1', 0, {}],
  ['past the second line', 'O1', 1, { tokens: 610_000 }],
  ['before Verify', 'O2', 0, { files: { [D1]: BUILT(PLAN_TEXT) } }],
  ['in Verify', 'O2', 1, { files: { [D1]: BUILT(PLAN_TEXT) } }, ($: any) => usesSkill($, 'dforge:verifying')],
  ['on no plan', 'O3', 0, { plan: null }, async ($: any, w: World) => {
    w.usage = cachedBy(95)
    await mainStep($)
  }],
  ['its note being written', 'O4', 0, {}, ($: any, w: World) => presses($, w)],
] as [string, string, number, Given & { plan?: string | null }, (($: any, w: World) => Promise<unknown>)?][]) {
  test(`hand off: ${key} in an attended terminal: ${name}`, async ($, on) => {
    const { w, pane } = await attended($, on, given)
    await pane.unmount()
    await act?.($, w)
    await w.clock.advance(1000)
    await expectState($, 'terminal', key, cards => [cards[at]])
  })
}
