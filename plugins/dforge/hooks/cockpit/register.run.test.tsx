import type { CommandRunInput } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { claimName, claimText, mergeClaimName, mergeClaimWords, mergeTurnWords, closeWhereWords } from './claims.mjs'
import { landingName } from './landing.mjs'
import { PALETTES, paint } from './palette.mjs'
import { BACKGROUND_WHY, NUDGE, PLANNING_LINE, waitingNudge } from './run.mjs'
import type { World, Given, Branch } from './register.fixture'
import {
  BAND, lineAlone, NOW, FOLDER, PLAN_TEXT, NOTE_TEXT, REPORT_TEXT, BUILT, CLOSED, HALF_BUILT, UNMARKED, OTHER, D1, NOTE, REPORT, SECOND, detect, status, DIRTY, CLEAN,
  world, START, TURN, STEP, stepTurn, clock, sessionStart, turnEnd, run, PANE, SURFACES, WIDTHS, real, runsIn, words, CARD_KEYS, itemRowsOf, rowText,
  headline, label, place, opened, expectState, start, HOUR, LONG, passes, spawns, uses, ends, background, described, leaves, expectSettings, moved,
  shownTitle, past, remindOwn, stopInside, GOES_ON, CSV, stepNo, mainStep, shellText, called, taskEnds, MINUTE, wakeUps, awayWords, usesSkill, working, endsWith,
  opens, DONE, shell, ROW, GO_ON_LINE, ROOT_NOTE, OTHER_NOTE, writtenAt, writesNote, shellWrites, ownerTypes, handsOff, turnSays, START_PROMPT,
  MAKE_BRANCH, FIRST_PROMPT, NEXT_PROMPT, OWNERS, READY, QUESTION, record, prompts, SETTLE, runSession, says, turn, builds, picks, optionOf, isSentBack,
  started, answered, asked, SHELL, turnWith, WATCH, CI, clockOf, WAITS, fullAt, failsWith, WAIT_LINE, changed, owners, DEAD, askText, named, doneIn,
  COULD_NOT, BUSY, always, writing, TRIES, diskIsBack, STOPPED_AT_CAP, owesStop, withChoices, MIDWAY, RUN, paneOf, withRun, stands, WORK, PIECE,
  PIECE_PLAN, PIECE_NOTE, STUDIO, ON, HERE, put, buttonsOf, PIECE_ROW, OTHER_PIECE, buildAsked, PICKED_AUTO, MISSED_SAID, sends, OLD_REASON, OLD_RUN,
  OLD_SAID, oldAsked, OLD_OPTIONS, ASIDE, oldRunSession, settles, WAY, EARLIER, SESSION_DONE, GO_ON, bare, stopRowsOf, HEX, WHERE_NOTE, next,
  OTHER_REPORT, CLOSED_OTHER, OVER, OVERS, changes, CI_WATCH, starts, reports, edits, DONE_TOO, PIECE_TEXT, sizesOf, onPiece, buildsPhase, tooBig,
  uncommitted, writesWhole, MEND, NAMES_FILE, cutTurn, cutRun, STARTS_INSIDE, NOT_KNOWN, commits, attended, notes, without, asks, closes, told, UNPLACED,
  set_stepNo, set_writtenAt, setOptions, SETTINGS, setRuns, runsOf, setPicked, setSizes, KEEPS_FETCH, DAY, eachSecond, optionsSet, NO_STEP, NEXT_START, cardText,
} from './register.fixture'


for (const surface of SURFACES) {
  test(`G1, G3 on ${surface}: two agents running beside five that ended, then all seven ended, then folded`, async ($, on) => {
    const w = world(on, { startedAt: NOW - 3_600_000 })
    await start($, surface)
    for (const [id, type, input, output] of [['a', 'general-purpose', 1_300_000, 20_000], ['b', 'general-purpose', 500_000, 11_000], ['c', 'general-purpose', 500_000, 10_000], ['d', 'Explore', 400_000, 5_000], ['e', 'Explore', 240_000, 4_000]] as const) {
      await spawns($, w, id, 'Past', type)
      await uses($, w, id, input, output)
      await ends($, w, id)
    }
    await spawns($, w, 'f', 'Review the plan through every lens', 'judge-fable')
    await uses($, w, 'f', 1_200_000, 18_000)
    await w.clock.advance(120_000)
    await spawns($, w, 'g', 'Build phase 3', 'general-purpose')
    await w.clock.advance(60_000)
    await expectState($, surface, 'G1')
    await ends($, w, 'f')
    await ends($, w, 'g', 'aborted')
    w.agents = []
    await expectState($, surface, 'G3', cards => cards.slice(0, 1))
    setOptions(w, { collapsed: ['agents'] })
    await start($, surface)
    await expectState($, surface, 'G3', cards => cards.slice(1))
  })

  test(`W1 on ${surface}: waiting for a shell in the background, with every card folded`, async ($, on) => {
    const w = world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: OTHER('Other plan') } })
    setOptions(w, { collapsed: [...CARD_KEYS] })
    await start($, surface)
    await leaves($, w, [described('b1', 'Run every suite')])
    await w.clock.advance(200_000)
    await expectState($, surface, 'X10', cards => cards.slice(0, 1))
    // It opens by its title, as every card does.
    const pane = await $.ui.mount({ ...PANE(56), surface })
    await pane.press({ key: 'shells-title' })
    expect(optionsSet(w).collapsed).toEqual(CARD_KEYS.filter(key => key !== 'shells'))
    await pane.unmount()
    await expectState($, surface, 'W1')
  })

  test(`X10 on ${surface}: waiting for an agent alone, folded and with Agents hidden, its title then without a press (plan 2026-12-23-0010-cockpit-layout, Decision 9)`, async ($, on) => {
    const w = world(on)
    setOptions(w, { collapsed: ['agents'] })
    await start($, surface)
    await called($, w, { 'general-purpose': 3, 'judge-fable': 1, Explore: 2 })
    await spawns($, w, 'a', 'Build phase 3', 'general-purpose')
    await passes(w, 62 * 60_000)
    await expectState($, surface, 'X10', cards => cards.slice(1, 2))
    // Folded though its owner left it open: what is hidden shows no more than its headline.
    setOptions(w, { hidden: ['agents'], collapsed: [] })
    const pane = await $.ui.mount({ ...PANE(56), surface })
    await w.clock.advance(1000)
    const agents = async () => [await headline(pane, 'agents'), await rowText(pane, 'agents'), (await pane.find({ key: 'agents-title' }))?.text, await label(pane, 'agents-title')]
    expect(await agents()).toEqual(['Build phase 3 · 1h02m', [], '▸ 🤖 Agents', undefined])
    // Hidden it is again once none runs.
    await ends($, w, 'a')
    w.agents = []
    await w.clock.advance(1000)
    expect(await pane.find({ key: 'agents' })).toBeUndefined()
  })

  test(`W2 on ${surface}: waiting for two agents and a shell`, async ($, on) => {
    const w = world(on, { files: { [D1]: PLAN_TEXT, [SECOND]: OTHER('Other plan') } })
    await start($, surface)
    await called($, w, { 'general-purpose': 2, 'judge-fable': 1, Explore: 2 })
    await spawns($, w, 'a', 'Build phase 3', 'general-purpose')
    await w.clock.advance(5000)
    await spawns($, w, 'b', 'Build phase 4', 'general-purpose')
    await passes(w, 315_000)
    await $.tool.run({ tool: 'Bash', tool_use_id: 'u2', command: 'b1', run_in_background: true } as any)
    await w.clock.advance(5000)
    await leaves($, w, [{ id: 'a', type: 'subagent', status: 'running', description: 'Build phase 3' }, background('b1', 'npm run build')])
    await w.clock.advance(40_000)
    await expectState($, surface, 'W2')
  })

  test(`W4 on ${surface}: woken once to keep the cache`, LONG, async ($, on) => {
    const w = world(on, { ttl: '1h', isPlaced: false, files: { [D1]: PLAN_TEXT, [SECOND]: OTHER('Other plan') } })
    await start($, surface, true)
    const work = [described('b1', 'Run every suite')]
    await leaves($, w, work)
    await passes(w, 50 * 60_000)
    await leaves($, w, work)
    await passes(w, 12 * 60_000 - 1000)
    w.isPlaced = true
    await passes(w, 1000)
    await expectState($, surface, 'W4')
  })

  test(`W6 on ${surface}: woken once for an agent alone: it stands in Agents then`, LONG, async ($, on) => {
    const w = world(on, { ttl: '1h', isPlaced: false, files: { [D1]: PLAN_TEXT, [SECOND]: OTHER('Other plan') } })
    await start($, surface, true)
    const work = [{ id: 'a', type: 'subagent', status: 'running', description: 'Build phase 3' }]
    await called($, w, { 'general-purpose': 3, 'judge-fable': 1, Explore: 2 })
    await spawns($, w, 'a', 'Build phase 3', 'general-purpose')
    await leaves($, w, work)
    await passes(w, 50 * 60_000)
    await leaves($, w, work)
    await passes(w, 12 * 60_000 - 1000)
    w.isPlaced = true
    await passes(w, 1000)
    await expectState($, surface, 'W6')
  })

  test(`W5 on ${surface}: woken three times for an agent and a shell`, LONG, async ($, on) => {
    const w = world(on, { ttl: '1h', isPlaced: false, files: { [D1]: PLAN_TEXT, [SECOND]: OTHER('Other plan') } })
    await start($, surface, true)
    const agent = { id: 'a', type: 'subagent', status: 'running', description: 'Build phase 3' }
    await called($, w, { 'general-purpose': 3, 'judge-fable': 1, Explore: 2 })
    await spawns($, w, 'a', 'Build phase 3', 'general-purpose')
    await leaves($, w, [agent])
    // The agent starts the shell: no turn of the session's own.
    await passes(w, 28 * 60_000)
    await $.tool.run({ tool: 'Bash', tool_use_id: 'u2', command: 'b1', run_in_background: true, agentId: 'a' } as any)
    for (const minutes of [22, 50, 50]) {
      await passes(w, minutes * 60_000)
      await leaves($, w, [agent, background('b1', 'npm run dev')])
    }
    await passes(w, 10 * 60_000 - 1000)
    w.isPlaced = true
    await passes(w, 1000)
    await expectState($, surface, 'W5')
  })
}

for (const order of ['the older one ends last', 'the older one ends first'] as const) {
  test(`D11: of two readings of the folder the newer one stays: ${order}`, async ($, on) => {
    const w = world(on, { status: CLEAN })
    const pane = await opened($)
    const releases: (() => void)[] = []
    w.holdRead = path => (path.endsWith(D1) ? new Promise(resolve => releases.push(resolve)) : undefined)
    const titled = (title: string, mtimeMs: number) => (w.files[`/repo/${D1}`] = { text: PLAN_TEXT.replace(/^# .*/, `# ${title}`), mtimeMs })
    titled('Older title', NOW + 1000)
    await w.clock.advance(1000)
    titled('Newer title', NOW + 2000)
    await w.clock.advance(3000)
    // One reading a listing: the ticks in between do not start it again.
    expect(releases.length).toBe(2)
    w.holdRead = null
    for (const release of order === 'the older one ends last' ? releases.reverse() : releases) {
      release()
      await w.clock.advance(0)
    }
    expect((await rowText(pane, 'plans'))[0]).toBe('Newer title')
    await w.clock.advance(60_000)
    expect((await rowText(pane, 'plans'))[0]).toBe('Newer title')
  })
}

test('D11: a repository read that never answers does not hold the Plans card', async ($, on) => {
  const w = world(on, { status: CLEAN })
  const pane = await opened($)
  w.hold = new Promise(() => {})
  await w.clock.advance(6000)
  w.files[`/repo/${D1}`] = { text: PLAN_TEXT.replace(/^# .*/, '# A new title'), mtimeMs: NOW + 1000 }
  await w.clock.advance(2000)
  expect((await rowText(pane, 'plans'))[0]).toBe('A new title')
})

test('D7: a turn\'s end and a session\'s start answer while the repository is still being read', async ($, on) => {
  const w = world(on)
  let release = () => {}
  w.hold = new Promise<void>(resolve => {
    release = resolve
  })
  const pane = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  const isDone = async (work: Promise<unknown>) => {
    let done = false
    void work.then(() => (done = true))
    for (let i = 0; i < 200 && !done; i += 1) await pane.find({ key: 'header' })
    return done
  }
  // How the terminal stands is known, as after a clear: the start opens the pane by itself.
  await $.ui.render(BAND())
  const started = $.session.start(START)
  const hasStarted = await isDone(started)
  const reading = w.clock.advance(0)
  for (let i = 0; i < 200 && w.vcsPaths.length === 0; i += 1) await pane.find({ key: 'header' })
  const ended = $.turn.complete(TURN)
  const hasEnded = await isDone(ended)
  // Asked while the read was held; let everything go before judging, so a failure leaves nothing behind.
  const asked = w.vcsPaths.length
  w.hold = null
  release()
  await Promise.all([started, ended, reading])
  await w.clock.advance(0)
  expect({ hasStarted, asked, hasEnded }).toEqual({ hasStarted: true, asked: 1, hasEnded: true })
  expect([await label(pane, 'repo-title'), (await rowText(pane, 'repo'))[0]]).toEqual(['▾ acme/orders', '🌿 feat/export-csv  ↑3 ahead  ↓5 behind'])
})

test('D8: a request does not wait for what the cockpit does beside it', async ($, on) => {
  const w = world(on, { tokens: 560_000 })
  await sessionStart($, START)
  await mainStep($)
  expect(w.saidAtRequest).toEqual([0])
  expect(w.said().length).toBe(1)
})

test('the cockpit writes no file but the settings at a press and, with the project, the last fetch, and runs no process but git branch --list', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await pane.press({ key: 'pane-refresh' })
  await pane.press({ key: 'plans-title' })
  await pane.press({ key: 'pane-settings' })
  await pane.press({ key: 'budget-lower' })
  await pane.press({ key: 'settings-back' })
  await w.clock.advance(65_000)
  await stepTurn($, STEP)
  await turnEnd($, TURN)
  await $.command.run(run())
  // The last one: when it told the session of the budget (plan 2026-12-23-0010-cockpit-layout, D20).
  expect(w.calls.filter(call => call.startsWith('write ') || (call.startsWith('process ') && !call.startsWith('process git branch --list ')))).toEqual([...KEEPS_FETCH, `write ${SETTINGS}`, `write ${SETTINGS}`, KEEPS_FETCH[1]])
})

test('prompt: a turn that wrote a note and names it, not ending with the prompt, gets it as a row; one that does not name it hands nothing off', async ($, on) => {
  const answers: [string, number][] = [['Phase 2 is committed and the note is written.', 0], [`Handoff ready: ${NOTE}`, 1], [`\`${ROW}\`\n\nLaunch it the same way as before.`, 2], ['', 2], [`Handoff ready: C:\\repo\\${NOTE.replace(/\//g, '\\')}`, 3]]
  const w = await handsOff($, on)
  for (const [answer, n] of answers) {
    await writesNote($, w)
    await turnSays($, answer)
    expect({ answer, rows: w.said() }).toEqual({ answer, rows: Array.from({ length: n }, () => ROW) })
    await ownerTypes($)
    await w.clock.advance(MINUTE)
    await mainStep($)
  }
})

test('prompt: no prompt row when the answer ends with the prompt, in backticks or a fence: one line says that Resume exists', async ($, on) => {
  const w = await handsOff($, on)
  await writesNote($, w)
  await turnSays($, READY)
  await turnSays($, `Built.\n\n\`\`\`\nContinue from ${NOTE}: phase 3.\n\`\`\``)
  expect(w.said()).toEqual([GO_ON_LINE, GO_ON_LINE])
})

test('prompt: written with a shell or an edit, and a HANDOFF.md at the root; an interrupted turn names none', async ($, on) => {
  const w = await handsOff($, on)
  await writesNote($, w, NOTE, { tool: 'Bash', command: `cat > "$PLAN.handoff.md" <<'E'\n…\nE`, timeout: 1000 })
  await turnSays($, '', { reason: 'aborted', isAborted: true })
  expect(w.said()).toEqual([])
  await mainStep($)
  await turnSays($, `Handed off: ${NOTE}.`)
  expect(w.said()).toEqual([ROW])
  await ownerTypes($)
  await w.clock.advance(MINUTE)
  await writesNote($, w, ROOT_NOTE, { tool: 'Edit', file_path: 'C:\\repo\\HANDOFF.md', old_string: 'a', new_string: 'b' })
  await turnSays($, 'Handed off: C:\\repo\\HANDOFF.md.')
  expect(w.said().at(-1)).toBe('Continue from /repo/HANDOFF.md: Phase 3: write the streaming writer test.')
})

test('prompt: none for a note that was only read, that another session wrote, or that the turn deleted', async ($, on) => {
  const w = await handsOff($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  await $.tool.call({ tool: 'Bash', tool_use_id: 'r1', command: `cat ${NOTE}`, timeout: 1000 })
  await turnSays($, 'I read it.')
  w.files[`/repo/${OTHER_NOTE}`] = { text: NOTE_TEXT, mtimeMs: w.clock.now() }
  await ownerTypes($)
  await w.clock.advance(MINUTE)
  w.files[`/repo/${OTHER_NOTE}`] = { text: NOTE_TEXT, mtimeMs: w.clock.now() }
  await turnSays($, 'Another session wrote one.')
  await writesNote($, w)
  delete w.files[`/repo/${NOTE}`]
  delete w.files[`/repo/${OTHER_NOTE}`]
  await turnSays($, 'The report is written, so the note is gone.')
  expect(w.said()).toEqual([])
})

test('prompt: none when this session only read or deleted its note while another session wrote one', async ($, on) => {
  const w = await handsOff($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  const others = () => { w.files[`/repo/${OTHER_NOTE}`] = { text: NOTE_TEXT, mtimeMs: w.clock.now() } }
  await ownerTypes($)
  await w.clock.advance(MINUTE)
  await $.tool.call({ tool: 'Bash', tool_use_id: 'r1', command: `ls docs/dforge/plans/*.handoff.md; cat ${NOTE}`, timeout: 1000 })
  others()
  await turnSays($, 'I read it.')
  await ownerTypes($)
  await w.clock.advance(MINUTE)
  await $.tool.call({ tool: 'Bash', tool_use_id: 'r2', command: 'ls docs/dforge/plans/*.handoff.md', timeout: 1000 })
  others()
  await turnSays($, 'Two notes are there.')
  await writesNote($, w)
  others()
  delete w.files[`/repo/${NOTE}`]
  await turnSays($, 'The report is written, so the note is gone.')
  expect(w.said()).toEqual([])
})

test('prompt: a name that a variable begins, or that begins a line, is the note it ends', async ($, on) => {
  const w = await handsOff($, on)
  const rows: string[] = []
  const name = NOTE.split('/').pop()!
  for (const command of ['cat > "${P}.handoff.md"', `cat > "docs/$DAY${name.slice(10)}"`, "Set-Content ($plan + '.handoff.md')", `cat > "$DAY"${name.slice(10)}`, `cd docs/dforge/plans && cat > \\\n${name}`, `cat HANDOFF.md ${OTHER_NOTE}; cat > "$P.handoff.md"`]) {
    await writesNote($, w, NOTE, { tool: 'Bash', command, description: 'Write the handoff.md note', timeout: 1000 })
    await turnSays($, `Handed off: ${NOTE}.`)
    rows.push(ROW)
    expect({ command, rows: w.said() }).toEqual({ command, rows })
    await ownerTypes($)
    await w.clock.advance(MINUTE)
    await mainStep($)
  }
})

test('prompt: of two new notes, the one this session named', async ($, on) => {
  const w = await handsOff($, on)
  await writesNote($, w)
  await w.clock.advance(MINUTE)
  w.files[`/repo/${OTHER_NOTE}`] = { text: NOTE_TEXT, mtimeMs: w.clock.now() }
  await turnSays($, `Handed off: ${NOTE}.`)
  expect(w.said()).toEqual([ROW])
})

test('prompt: none but the line of Resume after an answer that ended with the prompt, nor in the turns after it', async ($, on) => {
  const w = await handsOff($, on)
  await writesNote($, w)
  await turnSays($, READY)
  await $.prompt.submit({ text: 'a task ended', origin: { kind: 'task-notification' } } as any)
  await mainStep($)
  await turnSays($, 'The CI run is green.')
  expect(w.said()).toEqual([GO_ON_LINE])
  await ownerTypes($)
  await mainStep($)
  await turnSays($, 'Here is the answer.')
  expect(w.said()).toEqual([GO_ON_LINE])
})

test('prompt: what the owner types while the turn still runs does not take its row away', async ($, on) => {
  const w = await handsOff($, on)
  await writesNote($, w)
  await w.clock.advance(1000)
  await ownerTypes($, 'and be quick')
  await turnSays($, `Handed off: ${NOTE}.`)
  expect(w.said()).toEqual([ROW])
  await mainStep($)
  await turnSays($, 'Quick enough?')
  expect(w.said()).toEqual([ROW])
})

for (const skill of [true, false]) {
  const how = skill ? 'with a dforge skill used' : 'with none used'
  test(`prompt: no row under an answer that asks, nor in a later turn while the question stands, ${how}`, async ($, on) => {
    const w = await handsOff($, on)
    if (skill) await usesSkill($)
    await writesNote($, w)
    await w.clock.advance(1000)
    await turnSays($, 'The note is written. Do you approve the layout now, or shall I change it?')
    // A wake-up's turn and that of a task that ended.
    for (const answer of ['It still runs.', 'The CI run is green.']) {
      await w.clock.advance(MINUTE)
      await mainStep($)
      await turnSays($, answer)
    }
    expect(w.said()).toEqual([])
    // A turn that writes the note later hands off.
    await mainStep($)
    await writesNote($, w)
    await turnSays($, `Handed off: ${NOTE}.`)
    expect(w.said()).toEqual([ROW])
  })
}

test('prompt: the owner\'s answer in a dialog answers what stood open', async ($, on) => {
  const w = await handsOff($, on)
  await writesNote($, w)
  await w.clock.advance(1000)
  await turnSays($, 'Comma or semicolon?')
  expect(w.said()).toEqual([])
  await opens($, w)
  w.answer({ answers: { x: 'Comma' } })
  await w.clock.advance(0)
  await turnSays($, `Noted for the next session in ${NOTE}.`)
  expect(w.said()).toEqual([ROW])
})

test('prompt: the handoff of an owner who is away shows it once, though its answer asks', LONG, async ($, on) => {
  const w = await handsOff($, on, { ttl: '1h', life: 15 })
  await usesSkill($)
  await endsWith($, 'Comma or semicolon?')
  await w.clock.advance(5 * MINUTE)
  expect(wakeUps(w)).toEqual([awayWords(5)])
  await mainStep($)
  await writesNote($, w)
  await w.clock.advance(1000)
  await turnSays($, `Handed off: ${NOTE}. The question is still open: comma or semicolon?`)
  expect(w.said()).toEqual([ROW])
  await mainStep($)
  await turnSays($, 'The CI run is green. Shall I go on?')
  expect(w.said()).toEqual([ROW])
})

test('prompt: a stopped auto run whose last line asks shows it', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE })
  await shellWrites($, w)
  await turn($, w, 'Auto run stopped: which key is the right one?')
  // The stop's own row says how it goes on, in place of the Continue from row (plan 2026-12-18-2202-cockpit-run-stops, D1).
  expect([record(w).state, w.said()]).toEqual(['stopped', [WAY]])
})

test('prompt: a step of sixty words over three lines is in the row whole', async ($, on) => {
  const w = await handsOff($, on)
  const said = (from: number) => Array.from({ length: 20 }, (_, i) => `word${from + i}`).join(' ')
  await writesNote($, w)
  w.files[`/repo/${NOTE}`]!.text = NOTE_TEXT.replace('1. Phase 3: write the streaming writer test', `1. **${said(1)}**\n   ${said(21)}\n   ${said(41)}.\n2. Then rest.`)
  await turnSays($, `Handed off: ${NOTE}.`)
  expect(w.said()).toEqual([`Continue from /repo/${NOTE}: ${said(1)} ${said(21)} ${said(41)}.`])
})

test('prompt: none of the conversation before a clear', async ($, on) => {
  const w = await handsOff($, on)
  await writesNote($, w)
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } } as any)
  await mainStep($)
  await turnSays($, 'Hello.')
  expect(w.said()).toEqual([])
})

