import type { CommandRunInput } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { claimName, claimText, mergeClaimName, mergeClaimWords, mergeLostWords, mergeTakenWords, mergeTurnWords, moreTurnWords, closeWhereWords } from './claims.mjs'
import { landingName } from './landing.mjs'
import { PALETTES, paint } from './palette.mjs'
import { BACKGROUND_WHY, NUDGE, PLANNING_LINE } from './run.mjs'
import type { World, Given, Branch } from './register.fixture'
import {
  norm, NOW, FOLDER, PLAN_TEXT, NOTE_TEXT, REPORT_TEXT, FINISHED_REPORT, CLOSED, UNMARKED, OTHER, D1, NOTE, REPORT, SECOND, HOME, detect, status, CLEAN,
  actsOf, world, START, TURN, clock, sessionStart, turnEnd, run, PANE, SURFACES, WIDTHS, real, merged, words, itemRowsOf, rowText, headline, label, place, opened,
  expectState, start, DAY, passes, ends, background, leaves, moved, shownTitle, past, remind, remindPlain, CSV, mainStep, crossesAgain, MINUTE, shell,
  ownerTypes, FIRST_PROMPT, NEXT_PROMPT, READY, LABELS, QUESTION, record, prompts, SETTLE, runSession, says, turn, builtNo, builds, wholeNote, picks,
  optionOf, isSentBack, started, answered, asked, changed, owners, DEAD, itsWork, askText, named, RUN, paneOf, BUILT_IN, WORKTREE, IN_WORKTREE,
  START_THERE, recordAt, makesWorktree, stands, losesWorktree, WHERE, PLACES, WHERE_ASKED, ELSEWHERE_SAID, picksWhere, startedThere, BG_PIECE, BG_REST,
  BG_HEAD, BG_CONTEXT, BG_FAILED, undriven, BG_PLACES, WORK, PIECE, PIECE_PLAN, PIECE_NOTE, STUDIO, ON, HERE, IN_THE_WAY, put, buttonsOf, sends, OLD_RUN,
  oldRunSession, settles, runsOf, SPELLED, LIVE_THERE, claims, next, changes, starts, stopsWith, uncommitted, commits, presses, notes, without, asks,
  WT_ARGV, WT_STARTED, bgCall, WT_MAIN, inWorktree, BG_SESSION, wtRows, MAIN_COPY, WT_COPY, placedAt, LAND, MERGE_CLAIM, THEIRS, cardText, claimOf, closes,
  landing, pressKey, BUILT_OTHER, CHILD, RM_PIECE, RM_FOLDER, RM_BRANCH, RM_ASIDE, gits, gitSays, looseIn, removable, REMOVED, LANDED, PORCELAIN, told, lands, set_builtNo,
  setRuns, linked, pickedOf, runsFileOf, setPicked, setSizes, sizesOf, eachSecond, handRow, handButtons, setOptions, READ_AGAIN, NOT_TOLD, HALF_BUILT,
} from './register.fixture'


for (const [what, over] of [
  ['killed in a turn, as 6.7.0 left it', { state: 'running' }],
  ['waiting on its owner when it was killed', { state: 'waiting', waitingFor: 'permission prompt' }],
  ['dead in the turn after its stop', { state: 'stopped', kind: 'owner', isTurnOn: true }],
  ['stopped with no list', { state: 'stopped', kind: 'cockpit' }],
] as [string, Record<string, unknown>][]) {
  test(`U1: a session ${what}: Go on asks whose the files are, and carries each answer out`, async ($, on) => {
    const w = await runSession($, on, { status: changed('src/a.ts', 'src/half.ts', 'src/notes.ts') })
    for (const [key, theirs] of [
      ['run-theirs', []],
      ['run-mine', ['src/half.ts', 'src/notes.ts']],
    ] as const) {
      setRuns(w, { '/repo': { ...DEAD, ...over } })
      w.status = changed('src/a.ts', 'src/half.ts', 'src/notes.ts')
      const pane = await asked($, w)
      expect(await named(pane)).toEqual(['src/half.ts', 'src/notes.ts'])
      for (const none of ['run-fresh', 'run-here']) expect(await pane.find({ key: none })).toBe(undefined)
      // What changes between the question and the press is the owner's.
      w.status = changed('src/a.ts', 'src/half.ts', 'src/notes.ts', 'src/late.ts')
      await pane.press({ key })
      await w.clock.advance(SETTLE)
      expect(prompts(w).at(-1)).toBe(`${FIRST_PROMPT}\n${owners('src/a.ts', ...theirs, 'src/late.ts')}\n${itsWork}`)
      expect(record(w)).toMatchObject({ state: 'running', ownerFiles: ['src/a.ts', ...theirs, 'src/late.ts'] })
      expect('leftFiles' in record(w)).toBe(false)
      await pane.unmount()
    }
  })
}

test('U1: at 56 and at 40 columns, and Cancel or Escape changes nothing', async ($, on) => {
  const w = await runSession($, on, { status: changed('src/half.ts', 'src/notes.ts') })
  setRuns(w, { '/repo': { ...DEAD, state: 'stopped', kind: 'closed', ownerFiles: [] } })
  for (const columns of WIDTHS) {
    await answered($, 'run')
    const pane = await $.ui.mount({ ...PANE(columns), surface: 'terminal' })
    const rows = await askText(pane)
    expect(rows.slice(5)).toEqual(
      columns === 56
        ? ['auto mode', '', '▲ The last session ended without saying which of these', 'files are its work:', '  src/half.ts', '  src/notes.ts', "The run's work: the next session takes them up and", 'commits them. Mine: it leaves them alone, and stops if', 'it needs one. Some of each? Commit or stash yours first,', 'then ask again.', 'This conversation is cleared first; /resume brings it', 'back.', '', "[The run's work]  [Mine]  [Cancel]"]
        : expect.any(Array),
    )
    expect(rows.at(-1)).toBe("[The run's work]  [Mine]  [Cancel]")
    // The title's row has the frame of `[Back]` here, which the pane does not draw; R2 of the pictures holds its width.
    for (const row of rows.slice(1)) expect(row.length <= columns).toBe(true)
    await pane.press({ key: 'run-cancel' })
    await pane.unmount()
  }
  expect([w.clears, record(w).state, 'leftFiles' in record(w)]).toEqual([0, 'stopped', false])
})

test("U1: a session whose end was cut off before its files were listed is asked about", async ($, on) => {
  const w = await started($, on)
  w.hold = new Promise(() => {})
  const ending = $.session.end({ reason: 'other', sessionId: w.sessionId, resume: { id: w.sessionId } } as any)
  await w.clock.advance(6000)
  await ending
  expect([record(w).state, record(w).kind, record(w).leftFiles]).toEqual(['stopped', 'closed', undefined])
  w.hold = null
  w.status = changed('src/half.ts')
  expect(await named(await asked($, w))).toEqual(['src/half.ts'])
})

test("U1: The run's work after a hand-off is said to be the run's, which its note does not know", async ($, on) => {
  const w = await runSession($, on, { status: changed('src/half.ts') })
  setRuns(w, { '/repo': { ...DEAD, ownerFiles: [], state: 'stopped', kind: 'cap', cap: 1 } })
  const pane = await asked($, w)
  await pane.press({ key: 'run-theirs' })
  await w.clock.advance(SETTLE)
  expect(prompts(w).at(-1)).toBe(`${FIRST_PROMPT}\n${itsWork}`)
  expect([record(w).state, record(w).cap]).toEqual(['running', 4])
})

for (const [key, theirs, left] of [
  ['run-mine', ['src/half.ts', 'src/notes.ts'], []],
  ['run-theirs', [], ['src/half.ts', 'src/notes.ts']],
] as const) {
  test(`U1: a list that reaches the record before the press does not outvote the owner's answer, ${key}`, async ($, on) => {
    const w = await runSession($, on, { status: changed('src/half.ts', 'src/notes.ts') })
    const stopped = { ...DEAD, state: 'stopped', kind: 'owner', ownerFiles: [] }
    for (const failClears of [2, 0]) {
      setRuns(w, { '/repo': stopped })
      w.status = changed('src/half.ts', 'src/notes.ts')
      const pane = await asked($, w)
      expect(await named(pane)).toEqual(['src/half.ts', 'src/notes.ts'])
      // Its terminal lists everything as it finds the run stopped by another one.
      setRuns(w, { '/repo': { ...stopped, leftFiles: ['src/half.ts', 'src/notes.ts'] } })
      w.status = changed('src/half.ts', 'src/notes.ts', 'src/late.ts')
      w.failClears = failClears
      await pane.press({ key })
      await w.clock.advance(5000)
      // A clear that is refused keeps the answer: the list alone would not ask again.
      if (failClears > 0) expect(record(w)).toEqual({ ...stopped, leftFiles: [...left] })
      else expect(record(w)).toMatchObject({ state: 'running', ownerFiles: [...theirs, 'src/late.ts'] })
      await pane.unmount()
    }
  })
}

test('U1: an answer about a session that another one has followed is asked for again', async ($, on) => {
  const w = await runSession($, on, { status: changed('src/half.ts') })
  const stopped = { ...DEAD, state: 'stopped', kind: 'owner', ownerFiles: [] }
  setRuns(w, { '/repo': stopped })
  const pane = await asked($, w)
  const later = { ...stopped, owner: 'later', sessions: [{ id: 'gone' }, { id: 'later' }], leftFiles: ['src/half.ts'] }
  setRuns(w, { '/repo': later })
  await pane.press({ key: 'run-mine' })
  await w.clock.advance(SETTLE)
  expect([w.logs.at(-1), w.clears, record(w)]).toEqual(['Auto run not started: the run is no longer the one you were asked about. Ask again.', 0, later])
})

test('U1: refused clear: the run stays stopped and asks again', async ($, on) => {
  const w = await runSession($, on, { status: changed('src/half.ts') })
  setRuns(w, { '/repo': { ...DEAD, state: 'stopped', kind: 'closed' } })
  w.failClears = 2
  const pane = await asked($, w)
  await pane.press({ key: 'run-mine' })
  await w.clock.advance(5000)
  expect(record(w)).toEqual({ ...DEAD, state: 'stopped', kind: 'closed' })
  await answered($, 'run')
  expect(await named(pane)).toEqual(['src/half.ts'])
})

for (const [what, untracked] of [
  ['listed by the engine', ['web/app.ts', 'web/new/mine.ts', 'other/x.ts']],
  ['read from the folder', null],
] as const) {
  test(`U1: an untracked folder is named by its files, ${what}`, async ($, on) => {
    const files = { [D1]: UNMARKED, 'web/app.ts': 'x', 'web/new/mine.ts': 'x' }
    const w = await runSession($, on, { files, untracked: untracked === null ? null : [...untracked], status: { changes: [{ path: 'web/', state: 'untracked' }], unpublished: 0 } })
    setRuns(w, { '/repo': { ...DEAD, state: 'stopped', kind: 'closed', ownerFiles: ['web/app.ts'] } })
    const pane = await asked($, w)
    expect(await named(pane)).toEqual(['web/new/mine.ts'])
    await pane.press({ key: 'run-mine' })
    await w.clock.advance(SETTLE)
    expect(record(w).ownerFiles).toEqual(['web/app.ts', 'web/new/mine.ts'])
  })
}

test('U1: a folder of more than 200 files is named with their number, and so is a repository of its own', async ($, on) => {
  const big = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`web/f${i}.ts`, 'x']))
  const files = { [D1]: UNMARKED, ...big, 'nested/.git/HEAD': 'x', 'nested/a.ts': 'x' }
  const status = { changes: [{ path: 'web/', state: 'untracked' }, { path: 'nested/', state: 'untracked' }], unpublished: 0 }
  const w = await runSession($, on, { files, status })
  setRuns(w, { '/repo': { ...DEAD, state: 'stopped', kind: 'closed', ownerFiles: [] } })
  const pane = await asked($, w)
  expect(await named(pane)).toEqual(['web/ (201 files)', 'nested/'])
  await pane.press({ key: 'run-mine' })
  await w.clock.advance(SETTLE)
  expect(record(w).ownerFiles).toEqual(['web/', 'nested/'])
})

test('D16: the worktree\'s own cockpit shows the plan, its phases and its run; closed, it shows no more', async ($, on) => {
  const w = world(on)
  makesWorktree(w, UNMARKED, PLAN_TEXT)
  stands(w, WORKTREE)
  await sessionStart($, START)
  const pane = await paneOf($)
  expect(await headline(pane, 'plans')).toBe('2 of 4')
  expect((await itemRowsOf(pane, 'plans-row-')).flat()).toContainEqual({ button: 'Auto run', runs: null })
  losesWorktree(w)
  stands(w, '/repo')
  w.files[`/repo/${D1}`] = { text: CLOSED(IN_WORKTREE(PLAN_TEXT), '2026-12-14 — given up'), mtimeMs: NOW + 99 }
  await w.clock.advance(1000)
  expect(await rowText(pane, 'plans')).toEqual(['Say what you want to build.'])
})

test('D16: a plan built elsewhere draws no run of this checkout, is due no hand-off, and the model is not reminded of it', async ($, on) => {
  const w = world(on, { tokens: 560_000 })
  makesWorktree(w, PLAN_TEXT)
  setRuns(w, { '/repo': { ...RUN, owner: 'else' }, [WORKTREE]: { ...RUN, owner: 'else' } })
  await sessionStart($, START)
  await w.clock.advance(1000)
  const pane = await paneOf($)
  expect((await itemRowsOf(pane, 'plans-row-')).flat().filter(one => !Array.isArray(one))).toEqual([])
  expect((await rowText(pane, 'plans')).some(row => row.includes('auto run'))).toBe(false)
  expect(await handRow(pane)).toEqual(['▲ handoff due'])
  await mainStep($)
  expect(w.said()).toEqual([remindPlain('560k', '500k')])
  stands(w, WORKTREE)
  await crossesAgain($, w)
  expect(w.said()).toEqual([remindPlain('560k', '500k'), remind('560k', '500k', `"${CSV}"`)])
})

test('worktree: Where first: Auto run picked in a session opened in the worktree starts there, and leaves the main checkout alone', async ($, on) => {
  const w = await startedThere($, on)
  expect(w.toasts).toEqual([])
  expect([w.clears, prompts(w)]).toEqual([1, [FIRST_PROMPT]])
  expect(recordAt(w, WORKTREE)).toMatchObject({ plan: D1, owner: 'n1', state: 'running', planned: 3 })
  expect(record(w)).toBe(null)
  // Its hand-off stays there.
  await turn($, w, READY, 'answer', () => {
    w.files[`${WORKTREE}/${D1}`] = { text: IN_WORKTREE(PLAN_TEXT), mtimeMs: NOW + 50 }
    w.files[`${WORKTREE}/${NOTE}`] = { text: wholeNote(w, D1, WORKTREE), mtimeMs: NOW + 30 * DAY }
  })
  expect([prompts(w).at(-1), recordAt(w, WORKTREE).owner]).toEqual([NEXT_PROMPT, 'n2'])
})

test('worktree: Where first: Build and Where together go back as Where alone; a pick of New worktree that passes sets no wish and starts nothing', async ($, on) => {
  const w = await runSession($, on)
  for (const label of ['Auto run', 'New session']) {
    const [first, second, third] = await picksWhere($, w, label, 'New worktree')
    for (const sent of [first, second]) expect([isSentBack(sent, 'Ask "Build" only after "This checkout".'), sent.deny.includes(`- Header "Where", the question "${WHERE}"`), sent.deny.includes('Header "Build"')]).toEqual([true, true, false])
    expect([third.deny, third.context]).toEqual([undefined, [ELSEWHERE_SAID]])
    await turn($, w, `cd '${WORKTREE}'; claude 'Ask how ${D1} is built (dforge:planning §5).'`)
    expect([w.logs, w.toasts, w.clears, w.prompts, runsOf(w)]).toEqual([[], [], 0, [], {}])
  }
  // Made, and this session moved there all the same: still nothing starts from the pick.
  await picksWhere($, w, 'Auto run', 'New worktree')
  makesWorktree(w)
  stands(w, WORKTREE)
  await turn($, w, 'The worktree is made.')
  expect([w.clears, w.prompts, runsOf(w)]).toEqual([0, [], {}])
})

test('worktree: Where first: Where alone passes and starts nothing; Build alone after This checkout starts here, New session in the worktree builds there', async ($, on) => {
  const w = await runSession($, on)
  for (const where of ['This checkout', 'New worktree']) {
    const called = await picks($, w, where, {}, 'Where', WHERE, PLACES)
    // New worktree: the words of D2 (plan 2026-12-21-2012-worktrees); no worktree is made, so its Stop moves nothing.
    expect([called.deny, called.context]).toEqual([undefined, where === 'New worktree' ? [ELSEWHERE_SAID] : undefined])
  }
  await turn($, w, 'Asked.')
  expect(w.enters).toEqual([])
  expect([w.clears, runsOf(w)]).toEqual([0, {}])
  // An answer of the owner's own for where, in the third dialog, starts nothing and says so.
  await picksWhere($, w, 'Auto run', 'in ../orders-2, please')
  await turn($, w, 'Done.')
  expect([w.clears, w.logs.at(-1)]).toEqual([0, 'Auto run not started: the question was not in the words the cockpit reads. Start it with /dforge:cockpit run.'])
  await picks($, w, 'Auto run')
  await turn($, w, 'Done.')
  expect([w.clears, record(w).state]).toEqual([1, 'running'])
})

test('worktree: Where first: New session picked in a session opened in the worktree builds there', async ($, on) => {
  const w = await runSession($, on)
  makesWorktree(w)
  stands(w, WORKTREE)
  await picks($, w, 'New session')
  await turn($, w, 'The cockpit starts it.')
  expect([w.clears, prompts(w)]).toEqual([1, [`Build ${D1} (dforge:using-dforge).`]])
})

