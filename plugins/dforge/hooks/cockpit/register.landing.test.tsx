import type { CommandRunInput } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
// The approved mockups as data (docs/dforge/work/2026-12-18-1153-auto-run-start/mockups/mockgen.py writes
// it): every card, header, question and settings row of its states at 56 and 40.
import MOCK from './mockups.fixture.mjs'
import { claimName, claimText, mergeClaimName, mergeClaimWords, mergeTurnWords, closeWhereWords } from './claims.mjs'
import { landingName } from './landing.mjs'
import { PALETTES, paint } from './palette.mjs'
import { BACKGROUND_WHY, NUDGE, PLANNING_LINE } from './run.mjs'
import type { World, Given, Branch } from './register.fixture'
import {
  NOW, FOLDER, PLAN_TEXT, NOTE_TEXT, FINISHED_REPORT, BUILT, UNMARKED, OTHER, D1, REPORT, SECOND, detect, status, START, TURN, sessionStart, turnEnd, run,
  PANE, WIDTHS, merged, words, rowText, headline, label, place, expectCard, opened, start, DAY, passes, spawns, ends, background, leaves, moved, past,
  noted, CSV, mainStep, working, opens, DONE, shell, ownerTypes, READY, record, prompts, SETTLE, runSession, says, turn, builds, picks, started, answered,
  asked, CI, changed, named, RUN, paneOf, WORKTREE, stands, WORK, PIECE, PIECE_PLAN, PIECE_NOTE, STUDIO, ON, HERE, put, buttonsOf, sends, next, changes,
  DEV, starts, stopsWith, heldTurn, reports, edits, uncommitted, commits, without, WT_MAIN, MAIN_COPY, placedAt, MERGE_CLAIM, THEIRS, cardText, claimOf,
  landing, pressKey, BUILT_OTHER, LANDS, HAS_LANDED, PR_OPEN, GAP_REPORT, RED_REPORT, CSV_PIECE, landingAt, landingRecord, putLanding, CLOSE_HERE,
  GO_THERE, READ_AGAIN, landsHere, hasKeptRow, APPROVALS, ASKED_FOR, TO_BUILD, writesPlan, rm, charge, usesOf, NOT_AGAIN, ITEMS, ITEM_FILE, LEFT_OUT,
  HEADED, GREEN, BRING_UP, OWN_CLOSE, PR_CLOSE, closes, told, NOT_LANDED, LANDING_VIEW, branchIs, endsRun, lands, putLanded, LINT_ON_CI, ON_CI_GATE,
  PHONE, reportsThere, claimsIt, UP, ASKS, THERE, DEFERRED, DONE_PLAN, IN_PIECE, IMPORT, SMALL, ROADMAP, IMPORTS, IN_TREE, gitKeeps, KEPT_IMPORT, listRows,
  defers, pickItem, PLAN_THEM, STAND_IN, NOT_ALONE, IN_TREE_PROMPT, setOptions, setRuns, setPicked, LAND, BUILT_IN,
} from './register.fixture'


for (const [name, text, isOpen] of [
  ['to be merged', LANDS('merge'), true],
  ['to be a pull request', LANDS('pull request'), true],
  ['to be kept', LANDS('keep'), false],
  ['with no landing line', LANDS(null), false],
  ["on the owner's own branch", ON(HERE, BUILT(PLAN_TEXT)).replace('**Branch:**', '**Lands by:** merge\n**Branch:**'), false],
] as [string, string, boolean][]) {
  test(`landing: a plan of this checkout with a clean report, ${name}, ${isOpen ? 'stays open with Land it' : 'is closed as before'} (D11)`, async ($, on) => {
    const { pane } = await landsHere($, on, { [D1]: text, [REPORT]: FINISHED_REPORT })
    expect([await buttonsOf(pane), (await rowText(pane, 'plans'))[0]]).toEqual(isOpen ? [['Merge', 'Pull request'], CSV] : [[], 'No plan.'])
  })
}

test('landing: with an ask that is not done the branch is kept and can be landed; with a failed gate it cannot (DF6, DF7, D10)', async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: GAP_REPORT })
  expect(await rowText(pane, 'plans')).toContain('▲ branch kept: ask 2 is not done')
  expect(await buttonsOf(pane)).toEqual(['Merge', 'Pull request'])
  put(w, REPORT, RED_REPORT, NOW + 5)
  await w.clock.advance(READ_AGAIN)
  expect(await rowText(pane, 'plans')).toContain('▲ branch kept: the gate "Lint" failed')
  expect(await buttonsOf(pane)).toEqual([])
})

test('landing: each press for a plan of the main checkout sends its Close, and a landed plan has a row of its own for a day (DF1, DF5, D11)', async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: FINISHED_REPORT })
  putLanding(w)
  await pressKey(pane, w, 'land-merge')
  await pressKey(pane, w, 'land-pr')
  expect(prompts(w)).toEqual([CLOSE_HERE('merge'), CLOSE_HERE('pull request, before the push')])
  put(w, D1, PR_OPEN(LANDS('pull request')), NOW + 5)
  await w.clock.advance(READ_AGAIN)
  expect(await rowText(pane, 'plans')).toContain('⇡ pull request opened, not merged yet')
  expect(await buttonsOf(pane)).toEqual(['It is merged'])
  await pressKey(pane, w, 'land-merged')
  expect(prompts(w).at(-1)).toBe(CLOSE_HERE('pull request, merged'))
  expect(w.clears).toBe(0)
  put(w, D1, HAS_LANDED(LANDS('merge')), NOW + 6)
  await w.clock.advance(2 * READ_AGAIN)
  expect((await rowText(pane, 'plans')).map(row => row.trimEnd())).toEqual(['No plan.', '✓ Export orders to C… · merged into main'])
  expect(landingRecord(w).landing).toEqual({ state: 'landed', by: 'merge', into: 'main', at: expect.any(Number) })
})

test('landing: a press is refused by a live run, a build in hand and another landing, each under the buttons (D8, D11)', async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: FINISHED_REPORT })
  setPicked(w, { '/repo': D1 })
  put(w, SECOND, ON(HERE, BUILT_OTHER), NOW + 5)
  await pressKey(pane, w, 'land-merge')
  expect(await cardText(pane, 'plans')).toContain('× Not landed: this checkout has a build in hand: "Other plan".')
  delete w.files[`/repo/${SECOND}`]
  const theirs = THEIRS(w, 60_000)
  put(w, MERGE_CLAIM, claimText(theirs.session, theirs.at), theirs.at)
  await pressKey(pane, w, 'land-merge')
  expect(await cardText(pane, 'plans')).toContain(`× Not landed: ${mergeClaimWords(theirs)}`)
  delete w.files[MERGE_CLAIM]
  setRuns(w, { '/repo': { ...RUN, plan: SECOND, owner: 'other', stampedAt: w.clock.now() } })
  await pressKey(pane, w, 'land-merge')
  expect(await cardText(pane, 'plans')).toContain('is on. Stop it first.')
  expect([prompts(w), w.clears]).toEqual([[], 0])
})

test("landing: a plan of this checkout keeps its buttons while another branch is out, and the prompt names the plan's (D11)", async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: FINISHED_REPORT }, { detect: detect({ mainRoot: '/repo', branch: 'main' }) })
  expect(await buttonsOf(pane)).toEqual(['Merge', 'Pull request'])
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([`${CLOSE_HERE('merge')}\n${GO_THERE(HERE)}`])
})
test("landing: a kept plan's row stands beside the next one's, on another branch without its folder too, and goes by Dismiss (DF6, D11)", async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: GAP_REPORT })
  putLanding(w)
  await w.clock.advance(READ_AGAIN)
  expect(landingRecord(w).landing).toEqual({ state: 'kept', why: 'ask 2 is not done', at: expect.any(Number) })
  // The next plan's run has begun, on a branch of its own: Git took the first one's folder along.
  delete w.files[`/repo/${D1}`]
  delete w.files[`/repo/${REPORT}`]
  put(w, SECOND, ON('dforge/other', PLAN_TEXT.replace('# Export orders to CSV', '# Other plan')), NOW + 5)
  w.detect = detect({ mainRoot: '/repo', branch: 'dforge/other' })
  setRuns(w, { '/repo': { ...RUN, plan: SECOND, stampedAt: w.clock.now() } })
  await w.clock.advance(READ_AGAIN + SETTLE)
  expect(await hasKeptRow(pane)).toBe(true)
  expect((await buttonsOf(pane)).slice(-3)).toEqual(['Merge', 'Pull request', 'Dismiss'])
  await pressKey(pane, w, `land-merge-${CSV_PIECE}`)
  expect(await cardText(pane, 'plans')).toContain('is on. Stop it first.')
  expect(prompts(w)).toEqual([])
  // With the run over and its plan reported nothing is in the way: the prompt names the branch the plan is on.
  setRuns(w, {})
  put(w, SECOND.replace('.md', '.verify.md'), GAP_REPORT, NOW + 6)
  await w.clock.advance(READ_AGAIN)
  await pressKey(pane, w, `land-pr-${CSV_PIECE}`)
  expect(prompts(w)).toEqual([`${CLOSE_HERE('pull request, before the push')}\n${GO_THERE(HERE)}`])
  await pressKey(pane, w, `run-dismiss-${CSV_PIECE}`)
  expect(await hasKeptRow(pane)).toBe(false)
  expect(landingRecord(w).landing.isDismissed).toBe(true)
})