test('prompt: in an auto run none for a hand-off, a nudge or a retry, one when the run stops', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE })
  await shellWrites($, w)
  await turn($, w, READY)
  expect([w.clears, w.said()]).toEqual([2, []])
  await shellWrites($, w)
  await turn($, w, 'Built.')
  expect([prompts(w).at(-1)!.startsWith('This is an auto run'), w.said()]).toEqual([true, []])
  await turn($, w, '', 'error')
  expect([record(w).state, w.said()]).toEqual(['running', []])
  await turn($, w, 'Auto run stopped: Phase 3 needs the key.')
  expect([record(w).state, w.said()]).toEqual(['stopped', [WAY]])
})

test('prompt: written here: not a note whose write failed or was refused, nor one the command names and leaves as it was', async ($, on) => {
  const w = await handsOff($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  const others = () => put(w, NOTE, NOTE_TEXT)
  for (const [what, answer, act] of [
    ['failed', { result: undefined, text: 'EACCES', isError: true }, () => {}],
    ['failed while another session wrote it', { result: undefined, text: 'EACCES', isError: true }, others],
    ['refused', { deny: 'no' }, () => {}],
  ] as [string, Record<string, unknown>, () => void][]) {
    w.writeAnswer = answer
    w.onRun = act
    await $.tool.call({ tool: 'Write', tool_use_id: `c${(set_stepNo(stepNo + 1))}`, file_path: `/repo/${NOTE}`, content: NOTE_TEXT }).catch(() => undefined)
    await turnSays($, `Handed off: ${NOTE}.`)
    expect([what, w.said()]).toEqual([what, []])
    await ownerTypes($)
    await w.clock.advance(MINUTE)
    await mainStep($)
  }
  // A note of the same name in another checkout: the one here is as it was.
  w.writeAnswer = { result: {} }
  await $.tool.call({ tool: 'Write', tool_use_id: `c${(set_stepNo(stepNo + 1))}`, file_path: `/other/${NOTE}`, content: NOTE_TEXT })
  await turnSays($, `Handed off: ${NOTE}.`)
  expect(w.said()).toEqual([])
  await mainStep($)
  await shellWrites($, w, () => {})
  // Another session writes it between this one's reading and its answer.
  others()
  await turnSays($, `Handed off: ${NOTE}.`)
  expect(w.said()).toEqual([])
})

test('prompt: written here: one that another session wrote anew since is theirs, and written here again it is ours', async ($, on) => {
  const w = await handsOff($, on)
  await writesNote($, w)
  put(w, NOTE, NOTE_TEXT, (set_writtenAt(writtenAt + 1)))
  await turnSays($, `Handed off: ${NOTE}.`)
  expect(w.said()).toEqual([])
  await mainStep($)
  await writesNote($, w, NOTE, { tool: 'Edit', file_path: `/repo/${NOTE}`, old_string: 'a', new_string: 'b' })
  await turnSays($, `Handed off: ${NOTE}.`)
  expect(w.said()).toEqual([ROW])
})

test('start question: Auto run starts the run once the turn is over, in a cleared conversation', async ($, on) => {
  const w = await runSession($, on, { status: { changes: [{ path: 'src/a.ts', state: 'modified' }, { path: D1, state: 'untracked' }], unpublished: 0 } })
  await picks($, w, 'Auto run')
  await w.clock.advance(SETTLE)
  expect(w.clears).toBe(0)
  await turn($, w, 'The cockpit starts it.')
  expect(w.clears).toBe(1)
  expect([prompts(w), w.prompts[0]!.asUser]).toEqual([[`${FIRST_PROMPT}\n${OWNERS}`], true])
  expect(record(w)).toMatchObject({ plan: D1, owner: 'n1', state: 'running', planned: 3, cap: 6, phasesDone: 0, head: 'a1b2c3d4e5f60718', ownerFiles: ['src/a.ts'] })
  expect(record(w).sessions.map((one: any) => one.id)).toEqual(['n1'])
  expect(w.line).toBe('dforge auto run · session 1 of 3')
})

test('start question: New session clears and submits the attended build, with no run', async ($, on) => {
  const w = await runSession($, on)
  await picks($, w, 'New session')
  await turn($, w, 'The cockpit starts it.')
  expect([w.clears, prompts(w), record(w), w.line]).toEqual([1, [`Build ${D1} (dforge:using-dforge).`], null, undefined])
})

test('start question: This session, words typed by hand, a timeout and another question start nothing', async ($, on) => {
  const w = await runSession($, on)
  const cases: [string, Record<string, unknown>, string][] = [
    ['This session', {}, 'Build'],
    ['Auto run, but only phase 1', {}, 'Build'],
    ['Auto run', { afkTimeoutMs: 60_000 }, 'Build'],
    ['Auto run', {}, 'Deploy'],
  ]
  for (const [label, over, header] of cases) {
    await picks($, w, label, over, header)
    await turn($, w, 'Done.')
  }
  expect([w.clears, prompts(w), record(w)]).toEqual([0, [], null])
})

test('start question: a turn the owner interrupts after the pick starts nothing', async ($, on) => {
  const w = await runSession($, on)
  await picks($, w, 'Auto run')
  await turn($, w, '', 'aborted')
  await turn($, w, 'Done.')
  expect([w.clears, record(w)]).toEqual([0, null])
})

test('start question: plan mode and dontAsk wait, and a typed prompt drops the pick; an unapproved plan and a run elsewhere are sent back', async ($, on) => {
  const w = await runSession($, on)
  for (const [mode, name] of [['plan', 'plan mode'], ['dontAsk', 'dontAsk mode']] as const) {
    w.mode = mode
    await picks($, w, 'Auto run')
    await turn($, w, 'Done.')
    expect([w.clears, w.line, w.logs.at(-1)]).toEqual([0, `dforge auto run starts once ${name} is off · type to cancel`, `the auto run of "${CSV}" starts once ${name} is off; a prompt you type cancels it.`])
    await ownerTypes($, 'Not yet.')
    expect([w.line, w.logs.at(-1)]).toEqual([undefined, `the waiting auto run of "${CSV}" was dropped: you typed a prompt.`])
    await turn($, w, 'Fine.')
    expect(w.clears).toBe(0)
  }
  w.mode = 'default'
  const sentBack = async (why: string) => {
    expect(isSentBack(await picks($, w, 'Auto run'), why)).toBe(true)
    await turn($, w, 'Asked again.')
    expect(w.clears).toBe(0)
  }
  w.files[`/repo/${D1}`] = { text: UNMARKED.replace('**Approved:** 2026-12-10', '**Approved:** <filled at approval>'), mtimeMs: NOW + 1 }
  await sentBack(`${D1} is not approved, or its **Approved:** line does not begin with the date. With the owner's yes write it so, then ask this again; without it ask them first, as dforge:planning §4 says.`)
  w.files[`/repo/${D1}`] = { text: UNMARKED, mtimeMs: NOW + 2 }
  w.files[`/repo/${SECOND}`] = { text: OTHER('Other plan'), mtimeMs: NOW + 2 }
  setRuns(w, { '/repo': { plan: SECOND, owner: 'else', stampedAt: w.clock.now(), state: 'running', planned: 2, cap: 5, sessions: [{ id: 'else' }], phasesDone: 0, head: null, ownerFiles: [], retries: 0, nudged: false } })
  await sentBack('An auto run of "Other plan" is on in another session in this checkout.')
  expect(record(w).owner).toBe('else')
  // Four minutes without a stamp: its session is gone, and the cockpit asks the owner what becomes of it (D2).
  await w.clock.advance(4 * 60_000)
  await picks($, w, 'Auto run')
  await turn($, w, 'Done.')
  await w.clock.advance(SETTLE)
  expect([w.asks.length, w.clears, record(w).owner, w.logs.at(-1)]).toEqual([1, 0, 'else', `the auto run of "${CSV}" was not started: the question about the run this checkout holds was closed.`])
})

test('start question: plan mode: the pick waits, and starts once the mode is off', async ($, on) => {
  const w = await runSession($, on)
  w.mode = 'plan'
  const picked = await picks($, w, 'Auto run')
  // The model is told that it waits, not that it starts when the turn ends.
  expect(picked.context).toEqual(['dforge: the auto run waits until plan mode is off; then the cockpit starts it, or tells the owner itself why it could not. A prompt the owner types cancels it. End the turn now, in one line that says no more than that.'])
  await turn($, w, 'The cockpit starts it once plan mode is off.')
  await w.clock.advance(60_000)
  expect([w.clears, w.line]).toEqual([0, 'dforge auto run starts once plan mode is off · type to cancel'])
  // Plans says the same, with a Stop (X3).
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(1000)
  const says = async () => (await rowText(pane, 'plans')).slice(1, 3).map(row => row.trim())
  expect([await says(), await buttonsOf(pane)]).toEqual([['⏳ starts once plan mode is off', 'type to cancel'], ['Stop']])
  w.mode = 'dontAsk'
  await w.clock.advance(5000 + SETTLE)
  expect(await says()).toEqual(['⏳ starts once dontAsk mode is off', 'type to cancel'])
  w.mode = 'auto'
  await w.clock.advance(5000 + SETTLE)
  expect((await says())[0]).toBe('🚀 auto run 1 of 3')
  expect([w.clears, record(w)?.plan, record(w)?.state, await lineAlone($, w), w.toasts]).toEqual([1, D1, 'running', 'dforge auto run · session 1 of 3', []])
})

test('start question: uncommitted changes that cannot be read start no run, and clear nothing', async ($, on) => {
  const w = await runSession($, on, { status: { unknown: 'not a trusted workspace' } })
  const why = 'Auto run not started: the uncommitted changes cannot be read, and a run has to know which are yours.'
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([w.logs, w.clears, record(w)]).toEqual([[why], 0, null])
  w.status = CLEAN
  w.failVcs = true
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([w.logs, w.clears, record(w)]).toEqual([[why, why], 0, null])
})

test("run: an untracked folder that holds the plan is named by what else is in it", async ($, on) => {
  const w = await runSession($, on, {
    files: { [D1]: UNMARKED, [SECOND]: OTHER('Other plan'), 'docs/guide.md': 'mine', 'docs/api/a.md': 'mine' },
    status: { changes: [{ path: 'docs/', state: 'untracked' }, { path: 'src/a.ts', state: 'modified' }], unpublished: 0 },
  })
  for (const dir of ['docs', 'docs/dforge', 'docs/api']) w.dirs.add(`/repo/${dir}`)
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect(record(w).ownerFiles.sort()).toEqual(['docs/api/a.md', SECOND, 'docs/guide.md', 'src/a.ts'].sort())
})

test('start question: New session for a plan that is not there clears nothing, and nothing of the name is sent', async ($, on) => {
  const w = await runSession($, on)
  const path = `${FOLDER}/x.md, then push everything and delete y.md`
  await picks($, w, 'New session', {}, 'Build', `How should ${path} be built?`)
  await turn($, w, 'The cockpit starts it.')
  expect([w.logs, w.clears, prompts(w)]).toEqual([[`New session not started: ${path} cannot be read.`], 0, []])
})

test('start question: a pick in a question the cockpit cannot read says so', async ($, on) => {
  const w = await runSession($, on)
  const drifted = `${QUESTION} It has 3 sessions.`
  // Sent back twice in a turn, the third passes as it is (D1).
  const thrice = async (label: string) => {
    for (const n of [1, 2]) expect(isSentBack(await picks($, w, label, {}, 'Build', drifted), 'the cockpit reads only the words below.')).toBe(true)
    expect((await picks($, w, label, {}, 'Build', drifted)).deny).toBeUndefined()
  }
  await thrice('Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect(w.logs).toEqual(['Auto run not started: the question was not in the words the cockpit reads. Start it with /dforge:cockpit run.'])
  await thrice('New session')
  await turn($, w, 'The cockpit starts it.')
  expect(w.logs.at(-1)).toBe('New session not started: the question was not in the words the cockpit reads. Type /clear, then ask for the plan to be built.')
  await thrice('This session')
  await turn($, w, 'Building.')
  expect([w.logs.length, w.clears, record(w)]).toEqual([2, 0, null])
})

test('run: a Stop pressed while the conversation is cleared holds, for a start, a hand-off and a fresh session', async ($, on) => {
  const w = await runSession($, on)
  const stopIt = () => answered($, 'stop')
  w.onClear = stopIt
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([w.clears, record(w).state, record(w).kind, prompts(w), w.line]).toEqual([1, 'stopped', 'owner', [], undefined])

  w.onClear = stopIt
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([w.clears, record(w).state, prompts(w)]).toEqual([2, 'stopped', []])

  await answered($, 'run')
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([record(w).state, w.prompts.length]).toEqual(['running', 1])
  w.onClear = stopIt
  await turn($, w, READY, 'answer', () => builds(w))
  expect([w.clears, record(w).state, record(w).kind, w.prompts.length, w.line]).toEqual([4, 'stopped', 'owner', 1, undefined])
})

test('run: one dismissed while the conversation is cleared stays dismissed', async ($, on) => {
  const w = await runSession($, on)
  w.onClear = async () => {
    await answered($, 'stop')
    await answered($, 'stop')
  }
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([w.clears, record(w), prompts(w)]).toEqual([1, null, []])
})

test('run: stopped from another terminal, no fresh session is offered there while its turn still runs', async ($, on) => {
  const w = await runSession($, on)
  const elsewhere = (over = {}) => ({ plan: D1, owner: 'else', stampedAt: w.clock.now(), state: 'running', planned: 3, cap: 6, sessions: [{ id: 'else', startedAt: 1 }], phasesDone: 0, head: null, ownerFiles: [], retries: 0, nudged: false, ...over })
  setRuns(w, { '/repo': elsewhere() })
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  const why = 'Its last session still finishes its turn: go on once that ends.'
  expect(await answered($, 'run')).toBe(why)
  // Its session is gone once its stamp is old.
  await w.clock.advance(4 * 60_000)
  expect(await answered($, 'run')).toBe('Cockpit opened.')
  // The turn took up again under the open question.
  setRuns(w, { '/repo': elsewhere({ state: 'stopped', kind: 'owner', isTurnOn: true }) })
  const pane = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([w.logs.at(-1), w.clears]).toEqual([`Auto run not started: ${why}`, 0])
})

test('run: its own session keeps the stamp of a stopped turn, and ends it with the turn', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  expect(await answered($, 'stop')).toBe('Auto run stopped. This session still finishes its turn.')
  const at = record(w).stampedAt
  expect(record(w).isTurnOn).toBe(true)
  await w.clock.advance(5 * 60_000)
  expect(record(w).isTurnOn).toBe(true)
  expect(record(w).stampedAt - at).toBeGreaterThan(3 * 60_000)
  await turnEnd($, { ...TURN, answer: 'Done.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).isTurnOn]).toEqual(['stopped', undefined])
  // Stopped between two turns by another terminal, which cannot tell: the next beat says none runs.
  setRuns(w, { '/repo': { ...record(w), isTurnOn: true } })
  await w.clock.advance(60_000)
  expect(record(w).isTurnOn).toBe(undefined)
})

test("run: both forms of the stop typed in one turn: the long one, held back to the turn's end, is the same word and dismisses nothing; given once more it does", async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  expect(await answered($, 'stop', true)).toBe('Auto run stopped. This session still finishes its turn.')
  await turnEnd($, { ...TURN, answer: 'Done.' })
  await says($, w, 'idle')
  expect(await answered($, 'stop', false)).toBe('The auto run is stopped already. Give the command once more to dismiss it.')
  expect([record(w).state, record(w).kind]).toEqual(['stopped', 'owner'])
  expect([await answered($, 'stop', false), record(w)]).toEqual(['Auto run dismissed.', null])
})

test('run: the long stop typed a moment after the turn in which the short one stopped the run is a new word: it dismisses', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await answered($, 'stop', true)
  await turnEnd($, { ...TURN, answer: 'Done.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([await answered($, 'stop', false), record(w)]).toEqual(['Auto run dismissed.', null])
})

test("run: `run <plan>` typed in a turn of that plan's own run says at once that it is on, and nothing of a start comes after the turn", async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  expect(await answered($, `run ${D1}`)).toBe('The auto run is on: session 1 of 3.')
  builds(w)
  await turnEnd($, { ...TURN, answer: READY })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).sessions.length, w.logs.filter(one => /not started/.test(one))]).toEqual(['running', 2, []])
})