test('background: Where and run <plan> — a Background pick sets no wish and has the model make the worktree; with none made the Stop starts nothing', async ($, on) => {
  const w = await runSession($, on)
  for (const mode of ['bypassPermissions', 'acceptEdits', 'auto', 'default', 'plan', 'dontAsk']) {
    w.mode = mode
    const called = await picks($, w, 'Background (Recommended)', {}, 'Where', WHERE, BG_PLACES)
    expect([mode, called.deny, called.context ?? []]).toEqual([mode, undefined, [BG_CONTEXT]])
    expect(await stopsWith($, [], 'Not made.')).toBe(undefined)
    await turn($, w, 'Not made.')
    expect([w.clears, w.prompts, w.logs, w.toasts, runsOf(w), w.bgCalls]).toEqual([0, [], [], [], {}, []])
  }
  // Asked with Build at the third dialog, which passes as it is: Background still starts nothing.
  w.mode = 'bypassPermissions'
  const questions = [{ question: QUESTION, header: 'Build', multiSelect: false, options: LABELS.map(optionOf) }, { ...WHERE_ASKED, options: BG_PLACES.map(optionOf) }]
  w.dialog = { questions, answers: { [QUESTION]: 'Auto run', [WHERE]: 'Background (Recommended)' } }
  await says($, w, 'busy')
  const calls: any[] = []
  for (let n = 0; n < 3; n += 1) calls.push(await $.tool.call({ tool: 'AskUserQuestion', questions }))
  expect([typeof calls[0].deny, calls[2].deny, (calls[2].context ?? []).map(undriven)[0]?.startsWith(BG_HEAD)]).toEqual(['string', undefined, true])
  await turn($, w, 'The line.')
  expect([w.clears, runsOf(w)]).toEqual([0, {}])
  // A Where without Background, or with other words for it, goes back with the cockpit's.
  for (const options of [['This checkout', 'New worktree'].map(optionOf), BG_PLACES.map(label => ({ label, description: 'x' }))]) {
    w.dialog = { questions: [{ ...WHERE_ASKED, options }], answers: { [WHERE]: 'This checkout' } }
    await says($, w, 'busy')
    const sent = await $.tool.call({ tool: 'AskUserQuestion', questions: [{ ...WHERE_ASKED, options }] })
    expect(isSentBack(sent, `"Background" with the description "${BACKGROUND_WHY}", word for word.`)).toBe(true)
    await turn($, w, 'Asked again.')
  }
})

test('background: Where and run <plan> — a design\'s part has Background first: another order goes back, Background first passes (Verify F9)', async ($, on) => {
  const w = await runSession($, on)
  w.files[`/repo/${D1}`] = { text: PLAN_TEXT.replace('**Approved:** 2026-12-10', '**Design:** docs/dforge/work/2026-12-09-orders/design.md · part 1 of 2\n**Approved:** 2026-12-10'), mtimeMs: NOW + 1 }
  const plain = ['This checkout (Recommended)', 'New worktree', 'Background']
  w.dialog = { questions: [{ ...WHERE_ASKED, options: plain.map(optionOf) }], answers: { [WHERE]: 'This checkout (Recommended)' } }
  await says($, w, 'busy')
  const sent = await $.tool.call({ tool: 'AskUserQuestion', questions: [{ ...WHERE_ASKED, options: plain.map(optionOf) }] })
  expect(isSentBack(sent, 'For a design\'s part "Background" comes first, the recommended one.')).toBe(true)
  await turn($, w, 'Asked again.')
  const called = await picks($, w, 'Background (Recommended)', {}, 'Where', WHERE, BG_PLACES)
  expect([called.deny, called.context ?? []]).toEqual([undefined, [BG_CONTEXT]])
})

test('background: Where and run <plan> — with CLAUDE_CONFIG_DIR set a start that failed names the profile and gives a line for each shell', async ($, on) => {
  const w = await runSession($, on, { env: { HOME, CLAUDE_CONFIG_DIR: 'C:\\Users\\me\\.claude-work' } })
  w.mode = 'bypassPermissions'
  await picks($, w, 'Background (Recommended)', {}, 'Where', WHERE, BG_PLACES)
  makesWorktree(w)
  w.bgAnswer = { exitCode: 1, stdout: '', stderr: 'Starting background service…\nnot logged in' }
  const [said, bash, ps] = undriven(await stopsWith($, [], 'Made.')).split('\n')
  expect(said).toBe(`${BG_FAILED('not logged in')} these two lines, last, each alone in backticks, bash first, then PowerShell, and say the rest as background.md says, the profile too: this session's is C:/Users/me/.claude-work, which the lines start; a plain claude may start another profile, and the run with it; claude agents, claude attach and claude stop too need that profile, set as the lines set it.`)
  expect([bash, ps]).toEqual([
    `cd '/repo/.claude/worktrees/${BG_PIECE}' && CLAUDE_CONFIG_DIR='C:/Users/me/.claude-work' command claude ${BG_REST('bypassPermissions')}`,
    `cd '/repo/.claude/worktrees/${BG_PIECE}'; $env:CLAUDE_CONFIG_DIR='C:/Users/me/.claude-work'; claude.exe ${BG_REST('bypassPermissions')}`,
  ])
})

for (const isBusy of [false, true]) {
  test(`background: Where and run <plan> — /dforge:cockpit run <plan> as a first prompt starts that plan's run with no model turn, the session ${isBusy ? 'idle only after it' : 'idle'}`, async ($, on) => {
    const w = await runSession($, on)
    if (isBusy) await says($, w, 'busy')
    expect(await answered($, `run ${D1}`)).toBe(`Auto run starting: ${D1}.`)
    await w.clock.advance(SETTLE)
    if (isBusy) {
      expect([w.clears, record(w)]).toEqual([0, null])
      await says($, w, 'idle')
      await w.clock.advance(SETTLE)
    }
    expect([isBusy, w.clears, prompts(w), w.logs]).toEqual([isBusy, 1, [FIRST_PROMPT], []])
    expect(record(w)).toMatchObject({ plan: D1, state: 'running' })
  })
}

test('background: Where and run <plan> — the command refuses as the pick does, and plain run is as it was', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: UNMARKED.replace('**Approved:** 2026-12-10\n', '') } })
  expect(await answered($, `run ${D1}`)).toBe('Auto run not started: Not approved.')
  put(w, D1, CLOSED(UNMARKED, '2026-12-14 — given up'))
  expect(await answered($, `run ${D1}`)).toBe('Auto run not started: It is closed.')
  put(w, D1, UNMARKED)
  makesWorktree(w)
  // A plan a worktree of this main checkout builds starts its background session there (plan 2026-12-21-2012-worktrees, D1).
  expect(undriven(await answered($, `run ${D1}`))).toBe(`Background session 5f3a9c1e started in ${WORKTREE}, in auto mode: its run shows in the Plans card; claude attach 5f3a9c1e shows it, claude stop 5f3a9c1e stops it.`)
  w.agentsList = [{ cwd: WORKTREE, kind: 'background', sessionId: '5f3a9c1e-0000', status: 'busy' }]
  expect(undriven(await answered($, `run ${D1}`))).toBe(`Auto run not started: session 5f3a9c1e already stands in ${WORKTREE}.`)
  expect(w.bgCalls.length).toBe(1)
  w.agentsList = []
  expect(await answered($, `run ${FOLDER}/2026-12-11-nothing.md`)).toBe(`Auto run not started: ${FOLDER}/2026-12-11-nothing.md cannot be read.`)
  expect(await answered($, 'run notes.md')).toBe('Usage: /dforge:cockpit [settings | run [<plan>] | stop | resume | handoff | deferred]')
  await w.clock.advance(SETTLE)
  expect([w.clears, runsOf(w)]).toEqual([0, {}])
})

test('background: Where and run <plan> — two sessions in two checkouts write their run records at the same moment, and both stand (D7)', async ($, on) => {
  const other = '/repo/.claude/worktrees/2026-12-19-1400-other'
  const theirs = { ...RUN, plan: `${WORK}/2026-12-19-1400-other/plan.md`, owner: 'other', sessions: [{ id: 'other' }] }
  const w = await runSession($, on)
  w.dirs.add(other)
  setRuns(w, { [other]: theirs })
  // The other session writes its record between this one's reading and its write: each checkout has a file of its own.
  let isWritten = false
  w.failProject = runs => {
    if (!isWritten && runs['/repo'] !== undefined) {
      isWritten = true
      setRuns(w, { ...runsOf(w), [other]: { ...theirs, phasesDone: 3 } })
    }
    return false
  }
  expect(await answered($, `run ${D1}`)).toBe(`Auto run starting: ${D1}.`)
  await w.clock.advance(SETTLE)
  expect(isWritten).toBe(true)
  expect([recordAt(w, other)?.phasesDone, recordAt(w, other)?.owner, record(w)?.plan, record(w)?.state]).toEqual([3, 'other', D1, 'running'])
})

test("D16: a run finished here does not hold back one in a worktree, and each checkout keeps its own", async ($, on) => {
  const w = await started($, on, { files: { [D1]: UNMARKED, [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } } })
  await turn($, w, 'Verified.', 'answer', () => (w.files[`/repo/${REPORT}`] = { text: REPORT_TEXT, mtimeMs: NOW }))
  expect(record(w).state).toBe('finished')
  delete w.files[`/repo/${REPORT}`]
  makesWorktree(w)
  stands(w, WORKTREE)
  // There the plan has no run yet, whatever this session still holds.
  await $.command.run(run())
  await w.clock.advance(1000)
  const pane = await paneOf($)
  expect((await itemRowsOf(pane, 'plans-row-')).flat().flatMap(one => (Array.isArray(one) ? [] : [one.button]))).toEqual(['Auto run'])
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([record(w).state, record(w).owner]).toEqual(['finished', 'n1'])
  expect(recordAt(w, WORKTREE)).toMatchObject({ state: 'running', owner: 'n2' })
  expect(w.line).toBe('dforge auto run · session 1 of 3')
})

test("D16: a session that left the run's checkout stops the run; only a fresh session, from that checkout, goes on", async ($, on) => {
  const w = await startedThere($, on)
  await turn($, w, READY, 'answer', () => {
    w.files[`${WORKTREE}/${D1}`] = { text: IN_WORKTREE(PLAN_TEXT), mtimeMs: NOW + 50 }
    w.files[`${WORKTREE}/${NOTE}`] = { text: NOTE_TEXT, mtimeMs: NOW + 30 * DAY }
    stands(w, '/repo')
  })
  expect([w.clears, recordAt(w, WORKTREE).state, recordAt(w, WORKTREE).kind]).toEqual([1, 'stopped', 'moved'])
  expect(w.line).toBe("dforge auto run stopped: its session left the run's checkout · go on with /dforge:cockpit run")
  // Here the words are about this checkout's plan, and nothing is started.
  expect(await answered($, 'run')).toBe(START_THERE)
  expect(record(w)).toBe(null)
  stands(w, WORKTREE)
  const pane = await asked($, w)
  expect(await pane.find({ key: 'run-here' })).toBe(undefined)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([w.clears, recordAt(w, WORKTREE).state, recordAt(w, WORKTREE).owner]).toEqual([2, 'running', 'n2'])
  expect(prompts(w).at(-1)).toContain(NEXT_PROMPT)
})

test("D16: Go on, pressed and then the session gone from the run's checkout, starts nothing and says why", async ($, on) => {
  const w = await startedThere($, on)
  await turn($, w, 'Auto run stopped: Needs the key.')
  const pane = await asked($, w)
  stands(w, '/repo')
  await pane.press({ key: 'run-here' })
  await w.clock.advance(SETTLE)
  expect(w.logs.at(-1)).toBe("Auto run not started: its session left the run's checkout.")
  expect([w.clears, w.prompts.length, recordAt(w, WORKTREE).state, recordAt(w, WORKTREE).kind]).toEqual([1, 1, 'stopped', 'moved'])
})

test('D16: while this session builds in a worktree no other run starts from it', async ($, on) => {
  const w = await startedThere($, on)
  stands(w, '/repo')
  w.files[`/repo/${SECOND}`] = { text: OTHER('Other plan'), mtimeMs: NOW }
  await picks($, w, 'Auto run', {}, 'Build', `How should ${SECOND} be built?`)
  await turn($, w, 'The cockpit starts it.')
  expect([w.logs.at(-1), w.clears, record(w)]).toEqual(['Auto run not started: The auto run is on: session 1 of 3.', 1, null])
})

test('D16: from another checkout the stop command still reaches the run this session builds, and forgets it', async ($, on) => {
  const w = await startedThere($, on)
  stands(w, '/repo')
  // A stopped run of this checkout is not offered while this session builds another.
  setRuns(w, { ...runsOf(w), '/repo': { ...RUN, owner: 'gone', state: 'stopped', kind: 'closed' } })
  expect(await answered($, 'run')).toBe('The auto run is on: session 1 of 3.')
  setRuns(w, { [WORKTREE]: recordAt(w, WORKTREE) })
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect([recordAt(w, WORKTREE).state, recordAt(w, WORKTREE).kind]).toEqual(['stopped', 'owner'])
  expect(await answered($, 'stop')).toBe('Auto run dismissed.')
  expect([recordAt(w, WORKTREE), w.line]).toEqual([null, undefined])
})

test('D16: a checkout the engine cannot describe is no lost worktree', async ($, on) => {
  const w = world(on)
  makesWorktree(w, PLAN_TEXT)
  stands(w, WORKTREE)
  w.failVcs = true
  await sessionStart($, START)
  expect(await headline(await paneOf($), 'plans')).toBe('2 of 4')
})

for (const surface of SURFACES) {
  test(`U1, U2 on ${surface}: a plan of another branch, the branch switched under an open pane, then with a worktree of its own`, async ($, on) => {
    const branched = STUDIO(ON('feat/gamed-studio', PLAN_TEXT))
    const w = world(on, { files: { [PIECE_PLAN]: branched }, detect: detect({ branch: 'feat/gamed-studio' }) })
    await start($, surface)
    const mount = () => $.ui.mount({ ...PANE(), surface })
    let pane = await mount()
    expect(await headline(pane, 'plans')).toBe('2 of 4')
    w.detect = detect({ branch: 'main' })
    await w.clock.advance(1000)
    expect(await headline(pane, 'plans')).toBe('on another branch · approved 2026-12-17')
    await pane.unmount()
    await expectState($, surface, 'U1')
    pane = await mount()
    // A detached head is no branch of any plan's.
    w.detect = detect({ branch: null })
    await w.clock.advance(1000)
    expect(await headline(pane, 'plans')).toBe('on another branch · approved 2026-12-17')
    w.detect = detect({ branch: 'feat/gamed-studio' })
    await w.clock.advance(1000)
    expect(await headline(pane, 'plans')).toBe('2 of 4')
    w.detect = detect({ branch: 'main' })
    linked(w, `/repo/.claude/worktrees/${PIECE}`)
    put(w, PIECE_PLAN, STUDIO(ON(`dforge/${PIECE}\n**Worktree:** .claude/worktrees/${PIECE}`, PLAN_TEXT)), NOW + 1)
    await w.clock.advance(1000)
    await pane.unmount()
    await expectState($, surface, 'U2')
  })
}

for (const [where, given] of [['outside Git', { detect: null }], ['a read that fails', { failVcs: true }]] as [string, Given][]) {
  test(`D12: where the engine names no branch the folder alone counts: ${where}`, async ($, on) => {
    world(on, { files: { [PIECE_PLAN]: STUDIO(ON('feat/other', PLAN_TEXT)) }, ...given })
    expect(await headline(await opened($), 'plans')).toBe('2 of 4')
  })
}

test('D12: a plan copied here from another branch gets no run, no due line and no reminder, from anywhere', async ($, on) => {
  const w = world(on, { files: { [PIECE_PLAN]: STUDIO(ON('feat/gamed-studio', UNMARKED)), [PIECE_NOTE]: NOTE_TEXT }, status: CLEAN, tokens: 560_000 })
  w.engine = $
  const pane = await opened($)
  const why = 'Built on feat/gamed-studio: start it there.'
  // Its note has a Resume, which says where the work is (plan 2026-12-20-1505-resume-button, D3).
  expect([await buttonsOf(pane), await handRow(pane), await handButtons(pane)]).toEqual([['Resume'], [], ['Hand off']])
  expect(await answered($, 'run')).toBe(why)
  for (const label of ['Auto run', 'New session']) {
    expect(isSentBack(await picks($, w, label, {}, 'Build', `How should ${PIECE_PLAN} be built?`), `No session can build it here: ${why}`)).toBe(true)
    await turn($, w, 'Asked again.')
    expect([w.toasts, w.clears]).toEqual([[], 0])
  }
  expect(w.said()).toEqual([remindPlain('560k', '500k')])
  w.detect = detect({ branch: 'feat/gamed-studio' })
  await w.clock.advance(60_000)
  await crossesAgain($, w)
  expect(w.said()).toEqual([remindPlain('560k', '500k'), remind('560k', '500k', '"Studio roadmap"')])
})

test('D12: a stopped run whose checkout is on another branch now is not gone on with', async ($, on) => {
  const w = await runSession($, on, { files: { [PIECE_PLAN]: STUDIO(ON(HERE, PLAN_TEXT)), [PIECE_NOTE]: NOTE_TEXT } })
  setRuns(w, { '/repo': { ...RUN, plan: PIECE_PLAN, owner: 'gone', state: 'stopped', kind: 'closed', leftFiles: [] } })
  const pane = await asked($, w)
  w.detect = detect({ branch: 'main' })
  const why = `Built on ${HERE}: start it there.`
  expect(await answered($, 'run')).toBe(why)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([w.logs.at(-1), w.clears, record(w).state]).toEqual([`Auto run not started: ${why}`, 0, 'stopped'])
})

