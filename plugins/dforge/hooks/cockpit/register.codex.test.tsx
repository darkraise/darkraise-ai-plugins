// An auto run in Codex, as the cockpit knows of it: by the plan's own Run line, which nothing stamps (plan 2026-12-22-2340-where-data-lives, D13, B3.51).
// So a press is refused with it once, and the next one starts all the same.
import { expect, test } from 'claude-code/testing'
import type { World } from './register.fixture'
import {
  D1, HALF_BUILT, HERE, HOME, MIDWAY, MINUTE, NOTE, NOTE_TEXT, NOW, OLD_RUN, ON, OTHER, PIECE_PLAN, PLAN_TEXT, REPORT_TEXT, ROW, SECOND, SETTLE, START, START_PROMPT, UNMARKED, VERIFIED, WORKTREE,
  answered, asked, attended, bgCall, buttonsOf, builds, cardText, claims, fullAt, inWorktree, next, noteTurn, oldRunSession, paneOf, passes, picks, presses, prompts, put,
  record, resumes, runSession, sessionStart, setOptions, setRuns, settles, started, turn, world, WT_MAIN,
} from './register.fixture'

const SINCE = 'auto run in Codex since 2026-12-15 11:58'
/** The plan as a Codex run leaves it between two phases. */
const inCodex = (text = UNMARKED, line = SINCE) => ON(HERE, text).replace(`**Branch:** ${HERE}`, `**Branch:** ${HERE}\n**Run:** ${line}`)
const SAID = (line = SINCE) => `The plan's Run line says "${line}". If that run is over, press again to start all the same.`
const NOT_STARTED = (line?: string) => `Auto run not started: ${SAID(line)}`
const NOT_RESUMED = (line = SINCE) => `the plan's Run line says "${line}". If that run is over, press again to resume all the same.`
let lineAt = NOW
/** The plan as the session in Codex writes it, each time a moment later than the last. */
const writes = (w: World, path: string, text: string) => put(w, path, text, (lineAt = Math.max(lineAt + 1, w.clock.now())))
const writesLine = (w: World, line: string, text = UNMARKED) => writes(w, D1, inCodex(text, line))
/** A button of the question that a press of Auto run or Go on opened, and the moment after it. */
async function chooses(w: World, pane: any, key: string) {
  await pane.press({ key })
  await w.clock.advance(SETTLE)
}

test('codex: Auto run is refused once with the Run line of the plan, and starts on the second press (D13, B3.51)', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: inCodex() } })
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  // The button stays, for a line that a dead session left would else take it away for good.
  expect(await buttonsOf(pane)).toEqual(['Auto run'])
  await pane.press({ key: 'run-ask' })
  expect([w.logs, record(w), w.clears]).toEqual([[NOT_STARTED()], null, 0])
  await pane.press({ key: 'run-ask' })
  await chooses(w, pane, 'run-start')
  expect([record(w)?.state, record(w)?.plan, w.clears, w.logs.length]).toEqual(['running', D1, 1, 1])
  expect(prompts(w)[0]).toContain(START_PROMPT)
})

test('codex: the command and a pick in the start question are refused as the press is, each line once (D13)', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: inCodex() } })
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([w.logs, record(w), w.clears]).toEqual([[NOT_STARTED()], null, 0])
  // Codex has begun again since: that is another line.
  const later = 'auto run in Codex since 2026-12-15 13:20'
  writesLine(w, later)
  expect(await answered($, 'run')).toBe(NOT_STARTED(later))
  expect(await answered($, 'run')).toBe('Cockpit opened.')
  const again = 'auto run in Codex since 2026-12-15 14:05'
  writesLine(w, again)
  expect(await answered($, `run ${D1}`)).toBe(NOT_STARTED(again))
  expect(await answered($, `run ${D1}`)).toBe(`Auto run starting: ${D1}.`)
  await w.clock.advance(SETTLE)
  expect([record(w)?.state, w.clears]).toEqual(['running', 1])
})