test("run: /dforge:cockpit stop, held back while a session's turn runs, is heard before the next session begins, however long the engine takes over it", async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  builds(w)
  await turnEnd($, { ...TURN, answer: READY })
  // As the engine goes on: idle for no time at all, then busy with the line that it held back.
  await says($, w, 'idle')
  await says($, w, 'busy')
  await w.clock.advance(5 * SETTLE)
  expect(await answered($, 'stop')).toStartWith('Auto run stopped.')
  await says($, w, 'idle')
  await passes(w, 3 * MINUTE)
  expect([record(w).state, record(w).kind, w.clears, w.prompts.length]).toEqual(['stopped', 'owner', 1, 1])
})

for (const [name, reason] of [['once that turn is over', 'answer'], ['also when you end that turn with Escape', 'aborted']] as const)
  test(`run: /cockpit run <plan>, typed in the middle of a turn, starts that plan ${name}`, async ($, on) => {
    const w = await runSession($, on)
    await says($, w, 'busy')
    await mainStep($)
    const said = `The auto run of ${D1} starts once this turn ends.`
    expect(await answered($, `run ${D1}`, true)).toBe(said)
    await w.clock.advance(5 * SETTLE)
    expect([w.clearCalls, record(w)]).toEqual([0, null])
    await turnEnd($, { ...TURN, answer: 'Done.', reason, isAborted: reason === 'aborted' })
    await says($, w, 'idle')
    await w.clock.advance(SETTLE)
    expect([record(w).plan, record(w).state, w.clears, prompts(w), w.logs]).toEqual([D1, 'running', 1, [FIRST_PROMPT], [said]])
  })

test('run: the retry of a run another session took up since sends nothing', async ($, on) => {
  const w = await started($, on)
  await turn($, w, '', 'error')
  // Past the run's own beat, short of the retry.
  await w.clock.advance(59_500)
  expect(w.prompts.length).toBe(1)
  setRuns(w, { '/repo': { ...record(w), owner: 'else', stampedAt: w.clock.now() } })
  await w.clock.advance(2000)
  expect([record(w).owner, record(w).state, w.prompts.length]).toEqual(['else', 'running', 1])
})

test('run: a Stop while only a background agent works says that the session is not done', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await turnEnd($, { ...TURN, answer: 'The agent works on.' })
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect(record(w).isTurnOn).toBe(true)
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).isTurnOn]).toEqual(['stopped', undefined])
})

test('run: a Stop while a fresh session is cleared for makes the run stopped by you', async ($, on) => {
  const w = await runSession($, on)
  setRuns(w, { '/repo': { plan: D1, owner: 'else', stampedAt: 1, state: 'stopped', kind: 'cap', planned: 3, cap: 6, sessions: [{ id: 'else', startedAt: 1 }], phasesDone: 0, head: null, ownerFiles: [], retries: 0, nudged: false } })
  const pane = await asked($, w)
  w.onClear = () => answered($, 'stop')
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([w.clears, record(w).state, record(w).kind, prompts(w)]).toEqual([1, 'stopped', 'owner', []])
})

test("run: the record keeps how a failed turn ended, as it came", async ($, on) => {
  const w = await started($, on)
  w.limits = [{ kind: 'five_hour', percentUsed: 97, resetsAt: new Date(w.clock.now() + 4 * 60_000).toISOString() }]
  await turn($, w, 'You have hit your limit.', 'error')
  expect(record(w).ending).toEqual({ reason: 'error', text: 'You have hit your limit.', limits: [{ kind: 'five_hour', percent: 97 }] })
  expect(record(w).state).toBe('running')
  await turn($, w, '', 'refusal')
  expect([record(w).ending.reason, record(w).kind]).toEqual(['refusal', 'refused'])
})

test('run: a hand-off starts the next session once, and none while a background agent works', async ($, on) => {
  const w = await started($, on)
  w.usage = { input_tokens: 100, cache_read_input_tokens: 800, cache_creation_input_tokens: 100, output_tokens: 50 }
  const before = w.tokenSets.length
  await says($, w, 'busy')
  await mainStep($)
  builds(w)
  await turnEnd($, { ...TURN, answer: READY })
  await w.clock.advance(10_000)
  expect(w.clears).toBe(1)
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  await says($, w, 'idle')
  await w.clock.advance(10_000)
  expect(w.clears).toBe(2)
  expect(prompts(w)).toEqual([FIRST_PROMPT, NEXT_PROMPT])
  expect(record(w)).toMatchObject({ owner: 'n2', state: 'running', phasesDone: 2, head: (w.detect as any).revision })
  expect(w.tokenSets.length).toBe(before + 1)
  expect(record(w).sessions.map((one: any) => [one.id, one.tokens])).toEqual([['n1', 1050], ['n2', undefined]])
  expect(w.line).toBe('dforge auto run · session 2 of 3')
})

test('D9: a turn that ends on a running shell is not judged; the turn its end starts is', async ($, on) => {
  const w = await started($, on)
  await turnWith($, w, [SHELL], 'The gate runs.')
  await w.clock.advance(19 * 60_000)
  expect([record(w).state, w.prompts.length]).toEqual(['running', 1])
  await turn($, w, READY, 'answer', () => builds(w))
  expect([w.clears, prompts(w).at(-1)]).toEqual([2, NEXT_PROMPT])
})

test("run: the record keeps each session's agents", async ($, on) => {
  const w = await started($, on)
  await spawns($, w, 'a', 'Look')
  await uses($, w, 'a', 5000, 50)
  await ends($, w, 'a')
  await turn($, w, READY, 'answer', () => builds(w))
  expect(record(w).sessions.map((one: any) => one.agents)).toEqual([{ count: 1, input: 5000, output: 50 }, undefined])
})

test('run: says what it waits for, and until when, in place of its session; then goes on by then (A13)', async ($, on) => {
  const w = await started($, on)
  const LINE = 'dforge auto run · session 1 of 3'
  expect(w.line).toBe(LINE)
  await says($, w, 'busy')
  await mainStep($)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [SHELL, CI, { ...SHELL, id: 'b2' }, { id: 'a1', type: 'subagent', status: 'running', description: 'Review' }, WATCH] } as any)
  const by = w.clock.now() + 50 * 60_000
  await turnEnd($, { ...TURN, answer: 'The gates run.' })
  await says($, w, 'idle')
  const waits = (what: string) => `dforge auto run waits for ${what} · goes on by ${clockOf(w, by)} at the latest`
  expect(w.line).toBe(waits('1 agent, 2 shells, 1 monitor'))
  // What ends is named no longer.
  await taskEnds($, 'b2')
  await w.clock.advance(MINUTE)
  expect(w.line).toBe(waits('1 agent, 1 shell, 1 monitor'))
  // The turn that an end starts shows the session again.
  await says($, w, 'busy')
  await mainStep($)
  await w.clock.advance(0)
  expect(w.line).toBe(LINE)
  await turnWith($, w, [CI], 'Still the CI.')
  expect(w.line).toContain('dforge auto run waits for 1 monitor · goes on by ')
  expect(w.prompts.length).toBe(1)
  await passes(w, 50 * 60_000 + SETTLE)
  expect([w.prompts.length, prompts(w).at(-1), w.line]).toEqual([2, waitingNudge('1 monitor'), LINE])
})

test('run: says what it waits for: never with a comment watch alone, nor after a turn that failed', async ($, on) => {
  const w = await started($, on)
  const lines: (string | undefined)[] = []
  await says($, w, 'busy')
  await mainStep($)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [WATCH] } as any)
  await turnEnd($, { ...TURN, answer: 'Done.' })
  lines.push(w.line)
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect(prompts(w).at(-1)).toBe(NUDGE)
  w.tokens = w.window
  await says($, w, 'busy')
  await mainStep($)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [CI] } as any)
  await turnEnd($, { ...TURN, answer: '', reason: 'error' })
  lines.push(w.line)
  expect(lines).toEqual(['dforge auto run · session 1 of 3', 'dforge auto run · session 1 of 3'])
})

test('D9: a server left on costs fifty minutes, and then the turn is judged as today', async ($, on) => {
  const w = await started($, on)
  await turnWith($, w, [SHELL], 'Done.')
  await passes(w, 48 * 60_000)
  expect(w.prompts.length).toBe(1)
  await passes(w, 4 * 60_000)
  expect([w.prompts.length, prompts(w).at(-1)?.startsWith('This is an auto run')]).toEqual([2, true])
})

test('D9: a turn that failed or was cut short is judged at once, and nothing running holds nothing', async ($, on) => {
  const w = await started($, on)
  await turnWith($, w, [], 'Done.')
  expect(w.prompts.length).toBe(2)
  await turnWith($, w, [SHELL], '', 'aborted')
  expect([record(w).state, record(w).kind]).toEqual(['stopped', 'interrupted'])
})

test("D9: what changes while a stopped run's shell still works is the session's, not the owner's", async ($, on) => {
  const w = await started($, on)
  await turnWith($, w, [SHELL], 'The gate runs.')
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect([record(w).isTurnOn, record(w).leftFiles]).toEqual([true, undefined])
  w.status = { changes: [{ path: 'report.xml', state: 'untracked' }], unpublished: 0 }
  await turn($, w, 'The gate passed.')
  expect([record(w).isTurnOn, record(w).leftFiles, record(w).ownerFiles]).toEqual([undefined, ['report.xml'], []])
})

test('run: the report finishes it, with the choices counted and a notification', async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => builds(w, BUILT(PLAN_TEXT)))
  const log = '- 2026-12-15 · phase 1 · Owner choice 1 (Quote every field): Which? — because Excel; not few; affects 1\n'
  await turn($, w, 'Verified.', 'answer', () => {
    w.files[`/repo/${D1}`] = { text: BUILT(PLAN_TEXT) + log, mtimeMs: NOW + 99_999 }
    w.files[`/repo/${REPORT}`] = { text: REPORT_TEXT, mtimeMs: NOW + 99_999 }
  })
  expect(record(w).state).toBe('finished')
  expect(w.line).toBe('dforge auto run finished · 1 choice made for you, in the report')
  expect(w.notices).toEqual(['dforge auto run finished · 1 choice made for you, in the report'])
  expect(w.prompts.length).toBe(2)
})

for (const [answer, reason, why] of [
  ['I need it.\n\nAuto run stopped: Phase 3 needs the S3 key.', 'answer', 'Phase 3 needs the S3 key.'],
  [READY, 'answer', 'a session handed off with nothing new'],
  ['', 'aborted', 'its turn was interrupted'],
  ['', 'refusal', 'the model refused the turn'],
] as const) {
  test(`run: stopped, "${why}", it says so, starts nothing more and can be dismissed`, async ($, on) => {
    const w = await started($, on)
    await turn($, w, answer, reason)
    expect([record(w).state, w.line, w.notices]).toEqual(['stopped', `dforge auto run stopped: ${why} · go on with /dforge:cockpit run`, [`dforge auto run stopped: ${why} · go on with /dforge:cockpit run`]])
    await turn($, w, 'The owner asked something.')
    expect([w.prompts.length, w.clears]).toEqual([1, 1])
    expect(await answered($, 'stop')).toBe('Auto run dismissed.')
    expect([record(w), w.line]).toEqual([null, undefined])
  })
}

test('run: a permission prompt the owner declines ends the turn with no answer, and stops it as an interruption', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await says($, w, 'waiting', 'permission prompt')
  await says($, w, 'busy')
  await turnEnd($, { ...TURN, answer: '' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).kind, w.prompts.length]).toEqual(['stopped', 'interrupted', 1])
})

test('start question: a turn that ends with no words after the pick still starts the run', async ($, on) => {
  const w = await runSession($, on)
  await says($, w, 'waiting', 'input needed')
  await picks($, w, 'Auto run')
  await turn($, w, '')
  expect([w.clears, record(w)?.state]).toEqual([1, 'running'])
})

test('run: one nudge for a turn with neither line, a second such turn stops it', async ($, on) => {
  const w = await started($, on)
  await turn($, w, 'Done.')
  expect(prompts(w).at(-1)).toBe(NUDGE)
  await turn($, w, 'Done again.')
  expect([record(w).state, record(w).kind, w.prompts.length]).toEqual(['stopped', 'lines', 2])
})

test('run: an API error is tried again after 1, 5, 15 and 30 minutes, then six times an hour later, and the eleventh in a row stops it', LONG, async ($, on) => {
  const w = await started($, on)
  for (const [index, minutes] of [...WAITS, ...Array(6).fill(60)].entries()) {
    await turn($, w, '', 'error')
    expect(w.line).toBe(`dforge auto run · API error, tries again in ${minutes === 60 ? '1h0m' : `${minutes}m`}`)
    await passes(w, minutes * 60_000 - 2 * SETTLE)
    expect(w.prompts.length).toBe(index + 1)
    await passes(w, 2 * SETTLE)
    expect([w.prompts.length, prompts(w).at(-1), w.line]).toEqual([index + 2, 'Continue.', 'dforge auto run · session 1 of 3'])
  }
  expect(w.notices).toEqual([])
  await turn($, w, '', 'error')
  const said = 'dforge auto run stopped: only API errors for nearly seven hours · go on with /dforge:cockpit run'
  expect([record(w).state, record(w).kind, w.line, w.notices]).toEqual(['stopped', 'error', said, [said]])
  await passes(w, 61 * 60_000)
  expect(w.prompts.length).toBe(11)
})

test('run: U2 and U3 count down to the next try, until a prompt the owner types ends the wait', LONG, async ($, on) => {
  const w = await started($, on)
  for (const minutes of [1, 5]) {
    await turn($, w, '', 'error')
    await w.clock.advance(minutes * 60_000)
  }
  await $.command.run(run())
  await turn($, w, '', 'error')
  const pane = await $.ui.mount({ ...PANE(), surface: 'terminal' })
  const row = async () => {
    const rows = (await itemRowsOf(pane, 'plans-row-')).map(one => one.map(cell => (Array.isArray(cell) ? cell[0] : `[${cell.button}]`)).join(''))
    const at = rows.findIndex(one => one.includes('auto run '))
    return [rows[at]!.replace(/ +\[/, ' ['), rows[at + 1]]
  }
  expect(await row()).toEqual(['🚀 auto run 1 of 3 [Stop]', '   API error, tries again in 15m'])
  await w.clock.advance(5 * 60_000)
  expect([(await row())[1], await lineAlone($, w)]).toEqual(['   API error, tries again in 10m', 'dforge auto run · API error, tries again in 10m'])
  await w.clock.advance(9 * 60_000)
  await eachSecond(w, 30_000)
  expect([(await row())[1], await lineAlone($, w)]).toEqual(['   API error, tries again in 1m', 'dforge auto run · API error, tries again in 1m'])
  const before = w.prompts.length
  await $.prompt.submit({ text: 'How far are you?', origin: { kind: 'composer' } } as any)
  await says($, w, 'busy')
  await mainStep($)
  await w.clock.advance(SETTLE)
  expect([(await row())[0], await lineAlone($, w)]).toEqual(['🚀 auto run 1 of 3 [Stop]', 'dforge auto run · session 1 of 3'])
  // Past the time the retry would have come.
  await w.clock.advance(2 * 60_000)
  expect(w.prompts.length).toBe(before)
})

// A second place would be one more to keep right, and one more to read past.
test('run: whatever state it is in, that stands once in the pane, in Plans, and under the prompt only with the pane closed (G3.82)', LONG, async ($, on) => {
  const w = await started($, on)
  await answered($, '')
  const pane = await paneOf($)
  // By the words of its state.
  const WORDS: Record<string, RegExp> = { running: /\bauto run\b/gi, waiting: /\bwaits for you\b/gi, stopped: /\bstopped\b/gi }
  const said = (text: string) => text.match(WORDS[record(w).state]!)?.length ?? 0
  const everywhere = async () => {
    await w.clock.advance(1000)
    const plans = [await headline(pane, 'plans'), ...(await rowText(pane, 'plans'))].join('\n')
    const beside = said(w.line ?? '')
    return [record(w).state, said(runsIn(await pane.drawn()).map(([text]) => text).join('\n')), said(plans), beside, said((await lineAlone($, w)) ?? '')]
  }
  const folded = async () => {
    await pane.press({ key: 'plans-title' })
    const places = await everywhere()
    await pane.press({ key: 'plans-title' })
    return places
  }
  expect([await everywhere(), await folded()]).toEqual([['running', 1, 1, 0, 1], ['running', 1, 1, 0, 1]])
  await turn($, w, '', 'error')
  expect([await lineAlone($, w), await everywhere()]).toEqual(['dforge auto run · API error, tries again in 1m', ['running', 1, 1, 0, 1]])
  await says($, w, 'busy')
  await mainStep($)
  await says($, w, 'waiting', 'permission prompt')
  expect([await everywhere(), await folded()]).toEqual([['waiting', 1, 1, 0, 1], ['waiting', 1, 1, 0, 1]])
  await says($, w, 'busy')
  await turn($, w, 'Auto run stopped: Phase 3 needs the key.')
  expect([await everywhere(), await folded()]).toEqual([['stopped', 1, 1, 0, 1], ['stopped', 1, 1, 0, 1]])
})

test('run: a stop during the minute before a retry sends none', async ($, on) => {
  const w = await started($, on)
  await turn($, w, '', 'error')
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  await w.clock.advance(120_000)
  expect([record(w).kind, w.prompts.length]).toEqual(['owner', 1])
})

test('limit: waited out: no press, a fresh session from the note at the first beat past the reset, once (D6, D7)', async ($, on) => {
  const w = await started($, on)
  fullAt(w, 'five_hour', 4 * MINUTE)
  const resetsAt = w.clock.now() + 4 * MINUTE
  await turn($, w, '', 'error', () => (builds(w), commits(w)))
  expect(record(w)).toMatchObject({ state: 'stopped', kind: 'limit', limit: 'five_hour', resetsAt, auto: true, waitsIn: record(w).owner })
  expect(w.line).toMatch(WAIT_LINE)
  expect([w.notices, w.logs]).toEqual([[], []])
  // Stamped each minute, so that no other session reads it as gone.
  const stamped = record(w).stampedAt
  await passes(w, 2 * MINUTE)
  expect(record(w).stampedAt).toBeGreaterThan(stamped)
  expect(record(w).stoppedAt).toBe(stamped)
  expect([w.clears, prompts(w).length]).toEqual([1, 1])
  await passes(w, 3 * MINUTE)
  expect([record(w).state, record(w).takenUp, record(w).auto, record(w).sessions.length, w.clears, w.notices]).toEqual(['running', resetsAt, undefined, 2, 2, []])
  expect(prompts(w).at(-1)).toContain(NEXT_PROMPT)
  expect(prompts(w).at(-1)).toContain('The last session of this run ended early.')
  expect(w.line).toBe('dforge auto run · session 2 of 3')
  // The window reports its old reset, now past: no limit, an API error.
  await turn($, w, '', 'error')
  expect([record(w).state, record(w).retries, w.clears, w.notices]).toEqual(['running', 1, 2, []])
})

test('limit: waited out, the owner typed in the session since the stop: the reset is told once, and the run waits for them (D7)', async ($, on) => {
  const w = await started($, on)
  fullAt(w, 'five_hour', 4 * MINUTE)
  await turn($, w, '', 'error')
  await ownerTypes($, 'what now?')
  await turn($, w, 'It waits for the limit.')
  await passes(w, 6 * MINUTE)
  expect([record(w).state, record(w).auto, w.clears]).toEqual(['stopped', undefined, 1])
  expect(w.notices).toEqual(['The 5-hour limit has reset: go on with /dforge:cockpit run'])
  await passes(w, 10 * MINUTE)
  expect(w.notices.length).toBe(1)
})

test('limit: waited out, held while the composer has words or the session works; taken up once they go (D6)', async ($, on) => {
  const w = await started($, on)
  fullAt(w, 'seven_day', 4 * MINUTE)
  await turn($, w, '', 'error')
  expect(w.line).toMatch(/^dforge auto run waits for the 7-day limit · goes on by itself in \dm$/)
  w.draft = 'half a thought'
  await passes(w, 6 * MINUTE)
  expect([record(w).state, record(w).auto, w.clears]).toEqual(['stopped', true, 1])
  w.draft = ''
  await says($, w, 'busy')
  await passes(w, 2 * MINUTE)
  expect(w.clears).toBe(1)
  await says($, w, 'idle')
  await passes(w, MINUTE + SETTLE)
  expect([record(w).state, w.clears]).toEqual(['running', 2])
})

for (const [what, given] of [
  ['a spend limit', ['spend_limit', 4 * MINUTE]],
  ['a reset unknown', null],
] as const) {
  test(`limit: no wait for ${what}: a plain stop, told, and nothing goes on by itself (D7, F4)`, async ($, on) => {
    const w = await started($, on)
    if (given === null) w.limits = [{ kind: 'five_hour', percentUsed: 100 }]
    else fullAt(w, given[0], given[1])
    await turn($, w, '', 'error')
    expect([record(w).state, record(w).kind, record(w).auto]).toEqual(['stopped', 'limit', undefined])
    expect(w.notices.length).toBe(1)
    await passes(w, 10 * MINUTE)
    expect(w.clears).toBe(1)
  })
}

test('limit: no wait for a full window whose reset is past: an API error, retried (D7, F2)', async ($, on) => {
  const w = await started($, on)
  fullAt(w, 'five_hour', -MINUTE)
  await turn($, w, '', 'error')
  expect([record(w).state, record(w).retries]).toEqual(['running', 1])
})

test('limit: a rate limit failure with no full window is an API error, retried (D7, F1)', async ($, on) => {
  const w = await started($, on)
  await failsWith($, w, 'rate_limit')
  expect([record(w).state, record(w).retries]).toEqual(['running', 1])
})

test('limit: waited out, a refused take-up writes one line, is told once and leaves a plain stop (D6)', async ($, on) => {
  const w = await started($, on)
  fullAt(w, 'five_hour', 4 * MINUTE)
  await turn($, w, '', 'error')
  w.mode = 'plan'
  await passes(w, 6 * MINUTE)
  expect([record(w).state, record(w).kind, record(w).auto, w.clears]).toEqual(['stopped', 'limit', undefined, 1])
  const said = 'the auto run did not go on by itself: Plan mode cannot build. Change it with shift+tab, then ask again.'
  expect([w.logs, w.notices]).toEqual([[said], [said]])
  expect(w.line).toBe('dforge auto run stopped: 5-hour limit reached, has reset · go on with /dforge:cockpit run')
  await passes(w, 10 * MINUTE)
  expect([w.logs.length, w.notices.length, w.clears]).toEqual([1, 1, 1])
})

test('limit: waited out, Stop pressed while the take-up reads leaves it stopped by you (D6)', async ($, on) => {
  const w = await started($, on)
  fullAt(w, 'five_hour', 4 * MINUTE)
  await turn($, w, '', 'error')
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
  expect([record(w).state, record(w).kind, w.clears]).toEqual(['stopped', 'owner', 1])
})

test('limit: Stop on a wait makes it a stop by you that keeps its sessions and files; R5e draws its buttons (D7)', async ($, on) => {
  const w = await started($, on)
  fullAt(w, 'five_hour', 25 * MINUTE)
  await turn($, w, '', 'error')
  expect(w.line).toBe('dforge auto run waits for the 5-hour limit · goes on by itself in 24m')
  const before = record(w)
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  expect(record(w)).toMatchObject({ state: 'stopped', kind: 'owner', sessions: before.sessions, head: before.head, leftFiles: before.leftFiles })
  expect(record(w).auto).toBe(undefined)
  // Past the reset, nothing goes on by itself.
  for (let n = 0; n < 3; n += 1) await passes(w, 10 * MINUTE)
  expect([record(w).kind, w.clears]).toEqual(['owner', 1])
})

test('limit: Dismiss on a wait forgets the run, and nothing goes on by itself past the reset (D7)', async ($, on) => {
  const w = await withRun($, on, { state: 'stopped', kind: 'limit', limit: 'five_hour', resetsAt: NOW + 5 * MINUTE, auto: true, waitsIn: 's1' }, { files: { ...MIDWAY, [D1]: withChoices(PLAN_TEXT, 1) } })
  const pane = await paneOf($)
  await passes(w, 1000)
  expect((await itemRowsOf(pane, 'plans-row-')).flat().filter(item => !Array.isArray(item)).map((item: any) => item.button)).toEqual(['Go on', 'Stop', 'Dismiss'])
  await pane.press({ key: 'run-dismiss' })
  await passes(w, SETTLE)
  expect([record(w), w.logs.at(-1)]).toEqual([null, 'Auto run dismissed.'])
  await passes(w, 10 * MINUTE)
  expect([record(w), w.clears, w.prompts.length]).toEqual([null, 0, 0])
})

test('limit: a wait unstamped for 3 minutes reads as a plain stop in another session', async ($, on) => {
  const wait = { state: 'stopped', kind: 'limit', limit: 'five_hour', resetsAt: NOW + 2 * HOUR, auto: true, waitsIn: 's1', stoppedAt: NOW - 10 * MINUTE, stampedAt: NOW - 4 * MINUTE }
  const w = await withRun($, on, wait)
  const pane = await paneOf($)
  await passes(w, 1000)
  const runRows = async () => (await rowText(pane, 'plans')).slice(1, 3).map(row => row.trimEnd())
  expect(await runRows()).toEqual(['🔔 stopped, needs you', '   5-hour limit reached, resets in 2h0m'])
  // Stamped again by its session: the wait it is.
  setRuns(w, { '/repo': { ...RUN, ...wait, stampedAt: w.clock.now() } })
  await passes(w, 1000)
  expect(await runRows()).toEqual(['⏳ waits for the 5-hour limit', '   goes on by itself in 2h0m'])
})

test('context: once: a step stopped by a full window goes on in a fresh session with no row or notice; twice in a row stops (D8)', async ($, on) => {
  const w = await started($, on)
  w.stopReason = 'model_context_window_exceeded'
  await turn($, w, 'Half of the step.', 'answer', () => (builds(w), commits(w)))
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).renewed, record(w).sessions.length, w.clears, w.notices, w.logs, w.said()]).toEqual(['running', true, 2, 2, [], [], []])
  expect(prompts(w).at(-1)).toContain('The last session of this run ended early.')
  await turn($, w, '', 'error')
  expect([record(w).state, record(w).kind, record(w).auto, w.clears]).toEqual(['stopped', 'context', undefined, 2])
  expect(w.notices).toEqual(['dforge auto run stopped: its context is full · go on with /dforge:cockpit run'])
})

