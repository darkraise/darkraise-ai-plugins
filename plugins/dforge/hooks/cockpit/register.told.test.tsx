// What a session and its owner are told (plan 2026-12-22-2351-runs-and-sessions, Phase 2): of who else is at work here, of a run's rules and its start, and of what runs on.
import { expect, test } from 'claude-code/testing'
import { claimName, claimText } from './claims.mjs'
import type { World } from './register.fixture'
import {
  CLAIMS, D1, GREEN, HALF_BUILT, HOME, LANDS, LONG, MIDWAY, MINUTE, NOTE, NOTE_AT, NOW, NOTE_TEXT, ON, PLACES, PLAN_TEXT, READS, READY, REPORT, ROW, RUN, SETTLE, SHELL, START, TO_BUILD, TURN, UNMARKED, WHERE, WORKTREE, actsOf, answered, builds, cardText, changes, closedSession,
  closes, compacts, cutRun, cutTurn, described, edits, expectState, fullAt, headline, judges, landsHere, mainStep, makesWorktree, paneOf, passes, picks, picksWhere, pressKey, prompts, put, record, recordAt, runSession, runsFileOf, says, sessionStart, setOptions, setRuns, stands, started, startedThere, starts,
  stopsWith, turn, turnEnd, usesSkill, shellText, waitsFor, wakeUps, wakeWords, withChoices, withRun, world, claims, ownerWrites, owners, resumable, resumes, HOUR, always, IN_WORKTREE, buttonsOf, rowText, CLEAN,
} from './register.fixture'

test("prompts: each session of a run is told where the skills of this version are, by their whole path (B3.24)", async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => builds(w))
  expect(w.prompts.length).toBe(2)
  for (const { text } of w.prompts) expect(text.split('\n')[0]).toMatch(/ The skills' files are in `(?:[A-Za-z]:)?\/(?:[^\\`]*\/)?skills`: read no other version's\.$/)
})

/** What went in beside a prompt of the owner's, for the model alone. */
const beside = async ($: any, text: string, kind = 'composer'): Promise<readonly string[]> => ((await $.prompt.submit({ text, origin: { kind } } as any)) as any).context ?? []

test("compaction: a run's session hears again its rules, the approvals left, whose files are whose and how it ends (B3.46)", async ($, on) => {
  const w = await started($, on, { files: { [D1]: TO_BUILD }, status: { changes: [{ path: 'src/a.ts', state: 'modified' }], unpublished: 0 } })
  await says($, w, 'busy')
  await mainStep($)
  await compacts($, 'auto')
  const [read, first, approved, owners, ends] = w.said().at(-1)!.split('\n')
  expect(read).toBe(`dforge: this conversation was compacted. Before you go on, read again what it was on: the plan ${D1}.`)
  const rows = w.prompts[0]!.text.split('\n')
  expect(first).toBe(rows[0]!.replace(/^.*?"In an auto run"\)\./, `This is an auto run of ${D1}, and nobody is at the prompt: ask nothing.`))
  expect([rows.includes(approved!), rows.includes(owners!)]).toEqual([true, true])
  expect([approved, owners, ends].map(row => row!.slice(0, 36))).toEqual(["Approved in the plan's Approvals and", 'These files have uncommitted changes', "Your last message ends with the note"])
  // A run that you stopped is none any more, and its session hears what every other does.
  await answered($, 'stop')
  await compacts($, 'auto')
  expect(w.said().at(-1)).toBe(read)
})

test('compaction: one that the owner asks for while the run waits for them leaves it waiting, and does not say that nobody is there (B3.46, B3.74)', async ($, on) => {
  const w = await started($, on)
  await ownerWrites($, 'how far are you?')
  await turn($, w, 'Phase 1 is half done. The auto run waits until you write "go on".')
  // The host says busy while it compacts, and no turn begins.
  await says($, w, 'busy')
  await compacts($)
  await says($, w, 'idle')
  expect(w.said().at(-1)!.split('\n')[1]).toMatch(new RegExp(`^This is an auto run of ${D1}\\. No session of a run pushes`))
  await passes(w, 5 * MINUTE)
  expect([record(w).state, record(w).waitingFor, w.notices]).toEqual(['waiting', 'you', []])
  // With the turn of their word it is on again.
  await ownerWrites($)
  await says($, w, 'busy')
  await mainStep($)
  await w.clock.advance(0)
  expect([record(w).state, w.line]).toEqual(['running', 'dforge auto run · session 1 of 3'])
  await turn($, w, READY, 'answer', () => builds(w))
  expect([record(w).state, w.clears]).toEqual(['running', 2])
})