test('codex: a phase that Codex has in hand is told as that, and as half built only once the owner has met the line (D13)', async ($, on) => {
  const HALF = 'Phase 3 is half built: finish it, or say Continue 2026-12-10-export-csv.'
  const w = await runSession($, on, { files: { [D1]: inCodex(HALF_BUILT) } })
  expect([await answered($, 'run'), await answered($, 'run')]).toEqual([NOT_STARTED(), HALF])
  writesLine(w, 'auto run in Codex since 2026-12-15 13:20', HALF_BUILT)
  const named = `run ${D1}`
  expect([await answered($, named), await answered($, named)]).toEqual([NOT_STARTED('auto run in Codex since 2026-12-15 13:20'), `Auto run not started: ${HALF}`])
  // What holds for good comes first, and does not spend the press.
  writes(w, D1, inCodex(UNMARKED.replace('**Approved:** 2026-12-10', '**Approved:** 2026-12-10\n**Closed:** 2026-12-16 — done')))
  expect(await answered($, named)).toBe('Auto run not started: It is closed.')
})

for (const line of ['stopped 2026-12-15 13:10 — it needs a key', 'finished 2026-12-15 14:00', `${SINCE}, stopped 2026-12-15 13:10 — it needs a key`]) {
  test(`codex: a Run line that says "${line.slice(0, 60)}" holds nothing back (D13)`, async ($, on) => {
    const w = await started($, on, { files: { [D1]: inCodex(UNMARKED, line) } })
    expect([record(w)?.state, w.logs]).toEqual(['running', []])
  })
}

test('codex: Go on is refused once, and goes on with the next press (D13)', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: inCodex(PLAN_TEXT), [NOTE]: NOTE_TEXT } })
  setRuns(w, { '/repo': { ...OLD_RUN, plan: D1, leftFiles: [] } })
  expect(await answered($, 'run')).toBe(NOT_STARTED())
  expect(record(w).state).toBe('stopped')
  await chooses(w, await asked($, w), 'run-fresh')
  expect([record(w).state, w.clears, w.logs]).toEqual(['running', 1, []])
})

test('codex: a run that waited for its limit does not go on by itself where Codex has taken the plan up (D13, A3.12)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: ON(HERE, UNMARKED) } })
  fullAt(w, 'five_hour', 4 * MINUTE)
  await turn($, w, '', 'error')
  expect(record(w).auto).toBe(true)
  writesLine(w, SINCE)
  await passes(w, 6 * MINUTE)
  expect([record(w).state, record(w).kind, record(w).auto, w.clears]).toEqual(['stopped', 'limit', undefined, 1])
  expect(w.logs).toEqual([`the auto run did not go on by itself: ${SAID()}`])
  // Told of it, the owner goes on with one press.
  await chooses(w, await asked($, w), 'run-fresh')
  expect([record(w).state, w.clears]).toEqual(['running', 2])
})

test('codex: a run started over the line goes from session to session, and past its limit, without another word (D13)', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: inCodex() } })
  await answered($, 'run')
  await chooses(w, await asked($, w), 'run-start')
  await turn($, w, `Built.\n\n\`Continue from ${NOTE}: phase 3, write the streaming writer test.\``, 'answer', () => builds(w, inCodex(PLAN_TEXT)))
  expect([record(w).state, record(w).sessions.length]).toEqual(['running', 2])
  fullAt(w, 'five_hour', 4 * MINUTE)
  await turn($, w, '', 'error')
  await passes(w, 6 * MINUTE)
  expect([record(w).state, record(w).sessions.length, w.logs]).toEqual(['running', 3, []])
})

test('codex: a plan kept to follow a run does not start over the line, and the owner is told (D13)', async ($, on) => {
  const w = await oldRunSession($, on)
  w.cockpitSays = 'Go on with it first'
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  writesLine(w, SINCE)
  put(w, SECOND.replace('.md', '.verify.md'), REPORT_TEXT.replace(D1, SECOND))
  await settles($, w, 'Verified.')
  expect([w.clears, record(w)?.plan]).toEqual([1, SECOND])
  expect(w.logs.at(-1)).toBe(NOT_STARTED())
})

test('codex: Resume is refused once, by its button and by the command, and its claim is of nobody until it goes (D13)', async ($, on) => {
  const w = await runSession($, on, { files: { ...MIDWAY, [D1]: inCodex(PLAN_TEXT) } })
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  await pane.press({ key: 'resume' })
  await w.clock.advance(SETTLE)
  // Beside the line at the start, which says that a handoff waits here.
  const refusals = () => w.logs.filter(line => line.startsWith('not resumed'))
  expect([refusals(), w.clears, claims(w)]).toEqual([[`not resumed: ${NOT_RESUMED()}`], 0, []])
  const later = 'auto run in Codex since 2026-12-15 13:20'
  writesLine(w, later, PLAN_TEXT)
  expect(await resumes($, w)).toBe(`Not resumed: ${NOT_RESUMED(later)}`)
  await pane.press({ key: 'resume' })
  await w.clock.advance(SETTLE)
  expect([w.clears, prompts(w), refusals().length]).toEqual([1, [ROW], 1])
})