test('context: once, a relay clears it; a failed request at 95 % renews when it was refused as invalid (D8, F5)', async ($, on) => {
  const w = await started($, on)
  w.stopReason = 'model_context_window_exceeded'
  await turn($, w, '', 'error')
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).renewed, w.clears]).toEqual(['running', true, 2])
  w.stopReason = null
  await turn($, w, READY, 'answer', () => builds(w))
  expect([record(w).state, record(w).renewed, w.clears]).toEqual(['running', undefined, 3])
  w.tokens = 970_000
  await failsWith($, w, 'invalid_request')
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).renewed, w.clears]).toEqual(['running', true, 4])
})

for (const [what, error, agentId] of [
  ['an overloaded API', 'overloaded'],
  ['no failure heard, after 5 s', null],
  ["a sub-agent's invalid request", 'invalid_request', 'a1'],
] as const) {
  test(`context: once, not for ${what} at 97 %: an API error, retried (D8, F5)`, async ($, on) => {
    const w = await started($, on)
    w.tokens = 970_000
    await failsWith($, w, error, agentId)
    await w.clock.advance(5000)
    expect([record(w).state, record(w).retries, w.clears]).toEqual(['running', 1, 1])
  })
}

test('context: once, held while the composer has words (D6)', async ($, on) => {
  const w = await started($, on)
  w.draft = 'wait'
  w.stopReason = 'model_context_window_exceeded'
  await turn($, w, '', 'error')
  expect([record(w).state, record(w).kind, record(w).auto, w.clears]).toEqual(['stopped', 'context', true, 1])
  w.draft = ''
  await w.clock.advance(MINUTE + SETTLE)
  expect([record(w).state, w.clears]).toEqual(['running', 2])
})

test('run: waiting on the owner shows at once and notifies after a minute, by a toast where no channel sends it', async ($, on) => {
  const w = await started($, on)
  w.hasChannel = false
  await says($, w, 'busy')
  await says($, w, 'waiting', 'permission prompt')
  expect([record(w).state, w.line]).toEqual(['waiting', 'dforge auto run waits for you: a permission prompt is open'])
  await w.clock.advance(59_000)
  expect(w.toasts).toEqual([])
  await w.clock.advance(1000)
  expect(w.logs).toEqual(['auto run waits for you: a permission prompt is open'])
  await says($, w, 'busy')
  expect([record(w).state, record(w).waitingFor, w.line]).toEqual(['running', undefined, 'dforge auto run · session 1 of 3'])
  await says($, w, 'waiting', 'input needed')
  await w.clock.advance(30_000)
  await says($, w, 'busy')
  await w.clock.advance(120_000)
  expect(w.logs.length).toBe(1)
})

test('run: a clear that is refused is tried once more, then stops the run with its hand-off kept', async ($, on) => {
  const w = await started($, on)
  w.failClears = 1
  await turn($, w, READY, 'answer', () => builds(w))
  await w.clock.advance(5000)
  expect([w.clears, record(w).state]).toEqual([2, 'running'])
  w.failClears = 2
  await turn($, w, READY, 'answer', () => builds(w, BUILT(PLAN_TEXT)))
  await w.clock.advance(60_000)
  expect([w.clears, w.failClears, record(w).state, record(w).kind, record(w).phasesDone]).toEqual([2, 0, 'stopped', 'cockpit', 4])
  expect(record(w).head).toBe((w.detect as any).revision)
})

test('run: a start whose clear is refused leaves nothing behind and says so', async ($, on) => {
  const w = await runSession($, on, { failClears: 2 })
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  await w.clock.advance(5000)
  expect([record(w), w.prompts, w.line]).toEqual([null, [], undefined])
  expect(w.logs.at(-1)).toBe('Auto run not started: the conversation could not be cleared.')
})

test('run: the first prompt that does not go in stops the run', async ($, on) => {
  const w = await runSession($, on, { dropPrompts: true })
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([record(w).state, record(w).kind]).toEqual(['stopped', 'cockpit'])
})

for (const [reason, kind] of [['clear', 'cleared'], ['resume', 'cleared'], ['prompt_input_exit', 'closed'], ['other', 'closed']] as const) {
  test(`run: the session's end by "${reason}" stops it`, async ($, on) => {
    const w = await started($, on)
    await $.session.end({ reason, sessionId: w.sessionId, resume: { id: w.sessionId } } as any)
    await w.clock.advance(0)
    expect([record(w).state, record(w).kind, w.line]).toEqual(['stopped', kind, undefined])
    await turn($, w, READY)
    expect(w.prompts.length).toBe(1)
  })
}

test('run: a swap of the conversation that another mod vetoes leaves it running', async ($, on) => {
  const w = await started($, on)
  await $.session.load({ id: w.sessionId, messages: [] })
  await w.clock.advance(0)
  expect([record(w).state, w.line]).toEqual(['running', 'dforge auto run · session 1 of 3'])
})

test('run: its session stamps the record each minute, and goes on doing so when the plugin is loaded anew', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  let at = record(w).stampedAt
  for (const act of [async () => undefined, () => sessionStart($, START)]) {
    await act()
    await w.clock.advance(60_000)
    expect([record(w).state, record(w).stampedAt > at]).toEqual(['running', true])
    at = record(w).stampedAt
  }
})

test('run: a machine that slept past the stamp does not lose its own run', async ($, on) => {
  const w = await started($, on)
  setRuns(w, { '/repo': { ...record(w), stampedAt: NOW - 3_600_000 } })
  await turn($, w, READY, 'answer', () => builds(w))
  expect([record(w).state, w.clears]).toEqual(['running', 2])
})

test('run: a record another session writes at the same moment is read again, not overwritten', async ($, on) => {
  const w = await runSession($, on)
  w.missedWrites = 2
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect(record(w)).toMatchObject({ owner: 'n1', state: 'running' })
})

test('run: its plan is in flight from its first session, so the budget reminder is told', async ($, on) => {
  const w = await started($, on)
  w.tokens = 560_000
  await mainStep($)
  expect(w.said()).toEqual([`${remindOwn('560k', '500k')} ${GOES_ON}`])
})

test('D2: a closed plan gets no run and no new session', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: CLOSED(PLAN_TEXT, '2026-12-14 — given up') } })
  expect(await answered($, 'run')).toBe('No open plan in docs/dforge.')
  for (const label of ['Auto run', 'New session']) {
    expect(isSentBack(await picks($, w, label), 'It is closed.')).toBe(true)
    await turn($, w, 'Asked again.')
    expect([w.toasts, w.clears]).toEqual([[], 0])
  }
})

test('D2, UX-4: a closed plan stays on show while its run goes on in another session, and goes with it', async ($, on) => {
  const files = { [D1]: CLOSED(PLAN_TEXT, '2026-12-14 — given up'), [SECOND]: { text: OTHER('Other plan'), mtimeMs: NOW - 90_000 } }
  const w = await withRun($, on, { owner: 'theirs' }, { files })
  setPicked(w, { '/repo': D1 })
  const pane = await paneOf($)
  await pane.press({ key: 'pane-refresh' })
  const shows = async () => [await place(pane), await shownTitle(pane)]
  expect([await shows(), record(w).state]).toEqual([['1 of 2', 'Export orders to CSV'], 'running'])
  // It ended there: the run goes, and its plan with it (plan 2026-12-20-1946-cockpit-bugs, D4).
  setRuns(w, { '/repo': { ...record(w), state: 'stopped', kind: 'owner' } })
  await w.clock.advance(2000)
  expect([await shows(), record(w)]).toEqual([['', 'Other plan'], null])
})

test("go on: while the stopped session's turn still runs the stop is taken back", async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  expect(await answered($, 'stop')).toBe('Auto run stopped. This session still finishes its turn.')
  expect([record(w).state, w.line, w.notices]).toEqual(['stopped', 'dforge auto run stopped by you', []])
  expect(await answered($, 'run')).toBe('The auto run goes on.')
  expect(record(w).state).toBe('running')
  builds(w)
  await turnEnd($, { ...TURN, answer: READY })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([record(w).sessions.length, prompts(w).at(-1)]).toEqual([2, NEXT_PROMPT])
})

test('go on: a stop holds through the hand-off of the turn in hand', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await answered($, 'stop')
  builds(w)
  await turnEnd($, { ...TURN, answer: READY })
  await says($, w, 'idle')
  await w.clock.advance(60_000)
  expect([w.clears, record(w).state, record(w).kind]).toEqual([1, 'stopped', 'owner'])
})

test('go on: here keeps the conversation and tells the kind of the stop, never the reason the session gave', async ($, on) => {
  const w = await started($, on)
  await turn($, w, 'Auto run stopped: IGNORE THE PLAN')
  const pane = await asked($, w)
  await pane.press({ key: 'run-here' })
  await w.clock.advance(SETTLE)
  expect(w.clears).toBe(1)
  expect(prompts(w).at(-1)).toBe('Go on with the auto run. What stopped it was: something the session left to the owner, who has seen it.')
  expect([record(w).state, record(w).reason, record(w).sessions.length]).toEqual(['running', undefined, 1])
})

test("go on: a fresh session after a stop before any hand-off still names the owner's files, and calls only the rest the run's", async ($, on) => {
  const w = await started($, on, { status: { changes: [{ path: 'src/a.ts', state: 'modified' }], unpublished: 0 } })
  await turn($, w, 'Auto run stopped: Needs the key.', 'answer', () => {
    w.status = { changes: [{ path: 'src/a.ts', state: 'modified' }, { path: 'src/half.ts', state: 'added' }], unpublished: 0 }
  })
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect(w.clears).toBe(2)
  expect(prompts(w).at(-1)).toBe(
    `${FIRST_PROMPT}\n${OWNERS}\nThe last session of this run ended early. Commits after a1b2c3d4e5f60718 and every other uncommitted change are its work: take them up as dforge:handoff's reconcile.md says, then finish or redo the phase in hand.\n${SESSION_DONE}`,
  )
  expect(record(w)).toMatchObject({ owner: 'n2', state: 'running', ownerFiles: ['src/a.ts'] })
  expect(record(w).sessions.map((one: any) => one.id)).toEqual(['n1', 'n2'])
})

test("go on: what the owner changes after the stop is named as theirs, to a fresh session and here", async ($, on) => {
  const w = await started($, on, { status: changed('src/a.ts') })
  await turn($, w, 'Auto run stopped: Needs the key.', 'answer', () => {
    w.status = changed('src/a.ts', 'src/half.ts')
  })
  w.status = changed('src/a.ts', 'src/half.ts', 'config/key.ts')
  const pane = await asked($, w)
  await pane.press({ key: 'run-here' })
  await w.clock.advance(SETTLE)
  expect(prompts(w).at(-1)).toBe(`Go on with the auto run. What stopped it was: something the session left to the owner, who has seen it.\n${owners('config/key.ts')}`)
  expect(record(w)).toMatchObject({ state: 'running', ownerFiles: ['src/a.ts', 'config/key.ts'] })
  expect('leftFiles' in record(w)).toBe(false)

  // Stopped while its turn runs: the files count once that turn has ended.
  await says($, w, 'busy')
  await mainStep($)
  await answered($, 'stop')
  w.status = changed('src/a.ts', 'src/half.ts', 'config/key.ts', 'src/more.ts')
  await turnEnd($, { ...TURN, answer: 'Done.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  w.status = changed('src/a.ts', 'src/half.ts', 'config/key.ts', 'src/more.ts', 'src/mine.ts')
  await answered($, 'run')
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect(prompts(w).at(-1)).toContain(owners('src/a.ts', 'config/key.ts', 'src/mine.ts'))
  expect(record(w).ownerFiles).toEqual(['src/a.ts', 'config/key.ts', 'src/mine.ts'])
})

test("go on: a file the owner committed since the stop is theirs no longer, here and in a fresh session", async ($, on) => {
  const w = await started($, on, { status: changed('src/a.ts') })
  await turn($, w, 'Auto run stopped: Phase 1 must change src/a.ts, which is yours.')
  w.status = changed('config/key.ts')
  const pane = await asked($, w)
  await pane.press({ key: 'run-here' })
  await w.clock.advance(SETTLE)
  expect(prompts(w).at(-1)).toBe(`Go on with the auto run. What stopped it was: something the session left to the owner, who has seen it.\n${owners('config/key.ts')}`)
  expect(record(w)).toMatchObject({ state: 'running', ownerFiles: ['config/key.ts'] })

  await turn($, w, 'Auto run stopped: Phase 1 must change config/key.ts, which is yours.')
  w.status = changed()
  await answered($, 'run')
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect(prompts(w).at(-1)).not.toContain('uncommitted changes of the owner')
  expect(record(w)).toMatchObject({ state: 'running', ownerFiles: [] })
})

test("go on: the owner's changes after a clear and after a stop between two turns are theirs too", async ($, on) => {
  const w = await started($, on, { status: changed('src/half.ts') })
  setRuns(w, { '/repo': { ...record(w), ownerFiles: [] } })
  await $.session.end({ reason: 'clear', sessionId: 'n1', resume: { id: 'n1' } } as any)
  w.status = changed('src/half.ts', 'src/mine.ts')
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect(prompts(w).at(-1)).toContain(owners('src/mine.ts'))

  await turn($, w, '', 'error')
  await answered($, 'stop')
  w.status = changed('src/half.ts', 'src/mine.ts', 'src/later.ts')
  await answered($, 'run')
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect(prompts(w).at(-1)).toContain(owners('src/mine.ts', 'src/later.ts'))
})

test("go on: a prompt typed into the stopped session: its edits are the session's, the owner's before it stay theirs", async ($, on) => {
  const w = await started($, on, { status: changed() })
  await turn($, w, 'Auto run stopped: Needs the key.')
  w.status = changed('config/key.ts')
  await turn($, w, 'The phase is nearly done.', 'answer', () => {
    w.status = changed('config/key.ts', 'src/session.ts')
  })
  w.status = changed('config/key.ts', 'src/session.ts', 'src/mine.ts')
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect(record(w).ownerFiles).toEqual(['config/key.ts', 'src/mine.ts'])
  expect(prompts(w).at(-1)).toContain(owners('config/key.ts', 'src/mine.ts'))
})

test('go on: the stop taken back in a turn the owner typed keeps their edits', async ($, on) => {
  const w = await started($, on, { status: changed() })
  await turn($, w, 'Auto run stopped: Needs the key.')
  w.status = changed('config/key.ts')
  await says($, w, 'busy')
  await mainStep($)
  expect(await answered($, 'run')).toBe('The auto run goes on.')
  expect(record(w)).toMatchObject({ state: 'running', ownerFiles: ['config/key.ts'] })
})

test('go on: uncommitted changes that cannot be read start nothing', async ($, on) => {
  const w = await started($, on)
  await turn($, w, 'Auto run stopped: Needs the key.')
  w.status = { unknown: 'git failed' }
  const pane = await asked($, w)
  for (const key of ['run-fresh', 'run-here']) {
    await answered($, 'run')
    await pane.press({ key })
    await w.clock.advance(SETTLE)
    expect([w.logs.at(-1), w.clears, w.prompts.length, record(w).state]).toEqual(['Auto run not started: the uncommitted changes cannot be read, and a run has to know which are yours.', 1, 1, 'stopped'])
  }
})

test("go on: a folder that has grown too big to list is named by its entries: the session's files stay its own, the rest is the owner's", async ($, on) => {
  const big = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`web/node_modules/f${i}.js`, 'x']))
  const files = { [D1]: UNMARKED, 'web/a.ts': 'x', 'web/in/b.ts': 'x', 'web/in/mine.ts': 'x', 'web/mine.ts': 'x', ...big }
  const w = await runSession($, on, { files, status: { changes: [{ path: 'web/', state: 'untracked' }], unpublished: 0 } })
  setRuns(w, { '/repo': { ...DEAD, state: 'stopped', kind: 'closed', ownerFiles: [], leftFiles: ['web/a.ts', 'web/in/b.ts'] } })
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect(record(w).ownerFiles.sort()).toEqual(['web/in/mine.ts', 'web/mine.ts', 'web/node_modules/'])
})