test("landing: a press on another plan's row says so in that row alone, and a press on any other meanwhile does nothing (plan 2026-12-22-2352-removing-pressing-showing, D3, G3.46)", async ($, on) => {
  const { w, pane } = await landsHere($, on, {})
  const at = w.clock.now()
  for (const [piece, title] of [['import', 'Import'], ['prices', 'Prices']] as const) putLanding(w, { piece, path: `${WORK}/${piece}/plan.md`, title, landing: { state: 'not landed', why: 'a conflict', at } })
  await w.clock.advance(READ_AGAIN)
  let answer = () => {}
  put(w, MERGE_CLAIM, claimText('s1', at), at)
  w.holdRead = path => (path === MERGE_CLAIM ? new Promise(resolve => (answer = resolve)) : undefined)
  const presses = [pane.press({ key: 'land-merge-import' }), pane.press({ key: 'land-merge-prices' })]
  await w.clock.advance(0)
  expect((await rowText(pane, 'plans')).map(row => row.trimEnd())).toEqual(expect.arrayContaining(['▲ Import · not landed: a conflict', '  sending…', '▲ Prices · not landed: a conflict']))
  expect(await buttonsOf(pane)).toEqual(['Merge', 'Pull request', 'Dismiss'])
  w.holdRead = null
  answer()
  await Promise.all(presses)
  await w.clock.advance(0)
  expect(closes(w)).toEqual([`Close /repo/${WORK}/import/plan.md: merge.`])
  expect((await buttonsOf(pane)).length).toBe(6)
})

test('landing: "Press again" counts for the plan it was said of, not for the one that took its place (plan 2026-12-22-2352-removing-pressing-showing, D3, G3.201)', async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: FINISHED_REPORT, [SECOND]: LANDS('merge', BUILT(OTHER('Other plan'))).replace('### Phase 2: Last', '### Phase 2: Last (done)'), [SECOND.replace('.md', '.verify.md')]: FINISHED_REPORT })
  setPicked(w, { '/repo': D1 })
  await w.clock.advance(READ_AGAIN)
  const theirs = THEIRS(w, 60_000)
  put(w, MERGE_CLAIM, claimText(theirs.session, theirs.at), theirs.at)
  await pressKey(pane, w, 'land-merge')
  expect(await cardText(pane, 'plans')).toContain('Press again to land all the same.')
  // That session lands just this plan, and goes on holding the checkout: the next one stands in its place.
  put(w, D1, HAS_LANDED(LANDS('merge')), w.clock.now() + 5)
  put(w, MERGE_CLAIM, claimText(theirs.session, w.clock.now()), w.clock.now())
  await w.clock.advance(2 * READ_AGAIN)
  await pressKey(pane, w, 'land-merge')
  expect([(await rowText(pane, 'plans'))[0]!.trimEnd(), prompts(w)]).toEqual(['Other plan', []])
  expect(await cardText(pane, 'plans')).toContain('Press again to land all the same.')
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([`Close /repo/${SECOND}: merge.`])
})

test('landing: a landed row and one kept by its own line go after a day, with their files; one that says why it did not land stays (D11)', async ($, on) => {
  const { w, pane } = await landsHere($, on, {})
  const tells = (at: number) => {
    putLanding(w, { landing: { state: 'landed', by: 'merge', into: 'main', at } })
    putLanding(w, { piece: 'prices', path: `${WORK}/prices/plan.md`, title: 'Prices', landsBy: 'keep', landing: { state: 'left', at } })
    putLanding(w, { piece: 'import', path: `${WORK}/import/plan.md`, title: 'Import', landing: { state: 'not landed', why: 'a conflict in src/read.ts', at } })
    putLanding(w, { piece: 'theirs', root: '/elsewhere', title: 'Theirs', landing: { state: 'left', at: w.clock.now() } })
  }
  tells(w.clock.now())
  await w.clock.advance(READ_AGAIN)
  const rows = async () => (await rowText(pane, 'plans')).map(row => row.trimEnd()).filter(row => /^[✓▲▪]/.test(row))
  expect(await rows()).toEqual(['▲ Import · not landed: a conflict in src/read.ts', '✓ Export orders to C… · merged into main', '✓ Prices · finished, branch kept'])
  tells(w.clock.now() - DAY)
  await w.clock.advance(READ_AGAIN)
  expect(await rows()).toEqual(['▲ Import · not landed: a conflict in src/read.ts'])
  expect([landingRecord(w), landingRecord(w, 'prices'), landingRecord(w, 'import').title, landingRecord(w, 'theirs').title]).toEqual([null, null, 'Import', 'Theirs'])
})

test("landing: a plan's file that a program holds at the first look at it is read at the next one (A3.18)", async ($, on) => {
  const { w, pane } = await landsHere($, on, {})
  w.failRead.add(landingAt('import'))
  putLanding(w, { piece: 'import', path: `${WORK}/import/plan.md`, title: 'Import', landing: { state: 'not landed', why: 'a conflict in src/read.ts', at: w.clock.now() } })
  await w.clock.advance(READ_AGAIN)
  expect(await cardText(pane, 'plans')).not.toContain('not landed')
  w.failRead.clear()
  await w.clock.advance(READ_AGAIN)
  expect(await cardText(pane, 'plans')).toContain('▲ Import · not landed: a conflict in src/read.ts')
})

test("landing: the row of another plan, built in a worktree, names what the owner wrote into its copy here, once (plan 2026-12-22-2352-removing-pressing-showing, D6)", async ($, on) => {
  const { w, pane } = await landing($, on)
  const text = WT_MAIN().replace('**Branch:** dforge/export-csv', '**Branch:** dforge/export-csv\n**From:** main at abc1234\n**Lands by:** merge')
  put(w, `${WORKTREE}/${D1}`, text, NOW + 20)
  put(w, `/repo/${D1}`, text.replace('## Phases', '7. Leave out the test orders.\n\n## Phases'), NOW + 600_000)
  putLanding(w, { branch: 'dforge/export-csv', worktree: BUILT_IN, landing: { state: 'not landed', why: 'a conflict in src/read.ts', at: w.clock.now() } })
  put(w, SECOND, OTHER('Other plan').replace(' (done)', ''), NOW + 5)
  setPicked(w, { '/repo': SECOND })
  await w.clock.advance(2 * READ_AGAIN)
  expect((await rowText(pane, 'plans'))[0]!.trimEnd()).toBe('Other plan')
  await pressKey(pane, w, `land-merge-${CSV_PIECE}`)
  expect(prompts(w)).toEqual([])
  expect(await cardText(pane, 'plans')).toContain('× Not landed: your copy of the plan in the main checkout says more: "7. Leave out the test orders.". Press again to land all the same.')
  await pressKey(pane, w, `land-merge-${CSV_PIECE}`)
  expect(prompts(w)).toEqual([LAND('merge')])
})

test("landing: a worktree's kept plan says why in the main checkout, from its live report (D10)", async ($, on) => {
  const { w, pane } = await landing($, on)
  const lines = (text: string) => text.replace('**Branch:** dforge/export-csv', '**Branch:** dforge/export-csv\n**From:** main at abc1234\n**Lands by:** merge')
  put(w, D1, lines(WT_MAIN()), NOW + 20)
  put(w, `${WORKTREE}/${D1}`, lines(WT_MAIN()), NOW + 20)
  put(w, `${WORKTREE}/${REPORT}`, GAP_REPORT, NOW + 20)
  await w.clock.advance(2 * READ_AGAIN)
  expect(await cardText(pane, 'plans')).toContain('branch kept: ask 2 is not done Land it')
  put(w, `${WORKTREE}/${REPORT}`, RED_REPORT, NOW + 21)
  await w.clock.advance(READ_AGAIN)
  expect(await cardText(pane, 'plans')).toContain('branch kept: the gate "Lint" failed')
  expect(await buttonsOf(pane)).toEqual([])
})