const WAITS_FOR_YOU = 'dforge: the owner writes during the auto run: answer them. If your turn ends with the answer, say in it that the auto run waits until they write "go on".'
test('the owner writes in a run: its session is told to say that the run waits for them (B3.74)', async ($, on) => {
  const w = await started($, on)
  await says($, w, 'busy')
  await mainStep($)
  expect(await beside($, 'how far are you?', 'bridge')).toEqual([WAITS_FOR_YOU])
  await turnEnd($, { ...TURN, answer: 'Phase 1 is half done. The auto run waits until you write "go on".' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect(record(w).state).toBe('waiting')
  expect(await beside($, 'and phase 2?')).toEqual([WAITS_FOR_YOU])
  // Nothing of it stands in the transcript, and the word that the run waits for brings nothing.
  expect(await beside($, 'go on')).toEqual([])
  expect([w.said(), w.logs]).toEqual([[], []])
})

test('the owner writes with no run on, or in one that they stopped: nothing goes in beside it (B3.74)', async ($, on) => {
  const w = await runSession($, on)
  expect(await beside($, 'how far are you?')).toEqual([])
  await answered($, `run ${D1}`)
  await turn($, w, 'The cockpit starts it.')
  await answered($, 'stop')
  expect(await beside($, 'how far are you?')).toEqual([])
})

test('worktrees: a judge of the main checkout holds no file of a worktree inside it (A3.201)', async ($, on) => {
  const w = await closedSession($, on)
  await judges($, w)
  await passes(w, 1000)
  expect([await changes($, `${WORKTREE}/src/a.ts`), await changes($, '/repo/src/a.ts')]).toEqual([undefined, READS])
})

test("worktrees: what a run's session wrote in a worktree inside the main checkout is none of the files it left there (A3.201)", async ($, on) => {
  const w = await cutRun($, on)
  await cutTurn($, w, async () => {
    await edits($, w, 'src/b.ts', 'mine')
    put(w, '.claude/worktrees/export-csv/.git', 'gitdir: /repo/.git/worktrees/export-csv')
    await edits($, w, '.claude/worktrees/export-csv/src/a.ts', 'theirs')
    w.status = { changes: [{ path: 'src/b.ts', state: 'modified' }, { path: '.claude/worktrees/export-csv/', state: 'untracked' }], unpublished: 0 }
  })
  expect(record(w).cutFiles).toEqual({ phase: 3, ours: ['src/b.ts'], unknown: ['.claude/worktrees/export-csv/'] })
})

// ---- Who else is at work here (D5) ----

/** What the owner reads and what goes in beside their prompt. */
const hears = async ($: any, w: World, text: string, kind = 'composer') => {
  const before = w.logs.length
  const context = await beside($, text, kind)
  return [w.logs.slice(before), context]
}
const ASKS_FIRST = (who: string) => [[`${who}: this one asks you before it changes a file.`], [`dforge: ${who}. Say so and ask the owner before you change a file.`]]
const NOTHING = [[], []]
/** The run of the plan at D1 as another session keeps it. */
const theirRun = (w: World, over: Record<string, unknown> = {}) => setRuns(w, { '/repo': { ...RUN, owner: 'other', sessions: [{ id: 'other' }], stampedAt: w.clock.now(), ...over } })
const IS_ON = 'an auto run of this plan is on in another session'
const WAITS_ON = 'an auto run of this plan waits for a usage limit in another session, and goes on by itself'
const WAITS_NO_MORE = 'an auto run of this plan waited for a usage limit in another session, and goes on by itself no more'
/** That run as it waits for the reset of its limit, an hour away. */
const theirWait = (w: World) => theirRun(w, { state: 'stopped', kind: 'limit', limit: 'five_hour', auto: true, waitsIn: 'other', stoppedAt: w.clock.now(), resetsAt: w.clock.now() + HOUR })

test('another session: its run of the plan that the owner goes on with is told, live, waiting for them or for its limit (B3.49)', async ($, on) => {
  const w = await closedSession($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT } })
  const goesOn = `Continue from /repo/${NOTE}: phase 3, streaming writer.`
  expect(await hears($, w, goesOn)).toEqual(NOTHING)
  theirRun(w)
  expect(await hears($, w, goesOn)).toEqual(ASKS_FIRST(IS_ON))
  theirRun(w, { state: 'waiting' })
  expect(await hears($, w, `Continue ${D1}`, 'bridge')).toEqual(ASKS_FIRST(IS_ON))
  expect(await actsOf(w)).toHaveProperty('secondBuild')
  // Its context is full: it goes on in a fresh session at once.
  theirRun(w, { state: 'stopped', kind: 'context', auto: true })
  expect(await hears($, w, `Continue ${D1}`)).toEqual(ASKS_FIRST(IS_ON))
  theirWait(w)
  expect(await hears($, w, `Build ${D1}`)).toEqual(ASKS_FIRST(WAITS_NO_MORE))
  // From here on that stop is the owner's, as after words typed in its own session: at the reset it would build beside this one.
  const { auto, waitsIn, takenUp, ...left } = record(w)
  expect([left.state, left.kind, auto, waitsIn, takenUp]).toEqual(['stopped', 'limit', undefined, undefined, undefined])
  expect(left.did.at(-1)).toMatchObject({ act: 'refused', why: 'you went on with it in another session.' })
  expect(await hears($, w, `Build ${D1}`)).toEqual(NOTHING)
  // By its name alone too, as the card and the start's line give it.
  theirWait(w)
  expect(await hears($, w, 'Continue 2026-12-10-export-csv')).toEqual(ASKS_FIRST(WAITS_NO_MORE))
  // Nothing of it is a row of the transcript.
  expect(w.said()).toEqual([])
})