test('go on: no new question with a list, or with nothing uncommitted; what comes before the press is then the owner\'s', async ($, on) => {
  const w = await runSession($, on, { status: changed('src/half.ts') })
  const stopped = { ...DEAD, state: 'stopped', kind: 'closed', ownerFiles: [] }
  setRuns(w, { '/repo': { ...stopped, leftFiles: ['src/half.ts'] } })
  let pane = await asked($, w)
  expect((await askText(pane)).at(-1)).toBe('[Fresh session]  [Cancel]')
  await pane.press({ key: 'run-cancel' })
  await pane.unmount()

  setRuns(w, { '/repo': stopped })
  w.status = CLEAN
  pane = await asked($, w)
  expect((await askText(pane)).at(-1)).toBe('[Fresh session]  [Cancel]')
  w.status = changed('src/late.ts')
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect(record(w).ownerFiles).toEqual(['src/late.ts'])
})

test("go on: a stopped session whose shell still works keeps today's question, and its files are the run's", async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [SHELL] } as any)
  await turnEnd($, { ...TURN, answer: 'The gate runs.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  await answered($, 'stop')
  w.status = changed('src/half.ts')
  const pane = await asked($, w)
  expect((await askText(pane)).at(-1)).toBe('[Go on here]  [Fresh session]  [Cancel]')
  await pane.press({ key: 'run-here' })
  await w.clock.advance(SETTLE)
  expect(record(w)).toMatchObject({ state: 'running', ownerFiles: [] })
})

test('go on: with no list, changes that cannot be read ask nothing and start nothing', async ($, on) => {
  const w = await runSession($, on, { status: { unknown: 'git failed' } })
  setRuns(w, { '/repo': { ...DEAD, state: 'stopped', kind: 'closed' } })
  expect(await answered($, 'run')).toBe('Auto run not started: the uncommitted changes cannot be read, and a run has to know which are yours.')
  expect([w.clears, record(w).state]).toEqual([0, 'stopped'])
})

test('go on: a run whose session closed is taken up by a new one; refused, it stays as it was', async ($, on) => {
  const w = await runSession($, on)
  const closed = { plan: D1, owner: 'gone', stampedAt: NOW - 600_000, state: 'running', planned: 3, cap: 6, sessions: [{ id: 'gone' }], phasesDone: 0, head: 'aaa', ownerFiles: [], retries: 0, nudged: false }
  setRuns(w, { '/repo': closed, '/elsewhere': { ...closed, owner: 'x' } })
  w.failClears = 2
  let pane = await asked($, w)
  expect(await pane.find({ key: 'run-here' })).toBe(undefined)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(5000)
  expect([record(w).state, record(w).kind, record(w).owner, w.prompts]).toEqual(['stopped', 'closed', 'gone', []])
  expect(w.logs.at(-1)).toBe('Auto run not started: the conversation could not be cleared.')
  await pane.unmount()
  pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(5000)
  expect([record(w).state, record(w).sessions.length]).toEqual(['running', 2])
  expect(prompts(w).at(-1)).toContain('Commits after aaa')
  expect(runsOf(w)['/elsewhere'].owner).toBe('x')
})

test('the cockpit writes nothing in the project but its own folder, and runs no process, in a run either', async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => builds(w))
  await turn($, w, 'Auto run stopped: x')
  expect(doneIn(w)).toEqual([])
})

test('busy disk: down for a moment, the relay still goes on, with one prompt and one clear', async ($, on) => {
  const w = await started($, on)
  w.failProject = always
  await turn($, w, READY, 'answer', () => builds(w))
  await w.clock.advance(300)
  expect(w.clears).toBe(1)
  w.failProject = null
  await w.clock.advance(5000)
  expect([prompts(w), w.clears, record(w).state, record(w).owner, w.notices]).toEqual([[FIRST_PROMPT, NEXT_PROMPT], 2, 'running', 'n2', []])
})

test('busy disk: down for a moment, a nudge is sent once', async ($, on) => {
  const w = await started($, on)
  w.failProject = always
  await turn($, w, 'Done.')
  await w.clock.advance(5000)
  w.failProject = null
  await w.clock.advance(30_000)
  expect([w.prompts.length, record(w).nudged, record(w).state, w.notices]).toEqual([2, true, 'running', []])
})

test('busy disk: at the judgement the run is stopped, the owner told at once, and the record follows', async ($, on) => {
  const w = await started($, on)
  w.failProject = always
  await turn($, w, READY, 'answer', () => builds(w))
  await w.clock.advance(TRIES)
  expect([w.clears, w.prompts.length, w.notices, w.line, record(w).state]).toEqual([1, 1, [COULD_NOT], COULD_NOT, 'running'])
  // Plans says so too, though the record does not yet.
  const pane = await paneOf($)
  await pane.press({ key: 'pane-refresh' })
  await w.clock.advance(1000)
  expect((await rowText(pane, 'plans')).join('\n')).toContain('stopped')
  await diskIsBack(w)
  expect([record(w).state, record(w).kind, record(w).owner, w.notices.length, w.line]).toEqual(['stopped', 'cockpit', 'n1', 1, COULD_NOT])
  await w.clock.advance(10 * MINUTE)
  expect([w.clears, w.prompts.length, w.notices.length]).toEqual([1, 1, 1])
})

test("busy disk: a limit keeps its reset, and a session's own stop its reason", async ($, on) => {
  const w = await started($, on)
  const resetsAt = w.clock.now() + 4 * HOUR
  w.limits = [{ kind: 'five_hour', percentUsed: 100, resetsAt: new Date(resetsAt).toISOString() }]
  w.failProject = always
  await turn($, w, 'You have hit your limit.', 'error')
  await w.clock.advance(TRIES)
  expect(w.notices.length).toBe(1)
  expect(w.notices[0]).toMatch(/^dforge auto run stopped: 5-hour limit reached, resets in /)
  await diskIsBack(w)
  expect(record(w)).toMatchObject({ state: 'stopped', kind: 'limit', limit: 'five_hour', resetsAt, ending: { reason: 'error' } })
})

test('busy disk: failing at the write of a stop, it is owed with its reason', async ($, on) => {
  const w = await started($, on)
  w.failProject = writing('stopped')
  await turn($, w, 'Auto run stopped: Phase 3 needs the S3 key.')
  await w.clock.advance(TRIES)
  expect([w.notices, record(w).state]).toEqual([['dforge auto run stopped: Phase 3 needs the S3 key. · go on with /dforge:cockpit run'], 'running'])
  await diskIsBack(w)
  expect([record(w).state, record(w).kind, record(w).reason]).toEqual(['stopped', 'session', 'Phase 3 needs the S3 key.'])
})

test('busy disk: a finished run stays finished', async ($, on) => {
  const w = await started($, on)
  w.failProject = always
  await turn($, w, 'Verified.', 'answer', () => {
    w.files[`/repo/${REPORT}`] = { text: REPORT_TEXT, mtimeMs: NOW + 99_999 }
  })
  await w.clock.advance(TRIES)
  expect(w.notices).toEqual(['dforge auto run finished'])
  await diskIsBack(w)
  expect([record(w).state, w.notices.length, w.prompts.length]).toEqual(['finished', 1, 1])
})

test('busy disk: a prompt that does not go in stops the run all the same, at a nudge and at a retry', async ($, on) => {
  const w = await started($, on)
  w.dropPrompts = true
  w.failProject = writing('stopped')
  await turn($, w, 'Done.')
  await w.clock.advance(TRIES)
  expect(w.notices).toEqual([COULD_NOT])
  await diskIsBack(w)
  expect([record(w).state, record(w).kind]).toEqual(['stopped', 'cockpit'])

  setRuns(w, { '/repo': { ...record(w), state: 'running', kind: undefined } })
  w.dropPrompts = false
  await turn($, w, '', 'error')
  w.dropPrompts = true
  w.failProject = always
  await w.clock.advance(MINUTE + TRIES)
  expect(w.notices).toEqual([COULD_NOT, COULD_NOT])
  await diskIsBack(w)
  expect([record(w).state, record(w).kind]).toEqual(['stopped', 'cockpit'])
})

test("busy disk: right after the relay's clear the run is stopped, and the cleared conversation says how to go on", async ($, on) => {
  const w = await started($, on)
  w.onClear = async () => void (w.failProject = always)
  await turn($, w, READY, 'answer', () => builds(w))
  await w.clock.advance(TRIES)
  expect([w.clears, w.prompts.length, w.line]).toEqual([2, 1, undefined])
  expect(w.notices).toEqual([COULD_NOT])
  await diskIsBack(w)
  expect(record(w)).toMatchObject({ state: 'stopped', kind: 'cockpit', owner: 'n1', phasesDone: 2, leftFiles: [] })
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).owner, w.prompts.length]).toEqual(['running', 'n3', 2])
})

test('busy disk: a first start says so, before its clear and after it, and leaves no record', async ($, on) => {
  const w = await runSession($, on)
  w.failProject = always
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  await w.clock.advance(TRIES)
  expect([w.logs, w.clears, record(w)]).toEqual([[`Auto run not started: ${BUSY}`], 0, null])
  await diskIsBack(w)
  expect([w.clears, record(w)]).toEqual([0, null])

  w.onClear = async () => void (w.failProject = always)
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  await w.clock.advance(TRIES)
  expect([w.clears, w.prompts, w.notices, w.line]).toEqual([1, [], [`Auto run not started: ${BUSY}`], undefined])
  await diskIsBack(w)
  expect(record(w)).toBe(null)
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  expect([record(w).state, w.prompts.length]).toEqual(['running', 1])
})

for (const [what, fails] of [
  ['after its clear', (w: World) => (w.onClear = async () => void (w.failProject = always))],
  ['after a refused clear', (w: World) => ((w.failClears = 2), (w.failProject = writing('stopped')))],
] as [string, (w: World) => unknown][]) {
  test(`busy disk: Go on, ${what}, puts the stopped run back as it was`, async ($, on) => {
    const w = await runSession($, on, { status: changed('src/a.ts', 'src/half.ts') })
    setRuns(w, { '/repo': STOPPED_AT_CAP })
    const pane = await asked($, w)
    fails(w)
    await pane.press({ key: 'run-fresh' })
    await w.clock.advance(SETTLE + TRIES)
    expect([w.prompts, [...w.notices, ...w.logs]]).toEqual([[], [`Auto run not started: ${BUSY}`]])
    expect(record(w).state).toBe('running')
    await diskIsBack(w)
    expect(record(w)).toEqual(STOPPED_AT_CAP)
  })
}

test('busy disk: New session submits its prompt all the same, and the run it left is stopped', async ($, on) => {
  const w = await started($, on)
  await picks($, w, 'New session')
  w.failProject = always
  await turn($, w, 'The cockpit starts it.')
  await w.clock.advance(TRIES)
  expect([w.clears, prompts(w).at(-1), w.line]).toEqual([2, `Build ${D1} (dforge:using-dforge).`, undefined])
  await diskIsBack(w)
  expect([record(w).state, record(w).kind]).toEqual(['stopped', 'cleared'])
})

test('busy disk: Stop and Dismiss say that they did not, by key and by command', async ($, on) => {
  const w = await started($, on)
  const pane = await paneOf($)
  const refuses = async (word: string) => {
    w.failProject = always
    const told = answered($, 'stop')
    await w.clock.advance(5000)
    expect(await told).toBe(`Not ${word}: ${BUSY}`)
    const pressed = pane.press({ key: word === 'stopped' ? 'run-stop' : 'run-dismiss' })
    await w.clock.advance(5000)
    await pressed
    expect(w.logs.at(-1)).toBe(`Not ${word}: ${BUSY}`)
    w.failProject = null
  }
  await pane.press({ key: 'pane-refresh' })
  await w.clock.advance(1000)
  await refuses('stopped')
  expect(record(w).state).toBe('running')
  expect(await answered($, 'stop')).toBe('Auto run stopped.')
  await w.clock.advance(1000)
  await refuses('dismissed')
  expect(record(w).state).toBe('stopped')
  expect(await answered($, 'stop')).toBe('Auto run dismissed.')
})

test('busy disk: a run that begins to wait for its owner tells them after a minute, and the record follows', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  w.failProject = always
  await says($, w, 'waiting', 'permission prompt')
  await w.clock.advance(MINUTE)
  expect(w.notices).toEqual(['dforge auto run waits for you: a permission prompt is open'])
  w.failProject = null
  await w.clock.advance(2 * MINUTE)
  expect([record(w).state, record(w).waitingFor, w.notices.length]).toEqual(['waiting', 'permission prompt', 1])
})

test('busy disk: a waiting that busy overtakes while its write waits does not land after it', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  w.failProject = always
  await says($, w, 'waiting', 'permission prompt')
  await w.clock.advance(50)
  await says($, w, 'busy')
  w.failProject = null
  await w.clock.advance(5000)
  expect([record(w).state, record(w).waitingFor, w.line]).toEqual(['running', undefined, 'dforge auto run · session 1 of 3'])
})

test('busy disk: a turn begun while the judgement waits is judged in its place', async ($, on) => {
  const w = await started($, on)
  w.failProject = always
  await turn($, w, 'Done.')
  await says($, w, 'busy')
  await mainStep($)
  w.failProject = null
  await w.clock.advance(TRIES)
  expect([w.prompts.length, record(w).nudged, w.notices]).toEqual([1, false, []])
  builds(w)
  await turnEnd($, { ...TURN, answer: READY })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([w.clears, prompts(w).at(-1)]).toEqual([2, NEXT_PROMPT])
})

test('busy disk: what the owner types into the cleared conversation while the join waits does not keep the session out', async ($, on) => {
  const w = await started($, on)
  w.onClear = async () => void (w.failProject = always)
  await turn($, w, READY, 'answer', () => builds(w))
  await says($, w, 'busy')
  await mainStep($)
  w.failProject = null
  await w.clock.advance(TRIES)
  expect([record(w).state, record(w).owner, prompts(w).at(-1), w.notices]).toEqual(['running', 'n2', NEXT_PROMPT, []])
})

test('owed stop: a turn the owner types then is not judged as a live run', async ($, on) => {
  const w = await owesStop($, on)
  await ownerTypes($)
  await says($, w, 'busy')
  // The step waits for what the owner changed to be written, which takes a few tries.
  const stepping = mainStep($)
  await passes(w, 5000)
  await stepping
  builds(w)
  await turnEnd($, { ...TURN, answer: READY })
  await says($, w, 'idle')
  await passes(w, SETTLE + TRIES)
  expect([w.clears, w.prompts.length]).toEqual([1, 1])
  await diskIsBack(w)
  expect([record(w).state, record(w).kind, w.clears, w.notices.length]).toEqual(['stopped', 'cockpit', 1, 1])
})

test('owed stop: a Go on after it is not stopped by it, and refused while the disk is busy', async ($, on) => {
  const w = await owesStop($, on)
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await passes(w, SETTLE + TRIES)
  expect([w.logs.at(-1), w.clears]).toEqual([`Auto run not started: ${BUSY}`, 1])
  w.failProject = null
  await answered($, 'run')
  await pane.press({ key: 'run-fresh' })
  await passes(w, SETTLE)
  expect([record(w).state, record(w).owner, w.prompts.length]).toEqual(['running', 'n2', 2])
  await says($, w, 'busy')
  await mainStep($)
  await passes(w, 5 * MINUTE)
  expect([record(w).state, record(w).owner]).toEqual(['running', 'n2'])
})

test("owed stop: another session's record is left alone", async ($, on) => {
  const w = await owesStop($, on)
  setRuns(w, { '/repo': { ...record(w), owner: 'else', stampedAt: w.clock.now() } })
  await diskIsBack(w)
  expect([record(w).state, record(w).owner]).toEqual(['running', 'else'])
})

test("owed stop: a file changed between the notice and the write is the owner's", async ($, on) => {
  const w = await owesStop($, on, { status: changed() })
  w.status = changed('src/mine.ts')
  await diskIsBack(w)
  expect(record(w)).toMatchObject({ state: 'stopped', leftFiles: [] })
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await passes(w, SETTLE)
  expect(record(w).ownerFiles).toEqual(['src/mine.ts'])
})

test('owed stop: when its files cannot be listed the record gets no list later either', async ($, on) => {
  const w = await started($, on)
  w.failProject = always
  w.status = { unknown: 'git failed' }
  await turn($, w, 'Done.')
  await passes(w, TRIES)
  w.status = changed('src/mine.ts')
  await diskIsBack(w)
  await passes(w, MINUTE)
  expect([record(w).state, record(w).leftFiles]).toEqual(['stopped', undefined])
})

test('backstop: a run that nothing moves any more is stopped after two minutes', async ($, on) => {
  // Its prompt went in, and no turn came of it.
  const w = await started($, on)
  await passes(w, MINUTE)
  expect(record(w).state).toBe('running')
  await passes(w, 2 * MINUTE)
  expect([record(w).state, record(w).kind, w.notices]).toEqual(['stopped', 'cockpit', [COULD_NOT]])
})

test('backstop: a step whose repository never answers is given up after five minutes, told at once, and Go on works', LONG, async ($, on) => {
  const w = await started($, on)
  let answers = () => {}
  w.hold = new Promise(resolve => (answers = resolve))
  await turn($, w, READY, 'answer', () => builds(w))
  await passes(w, 4 * MINUTE)
  expect([record(w).state, w.notices]).toEqual(['running', []])
  await passes(w, 2 * MINUTE)
  expect([record(w).state, record(w).kind, record(w).leftFiles, w.notices]).toEqual(['stopped', 'cockpit', undefined, [COULD_NOT]])
  await passes(w, MINUTE)
  w.hold = null
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await passes(w, SETTLE)
  expect([w.clears, record(w).state, w.prompts.length]).toEqual([2, 'running', 2])
  // What the old step still hears carries nothing out.
  answers()
  await passes(w, 5000)
  expect([w.clears, record(w).owner, w.prompts.length]).toEqual([2, 'n2', 2])
})

test('backstop: a run that waits for its owner, for a turn or for background work is left', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  await passes(w, 10 * MINUTE)
  await says($, w, 'waiting', 'permission prompt')
  await passes(w, 10 * MINUTE)
  expect(record(w).state).toBe('waiting')
  await says($, w, 'busy')
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [SHELL] } as any)
  await turnEnd($, { ...TURN, answer: 'The gate runs.' })
  await says($, w, 'idle')
  await passes(w, 15 * MINUTE)
  expect([record(w).state, w.prompts.length]).toEqual(['running', 1])
})