test("approvals: the owner's answers are taken from a plan written in their own session, its approval on, and never in a run's (D7)", async ($, on) => {
  const w = await runSession($, on, { shellAnswer: DONE, files: {} })
  await writesPlan($, w, TO_BUILD.replace('**Approved:** 2026-12-10', '**Approved:** -'))
  expect(landingRecord(w)).toBe(null)
  await writesPlan($, w, TO_BUILD)
  expect([landingRecord(w).landsBy, landingRecord(w).root, landingRecord(w).path, landingRecord(w).title]).toEqual(['merge', '/repo', D1, CSV])
  expect(landingRecord(w).approvals.map((one: any) => [one.command ?? one.tool, one.times, one.answer, one.used])).toEqual([['rm -rf data/exports/2024', 1, 'approved', 0], ['mcp__pay__charge', 2, 'approved', 0], ['npm run purge', 1, 'rejected', 0]])
  // By a shell of that session too.
  await edits($, w, D1, TO_BUILD.replace('merge', 'pull request'), { tool: 'Bash', command: `sed -i s/merge/x/ ${D1}` })
  expect(landingRecord(w).landsBy).toBe('pull request')
  await writesPlan($, w, TO_BUILD)
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  await says($, w, 'busy')
  await mainStep($)
  const before = landingRecord(w)
  await writesPlan($, w, TO_BUILD.replace('rejected', 'approved').replace('**Lands by:** merge', '**Lands by:** pull request'))
  expect(landingRecord(w)).toEqual(before)
  // Nor by what is left of its turn once the owner has stopped it.
  await answered($, 'stop')
  await writesPlan($, w, TO_BUILD.replace('rejected', 'approved'))
  expect(landingRecord(w)).toEqual(before)
  await turnEnd($, { ...TURN, answer: 'Stopped.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  await ownerTypes($, 'the purge is fine too')
  await says($, w, 'busy')
  await mainStep($)
  // The run left that answer in the plan: a write of theirs that only leaves it there gives none (A4).
  const altered = TO_BUILD.replace('rejected', 'approved')
  await writesPlan($, w, altered.replace('## Phases', '## The phases\n\nA note.\n\n## Phases'))
  await edits($, w, D1, altered, { tool: 'Bash', command: `sed -i /note/d ${D1}` })
  expect(landingRecord(w)).toEqual(before)
  await writesPlan($, w, TO_BUILD)
  await writesPlan($, w, altered)
  expect(landingRecord(w).approvals[2].answer).toBe('approved')
})

test('approvals: a run takes the answers at its start only when none were taken before (D7)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: TO_BUILD } })
  expect([landingRecord(w).landsBy, usesOf(w)]).toEqual(['merge', [0, 0, 0]])
})

test('approvals: a plan that answers nothing has its file from the start of a run on, so what the run adds is no answer (D7)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: LANDS(null, UNMARKED) } })
  expect([landingRecord(w).landsBy, landingRecord(w).approvals]).toEqual([null, []])
  await says($, w, 'busy')
  await mainStep($)
  await writesPlan($, w, TO_BUILD)
  await answered($, 'stop')
  await turnEnd($, { ...TURN, answer: 'Stopped.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  await ownerTypes($, 'note this in the Log')
  await says($, w, 'busy')
  await mainStep($)
  await writesPlan($, w, `${TO_BUILD}\n## Log\n\n- noted\n`)
  expect([landingRecord(w).landsBy, landingRecord(w).approvals]).toEqual([null, []])
})

test('approvals: a run\'s first prompt names the approved steps not used up, and that a used one is never repeated (D7)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
  expect(prompts(w).at(-1)).toContain("Approved in the plan's Approvals and not used up: line 1, `rm -rf data/exports/2024`, once; line 2, the tool `mcp__pay__charge` with `invoice-7`, 2 times. Run each alone")
  await says($, w, 'busy')
  await mainStep($)
  await rm($)
  await charge($)
  await turn($, w, READY, 'answer', () => builds(w, ASKED_FOR(LANDS('merge', PLAN_TEXT))))
  expect(prompts(w).at(-1)).toContain("not used up: line 2, the tool `mcp__pay__charge` with `invoice-7`, once more. Run each alone")
})

test('approvals: in a run an approved command and tool are counted before they start, then refused, in the next session too; a rejected or altered one never runs (D5)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
  await says($, w, 'busy')
  await mainStep($)
  w.onRun = () => expect(usesOf(w)).toEqual([1, 0, 0])
  expect((await rm($)).deny).toBe(undefined)
  expect((await rm($)).deny).toBe(NOT_AGAIN(1, 'is used up, 1 of 1: a use that was cut off counts too, so look at what it did and never repeat it.'))
  // An agent of the run's, and the other shell, are no way around it.
  expect((await rm($, { agentId: 'a', tool: 'PowerShell' })).deny).toContain('is used up')
  expect((await rm($, { command: 'cd x && rm -rf data/exports/2024' })).deny).toContain('is run alone, exactly as it stands')
  expect((await rm($, { command: 'npm run purge' })).deny).toBe(NOT_AGAIN(3, 'was rejected.'))
  expect((await charge($)).deny).toBe(undefined)
  expect((await charge($, 'invoice-8')).deny).toContain('differs from this call')
  expect((await shell($, { command: 'npm test', timeout: undefined })).deny).toBe(undefined)
  expect(w.ran.map(one => one.tool)).toEqual(['Bash', 'mcp__pay__charge', 'Bash'])
  const first = w.sessionId
  await turn($, w, READY, 'answer', () => builds(w, ASKED_FOR(LANDS('merge', PLAN_TEXT))))
  expect(w.sessionId).not.toBe(first)
  await says($, w, 'busy')
  await mainStep($)
  expect((await rm($)).deny).toContain('is used up')
  expect((await charge($)).deny).toBe(undefined)
  expect((await charge($)).deny).toContain('is used up, 2 of 2')
  expect(usesOf(w)).toEqual([1, 2, 0])
})

test('approvals: a line that a run changed approves nothing, and a use that cannot be counted does not start (D5, D7)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
  await says($, w, 'busy')
  await mainStep($)
  w.failWrite = true
  expect((await rm($)).deny).toContain('could not be counted')
  w.failWrite = false
  // Nor does one whose count cannot be read; what no line speaks of runs all the same.
  w.failRead.add(landingAt())
  expect((await rm($)).deny).toContain('could not be counted')
  expect((await rm($, { command: 'npm run purge' })).deny).toContain('could not be counted')
  expect((await charge($)).deny).toContain('could not be counted')
  expect((await shell($, { command: 'npm test', timeout: undefined })).deny).toBe(undefined)
  w.failRead.clear()
  expect(w.ran.length).toBe(1)
  w.ran.length = 0
  put(w, D1, TO_BUILD.replace('— rejected', '— approved').replace('at most 2,310 files', 'at most 9,999 files'), NOW + 50)
  expect((await rm($, { command: 'npm run purge' })).deny).toContain('was rejected')
  expect((await rm($)).deny).toContain('is not approved as it stands')
  expect([w.ran, usesOf(w)]).toEqual([[], [0, 0, 0]])
})

test("approvals: in the owner's own session a use is counted, and nothing is refused (D5)", async ($, on) => {
  const w = await runSession($, on, { shellAnswer: DONE, files: {} })
  await writesPlan($, w, TO_BUILD)
  await ownerTypes($, `Build ${D1} (dforge:using-dforge).`)
  for (let n = 0; n < 2; n += 1) expect((await rm($)).deny).toBe(undefined)
  expect((await rm($, { command: 'npm run purge' })).deny).toBe(undefined)
  expect([usesOf(w), w.ran.length]).toEqual([[1, 0, 0], 3])
})

test('approvals: what the owner has not answered is told in their own session, and never in a run\'s (D15)', async ($, on) => {
  const unanswered = ASKED_FOR(LANDS(null, UNMARKED), APPROVALS.replace(' — rejected', ''))
  const writes = (text: string) => edits($, w, PIECE_PLAN, text, { tool: 'Write', file_path: `/repo/${PIECE_PLAN}`, content: text })
  const w = await runSession($, on, { files: {} })
  const said = ((await writes(unanswered)).context ?? []).join('\n')
  expect(said).toContain('No "**Lands by:**" line, which is merge, pull request or keep: ask the owner, never fill it in')
  expect(said).toContain('line 3 of the Approvals ends in neither "approved" nor "rejected": ask the owner, never fill it in')
  put(w, D1, TO_BUILD)
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  await says($, w, 'busy')
  await mainStep($)
  expect((await writes(unanswered.replace('# Export', '# The export'))).context ?? []).toEqual([])
})

test('deferred: a phase left out counts as progress for a run, and one that waits for its item stops it when none can be built (D2, D3)', async ($, on) => {
  const w = await started($, on)
  await turn($, w, READY, 'answer', () => {
    put(w, ITEM_FILE, ITEMS)
    builds(w, LEFT_OUT(PLAN_TEXT))
  })
  expect([record(w).state, record(w).kind, record(w).phasesDone]).toEqual(['stopped', 'stuck', 3])
  expect(w.line).toContain('phase 4 needs item 1')
})

test('landing by itself: after a clean report the cockpit sends the Close with its second line, holds the claim until it has landed, and says so (D8, D10, D12)', async ($, on) => {
  const w = await endsRun($, on)
  expect(closes(w)).toEqual([OWN_CLOSE()])
  expect(w.prompts.at(-1)!.asUser).toBe(true)
  expect(told(w)).toEqual(LANDING_VIEW)
  expect(record(w)?.state ?? 'finished').toBe('finished')
  await says($, w, 'busy')
  await mainStep($)
  expect(claimOf(w)?.session).toBe(w.sessionId)
  putLanded(w)
  await turnEnd($, { ...TURN, answer: 'Merged.\n\nLanded: def5678' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([told(w), claimOf(w), closes(w).length]).toEqual([{ state: 'landed', by: 'merge', into: 'main' }, null, 1])
  expect(w.notices.at(-1)).toBe(`"${CSV}" is merged into main.`)
  // The session is the owner's again: no claim is taken for its next turn.
  await turn($, w, 'Something else.')
  expect([claimOf(w), prompts(w).length]).toEqual([null, 2])
})
for (const [name, by, report, sent, after, extra] of [
  ['clean, by pull request', 'pull request', GREEN, [OWN_CLOSE(PR_CLOSE)], { state: 'landing', by: 'pull request', into: 'main' }, undefined],
  ['clean, to be kept', 'keep', GREEN, [], { state: 'left' }, undefined],
  ['clean, with no landing line', null, GREEN, [], {}, undefined],
  ['a gate on CI, by pull request', 'pull request', LINT_ON_CI, [OWN_CLOSE(PR_CLOSE)], { state: 'landing', by: 'pull request', into: 'main' }, 'ci'],
  ['a gate on CI, by merge', 'merge', LINT_ON_CI, [], { state: 'kept', why: 'the gate "Lint" is still on CI' }, 'ci'],
  ['a gate on CI that the plan does not leave there', 'pull request', LINT_ON_CI, [], { state: 'open', why: 'the gate "Lint" was left to CI, and the plan does not leave it there' }, undefined],
  ['an ask not done', 'merge', HEADED(GAP_REPORT), [], { state: 'kept', why: 'ask 2 is not done' }, undefined],
  ["only the owner's own check missing", 'merge', GREEN.replace('| 5 | Excel opens the file | done and checked | e |', '| 5 | Excel opens the file | not verified | item 1 |'), [OWN_CLOSE()], LANDING_VIEW, 'phone'],
  ['a failed gate', 'merge', HEADED(RED_REPORT), [], { state: 'open', why: 'the gate "Lint" failed' }, undefined],
  ['a gate of the plan with no row', 'merge', GREEN.replace(/\| Lint .*\n/, ''), [], { state: 'open', why: 'no row for the gate "Lint"' }, 'gates'],
] as [string, string | null, string, string[], unknown, string | undefined][]) {
  test(`landing by itself: ${name}: ${sent.length > 0 ? 'it lands' : 'nothing is sent'} (D10)`, async ($, on) => {
    const gates = extra === 'ci' ? ON_CI_GATE : ON_CI_GATE.replace('on CI, after the push', 'npm run lint')
    const w = await endsRun($, on, {
      by,
      report,
      act: w => {
        if (extra === 'phone') put(w, ITEM_FILE, PHONE, NOW + 1000)
        if (extra === 'ci' || extra === 'gates') put(w, D1, `${LANDS(by)}${gates}`, NOW + 1001)
      },
    })
    expect([closes(w), told(w)]).toEqual([sent, after])
    expect(record(w)?.state ?? 'finished').toBe('finished')
  })
}

for (const [name, given, why] of [
  ['the landing line was changed in the run', { act: (w: World) => put(w, D1, LANDS('pull request'), NOW + 1001) }, 'its landing line is not as you answered it'],
  ['an answer was changed in the run', { act: (w: World) => put(w, D1, ASKED_FOR(LANDS('merge'), '## Approvals\n\n1. `npm run purge`: the cache; at most 1 GB — approved\n'), NOW + 1001) }, 'line 1 of its Approvals is not as you answered it'],
  ['the report names no commit', { report: FINISHED_REPORT }, 'its report names no commit'],
  ['the report has words in its place', { report: HEADED(FINISHED_REPORT, 'see the last commit of the branch') }, 'its report names no commit'],
  ['code was committed after the report', { refs: { tip: 'cccc0000', changed: [`${FOLDER}/x.md`, 'src/export.ts'] } }, "its report does not cover the branch's last commit"],
  ['the branch is gone', { refs: { tip: '' } }, "its report does not cover the branch's last commit"],
  ["the branch was made from another of the owner's", { act: (w: World) => put(w, D1, LANDS('merge').replace('**From:** main', '**From:** feat/base'), NOW + 1001) }, 'its branch was made from feat/base, not from main'],
  ['the checkout is on another branch', { act: (w: World) => (w.detect = detect({ branch: 'main' })) }, `this checkout is on main, not on ${HERE}`],
  ['another build is in hand here', { act: (w: World) => put(w, SECOND, ON(HERE, BUILT_OTHER), NOW + 5) }, 'this checkout has a build in hand: "Other plan"'],
] as [string, Record<string, unknown>, string][]) {
  test(`landing by itself: ${name}: nothing is sent, and the row says why with the buttons (D8)`, async ($, on) => {
    const w = await endsRun($, on, given)
    expect([closes(w), told(w), w.clears]).toEqual([[], NOT_LANDED(why), 1])
    expect(w.notices.at(-1)).toBe(`"${CSV}" is not landed: ${why}. Its branch is kept.`)
    // Nothing looks again: it is the owner's now.
    await w.clock.advance(3 * 60_000)
    expect(closes(w)).toEqual([])
  })
}

test("landing by itself: commits after the report that touch only the plan's folder do not hold it (D8)", async ($, on) => {
  const w = await endsRun($, on, { refs: { tip: 'cccc0000', changed: [`${FOLDER}/2026-12-10-export-csv.verify.md`] } })
  expect(closes(w)).toEqual([OWN_CLOSE()])
})

test("landing by itself: a stop of the owner's holds it, though the last turn still brought the report (D8)", async ($, on) => {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) }, tokens: 100_000 })
  branchIs(w)
  await says($, w, 'busy')
  await mainStep($)
  await answered($, 'stop')
  put(w, D1, LANDS('merge'), NOW + 1000)
  put(w, REPORT, GREEN, NOW + 1000)
  await turnEnd($, { ...TURN, answer: 'Verified.' })
  await says($, w, 'idle')
  await w.clock.advance(3 * SETTLE)
  expect([closes(w), told(w)]).toEqual([[], {}])
})