for (const [what, text, holds] of [
  ['beside a prompt that only plans', `Plan ${D1} part 2 with dforge:planning.`, () => undefined],
  ['where the disk does not let it be ended', `Continue ${D1}`, (w: World) => void (w.failProject = always)],
  ['in a session of an older dforge', `Continue ${D1}`, (w: World) => {
    w.stored.runs = { '/repo': { ...record(w), leftFiles: [] } }
    setRuns(w, {})
  }],
] as [string, string, (w: World) => void][])
  test(`another session: a wait that goes on by itself all the same, ${what}, is told as one (B3.49)`, async ($, on) => {
    const w = await closedSession($, on, { files: { [D1]: PLAN_TEXT } })
    theirWait(w)
    holds(w)
    const heard = hears($, w, text)
    await w.clock.advance(5000)
    expect(await heard).toEqual(ASKS_FIRST(WAITS_ON))
    // Told so, it stays so: nothing ends it behind the words once the disk is back.
    await w.clock.advance(1000)
    w.failProject = null as any
    await w.clock.advance(20_000)
    expect(((w.stored.runs as any)?.['/repo'] ?? record(w)).auto).toBe(true)
  })

test('another session: no word of a run that has stopped, or ended, or is of another plan, and none for any other prompt (B3.49)', async ($, on) => {
  const w = await closedSession($, on, { files: { [D1]: PLAN_TEXT } })
  for (const over of [{ state: 'stopped', kind: 'user' }, { state: 'finished' }, { plan: 'docs/dforge/plans/2026-12-01-other.md' }]) {
    theirRun(w, over)
    expect([over, await hears($, w, `Continue ${D1}`)]).toEqual([over, NOTHING])
  }
  theirRun(w)
  for (const text of ['how far is the export?', `Look at ${D1}`, 'go on']) expect([text, await hears($, w, text)]).toEqual([text, NOTHING])
})

const BUSY = { cwd: '/repo', sessionId: 'bbbb2222-0000', kind: 'interactive', status: 'busy' }
const AT_WORK = 'session bbbb2222 works in this checkout, and phase 3 is marked as being built'
test('another session: one that is busy here is named while a phase is marked as being built (B3.50, D3.37, A3.13)', async ($, on) => {
  const w = await closedSession($, on, { files: { [D1]: HALF_BUILT, [NOTE]: NOTE_TEXT }, agentsList: [{ ...BUSY, sessionId: 'aaaa1111-0000', status: 'idle' }, BUSY] })
  expect(await hears($, w, `Continue from /repo/${NOTE}: phase 3, streaming writer.`)).toEqual(ASKS_FIRST(AT_WORK))
  // Named for the phase and not for the handoff: a press in a third session hears of this one by its claim alone.
  await w.clock.advance(0)
  expect(claims(w)).toEqual(['s1'])
})
test('another session: one that stands at a dialog in its hidden window holds the phase too (D3.37)', async ($, on) => {
  const w = await closedSession($, on, { files: { [D1]: HALF_BUILT }, agentsList: [{ ...BUSY, status: 'waiting', waitingFor: 'permission prompt' }] })
  expect(await hears($, w, `Continue ${D1}`)).toEqual(ASKS_FIRST(AT_WORK))
})
test('another session: Plans says which one builds the marked phase, offers no Resume beside it, and asks for the list of sessions in that case alone (RM-12, P2s)', async ($, on) => {
  const w = world(on, { status: CLEAN, files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT }, startedAt: NOW })
  let asked = 0
  const lists = (status: string) => (w.agentsList = Object.assign([], { toJSON: () => ((asked += 1), [{ ...BUSY, id: 'bbbb2222', status }]) }))
  lists('busy')
  w.engine = $
  await sessionStart($, START)
  const pane = await paneOf($)
  await passes(w, MINUTE)
  expect([asked, (await buttonsOf(pane)).includes('Resume')]).toEqual([0, true])
  put(w, D1, HALF_BUILT, NOW - 1)
  await passes(w, 10_000)
  expect((await rowText(pane, 'plans')).slice(1, 3).map(row => row.trim())).toEqual(['⏳ phase 3 is being built', 'session bbbb2222 works in this checkout'])
  expect([asked, (await buttonsOf(pane)).includes('Resume')]).toEqual([1, false])
  // It has ended its turn: what it left is told, and gone on with here.
  lists('idle')
  await passes(w, MINUTE)
  expect([(await rowText(pane, 'plans'))[1]!.trim(), (await buttonsOf(pane)).includes('Resume')]).toEqual(['🔔 phase 3 was left half built', true])
})
const NOT_HERE: [string, unknown[]][] = [
  ['nobody', []],
  ['this session alone', [{ ...BUSY, sessionId: 's1' }]],
  ['an idle one', [{ ...BUSY, status: 'idle' }]],
  ['one in another folder', [{ ...BUSY, cwd: '/other' }]],
  ['one in a worktree of this checkout', [{ ...BUSY, cwd: WORKTREE }]],
]
for (const [who, agentsList] of NOT_HERE) {
  test(`another session: ${who} is no reason to ask (B3.50)`, async ($, on) => {
    const w = await closedSession($, on, { files: { [D1]: HALF_BUILT }, agentsList })
    expect(await hears($, w, `Continue ${D1}`)).toEqual(NOTHING)
  })
}