for (const [layout, first] of [['work', PIECE_PLAN], ['plans', D1]] as const) {
  test(`D15: a second start in a checkout is refused from the pane, the command and the question: the first in ${layout}/`, async ($, on) => {
    const second = `${WORK}/2026-12-18-0900-second/plan.md`
    const w = await runSession($, on, { files: { [first]: { text: ON(HERE, PLAN_TEXT), mtimeMs: NOW - 9000 }, [second]: { text: OTHER('Second piece').replace(' (done)', ''), mtimeMs: NOW - 1000 } } })
    const why = `Auto run not started: ${IN_THE_WAY(CSV)}`
    expect(await answered($, 'run')).toBe(why)
    await $.command.run(run())
    await w.clock.advance(1000)
    const pane = await paneOf($)
    expect((await rowText(pane, 'plans'))[0]).toBe('Second piece')
    await pane.press({ key: 'run-ask' })
    expect(w.logs.at(-1)).toBe(why)
    for (const label of ['Auto run', 'New session']) {
      expect(isSentBack(await picks($, w, label, {}, 'Build', `How should ${second} be built?`), `"${CSV}" is being built in this checkout.`)).toBe(true)
      await turn($, w, 'Asked again.')
      expect([w.logs.at(-1), w.clears]).toEqual([why, 0])
    }
    // The first goes on, for it is in hand.
    await picks($, w, 'New session', {}, 'Build', `How should ${first} be built?`)
    await turn($, w, 'The cockpit starts it.')
    expect([w.clears, prompts(w).at(-1)]).toEqual([1, `Build ${first} (dforge:using-dforge).`])
    // Closed, it is in nobody's way.
    put(w, first, CLOSED(ON(HERE, PLAN_TEXT), '2026-12-18 — given up'), NOW + 5)
    await picks($, w, 'Auto run', {}, 'Build', `How should ${second} be built?`)
    await turn($, w, 'The cockpit starts it.')
    expect([w.clears, record(w).plan]).toEqual([2, second])
  })
}

test('D15: two builds in hand both go on, and a plan with no Branch line is in nobody\'s way', async ($, on) => {
  const [a, b] = [`${WORK}/2026-12-17-0900-a/plan.md`, `${WORK}/2026-12-17-0901-b/plan.md`]
  const w = await runSession($, on, { files: { [a]: ON(HERE, OTHER('Plan A')), [b]: ON(HERE, OTHER('Plan B')), [D1]: PLAN_TEXT } })
  for (const path of [a, b]) {
    await picks($, w, 'New session', {}, 'Build', `How should ${path} be built?`)
    await turn($, w, 'The cockpit starts it.')
    expect(prompts(w).at(-1)).toBe(`Build ${path} (dforge:using-dforge).`)
  }
  for (const path of [a, b]) delete w.files[`/repo/${path}`]
  put(w, PIECE_PLAN, STUDIO(UNMARKED))
  await picks($, w, 'New session', {}, 'Build', `How should ${PIECE_PLAN} be built?`)
  await turn($, w, 'The cockpit starts it.')
  expect([w.clears, prompts(w).at(-1)]).toEqual([3, `Build ${PIECE_PLAN} (dforge:using-dforge).`])
})

test('D15, D3: with another plan in the way Where is asked alone, and the session opened in the new worktree starts the second build', async ($, on) => {
  const second = `${WORK}/2026-12-18-0900-second/plan.md`
  const tree = '/repo/.claude/worktrees/2026-12-18-0900-second'
  const w = await runSession($, on, { files: { [D1]: ON(HERE, PLAN_TEXT), [second]: OTHER('Second piece').replace(' (done)', '') } })
  const where = `"${CSV}" is being built in this checkout. Where should ${second} be built?`
  for (const answer of ['Not now', 'New worktree']) {
    const called = await picks($, w, answer, {}, 'Where', where, ['Background', 'New worktree', 'Not now'])
    expect(called.deny).toBeUndefined()
    await turn($, w, 'Nothing starts here.')
    expect([w.clears, w.toasts, runsOf(w)]).toEqual([0, [], {}])
  }
  // The worktree has the docs that Git tracks, the first plan with its line among them.
  put(w, `${tree}/${D1}`, ON(HERE, PLAN_TEXT))
  put(w, `${tree}/${second}`, ON('dforge/2026-12-18-0900-second', OTHER('Second piece').replace(' (done)', '')))
  linked(w, tree)
  w.sessionRoot = tree
  w.detect = (path: string) => (norm(path).startsWith(tree) ? detect({ root: tree, mainRoot: '/repo', branch: 'dforge/2026-12-18-0900-second' }) : detect({ mainRoot: '/repo' }))
  await picks($, w, 'Auto run', {}, 'Build', `How should ${second} be built?`)
  await turn($, w, 'The cockpit starts it.')
  expect([w.toasts, w.clears, recordAt(w, tree)?.plan]).toEqual([[], 1, second])
})

// What an older dforge keeps in its profile's store stands under the checkout's path as each session of it spelled that.

test('one checkout, two spellings: a live run kept under the other blocks a start, and is stopped and dismissed under its own key', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: UNMARKED, [SECOND]: OTHER('Other plan') }, sessionRoot: 'D:/repo', detect: SPELLED })
  w.stored.runs = { 'd:/repo': { ...LIVE_THERE, stampedAt: w.clock.now() } }
  expect(await answered($, `run ${D1}`)).toBe('Auto run not started: A run is on in another session.')
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect(Object.entries(w.stored.runs as Record<string, any>).map(([at, one]) => [at, one.state, one.kind])).toEqual([['d:/repo', 'stopped', 'owner']])
  // Its session says nothing more: three minutes on, it is dead.
  await w.clock.advance(4 * MINUTE)
  expect(await answered($, 'stop')).toBe('Auto run dismissed.')
  expect([w.stored.runs, w.clears]).toEqual([{}, 0])
})

test('one checkout, two spellings: of two records the live one is shown, else the latest, and the other once that is dismissed', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: UNMARKED, [SECOND]: OTHER('Other plan') }, sessionRoot: 'D:/repo', detect: SPELLED })
  const mine = { ...OLD_RUN, plan: D1, stampedAt: NOW - 120_000 }
  w.stored.runs = { 'D:/repo': mine, 'd:/repo': { ...LIVE_THERE, stampedAt: NOW - 60_000 } }
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  const stored = w.stored.runs as Record<string, any>
  expect([stored['d:/repo'].state, stored['D:/repo']]).toEqual(['stopped', mine])
  // Its session says nothing more: three minutes on, it is dead.
  await w.clock.advance(4 * MINUTE)
  expect(await answered($, 'stop')).toBe('Auto run dismissed.')
  expect(w.stored.runs).toEqual({ 'D:/repo': mine })
  expect(await answered($, 'stop')).toBe('Auto run dismissed.')
  expect(w.stored.runs).toEqual({})
})

test('one checkout, two spellings: a run kept under the other is set aside, into the project\'s file, and taken back', async ($, on) => {
  const w = await oldRunSession($, on, { sessionRoot: 'D:/repo', detect: SPELLED })
  setRuns(w, {})
  w.stored.runs = { 'd:/repo': OLD_RUN }
  w.cockpitSays = 'Set it aside'
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  expect(Object.entries(runsOf(w)).map(([at, one]) => [at, one.plan, one.state]).sort()).toEqual([['/repo', D1, 'running'], [`/repo#aside:${SECOND}`, SECOND, 'stopped']].sort())
  expect(w.stored.runs).toEqual({})
  put(w, REPORT, REPORT_TEXT)
  await settles($, w, 'Verified.')
  await picks($, w, 'Auto run', {}, 'Build', `How should ${SECOND} be built?`)
  await settles($, w, 'The cockpit starts it.')
  expect(Object.entries(runsOf(w)).map(([at, one]) => [at, one.plan, one.state])).toEqual([['/repo', SECOND, 'running']])
})

test('one checkout, two spellings: a run set aside under the other is dismissed in Plans, and goes when its plan is closed, once a day has passed over it', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT }, sessionRoot: 'D:/repo', detect: SPELLED })
  const key = `d:/repo#aside:${D1}`
  w.stored.runs = { [key]: { ...OLD_RUN, plan: D1 } }
  const pane = await opened($)
  await pane.press({ key: 'run-dismiss' })
  await w.clock.advance(0)
  expect(w.stored.runs).toEqual({})
  w.stored.runs = { [key]: { ...OLD_RUN, plan: D1 } }
  put(w, D1, CLOSED(PLAN_TEXT, '2026-12-15 — done'))
  await w.clock.advance(2000)
  // Its session may only be asleep: by itself the cockpit takes nothing from it before.
  expect(Object.keys(w.stored.runs as object)).toEqual([key])
  w.stored.runs = { [key]: { ...OLD_RUN, plan: D1, stampedAt: NOW - DAY } }
  put(w, D1, CLOSED(PLAN_TEXT, '2026-12-15 — done and landed'))
  await w.clock.advance(2000)
  expect([w.stored.runs, runsOf(w), w.logs.at(-1)]).toEqual([{}, {}, `the auto run of "${CSV}" is over: its plan is closed.`])
})

test('one checkout, two spellings: the chosen plan is one for both, and the root is where the folder really is', async ($, on) => {
  const w = world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: OTHER('Other plan') }, sessionRoot: 'd:/link', detect: SPELLED, real: { '/link': 'D:\\repo' } })
  w.dirs.add('/link').add('/link/.git')
  w.stored.plans = { 'd:/repo': SECOND }
  const pane = await opened($)
  expect(await shownTitle(pane)).toBe('Other plan')
  await pane.press({ key: 'plan-next' })
  expect(await shownTitle(pane)).toBe(CSV)
  // An older dforge kept it under either spelling; the project has it once.
  expect([pickedOf(w), w.stored.plans]).toEqual([{ '/repo': D1 }, {}])
})

test('one checkout, two spellings: a session that moves to the other one has not left its run', async ($, on) => {
  const w = await started($, on, { sessionRoot: 'D:/repo', detect: SPELLED })
  expect(Object.keys(runsOf(w))).toEqual(['/repo'])
  w.sessionRoot = 'd:/repo'
  await turn($, w, READY, 'answer', () => {
    builds(w)
    w.detect = SPELLED
    put(w, NOTE, wholeNote(w, D1, 'D:/repo'), NOW + 30 * DAY)
  })
  expect([w.clears, Object.entries(runsOf(w)).map(([at, one]) => [at, one.state, one.owner])]).toEqual([2, [['/repo', 'running', 'n2']]])
})