for (const [name, then] of [
  ['the turn that brought the report was interrupted', null],
  ['the owner interrupted an earlier turn, and their own prompt brought the report', 'types'],
  ['after an interruption the owner went on with the run', 'goes on'],
] as [string, string | null][]) {
  test(`landing by itself: ${name}: ${then === 'goes on' ? 'it lands' : 'nothing is sent, and the buttons are there'} (D8)`, async ($, on) => {
    const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) }, tokens: 100_000 })
    branchIs(w)
    const reports = () => {
      put(w, D1, LANDS('merge'), NOW + 1000)
      put(w, REPORT, GREEN, NOW + 1000)
    }
    await turn($, w, '', 'aborted', then === null ? reports : undefined)
    if (then !== null) expect([record(w).state, record(w).kind]).toEqual(['stopped', 'interrupted'])
    if (then === 'types') await ownerTypes($, 'finish it by hand')
    if (then === 'goes on') {
      const pane = await asked($, w)
      await pane.press({ key: 'run-here' })
      await w.clock.advance(SETTLE)
    }
    if (then !== null) await turn($, w, 'Verified.', 'answer', reports)
    await w.clock.advance(3 * SETTLE)
    expect(closes(w)).toEqual(then === 'goes on' ? [OWN_CLOSE()] : [])
    if (then === 'goes on') return
    await answered($, '')
    const pane = await paneOf($)
    await w.clock.advance(SETTLE)
    expect(await buttonsOf(pane)).toContain('Merge')
  })
}

test('landing by itself: the session of a worktree goes to the main checkout first, and lands from there (D5, D8)', async ($, on) => {
  const w = await reportsThere($, on)
  expect([w.exits, w.cds, w.sessionRoot, closes(w), told(w)]).toEqual([['keep'], ['/repo'], '/repo', [OWN_CLOSE('merge', WORKTREE)], LANDING_VIEW])
  await lands($, w, 'Landed: def5678', () => put(w, D1, HAS_LANDED(w.files[`/repo/${D1}`]!.text), NOW + 2000))
  expect(told(w)).toEqual({ state: 'landed', by: 'merge', into: 'main' })
})

test("landing by itself: its prompt has the whole path of the rules, for a session that was cleared finds another version's on the disk (D8)", async ($, on) => {
  const w = await endsRun($, on)
  const rules = /Read `([^`\n]+)` \(dforge:verifying's landing\.md\) first/.exec(w.prompts.at(-1)!.text)?.[1]
  expect(rules).toMatch(/^(?:[A-Za-z]:)?\/(?:[^\\]*\/)?skills\/verifying\/landing\.md$/)
  await lands($, w, 'Merged.')
  expect(w.prompts.at(-1)!.text).toContain(`the four last lines of §4 of \`${rules}\``)
})

test("landing by itself: a worktree whose folder went with the landing is landed all the same, by the main checkout's copy (D12)", async ($, on) => {
  const w = await reportsThere($, on)
  await lands($, w, 'Merged, and the worktree is gone.', () => {
    put(w, D1, HAS_LANDED(w.files[`/repo/${D1}`]!.text), NOW + 2000)
    for (const path of Object.keys(w.files).filter(one => one.startsWith(`${WORKTREE}/`))) delete w.files[path]
  })
  expect([told(w), w.notices.at(-1), claimOf(w)]).toEqual([{ state: 'landed', by: 'merge', into: 'main' }, `"${CSV}" is merged into main.`, null])
})

test("landing by itself: a worktree whose folder is gone before anything landed keeps the branch (D8, D12)", async ($, on) => {
  const w = await reportsThere($, on)
  await lands($, w, 'Merged.', () => {
    for (const path of Object.keys(w.files).filter(one => one.startsWith(`${WORKTREE}/`))) delete w.files[path]
  })
  await lands($, w, 'Merged.')
  expect(told(w)).toEqual(NOT_LANDED('its session did not say how it ended'))
})

for (const [name, act, why] of [
  ['the main checkout stands on another branch', (w: World) => placedAt(w, WORKTREE, detect({ mainRoot: '/repo', branch: 'fix/tax' })), 'the main checkout is on fix/tax, not main'],
  ['the main checkout has uncommitted changes', (w: World) => (w.status = status({ modified: 1 }, 0)), 'the main checkout has 1 uncommitted change: modified-0'],
  ['the session cannot leave', (w: World) => (w.cdRefusal = 'the folder is not trusted'), '/cd was refused: the folder is not trusted'],
  ["the owner wrote into the main checkout's copy meanwhile (plan 2026-12-22-2352-removing-pressing-showing, D6)", (w: World) => put(w, D1, w.files[`/repo/${D1}`]!.text.replace('## Phases', '7. Leave out the test orders.\n\n## Phases'), NOW + 600_000), 'your copy of the plan in the main checkout says more: "7. Leave out the test orders."'],
] as [string, (w: World) => void, string][]) {
  test(`landing by itself: from a worktree, ${name}: nothing is sent (D8)`, async ($, on) => {
    const w = await reportsThere($, on, act)
    expect([closes(w), told(w), w.sessionRoot]).toEqual([[], NOT_LANDED(why), WORKTREE])
  })
}

test("landing by itself: words of the owner's in the main checkout's copy keep each run's landing from beginning, for nobody has pressed again over them; their press then lands (plan 2026-12-22-2352-removing-pressing-showing, D6)", async ($, on) => {
  const more = 'your copy of the plan in the main checkout says more: "7. Leave out the test orders."'
  const w = await reportsThere($, on, one => put(one, D1, one.files[`/repo/${D1}`]!.text.replace('## Phases', '7. Leave out the test orders.\n\n## Phases'), NOW + 600_000))
  expect(told(w)).toEqual(NOT_LANDED(more))
  // They go on building, by a second run, and it reports too.
  const built = w.files[`${WORKTREE}/${D1}`]!.text
  put(w, `${WORKTREE}/${D1}`, built.replace('### Phase 4: Download button (done)', '### Phase 4: Download button'), NOW + 700_000)
  delete w.files[`${WORKTREE}/${REPORT}`]
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  await turn($, w, 'Verified.', 'answer', () => {
    put(w, `${WORKTREE}/${D1}`, built, NOW + 800_000)
    put(w, `${WORKTREE}/${REPORT}`, GREEN, NOW + 800_000)
  })
  await w.clock.advance(SETTLE)
  expect([closes(w), told(w)]).toEqual([[], NOT_LANDED(more)])
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(READ_AGAIN)
  expect(await cardText(pane, 'plans')).toContain(`▲ not landed ${more}`)
  await pressKey(pane, w, 'land-merge')
  expect(closes(w)).toEqual([LAND('merge')])
})

test("landing by itself: it waits for another session's landing, looks each minute, never takes it over, and lands once that is over (DF3, D8)", async ($, on) => {
  const w = await endsRun($, on, { act: w => claimsIt(w) })
  expect([closes(w), told(w)]).toEqual([[], { state: 'waiting', why: 'session 7c1d0e2a is landing here' }])
  expect(w.logs.at(-1)).toBe(`"${CSV}" waits to land: session 7c1d0e2a is landing here. The cockpit looks again each minute, for 45 minutes.`)
  for (let n = 0; n < 3; n += 1) {
    claimsIt(w)
    await w.clock.advance(60_000)
  }
  expect([closes(w), claimOf(w).session]).toEqual([[], THEIRS(w, 0).session])
  delete w.files[MERGE_CLAIM]
  await w.clock.advance(60_000)
  expect([closes(w), told(w)]).toEqual([[OWN_CLOSE()], LANDING_VIEW])
})