test('another session: with no phase marked, or the one that this session builds itself, nobody is asked for (B3.50)', async ($, on) => {
  const w = await closedSession($, on, { files: { [D1]: PLAN_TEXT }, agentsList: [BUSY] })
  expect(await hears($, w, `Continue ${D1}`)).toEqual(NOTHING)
  await edits($, w, D1, HALF_BUILT)
  expect(await hears($, w, `Continue ${D1}`)).toEqual(NOTHING)
  expect(w.procs.filter(one => one.argv[0] === 'claude')).toEqual([])
})

test('another session: sessions that cannot be listed are said as well, and this one asks first (R15)', async ($, on) => {
  const w = await closedSession($, on, { files: { [D1]: HALF_BUILT }, agentsList: 'no list' as any })
  expect(await hears($, w, `Continue ${D1}`)).toEqual(ASKS_FIRST('phase 3 is marked as being built, and whether another session works here could not be seen'))
})

test('another session: a list that is long in coming holds what the owner typed for five seconds at most, and this one asks first (B3.50, H3.200)', async ($, on) => {
  const w = await closedSession($, on, { files: { [D1]: HALF_BUILT }, agentsList: [BUSY] })
  // The line of a start with the pane closed is over by then.
  await w.clock.advance(SETTLE)
  w.logs.length = 0
  w.holdProc = argv => (argv[1] === 'agents' ? w.clock.sleep(15_000) : undefined)
  const heard = hears($, w, `Continue ${D1}`)
  await w.clock.advance(5000)
  expect(await heard).toEqual(ASKS_FIRST('phase 3 is marked as being built, and whether another session works here could not be seen'))
})

test('another session: a handoff that its owner goes on with by its line is claimed as by a press, so that one elsewhere is told who took it (A3.13)', async ($, on) => {
  const w = await resumable($, on)
  for (const text of ['What stands in this checkout?', `Continue ${D1}`, ROW.replace('/repo/', '/other/')]) await ownerWrites($, text)
  expect(claims(w)).toEqual([])
  await ownerWrites($, ROW)
  await w.clock.advance(0)
  expect(claims(w)).toEqual(['s1'])
  // Its own claim asks this session nothing.
  await turn($, w, 'Not yet.')
  await resumes($, w)
  expect([w.clears, w.logs.filter(line => line.startsWith('not resumed'))]).toEqual([1, []])
})

const TOOK = 'session bbbb2222 took this handoff'
for (const [what, agentsList, said] of [
  ['and is at work here, before it has marked a phase, is told of', [BUSY], ASKS_FIRST(`${TOOK} and works in this checkout`)],
  ['and is idle by now is no reason to ask', [{ ...BUSY, status: 'idle' }], NOTHING],
  ['and was closed is none, though another one is at work here', [{ ...BUSY, sessionId: 'cccc3333-0000' }], NOTHING],
  ['with a list that cannot be read is said as well', 'no list', ASKS_FIRST(`${TOOK}, and whether another session works here could not be seen`)],
] as [string, any, unknown[]][])
  test(`another session: one that took the handoff ${what} (A3.13)`, async ($, on) => {
    const claim = { text: claimText(BUSY.sessionId, NOW), mtimeMs: NOW }
    const w = await closedSession($, on, { files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [`${CLAIMS}/${claimName(`/repo/${NOTE}`, NOTE_TEXT)}`]: claim }, agentsList })
    expect(await hears($, w, ROW)).toEqual(said)
    // One that was just named for it keeps it: a press elsewhere is told of that one, and so is the next line here. Else it is this session's.
    await w.clock.advance(0)
    expect(claims(w)).toEqual([said === NOTHING ? 's1' : BUSY.sessionId])
    expect(await hears($, w, `Continue ${D1}`)).toEqual(said)
  })

test('another session: a handoff that this session took itself is no reason to ask, though the others cannot be listed (A3.13)', async ($, on) => {
  const w = await resumable($, on, { agentsList: 'no list' as any })
  expect(await hears($, w, ROW)).toEqual(NOTHING)
  await w.clock.advance(0)
  expect(claims(w)).toEqual(['s1'])
  expect(await hears($, w, `Continue ${D1}`)).toEqual(NOTHING)
})

test("another session: a run's record that cannot be read counts as a run that may be on (R3)", async ($, on) => {
  const w = await closedSession($, on, { files: { [D1]: PLAN_TEXT } })
  theirRun(w)
  w.failRead.add(runsFileOf())
  const heard = hears($, w, `Continue ${D1}`)
  await w.clock.advance(2000)
  const [logs, context] = await heard
  expect([[logs!.at(-1)], context]).toEqual(ASKS_FIRST('an auto run may be on here, for its record could not be read'))
})