test('background: the words are given: a Where asked as the line under the planning skill says passes the first time', async ($, on) => {
  const w = await runSession($, on)
  const { text } = (await $.skill.prompt({ skill: 'dforge:planning', text: 'Plan.', frontmatter: {}, source: 'plugin', pluginName: 'dforge' } as any)) as any
  const description = /`Background`[^"]*"([^"]+)"/.exec(text)?.[1]
  expect(description).toBe(BACKGROUND_WHY)
  const options = ['This checkout', 'New worktree'].map(optionOf).concat({ label: 'Background', description: description! })
  w.dialog = { questions: [{ ...WHERE_ASKED, options }], answers: { [WHERE]: 'This checkout' } }
  await says($, w, 'busy')
  const called: any = await $.tool.call({ tool: 'AskUserQuestion', questions: [{ ...WHERE_ASKED, options }] })
  expect(called.deny).toBeUndefined()
})

test('worktrees: after a Background pick the Stop starts its session once, with its argv, folder, profile and 30 s, and holds with its id (H3.200)', async ($, on) => {
  const w = await runSession($, on, { env: { HOME, CLAUDE_CONFIG_DIR: 'C:\\Users\\me\\.claude-work' } })
  w.mode = 'bypassPermissions'
  expect((await picks($, w, 'Background (Recommended)', {}, 'Where', WHERE, BG_PLACES)).context).toEqual([BG_CONTEXT])
  makesWorktree(w)
  const block = await stopsWith($, [], 'The worktree is made.')
  expect(bgCall(w)).toEqual([[WT_ARGV('bypassPermissions'), WORKTREE, { CLAUDE_CONFIG_DIR: 'C:\\Users\\me\\.claude-work' }, 30_000]])
  expect(undriven(block)).toBe(`dforge: ${WT_STARTED('bypassPermissions')} claude attach and claude stop need this session's profile, C:/Users/me/.claude-work, set as CLAUDE_CONFIG_DIR. Tell the owner so in a few lines, and give no line to paste.`)
  // Held once: the model's next answer ends the turn, and nothing starts again.
  expect(await stopsWith($, [], 'Started: 5f3a9c1e.')).toBe(undefined)
  expect(w.bgCalls.length).toBe(1)
})

test('worktrees: nothing starts with no live plan, with a session already there, or from a background session; a failed start gives the line', async ($, on) => {
  const w = await runSession($, on)
  w.mode = 'auto'
  // Each pick is of the plan before its worktree is made; the model makes it, or not, in the same turn.
  const pickBg = async (made: () => void) => {
    w.files[`/repo/${D1}`] = { text: UNMARKED, mtimeMs: NOW + (set_builtNo(builtNo + 1)) }
    delete w.files[`${WORKTREE}/${D1}`]
    expect((await picks($, w, 'Background (Recommended)', {}, 'Where', WHERE, BG_PLACES)).context).toEqual([BG_CONTEXT])
    made()
  }
  await pickBg(() => undefined)
  expect(await stopsWith($, [], 'Not made.')).toBe(undefined)
  await turn($, w, 'Not made.')
  // The main copy names it, but its live plan is not there.
  await pickBg(() => (w.files[`/repo/${D1}`] = { text: IN_WORKTREE(UNMARKED), mtimeMs: NOW + (set_builtNo(builtNo + 1)) }))
  expect(await stopsWith($, [], 'Half made.')).toBe(undefined)
  await turn($, w, 'Half made.')
  w.agentsList = [{ cwd: `${WORKTREE}/src`, kind: 'interactive', sessionId: '1a2b3c4d-0000', status: 'idle' }]
  await pickBg(() => makesWorktree(w))
  expect(undriven(await stopsWith($, [], 'Made.'))).toBe(`dforge: nothing was started: session 1a2b3c4d already stands in ${WORKTREE}. Tell the owner so: claude attach 1a2b3c4d shows it.`)
  await turn($, w, 'Made.')
  w.agentsList = []
  w.bgAnswer = { exitCode: 1, stdout: '', stderr: 'Starting background service…\nerror: not logged in\nat x' }
  await pickBg(() => makesWorktree(w))
  const [said, line] = undriven(await stopsWith($, [], 'Made.')).split('\n')
  expect([said, line]).toEqual([`${BG_FAILED('error: not logged in')} this line, last and alone in backticks, and say the rest as background.md says.`, `cd '/repo/.claude/worktrees/${BG_PIECE}'; claude ${BG_REST('auto')}`])
  expect(w.bgCalls.length).toBe(1)
})

test('worktrees: a background session starts no other: with CLAUDE_JOB_DIR set the Stop gives the line', async ($, on) => {
  const w = await runSession($, on, { env: { HOME, CLAUDE_CONFIG_DIR: '', CLAUDE_JOB_DIR: 'C:\\jobs\\1' } })
  w.mode = 'auto'
  await picks($, w, 'Background (Recommended)', {}, 'Where', WHERE, BG_PLACES)
  makesWorktree(w)
  const said = undriven(await stopsWith($, [], 'Made.')).split('\n')[0]
  expect(said).toBe(`${BG_FAILED('this session is itself a background session, and claude --bg from it reaches a hidden second service')} this line, last and alone in backticks, and say the rest as background.md says.`)
  expect(w.bgCalls).toEqual([])
})

/** The background session that `Run in background` starts in the plan's own worktree, where the last one died with the machine: `files` are uncommitted. */
async function beginsAgain($: any, on: any, ...files: string[]) {
  const w = await runSession($, on, { env: { HOME, CLAUDE_CONFIG_DIR: '', CLAUDE_JOB_DIR: 'C:\\jobs\\1' }, status: files.length === 0 ? CLEAN : changed(...files) })
  makesWorktree(w, UNMARKED, HALF_BUILT)
  stands(w, WORKTREE)
  setRuns(w, { [WORKTREE]: { ...DEAD, state: 'running', stampedAt: NOW - 8 * 60 * MINUTE } })
  expect(await answered($, `run ${D1}`)).toBe(`Auto run starting: ${D1}.`)
  await w.clock.advance(SETTLE)
  return w
}

test('background: a run whose session died begins again at once where nothing is uncommitted (F3.320)', async ($, on) => {
  const w = await beginsAgain($, on)
  expect([w.clears, recordAt(w, WORKTREE).state, recordAt(w, WORKTREE).ownerFiles, w.logs.filter(line => /waiting|whose/.test(line))]).toEqual([1, 'running', [], []])
  expect(prompts(w)[0]!.split('\n').at(-1)).toBe(itsWork)
})

test('background: a run whose session died begins again beside its uncommitted files, and its first prompt has them as not known whose (F3.320)', async ($, on) => {
  const w = await beginsAgain($, on, 'src/a.ts', 'src/half.ts', 'src/notes.ts')
  expect([w.clears, recordAt(w, WORKTREE).state, w.logs.filter(line => /waiting|whose/.test(line))]).toEqual([1, 'running', []])
  // Neither the owner's nor surely the run's, and no note tells: what belongs to the phase in hand is its work.
  expect(prompts(w)[0]!.split('\n').slice(-3)).toEqual([owners('src/a.ts'), NOT_TOLD('src/half.ts, src/notes.ts'), itsWork])
  expect(recordAt(w, WORKTREE).ownerFiles).toEqual(['src/a.ts'])
})

test('background: a refused clear leaves the dead run as it was, to be begun again (F3.320)', async ($, on) => {
  const w = await runSession($, on, { env: { HOME, CLAUDE_CONFIG_DIR: '', CLAUDE_JOB_DIR: 'C:\\jobs\\1' }, status: changed('src/half.ts') })
  const dead = { ...DEAD, state: 'stopped', kind: 'closed' }
  setRuns(w, { '/repo': dead })
  w.failClears = 2
  await answered($, `run ${D1}`)
  await w.clock.advance(5000)
  expect([record(w), w.prompts]).toEqual([dead, []])
})

for (const [files, asks] of [[[], false], [['src/half.ts'], true]] as [string[], boolean][])
  test(`U1: in the owner's own terminal a typed run asks whose the files are only where there are some: ${files.length}`, async ($, on) => {
    const w = await runSession($, on, { status: files.length === 0 ? CLEAN : changed(...files) })
    setRuns(w, { '/repo': { ...DEAD, state: 'stopped', kind: 'closed', ownerFiles: [] } })
    await answered($, `run ${D1}`)
    await w.clock.advance(SETTLE)
    expect([w.clears, record(w).state]).toEqual(asks ? [0, 'stopped'] : [1, 'running'])
  })

test('worktrees: after a New worktree pick the Stop moves this session in once and has it ask Build there; a failed move gives the line', async ($, on) => {
  const w = await runSession($, on)
  const calls = await picksWhere($, w, 'Auto run', 'New worktree')
  expect(calls[2].context).toEqual([ELSEWHERE_SAID])
  makesWorktree(w)
  expect(undriven(await stopsWith($, [], 'Made.'))).toBe(`dforge: this session now stands in ${WORKTREE}: ask Build for ${WORKTREE}/${D1}, as dforge:planning §5 says.`)
  expect([w.enters, await stopsWith($, [], 'Asked.')]).toEqual([[WORKTREE], undefined])
  await turn($, w, 'Asked.')
  w.enterAnswer = { isError: true, result: '<tool_use_error>Not in a git repository</tool_use_error>' }
  await picksWhere($, w, 'Auto run', 'New worktree')
  expect(undriven(await stopsWith($, [], 'Made.'))).toBe(`dforge: this session could not move into ${WORKTREE} (<tool_use_error>Not in a git repository</tool_use_error>). End your message with this line, last and alone in backticks:\ncd '${WORKTREE}'; claude 'Ask how ${WORKTREE}/${D1} is built (dforge:planning §5).'`)
  expect(w.bgCalls).toEqual([])
})

test('worktrees: a New worktree pick in Where asked alone, as planning §5 asks it, moves this session in at the Stop (phase 5, nw drive)', async ($, on) => {
  const w = await runSession($, on)
  expect((await picks($, w, 'New worktree', {}, 'Where', WHERE, PLACES)).context).toEqual([ELSEWHERE_SAID])
  makesWorktree(w)
  expect(undriven(await stopsWith($, [], 'Made.'))).toBe(`dforge: this session now stands in ${WORKTREE}: ask Build for ${WORKTREE}/${D1}, as dforge:planning §5 says.`)
  expect([w.enters, await stopsWith($, [], 'Asked.')]).toEqual([[WORKTREE], undefined])
  expect([w.bgCalls, w.clears]).toEqual([[], 0])
})

test('worktrees: the main checkout shows the run a background session builds, its session with no run, none, and its report (WT1-WT1e, WT2b)', async ($, on) => {
  const w = await runSession($, on, { detect: MAIN_COPY })
  inWorktree(w)
  w.agentsList = [BG_SESSION]
  setRuns(w, { [WORKTREE]: { ...RUN, owner: '5f3a9c1e-0000' } })
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  expect(await wtRows(pane)).toEqual(['  …/export-csv', '▶ auto run · session 2 of 3 · in the background', '  session 5f3a9c1e · claude attach 5f3a9c1e'])
  setRuns(w, { [WORKTREE]: { ...RUN, owner: '5f3a9c1e-0000', state: 'waiting', waitingFor: 'permission prompt' } })
  await w.clock.advance(5000)
  expect(await wtRows(pane)).toEqual(['  …/export-csv', '■ auto run waits for you: a permission prompt', '  answer it in claude attach 5f3a9c1e'])
  setRuns(w, {})
  await w.clock.advance(5000)
  expect(await wtRows(pane)).toEqual(['  …/export-csv', '◷ background session 5f3a9c1e · no run yet', '  claude attach 5f3a9c1e shows why'])
  // The session went away: listed again only after 30 s.
  w.agentsList = []
  await w.clock.advance(5000)
  expect((await wtRows(pane))[1]).toBe('◷ background session 5f3a9c1e · no run yet')
  await w.clock.advance(30_000)
  expect(await wtRows(pane)).toEqual(['  …/export-csv', '▲ no session builds it', '  '])
  // A record whose session is gone reads as none.
  setRuns(w, { [WORKTREE]: { ...RUN, owner: '5f3a9c1e-0000', state: 'stopped', kind: 'closed' } })
  await w.clock.advance(5000)
  expect((await wtRows(pane))[1]).toBe('▲ no session builds it')
  w.files[`${WORKTREE}/docs/dforge/plans/2026-12-10-export-csv.verify.md`] = { text: FINISHED_REPORT, mtimeMs: NOW + 1 }
  await w.clock.advance(5000)
  expect((await rowText(pane, 'plans')).slice(-4, -2)).toEqual(['  …/export-csv', '✓ verification report · 6 of 6 · gates 3 of 3'])
  expect(await headline(pane, 'plans')).toBe('in a worktree · 6 of 6 checked')
})

test('worktrees: Run in background starts the session as the pick does; its row stands in place of the button at once, and a start that failed says why beside it (WT1e, WT1i, UX-3; plan 2026-12-22-2352-removing-pressing-showing, D3, G3.46)', async ($, on) => {
  const w = await runSession($, on)
  w.mode = 'acceptEdits'
  inWorktree(w)
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  expect((await wtRows(pane)).slice(1)).toEqual(['▲ no session builds it', '  '])
  await pane.press({ key: 'run-background' })
  await w.clock.advance(0)
  expect(bgCall(w)).toEqual([[WT_ARGV('acceptEdits'), WORKTREE, {}, 30_000]])
  // `claude --bg` named it: no list has to.
  expect((await wtRows(pane)).slice(1)).toEqual(['◷ background session 5f3a9c1e · no run yet', '  claude attach 5f3a9c1e shows why'])
  w.agentsList = [BG_SESSION]
  await w.clock.advance(30_000)
  expect((await wtRows(pane)).slice(1)).toEqual(['◷ background session 5f3a9c1e · no run yet', '  claude attach 5f3a9c1e shows why'])
  w.agentsList = []
  w.bgAnswer = { exitCode: 1, stdout: '', stderr: 'error: not logged in' }
  await w.clock.advance(30_000)
  await pane.press({ key: 'run-background' })
  await w.clock.advance(0)
  expect((await rowText(pane, 'plans')).slice(-4)).toEqual(['▲ no session builds it', '× Background session not started: error: not logged', '  in.', '  '])
  // The words stay, and so does the way to try again.
  await w.clock.advance(60_000)
  expect(await buttonsOf(pane)).toEqual(['Run in background'])
  w.bgAnswer = { exitCode: 0, stdout: 'backgrounded · 5f3a9c1e', stderr: '' }
  await pane.press({ key: 'run-background' })
  await w.clock.advance(0)
  expect([(await wtRows(pane))[1], w.bgCalls.length]).toEqual(['◷ background session 5f3a9c1e · no run yet', 3])
})

test('worktrees: a second press of Run in background while the first is at work starts nothing more, and the row says from the first moment that it starts (plan 2026-12-22-2352-removing-pressing-showing, D3, G3.46)', async ($, on) => {
  const w = await runSession($, on)
  w.mode = 'acceptEdits'
  inWorktree(w)
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  let answer = () => {}
  w.holdProc = argv => (argv[1] === '--bg' ? new Promise(resolve => (answer = resolve)) : undefined)
  let answers = 0
  const press = () => pane.press({ key: 'run-background' }).then(() => (answers += 1))
  const presses = [press(), press()]
  await w.clock.advance(0)
  expect([(await rowText(pane, 'plans')).at(-1), await buttonsOf(pane)]).toEqual(['◷ its background session starts…', []])
  // The card's own readings meanwhile, each of 5 s, bring no button back.
  await w.clock.advance(12_000)
  expect([(await rowText(pane, 'plans')).at(-1), await buttonsOf(pane), answers]).toEqual(['◷ its background session starts…', [], 2])
  // The line typed beside it is one start too, and hears how that went.
  const typed = answered($, `run ${D1}`)
  await w.clock.advance(0)
  answer()
  // This plan names no way to land.
  const WONT = '"Export orders to CSV" will not land by itself after its report, as things stand: its plan has no "Lands by" line.'
  expect(undriven(await typed)).toBe(`${WT_STARTED('acceptEdits')} ${WONT}`)
  await Promise.all(presses)
  expect([w.bgCalls.length, (await wtRows(pane))[1]]).toEqual([1, '◷ background session 5f3a9c1e · no run yet'])
  // To a press it is said once, in a line of its own: the row says only that the session is there (A3.210).
  expect(w.logs.filter(line => line.includes('will not land'))).toEqual([WONT])
})

/** From the call of `claude --bg` on these sessions stand in the list; the host cuts it when its 30 s are over. */
const isCut = (w: World, ...sessions: Record<string, unknown>[]) => {
  w.bgAnswer = { deny: 'Command timed out after 30000 ms' }
  w.holdProc = argv => {
    if (argv[1] !== '--bg') return undefined
    w.agentsList = sessions as any
    return w.clock.sleep(30_000)
  }
}

test('worktrees: a start that is cut at its limit, or answers in other words, is the background session that stands there now (plan 2026-12-22-2352-removing-pressing-showing, D4, H3.28, F3.78)', async ($, on) => {
  const w = await runSession($, on)
  w.mode = 'acceptEdits'
  await picks($, w, 'Background (Recommended)', {}, 'Where', WHERE, BG_PLACES)
  makesWorktree(w)
  isCut(w, BG_SESSION)
  const stop = stopsWith($, [], 'Made.')
  await w.clock.advance(30_000)
  expect(undriven(await stop)).toBe(`dforge: ${WT_STARTED('acceptEdits')} Tell the owner so in a few lines, and give no line to paste.`)
  await turn($, w, 'Started.')
  w.agentsList = []
  w.bgAnswer = { exitCode: 0, stdout: 'Session 5f3a9c1e now runs by itself', stderr: '' }
  w.holdProc = argv => {
    if (argv[1] === '--bg') w.agentsList = [BG_SESSION as any]
    return undefined
  }
  expect(undriven(await answered($, `run ${D1}`))).toBe(WT_STARTED('acceptEdits'))
  expect(w.bgCalls.length).toBe(2)
})

test("worktrees: a start with no answer and no background session there is told as not known, with no line to paste; the owner's own session there is not it (D4, H3.28, F3.78)", async ($, on) => {
  const w = await runSession($, on)
  w.mode = 'acceptEdits'
  await picks($, w, 'Background (Recommended)', {}, 'Where', WHERE, BG_PLACES)
  inWorktree(w)
  isCut(w, { ...BG_SESSION, kind: 'interactive' })
  const unknown = 'It is not known whether the background session started: claude --bg gave no answer in 30 s, and no session shows there yet. The Plans card shows it if it comes; if not, start it again.'
  const stop = stopsWith($, [], 'Made.')
  await w.clock.advance(30_000)
  expect(undriven(await stop)).toBe(`dforge: ${unknown} Tell the owner so in a few lines, with /dforge:cockpit run ${D1} as the way to start it again, and give no other line.`)
  await turn($, w, 'Not known.')
  w.agentsList = []
  isCut(w)
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(35_000)
  const press = pressKey(pane, w, 'run-background')
  await w.clock.advance(30_000)
  await press
  expect(await cardText(pane, 'plans')).toContain(`▲ no session builds it × ${unknown}`)
  expect(await buttonsOf(pane)).toEqual(['Run in background'])
  w.agentsList = [BG_SESSION]
  await w.clock.advance(35_000)
  expect((await wtRows(pane))[1]).toBe('◷ background session 5f3a9c1e · no run yet')
})

test('worktrees: a start that the host refuses at once is known to have failed: the line to paste (D4, H3.28)', async ($, on) => {
  const w = await runSession($, on)
  w.mode = 'auto'
  await picks($, w, 'Background (Recommended)', {}, 'Where', WHERE, BG_PLACES)
  makesWorktree(w)
  w.bgAnswer = { deny: 'spawn claude EACCES' }
  const [said, line] = undriven(await stopsWith($, [], 'Made.')).split('\n')
  expect([said, line]).toEqual([`${BG_FAILED('claude could not start')} this line, last and alone in backticks, and say the rest as background.md says.`, `cd '/repo/.claude/worktrees/${BG_PIECE}'; claude ${BG_REST('auto')}`])
})

test('worktrees: the list of sessions has 15 s (D4a, H3.200)', async ($, on) => {
  const w = await runSession($, on)
  inWorktree(w)
  const limits: unknown[] = []
  w.holdProc = (argv, init) => {
    if (argv[1] === 'agents') limits.push(init?.timeoutMs)
    return undefined
  }
  await answered($, '')
  await w.clock.advance(SETTLE)
  expect(limits).toEqual([15_000])
})

/** How often the list of sessions was asked for. */
const agentsAsked = (w: World) => w.calls.filter(one => one.startsWith('process claude agents')).length

test('worktrees: a list of sessions that cannot be read is no empty one: Plans says so, offers no start, and asks again once in 30 s (plan 2026-12-22-2352-removing-pressing-showing, D4, G3.21, G3.31)', async ($, on) => {
  const w = await runSession($, on)
  inWorktree(w)
  w.agentsList = null as any
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  expect(await wtRows(pane)).toEqual(['  …/export-csv', '▲ its session cannot be looked up', '  claude agents could not be read'])
  expect(await buttonsOf(pane)).toEqual([])
  const before = agentsAsked(w)
  await eachSecond(w, 30_000)
  expect(agentsAsked(w) - before).toBe(1)
  w.agentsList = [BG_SESSION]
  await eachSecond(w, 30_000)
  expect((await wtRows(pane))[1]).toBe('◷ background session 5f3a9c1e · no run yet')
})

test('worktrees: with Plans hidden no list of sessions is asked for; shown again, it is asked for at once (A3.90)', async ($, on) => {
  const w = await runSession($, on)
  inWorktree(w)
  w.agentsList = [BG_SESSION]
  setOptions(w, { hidden: ['plans'] })
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  await eachSecond(w, 60_000)
  expect(agentsAsked(w)).toBe(0)
  setOptions(w, { hidden: [] })
  await w.clock.advance(SETTLE)
  expect([agentsAsked(w), (await wtRows(pane))[1]]).toEqual([1, '◷ background session 5f3a9c1e · no run yet'])
})

test('worktrees: a list that is slow to come is waited for, and not asked for anew meanwhile (D4, G3.31)', async ($, on) => {
  const w = await runSession($, on)
  inWorktree(w)
  w.agentsList = [BG_SESSION]
  let answer = () => {}
  w.holdProc = argv => (argv[1] === 'agents' ? new Promise(resolve => (answer = resolve)) : undefined)
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(14_000)
  expect(agentsAsked(w)).toBe(1)
  answer()
  await w.clock.advance(5000)
  expect([agentsAsked(w), (await wtRows(pane))[1]]).toEqual([1, '◷ background session 5f3a9c1e · no run yet'])
})

test('worktrees: a Background pick starts nothing while the list of sessions cannot be read, and gives the line (D4, G3.21)', async ($, on) => {
  const w = await runSession($, on)
  w.mode = 'auto'
  await picks($, w, 'Background (Recommended)', {}, 'Where', WHERE, BG_PLACES)
  makesWorktree(w)
  w.agentsList = null as any
  expect(undriven(await stopsWith($, [], 'Made.')).split('\n')[0]).toBe(`${BG_FAILED('claude agents could not be read, and a session may stand there already')} this line, last and alone in backticks, and say the rest as background.md says.`)
  expect(w.bgCalls).toEqual([])
})

test('worktrees: Run in background on a worktree whose making broke off before the plan was copied says how to finish it (A3.45)', async ($, on) => {
  const w = await runSession($, on)
  inWorktree(w)
  delete w.files[`${WORKTREE}/${D1}`]
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  await pressKey(pane, w, 'run-background')
  expect(await cardText(pane, 'plans')).toContain(`Background session not started: its worktree is there without the plan: its making broke off. Say here: finish the worktree of ${BG_PIECE}, as "Make it" in dforge:planning's worktree.md says from step 2 on.`)
  expect(w.bgCalls).toEqual([])
})

test('worktrees: Merge in the main checkout sends its Close into the conversation under 75% of the budget (WT2b, UX-1)', async ($, on) => {
  const { w, pane } = await landing($, on, '/repo', { tokens: 370_000 })
  expect(await buttonsOf(pane)).toEqual(['Merge', 'Pull request'])
  await pressKey(pane, w, 'land-merge')
  expect([w.clears, prompts(w)]).toEqual([0, [LAND('merge')]])
})

test('worktrees: with no reading of the context nothing is cleared (UX-1)', async ($, on) => {
  const { w, pane } = await landing($, on, '/repo', { tokens: undefined })
  await pressKey(pane, w, 'land-pr')
  expect([w.clears, prompts(w)]).toEqual([0, [LAND('pull request, before the push')]])
})

test('worktrees: over 75% of the budget the conversation is cleared first (UX-1)', async ($, on) => {
  const { w, pane } = await landing($, on, '/repo', { tokens: 380_000 })
  await pressKey(pane, w, 'land-pr')
  expect([w.clears, prompts(w)]).toEqual([1, [LAND('pull request, before the push')]])
})

test('worktrees: Merge in the worktree leaves it first, by ExitWorktree or after its no-op by /cd, then sends its Close (WT2, UX-2)', async ($, on) => {
  const { w, pane } = await landing($, on, WORKTREE)
  expect(await buttonsOf(pane)).toContain('Merge')
  expect(await buttonsOf(pane, 'repo-row-')).toEqual(['Leave', 'Copy'])
  await pressKey(pane, w, 'land-merge')
  expect([w.exits, w.cds, w.sessionRoot, prompts(w)]).toEqual([['keep'], ['/repo'], '/repo', [LAND('merge')]])
  expect([...w.logs, ...w.toasts].filter(text => /EnterWorktree/.test(text))).toEqual([])
})

test('worktrees: Merge in a worktree this session entered leaves it by ExitWorktree alone (UX-2)', async ($, on) => {
  const { w, pane } = await landing($, on, WORKTREE)
  w.exitAnswer = { result: { restoredCwd: '/repo' } }
  await pressKey(pane, w, 'land-merge')
  expect([w.exits, w.cds, prompts(w)]).toEqual([['keep'], [], [LAND('merge')]])
})

test('worktrees: a failed Leave refuses the Merge and clears nothing (WT3c, UX-1)', async ($, on) => {
  const { w, pane } = await landing($, on, WORKTREE, { tokens: 400_000 })
  w.cdRefusal = 'the folder is not trusted'
  await pressKey(pane, w, 'land-merge')
  expect([w.clears, prompts(w), w.sessionRoot]).toEqual([0, [], WORKTREE])
  expect(await cardText(pane, 'plans')).toContain('× Not landed: /cd was refused: the folder is not trusted.')
})

test('worktrees: Leave goes by ExitWorktree, after its no-op by /cd, and the cockpit draws the main checkout (WT3, UX-2)', async ($, on) => {
  const { w, pane } = await landing($, on, WORKTREE)
  expect(await cardText(pane, 'repo')).toContain('🌳 worktree export-csv 📁 ')
  await pressKey(pane, w, 'leave')
  expect([w.exits, w.cds, w.sessionRoot]).toEqual([['keep'], ['/repo'], '/repo'])
  expect([...w.logs, ...w.toasts].filter(text => /EnterWorktree/.test(text))).toEqual([])
  await w.clock.advance(5000)
  expect(await buttonsOf(pane, 'repo-row-')).toEqual(['Copy'])
})

test('worktrees: Leave in a worktree this session entered goes by ExitWorktree alone (UX-2)', async ($, on) => {
  const { w, pane } = await landing($, on, WORKTREE)
  w.exitAnswer = { result: { restoredCwd: '/repo' } }
  await pressKey(pane, w, 'leave')
  expect([w.exits, w.cds, w.sessionRoot]).toEqual([['keep'], [], '/repo'])
})

/** Where the mod put the ring, in order. The kit of Claude Code 2.1.345 raises no ui.focus of a plugin's own: nothing is heard there, not even one as old as the button. */
const ringsOf = (w: World) => w.calls.filter(one => one.startsWith('focus ')).map(one => one.slice('focus '.length))
/** The buttons that were not drawn in the moment the mod put the ring on them: the host loses it again. */
const undrawn = (w: World, pane: any) => {
  const missing: string[] = []
  w.atRing = async key => void ((await pane.find({ key })) === undefined && missing.push(key))
  return missing
}

test("worktrees: once the session has left, Repo stands with the main checkout's name while Git reads it, and the ring on its title, for Leave is gone; a refused one moves nothing (plan 2026-12-23-0010-cockpit-layout, RM-5)", async ($, on) => {
  const { w, pane } = await landing($, on, WORKTREE)
  w.draft = 'half a thought'
  await pressKey(pane, w, 'leave')
  w.draft = ''
  // Git has yet to say what is changed in the main checkout.
  let release = () => {}
  const held = new Promise<void>(done => (release = done))
  Object.defineProperty(w, 'hold', { get: () => (w.sessionRoot === '/repo' && w.calls.at(-1) === 'vcs.status' ? held : null) })
  const missing = undrawn(w, pane)
  await pressKey(pane, w, 'leave')
  expect([w.sessionRoot, await headline(pane, 'repo')]).toEqual(['/repo', 'reading'])
  release()
  await w.clock.advance(0)
  expect(await cardText(pane, 'repo')).toContain('🌿 main ')
  const rings = ringsOf(w)
  // One that is as old as the buttons says whether this kit hears a ring at all.
  await pressKey(pane, w, 'pane-settings')
  await pressKey(pane, w, 'options-reset')
  if (ringsOf(w).length === 0) return
  expect([rings, missing]).toEqual([['repo-title'], []])
})

test('worktrees: Leave is refused as Resume is, and a refused /cd shows its words (WT3b, WT3c)', async ($, on) => {
  const { w, pane } = await landing($, on, WORKTREE)
  w.draft = 'half a thought'
  await pressKey(pane, w, 'leave')
  expect([w.exits, w.cds]).toEqual([[], []])
  expect(await cardText(pane, 'repo')).toContain('× Not left: the input holds text you have not sent.')
  w.draft = ''
  w.cdRefusal = 'the folder is not trusted'
  await pressKey(pane, w, 'leave')
  expect([w.cds, w.sessionRoot]).toEqual([['/repo'], WORKTREE])
  expect(await cardText(pane, 'repo')).toContain('× Not left: /cd was refused: the folder is not trusted.')
  expect(await cardText(pane, 'repo')).not.toContain('the input holds')
})
for (const [name, words, act] of [
  ['off the default branch', 'the main checkout is on feat/export-csv, not main.', (w: World) => placedAt(w, WORKTREE, detect({ mainRoot: '/repo' }))],
  ['off main with no remote, and no From line to say more', 'the main checkout is on feature/x, not main or master.', (w: World) => placedAt(w, WORKTREE, detect({ mainRoot: '/repo', branch: 'feature/x', remote: null, defaultBranch: null }))],
  ["off the branch of the plan's From line, where the remote names no default branch", 'the main checkout is on main, not trunk.', (w: World) => {
    w.files[`${WORKTREE}/${D1}`] = { text: WT_MAIN().replace('**Worktree:**', '**From:** trunk at abc1234\n**Worktree:**'), mtimeMs: NOW + 60 }
    placedAt(w, WORKTREE, detect({ mainRoot: '/repo', branch: 'main', defaultBranch: null }))
    return w.clock.advance(READ_AGAIN)
  }],
  ['tracked changes', 'the main checkout has 4 uncommitted changes: modified-0, modified-1, added-0, and 1 more.', (w: World) => void (w.status = status({ modified: 2, added: 1, deleted: 1, untracked: 3 }, 0))],
  ['a build in hand', 'the main checkout has a build in hand: "Other plan".', (w: World) => void (w.files[`/repo/${SECOND}`] = { text: BUILT_OTHER, mtimeMs: NOW + 5 })],
  ['an auto run there, of a session of an older dforge (plan 2026-12-22-2340-where-data-lives, D12)', 'the main checkout has a build in hand: "Other plan".', (w: World) => {
    w.files[`/repo/${SECOND}`] = { text: OTHER('Other plan'), mtimeMs: NOW + 5 }
    w.stored.runs = { '/repo': { ...LIVE_THERE, stampedAt: w.clock.now() } }
  }],
] as [string, string, (w: World) => unknown][]) {
  test(`worktrees: Close's refusals in the main checkout refuse Merge before anything moves: ${name} (WT2d)`, async ($, on) => {
    const { w, pane } = await landing($, on, WORKTREE, { tokens: 400_000 })
    await act(w)
    await pressKey(pane, w, 'land-merge')
    expect([w.exits, w.clears, prompts(w)]).toEqual([[], 0, []])
    expect(await cardText(pane, 'plans')).toContain(`× Not landed: ${words}`)
  })
}
test('worktrees: with no default branch known a main checkout on main or master takes the plan, also a part whose From line names its parent (WT2d)', async ($, on) => {
  const { w, pane } = await landing($, on)
  w.files[`/repo/${D1}`] = { text: WT_MAIN().replace('**Worktree:**', '**From:** dforge/parent at abc1234\n**Worktree:**'), mtimeMs: NOW + 60 }
  placedAt(w, '/repo', detect({ mainRoot: '/repo', branch: 'master', remote: null, defaultBranch: null }))
  await w.clock.advance(READ_AGAIN)
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([LAND('merge')])
})

test('worktrees: a second press on Merge or Pull request while the first is at work sends nothing more, the row says `sending…` from the first moment, and none is sent before the turn of the first begins (plan 2026-12-22-2352-removing-pressing-showing, D3, G3.46)', async ($, on) => {
  const { w, pane } = await landing($, on)
  let answer = () => {}
  w.files[MERGE_CLAIM] = { text: claimText('s1', w.clock.now()), mtimeMs: w.clock.now() }
  w.holdRead = path => (path === MERGE_CLAIM ? new Promise(resolve => (answer = resolve)) : undefined)
  const presses = [pane.press({ key: 'land-merge' }), pane.press({ key: 'land-merge' }), pane.press({ key: 'land-pr' })]
  await w.clock.advance(0)
  expect([(await rowText(pane, 'plans')).at(-1), await buttonsOf(pane)]).toEqual(['Land it  sending…', []])
  // The card's own readings meanwhile bring no button back.
  await w.clock.advance(12_000)
  expect([(await rowText(pane, 'plans')).at(-1), await buttonsOf(pane)]).toEqual(['Land it  sending…', []])
  w.holdRead = null
  answer()
  await Promise.all(presses)
  await w.clock.advance(0)
  expect([closes(w), await buttonsOf(pane)]).toEqual([[LAND('merge')], ['Merge', 'Pull request']])
  // Its prompt is in, its turn has made no request yet.
  await says($, w, 'busy')
  await pressKey(pane, w, 'land-merge')
  expect([closes(w).length, await cardText(pane, 'plans')]).toEqual([1, expect.stringContaining('× Not landed: this session is still working.')])
})

test("worktrees: two presses at once over another session's claim are one: refused, and nothing is taken over (D3, G3.46)", async ($, on) => {
  const { w, pane } = await landing($, on)
  const theirs = THEIRS(w, 60_000)
  w.files[MERGE_CLAIM] = { text: claimText(theirs.session, theirs.at), mtimeMs: theirs.at }
  await Promise.all([pane.press({ key: 'land-merge' }), pane.press({ key: 'land-merge' })])
  await w.clock.advance(SETTLE)
  expect([closes(w), claimOf(w)]).toEqual([[], theirs])
  expect(await cardText(pane, 'plans')).toContain(`× Not landed: ${mergeClaimWords(theirs)}`)
})

test('worktrees: another session\'s merge claim refuses the press with its id; a second press takes it, held only during the turns (WT2c, D6)', async ($, on) => {
  const { w, pane } = await landing($, on)
  const theirs = THEIRS(w, 60_000)
  w.files[MERGE_CLAIM] = { text: claimText(theirs.session, theirs.at), mtimeMs: theirs.at }
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([])
  expect(await cardText(pane, 'plans')).toContain(`× Not landed: ${mergeClaimWords(theirs)}`)
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([LAND('merge')])
  await says($, w, 'busy')
  await mainStep($)
  expect(claimOf(w)).toEqual({ session: 's1', at: w.clock.now() })
  // Stamped at each step.
  await w.clock.advance(60_000)
  await mainStep($)
  expect(claimOf(w)).toEqual({ session: 's1', at: w.clock.now() })
  await turnEnd($, { ...TURN, answer: 'Merged; the note asks a question.' })
  await says($, w, 'idle')
  expect(claimOf(w)).toBe(null)
  // The Close goes on in the next turn, until the main copy has its Landed line.
  await says($, w, 'busy')
  await mainStep($)
  expect(claimOf(w)?.session).toBe('s1')
  w.files[`/repo/${D1}`] = { text: WT_MAIN().replace('**Approved:** 2026-12-10', '**Approved:** 2026-12-10\n**Landed:** 2026-12-21 abc1234, from def5678'), mtimeMs: NOW + 50 }
  await turnEnd($, { ...TURN, answer: 'Landed.' })
  await says($, w, 'idle')
  await turn($, w, 'Something else.')
  // Asked for beside theirs, taken over, stamped by the minute and by the step, and taken again.
  expect(w.calls.filter(call => call === `write ${MERGE_CLAIM}`).length).toBe(5)
})

test('worktrees: a refusal told of is forgotten once that claim has gone: the same session\'s next claim refuses again (D6, Verify F2)', async ($, on) => {
  const { w, pane } = await landing($, on)
  const theirs = THEIRS(w, 60_000)
  w.files[MERGE_CLAIM] = { text: claimText(theirs.session, theirs.at), mtimeMs: theirs.at }
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([])
  // Their turn ended: the claim is given back, and this press lands with the claim free.
  delete w.files[MERGE_CLAIM]
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([LAND('merge')])
  await says($, w, 'busy')
  await mainStep($)
  expect(claimOf(w)?.session).toBe('s1')
  await turnEnd($, { ...TURN, answer: 'Merged; the note asks a question.' })
  await says($, w, 'idle')
  // The same other session claims again between this Close's turns: the next turn takes nothing and is told.
  const again = THEIRS(w, 0)
  w.files[MERGE_CLAIM] = { text: claimText(again.session, again.at), mtimeMs: again.at }
  await ownerTypes($, 'go on')
  await says($, w, 'busy')
  await mainStep($)
  expect(claimOf(w)).toEqual(again)
  expect(w.said()).toContain(mergeTurnWords(again))
})

test('worktrees: a press past the claim\'s ten minutes after a refusal is refused again by that session\'s new claim (D6, Verify F2)', async ($, on) => {
  const { w, pane } = await landing($, on)
  const theirs = THEIRS(w, 60_000)
  w.files[MERGE_CLAIM] = { text: claimText(theirs.session, theirs.at), mtimeMs: theirs.at }
  await pressKey(pane, w, 'land-merge')
  delete w.files[MERGE_CLAIM]
  // The pane stands aside meanwhile: eleven minutes of the worktree's readings would cost the test its time.
  w.isPlaced = false
  await w.clock.advance(11 * 60_000)
  w.isPlaced = true
  await w.clock.advance(SETTLE)
  const later = THEIRS(w, 0)
  w.files[MERGE_CLAIM] = { text: claimText(later.session, later.at), mtimeMs: later.at }
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([])
  expect(await cardText(pane, 'plans')).toContain(`× Not landed: ${mergeClaimWords(later)}`)
})
test('worktrees: Merge pressed in another worktree that carries the plan names the plan\'s own worktree (D4, Verify F3)', async ($, on) => {
  const w = await runSession($, on, { tokens: 100_000 })
  inWorktree(w)
  w.files[`${WORKTREE}/${REPORT}`] = { text: FINISHED_REPORT, mtimeMs: NOW + 1 }
  for (const dir of ['', '/docs', '/docs/dforge', `/${FOLDER}`]) w.dirs.add(`${CHILD}${dir}`)
  linked(w, CHILD)
  w.files[`${CHILD}/${D1}`] = { text: WT_MAIN(), mtimeMs: NOW + 2 }
  w.sessionRoot = CHILD
  w.detect = (path: string) => (norm(path).startsWith(WORKTREE) ? WT_COPY : norm(path).startsWith(CHILD) ? detect({ root: CHILD, mainRoot: '/repo', branch: 'dforge/child' }) : MAIN_COPY)
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  expect(await buttonsOf(pane)).toContain('Merge')
  await pressKey(pane, w, 'land-merge')
  expect([w.sessionRoot, prompts(w)]).toEqual(['/repo', [LAND('merge')]])
})

test('worktrees: a typed Close gets the words while another session lands; a claim stamped 11 minutes ago is taken (D6)', async ($, on) => {
  const w = await runSession($, on)
  inWorktree(w)
  placedAt(w, '/repo')
  const theirs = THEIRS(w, 60_000)
  w.files[MERGE_CLAIM] = { text: claimText(theirs.session, theirs.at), mtimeMs: theirs.at }
  await ownerTypes($, LAND('merge'))
  await turn($, w, 'Not now.')
  expect(w.said()).toContain(mergeTurnWords(theirs))
  expect(claimOf(w)?.session).toBe(theirs.session)
  const old = THEIRS(w, 11 * 60_000)
  w.files[MERGE_CLAIM] = { text: claimText(old.session, old.at), mtimeMs: old.at }
  await ownerTypes($, 'go on')
  await says($, w, 'busy')
  await mainStep($)
  expect(claimOf(w)?.session).toBe('s1')
})

test('worktrees: a Close holds its claim as long as its turn lasts, at a permission prompt too, and no longer (D5, A3.06)', async ($, on) => {
  const { w, pane } = await landing($, on)
  await pressKey(pane, w, 'land-merge')
  await says($, w, 'busy')
  await mainStep($)
  await says($, w, 'waiting', 'permission prompt')
  w.isPlaced = false
  for (let n = 0; n < 11; n += 1) await w.clock.advance(MINUTE)
  expect(claimOf(w)).toEqual({ session: 's1', at: w.clock.now() })
  expect(w.said()).not.toContain('took over the landing')
  await turnEnd($, { ...TURN, answer: 'Merged; the note asks a question.' })
  expect(claimOf(w)).toBe(null)
  const written = () => w.calls.filter(call => call === `write ${MERGE_CLAIM}`).length
  const before = written()
  await w.clock.advance(3 * MINUTE)
  expect(written()).toBe(before)
})

test('worktrees: a Close hears it once when another session took its claim, and leaves that one alone; a stamp of its own that the disk cut is no other session (D5, A3.06)', async ($, on) => {
  const { w, pane } = await landing($, on)
  await pressKey(pane, w, 'land-merge')
  await says($, w, 'busy')
  await mainStep($)
  w.isPlaced = false
  w.cutWrites = 1
  await w.clock.advance(MINUTE)
  await w.clock.advance(2 * MINUTE)
  expect(claimOf(w)?.session).toBe('s1')
  expect(w.said().filter((one: string) => one.includes('took over the landing'))).toEqual([])
  const theirs = THEIRS(w, 0)
  put(w, MERGE_CLAIM, claimText(theirs.session, theirs.at))
  await w.clock.advance(MINUTE)
  await mainStep($)
  await w.clock.advance(MINUTE)
  expect(w.said().filter((one: string) => one === mergeLostWords(theirs)).length).toBe(1)
  await turnEnd($, { ...TURN, answer: 'Another session lands here.' })
  expect(claimOf(w)).toEqual(theirs)
})

test('worktrees: who takes over a claim that lapsed is told to look for a landing half done; after a second press over a live one it is not (D5, A3.08)', async ($, on) => {
  const { w, pane } = await landing($, on)
  const old = THEIRS(w, 11 * MINUTE)
  put(w, MERGE_CLAIM, claimText(old.session, old.at))
  await pressKey(pane, w, 'land-merge')
  await says($, w, 'busy')
  await mainStep($)
  await mainStep($)
  expect(w.said().filter((one: string) => one === mergeTakenWords(old, w.clock.now())).length).toBe(1)
  await turnEnd($, { ...TURN, answer: 'Asked a question.' })
  await says($, w, 'idle')
  // A press that was refused for a session at work, and pressed again: of that one the owner was told.
  const now = THEIRS(w, MINUTE)
  put(w, MERGE_CLAIM, claimText(now.session, now.at))
  await pressKey(pane, w, 'land-merge')
  await pressKey(pane, w, 'land-merge')
  await says($, w, 'busy')
  await mainStep($)
  expect(claimOf(w)?.session).toBe('s1')
  expect(w.said().filter((one: string) => one.includes('never said that it ended')).length).toBe(1)
})

/** The owner adds an ask to the plan's copy in the main checkout, `after` its worktree was made. */
const ownerWrites = (w: World, words = '7. Leave out the test orders.', after = 10 * MINUTE) => put(w, `/repo/${D1}`, w.files[`/repo/${D1}`]!.text.replace('## Phases', `${words}\n\n## Phases`), NOW + after)

test("worktrees: words that the owner wrote into the main checkout's copy while the worktree built refuse a landing once, by name; pressed again it lands (D6, A3.48)", async ($, on) => {
  const { w, pane } = await landing($, on)
  ownerWrites(w)
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([])
  expect(await cardText(pane, 'plans')).toContain('× Not landed: your copy of the plan in the main checkout says more: "7. Leave out the test orders.". Press again to land all the same.')
  // More words are news again, and other buttons ask the same.
  ownerWrites(w, 'P.S. bold header please', 11 * MINUTE)
  await pressKey(pane, w, 'land-pr')
  expect(prompts(w)).toEqual([])
  expect(await cardText(pane, 'plans')).toContain('says more: "7. Leave out the test orders.", "P.S. bold header please". Press again')
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([LAND('merge')])
})

test("worktrees: what the build and a landing do to a plan's two copies refuses nothing, nor does a copy that nobody wrote into since the worktree was made (D6, R7)", async ($, on) => {
  const { w, pane } = await landing($, on)
  const copy = w.files[`/repo/${D1}`]!.text.replace('## Phases', '- Check: `npm test`\n\n## Phases')
  // The build marked a phase, reworded a step and dropped a line; the copy here is as the worktree's making left it.
  put(w, `/repo/${D1}`, copy.replace('## Phases', '- Order by date\n\n## Phases'), NOW + 2 * MINUTE)
  put(w, `${WORKTREE}/${D1}`, copy.replace(/(### Phase 3: [^\n]+)/, '$1 (done)').replace('- Check: `npm test`', '- Check: `npm test -- --run`'), NOW + 9 * MINUTE)
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([LAND('merge')])
  // The landing wrote the pull request's line here, an hour later, and took its own lines out of the live plan.
  put(w, `/repo/${D1}`, copy.replace('**Branch:**', '**Pull request:** https://github.com/acme/orders/pull/7\n**Branch:**'), NOW + 60 * MINUTE)
  put(w, `${WORKTREE}/${D1}`, w.files[`${WORKTREE}/${D1}`]!.text.replace(/\*\*(?:Branch|Worktree):\*\* [^\n]*\n/g, ''), NOW + 60 * MINUTE)
  await w.clock.advance(5000)
  await pressKey(pane, w, 'land-merged')
  expect(prompts(w)).toEqual([LAND('merge'), LAND('pull request, merged')])
})

test("worktrees: a Close that was typed is told once what the main checkout's copy says more, and to ask; one that was pressed again is not (D6, R7)", async ($, on) => {
  const w = await runSession($, on)
  inWorktree(w)
  placedAt(w, '/repo')
  ownerWrites(w)
  await ownerTypes($, LAND('merge'))
  await turn($, w, 'Your copy says one thing more: what becomes of it?')
  await ownerTypes($, 'drop it')
  await turn($, w, 'Merged.')
  const said = () => w.said().filter((one: string) => one.includes('says more than the one that lands'))
  expect(said()).toEqual([moreTurnWords(['7. Leave out the test orders.'], `/repo/${D1}`)])
})

for (const [name, close] of [
  ["by its whole path", `Close /repo/${D1}: merge.`],
  ["by its path from there", `Close ${D1}: merge.`],
]) {
  test(`worktrees: a typed Close that names the main checkout's own copy, ${name}, holds the claim and is told what that copy says more than the worktree's (D5, D6)`, async ($, on) => {
    const w = await runSession($, on)
    inWorktree(w)
    placedAt(w, '/repo')
    ownerWrites(w)
    await ownerTypes($, close!)
    await says($, w, 'busy')
    await mainStep($)
    expect(claimOf(w)?.session).toBe('s1')
    expect(w.said().filter((one: string) => one.includes('says more than the one that lands'))).toEqual([moreTurnWords(['7. Leave out the test orders.'], `/repo/${D1}`)])
  })
}

test('worktrees: pressed again over those words, the closing session is not sent back to the owner with them (D6)', async ($, on) => {
  const { w, pane } = await landing($, on)
  ownerWrites(w)
  await pressKey(pane, w, 'land-merge')
  await pressKey(pane, w, 'land-merge')
  await turn($, w, 'Merged.')
  expect(prompts(w)).toEqual([LAND('merge')])
  expect(w.said().filter((one: string) => one.includes('says more'))).toEqual([])
})

test('worktrees: a Close is told once that it stands in the main checkout, whatever folder its shell was left in (phase 5, pr drive)', async ($, on) => {
  const w = await runSession($, on)
  inWorktree(w)
  placedAt(w, '/repo')
  await ownerTypes($, LAND('merge'))
  await turn($, w, 'Merged.')
  expect(w.said().filter((one: string) => one.startsWith(closeWhereWords('/repo'))).length).toBe(1)
  await ownerTypes($, 'go on')
  await turn($, w, 'Still here.')
  expect(w.said().filter((one: string) => one.startsWith(closeWhereWords('/repo'))).length).toBe(1)
})

test('worktrees: a clear ends the closing: no claim is taken after it (D6)', async ($, on) => {
  const { w, pane } = await landing($, on)
  await pressKey(pane, w, 'land-merge')
  await turn($, w, 'Asked a question.')
  await $.command.run({ command: 'clear' } as any)
  await w.clock.advance(SETTLE)
  await turn($, w, 'Fresh.')
  expect(w.calls.filter(call => call === `write ${MERGE_CLAIM}`).length).toBe(1)
})

test('worktrees: the session\'s end ends the closing (D6)', async ($, on) => {
  const { w, pane } = await landing($, on)
  await pressKey(pane, w, 'land-merge')
  await $.session.end({ reason: 'other', sessionId: w.sessionId, resume: { id: w.sessionId } })
  await turn($, w, 'Again.')
  expect(w.calls.filter(call => call === `write ${MERGE_CLAIM}`).length).toBe(0)
})

test('worktrees: a pull request opened and pushed shows It is merged; a failed push, and a merge Close stopped after step 1, show Merge again (WT2f, UX-4)', async ($, on) => {
  const { w, pane } = await landing($, on)
  const stepOne = WT_MAIN().replace(`**Branch:** dforge/export-csv\n**Worktree:** ${BUILT_IN}\n`, '')
  w.files[`${WORKTREE}/${D1}`] = { text: stepOne, mtimeMs: NOW + 60 }
  w.git = 'origin/dforge/export-csv\t\n'
  await w.clock.advance(5000)
  expect(await buttonsOf(pane)).toEqual(['It is merged'])
  expect(await headline(pane, 'plans')).toBe('in a worktree · pull request')
  // Pushed, and no line of a request in the plan: nobody has opened one.
  expect(await rowText(pane, 'plans')).toContain('⇡ branch pushed: open its pull request')
  await pressKey(pane, w, 'land-merged')
  expect(prompts(w)).toEqual([LAND('pull request, merged')])
  w.git = 'origin/dforge/export-csv\tgone\n'
  await w.clock.advance(5000)
  expect(await buttonsOf(pane)).toEqual(['It is merged'])
  // Gone from the remote, as a merge leaves it there: nothing is left to open.
  expect(await rowText(pane, 'plans')).toContain('⇡ pull request opened, not merged yet')
  for (const git of ['\t\n', 'origin/dforge/export-csv\tahead 1\n']) {
    w.git = git
    await w.clock.advance(5000)
    expect(await buttonsOf(pane)).toEqual(['Merge', 'Pull request'])
  }
})

test("worktrees: a pull request closed without a merge: both buttons are back once the worktree's copy has its Worktree line again, and not by the request's line alone (E3.140)", async ($, on) => {
  const { w, pane } = await landing($, on)
  const PR = '**Pull request:** https://github.com/acme/orders/pull/7\n'
  const [main, theirs] = [w.files[`/repo/${D1}`]!.text, WT_MAIN().replace(`**Branch:** dforge/export-csv\n**Worktree:** ${BUILT_IN}\n`, '')]
  const opened = (text: string) => text.replace(/(\*\*Approved:\*\* [^\n]*\n)/, `$1${PR}`)
  const lies = async (here: string, there: string, at: number) => {
    put(w, D1, here, NOW + at)
    w.files[`${WORKTREE}/${D1}`] = { text: there, mtimeMs: NOW + at }
    await w.clock.advance(5000)
    return buttonsOf(pane)
  }
  w.git = 'origin/dforge/export-csv\t\n'
  expect(await lies(opened(main), opened(theirs), 60)).toEqual(['It is merged'])
  expect(await rowText(pane, 'plans')).toContain('⇡ pull request opened, not merged yet')
  expect(await lies(main, theirs, 61)).toEqual(['It is merged'])
  expect(await lies(main, WT_MAIN(), 62)).toEqual(['Merge', 'Pull request'])
})

test('worktrees: Repo lists a landed worktree; the first press reads and shows what goes, and removes nothing; Keep it brings the row back (WT4, WT4b, UX-5)', async ($, on) => {
  const { w, pane } = await removable($, on)
  expect(await rowText(pane, 'repo')).toContain('🌳 landed, to remove:')
  expect(await buttonsOf(pane, 'repo-row-')).toEqual(['Copy', 'Remove'])
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  const text = await cardText(pane, 'repo')
  for (const part of ['Goes with it:', 'a build makes again: node_modules/, 2 KB', `🌿 its branch ${RM_BRANCH}`]) expect(text).toContain(part)
  expect(text).not.toContain('not seen here')
  expect(await buttonsOf(pane, 'repo-row-')).toEqual(['Copy', 'Remove', 'Keep it'])
  expect(gits(w)).toEqual([])
  await pressKey(pane, w, 'remove-keep')
  expect(await buttonsOf(pane, 'repo-row-')).toEqual(['Copy', 'Remove'])
})

test('worktrees: a file added between the presses shows what changed and removes nothing (WT4d, A5)', async ($, on) => {
  const { w, pane } = await removable($, on)
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  w.status = status({ untracked: 1 }, 0)
  await pressKey(pane, w, 'remove')
  expect(await cardText(pane, 'repo')).toContain('Changed since you looked: 1 more untracked file, untracked-0.')
  expect([gits(w), await buttonsOf(pane, 'repo-row-')]).toEqual([[], ['Copy', 'Force remove', 'Keep it']])
})

test('worktrees: after the list of Remove, after one that changed or could not be done, and after Reset options the ring stands on the button that destroys nothing (plan 2026-12-22-2352-removing-pressing-showing, D3, G3.54)', async ($, on) => {
  const { w, pane } = await removable($, on)
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  // A file has come since: the list is shown anew.
  w.status = status({ untracked: 1 }, 0)
  await pressKey(pane, w, 'remove')
  // A terminal has it: Retry and Keep it.
  gitSays(w, { 'worktree move': { exitCode: 1, stderr: `fatal: failed to move '${RM_FOLDER}': Permission denied` } })
  await pressKey(pane, w, 'remove-force')
  await w.clock.advance(MINUTE)
  expect(await buttonsOf(pane, 'repo-row-')).toEqual(['Copy', 'Retry', 'Keep it'])
  await pressKey(pane, w, 'pane-settings')
  await pressKey(pane, w, 'options-reset')
  await pressKey(pane, w, 'reset-keep')
  if (ringsOf(w).length === 0) return
  expect(ringsOf(w)).toEqual(['remove-keep', 'remove-keep', 'remove-keep', 'settings-back', 'reset-keep', 'options-reset'])
})

test("worktrees: the ring stays in Repo after each answer to Remove: after Keep it on that row's Remove, beside a branch that stayed on its OK, after OK on the card's title (plan 2026-12-23-0010-cockpit-layout, RM-5)", async ($, on) => {
  const { w, pane } = await removable($, on, { 'for-each-ref --contains=': { exitCode: 0, stdout: '' } })
  const missing = undrawn(w, pane)
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  await pressKey(pane, w, 'remove-keep')
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  await pressKey(pane, w, 'remove')
  await pressKey(pane, w, `remove-ok-${RM_PIECE}`)
  if (ringsOf(w).length === 0) return
  expect([ringsOf(w), missing]).toEqual([['remove-keep', `remove-${RM_PIECE}`, 'remove-keep', `remove-ok-${RM_PIECE}`, 'repo-title'], []])
})

test("worktrees: once a worktree is gone with its branch the ring stands on Repo's title (plan 2026-12-23-0010-cockpit-layout, RM-5)", async ($, on) => {
  const { w, pane } = await removable($, on)
  const missing = undrawn(w, pane)
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  await pressKey(pane, w, 'remove')
  expect(gits(w).length).toBe(REMOVED)
  if (ringsOf(w).length === 0) return
  expect([ringsOf(w), missing]).toEqual([['remove-keep', 'repo-title'], []])
})

const LOOK_AT = `remove-${RM_PIECE}`
/** Holds the first of these for twelve seconds. */
const held = <T,>(w: World, isIt: (one: T) => boolean) => {
  let isHeld = false
  return (one: T) => (isHeld || !isIt(one) ? undefined : ((isHeld = true), w.clock.sleep(12_000)))
}

test('worktrees: Remove pressed twice at once looks once, and removes once (D3, G3.46)', async ($, on) => {
  const { w, pane } = await removable($, on)
  const asked = (what: string) => w.procs.filter(one => one.argv.join(' ').includes(what)).length
  await Promise.all([pane.press({ key: `remove-${RM_PIECE}` }), pane.press({ key: `remove-${RM_PIECE}` })])
  await w.clock.advance(SETTLE)
  expect(asked(' status ')).toBe(1)
  await Promise.all([pane.press({ key: 'remove' }), pane.press({ key: 'remove' })])
  await w.clock.advance(MINUTE)
  expect([asked('worktree move'), asked('worktree remove'), asked('branch -D')]).toEqual([2, 1, 1])
})

// The host gives a press ten seconds and then writes into the chat that dforge did not answer (plan 2026-12-23-0010-cockpit-layout, RM-14).
for (const [what, key, holds, asked, reads, stands] of [
  ['Remove', LOOK_AT, w => void (w.holdList = held(w, path => path === `${RM_FOLDER}/node_modules`)), ' status ', '  ⏳ reading what goes with it…', 'Goes with it:'],
  ['its second look and the removal', 'remove', w => void (w.holdProc = held(w, argv => argv.includes('move'))), 'worktree move', '  ⏳ removing…', '🌿 main'],
  ['Refresh', 'pane-refresh', w => void (w.holdProc = held(w, argv => argv.join(' ').includes('worktree list'))), 'worktree list', '🌳 landed, to remove:', '🌳 landed, to remove:'],
] as [string, string, (w: World) => void, string, string, string][]) {
  test(`a press that works for twelve seconds has answered within one, and a second one meanwhile starts nothing: ${what}`, async ($, on) => {
    const { w, pane } = await removable($, on)
    if (key === 'remove') await pressKey(pane, w, LOOK_AT)
    holds(w)
    const before = w.procs.length
    let answers = 0
    const press = () => pane.press({ key }).then(() => (answers += 1))
    const presses = [press(), press()]
    await w.clock.advance(1000)
    expect(answers).toBe(2)
    expect(await rowText(pane, 'repo')).toContain(reads)
    await w.clock.advance(MINUTE)
    await Promise.all(presses)
    expect(await cardText(pane, 'repo')).toContain(stands)
    expect(w.procs.slice(before).filter(one => one.argv.join(' ').includes(asked)).length).toBe(key === 'remove' ? 2 : 1)
    expect(w.toasts.filter(one => one === 'Rereading…').length).toBe(key === 'pane-refresh' ? 1 : 0)
  })
}

test('worktrees: Remove stops the background session there, checks the hold, removes the folder in ten minutes at most and the branch (UX-5)', async ($, on) => {
  const { w, pane } = await removable($, on)
  w.agentsList = [{ cwd: RM_FOLDER, kind: 'background', sessionId: '5f3a9c1e-0000', status: 'idle' }]
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  expect(await cardText(pane, 'repo')).toContain('background session 5f3a9c1e will be stopped')
  await pressKey(pane, w, 'remove')
  expect(w.procs.filter(one => one.argv[0] === 'claude' && one.argv[1] === 'stop').map(one => [one.argv.join(' '), one.timeoutMs])).toEqual([['claude stop 5f3a9c1e', 30_000]])
  expect(await actsOf(w)).toHaveProperty('removeEnds')
  expect(gits(w)).toEqual([`worktree move ${RM_FOLDER} ${RM_ASIDE}`, `worktree move ${RM_ASIDE} ${RM_FOLDER}`, `worktree remove ${RM_FOLDER}`, `branch -D ${RM_BRANCH}`])
  expect(w.procs.find(one => one.argv.includes('remove'))?.timeoutMs).toBe(600_000)
  expect(w.toasts).toContain(`Removed ${RM_PIECE} and its branch.`)
  expect(await rowText(pane, 'repo')).not.toContain('🌳 landed, to remove:')
  expect(gits(w).length).toBe(REMOVED)
})

test('worktrees: what the cockpit kept of a removed one goes with it, its auto runs with their copy and its pick, and all else stays (A3.86)', async ($, on) => {
  const { w, pane } = await removable($, on)
  linked(w, RM_FOLDER)
  w.detect = detect({ mainRoot: '/repo' })
  setRuns(w, { '/repo': OLD_RUN, [RM_FOLDER]: { ...RUN, state: 'finished' } })
  put(w, runsFileOf(RM_FOLDER).replace(/json$/, 'last.json'), '{}')
  setPicked(w, { '/repo': SECOND, [RM_FOLDER]: D1 })
  setSizes(w, { '/repo': [{ plan: D1, phases: { 1: { tokens: 90_000, done: true } } }] })
  const others = w.files[runsFileOf()]!.text
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  expect(recordAt(w, RM_FOLDER).state).toBe('finished')
  await pressKey(pane, w, 'remove')
  expect([gits(w).length, w.files[runsFileOf()]!.text, pickedOf(w)]).toEqual([REMOVED, others, { '/repo': SECOND }])
  expect(sizesOf(w)[0].plan).toBe(D1)
  expect(Object.keys(w.files).filter(path => path.startsWith('/repo/.dforge/runs/'))).toEqual([runsFileOf()])
})

test('worktrees: after claude stop the hold check waits for the stopped session to let go of the folder, ten seconds at most (phase 5, bg drive)', async ($, on) => {
  const move = `worktree move ${RM_FOLDER} ${RM_ASIDE}`
  const runWith = async (refusals: number) => {
    const { w, pane } = await removable($, on)
    w.agentsList = [{ cwd: RM_FOLDER, kind: 'background', id: '5f3a9c1e', sessionId: 'ee4c40a0-0000', status: 'idle' }]
    const said = w.onProc!
    let left = refusals
    w.onProc = argv => (argv[0] === 'git' && argv.slice(1).join(' ') === move && left-- > 0 ? { exitCode: 128, stdout: '', stderr: `fatal: failed to move '${RM_FOLDER}' to '${RM_ASIDE}': Permission denied` } : said(argv))
    await pressKey(pane, w, `remove-${RM_PIECE}`)
    // The press waits on the clock between its tries: the clock goes on while it is pressed.
    const pressed = pane.press({ key: 'remove' })
    for (let n = 0; n < 12; n += 1) await w.clock.advance(1_000)
    await pressed
    await w.clock.advance(SETTLE)
    return { w, pane }
  }
  const freed = await runWith(2)
  expect(freed.w.procs.filter(one => one.argv[0] === 'claude' && one.argv[1] === 'stop').map(one => one.argv[2])).toEqual(['5f3a9c1e'])
  expect(gits(freed.w)).toEqual([move, move, move, `worktree move ${RM_ASIDE} ${RM_FOLDER}`, `worktree remove ${RM_FOLDER}`, `branch -D ${RM_BRANCH}`])
  expect(freed.w.toasts).toContain(`Removed ${RM_PIECE} and its branch.`)
})

test('worktrees: a stopped session that never lets go of the folder gives WT4f after ten tries, and nothing is removed (phase 5, bg drive)', async ($, on) => {
  const move = `worktree move ${RM_FOLDER} ${RM_ASIDE}`
  const { w, pane } = await removable($, on)
  w.agentsList = [{ cwd: RM_FOLDER, kind: 'background', id: '5f3a9c1e', sessionId: 'ee4c40a0-0000', status: 'idle' }]
  const said = w.onProc!
  w.onProc = argv => (argv[0] === 'git' && argv.slice(1).join(' ') === move ? { exitCode: 128, stdout: '', stderr: `fatal: failed to move '${RM_FOLDER}' to '${RM_ASIDE}': Permission denied` } : said(argv))
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  const pressed = pane.press({ key: 'remove' })
  for (let n = 0; n < 12; n += 1) await w.clock.advance(1_000)
  await pressed
  await w.clock.advance(SETTLE)
  expect(await cardText(pane, 'repo')).toContain('In use: a terminal or a program stands in the folder, or has a file of it open. Close it, then Retry.')
  expect(gits(w)).toEqual(Array(10).fill(move))
})

test('worktrees: with untracked or changed files the second button is Force remove, and git is told --force (WT4c)', async ($, on) => {
  const { w, pane } = await removable($, on)
  w.status = status({ untracked: 1, modified: 1 }, 0)
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  expect(await cardText(pane, 'repo')).toContain('1 untracked: untracked-0')
  await pressKey(pane, w, 'remove-force')
  expect(gits(w)[2]).toBe(`worktree remove --force ${RM_FOLDER}`)
})

test('worktrees: a held folder runs no git removal: a session listed there, a move refused; Retry reads again and removes (WT4e, WT4f, A5)', async ($, on) => {
  const { w, pane } = await removable($, on, { 'worktree move': { exitCode: 1, stderr: `fatal: failed to move '${RM_FOLDER}': Permission denied` } })
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  w.agentsList = [{ cwd: RM_FOLDER, kind: 'interactive', sessionId: '1a2b3c4d-0000', status: 'idle' }]
  await pressKey(pane, w, 'remove')
  expect(await cardText(pane, 'repo')).toContain('In use: session 1a2b3c4d stands in it. Leave it there, or close it, then Retry.')
  expect(gits(w)).toEqual([])
  w.agentsList = []
  await pressKey(pane, w, 'remove-retry')
  expect(await cardText(pane, 'repo')).toContain('In use: a terminal or a program stands in the folder, or has a file of it open. Close it, then Retry.')
  expect(gits(w)).toEqual([`worktree move ${RM_FOLDER} ${RM_ASIDE}`])
  gitSays(w)
  await pressKey(pane, w, 'remove-retry')
  expect(gits(w).slice(1)).toEqual([`worktree move ${RM_FOLDER} ${RM_ASIDE}`, `worktree move ${RM_ASIDE} ${RM_FOLDER}`, `worktree remove ${RM_FOLDER}`, `branch -D ${RM_BRANCH}`])
})

test('worktrees: a background session that is listed still after its stop keeps the folder and the branch, also where a move would not show it (B3.14)', async ($, on) => {
  const { w, pane } = await removable($, on, {}, { OS: '' })
  const stays = [{ cwd: RM_FOLDER, kind: 'background', sessionId: '5f3a9c1e-0000', status: 'busy' }]
  Object.defineProperty(w, 'agentsList', { get: () => stays, set: () => undefined })
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  await pressKey(pane, w, 'remove')
  expect(gits(w).filter(one => /worktree remove|branch -D/.test(one))).toEqual([])
  expect(await cardText(pane, 'repo')).toContain('5f3a9c1e')
})

test('worktrees: a failed removal shows git\'s first line, one past ten minutes says the folder may be half removed (WT4h)', async ($, on) => {
  const { w, pane } = await removable($, on, { 'worktree remove': { exitCode: 128, stderr: "error: failed to delete '.git': Permission denied\nmore" } })
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  await pressKey(pane, w, 'remove')
  expect(await cardText(pane, 'repo')).toContain("× Not removed: error: failed to delete '.git': Permission denied")
  expect(gits(w).at(-1)).toBe(`worktree remove ${RM_FOLDER}`)
  gitSays(w, { 'worktree remove': { exitCode: null } })
  await pressKey(pane, w, 'remove-retry')
  expect(await cardText(pane, 'repo')).toContain(`it ran past ten minutes: ${RM_FOLDER} may be half removed.`)
})

// A path longer than a row is broken there.
const spaceless = (text: string) => text.replace(/\s+/g, '')
const unwrapped = async (pane: any) => spaceless(await cardText(pane, 'repo'))

test('worktrees: a removal that git broke off and then forgot is told as half removed, to be deleted by hand, its branch and what the cockpit kept of it gone (D8)', async ($, on) => {
  const half = { 'worktree remove': { exitCode: 255, stderr: `error: failed to delete '${RM_FOLDER}': Filename too long\n` } }
  const { w, pane } = await removable($, on, half)
  linked(w, RM_FOLDER)
  w.detect = detect({ mainRoot: '/repo' })
  setPicked(w, { '/repo': SECOND, [RM_FOLDER]: D1 })
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  gitSays(w, { ...half, 'worktree list': { exitCode: 0, stdout: PORCELAIN(false) } })
  await pressKey(pane, w, 'remove')
  expect(await unwrapped(pane)).toContain(spaceless(`▲ ${RM_PIECE} is half removed: error: failed to delete '${RM_FOLDER}': Filename too long. Delete the rest by hand: ${RM_FOLDER}`))
  expect([await buttonsOf(pane, 'repo-row-'), gits(w).at(-1), pickedOf(w), w.toasts]).toEqual([['Copy', 'OK'], `branch -D ${RM_BRANCH}`, { '/repo': SECOND }, []])
  // The paths that Windows alone refuses are git's to delete.
  expect(w.procs.find(one => one.argv.includes('remove'))!.argv.slice(3, 5)).toEqual(['-c', 'core.longpaths=true'])
  await pressKey(pane, w, `remove-ok-${RM_PIECE}`)
  expect(await cardText(pane, 'repo')).not.toContain(RM_PIECE)
})

test("worktrees: half removed and with a branch that no default branch holds, both are told, and the branch stays (D2, D8)", async ($, on) => {
  const half = { 'worktree remove': { exitCode: 255, stderr: 'error: Invalid argument' }, 'for-each-ref --contains=': { exitCode: 0, stdout: '' } }
  const { w, pane } = await removable($, on, half)
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  gitSays(w, { ...half, 'worktree list': { exitCode: 0, stdout: PORCELAIN(false) } })
  await pressKey(pane, w, 'remove')
  const text = await unwrapped(pane)
  expect([text.includes(spaceless(`Delete the rest by hand: ${RM_FOLDER}`)), text.includes(spaceless('Its branch is kept: its commits are not in main')), gits(w).at(-1)]).toEqual([true, true, `worktree remove ${RM_FOLDER}`])
})

test("worktrees: a folder whose .git file went in a removal cut off shows nothing of the main checkout's as its own, at either press (D1, D8)", async ($, on) => {
  const { w, pane } = await removable($, on)
  const owners = { 'status ': { exitCode: 0, stdout: '?? owners-notes.txt\0 M src/owners-work.ts\0' }, 'rev-parse --show-prefix': { exitCode: 0, stdout: `.claude/worktrees/${RM_PIECE}/\n` } }
  const says = async () => {
    const text = await unwrapped(pane)
    return [text.includes(spaceless(`× Not removed: a removal of it broke off, and Git no longer knows the folder. Delete it by hand: ${RM_FOLDER}. Then: git worktree prune, and git branch -d ${RM_BRANCH}.`)), text.includes('owners-')]
  }
  gitSays(w, owners)
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  expect([await says(), await buttonsOf(pane, 'repo-row-')]).toEqual([[true, false], ['Copy', 'Retry', 'Keep it']])
  gitSays(w)
  await pressKey(pane, w, 'remove-retry')
  gitSays(w, owners)
  await pressKey(pane, w, 'remove')
  expect([await says(), gits(w)]).toEqual([[true, false], []])
})

test('worktrees: a branch that no default branch holds stays: the list says so, nothing asks for its deletion, and OK takes the row away (WT4i, D2, E3.173, F3.63, D3.76)', async ($, on) => {
  // Closed unmerged, or landed as a squash: git says the same of both.
  const { w, pane } = await removable($, on, { 'for-each-ref --contains=': { exitCode: 0, stdout: '' } })
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  const why = 'its commits are not in main or origin/main: not merged, or squashed into one new commit'
  expect(await cardText(pane, 'repo')).toContain(`▲ Its branch stays: ${why}`)
  expect(await cardText(pane, 'repo')).not.toContain('🌿 its branch')
  // No file of the owner's goes for it: the button is no forced one.
  expect(await buttonsOf(pane, 'repo-row-')).toEqual(['Copy', 'Remove', 'Keep it'])
  await pressKey(pane, w, 'remove')
  expect(gits(w)).toEqual([`worktree move ${RM_FOLDER} ${RM_ASIDE}`, `worktree move ${RM_ASIDE} ${RM_FOLDER}`, `worktree remove ${RM_FOLDER}`])
  const text = await cardText(pane, 'repo')
  expect(text).toContain(`✓ ${RM_PIECE} removed`)
  expect(text).toContain(`Its branch is kept: ${why}. Once it is not needed: git branch -D ${RM_BRANCH}`)
  expect(w.toasts).toEqual([])
  await pressKey(pane, w, `remove-ok-${RM_PIECE}`)
  expect(await cardText(pane, 'repo')).not.toContain(RM_PIECE)
})

test("worktrees: after one whose branch was kept, the buttons of the next one's list are that one's, and each OK takes its own row away (plan 2026-12-22-2352-removing-pressing-showing, D3)", async ($, on) => {
  const other = '2026-12-11-other'
  const folder = `/repo/.claude/worktrees/${other}`
  const { w, pane } = await removable($, on, {
    'worktree list': { exitCode: 0, stdout: `${PORCELAIN()}worktree ${folder}\nHEAD c3\nbranch refs/heads/dforge/${other}\n\n` },
    'for-each-ref --contains=': { exitCode: 0, stdout: '' },
  })
  put(w, `${WORK}/${other}/plan.md`, LANDED(BUILT_OTHER))
  put(w, `${folder}/README.md`, 'x')
  await pressKey(pane, w, 'pane-refresh')
  const removes = (at: string) => [`worktree move ${at} ${at}.dforge-check`, `worktree move ${at}.dforge-check ${at}`, `worktree remove ${at}`]
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  await pressKey(pane, w, 'remove')
  await pressKey(pane, w, `remove-${other}`)
  expect(await buttonsOf(pane, 'repo-row-')).toEqual(['Copy', 'OK', 'Remove', 'Keep it'])
  await pressKey(pane, w, 'remove-keep')
  expect(await buttonsOf(pane, 'repo-row-')).toEqual(['Copy', 'Remove', 'OK'])
  await pressKey(pane, w, `remove-${other}`)
  await pressKey(pane, w, 'remove')
  expect(gits(w)).toEqual([...removes(RM_FOLDER), ...removes(folder)])
  await pressKey(pane, w, `remove-ok-${other}`)
  const text = await cardText(pane, 'repo')
  expect([text.includes(`✓ ${RM_PIECE} removed`), text.includes(`✓ ${other} removed`)]).toEqual([true, false])
})

test('worktrees: the empty folder a failed removal left goes at the next reading (D8)', async ($, on) => {
  const { w } = await removable($, on)
  for (const path of Object.keys(w.files)) if (path.startsWith(`${RM_FOLDER}/`)) delete w.files[path]
  w.emptyDirs.add(RM_FOLDER)
  await w.clock.advance(31_000)
  expect(w.calls).toContain(`remove ${RM_FOLDER}`)
})

test('worktrees: on Linux and macOS the list says a terminal standing in the folder is not seen (WT4u)', async ($, on) => {
  const { w, pane } = await removable($, on, {}, {})
  await pressKey(pane, w, `remove-${RM_PIECE}`)
  expect(await cardText(pane, 'repo')).toContain('A terminal standing in it is not seen here.')
})

// ---- Plan 2026-12-22-2352-removing-pressing-showing, phase 1: what Remove shows, what it refuses, what it leaves (D1, D2) ----

const LOOK = `remove-${RM_PIECE}`
/** Files of the worktree, each with its size in bytes and the folders it stands in. */
const holds = (w: World, files: Record<string, number>, mtimeMs = NOW) => {
  for (const [path, size] of Object.entries(files)) put(w, `${RM_FOLDER}/${path}`, 'x'.repeat(size), mtimeMs)
}
/** Git's answer to what the worktree holds: `w.status`, and these ignored entries. */
const ignores = (w: World, ...names: string[]) => gitSays(w, { 'status ': { exitCode: 0, stdout: looseIn(w, ...names) } })
const goes = async (pane: any) => {
  const text = await cardText(pane, 'repo')
  return text.slice(text.indexOf('Goes with it:'), text.indexOf(' [ '))
}

test('worktrees: a look that git did not answer removes nothing, at either press; Retry looks again (D1, A3.15, F3.58, G3.50, R2)', async ($, on) => {
  const { w, pane } = await removable($, on)
  for (const [answer, why] of [
    [{ exitCode: 128, stderr: 'fatal: index file corrupt\nmore' }, 'fatal: index file corrupt.'],
    [{ exitCode: null, stderr: 'timed out after 30000 ms' }, 'timed out after 30000 ms.'],
    [{ exitCode: 0, stdout: '!! .env\0!! src/a.', isStdoutTruncated: true }, 'git lists more than the cockpit reads.'],
  ] as const) {
    gitSays(w, { 'status ': answer })
    await pressKey(pane, w, LOOK)
    expect(await cardText(pane, 'repo')).toContain(`× Not removed: what goes with it could not be read: ${why}`)
    expect(await buttonsOf(pane, 'repo-row-')).toEqual(['Copy', 'Retry', 'Keep it'])
    // The first look that works shows its list, and no more.
    gitSays(w)
    await pressKey(pane, w, 'remove-retry')
    expect([await goes(pane), gits(w)]).toEqual([`Goes with it: ◌ a build makes again: node_modules/, 2 KB 🌿 its branch ${RM_BRANCH}`, []])
    gitSays(w, { 'status ': answer })
    await pressKey(pane, w, 'remove')
    expect(await cardText(pane, 'repo')).toContain(`× Not removed: what goes with it could not be read: ${why}`)
    await pressKey(pane, w, 'remove-keep')
  }
  expect(gits(w)).toEqual([])
})

test("worktrees: Remove's two questions to git see untracked files whatever the owner's setting, and leave the owner's GIT_CONFIG_COUNT alone (D1, R8)", async ($, on) => {
  const { w, pane } = await removable($, on)
  await pressKey(pane, w, LOOK)
  await pressKey(pane, w, 'remove')
  const asked = w.procs.filter(one => /^git .*(?:status --porcelain|worktree remove)/.test(one.argv.join(' ')))
  expect(asked.map(one => one.argv.slice(0, 5))).toEqual([['git', '-c', 'status.showUntrackedFiles=normal', '--no-optional-locks', 'status'], ['git', '-c', 'status.showUntrackedFiles=normal', '--no-optional-locks', 'status'], ['git', '-c', 'status.showUntrackedFiles=normal', '-c', 'core.longpaths=true']])
  expect(w.procs.filter(one => 'GIT_CONFIG_COUNT' in one.env)).toEqual([])
})

test('worktrees: each ignored entry stands in the list by its whole path, as the disk has it, with its own size (A2, G3.50, H3.20, F3.59)', async ($, on) => {
  const { w, pane } = await removable($, on)
  holds(w, { 'Dữ liệu/a.txt': 3072, '.env': 90, 'packages/api/.env': 40, 'packages/api/a.ts': 400_000, 'my notes.db': 2048, 'dist/a.js': 1024 })
  ignores(w, '.env', 'Dữ liệu/', 'dist/', 'my notes.db', 'node_modules/', 'packages/api/.env')
  await pressKey(pane, w, LOOK)
  expect(await goes(pane)).toBe(`Goes with it: ◌ ignored: .env 90 B, Dữ liệu/ 3 KB, my notes.db 2 KB, packages/api/.env 40 B ◌ a build makes again: dist/, node_modules/, 3 KB 🌿 its branch ${RM_BRANCH}`)
  // What cannot be looked at is said to be unknown, never nothing.
  w.failStat.add(`${RM_FOLDER}/.env`)
  w.failList.add(`${RM_FOLDER}/Dữ liệu`)
  await pressKey(pane, w, 'remove')
  expect(await goes(pane)).toContain('ignored: .env size not read, Dữ liệu/ size not read, my notes.db 2 KB')
  await pressKey(pane, w, 'remove')
  expect(gits(w).at(-1)).toBe(`branch -D ${RM_BRANCH}`)
})

test('worktrees: of a build among the sources the one .env is named, the rest counted, and no size is asked of what is not named (F3.59, R2)', async ($, on) => {
  const { w, pane } = await removable($, on)
  const objects = Array.from({ length: 2000 }, (_, i) => `src/${i % 40}/f${String(i).padStart(4, '0')}.o`)
  holds(w, { 'packages/api/v1/.env': 40 })
  ignores(w, ...objects, 'packages/api/v1/.env', 'lib/a.o')
  const looked: string[] = []
  w.failStat = new (class extends Set<string> {
    has(path: string) {
      looked.push(path)
      return false
    }
  })()
  await pressKey(pane, w, LOOK)
  const text = await goes(pane)
  expect(text).toContain('ignored: packages/api/v1/.env 40 B, lib/a.o')
  expect(text).toContain(', and 1,998 more in src/ 🌿')
  expect(looked.filter(path => path.startsWith(`${RM_FOLDER}/`)).length).toBeLessThan(21)
})

/** Presses `key` and answers the lists of the worktree's folders in rounds, each once all that stand open were asked for: the folders of each round. */
async function inRounds(w: World, pane: any, key: string): Promise<string[][]> {
  const held: { path: string; go: () => void }[] = []
  w.holdList = path => (path.startsWith(`${RM_FOLDER}/`) ? new Promise(resolve => held.push({ path, go: resolve })) : undefined)
  const press = pane.press({ key })
  const rounds: string[][] = []
  for (await w.clock.advance(100); held.length > 0; await w.clock.advance(100)) {
    rounds.push(held.map(one => one.path.slice(RM_FOLDER.length + 1)))
    for (const one of held.splice(0)) one.go()
  }
  w.holdList = null
  await press
  return rounds
}

test('worktrees: the ignored entries are read side by side, and so are the folders under one, so many at a time; their sizes are the same (plan 2026-12-23-0010-cockpit-layout, RM-10)', async ($, on) => {
  const { w, pane } = await removable($, on)
  // A hundred folders, each with one in it: 1 to 100 bytes there, 5,050 together.
  holds(w, Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`cache/${i}/in/a.o`, i + 1])))
  holds(w, { 'logs/a.log': 2048, 'dist/a.js': 1024 })
  ignores(w, 'cache/', 'logs/', 'dist/', 'node_modules/')
  const rounds = await inRounds(w, pane, LOOK)
  expect(await goes(pane)).toBe(`Goes with it: ◌ ignored: cache/ 4.9 KB, logs/ 2 KB ◌ a build makes again: dist/, node_modules/, 3 KB 🌿 its branch ${RM_BRANCH}`)
  expect(rounds[0]).toEqual(['cache', 'logs'])
  const below = rounds.map(one => one.filter(path => path.startsWith('cache/')).length)
  expect([below.reduce((sum, one) => sum + one, 0), Math.max(...below) <= 32, below.length < 12]).toEqual([200, true, true])
})

test('worktrees: past 20,000 files under one entry nothing more of it is counted or listed, and what was counted is the first of them (F3.59, RM-10)', async ($, on) => {
  const { w, pane } = await removable($, on)
  holds(w, Object.fromEntries(Array.from({ length: 20_500 }, (_, i) => [i < 15_000 ? `node_modules/a/${i}` : `node_modules/b/${i}`, i < 15_000 ? 1 : 3])))
  holds(w, Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`node_modules/c/${i}/in/a.js`, 1])))
  ignores(w, 'node_modules/')
  await pressKey(pane, w, LOOK)
  // Its one file of 2 KB from before, 15,000 of a byte and 5,000 of three.
  expect(await goes(pane)).toContain('a build makes again: node_modules/, over 31 KB')
  expect(w.calls.filter(one => one.startsWith(`list ${RM_FOLDER}/node_modules/c/`))).toEqual([])
})