test('landing by itself: text not sent yet holds it for 45 minutes, then it gives up and says so (D8)', async ($, on) => {
  const w = await endsRun($, on, { draft: 'and then' })
  expect(told(w)).toEqual({ state: 'waiting', why: 'the input holds text you have not sent' })
  await passes(w, 44 * 60_000)
  expect(told(w).state).toBe('waiting')
  await passes(w, 2 * 60_000)
  expect([closes(w), told(w), w.draft]).toEqual([[], NOT_LANDED('the input holds text you have not sent, still after 45 minutes'), 'and then'])
  w.draft = ''
  await passes(w, 2 * 60_000)
  expect(closes(w)).toEqual([])
})

test('landing by itself: another session that began to land in between ends the turn with nothing done, and it waits (D8)', async ($, on) => {
  const w = await endsRun($, on)
  claimsIt(w)
  await lands($, w, 'Not landed: another session is landing')
  expect(w.said()).toContain(mergeTurnWords(THEIRS(w, 2 * SETTLE)))
  expect([told(w), claimOf(w).session]).toEqual([{ state: 'waiting', why: 'session 7c1d0e2a is landing here' }, THEIRS(w, 0).session])
  delete w.files[MERGE_CLAIM]
  await w.clock.advance(60_000)
  expect([closes(w).length, told(w)]).toEqual([2, LANDING_VIEW])
})

test('landing by itself: a plan that another session landed while this one waited is only told of, and gets no Close (D8, D11)', async ($, on) => {
  const w = await reportsThere($, on, w => claimsIt(w))
  expect(told(w).state).toBe('waiting')
  put(w, D1, HAS_LANDED(w.files[`/repo/${D1}`]!.text), NOW + 2000)
  delete w.files[MERGE_CLAIM]
  await w.clock.advance(60_000)
  expect([closes(w), told(w)]).toEqual([[], { state: 'landed', by: 'merge', into: 'main' }])
})

test("landing by itself: the owner's Escape ends it too when another session was there first (D8, D12)", async ($, on) => {
  const w = await endsRun($, on)
  claimsIt(w)
  await lands($, w, '', () => {}, 'aborted')
  expect(told(w)).toEqual(NOT_LANDED('its turn was interrupted'))
})

test('landing by itself: while it waits to send its prompt again it holds no claim, and takes none for a turn of the owner\'s (D8, D9)', async ($, on) => {
  const w = await endsRun($, on)
  await lands($, w, UP, () => (w.draft = 'and then'))
  expect([told(w), claimOf(w), closes(w).length]).toEqual([{ state: 'waiting', why: 'the input holds text you have not sent' }, null, 1])
  await ownerTypes($, 'what is next?')
  await says($, w, 'busy')
  await mainStep($)
  expect(claimOf(w)).toBe(null)
  await turnEnd($, { ...TURN, answer: 'The landing.' })
  w.draft = ''
  await says($, w, 'idle')
  await w.clock.advance(60_000)
  expect([closes(w).length, told(w)]).toEqual([2, LANDING_VIEW])
})
test('landing by itself: main has moved: it is brought up to date, everything is looked at anew and the prompt goes once more (DF4, D9)', async ($, on) => {
  const w = await endsRun($, on, { refs: { lacks: ['refs/heads/main'] } })
  expect([closes(w).length, told(w)]).toEqual([1, { state: 'moved', by: 'merge', into: 'main' }])
  expect(w.branch.asked).toEqual(['refs/heads/main', 'refs/remotes/origin/main'])
  await lands($, w, UP, () => {
    Object.assign(w.branch, { tip: 'cccc0000', lacks: [] })
    put(w, REPORT, HEADED(FINISHED_REPORT, 'cccc0000'), NOW + 1500)
  })
  // The first turn is told that it lands nothing: a session that asked git and merged in one call landed on a main that had moved (the drive `red` of Verify).
  expect([closes(w), told(w)]).toEqual([[OWN_CLOSE() + BRING_UP, OWN_CLOSE()], LANDING_VIEW])
  // Between its turns the claim stays its own.
  expect(claimOf(w)?.session).toBe(w.sessionId)
  await lands($, w, 'Landed: def5678', () => putLanded(w))
  expect(told(w).state).toBe('landed')
})

test("landing by itself: by pull request only the remote's default branch counts, and one that moved there is seen while the turn runs (D9)", async ($, on) => {
  const w = await endsRun($, on, { by: 'pull request', refs: { lacks: ['refs/heads/main'] } })
  expect([w.branch.asked, told(w).state]).toEqual([['refs/remotes/origin/main'], 'landing'])
  await says($, w, 'busy')
  await mainStep($)
  // The session fetched, and merged origin/main into the branch: the report covers its last commit no more.
  Object.assign(w.branch, { tip: 'cccc0000', changed: ['src/export.ts'] })
  await w.clock.advance(60_000)
  expect(told(w)).toEqual({ state: 'moved', by: 'pull request', into: 'main' })
})

test('landing by itself: brought up to date for the third time it gives up; with a report that lacks what it covers at once (D9)', async ($, on) => {
  const w = await endsRun($, on)
  for (let n = 1; n <= 2; n += 1) {
    await lands($, w, UP)
    expect([closes(w).length, told(w)]).toEqual([n + 1, LANDING_VIEW])
  }
  await lands($, w, UP)
  expect([closes(w).length, told(w), claimOf(w)]).toEqual([3, NOT_LANDED('main moved again each time the branch was brought up to date'), null])
})

test('landing by itself: a gate that fails after main was merged in keeps the branch, whatever the message says (D9, DF7)', async ($, on) => {
  const w = await endsRun($, on)
  await lands($, w, UP, () => put(w, REPORT, HEADED(RED_REPORT), NOW + 1500))
  expect([closes(w).length, told(w)]).toEqual([1, { state: 'open', why: 'the gate "Lint" failed' }])
  expect(w.notices.at(-1)).toBe(`"${CSV}" is not landed: the gate "Lint" failed. Its branch is kept.`)
})

test('landing by itself: an opened pull request waits for It is merged (DF5, D12)', async ($, on) => {
  const w = await endsRun($, on, { by: 'pull request' })
  await lands($, w, 'Pull request: https://github.com/acme/orders/pull/7', () => put(w, D1, PR_OPEN(LANDS('pull request')), NOW + 2000))
  expect([told(w), closes(w).length]).toEqual([{ state: 'pull request' }, 1])
  expect(w.notices.at(-1)).toBe(`"${CSV}": its pull request is open. Press "It is merged" in the cockpit once it is.`)
})

test('landing by itself: why it did not land is the row\'s, and the plan has its buttons again (DF6, D12)', async ($, on) => {
  const w = await endsRun($, on)
  await lands($, w, 'The merge has a conflict.\n\nNot landed: main has a conflict in src/export.ts')
  expect([told(w), claimOf(w), closes(w).length]).toEqual([NOT_LANDED('main has a conflict in src/export.ts'), null, 1])
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(READ_AGAIN)
  expect(await cardText(pane, 'plans')).toContain('▲ not landed: main has a conflict in src/export.ts')
  expect(await buttonsOf(pane)).toEqual(expect.arrayContaining(['Merge', 'Pull request']))
})

for (const [name, copy, sent, why] of [
  ['with no remote the branch it was made from is the default one', { defaultBranch: null, remote: null }, 1, undefined],
  ['a remote whose default branch is not known here keeps the branch', { defaultBranch: null }, 0, 'the default branch is not known here'],
] as [string, Record<string, unknown>, number, string | undefined][]) {
  test(`landing by itself: ${name} (D8)`, async ($, on) => {
    const w = await endsRun($, on, { act: w => (w.detect = detect(copy)) })
    expect([closes(w).length, told(w)]).toEqual([sent, why === undefined ? LANDING_VIEW : NOT_LANDED(why)])
  })
}

test("landing by itself: with no answer of the owner's kept nothing is sent, and the transcript says why (D7)", async ($, on) => {
  const w = await endsRun($, on, { act: w => delete w.files[landingAt()] })
  expect([closes(w), landingRecord(w)]).toEqual([[], null])
  expect(w.logs).toContain(`"${CSV}" does not land by itself: your answer on how it lands is not kept here.`)
})

test('landing by itself: a command that Verify named as staying does not hold it, an agent that still works does (D8)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) }, tokens: 100_000 })
  branchIs(w)
  await says($, w, 'busy')
  await mainStep($)
  await starts($, w, DEV)
  await spawns($, w, 'a1', 'the last look')
  put(w, D1, LANDS('merge'), NOW + 1000)
  put(w, REPORT, GREEN, NOW + 1000)
  await heldTurn($, w, [DEV], 'Verified.\n\nStays: b2 — you use it', '')
  await w.clock.advance(SETTLE)
  expect([closes(w), told(w)]).toEqual([[], { state: 'waiting', why: 'the last look still runs' }])
  await ends($, w, 'a1')
  await w.clock.advance(60_000)
  expect([closes(w), told(w), w.killed]).toEqual([[OWN_CLOSE()], LANDING_VIEW, []])
})
for (const [name, reason, answer] of [
  ['says none of the four lines', 'answer', 'All done here.'],
  ["says Landed without the plan's line", 'answer', 'Landed: def5678'],
  ['fails', 'error', ''],
] as const) {
  test(`landing by itself: a turn that ${name} is asked once how it ended, then counts as not landed (DF3, D12)`, async ($, on) => {
    const w = await endsRun($, on)
    await lands($, w, answer, () => {}, reason)
    await w.clock.advance(60_000)
    expect([prompts(w).at(-1)?.startsWith(ASKS), told(w), claimOf(w)?.session]).toEqual([true, { state: 'asked', by: 'merge', into: 'main' }, w.sessionId])
    const sent = prompts(w).length
    await lands($, w, answer, () => {}, reason)
    await w.clock.advance(60_000)
    expect([prompts(w).length, told(w), claimOf(w)]).toEqual([sent, NOT_LANDED('its session did not say how it ended'), null])
  })
}