test("another session: a run's own sessions hear of no other, inside a phase and from their owner too (R1)", async ($, on) => {
  const w = await cutRun($, on, { agentsList: [BUSY] })
  await cutTurn($, w, () => void put(w, D1, HALF_BUILT, w.clock.now() + 1))
  expect([w.clears, record(w).state]).toEqual([2, 'running'])
  expect(await hears($, w, `Continue ${D1}`)).toEqual([[], [WAITS_FOR_YOU]])
  // As the cockpit sends it, in a run and at a press.
  expect(await beside($, `Continue ${D1}`, 'plugin')).toEqual([])
  expect([w.logs, w.said().filter(text => text.includes('another session')), w.procs.filter(one => one.argv[0] === 'claude')]).toEqual([[], [], []])
})

// ---- What another program's list holds (D8a) ----

test("limits: one odd entry among the host's usage limits costs only itself, and the run goes on (G3.200)", async ($, on) => {
  const w = await started($, on)
  w.limits = [null as any, 'soon' as any, ...w.limits]
  await turn($, w, READY, 'answer', () => builds(w))
  expect([record(w).state, w.clears]).toEqual(['running', 2])
})

// ---- What runs on is not waited for (D8) ----

const SERVES = described('b1', 'Start the dev server', 'npm run dev')
/** A main turn that starts the server, or finds it running, and ends in `answer`; what held its end. */
async function serves($: any, w: World, answer: string, isStart = true): Promise<string | undefined> {
  await says($, w, 'busy')
  await mainStep($)
  if (isStart) await starts($, w, SERVES)
  const held = await stopsWith($, [SERVES], answer)
  await turnEnd($, { ...TURN, answer })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  return held
}

test('Stays: a server named at the end of an ordinary turn is watched, not waited for: no wake-up, and Merge goes (G3.71)', LONG, async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: GREEN }, { ttl: '1h' })
  expect(await serves($, w, 'The page is up at http://localhost:5173.\n\nStays: b1 — the dev server')).toBe(undefined)
  expect([await headline(pane, 'shells'), await shellText(pane), w.logs]).toEqual(['only watching', ['👀 Start the dev server'], []])
  await passes(w, 4 * 60 * MINUTE)
  expect([wakeUps(w), w.killed]).toEqual([[], []])
  await pressKey(pane, w, 'land-merge')
  expect(closes(w).length).toBe(1)
})

test('Stays: one that no line named costs one wake-up, which tells of the line, and no second (G3.71)', LONG, async ($, on) => {
  const w = await waitsFor($, on, {}, [SERVES])
  await passes(w, 5 * MINUTE)
  expect(wakeUps(w)).toEqual([wakeWords(5, '1 shell')])
  expect(wakeUps(w)[0]).toContain('`Stays: <id> — <why>`')
  await serves($, w, 'The dev server runs.\n\nStays: b1 — the dev server', false)
  await passes(w, 30 * MINUTE)
  expect(wakeUps(w).length).toBe(1)
})

test("Stays: in a run's own turn the command is waited for all the same, till the hand-off (R8)", LONG, async ($, on) => {
  const w = await started($, on)
  await serves($, w, 'The gate runs; its end wakes me.\n\nStays: b1 — the gate')
  expect(w.line).toContain('waits for 1 shell')
  await passes(w, 45 * MINUTE)
  expect([record(w).state, prompts(w).length, w.clears]).toEqual(['running', 1, 1])
})

test('wake-up: none while words stand in the prompt box, and one a minute after it is empty (B3.109)', async ($, on) => {
  const w = await waitsFor($, on)
  w.draft = 'a long answer, half typed'
  await passes(w, 8 * MINUTE)
  expect(wakeUps(w)).toEqual([])
  w.draft = ''
  await passes(w, MINUTE)
  expect(wakeUps(w)).toEqual([wakeWords(9, '1 shell')])
})

// ---- Whose the files are that stand uncommitted as a run begins (D6) ----

const LOCK = 'package-lock.json'
const SET_UP = `Uncommitted as the run began in this new worktree: ${LOCK}. What its set-up wrote (an install, a generator) is the build's: a phase may change it, and commits it then. Any other is the owner's: list it in the plan's Log and leave it alone.`
const THE_OWNERS = owners(LOCK)
const IN_BACKGROUND = { env: { HOME, CLAUDE_CONFIG_DIR: '', CLAUDE_JOB_DIR: 'C:\\jobs\\1' } }