test('worktrees: untracked and changed files are all named, ahead of what is ignored (R4)', async ($, on) => {
  const { w, pane } = await removable($, on)
  w.status = status({ untracked: 12, modified: 5 }, 0)
  holds(w, { 'untracked-0': 90, 'untracked-1': 3072 })
  await pressKey(pane, w, LOOK)
  const text = await goes(pane)
  expect(text).toContain('? 12 untracked: untracked-0 90 B, untracked-1 3 KB, untracked-2 size not read,')
  expect(text).toContain('untracked-11 size not read ● 5 changed: modified-0,')
  expect(text).toContain('modified-4 ◌ ')
})

/** A landed plan in a folder of its own in a project that ignores docs/dforge: the worktree's files, and what was copied back. */
async function copied($: any, on: any, there: Record<string, string>, here: Record<string, string>) {
  const { w, pane } = await removable($, on)
  delete w.files[`/repo/${D1}`]
  const at = `${WORK}/${RM_PIECE}`
  for (const [path, text] of Object.entries(there)) put(w, `${RM_FOLDER}/${at}/${path}`, text, NOW + 1000)
  for (const [path, text] of Object.entries({ ...here, 'plan.md': LANDED(UNMARKED) })) put(w, `/repo/${at}/${path}`, text, NOW + 60_000)
  gitSays(w, { 'status ': { exitCode: 0, stdout: looseIn(w, 'docs/dforge/') } })
  await w.clock.advance(31_000)
  return { w, pane, at }
}
const LACKS = '▲ the main checkout lacks, or has older: '
const WHOLE = { 'plan.md': 'p', 'verify.md': 'report', 'deferred.md': 'items', 'evidence/export.png': 'png' }