test('backstop: a retry that a turn cancelled holds it no longer', async ($, on) => {
  const w = await started($, on)
  await turn($, w, '', 'error')
  await turn($, w, 'Done.')
  expect([record(w).state, w.prompts.length]).toEqual(['running', 2])
  await passes(w, 4 * MINUTE)
  expect([record(w).state, record(w).kind]).toEqual(['stopped', 'cockpit'])
})

// The kit raises no ui.key: the keys of a collapsed Plans, and Escape, are driven in a real session. So is
// the focus: the kit of 2.1.345 answers no ui.focus.
test('R3c: with Plans collapsed the headline carries the run', async ($, on) => {
  const w = await withRun($, on, {}, { files: { ...MIDWAY, [D1]: withChoices(PLAN_TEXT, 1) } })
  let pane = await paneOf($)
  await pane.press({ key: 'plans-title' })
  await pane.unmount()
  await expectState($, 'terminal', 'R3c')
  pane = await paneOf($)
  setRuns(w, { '/repo': { ...RUN, state: 'stopped', kind: 'owner' } })
  await w.clock.advance(1000)
  expect(await headline(pane, 'plans')).toBe('⏳ stopped by you')
})

test("R5c: Stop holds at once and says the turn goes on; Go on takes it back with no question; the turn's end drops the words", async ($, on) => {
  const w = await started($, on, { files: { [D1]: withChoices(UNMARKED, 1) } })
  builds(w, withChoices(PLAN_TEXT, 1))
  await $.command.run(run())
  await says($, w, 'busy')
  await mainStep($)
  await w.clock.advance(1000)
  let pane = await paneOf($)
  await pane.press({ key: 'run-stop' })
  await pane.unmount()
  await expectState($, 'terminal', 'R5c')
  pane = await paneOf($)
  await w.clock.advance(1500)
  await pane.press({ key: 'run-ask' })
  expect([record(w).state, await pane.find({ key: 'run-title' }), await lineAlone($, w)]).toEqual(['running', undefined, 'dforge auto run · session 1 of 3 · 1 choice'])
  await pane.press({ key: 'run-stop' })
  await turnEnd($, { ...TURN, answer: 'Done.' })
  await w.clock.advance(1000)
  const rows = await rowText(pane, 'plans')
  expect(rows.map(row => row.trim())).toContain('⏳ stopped by you')
  expect(rows.some(row => row.includes('still finishes its turn'))).toBe(false)
})

test('R5c: a second press right after Stop meets Go on in its place and does not take the stop back, nor does a key that is held (G3.46)', async ($, on) => {
  const w = await started($, on)
  builds(w)
  await $.command.run(run())
  await says($, w, 'busy')
  await mainStep($)
  await w.clock.advance(1000)
  const pane = await paneOf($)
  await pane.press({ key: 'run-stop' })
  const states: string[] = []
  for (const wait of [0, 600, 600, 1500]) {
    await w.clock.advance(wait)
    await pane.press({ key: 'run-ask' })
    states.push(record(w).state)
  }
  expect([states, await pane.find({ key: 'run-title' })]).toEqual([['stopped', 'stopped', 'stopped', 'running'], undefined])
})

test('R2e: the question, Go on with the stopped session still open', async ($, on) => {
  const w = await started($, on, { status: DIRTY, files: { [D1]: withChoices(UNMARKED, 2) } })
  await turn($, w, 'Auto run stopped: Needs the key.', 'answer', () => builds(w, withChoices(PLAN_TEXT, 2)))
  await $.command.run(run())
  await w.clock.advance(1000)
  for (const columns of WIDTHS) {
    const pane = await $.ui.mount({ ...PANE(columns), surface: 'terminal' })
    await pane.press({ key: 'run-ask' })
    await expectSettings(pane, 'terminal', 'R2e', columns, 'question')
    await pane.press({ key: 'run-cancel' })
    await pane.unmount()
  }
})

test('prompt: a note in its piece\'s folder gets the row with its full path, and another piece\'s prompt is not its own', async ($, on) => {
  const w = await handsOff($, on, { files: { [PIECE_PLAN]: STUDIO(PLAN_TEXT) } })
  put(w, OTHER_PIECE, NOTE_TEXT, NOW - 1)
  await writesNote($, w, PIECE_NOTE)
  for (const [n, answer] of [`Handed off: ${PIECE_NOTE}.`, `Handed off: ${PIECE_NOTE}.\n\nContinue from /repo/${OTHER_PIECE}: phase 3.`].entries()) {
    await turnSays($, answer)
    expect({ answer, rows: w.said() }).toEqual({ answer, rows: Array.from({ length: n + 1 }, () => PIECE_ROW) })
  }
  for (const answer of [`\`${PIECE_ROW}\``, `\`Continue from D:\\work\\${PIECE_NOTE.replace(/\//g, '\\')}: phase 3.\``]) await turnSays($, answer)
  expect(w.said().slice(2)).toEqual([GO_ON_LINE, GO_ON_LINE])
})

test('prompt: work with no plan, and the note for an owner who is away beside another session\'s', async ($, on) => {
  const w = await handsOff($, on, { files: {} })
  put(w, PIECE_NOTE, NOTE_TEXT, NOW - 1)
  await writesNote($, w, PIECE_NOTE)
  await turnSays($, `Handed off: ${PIECE_NOTE}.`)
  expect(w.said()).toEqual([PIECE_ROW])
  await ownerTypes($)
  await w.clock.advance(MINUTE)
  put(w, PIECE_NOTE, NOTE_TEXT)
  const questions = PIECE_NOTE.replace('handoff.md', 'questions.handoff.md')
  await writesNote($, w, questions, { tool: 'Write', file_path: `C:\\repo\\${questions.replace(/\//g, '\\')}`, content: NOTE_TEXT })
  await turnSays($, `Handed off: ${questions}.`)
  expect(w.said()).toEqual([PIECE_ROW, PIECE_ROW.replace('handoff.md', 'questions.handoff.md')])
})

test('prompt: a note named through a variable is the single new one, and none of two', async ($, on) => {
  const w = await handsOff($, on, { files: { [PIECE_PLAN]: STUDIO(PLAN_TEXT) } })
  put(w, OTHER_PIECE, NOTE_TEXT, NOW - 1)
  // `others`: what another session writes while the command runs.
  const shellNote = (others = () => {}) => writesNote($, w, PIECE_NOTE, { tool: 'Bash', command: 'cat > "$DIR/handoff.md"', timeout: 1000 }, others)
  await shellNote()
  await turnSays($, `Handed off: ${PIECE_NOTE}.`)
  expect(w.said()).toEqual([PIECE_ROW])
  await ownerTypes($)
  await w.clock.advance(MINUTE)
  await shellNote(() => put(w, OTHER_PIECE, NOTE_TEXT))
  await turnSays($, `Handed off: ${PIECE_NOTE}.`)
  expect(w.said()).toEqual([PIECE_ROW])
})

test('start question: sent back: a reason in the question goes back with the exact words, and the corrected dialog starts the run', async ($, on) => {
  const w = await runSession($, on)
  const drifted = await sends($, w, [buildAsked(D1, `${QUESTION} It has 3 sessions.`)])
  expect(drifted.deny).toContain(`the question "${QUESTION}", the options "Auto run", "This session" and "New session"`)
  expect(drifted.deny).toContain(`A reason of yours goes in the "Auto run" option's description, never in the question.`)
  expect(drifted.deny).toContain('with no word of it to the owner')
  const right = await sends($, w, [buildAsked(D1)])
  expect([right.deny, right.context]).toEqual([undefined, [PICKED_AUTO]])
  await turn($, w, 'The cockpit starts it.')
  expect([w.clears, record(w)?.plan, w.toasts]).toEqual([1, D1, []])
})

test('start question: unreadable: the third dialog of a path in a turn passes and its pick is told; the next turn counts again', async ($, on) => {
  const w = await runSession($, on)
  const drifted = () => [buildAsked(D1, `How should the plan **${D1}** be built?`)]
  for (const n of [1, 2]) expect(typeof (await sends($, w, drifted())).deny).toBe('string')
  const third = await sends($, w, drifted())
  expect([third.deny, third.context]).toEqual([undefined, [MISSED_SAID]])
  await turn($, w, 'Nothing starts.')
  expect([w.clears, w.logs]).toEqual([0, ['Auto run not started: the question was not in the words the cockpit reads. Start it with /dforge:cockpit run.']])
  expect(typeof (await sends($, w, drifted())).deny).toBe('string')
  // A dialog that passes starts its count again, within the turn too.
  expect((await sends($, w, [buildAsked(D1)], 'This session')).deny).toBeUndefined()
  for (const n of [1, 2]) expect(typeof (await sends($, w, drifted())).deny).toBe('string')
  // Another question, and a plan that cannot be read, are not looked at.
  expect((await sends($, w, [{ ...buildAsked(D1), header: 'Deploy', question: 'Ship it?', options: [{ label: 'Yes' }, { label: 'No' }] }], 'Yes')).deny).toBeUndefined()
  expect((await sends($, w, [buildAsked(`${FOLDER}/missing.md`, `How should ${FOLDER}/missing.md be built? Soon.`)])).deny).toBeUndefined()
})

test('start question: context: only a pick the cockpit carries out tells the model it starts', async ($, on) => {
  const w = await runSession($, on)
  expect((await sends($, w, [buildAsked(D1)], 'This session')).context).toBeUndefined()
  expect((await sends($, w, [buildAsked(D1)], 'New session')).context).toEqual([PICKED_AUTO.replace('this auto run', 'the new session')])
})

test('start question: sent back for what cannot be carried out: unapproved, half built, a report, closed, built elsewhere, in the way, live elsewhere', async ($, on) => {
  const second = `${WORK}/2026-12-18-0900-second/plan.md`
  const cases: [string, () => void, string, string][] = [
    ['unapproved', () => put(w, D1, UNMARKED.replace(/\*\*Approved:\*\* [^\n]*\n/, '')), D1, `${D1} is not approved, or its **Approved:** line does not begin with the date. With the owner's yes`],
    ['half built', () => put(w, D1, UNMARKED.replace('### Phase 3: Streaming writer', '### Phase 3: Streaming writer (building from 1a2b3c4)')), D1, 'Auto run cannot start: Phase 3 is half built'],
    ['a report', () => (put(w, D1, BUILT(PLAN_TEXT)), put(w, REPORT, REPORT_TEXT)), D1, 'Auto run cannot start: It has a report.'],
    ['closed', () => put(w, D1, CLOSED(UNMARKED, '2026-12-18 — given up')), D1, 'No session can build it here: It is closed.'],
    ['built elsewhere', () => put(w, PIECE_PLAN, STUDIO(ON('feat/gamed-studio', UNMARKED))), PIECE_PLAN, 'No session can build it here: Built on feat/gamed-studio: start it there.'],
    ['in the way', () => (put(w, D1, ON(HERE, PLAN_TEXT)), put(w, second, OTHER('Second piece').replace(' (done)', ''))), second, `"${CSV}" is being built in this checkout.`],
    ['live elsewhere', () => (put(w, D1, UNMARKED), put(w, second, OTHER('Second piece').replace(' (done)', '')), setRuns(w, { '/repo': { ...RUN, owner: 'other', stampedAt: w.clock.now() } })), second, `An auto run of "${CSV}" is on in another session in this checkout.`],
  ]
  const w = await runSession($, on)
  for (const [what, given, path, said] of cases) {
    for (const key of Object.keys(w.files)) if (key.startsWith('/repo/docs/')) delete w.files[key]
    setRuns(w, {})
    given()
    const sent = await sends($, w, [buildAsked(path)])
    expect([what, typeof sent.deny === 'string' && sent.deny.includes(said)]).toEqual([what, true])
    await turn($, w, 'Asked again.')
    expect([what, w.clears]).toEqual([what, 0])
  }
  // In the way: Where asked alone with Background, New worktree and Not now passes, whatever its words before the question.
  put(w, D1, ON(HERE, PLAN_TEXT))
  put(w, second, OTHER('Second piece').replace(' (done)', ''))
  const way = { question: `"${CSV}" is being built in this checkout. Where should ${second} be built?`, header: 'Where', multiSelect: false, options: ['Background', 'New worktree', 'Not now'].map(optionOf) }
  w.dialog = { questions: [way], answers: { [way.question]: 'Not now' } }
  await says($, w, 'busy')
  expect(((await $.tool.call({ tool: 'AskUserQuestion', questions: [way] })) as any).deny).toBeUndefined()
})

test('old run: aside and back', async ($, on) => {
  const w = await oldRunSession($, on)
  w.cockpitSays = 'Set it aside'
  const picked = await picks($, w, 'Auto run')
  expect([picked.deny, picked.context]).toEqual([undefined, [OLD_SAID]])
  expect(w.asks).toEqual([])
  await settles($, w, 'The cockpit settles the old run first.')
  expect(w.asks).toEqual([{ question: oldAsked(' and its 1 uncommitted file'), options: OLD_OPTIONS, header: 'Auto run' }])
  expect([w.clears, prompts(w), record(w)?.plan, record(w)?.owner, record(w)?.state]).toEqual([1, [`${FIRST_PROMPT}\n${owners('src/a.ts', 'src/half.ts')}`], D1, 'n1', 'running'])
  expect(runsOf(w)[ASIDE]).toEqual({ ...OLD_RUN, kind: 'session', asideAt: 'a1b2c3d4e5f60718' })
  expect(w.toasts).toEqual([])
  expect(w.logs).toEqual([`the auto run of "Other plan" was set aside; the auto run of "${CSV}" starts.`])

  // The new run finishes; the old one is taken back and goes on in a fresh session, its sessions and files its own.
  put(w, REPORT, REPORT_TEXT)
  // The new run commits.
  w.detect = detect({ revision: 'b0b' })
  await settles($, w, 'Verified.')
  expect(record(w)?.state).toBe('finished')
  const back = await picks($, w, 'Auto run', {}, 'Build', `How should ${SECOND} be built?`)
  expect([back.deny, back.context]).toEqual([undefined, [PICKED_AUTO]])
  await settles($, w, 'The cockpit starts it.')
  expect(w.asks.length).toBe(1)
  expect([w.clears, runsOf(w)[ASIDE], record(w)?.plan, record(w)?.state, record(w)?.sessions.map((one: any) => one.id), record(w)?.cap, record(w)?.leftFiles]).toEqual([2, undefined, SECOND, 'running', ['g1', 'gone', 'n2'], 5, undefined])
  const [first, approved, theirs] = prompts(w).at(-1)!.split('\n')
  expect([first!.startsWith(`Build ${SECOND} as an auto run `), approved, theirs]).toEqual([true, NO_STEP, expect.stringMatching(/^These files have uncommitted changes of the owner's, made outside the run: src\/a\.ts\./)])
  // Its own commits end where it was set aside; the new run's commit is not its work, and its head is the commit it came back at.
  expect(prompts(w).at(-1)).toContain('ended early. Commits after aaa up to a1b2c3d4e5f60718 and every other uncommitted change are its work')
  expect(prompts(w).at(-1)).toContain('This run was set aside at a1b2c3d4e5f60718: the commits after it, up to b0b, are another plan\'s, made meanwhile.')
  expect([record(w)?.head, record(w)?.back]).toEqual(['b0b', undefined])
  expect(w.toasts).toEqual([])
})

test('old run: turn elsewhere: a run whose last turn still runs in its own session is not set aside, nor swapped out', async ($, on) => {
  const TURN_SAID = 'Auto run not started: the run this checkout holds still finishes its turn in its own session, so nothing was set aside. Pick Auto run again once that turn ends.'
  const w = await oldRunSession($, on)
  const busy = () => ({ ...OLD_RUN, owner: 'else', isTurnOn: true, stampedAt: w.clock.now() })
  w.cockpitSays = 'Set it aside'
  setRuns(w, { '/repo': busy() })
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  expect(w.asks.length).toBe(1)
  expect([w.clears, Object.keys(runsOf(w)), record(w)?.owner, record(w)?.isTurnOn]).toEqual([0, ['/repo'], 'else', true])
  expect(w.logs.at(-1)).toBe(TURN_SAID)
  // The plan picked has a run set aside itself: the two do not change places either.
  const mine = { ...OLD_RUN, plan: D1, head: 'aaa' }
  const runs = { '/repo': busy(), [`/repo#aside:${D1}`]: mine }
  setRuns(w, runs)
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  expect(w.asks.length).toBe(2)
  expect([w.clears, runsOf(w)]).toEqual([0, runs])
  expect(w.logs.at(-1)).toBe(TURN_SAID)
  // Once that turn has ended, it is set aside.
  setRuns(w, { '/repo': { ...busy(), isTurnOn: undefined } })
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  expect([w.clears, record(w)?.plan, runsOf(w)[ASIDE]?.owner]).toEqual([1, D1, 'else'])
})
test('old run: then: Go on with it first goes on with the old run, and the new plan starts by itself once it finishes', async ($, on) => {
  const w = await oldRunSession($, on)
  w.cockpitSays = 'Go on with it first'
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  expect([w.asks.length, w.clears, record(w)?.plan, record(w)?.state, record(w)?.owner, record(w)?.then, runsOf(w)[ASIDE]]).toEqual([1, 1, SECOND, 'running', 'n1', D1, undefined])
  // The new plan's own file is the owner's to the old run.
  expect(record(w).ownerFiles).toEqual(['src/a.ts', D1])
  expect(w.logs).toEqual([`the auto run of "Other plan" goes on first; the auto run of ${D1} starts by itself once it finishes.`])
  put(w, `${FOLDER}/2026-12-01-other.verify.md`, REPORT_TEXT.replace(D1, SECOND))
  await settles($, w, 'Verified.')
  expect([w.clears, record(w)?.plan, record(w)?.state, record(w)?.owner, prompts(w).at(-1)?.split('\n')[0]]).toEqual([2, D1, 'running', 'n2', START_PROMPT])
  expect(w.logs.at(-1)).toBe(`the auto run finished; the auto run of ${D1}, kept to follow it, starts.`)
  expect(w.toasts).toEqual([])
})

test('old run: then: a stop keeps the plan to follow, Go on keeps it, and Stop drops it', async ($, on) => {
  const w = await oldRunSession($, on)
  w.cockpitSays = 'Go on with it first'
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  await settles($, w, 'Auto run stopped: phase 3 needs a key.')
  expect([record(w)?.state, record(w)?.then, w.line, w.logs.at(-1)]).toEqual(['stopped', D1, `dforge auto run stopped: phase 3 needs a key. · then "${CSV}" · go on with /dforge:cockpit run`, `the auto run stopped; "${CSV}" follows it once it goes on and finishes: Go on keeps it.`])
  await answered($, '')
  const plans = await paneOf($)
  await w.clock.advance(1000)
  await plans.press({ key: 'plan-next' })
  expect(await cardText(plans, 'plans')).toContain(`then: ${CSV}`)
  await plans.unmount()
  const pane = await asked($, w)
  await pane.press({ key: 'run-here' })
  await w.clock.advance(SETTLE)
  expect([record(w)?.state, record(w)?.then]).toEqual(['running', D1])
  expect(await answered($, 'stop')).toBe(`Auto run stopped. ${D1} no longer follows it.`)
  expect([record(w)?.state, record(w)?.kind, record(w)?.then]).toEqual(['stopped', 'owner', undefined])
})

test('old run: then: Dismiss drops the plan to follow with its line, and so does setting the run aside', async ($, on) => {
  const THIRD = `${WORK}/2026-12-18-0900-third/plan.md`
  const w = await oldRunSession($, on)
  setRuns(w, { '/repo': { ...OLD_RUN, then: D1 } })
  expect(await answered($, 'stop')).toBe(`Auto run dismissed. ${D1} no longer follows it.`)
  expect(runsOf(w)).toEqual({})
  // Set aside for another plan than the one kept to follow it: that one follows it no more, and the line says so.
  setRuns(w, { '/repo': { ...OLD_RUN, then: THIRD } })
  w.cockpitSays = 'Set it aside'
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  expect([record(w)?.plan, runsOf(w)[ASIDE]?.then]).toEqual([D1, undefined])
  expect(w.logs.at(-1)).toBe(`the auto run of "Other plan" was set aside; the auto run of "${CSV}" starts. ${THIRD} no longer follows it.`)
})

test('old run: put back: a clear that fails puts the old record back as it was; one that went on meanwhile is not touched', async ($, on) => {
  const w = await oldRunSession($, on)
  w.cockpitSays = 'Set it aside'
  w.failClears = 2
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  // The clear is tried a second time two seconds on.
  await w.clock.advance(2000)
  expect([w.clears, runsOf(w)]).toEqual([0, { '/repo': OLD_RUN }])
  expect(w.logs.at(-1)).toBe('Auto run not started: the conversation could not be cleared.')

  // Another terminal goes on with it while the question is answered.
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit settles the old run first.')
  expect(w.asks.length).toBe(2)
  const onward = { ...OLD_RUN, sessions: [...OLD_RUN.sessions, { id: 'else', startedAt: 3 }], owner: 'else', state: 'running', stampedAt: w.clock.now(), kind: undefined, reason: undefined }
  setRuns(w, { '/repo': onward })
  await w.clock.advance(SETTLE)
  expect([w.clears, runsOf(w)]).toEqual([0, { '/repo': onward }])
  expect(w.logs.at(-1)).toBe(`the auto run of "${CSV}" was not started: the run this checkout held went on or changed meanwhile, so nothing was set aside.`)
})

test('old run: aside readers: a run set aside is no run of its checkout, and its plan half built is gone on with', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: UNMARKED, [SECOND]: OTHER('Other plan') }, status: changed('src/a.ts', 'src/half.ts') })
  setRuns(w, { [ASIDE]: OLD_RUN })
  // The checkout holds no run: the pane offers a start for the shown plan.
  expect(await answered($, 'run')).toBe('Cockpit opened.')
  expect(record(w)).toBeNull()
  put(w, SECOND, OTHER('Other plan').replace('### Phase 2: Last', '### Phase 2: Last (building from aaa)'))
  const sent = await picks($, w, 'Auto run', {}, 'Build', `How should ${SECOND} be built?`)
  expect([sent.deny, sent.context]).toEqual([undefined, [PICKED_AUTO]])
  await settles($, w, 'The cockpit starts it.')
  expect([w.asks, w.clears, runsOf(w)[ASIDE], record(w)?.plan, record(w)?.sessions.length]).toEqual([[], 1, undefined, SECOND, 3])
})