test('landing by itself: asked how it ended, a session that finishes it has landed it (D12)', async ($, on) => {
  const w = await endsRun($, on)
  await lands($, w, 'Merged.')
  await lands($, w, 'Landed: def5678', () => putLanded(w))
  expect(told(w).state).toBe('landed')
})

test('landing by itself: a prompt that went in and began no turn is asked about after two looks, and then given up (D12)', async ($, on) => {
  const w = await endsRun($, on)
  await w.clock.advance(60_000)
  expect(prompts(w).length).toBe(2)
  await w.clock.advance(60_000 + SETTLE)
  expect([prompts(w).at(-1)?.startsWith(ASKS), told(w).state]).toEqual([true, 'asked'])
  await w.clock.advance(3 * 60_000)
  expect(told(w)).toEqual(NOT_LANDED('its session did not say how it ended'))
})

test("landing by itself: the owner's Escape ends it (D12)", async ($, on) => {
  const w = await endsRun($, on)
  await lands($, w, '', () => {}, 'aborted')
  expect([told(w), prompts(w).length]).toEqual([NOT_LANDED('its turn was interrupted'), 2])
})

test('landing by itself: a prompt that does not go in lands nothing, and does not wait in the input (D8)', async ($, on) => {
  const w = await endsRun($, on, { act: w => (w.dropPrompts = true) })
  expect([told(w), w.draft]).toEqual([NOT_LANDED('the prompt did not go in'), ''])
})

test('landing by itself: gates that run in the background are no end: the claim stays and the turn they wake says how it ended (D9)', async ($, on) => {
  const w = await endsRun($, on)
  await says($, w, 'busy')
  await mainStep($)
  await stopsWith($, [{ id: 'b1', type: 'shell', status: 'running', description: 'the gates' }], 'The gates run.')
  await turnEnd($, { ...TURN, answer: 'The gates run.' })
  await says($, w, 'idle')
  await w.clock.advance(5 * 60_000)
  expect([prompts(w).length, told(w), claimOf(w)?.session]).toEqual([2, LANDING_VIEW, w.sessionId])
  await lands($, w, 'Landed: def5678', () => putLanded(w))
  expect(told(w).state).toBe('landed')
})

test('landing by itself: past three quarters of the budget the conversation is cleared first (D8)', async ($, on) => {
  const w = await endsRun($, on, { act: w => (w.tokens = 400_000) })
  expect([w.clears, closes(w), told(w)]).toEqual([2, [OWN_CLOSE()], LANDING_VIEW])
  await lands($, w, 'Landed: def5678', () => putLanded(w))
  expect(told(w).state).toBe('landed')
})

for (const [name, answer, act] of [
  ['lands', 'Landed: def5678', (w: World) => putLanded(w)],
  ['does not land', 'Not landed: main has a conflict in a.ts', () => {}],
] as [string, string, (w: World) => void][]) {
  test(`landing by itself: the plan kept to follow the run starts only once its landing has ended, also when it ${name} (D13)`, async ($, on) => {
    const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED), [SECOND]: PLAN_TEXT.replace('# Export orders to CSV', '# Other plan').replace(/ \(done\)/g, '') }, tokens: 100_000 })
    setRuns(w, { '/repo': { ...record(w), then: SECOND } })
    branchIs(w)
    await turn($, w, 'Verified.', 'answer', () => {
      put(w, D1, LANDS('merge'), NOW + 1000)
      put(w, REPORT, GREEN, NOW + 1000)
    })
    await w.clock.advance(SETTLE)
    await says($, w, 'busy')
    await mainStep($)
    await w.clock.advance(5 * 60_000)
    expect([closes(w).length, w.clears, record(w).then, record(w).state]).toEqual([1, 1, SECOND, 'finished'])
    await lands($, w, answer, () => act(w))
    await w.clock.advance(SETTLE)
    expect([record(w).plan, record(w).state, w.clears]).toEqual([SECOND, 'running', 2])
    expect(w.logs).toContain(`the landing has ended; the auto run of ${SECOND}, kept to follow it, starts.`)
  })
}

test("landing by itself: nothing the landing's session writes is an answer of the owner's, and an approved step that is used up stays refused (D7)", async ($, on) => {
  const approved = (text: string) => ASKED_FOR(text, '## Approvals\n\n1. `rm -rf data/exports/2024`: the old exports; at most 2,310 files — approved\n')
  const w = await started($, on, { files: { [D1]: approved(LANDS('merge', UNMARKED)) }, tokens: 100_000, shellAnswer: DONE })
  branchIs(w)
  await says($, w, 'busy')
  await mainStep($)
  expect((await rm($)).deny).toBe(undefined)
  put(w, D1, approved(LANDS('merge')), NOW + 1000)
  put(w, REPORT, GREEN, NOW + 1000)
  await turnEnd($, { ...TURN, answer: 'Verified.' })
  await says($, w, 'idle')
  await w.clock.advance(3 * SETTLE)
  expect(closes(w)).toEqual([OWN_CLOSE()])
  await says($, w, 'busy')
  await mainStep($)
  const before = landingRecord(w)
  await writesPlan($, w, approved(LANDS('pull request')).replace('at most 2,310 files', 'at most 9,999 files'))
  expect([landingRecord(w).landsBy, landingRecord(w).approvals]).toEqual([before.landsBy, before.approvals])
  put(w, D1, approved(LANDS('merge')), NOW + 1100)
  expect((await rm($)).deny).toContain('is used up')
})

test('landing by itself: a session that died in between leaves the buttons once its stamp is ten minutes old (D8)', async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: GREEN })
  putLanding(w, { landing: { ...LANDING_VIEW, at: w.clock.now() } })
  await w.clock.advance(READ_AGAIN)
  expect([await buttonsOf(pane), await cardText(pane, 'plans')]).toEqual([[], expect.stringContaining('● landing: merge into main')])
  putLanding(w, { landing: { ...LANDING_VIEW, at: w.clock.now() - 11 * 60_000 } })
  await w.clock.advance(READ_AGAIN)
  expect([await buttonsOf(pane), await cardText(pane, 'plans')]).toEqual([['Merge', 'Pull request'], expect.stringContaining('▲ not landed: its session ended in the middle of it')])
})

test('landing by itself: a landing that lasts is stamped each minute; a clear or the end of its session says at once that it did not land (D8)', async ($, on) => {
  const w = await endsRun($, on)
  await says($, w, 'busy')
  await mainStep($)
  await w.clock.advance(20 * 60_000)
  expect(w.clock.now() - landingRecord(w).landing.at).toBeLessThanOrEqual(60_000)
  expect(w.clock.now() - claimOf(w).at).toBeLessThanOrEqual(60_000)
  await stopsWith($, [{ id: 'b1', type: 'shell', status: 'running', description: 'the gates' }], 'The gates run.')
  await turnEnd($, { ...TURN, answer: 'The gates run.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  await $.command.run({ command: 'clear' } as any)
  await w.clock.advance(SETTLE)
  expect([told(w), claimOf(w)]).toEqual([NOT_LANDED('its conversation was left'), null])
})

test('landing by itself: a session that ends while it waits says so (D8)', async ($, on) => {
  const w = await endsRun($, on, { draft: 'and then' })
  await $.session.end({ reason: 'other', sessionId: w.sessionId, resume: { id: w.sessionId } })
  expect(told(w)).toEqual(NOT_LANDED('its session was closed'))
})

test('deferred: the button opens the list: the main checkout, a worktree, the old file and a kept branch that is out nowhere, old copies passed over (D14, DF10, DF12)', async ($, on) => {
  const old = '# Deferred\n\n## 1. ~~the first~~\n\nWhy it is left: x\n\n## 2. the second\n\nWhy it is left: y\n'
  const { w, pane } = await defers($, on, { ...ROADMAP, ...IN_TREE, 'docs/dforge/deferred.md': old }, { ...KEPT_IMPORT, 'dforge/export-csv': { folder: WORKTREE } })
  // Its own items have a row of their own, which opens the list: a card has one button for it.
  expect(await listRows(pane)).toContain('▪ finished, with 1 deferred item')
  expect((await buttonsOf(pane)).filter(one => one === 'Deferred')).toEqual(['Deferred'])
  await pressKey(pane, w, 'deferred')
  expect(await headline(pane, 'plans')).toBe('deferred')
  expect(await listRows(pane)).toEqual([
    '6 deferred items in 5 plans',
    `${CSV} · on its kept branch`,
    '[ ] 1 the column order · not done',
    'Studio roadmap',
    '[ ] 1 look at the file on a phone · your check',
    '[ ] 2 delete the old exports · approval',
    'Import · on its kept branch',
    '[ ] 1 the store key · only yours',
    'Small fixes · on its kept branch',
    '[ ] 4 the last label · not done',
  ])
  expect((await buttonsOf(pane)).slice(-3)).toEqual(['Plan them', 'Close list', 'More'])
  // The picks stay from page to page (UX-4).
  await pickItem(pane, w, PIECE, 1)
  await pressKey(pane, w, 'handoffs-more')
  expect((await listRows(pane)).slice(0, 3)).toEqual(['6 deferred items in 5 plans · 6', 'docs/dforge/deferred.md', '[ ] 2 the second'])
  expect((await listRows(pane)).join(' ')).toContain('1 picked')
  await pressKey(pane, w, 'handoffs-more')
  expect((await listRows(pane))[4]).toBe('[x] 1 look at the file on a phone · your check')
  await pressKey(pane, w, 'deferred-close')
  expect([(await listRows(pane))[0], await buttonsOf(pane)]).toEqual([CSV, ['Deferred', 'Merge', 'Pull request']])
})

for (const columns of WIDTHS) {
  test(`deferred: the list is drawn as its mockup at ${columns} columns, the picked, the refused and the empty one (DF10, DF11)`, async ($, on) => {
    const piece = '2026-12-01-0900-export'
    const files = { [IN_PIECE(piece)]: DONE_PLAN('Export CSV', '**Landed:** 2026-12-20 def5678'), [IN_PIECE(piece, 'verify.md')]: FINISHED_REPORT, [IN_PIECE(piece, 'deferred.md')]: ROADMAP[IN_PIECE(PIECE, 'deferred.md')]! }
    const branches = { [`dforge/${IMPORT}`]: { files: Object.fromEntries(Object.entries(IMPORTS).filter(([path]) => path.includes(IMPORT))) } }
    const { w, pane: first } = await defers($, on, files, branches)
    await first.unmount()
    const pane = await $.ui.mount({ ...PANE(columns), surface: 'terminal' })
    const isDrawn = (state: string) => expectCard(pane, 'terminal', MOCK[state]![String(columns)]!.find((one: any) => one.kind === 'card'), state)
    await pressKey(pane, w, 'deferred')
    await pressKey(pane, w, 'deferred-plan')
    await isDrawn('DF11')
    await pickItem(pane, w, piece, 1)
    await isDrawn('DF10')
    await pickItem(pane, w, IMPORT, 1)
    await isDrawn('DF11b')
    for (const path of Object.keys(files)) delete w.files[`/repo/${path}`]
    put(w, '/repo/.git/packed-refs', '# pack-refs\n', w.clock.now())
    delete w.files[`/repo/.git/refs/heads/dforge/${IMPORT}`]
    await turnEnd($, TURN)
    await w.clock.advance(READ_AGAIN)
    await isDrawn('DF11c')
    expect(prompts(w)).toEqual([])
  })
}

test("deferred: the plan on show counts its own items, and a landed one's row opens the list (DF1b, DF2)", async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: GAP_REPORT, [ITEM_FILE]: DEFERRED([1, 'the column order', 'not done'], [2, 'the store key', 'only yours']) }, { detect: MAIN_COPY })
  await w.clock.advance(READ_AGAIN)
  expect((await listRows(pane)).filter(row => /deferred|kept/.test(row))).toEqual(['▪ finished, with 2 deferred items', '  branch kept: ask 2 is not done'])
  expect(await buttonsOf(pane)).toEqual(['Deferred', 'Merge', 'Pull request'])
  putLanding(w)
  put(w, D1, HAS_LANDED(LANDS('merge')), NOW + 6)
  await w.clock.advance(2 * READ_AGAIN)
  expect((await listRows(pane)).slice(1)).toEqual(['✓ Export orders to C… · merged into main', '▪ finished, with 2 deferred items'])
  expect(await buttonsOf(pane)).toEqual(['Dismiss', 'Deferred'])
})