test("worktrees: the plan's files that the main checkout has not stand in a row of their own: copied in part, one folder too deep, and none when all were (D1, A3.46)", async ($, on) => {
  const part = await copied($, on, WHOLE, {})
  await pressKey(part.pane, part.w, LOOK)
  expect(await goes(part.pane)).toContain(`${LACKS}deferred.md, evidence/export.png, verify.md ◌ ignored: docs/dforge/`)
  // It is told, not refused: the second press removes.
  await pressKey(part.pane, part.w, 'remove')
  expect(gits(part.w).length).toBe(REMOVED)
})
test("worktrees: the plan's own folders are read side by side too, and what the main checkout lacks is found in every one (A3.46, plan 2026-12-23-0010-cockpit-layout, RM-10)", async ($, on) => {
  const lacking = 'evidence/run-39/shot.png'
  const there = { ...WHOLE, ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`evidence/run-${i}/shot.png`, 'png'])) }
  const { w, pane } = await copied($, on, there, Object.fromEntries(Object.entries(there).filter(([path]) => path !== lacking)))
  const rounds = await inRounds(w, pane, LOOK)
  expect(await goes(pane)).toContain(`${LACKS}${lacking} ◌ ignored: docs/dforge/`)
  // Down to the piece one by one, the forty in two rounds, then the sizes from the top again.
  expect(rounds.length).toBeLessThan(16)
})