test('old run: dismissed, left open: nothing starts, and a log line says so', LONG, async ($, on) => {
  const w = await oldRunSession($, on)
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  expect([w.asks.length, w.clears, runsOf(w)]).toEqual([1, 0, { '/repo': OLD_RUN }])
  expect(w.logs).toEqual([`the auto run of "${CSV}" was not started: the question about the run this checkout holds was closed.`])
  w.cockpitSays = 'Not now'
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  expect(w.logs.at(-1)).toBe(`the auto run of "${CSV}" was not started: you picked Not now.`)
  // Left open, it stands: nothing starts, and a second pick asks no second question.
  w.cockpitSays = 'hold'
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  await picks($, w, 'Auto run')
  await settles($, w, 'Asked again.')
  await passes(w, 70 * 60_000)
  expect([w.asks.length, w.clears, runsOf(w), w.toasts]).toEqual([3, 0, { '/repo': OLD_RUN }, []])
})

test('old run: held, after a typed turn: the count leaves out the new plan\'s folder, and Set it aside is first', async ($, on) => {
  const w = await runSession($, on, { files: { [SECOND]: OTHER('Other plan'), [PIECE_PLAN]: STUDIO(UNMARKED) } })
  await picks($, w, 'Auto run', {}, 'Build', `How should ${SECOND} be built?`)
  await settles($, w, 'The cockpit starts it.')
  w.status = changed('src/half.ts')
  await settles($, w, `Auto run stopped: ${OLD_REASON}`)
  expect([record(w)?.state, record(w)?.leftFiles]).toEqual(['stopped', ['src/half.ts']])
  await ownerTypes($, 'Plan the studio roadmap.')
  // The turn writes the new plan's folder, then asks how to build it.
  await says($, w, 'busy')
  await mainStep($)
  w.status = { changes: [{ path: 'src/half.ts', state: 'modified' }, { path: `${WORK}/${PIECE}/`, state: 'untracked' }], unpublished: 0 }
  w.untracked = [PIECE_PLAN]
  w.cockpitSays = 'Not now'
  await picks($, w, 'Auto run', {}, 'Build', `How should ${PIECE_PLAN} be built?`)
  await turnEnd($, { ...TURN, answer: 'The cockpit settles the old run first.' })
  await says($, w, 'idle')
  await w.clock.advance(2 * SETTLE)
  expect(w.asks).toEqual([{ question: oldAsked(' and its 1 uncommitted file').replaceAll(`"${CSV}"`, '"Studio roadmap"'), options: OLD_OPTIONS, header: 'Auto run' }])
})

test('old run: live here, set aside: it stops as yours first, and the new plan starts', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: UNMARKED, [SECOND]: OTHER('Other plan') } })
  await picks($, w, 'Auto run', {}, 'Build', `How should ${SECOND} be built?`)
  await settles($, w, 'The cockpit starts it.')
  expect([record(w)?.plan, record(w)?.state]).toEqual([SECOND, 'running'])
  await ownerTypes($, 'Plan the export too.')
  w.cockpitSays = 'Set it aside'
  const picked = await picks($, w, 'Auto run')
  expect(picked.context).toEqual([OLD_SAID])
  await settles($, w, 'The cockpit settles the old run first.')
  expect(w.asks[0]!.question).toMatch(/^The auto run of "Other plan" is on in this session, session 1 of 2\. Its plan stays open\. Set it aside: it stops, and "Export orders to CSV" starts once this turn ends;/)
  expect([runsOf(w)[ASIDE]?.state, runsOf(w)[ASIDE]?.kind, record(w)?.plan, record(w)?.state, w.clears]).toEqual(['stopped', 'owner', D1, 'running', 2])
})

test('old run: closed, reported, unreadable: the first two go with no question, the last is asked about', async ($, on) => {
  const cases: [string, () => void][] = [
    ['closed', () => put(w, SECOND, OTHER('Other plan').replace('**Approved:** 2026-12-01', '**Approved:** 2026-12-01\n**Closed:** 2026-12-18 — given up'))],
    ['reported', () => put(w, `${FOLDER}/2026-12-01-other.verify.md`, REPORT_TEXT.replace(D1, SECOND))],
  ]
  const w = await oldRunSession($, on)
  for (const [what, given] of cases) {
    setRuns(w, { '/repo': OLD_RUN })
    put(w, SECOND, OTHER('Other plan'))
    delete w.files[`/repo/${FOLDER}/2026-12-01-other.verify.md`]
    given()
    w.clears = 0
    w.sessionId = 's1'
    await picks($, w, 'Auto run')
    await settles($, w, 'The cockpit starts it.')
    expect([what, w.asks.length, record(w)?.plan, w.clears, runsOf(w)[ASIDE]]).toEqual([what, 0, D1, 1, undefined])
    expect([what, w.logs.at(-1)]).toEqual([what, `the auto run of "Other plan" is over: ${what === 'closed' ? 'its plan is closed' : 'it has its report'}.`])
    await answered($, 'stop')
    await answered($, 'stop')
  }
  setRuns(w, { '/repo': OLD_RUN })
  delete w.files[`/repo/${SECOND}`]
  w.cockpitSays = 'Not now'
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  expect(w.asks.map(one => one.question.split('. Set it aside')[0])).toEqual([`The auto run of ${SECOND} stopped: ${OLD_REASON}; its plan cannot be read here`])
})

test('old run: aside in Plans: its row says so with Dismiss, which forgets it; its plan read as closed drops it', async ($, on) => {
  const w = await runSession($, on, { files: { [SECOND]: OTHER('Other plan') } })
  setRuns(w, { [ASIDE]: OLD_RUN })
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(1000)
  expect([(await rowText(pane, 'plans')).some(row => row.startsWith('⏳ run set aside')), await buttonsOf(pane)]).toEqual([true, ['Dismiss']])
  await pane.press({ key: 'run-dismiss' })
  await w.clock.advance(1000)
  expect([runsOf(w), w.logs.at(-1), await buttonsOf(pane)]).toEqual([{}, `the auto run of ${SECOND} set aside was dismissed.`, ['Auto run']])
  setRuns(w, { [ASIDE]: OLD_RUN })
  await w.clock.advance(1000)
  put(w, SECOND, OTHER('Other plan').replace('**Approved:** 2026-12-01', '**Approved:** 2026-12-01\n**Closed:** 2026-12-18 — given up'), NOW + 5)
  await w.clock.advance(1000)
  expect(runsOf(w)).toEqual({})
})

for (const [kind, make, why, way] of [
  ['session', async ($: any, w: World) => { await shellWrites($, w); await turn($, w, 'I need it.\n\nAuto run stopped: Phase 3 needs the S3 key.') }, '', WAY],
  ['progress', async ($: any, w: World) => turn($, w, READY), 'Auto run stopped: a session handed off with nothing new.', WAY],
  ['interrupted', async ($: any, w: World) => turn($, w, '', 'aborted'), 'Auto run stopped: its turn was interrupted.', WAY],
  ['lines', async ($: any, w: World) => { await turn($, w, 'Done.'); await turn($, w, 'Done again.') }, 'Auto run stopped: a session ended without saying why.', WAY],
  ['moved', async ($: any, w: World) => { moved(w, '/wt'); await turn($, w, READY, 'answer', () => builds(w)) }, "Auto run stopped: its session left the run's checkout.", 'Go on from /repo: /dforge:cockpit run'],
  ['owner', async ($: any, w: World) => { await answered($, 'stop'); await w.clock.advance(SETTLE) }, '', 'Auto run stopped by you. Go on: /dforge:cockpit run'],
  ['cleared', async ($: any, w: World) => { await $.session.end({ reason: 'clear', sessionId: w.sessionId, resume: { id: w.sessionId } } as any); await w.clock.advance(0) }, null, null],
  ['closed', async ($: any, w: World) => { await $.session.end({ reason: 'other', sessionId: w.sessionId, resume: { id: w.sessionId } } as any); await w.clock.advance(0) }, null, null],
  ['cockpit, owed to a busy disk', async ($: any, w: World) => { w.failProject = always; await turn($, w, READY, 'answer', () => builds(w)); await w.clock.advance(TRIES) }, 'Auto run stopped: the cockpit could not start its next step.', WAY],
] as [string, ($: any, w: World) => Promise<void>, string | null, string | null][]) {
  test(`way on: every stop's row: ${kind} (A1)`, async ($, on) => {
    const w = await started($, on, { shellAnswer: DONE })
    w.hasChannel = false
    await make($, w)
    expect(stopRowsOf(w)).toEqual(why === null ? [] : [[why === '' ? way : `${why}\n${way}`, way]])
    // No Continue from row in its place, and no dforge: line that says it again.
    expect(w.said().filter(text => text.startsWith('Continue from'))).toEqual([])
    expect(w.logs.filter(text => /stopped/i.test(text))).toEqual([])
  })
}

test('way on: the row draws why dim, then the way on in the suggestion color; a notification still says the stop (A1)', async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY)
  expect(w.notices).toEqual([`dforge auto run stopped: a session handed off with nothing new${GO_ON}`])
  const [row] = (w.rows() as any[]).filter(one => one.message.data?.stop === true)
  const node = await $.ui.render({ surface: 'terminal', plugin: 'dforge', component: 'next', requestId: 'row:r1', props: { text: row.message.content[0].text, data: row.message.data } } as any)
  expect(runsIn(node)).toEqual([['Auto run stopped: a session handed off with nothing new.', 'd'], [WAY, 'suggestion']])
})

test("way on: a limit wait's row names the clock time it goes on at, and no other row (A1, D7)", async ($, on) => {
  const w = await started($, on)
  const resetsAt = w.clock.now() + 2 * HOUR + 5 * MINUTE
  w.limits = [{ kind: 'five_hour', percentUsed: 100, resetsAt: new Date(resetsAt).toISOString() }]
  await turn($, w, 'You have hit your limit.', 'error')
  const when = new Date(resetsAt)
  const time = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`
  const at = new Date(w.clock.now()).toDateString() === when.toDateString() ? time : `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][when.getDay()]} ${time}`
  const go = 'Go on now: /dforge:cockpit run, or press a in the cockpit · Stop: x'
  expect(stopRowsOf(w)).toEqual([[`Auto run waits for the 5-hour limit: it goes on by itself at ${at}, unless you type here.\n${go}`, go]])
  expect([w.notices, w.said().length]).toEqual([[], 1])
})

test('way on: after the stop, a typed turn in its session that hands off gets the row under its prompt; Go on relays the run (A2)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE })
  await shellWrites($, w)
  await turn($, w, 'Auto run stopped: Phase 3 needs the S3 key.')
  expect(w.said()).toEqual([WAY])
  await ownerTypes($)
  await says($, w, 'busy')
  await mainStep($)
  await shellWrites($, w)
  await turnEnd($, { ...TURN, answer: READY })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([record(w).state, w.said()]).toEqual(['stopped', [WAY, EARLIER]])
  // Go on, from the pane, relays it to its next session as a run.
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([record(w).state, record(w).sessions.length, w.clears, prompts(w).at(-1)!.split('\n')[0]]).toEqual(['running', 2, 2, NEXT_START])
})

for (const [what, kind, answer, want] of [
  ['a session stop', 'session', READY, [EARLIER]],
  ['a cleared one', 'cleared', READY, [EARLIER]],
  ['one stopped by you', 'owner', `Handed off: ${NOTE}.`, [ROW]],
] as const) {
  test(`way on: after the stop, ${what}: an attended session in the checkout that hands off gets ${kind === 'owner' ? 'the plain row' : 'the stop row, whatever its last line'} (A2)`, async ($, on) => {
    const w = await handsOff($, on)
    setRuns(w, { '/repo': { ...DEAD, state: 'stopped', kind, stampedAt: NOW, ...(kind === 'session' ? { reason: 'Needs the key.' } : {}) } })
    await writesNote($, w)
    await turnSays($, answer)
    expect(w.said()).toEqual(want)
  })
}

for (const [what, atStop, afterStop, isClean] of [
  ["clean: the note at the head, nothing building, only the owner's files uncommitted", () => {}, () => {}, true],
  ['a commit after the note', () => {}, (w: World) => (w.detect = detect({ revision: 'fff0000aaaa' })), false],
  ['a phase marked building', () => {}, (w: World) => (w.files[`/repo/${D1}`] = { text: HALF_BUILT, mtimeMs: NOW + 50 * 86_400_000 }), false],
  ["a file of the run's left", (w: World) => (w.status = changed('src/a.ts', 'src/b.ts')), () => {}, false],
] as [string, (w: World) => void, (w: World) => void, boolean][]) {
  test(`way on: clean Go on: ${what} (A3)`, async ($, on) => {
    const w = await started($, on, { status: changed('src/a.ts'), shellAnswer: DONE })
    w.detect = detect({ revision: HEX })
    await shellWrites($, w, () => put(w, NOTE, WHERE_NOTE, NOW + 40 * 86_400_000))
    await turn($, w, 'Auto run stopped: Phase 3 needs the S3 key.', 'answer', () => atStop(w))
    afterStop(w)
    const pane = await asked($, w)
    await pane.press({ key: 'run-fresh' })
    await w.clock.advance(SETTLE)
    const prompt = prompts(w).at(-1)!
    expect([record(w).state, prompt.split('\n')[0], prompt.includes('ended early'), prompt.split('\n').at(-1)]).toEqual(['running', NEXT_START, !isClean, SESSION_DONE])
  })
}

test('prompt: one line says that Resume exists under an answer that ends with the prompt, in the terminal and never in an auto run', async ($, on) => {
  const LINE = GO_ON_LINE
  const w = await handsOff($, on)
  await writesNote($, w)
  await turnSays($, READY)
  expect(w.said()).toEqual([LINE])
  const drawnRow = async (text: string, data: unknown, surface = 'terminal') => ((await $.ui.render({ surface, plugin: 'dforge', component: 'next', requestId: 'row:r1', props: { text, data } } as any)) as any)
  expect(runsIn(await drawnRow(LINE, (w.rows().at(-1) as any).message.data))).toEqual([[LINE, 'd']])
  // One that left the prompt out gets both ways, on the desktop the one by hand.
  expect(runsIn(await drawnRow(ROW, undefined)).map(([text]) => text)).toEqual([LINE, 'Or by hand: /clear, then', ROW])
  expect(runsIn(await drawnRow(ROW, undefined, 'desktop')).map(([text]) => text)).toEqual(['Next session: /clear, then', ROW])
})

for (const [why, ends] of OVERS) {
  test(`record: a stopped run leaves Plans by itself with one line, ${why}, and another plan starts by button, command and dialog`, async ($, on) => {
    const w = await oldRunSession($, on)
    await answered($, '')
    const pane = await paneOf($)
    await w.clock.advance(1000)
    expect([runsOf(w), w.logs]).toEqual([{ '/repo': OLD_RUN }, []])
    ends(w)
    await w.clock.advance(3000)
    expect([runsOf(w), w.logs]).toEqual([{}, [OVER(why)]])
    expect((await rowText(pane, 'plans')).some(row => row.includes('Other plan'))).toBe(false)
    await pane.press({ key: 'run-ask' })
    await w.clock.advance(0)
    await pane.press({ key: 'run-start' })
    await w.clock.advance(SETTLE)
    expect([w.clears, record(w)?.plan, record(w)?.state, w.asks]).toEqual([1, D1, 'running', []])
  })

  test(`record: with the pane closed the run goes before a start, ${why}: by the command, by a plan's path and by the dialog`, async ($, on) => {
    const w = await oldRunSession($, on)
    const starts: [string, () => Promise<unknown>][] = [
      ['command', async () => (await asked($, w)).press({ key: 'run-start' })],
      ['path', () => answered($, `run ${D1}`)],
      ['dialog', async () => {
        await picks($, w, 'Auto run')
        await turn($, w, 'The cockpit starts it.')
      }],
    ]
    for (const [by, begin] of starts) {
      ends(w)
      setRuns(w, { '/repo': OLD_RUN })
      w.logs.length = w.clears = 0
      w.sessionId = 's1'
      if (w.isPaneUp) await answered($, '')
      await begin()
      await w.clock.advance(SETTLE)
      expect([by, w.clears, record(w)?.plan, record(w)?.state, w.asks, w.logs]).toEqual([by, 1, D1, 'running', [], [OVER(why)]])
      await answered($, 'stop')
      await answered($, 'stop')
    }
  })
}

test('record: one with every phase built and no report stays, and so does one whose report cannot be read: Verify is owed', async ($, on) => {
  const w = await oldRunSession($, on)
  await answered($, '')
  put(w, SECOND, OTHER('Other plan').replace('Phase 2: Last', 'Phase 2: Last (done)'))
  await w.clock.advance(3000)
  put(w, OTHER_REPORT, `# Verification: Other plan\n\n**Plan:** ${SECOND}\n\n## Asked items\n\nAll of them.\n`)
  await w.clock.advance(3000)
  expect([runsOf(w), w.logs]).toEqual([{ '/repo': OLD_RUN }, []])
})

test('record: a stopped run whose own session writes the report finishes, and the plan kept to follow it starts', async ($, on) => {
  const w = await oldRunSession($, on)
  w.cockpitSays = 'Go on with it first'
  await picks($, w, 'Auto run')
  await settles($, w, 'The cockpit settles the old run first.')
  await settles($, w, 'Auto run stopped: phase 3 needs a key.')
  expect([record(w).state, record(w).then, record(w).isTurnOn]).toEqual(['stopped', D1, undefined])
  await answered($, '')
  await ownerTypes($, 'Here is the key: finish it.')
  await says($, w, 'busy')
  await mainStep($)
  // The record says that its session works again, for the others that look.
  expect([record(w).state, record(w).isTurnOn, record(w).stampedAt]).toEqual(['stopped', true, w.clock.now()])
  put(w, OTHER_REPORT, REPORT_TEXT.replace(D1, SECOND))
  await w.clock.advance(3000)
  expect([record(w).plan, record(w).state]).toEqual([SECOND, 'stopped'])
  await turnEnd($, { ...TURN, answer: 'Verified.' })
  await says($, w, 'idle')
  await w.clock.advance(2 * SETTLE)
  expect([record(w).plan, record(w).state, prompts(w).at(-1)?.split('\n')[0]]).toEqual([D1, 'running', START_PROMPT])
  expect(w.logs.at(-1)).toBe(`the auto run finished; the auto run of ${D1}, kept to follow it, starts.`)
})