for (const [where, given, isMoved, text, row] of [
  ["one that the cockpit moved this session into: its set-up's, or the owner's", {}, true, UNMARKED, SET_UP],
  ['one that it started this background session in: the same', IN_BACKGROUND, false, UNMARKED, SET_UP],
  ["one that the owner opened by hand: the owner's", {}, false, UNMARKED, THE_OWNERS],
  ["one where a phase of the plan is done: the owner's", IN_BACKGROUND, false, PLAN_TEXT, THE_OWNERS],
] as [string, object, boolean, string, string][])
  test(`new worktree: what is uncommitted as a run begins in ${where} (D3.06)`, async ($, on) => {
    const w = await runSession($, on, { status: { changes: [{ path: LOCK, state: 'modified' }], unpublished: 0 }, ...given })
    if (isMoved) await picks($, w, 'New worktree', {}, 'Where', WHERE, PLACES)
    makesWorktree(w, text)
    expect((await stopsWith($, [], 'Made.')) !== undefined).toBe(isMoved)
    stands(w, WORKTREE)
    await picks($, w, 'Auto run')
    await turn($, w, 'The cockpit starts it.')
    expect(prompts(w)[0]!.split('\n').slice(1).filter((one: string) => one.includes(LOCK))).toEqual([row])
    // Guarded as the owner's are, whichever it is: a note need not name it, and a stop with nothing else left is clean.
    expect(recordAt(w, WORKTREE).ownerFiles).toEqual([LOCK])
  })

// ---- What the owner hears of a run (D7) ----

const STARTS = 'this run lands by a merge and may take 2 approved steps: "rm -rf data/exports/2024"; "mcp__pay__charge", 2 times. It builds on Opus 5.5 at high effort; 41% of the 7-day limit is used. Leave this checkout alone while it builds.'
const TERMS = { files: { [D1]: TO_BUILD }, model: 'claude-opus-5-5[1m]', settings: { effortLevel: 'high' }, limits: [{ kind: 'five_hour', percentUsed: 12 }, { kind: 'seven_day', percentUsed: 41.4 }] }

test('start: its first session says once how a run lands, which steps it may take, on what it builds and what the week has left (F3.32, F3.33, F3.44)', async ($, on) => {
  const w = await started($, on, TERMS)
  expect([w.terms, w.logs]).toEqual([[STARTS], []])
  await turn($, w, READY, 'answer', () => builds(w))
  expect([prompts(w).length, w.terms, w.logs]).toEqual([2, [STARTS], []])
})

test('start: a run named in the first prompt of a session, with no turn before it, says the same (F3.32)', async ($, on) => {
  const w = await runSession($, on, TERMS)
  await answered($, `run ${D1}`)
  await w.clock.advance(SETTLE)
  expect([prompts(w).length, w.terms]).toEqual([1, [STARTS]])
})

test('start: one that was stopped while the conversation was cleared says nothing of the kind (F3.32)', async ($, on) => {
  const w = await runSession($, on, TERMS)
  w.onClear = () => answered($, 'stop')
  await answered($, `run ${D1}`)
  await w.clock.advance(SETTLE)
  expect([w.clears, record(w).state, prompts(w), w.terms]).toEqual([1, 'stopped', [], []])
})

test('a notice is headed with the plan and the folder it speaks of: two runs in two worktrees are told apart (G3.65)', async ($, on) => {
  const w = await startedThere($, on)
  await turn($, w, 'Auto run stopped: the export needs a key')
  expect([w.notices, w.heads]).toEqual([['dforge auto run stopped: the export needs a key · go on with /dforge:cockpit run'], ['dforge · Export orders to CSV · export-csv']])
})

test('a notice is headed with 60 characters of the title at most (G3.65)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: UNMARKED.replace('# Export orders to CSV', `# ${'Export orders '.repeat(9)}`) } })
  await turn($, w, 'Auto run stopped: the export needs a key')
  expect(w.heads).toEqual([`dforge · ${'Export orders '.repeat(9).slice(0, 59)}… · repo`])
})

// ---- What a stopped run did by itself, on its card (D7) ----

const deed = (act: string, minutesAgo: number, over = {}) => ({ at: NOW - minutesAgo * MINUTE, act, ...over })
for (const [key, what, over] of [
  ['R5f', 'stopped, with what it did by itself before', { kind: 'note', reason: 'the next step', did: [deed('retry', 130), deed('retry', 125), deed('retry', 110), deed('mend', 4), deed('stop', 2, { kind: 'note', why: 'the next step' })] }],
  ['R5g', 'stopped, its Go on by itself refused', { kind: 'limit', limit: 'five_hour', resetsAt: NOW - 180 * MINUTE, did: [deed('stop', 300, { kind: 'limit' }), deed('refused', 180, { why: "the plan's text changed while it waited (you, or another session). Go on with /dforge:cockpit run, or press a in the cockpit." })] }],
] as [string, string, Record<string, unknown>][])
  test(`${key}: ${what} (B3.77, R4)`, async ($, on) => {
    await withRun($, on, { state: 'stopped', ...over }, { files: { ...MIDWAY, [D1]: withChoices(PLAN_TEXT, 1) } })
    await expectState($, 'terminal', key)
  })