test("worktrees: the plan's files copied one folder too deep are lacking; copied whole, a note's own .gitignore aside, no row speaks of them (A3.46)", async ($, on) => {
  const deep = await copied($, on, WHOLE, Object.fromEntries(Object.entries(WHOLE).map(([path, text]) => [`${RM_PIECE}/${path}`, text])))
  await pressKey(deep.pane, deep.w, LOOK)
  expect(await goes(deep.pane)).toContain(`${LACKS}deferred.md, evidence/export.png, verify.md ◌`)
  for (const [path, text] of Object.entries(WHOLE)) if (path !== 'plan.md') put(deep.w, `/repo/${deep.at}/${path}`, text, NOW + 60_000)
  put(deep.w, `${RM_FOLDER}/${deep.at}/.gitignore`, '*handoff.md\n.gitignore\n', NOW)
  await pressKey(deep.pane, deep.w, 'remove-keep')
  await pressKey(deep.pane, deep.w, LOOK)
  expect(await goes(deep.pane)).not.toContain(LACKS)
})

test('worktrees: a file written in the worktree after its copy is told of; one that is only newer by its time, with the same words, is not; other pieces and the old layout too (A3.46, R5)', async ($, on) => {
  const { w, pane, at } = await copied($, on, WHOLE, WHOLE)
  // The report went on after the copy; the design's copy was made with the worktree and never changed.
  put(w, `${RM_FOLDER}/${at}/verify.md`, 'REPORT', NOW + 90_000)
  put(w, `/repo/${WORK}/2026-12-09-0900-all/design.md`, 'design', NOW)
  put(w, `${RM_FOLDER}/${WORK}/2026-12-09-0900-all/design.md`, 'design', NOW + 90_000)
  await pressKey(pane, w, LOOK)
  expect(await goes(pane)).toContain(`${LACKS}verify.md ◌`)
  await pressKey(pane, w, 'remove-keep')
  // A second plan built on the same branch, a design that follows, a plan of the old layout.
  put(w, `${RM_FOLDER}/${WORK}/2026-12-11-0900-next/plan.md`, 'p', NOW + 90_000)
  put(w, `${RM_FOLDER}/${FOLDER}/2026-12-01-other.verify.md`, 'r', NOW + 90_000)
  await pressKey(pane, w, LOOK)
  expect(await goes(pane)).toContain(`${LACKS}plans/2026-12-01-other.verify.md, verify.md, work/2026-12-11-0900-next/plan.md ◌`)
})