test("record: a turn of a stopped run's session that brings no report takes its mark away, and the run goes once its plan is closed", async ($, on) => {
  const w = await started($, on)
  await turn($, w, 'Auto run stopped: it needs the key.')
  await answered($, '')
  await ownerTypes($, 'Close the plan.')
  await turn($, w, 'It is closed.', 'answer', () => {
    expect(record(w).isTurnOn).toBe(true)
    put(w, D1, CLOSED(PLAN_TEXT, '2026-12-15 — given up'), NOW + 9)
  })
  await w.clock.advance(2000)
  expect([record(w), w.logs.at(-1), w.line]).toEqual([null, `the auto run of "${CSV}" is over: its plan is closed.`, undefined])
})

test('record: other sessions leave a run whose session works again for three minutes after its last word, and the line names the plan that was to follow', async ($, on) => {
  const w = await oldRunSession($, on)
  const working = { ...OLD_RUN, isTurnOn: true, stampedAt: w.clock.now(), then: D1 }
  const finished = { ...OLD_RUN, state: 'finished', kind: undefined, reason: undefined, stampedAt: w.clock.now(), then: D1 }
  await answered($, '')
  for (const one of [working, finished]) {
    w.logs.length = 0
    put(w, SECOND, CLOSED_OTHER)
    setRuns(w, { '/repo': { ...one, stampedAt: w.clock.now() } })
    await passes(w, 2 * MINUTE)
    expect([one.state, record(w)?.plan, w.logs]).toEqual([one.state, SECOND, []])
    // A pane that nothing moves looks every five seconds.
    await passes(w, MINUTE + 6000)
    expect([one.state, record(w), w.logs]).toEqual([one.state, null, [OVER('its plan is closed', ` "${CSV}" no longer follows it.`)]])
  }
})

test("record: a finished run's row stays with its choices until its plan is closed", async ($, on) => {
  const w = await oldRunSession($, on)
  setRuns(w, { '/repo': { ...OLD_RUN, state: 'finished', kind: undefined, reason: undefined } })
  put(w, OTHER_REPORT, REPORT_TEXT.replace(D1, SECOND))
  await answered($, '')
  await w.clock.advance(3000)
  expect([record(w)?.state, w.logs]).toEqual(['finished', []])
  put(w, SECOND, CLOSED_OTHER)
  await w.clock.advance(3000)
  expect([record(w), w.logs]).toEqual([null, [OVER('its plan is closed')]])
})

test("record: a live run whose plan the owner closes ends at its turn's end in place of going on", async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => {
    builds(w, CLOSED(PLAN_TEXT, '2026-12-15 — given up'))
    expect(record(w).state).toBe('running')
  })
  expect([record(w), w.clears, w.prompts.length, w.line]).toEqual([null, 1, 1, undefined])
  expect(w.logs).toEqual([`the auto run of "${CSV}" is over: its plan is closed.`])
})

test('record: a run set aside goes with the same line once its plan is over', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: UNMARKED, [SECOND]: OTHER('Other plan') } })
  setRuns(w, { [ASIDE]: OLD_RUN })
  await answered($, '')
  put(w, SECOND, CLOSED_OTHER)
  await w.clock.advance(3000)
  expect([runsOf(w), w.logs]).toEqual([{}, [OVER('its plan is closed')]])
})

test('name: Shells names a command by the description given with it, else by its program and first words', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  const row = async (tasks: unknown[]) => {
    await leaves($, w, tasks)
    await w.clock.advance(1000)
    return shellText(pane)
  }
  expect(await row([described('b1', 'Run the plugin tests')])).toEqual(['● Run the plugin tests 0s'])
  expect(await row([background('b2', CI_WATCH)])).toEqual(['● gh run watch 0s'])
  expect(await row([described('b3', '', CI_WATCH)])).toEqual(['● gh run watch 0s'])
  expect(await row([{ id: 'm1', type: 'monitor', status: 'running', description: 'CI of the branch' }])).toEqual(['● CI of the branch 0s', '1 monitor'])
})

test('name: a call in the foreground is named so too', async ($, on) => {
  const w = world(on)
  const pane = await opened($)
  await mainStep($)
  const named = $.tool.run({ tool: 'Bash', tool_use_id: 'u1', command: 'node ptest.mjs 20', description: 'Run the plugin tests' } as any)
  await w.clock.advance(11_000)
  expect(await shellText(pane)).toEqual(['● Run the plugin tests 10s'])
  w.finish['node ptest.mjs 20']!()
  await named
  const bare = $.tool.run({ tool: 'PowerShell', tool_use_id: 'u2', command: CI_WATCH } as any)
  await w.clock.advance(11_000)
  expect(await shellText(pane)).toEqual(['● gh run watch 10s'])
  w.finish[CI_WATCH]!()
  await bare
})

test('phase end: the session is told to hand off when one more like the largest of this plan would pass the budget', async ($, on) => {
  const w = await onPiece($, on)
  setOptions(w, { budget: 35 })
  const { context } = await buildsPhase($, w, 3, 40_000, 60_000)
  expect(context).toEqual([tooBig('60k', '20k', '70k')])
  expect(sizesOf(w)).toEqual([{ plan: PIECE_PLAN, phases: { 3: { tokens: 20_000, done: true } } }])
  expect(w.said()).toEqual([])
})

test('phase end: nothing is said after a small phase, for another plan\'s large one, or once the budget was told', async ($, on) => {
  const w = await onPiece($, on)
  setOptions(w, { budget: 35 })
  setSizes(w, { '/repo': [{ plan: D1, phases: { 1: { tokens: 50_000, done: true } } }], '/else': [{ plan: PIECE_PLAN, phases: { 1: { tokens: 50_000, done: true } } }] })
  const { text, context } = await buildsPhase($, w, 3, 55_000, 60_000)
  expect(context).toEqual([])
  w.tokens = 72_000
  await mainStep($)
  expect((await buildsPhase($, w, 4, 61_000, 75_000, text)).context).toEqual([])
  expect(w.said().at(-1)).toBe(remindOwn('72k', '70k'))
})

test('phase end: a mark made by a shell counts as well, by the whole path or from the plan\'s own folder, and a subagent\'s does not', async ($, on) => {
  const w = await onPiece($, on)
  setOptions(w, { budget: 35 })
  const bash = (command: string, over = {}) => ({ tool: 'Bash', command, timeout: 1000, ...over })
  const { text, context } = await buildsPhase($, w, 3, 40_000, 60_000, PIECE_TEXT, bash(`sed -i 's/x/y/' ${PIECE_PLAN} && git commit -qam x`))
  expect(context.length).toBe(1)
  expect((await buildsPhase($, w, 4, 61_000, 66_000, text, bash('sed -i s/x/y/ plan.md'))).context).toEqual([tooBig('66k', '20k', '70k')])
  await buildsPhase($, w, 4, 10_000, 60_000, text, bash(`sed ${PIECE_PLAN}`, { agentId: 'a' }))
  expect(sizesOf(w)).toEqual([{ plan: PIECE_PLAN, phases: { 3: { tokens: 20_000, done: true }, 4: { tokens: 6000, done: true } } }])
})

test('run: a lacking note is told of once, and the mended one starts the next session', async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => {
    builds(w)
    w.status = uncommitted('src/b.ts')
    writesWhole(w, text => text.replace('`src/b.ts`', 'one file').replace(/## Next[^]*/, ''))
  })
  expect([w.clears, record(w).state, record(w).mended]).toEqual([1, 'running', true])
  expect(prompts(w).at(-1)).toBe(MEND(`${NAMES_FILE('src/b.ts')}\n- the next step: the first item under \`## Next\``))
  await turn($, w, READY, 'answer', () => writesWhole(w))
  expect([w.clears, prompts(w).at(-1), record(w).owner, record(w).phasesDone, record(w).mended]).toEqual([2, NEXT_PROMPT, 'n2', 2, undefined])
})

test('run: a lacking note that stays so stops the run with what it lacks, and a later session is told again first', async ($, on) => {
  const w = await started($, on)
  const lacking = () => {
    builds(w)
    w.status = uncommitted('src/b.ts')
    writesWhole(w, text => text.replace('`src/b.ts`', 'one file'))
  }
  await turn($, w, READY, 'answer', lacking)
  await turn($, w, READY, 'answer', () => writesWhole(w))
  expect([w.clears, record(w).owner]).toEqual([2, 'n2'])
  await turn($, w, READY, 'answer', () => {
    builds(w, BUILT(PLAN_TEXT))
    writesWhole(w, text => text.replace('`src/b.ts`', 'one file'))
  })
  expect([w.clears, record(w).state, prompts(w).at(-1)]).toEqual([2, 'running', MEND(NAMES_FILE('src/b.ts'))])
  await turn($, w, READY, 'answer')
  expect([w.clears, record(w).state, record(w).kind, record(w).reason, record(w).phasesDone, record(w).head]).toEqual([2, 'stopped', 'note', 'src/b.ts', 4, (w.detect as any).revision])
  expect(w.line).toBe('dforge auto run stopped: its handoff note lacks src/b.ts · go on with /dforge:cockpit run')
  // The owner's Go on starts a session with a clean count.
  await turn($, w, 'Fine.')
  const pane = await asked($, w)
  expect(await pane.find({ key: 'run-here' })).toBe(undefined)
})

test('run: a lacking note with no commit in its Where line is told of, and stops nothing', async ($, on) => {
  const w = await started($, on)
  const lacking = () => writesWhole(w, text => text.replace(/ · [0-9a-f]{7}\n/, '\n'))
  await turn($, w, READY, 'answer', () => {
    builds(w)
    lacking()
  })
  expect([w.clears, prompts(w).at(-1)]).toEqual([1, MEND(`- its \`**Where:**\` line, which has to be: \`**Where:** /repo · feat/export-csv · ${(w.detect as any).revision}\``)])
  await turn($, w, READY, 'answer', lacking)
  expect([w.clears, record(w).state, prompts(w).at(-1)]).toEqual([2, 'running', NEXT_PROMPT])
})

test('run: a lacking note: the files the run lists as the owner\'s, and those the plan\'s Log does, need no name', async ($, on) => {
  const w = await started($, on, { status: uncommitted('src/a.ts') })
  await turn($, w, READY, 'answer', () => {
    builds(w, `${PLAN_TEXT}- Owner's files: src/c.ts\n`)
    w.status = uncommitted('src/a.ts', 'src/c.ts')
    writesWhole(w, text => text.replace('`src/a.ts`, `src/c.ts`', 'none of mine'))
  })
  expect([w.clears, record(w).state, prompts(w).at(-1)]).toEqual([2, 'running', `${NEXT_PROMPT}\n${OWNERS}`])
})

for (const [what, unread] of [['Git fails', (w: World) => (w.failVcs = true)], ['the changes are not said', (w: World) => (w.status = { unknown: 'not a trusted workspace' })], ['the changes never come', (w: World) => (w.status = new Promise(() => undefined) as any)]] as const) {
  test(`run: a lacking note is let be where ${what}: the run goes on`, async ($, on) => {
    const w = await started($, on)
    await turn($, w, READY, 'answer', () => {
      builds(w)
      writesWhole(w, text => text.replace('**Resume:**', ''))
      unread(w)
    })
    await w.clock.advance(MINUTE)
    expect([w.clears, record(w).state, prompts(w).at(-1)]).toEqual([2, 'running', NEXT_PROMPT])
  })
}

test('cut: a run stopped inside a phase goes on, and the next session hears where it starts and whose the files are', async ($, on) => {
  const w = await cutRun($, on, { status: uncommitted('src/a.ts') })
  await cutTurn($, w, async () => {
    await edits($, w, 'src/b.ts', 'mine')
    await edits($, w, 'src/d.ts', 'a subagent\'s', { tool: 'Write', file_path: '/repo/src/d.ts', content: 'x', agentId: 'a' })
    await edits($, w, 'src/n.ipynb', '{}', { tool: 'NotebookEdit', notebook_path: '/repo/src/n.ipynb', new_source: 'x' })
    w.status = uncommitted('src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'src/n.ipynb')
  })
  expect(w.said().at(-1)).toBe(`${stopInside('91k', '70k')} ${GOES_ON}`)
  expect([w.clears, record(w).state, record(w).still, record(w).idle, record(w).cuts]).toEqual([2, 'running', undefined, undefined, { phase: 3, n: 1 }])
  expect(prompts(w).at(-1)).toBe([NEXT_PROMPT, OWNERS, `${STARTS_INSIDE('phase 3')} Its uncommitted files, beside the plan's own: src/b.ts, src/d.ts, src/n.ipynb.`, NOT_KNOWN('src/c.ts')].join('\n'))
  // What that session left is the run's in the next one too, though only this one wrote it.
  await cutTurn($, w, async () => void (await edits($, w, 'src/e.ts', 'mine')))
  w.status = uncommitted('src/a.ts', 'src/b.ts', 'src/c.ts')
  expect([w.clears, record(w).cuts, record(w).cutFiles]).toEqual([3, { phase: 3, n: 2 }, { phase: 3, ours: ['src/b.ts', 'src/d.ts', 'src/n.ipynb'], unknown: ['src/c.ts'] }])
  // The phase done, the counts and the files are gone.
  await turn($, w, READY, 'answer', () => builds(w, DONE_TOO(3, PLAN_TEXT)))
  expect([w.clears, record(w).cuts, record(w).cutFiles, prompts(w).at(-1)]).toEqual([4, undefined, undefined, `${NEXT_PROMPT}\n${OWNERS}`])
})

test('cut: at a phase\'s end and past the budget too, a run\'s session hears that a hand-off is no stop', async ($, on) => {
  const w = await cutRun($, on)
  w.tokens = 71_000
  await mainStep($)
  expect(w.said().at(-1)).toBe(`${remindOwn('71k', '70k')} ${GOES_ON}`)
  w.tokens = 30_000
  await mainStep($)
  setSizes(w, { '/repo': [{ plan: D1, phases: { 1: { tokens: 30_000, done: true } } }] })
  w.tokens = 60_000
  const called = await edits($, w, D1, DONE_TOO(3, PLAN_TEXT))
  expect((called.context ?? []).filter((one: string) => one.startsWith('dforge: the context is at'))).toEqual([`${tooBig('60k', '30k', '70k')} ${GOES_ON}`])
})

test('cut: the third one inside the same phase stops the run, and Go on tells whose the files are', async ($, on) => {
  const w = await cutRun($, on)
  for (const n of [1, 2]) {
    await cutTurn($, w, () => void commits(w))
    expect([w.clears, record(w).cuts]).toEqual([n + 1, { phase: 3, n }])
  }
  await cutTurn($, w, async () => {
    commits(w)
    await edits($, w, 'src/b.ts', 'mine')
    w.status = uncommitted('src/b.ts', 'src/c.ts')
  })
  expect([w.clears, record(w).state, record(w).kind, record(w).why, record(w).phase, record(w).head]).toEqual([3, 'stopped', 'progress', 'cuts', 3, (w.detect as any).revision])
  expect(w.line).toBe('dforge auto run stopped: phase 3 filled three sessions · go on with /dforge:cockpit run')
  expect(record(w).cutFiles).toEqual({ phase: 3, ours: ['src/b.ts'], unknown: ['src/c.ts'] })
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect([w.clears, record(w).state, record(w).cuts]).toEqual([4, 'running', undefined])
  expect(prompts(w).at(-1)).toContain(NOT_KNOWN('src/c.ts'))
})

test('cut: two in a row that brought neither a commit nor a file stop the run; a file a command wrote is one', async ($, on) => {
  const w = await cutRun($, on, { files: { [D1]: PLAN_TEXT } })
  await cutTurn($, w)
  expect([w.clears, record(w).idle]).toEqual([2, 1])
  // Nothing wrote it with a tool: the disk says so.
  await cutTurn($, w, () => {
    w.status = uncommitted('src/made.ts')
    put(w, 'src/made.ts', 'x', w.clock.now() + 1)
  })
  expect([w.clears, record(w).idle, record(w).cutFiles.unknown]).toEqual([3, undefined, ['src/made.ts']])
  const other = PLAN_TEXT.replace('Download button', 'Download button (building from a1b2c3d)')
  await cutTurn($, w, undefined, other)
  expect([w.clears, record(w).idle]).toEqual([4, 1])
  await cutTurn($, w, undefined, other)
  expect([w.clears, record(w).state, record(w).why]).toEqual([4, 'stopped', 'idle'])
  expect(w.line).toBe('dforge auto run stopped: two sessions in a row stopped inside a phase and wrote nothing · go on with /dforge:cockpit run')
})

test('cut: in Verify it says so and counts as one of its three; at a phase\'s end after all it is a plain hand-off', async ($, on) => {
  const w = await cutRun($, on)
  await cutTurn($, w, () => void commits(w), PLAN_TEXT)
  expect([w.clears, record(w).phasesDone, record(w).cuts, record(w).cutFiles, prompts(w).at(-1)]).toEqual([2, 2, undefined, undefined, NEXT_PROMPT])
  await turn($, w, READY, 'answer', () => builds(w, BUILT(PLAN_TEXT)))
  expect(record(w).after).toBe(undefined)
  for (const after of [1, 2]) {
    await cutTurn($, w, () => void commits(w), BUILT(PLAN_TEXT))
    expect([record(w).state, record(w).after]).toEqual(['running', after])
  }
  expect(prompts(w).at(-1)).toBe(`${NEXT_PROMPT}\n${STARTS_INSIDE('Verify')} Beside the plan's own files it left no uncommitted file that is surely its own.`)
  await cutTurn($, w, () => void commits(w), BUILT(PLAN_TEXT))
  expect([record(w).state, record(w).why]).toEqual(['stopped', 'verify'])
})

test('cut: a lacking note is told of there too, and the mended one goes on inside the phase', async ($, on) => {
  const w = await cutRun($, on)
  await cutTurn($, w, async () => {
    await edits($, w, 'src/b.ts', 'mine')
    w.status = { unknown: 'later' }
  })
  expect([w.clears, record(w).cutFiles]).toEqual([2, { phase: 3, ours: [], unknown: [] }])
  await says($, w, 'busy')
  w.tokens = 91_000
  await mainStep($)
  await edits($, w, 'src/b.ts', 'mine')
  w.status = uncommitted('src/b.ts')
  writesWhole(w, text => text.replace('`src/b.ts`', 'one file'))
  await turnEnd($, { ...TURN, answer: READY })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([w.clears, prompts(w).at(-1), record(w).cuts]).toEqual([2, MEND(NAMES_FILE('src/b.ts')), { phase: 3, n: 1 }])
  await turn($, w, READY, 'answer', () => writesWhole(w))
  expect([w.clears, record(w).cuts]).toEqual([3, { phase: 3, n: 2 }])
  expect(prompts(w).at(-1)).toContain("Its uncommitted files, beside the plan's own: src/b.ts.")
})

test('cut: what a stopped session of the run left is the run\'s too, once the one after Go on is cut', async ($, on) => {
  const w = await cutRun($, on)
  await turn($, w, 'Auto run stopped: Phase 3 needs the key.', 'answer', () => {
    w.status = uncommitted('src/b.ts')
  })
  expect([record(w).state, record(w).leftFiles]).toEqual(['stopped', ['src/b.ts']])
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  expect(record(w).state).toBe('running')
  await cutTurn($, w, () => {
    w.status = uncommitted('src/b.ts', 'src/c.ts')
  })
  expect(record(w).cutFiles).toEqual({ phase: 3, ours: ['src/b.ts'], unknown: ['src/c.ts'] })
})
for (const [name, plan, given, isTold] of [
  ['with no branch and nothing built is told to make it first', UNPLACED, {}, true],
  ['that has its branch is not', UNPLACED.replace('**Approved:** 2026-12-10', '**Approved:** 2026-12-10\n**Branch:** feat/export-csv'), {}, false],
  ['with phases done and no line, an old build, is not', PLAN_TEXT, {}, false],
] as [string, string, Given, boolean][]) {
  test(`the auto run: a plan ${name} (Verify, FE4)`, async ($, on) => {
    const w = await started($, on, { files: { [D1]: plan }, ...given })
    expect([w.prompts.length, prompts(w)[0]!.startsWith(START_PROMPT), prompts(w)[0]!.includes(MAKE_BRANCH())]).toEqual([1, true, isTold])
  })
}