test('codex: what else is in the way of a Resume is said first, and does not spend the press (D13)', async ($, on) => {
  const w = await runSession($, on, { files: { ...MIDWAY, [D1]: inCodex(PLAN_TEXT) }, draft: 'and then' })
  expect(await resumes($, w)).toBe('Not resumed: the input holds text you have not sent.')
  w.draft = ''
  expect(await resumes($, w)).toBe(`Not resumed: ${NOT_RESUMED()}`)
  expect(await resumes($, w)).toBe(`Clearing, then: ${ROW}`)
})

test('codex: a step that names the plan is offered all the same, and refused once at the press (D13)', async ($, on) => {
  const w = await runSession($, on, { files: { [PIECE_PLAN]: inCodex(PLAN_TEXT) } })
  const step = `Continue ${PIECE_PLAN} (dforge:using-dforge)`
  expect(await next($, w, VERIFIED(step))).toBe(`Not resumed: ${NOT_RESUMED()}`)
  expect(await resumes($, w)).toBe(`Clearing, then: ${step}`)
  expect(prompts(w)).toEqual([step])
})

test('codex: a session that builds the plan with its owner hands off past a line that was left there (D13)', async ($, on) => {
  const { w } = await attended($, on, { files: { [D1]: inCodex(PLAN_TEXT) } })
  // Its owner's own prompt has met the line (F3.322); the hand-off meets another one.
  expect(w.logs.splice(0).length).toBe(1)
  writesLine(w, 'auto run in Codex since 2026-12-15 13:20', PLAN_TEXT)
  await presses($, w)
  await noteTurn($, w)
  expect([w.clears, prompts(w).at(-1)?.startsWith(`Continue from /repo/${NOTE}`), w.logs]).toEqual([1, true, []])
})

test('codex: Run in background is refused once in the main checkout, its button stays, and the session it then starts asks no more (D13)', async ($, on) => {
  const w = await runSession($, on)
  w.mode = 'auto'
  inWorktree(w)
  const there = (line: string) => writes(w, `${WORKTREE}/${D1}`, WT_MAIN().replace('**Worktree:**', `**Run:** ${line}\n**Worktree:**`))
  there(SINCE)
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  await pane.press({ key: 'run-background' })
  await w.clock.advance(0)
  expect([w.logs, bgCall(w), await buttonsOf(pane)]).toEqual([[], [], ['Run in background']])
  // Why stands beside the button, as for any start that failed.
  expect(await cardText(pane, 'plans')).toContain(`▲ no session builds it × Background session not started: ${SAID()}`)
  await pane.press({ key: 'run-background' })
  await w.clock.advance(0)
  expect([w.logs.filter(line => line.includes('not started')), bgCall(w).length]).toEqual([[], 1])
  // By the command too, for a line of its own.
  there('auto run in Codex since 2026-12-15 13:20')
  expect(await answered($, `run ${D1}`)).toBe(NOT_STARTED('auto run in Codex since 2026-12-15 13:20'))
  await answered($, `run ${D1}`)
  expect(bgCall(w).length).toBe(2)
})

test("codex: a background session's first prompt starts its run over the line: the press that began it has met it (D13)", async ($, on) => {
  const w = await runSession($, on, { env: { HOME, CLAUDE_CONFIG_DIR: '', CLAUDE_JOB_DIR: 'C:\\jobs\\1' }, files: { [D1]: inCodex() } })
  expect(await answered($, `run ${D1}`)).toBe(`Auto run starting: ${D1}.`)
  await w.clock.advance(SETTLE)
  expect([record(w)?.state, w.logs]).toEqual(['running', []])
})

test('codex: the line holds back its own plan alone (D13)', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: UNMARKED.replace('**Approved:** 2026-12-10', `**Approved:** 2026-12-10\n**Run:** ${SINCE}`), [SECOND]: OTHER('Other plan').replace(' (done)', '') } })
  await picks($, w, 'Auto run', {}, 'Build', `How should ${SECOND} be built?`)
  await turn($, w, 'The cockpit starts it.')
  expect([record(w)?.plan, record(w)?.state, w.logs]).toEqual([SECOND, 'running', []])
})