test('stopped: the card says why a run did not go on by itself at the reset, until its owner went on with it (R4)', async ($, on) => {
  const w = await started($, on)
  fullAt(w, 'five_hour', 4 * MINUTE)
  await turn($, w, '', 'error', () => builds(w))
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  expect(await cardText(pane, 'plans')).toContain('waits for the 5-hour limit')
  await passes(w, MINUTE)
  put(w, D1, `${PLAN_TEXT}- 2026-12-15 · phase 3 · taken up after a break\n`, w.clock.now())
  await passes(w, 5 * MINUTE)
  expect(await cardText(pane, 'plans')).toContain("did not go on by itself, 1m ago: the plan's text changed while it waited (you, or another session)")
  w.limits = []
  await pane.press({ key: 'run-ask' })
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  await turn($, w, 'Auto run stopped: the export needs a key')
  expect([record(w).state, (await cardText(pane, 'plans')).includes('did not go on')]).toEqual(['stopped', false])
})

// ---- What waits here, with the pane closed (D7) ----

const OTHER_NOTE = 'docs/dforge/work/2026-12-14-0900-nursery/handoff.md'
/** What a session says in its first two minutes that starts with the pane set to stay closed. */
async function wakesTo($: any, on: any, given: object, { open = 'never', start = START, act = (_: World): unknown => undefined } = {}) {
  const w = world(on, given)
  setOptions(w, { openAtStart: open as any })
  act(w)
  await sessionStart($, start)
  await passes(w, 2 * MINUTE)
  return w.logs
}

for (const [what, files, line] of [
  ['one handoff', { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT }, '1 handoff waits here · /dforge:cockpit resume'],
  ['two, one with no plan', { [D1]: PLAN_TEXT, [NOTE]: NOTE_TEXT, [OTHER_NOTE]: NOTE_TEXT }, '2 handoffs wait here · /dforge:cockpit resume'],
  ['a phase that a crash left half built', { [D1]: HALF_BUILT }, 'phase 3 of "Export orders to CSV" is marked as being built here · not in another terminal? Say Continue 2026-12-10-export-csv'],
] as [string, Record<string, string>, string][])
  test(`pane closed: a session that starts says once that ${what} waits here (B3.58)`, async ($, on) => {
    expect(await wakesTo($, on, { files })).toEqual([line])
  })

test('pane closed: where the cockpit cannot resume, on the desktop, the line names the pane (B3.58)', async ($, on) => {
  expect(await wakesTo($, on, { files: MIDWAY }, { start: { ...START, surface: 'desktop' } as any })).toEqual(['1 handoff waits here · /dforge:cockpit shows it'])
})

test('pane closed: with a dialog of the host\'s over the start the line comes once that is answered (B3.58)', async ($, on) => {
  const w = world(on, { files: MIDWAY, doing: { status: 'waiting', waitingFor: 'input needed' } })
  setOptions(w, { openAtStart: 'never' })
  await sessionStart($, START)
  await w.clock.advance(2 * MINUTE)
  expect(w.logs).toEqual([])
  w.doing = { status: 'idle' }
  await w.clock.advance(SETTLE)
  expect(w.logs).toEqual(['1 handoff waits here · /dforge:cockpit resume'])
})

for (const [what, files, over] of [
  ['nothing waits', { [D1]: UNMARKED }, {}],
  ['a phase is marked in a plan of another branch', { [D1]: ON('dforge/other', HALF_BUILT) }, {}],
  ['the pane shows it', MIDWAY, { open: 'always' }],
  ['the run of its plan is on in another session', MIDWAY, { act: (w: World) => setRuns(w, { '/repo': { ...RUN, owner: 'else' } }) }],
  ['the session is at work by then', MIDWAY, { act: (w: World) => void (w.doing = { status: 'busy' }) }],
  ['nobody is at the prompt', MIDWAY, { start: { ...START, surface: null, isInteractive: false } }],
] as [string, Record<string, string>, object][])
  test(`pane closed: a session that starts says nothing where ${what} (B3.58)`, async ($, on) => {
    expect(await wakesTo($, on, { files }, over)).toEqual([])
  })

/** A run of the plan at D1 whose session closed or stopped 8 hours ago. */
const deadRun = (over: Record<string, unknown> = {}) => (w: World) => setRuns(w, { '/repo': { ...RUN, owner: 'gone', stampedAt: w.clock.now() - 8 * HOUR, ...over } })
const CLOSED_RUN = 'the auto run of "Export orders to CSV" stopped: its session closed · go on with /dforge:cockpit run'
test('pane closed: a run that stopped is named first, ahead of a handoff that waits and of a phase marked as being built (F3.321)', async ($, on) => {
  expect(await wakesTo($, on, { files: { [D1]: HALF_BUILT, [NOTE]: NOTE_TEXT } }, { act: deadRun() })).toEqual([CLOSED_RUN])
})