test("worktrees: where git tracks docs/dforge only what it ignores there can be lacking, and what the branch's commits hold is not looked at (A3.46, R5)", async ($, on) => {
  const { w, pane, at } = await copied($, on, { 'plan.md': 'p', 'verify.md': 'only committed here', 'evidence/run.log': 'log' }, {})
  gitSays(w, { 'status ': { exitCode: 0, stdout: looseIn(w, `${at}/evidence/run.log`) } })
  await pressKey(pane, w, LOOK)
  expect(await goes(pane)).toContain(`${LACKS}evidence/run.log ◌`)
})

test('worktrees: when git cannot say whether a default branch holds the commits, the folder goes and the branch stays (D2, R1)', async ($, on) => {
  const { w, pane } = await removable($, on, { 'for-each-ref --contains=': { exitCode: 128, stderr: 'fatal: bad object' } })
  await pressKey(pane, w, LOOK)
  expect(await goes(pane)).toContain('▲ Its branch stays: whether main has its commits could not be asked')
  await pressKey(pane, w, 'remove')
  expect(gits(w).filter(one => one.startsWith('branch'))).toEqual([])
  expect(await cardText(pane, 'repo')).toContain(`Its branch is kept: whether main has its commits could not be asked. Once it is not needed: git branch -D ${RM_BRANCH}`)
})

test("worktrees: a branch that origin's default branch alone holds goes, whatever is out here; with no remote the plan's From line names the default branch (D2, E3.173)", async ($, on) => {
  const { w, pane } = await removable($, on, { 'for-each-ref --contains=': { exitCode: 0, stdout: 'refs/remotes/origin/main\n' } })
  await pressKey(pane, w, LOOK)
  await pressKey(pane, w, 'remove')
  expect(gits(w).at(-1)).toBe(`branch -D ${RM_BRANCH}`)
  expect(w.toasts).toContain(`Removed ${RM_PIECE} and its branch.`)
  const asked = () => w.procs.filter(one => one.argv[1] === 'for-each-ref').map(one => one.argv.slice(2))
  // For the list at each press, and again once the folder has gone: a session that was stopped may have committed meanwhile.
  expect(asked()).toEqual(Array(3).fill([`--contains=refs/heads/${RM_BRANCH}`, '--format=%(refname)', 'refs/heads/main', 'refs/remotes/origin/main']))
  // No remote, so nobody but the plan names a default branch.
  w.detect = detect({ mainRoot: '/repo', branch: 'feat/x', defaultBranch: null, remote: null })
  put(w, `/repo/${D1}`, LANDED(UNMARKED).replace('**Landed:**', '**From:** trunk at abc1234\n**Landed:**'))
  w.procs = []
  w.emptyDirs.delete(RM_FOLDER)
  gitSays(w, { 'for-each-ref --contains=': { exitCode: 0, stdout: '' } })
  await w.clock.advance(31_000)
  await pressKey(pane, w, LOOK)
  expect(asked()).toEqual([[`--contains=refs/heads/${RM_BRANCH}`, '--format=%(refname)', 'refs/heads/trunk']])
  expect(await goes(pane)).toContain('▲ Its branch stays: its commits are not in trunk: not merged, or squashed into one new commit')
})

test('worktrees: a commit that a stopped session made at the last moment keeps the branch (D2)', async ($, on) => {
  const { w, pane } = await removable($, on)
  await pressKey(pane, w, LOOK)
  const said = w.onProc!
  let hasGone = false
  w.onProc = argv => {
    if (argv.includes('remove')) hasGone = true
    return hasGone && argv[1] === 'for-each-ref' ? { exitCode: 0, stdout: '', stderr: '' } : said(argv)
  }
  await pressKey(pane, w, 'remove')
  expect(gits(w).at(-1)).toBe(`worktree remove ${RM_FOLDER}`)
  expect(await cardText(pane, 'repo')).toContain('Its branch is kept: its commits are not in main')
})

test("worktrees: a folder that git never moves is told in git's words at the first try, a submodule's with the way by hand (D2, D3.75)", async ($, on) => {
  const { w, pane } = await removable($, on, { 'worktree move': { exitCode: 128, stderr: 'fatal: working trees containing submodules cannot be moved or removed\n' } })
  w.agentsList = [{ cwd: RM_FOLDER, kind: 'background', sessionId: '5f3a9c1e-0000', status: 'idle' }]
  await pressKey(pane, w, LOOK)
  await pressKey(pane, w, 'remove')
  expect(await cardText(pane, 'repo')).toContain(`× Not removed: fatal: working trees containing submodules cannot be moved or removed. By hand: git worktree remove --force .claude/worktrees/${RM_PIECE}`)
  expect(gits(w)).toEqual([`worktree move ${RM_FOLDER} ${RM_ASIDE}`])
  gitSays(w, { 'worktree move': { exitCode: 128, stderr: "fatal: cannot move a locked working tree, lock reason: on a stick\nuse 'move -f -f' to override or unlock first" } })
  // The session was stopped: what goes has changed, and is shown again first.
  await pressKey(pane, w, 'remove-retry')
  await pressKey(pane, w, 'remove')
  expect(await cardText(pane, 'repo')).toContain('× Not removed: fatal: cannot move a locked working tree, lock reason: on a stick')
  expect(await cardText(pane, 'repo')).not.toContain('By hand')
})

test("worktrees: an open session of the owner's in the folder is told at either press: no list, nobody stopped (D2, A3.200)", async ($, on) => {
  const { w, pane } = await removable($, on)
  const theirs = { cwd: RM_FOLDER, kind: 'interactive', sessionId: '1a2b3c4d-0000', status: 'idle' }
  const background = { cwd: RM_FOLDER, kind: 'background', sessionId: '5f3a9c1e-0000', status: 'busy' }
  w.agentsList = [background, theirs]
  await pressKey(pane, w, LOOK)
  expect(await cardText(pane, 'repo')).toContain('In use: session 1a2b3c4d stands in it. Leave it there, or close it, then Retry.')
  expect(await cardText(pane, 'repo')).not.toContain('Goes with it')
  w.agentsList = [background]
  await pressKey(pane, w, 'remove-retry')
  expect(await goes(pane)).toContain('■ background session 5f3a9c1e will be stopped')
  // It came back between the presses.
  w.agentsList = [background, theirs]
  await pressKey(pane, w, 'remove')
  expect(await cardText(pane, 'repo')).toContain('In use: session 1a2b3c4d stands in it.')
  expect([w.procs.filter(one => one.argv[1] === 'stop'), gits(w)]).toEqual([[], []])
})

for (const [name, os, act] of [
  ['on Windows Remove goes on, for the trial move holds whoever stands there', { OS: 'Windows_NT' }, async (w: World, pane: any) => {
    await pressKey(pane, w, 'remove')
    expect(gits(w).length).toBe(REMOVED)
  }],
  ['elsewhere the second press is refused with the way by hand', {}, async (w: World, pane: any) => {
    await pressKey(pane, w, 'remove')
    expect(await cardText(pane, 'repo')).toContain(`× Not removed: who stands in it could not be listed. Retry, or by hand: git worktree remove .claude/worktrees/${RM_PIECE}`)
    expect([await buttonsOf(pane, 'repo-row-'), gits(w)]).toEqual([['Copy', 'Retry', 'Keep it'], []])
    w.agentsList = []
    await pressKey(pane, w, 'remove-retry')
    expect(await goes(pane)).not.toContain('could not be listed')
    await pressKey(pane, w, 'remove')
    expect(gits(w).length).toBe(REMOVED)
  }],
] as [string, Record<string, string>, (w: World, pane: any) => Promise<void>][]) {
  test(`worktrees: with sessions that cannot be listed the list says so and nobody is stopped; ${name} (D2, R6)`, async ($, on) => {
    const { w, pane } = await removable($, on, {}, os)
    w.agentsList = { error: 'no' } as any
    await pressKey(pane, w, LOOK)
    expect(await goes(pane)).toContain('▲ who stands in it could not be listed: no session is stopped')
    await act(w, pane)
    expect(w.procs.filter(one => one.argv[1] === 'stop')).toEqual([])
  })
}