/** What a session says at its start with the pane closed. */
async function wakesTo($: any, on: any, files: Record<string, string>, over: Record<string, unknown> | null = null) {
  const w = world(on, { files })
  setOptions(w, { openAtStart: 'never' })
  if (over !== null) setRuns(w, { '/repo': { ...OLD_RUN, plan: D1, ...over } })
  await sessionStart($, START)
  await w.clock.advance(SETTLE)
  return w
}
const OTHER_PIECE_NOTE = 'docs/dforge/work/2026-12-14-0900-nursery/handoff.md'
const ON_IN_CODEX = (line = SINCE) => `the Run line of "Export orders to CSV" says "${line}" · go on here only once that run is over`
test('codex: with the pane closed a start names the run of a plan that Codex builds, and asks for no Continue of it (F3.322)', async ($, on) => {
  const w = await wakesTo($, on, { [D1]: inCodex(HALF_BUILT) })
  expect(w.logs).toEqual([ON_IN_CODEX()])
})
for (const [what, files, over, line] of [
  ['a handoff of it waits', { ...MIDWAY, [D1]: inCodex(PLAN_TEXT) }, null, ON_IN_CODEX()],
  ['a run of it stopped here', { [D1]: inCodex(PLAN_TEXT) }, {}, ON_IN_CODEX()],
  ["another plan's handoff waits too: that one is named", { [D1]: inCodex(PLAN_TEXT), [NOTE]: NOTE_TEXT, [OTHER_PIECE_NOTE]: NOTE_TEXT }, null, '1 handoff waits here · /dforge:cockpit resume'],
  ['nothing of it waits', { [D1]: inCodex(PLAN_TEXT) }, null, null],
  ['its line says that the run stopped', { [D1]: inCodex(HALF_BUILT, 'stopped 2026-12-15 13:20 — no progress') }, null, 'phase 3 of "Export orders to CSV" is marked as being built here · not in another terminal? Say Continue 2026-12-10-export-csv'],
] as [string, Record<string, string>, Record<string, unknown> | null, string | null][])
  test(`codex: the line of a start with the pane closed where ${what} (F3.322)`, async ($, on) => {
    expect((await wakesTo($, on, files, over)).logs).toEqual(line === null ? [] : [line])
  })

/** What the owner reads and what goes in beside the prompt that they typed. */
const hears = async ($: any, w: World, text: string) => {
  w.logs.length = 0
  const { context = [] } = (await $.prompt.submit({ text, origin: { kind: 'composer' } } as any)) as any
  return [[...w.logs], context]
}
const ASKS_FIRST = (line = SINCE) => [[`the plan's Run line says "${line}": this one asks you before it changes a file.`], [`dforge: the plan's Run line says "${line}". Say so and ask the owner before you change a file.`]]
test('codex: a typed Continue or Build of a plan that Codex builds has the session ask first, once for each line (F3.322)', async ($, on) => {
  const w = await runSession($, on, { files: { ...MIDWAY, [D1]: inCodex(PLAN_TEXT) } })
  await w.clock.advance(SETTLE)
  expect(await hears($, w, `Plan ${D1} with dforge:planning`)).toEqual([[], []])
  expect(await hears($, w, ROW)).toEqual(ASKS_FIRST())
  expect(await hears($, w, `Continue ${D1}`)).toEqual([[], []])
  const later = 'auto run in Codex since 2026-12-15 13:20'
  writesLine(w, later, PLAN_TEXT)
  expect(await hears($, w, `Build ${D1}`)).toEqual(ASKS_FIRST(later))
  // The owner has met the line: a press asks no more either.
  expect(await resumes($, w)).toBe(`Clearing, then: ${ROW}`)
})

test('codex: the Plans card asks for no Continue of a phase that Codex has in hand (F3.322)', async ($, on) => {
  const w = world(on, { files: { [D1]: inCodex(HALF_BUILT) }, startedAt: NOW })
  await sessionStart($, START)
  const card = await cardText(await paneOf($), 'plans')
  expect(card).toContain(`Its Run line says "${SINCE}".`)
  expect(card).not.toContain('Say: Continue')
})