for (const [what, over, line] of [
  ['by its owner', { state: 'stopped', kind: 'owner' }, 'the auto run of "Export orders to CSV" stopped by you · go on with /dforge:cockpit run'],
  ['for what it asked for', { state: 'stopped', kind: 'session', reason: 'phase 3 needs the key of the shop' }, 'the auto run of "Export orders to CSV" stopped: phase 3 needs the key of the shop · go on with /dforge:cockpit run'],
  ['for an item that its owner has to decide on', { state: 'stopped', kind: 'stuck', reason: 'phases 5 and 6 need item 1' }, 'the auto run of "Export orders to CSV" stopped: phases 5 and 6 need item 1 · say what you decide on item 1, then go on with /dforge:cockpit run'],
  ['at a limit that nobody waits for any more', { state: 'stopped', kind: 'limit', limit: 'five_hour', auto: true, waitsIn: 'gone', stoppedAt: NOW, resetsAt: NOW + HOUR }, 'the auto run of "Export orders to CSV" stopped: 5-hour limit reached · go on with /dforge:cockpit run'],
] as [string, Record<string, unknown>, string][])
  test(`pane closed: a run that stopped ${what} is named with its way on (F3.321)`, async ($, on) => {
    expect(await wakesTo($, on, { files: MIDWAY }, { act: deadRun(over) })).toEqual([line])
  })

for (const [where, text] of [
  ['on another branch', ON('dforge/other', HALF_BUILT)],
  ['in its worktree', IN_WORKTREE(HALF_BUILT)],
] as [string, string][])
  test(`pane closed: a run that stopped here is not named where its plan is built ${where} by now: its way on would be refused, and what waits here is said (F3.321)`, async ($, on) => {
    expect(await wakesTo($, on, { files: { [D1]: text, [OTHER_NOTE]: NOTE_TEXT } }, { act: deadRun({ state: 'stopped', kind: 'owner' }) })).toEqual(['1 handoff waits here · /dforge:cockpit resume'])
  })

test('pane closed: on the desktop, where no run goes on, the line of a stopped one names the pane (F3.321)', async ($, on) => {
  expect(await wakesTo($, on, { files: MIDWAY }, { act: deadRun(), start: { ...START, surface: 'desktop' } as any })).toEqual(['the auto run of "Export orders to CSV" stopped: its session closed · /dforge:cockpit shows it'])
})

test('pane open: a run that stopped is shown by its card, and no line says it too (F3.321)', async ($, on) => {
  expect(await wakesTo($, on, { files: MIDWAY }, { act: deadRun(), open: 'always' })).toEqual([])
})

test('pane closed: a stopped run whose plan has its report is not named (F3.321)', async ($, on) => {
  expect(await wakesTo($, on, { files: { [D1]: PLAN_TEXT, [REPORT]: GREEN } }, { act: deadRun() })).toEqual(['the auto run of "Export orders to CSV" is over: it has its report.'])
})

// ---- A line to paste starts the session's own profile (D7a) ----

const OWN_PROFILE = { env: { HOME, CLAUDE_CONFIG_DIR: 'C:\\Users\\me\\.claude-work' } }
/** The line that goes to `folder` and starts a session there with `prompt`, for each shell. */
const IN_PROFILE = (folder: string, prompt: string) =>
  [`cd '${folder}' && CLAUDE_CONFIG_DIR='C:/Users/me/.claude-work' command claude '${prompt}'`, `cd '${folder}'; $env:CLAUDE_CONFIG_DIR='C:/Users/me/.claude-work'; claude.exe '${prompt}'`] as const

test('profile: the line to paste for a note of another folder starts the session\'s own (H3.09)', async ($, on) => {
  const w = await closedSession($, on, { ...OWN_PROFILE, files: { [D1]: PLAN_TEXT, [NOTE]: NOTE_AT('D:/work/shop', 'feat/export-csv') } })
  await w.clock.advance(SETTLE)
  const [bash, ps] = IN_PROFILE('D:/work/shop', ROW)
  const why = `it belongs to another folder. Paste this in bash: ${bash} · in PowerShell: ${ps}`
  expect(await answered($, 'resume')).toBe(`Not resumed: ${why}`)
})

test('profile: the line for a move into a worktree that was refused starts the session\'s own (H3.09)', async ($, on) => {
  const w = await runSession($, on, OWN_PROFILE)
  w.enterAnswer = { isError: true, result: 'Not in a git repository' }
  await picksWhere($, w, 'Auto run', 'New worktree')
  makesWorktree(w)
  const lines = IN_PROFILE(WORKTREE, `Ask how ${WORKTREE}/${D1} is built (dforge:planning §5).`)
  expect(await stopsWith($, [], 'Made.')).toContain(`dforge: this session could not move into ${WORKTREE} (Not in a git repository). End your message with these two lines, last, each alone in backticks, bash first, then PowerShell:\n${lines.join('\n')}`)
})

for (const [what, given, isTold] of [
  ['one with a profile of its own', OWN_PROFILE, true],
  ['one with the default profile, whose skills\' lines are right as they stand', {}, false],
] as const)
  test(`profile: a session that loads a skill with lines to paste — ${what} (H3.09)`, async ($, on) => {
    await closedSession($, on, given)
    const lines = IN_PROFILE('<folder>', '<prompt>').join('\n')
    for (const [skill, has] of [['planning', true], ['verifying', true], ['building', false], ['handoff', false]] as const)
      expect([skill, (await usesSkill($, `dforge:${skill}`)).text.includes(lines)]).toEqual([skill, isTold && has])
  })