test('deferred: git is asked of the branches only when they may have changed, and a branch is read again only once it has a new commit (D14, D24)', async ($, on) => {
  const { w, pane, git } = await defers($, on, ROADMAP, KEPT_IMPORT)
  const shows = () => git.asked.filter(one => one.startsWith('show ')).length
  // Once for the list, and once more for Repo's row of what origin holds of them (plan 2026-12-22-2352-removing-pressing-showing, D7).
  expect(git.asked.filter(one => one.startsWith('for-each-ref'))).toEqual([
    'for-each-ref --no-merged=refs/heads/main --format=%(refname:short)%09%(objectname)%09%(worktreepath) refs/heads/dforge/',
    'for-each-ref --merged=refs/remotes/origin/main --format=%(refname:short) refs/heads/dforge/',
  ])
  const [asked, read] = [git.asked.length, shows()]
  // The two plans of the branch whole, and of the old copy no more than its plan.
  expect(read).toBe(7)
  await w.clock.advance(70_000)
  expect(git.asked.length).toBe(asked)
  // A commit elsewhere: the branches are listed again, none of them read.
  put(w, '/repo/.git/logs/HEAD', 'x', w.clock.now())
  await w.clock.advance(30_000)
  expect([git.asked.length, shows()]).toEqual([asked + 1, read])
  git.branches[`dforge/${IMPORT}`] = { tip: 'fff0', files: { ...IMPORTS, [IN_PIECE(IMPORT, 'deferred.md')]: DEFERRED([1, 'the store key', 'only yours'], [2, 'the store itself', 'not done']) } }
  put(w, `/repo/.git/refs/heads/dforge/${IMPORT}`, 'y\n', w.clock.now())
  await w.clock.advance(30_000)
  expect(shows()).toBe(2 * read)
  expect((await listRows(pane)).at(-1)).toBe('▪ 5 deferred items in 3 plans')
  // Git that fails says nothing new: what was read stands.
  w.onProc = () => ({ exitCode: 128, stdout: '', stderr: 'fatal: busy' })
  put(w, '/repo/.git/logs/HEAD', 'xx', w.clock.now())
  const listings = () => w.procs.filter(one => one.argv[1] === 'for-each-ref').map(one => one.argv[2])
  const before = listings().length
  await w.clock.advance(70_000)
  expect(await cardText(pane, 'plans')).toContain('5 deferred items in 3 plans')
  // Nor is it asked again and again: each branch the others may be held against, once.
  expect(listings().slice(before)).toEqual(['--no-merged=refs/heads/main', '--no-merged=refs/remotes/origin/main', '--no-merged=HEAD'])
})

test('deferred: a repository with no branch of dforge\'s runs no process for the list (D14)', async ($, on) => {
  const { w, pane, git } = await defers($, on, ROADMAP)
  await pressKey(pane, w, 'deferred')
  await w.clock.advance(READ_AGAIN)
  expect([git.asked, (await listRows(pane))[0]]).toEqual([[], '2 deferred items in 1 plan'])
})

test('deferred: picks of several plans that have landed go into one prompt, sent into the conversation, and are off the list once an approved plan takes them (D14, A1)', async ($, on) => {
  const other = { [IN_PIECE('2026-12-18-0800-prices')]: DONE_PLAN('Prices', '**Landed:** 2026-12-20 aaa1111'), [IN_PIECE('2026-12-18-0800-prices', 'verify.md')]: FINISHED_REPORT, [IN_PIECE('2026-12-18-0800-prices', 'deferred.md')]: DEFERRED([3, 'the last price', 'not done']) }
  const { w, pane } = await defers($, on, { ...ROADMAP, ...other })
  await pressKey(pane, w, 'deferred')
  await pickItem(pane, w, PIECE, 1)
  await pickItem(pane, w, PIECE, 2)
  await pickItem(pane, w, '2026-12-18-0800-prices', 3)
  await pickItem(pane, w, PIECE, 1)
  await pressKey(pane, w, 'deferred-plan')
  expect([prompts(w), w.clears, w.prompts.at(-1)!.asUser]).toEqual([[PLAN_THEM(`${PIECE} 2 · 2026-12-18-0800-prices 3`, STAND_IN(PIECE, '2026-12-18-0800-prices'))], 0, true])
  // The list gives the plan its place again.
  expect(await headline(pane, 'plans')).toBe('none')
  const taker = (top: string) => DONE_PLAN('The small one', `**Takes:** ${PIECE} 2 · 2026-12-18-0800-prices 3${top}`).replace(/ \(done\)/g, '')
  put(w, IN_PIECE('2026-12-22-0900-small'), taker('').replace(/\*\*Approved:\*\* \S+/, '**Approved:** not yet'))
  await w.clock.advance(READ_AGAIN)
  expect(await cardText(pane, 'plans')).toContain('3 deferred items in 2 plans')
  put(w, IN_PIECE('2026-12-22-0900-small'), taker(''), w.clock.now())
  await w.clock.advance(READ_AGAIN)
  expect(await cardText(pane, 'plans')).toContain('1 deferred item in 1 plan')
  // Given up, they are open again.
  put(w, IN_PIECE('2026-12-22-0900-small'), taker('\n**Closed:** 2026-12-22 — given up'), w.clock.now())
  await w.clock.advance(READ_AGAIN)
  expect(await cardText(pane, 'plans')).toContain('3 deferred items in 2 plans')
})

test('deferred: Plan them pressed twice at once sends one prompt (plan 2026-12-22-2352-removing-pressing-showing, D3, G3.46)', async ($, on) => {
  const { w, pane } = await defers($, on, ROADMAP)
  await pressKey(pane, w, 'deferred')
  await pickItem(pane, w, PIECE, 1)
  await Promise.all([pane.press({ key: 'deferred-plan' }), pane.press({ key: 'deferred-plan' })])
  await w.clock.advance(SETTLE)
  expect(prompts(w)).toEqual([PLAN_THEM(`${PIECE} 1`, STAND_IN(PIECE))])
})

test('deferred: past three quarters of the budget the conversation is cleared first (D14)', async ($, on) => {
  const { w, pane } = await defers($, on, ROADMAP, {}, { tokens: 400_000 })
  await pressKey(pane, w, 'deferred')
  await pickItem(pane, w, PIECE, 1)
  await pressKey(pane, w, 'deferred-plan')
  expect([w.clears, prompts(w)]).toEqual([1, [PLAN_THEM(`${PIECE} 1`, STAND_IN(PIECE))]])
})

test("deferred: a kept branch's items are planned by themselves, on that branch: this checkout is sent there, but never from a build in hand (D14, DF11b)", async ($, on) => {
  const { w, pane } = await defers($, on, ROADMAP, KEPT_IMPORT)
  await pressKey(pane, w, 'deferred')
  await pickItem(pane, w, PIECE, 1)
  await pickItem(pane, w, IMPORT, 1)
  expect((await listRows(pane)).filter(row => /^\[x\]|^×/.test(row))).toEqual(['[x] 1 the store key · only yours', NOT_ALONE])
  // The small plan on that branch shares it.
  await pickItem(pane, w, SMALL, 4)
  expect((await listRows(pane)).filter(row => /^\[x\]|^×/.test(row))).toEqual(['[x] 1 the store key · only yours', '[x] 4 the last label · not done'])
  put(w, SECOND, ON('main', BUILT_OTHER), NOW + 5)
  await pressKey(pane, w, 'deferred-plan')
  expect(await cardText(pane, 'plans')).toContain('× Not planned: this checkout has a build in hand: "Other plan".')
  delete w.files[`/repo/${SECOND}`]
  const names = `${IMPORT} 1 · ${SMALL} 4`
  await pressKey(pane, w, 'deferred-plan')
  const there = `Their branch dforge/${IMPORT} was kept: the plan is written and built on it. This checkout stands on another, so go there first with \`git switch dforge/${IMPORT}\`, forcing nothing; where Git refuses, change nothing and say why.`
  expect(prompts(w)).toEqual([PLAN_THEM(names, there, STAND_IN(IMPORT, SMALL))])
  // Out here already, the plan is made where the session stands.
  w.detect = detect({ mainRoot: '/repo', branch: `dforge/${IMPORT}` })
  w.onProc = null
  gitKeeps(w, { [`dforge/${IMPORT}`]: { folder: '/repo' } })
  for (const [path, text] of Object.entries(IMPORTS)) if (!path.includes(PIECE)) put(w, path, text)
  put(w, '/repo/.git/logs/HEAD', 'x', w.clock.now())
  await turnEnd($, TURN)
  await w.clock.advance(READ_AGAIN)
  await pressKey(pane, w, 'deferred')
  await pickItem(pane, w, IMPORT, 1)
  await pressKey(pane, w, 'deferred-plan')
  expect(prompts(w).at(-1)).toBe(PLAN_THEM(`${IMPORT} 1`, `Their branch dforge/${IMPORT} was kept, and this checkout stands on it: the plan is written and built here.`, STAND_IN(IMPORT)))
})
for (const [name, answer, cds] of [
  ['by EnterWorktree', { result: {} }, []],
  ['by /cd where that is refused', { isError: true, result: 'not a worktree of this session' }, [WORKTREE]],
] as [string, unknown, string[]][]) {
  test(`deferred: for the items of a branch kept in its worktree the session goes there first, ${name} (D14)`, async ($, on) => {
    const { w, pane } = await defers($, on, IN_TREE, { 'dforge/export-csv': { folder: WORKTREE } })
    placedAt(w, '/repo')
    w.enterAnswer = answer
    await pressKey(pane, w, 'deferred')
    await pickItem(pane, w, CSV_PIECE, 1)
    await pressKey(pane, w, 'deferred-plan')
    expect([w.enters, w.cds, prompts(w)]).toEqual([[WORKTREE], cds, [IN_TREE_PROMPT]])
  })
}

test('deferred: a session in a worktree sees the same list, plans its own items there, and goes to the main checkout for those that have landed (D14)', async ($, on) => {
  const w = await runSession($, on, { tokens: 100_000, files: { ...IN_TREE, ...ROADMAP } })
  gitKeeps(w, { 'dforge/export-csv': { folder: WORKTREE } })
  placedAt(w, WORKTREE)
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  await pressKey(pane, w, 'deferred')
  expect((await listRows(pane)).slice(0, 5)).toEqual(['3 deferred items in 2 plans', `${CSV} · on its kept branch`, '[ ] 1 the column order · not done', 'Studio roadmap', '[ ] 1 look at the file on a phone · your check'])
  await pickItem(pane, w, CSV_PIECE, 1)
  await pressKey(pane, w, 'deferred-plan')
  expect([w.exits, w.enters, w.cds, prompts(w)]).toEqual([[], [], [], [IN_TREE_PROMPT]])
  await pressKey(pane, w, 'deferred')
  await pickItem(pane, w, PIECE, 2)
  await pressKey(pane, w, 'deferred-plan')
  expect([w.exits, w.sessionRoot, prompts(w).at(-1)]).toEqual([['keep'], '/repo', PLAN_THEM(`${PIECE} 2`, STAND_IN(PIECE))])
})

test('deferred: nothing is sent while a turn or a run is on, with text not sent yet, or for a plan that is not finished; the picks stay (D14)', async ($, on) => {
  const { w, pane } = await defers($, on, { ...ROADMAP, [D1]: LEFT_OUT(LANDS('merge', UNMARKED)), [ITEM_FILE]: ITEMS })
  await pressKey(pane, w, 'deferred')
  await pickItem(pane, w, PIECE, 1)
  const refused = async (why: string) => {
    await pressKey(pane, w, 'deferred-plan')
    expect(await cardText(pane, 'plans')).toContain(`× Not planned: ${why}`)
    expect(await cardText(pane, 'plans')).toContain('[x] 1 look at the file on a phone')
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
  await pickItem(pane, w, CSV_PIECE, 1)
  await pressKey(pane, w, 'deferred-plan')
  expect(await cardText(pane, 'plans')).toContain(`× Not planned: "${CSV}" is not finished. Tell its session what you decide, and it goes on.`)
  expect([prompts(w), w.clears]).toEqual([[], 0])
})

test("deferred: what was put off for later is planned as soon as its plan is drafted, beside a landed plan's items; any other item of it waits for its session (plan 2026-12-22-2352-removing-pressing-showing, D3a, C3.81)", async ($, on) => {
  const { w, pane } = await defers($, on, { ...ROADMAP, [D1]: PLAN_TEXT.replace('**Approved:** 2026-12-10', '**Approved:** -'), [ITEM_FILE]: DEFERRED([1, 'a sound for the rain', 'later'], [2, 'the column order', 'approval']) })
  await pressKey(pane, w, 'deferred')
  expect((await listRows(pane)).slice(0, 4)).toEqual(['4 deferred items in 2 plans', CSV, '[ ] 1 a sound for the rain · later', '[ ] 2 the column order · approval'])
  for (const n of [1, 2]) await pickItem(pane, w, CSV_PIECE, n)
  await pressKey(pane, w, 'deferred-plan')
  expect(await cardText(pane, 'plans')).toContain(`× Not planned: "${CSV}" is not finished. Tell its session what you decide, and it goes on.`)
  await pickItem(pane, w, CSV_PIECE, 2)
  await pickItem(pane, w, PIECE, 1)
  await pressKey(pane, w, 'deferred-plan')
  expect(prompts(w)).toEqual([PLAN_THEM(`${CSV_PIECE} 1 · ${PIECE} 1`, `They stand in ${ITEM_FILE} and ${IN_PIECE(PIECE, 'deferred.md')}.`)])
})

test('deferred: an item for later of a plan that is built in its worktree is planned in the main checkout, which has no such file, so its whole path is given (D3a, C3.81)', async ($, on) => {
  const { [`${WORKTREE}/${REPORT}`]: _, ...files } = IN_TREE
  const { w, pane } = await defers($, on, { ...files, [`${WORKTREE}/${D1}`]: THERE(PLAN_TEXT), [`${WORKTREE}/${ITEM_FILE}`]: DEFERRED([3, 'a sound for the rain', 'later']) }, { 'dforge/export-csv': { folder: WORKTREE } })
  placedAt(w, '/repo')
  await pressKey(pane, w, 'deferred')
  expect((await listRows(pane)).slice(0, 3)).toEqual(['1 deferred item in 1 plan', CSV, '[ ] 3 a sound for the rain · later'])
  await pickItem(pane, w, CSV_PIECE, 3)
  await pressKey(pane, w, 'deferred-plan')
  expect([w.enters, w.cds, prompts(w)]).toEqual([[], [], [PLAN_THEM(`${CSV_PIECE} 3`, `They stand in ${WORKTREE}/${ITEM_FILE}.`)]])
})

test('deferred: the command opens the list, empty or not, and unfolds its card; the arrows and the handoffs take its place (D14, UX-1)', async ($, on) => {
  const w = await runSession($, on, { files: { [PIECE_PLAN]: STUDIO(PLAN_TEXT), [PIECE_NOTE]: NOTE_TEXT, [SECOND]: OTHER('Other'), [SECOND.replace('.md', '.handoff.md')]: NOTE_TEXT } })
  setOptions(w, { collapsed: ['plans'] })
  expect(await answered($, 'deferred')).toBe('Cockpit opened.')
  const pane = await paneOf($)
  await w.clock.advance(SETTLE)
  expect([await headline(pane, 'plans'), await listRows(pane), await buttonsOf(pane), await place(pane)]).toEqual(['deferred', ['Nothing deferred.'], ['Close list'], '2 plans'])
  await pressKey(pane, w, 'plan-next')
  expect(await headline(pane, 'plans')).not.toBe('deferred')
  await answered($, 'deferred')
  await w.clock.advance(SETTLE)
  expect(await headline(pane, 'plans')).toBe('deferred')
  await pressKey(pane, w, 'deferred-close')
  expect(await headline(pane, 'plans')).not.toBe('deferred')
  setOptions(w, { hidden: ['plans'] })
  await pressKey(pane, w, 'pane-settings')
  expect((await $.command.run(run('nonsense')) as any).text).toBe('Usage: /dforge:cockpit [settings | run [<plan>] | stop | resume | handoff | deferred]')
})

test('deferred: with the Plans card hidden the command says where to show it (D14)', async ($, on) => {
  const w = await runSession($, on, { files: ROADMAP })
  setOptions(w, { hidden: ['plans'] })
  await sessionStart($, START)
  expect(await answered($, 'deferred')).toBe('The Deferred list stands in the Plans card: show that card in the settings.')
})

test('deferred: a Takes line that names no item there is told as it is written (D15)', async ($, on) => {
  const { w } = await defers($, on, ROADMAP, KEPT_IMPORT)
  const path = IN_PIECE('2026-12-22-0900-small')
  const writes = async (takes: string) => ((await edits($, w, path, DONE_PLAN('Small', `**Takes:** ${takes}\n**Lands by:** keep`), { tool: 'Write', file_path: `/repo/${path}` })).context ?? []).join('\n')
  expect(await writes(`${PIECE} 1, 7 · ${IMPORT} 1 · nobody 1`)).toContain(`"**Takes:**" names no item with "${PIECE} 7"`)
  expect(await writes(`${PIECE} 1, 8`)).not.toContain('nobody')
  expect(await writes(`${PIECE} 1 · ${SMALL} 4`)).not.toContain('Takes')
})
