import type { CommandRunInput } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import { claimName, claimText, mergeClaimName, mergeClaimWords, mergeTurnWords, closeWhereWords } from './claims.mjs'
import { landingName } from './landing.mjs'
import { mockOf } from './mockups.fixture.mjs'
import { PALETTES, paint } from './palette.mjs'
import { BACKGROUND_WHY, NUDGE, PLANNING_LINE } from './run.mjs'
import type { World, Given, Branch } from './register.fixture'
import {
  HOME, TIP, CLEAN, WHERE, BG_PLACES, makesWorktree, askText, inWorktree, recordAt, NOW, FOLDER, PLAN_TEXT, NOTE_TEXT, FINISHED_REPORT, BUILT, UNMARKED, OTHER, D1, REPORT, SECOND, detect, status, START, TURN, sessionStart, turnEnd, run,
  PANE, WIDTHS, merged, words, rowText, headline, label, place, expectCard, opened, start, DAY, passes, spawns, ends, background, leaves, moved, past,
  noted, CSV, mainStep, working, opens, DONE, shell, ownerTypes, READY, record, prompts, SETTLE, runSession, says, turn, builds, picks, started, answered,
  asked, CI, changed, named, RUN, paneOf, WORKTREE, stands, WORK, PIECE, PIECE_PLAN, PIECE_NOTE, STUDIO, ON, HERE, put, buttonsOf, sends, next, changes,
  DEV, starts, stopsWith, heldTurn, reports, edits, uncommitted, commits, without, WT_MAIN, MAIN_COPY, placedAt, MERGE_CLAIM, THEIRS, cardText, claimOf,
  landing, pressKey, BUILT_OTHER, LANDS, HAS_LANDED, PR_OPEN, GAP_REPORT, RED_REPORT, CSV_PIECE, landingAt, landingRecord, putLanding, CLOSE_HERE,
  GO_THERE, READ_AGAIN, landsHere, hasKeptRow, APPROVALS, ASKED_FOR, TO_BUILD, writesPlan, rm, charge, usesOf, NOT_AGAIN, ITEMS, ITEM_FILE, LEFT_OUT,
  HEADED, GREEN, BRING_UP, OWN_CLOSE, PR_CLOSE, closes, told, NOT_LANDED, OLD_RUN, LANDING_VIEW, branchIs, endsRun, lands, putLanded, LINT_ON_CI, ON_CI_GATE,
  TO_MEND, KEPT_SAID, MERGED_SAID, PHONE, reportsThere, claimsIt, UP, ASKS, THERE, DEFERRED, DONE_PLAN, IN_PIECE, IMPORT, SMALL, ROADMAP, IMPORTS, IN_TREE, gitKeeps, KEPT_IMPORT, listRows,
  defers, pickItem, PLAN_THEM, STAND_IN, NOT_ALONE, IN_TREE_PROMPT, setOptions, setRuns, setPicked, DEAD, world, LANDINGS, LAND, BUILT_IN, NO_STEP, compacts, runsFileOf, SHELL,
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
    expect([await buttonsOf(pane), (await rowText(pane, 'plans'))[0]]).toEqual(isOpen ? [['Merge', 'Pull request'], CSV] : [[], 'Say what you want to build.'])
  })
}

test('landing: with an ask that is not done the branch is kept and can be landed; with a failed gate it cannot (DF6, DF7, D10)', async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: GAP_REPORT })
  expect(await rowText(pane, 'plans')).toEqual(expect.arrayContaining(['🔔 branch kept', '   is not done']))
  expect(await buttonsOf(pane)).toEqual(['Merge', 'Pull request'])
  put(w, REPORT, RED_REPORT, NOW + 5)
  await w.clock.advance(READ_AGAIN)
  expect(await cardText(pane, 'plans')).toContain(`🔔 branch kept Continue ${D1}: the gate "Lint" failed`)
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
  expect(await rowText(pane, 'plans')).toContain('🔀 pull request open')
  expect(await buttonsOf(pane)).toEqual(['It is merged'])
  await pressKey(pane, w, 'land-merged')
  expect(prompts(w).at(-1)).toBe(CLOSE_HERE('pull request, merged'))
  expect(w.clears).toBe(0)
  // Closed on the remote without a merge: with its line taken out the plan is where its report left it (E3.140).
  put(w, D1, LANDS('pull request'), NOW + 6)
  await w.clock.advance(READ_AGAIN)
  expect(await buttonsOf(pane)).toEqual(['Merge', 'Pull request'])
  put(w, D1, PR_OPEN(LANDS('pull request')), NOW + 7)
  await w.clock.advance(READ_AGAIN)
  put(w, D1, HAS_LANDED(LANDS('merge')), NOW + 6)
  await w.clock.advance(2 * READ_AGAIN)
  expect((await rowText(pane, 'plans')).map(row => row.trimEnd()).filter(row => /^[^─]/.test(row))).toEqual(['Say what you want to build.', '✅ Export orders to CSV · merged into main'])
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
  expect((await rowText(pane, 'plans')).map(row => row.trimEnd())).toEqual(expect.arrayContaining([`🔔 Import · not landed: a conflict${' '.repeat(10)}sending…`, '🔔 Prices · not landed: a conflict']))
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
  const rows = async () => (await rowText(pane, 'plans')).map(row => row.trim()).filter(row => /^[^─S]/.test(row))
  expect(await rows()).toEqual(['🔔 Import · not landed: a conflict in src/read.ts', '✅ Export orders to CSV · merged into main', '✅ Prices · finished, branch kept'])
  tells(w.clock.now() - DAY)
  await w.clock.advance(READ_AGAIN)
  expect(await rows()).toEqual(['🔔 Import · not landed: a conflict in src/read.ts'])
  expect([landingRecord(w), landingRecord(w, 'prices'), landingRecord(w, 'import').title, landingRecord(w, 'theirs').title]).toEqual([null, null, 'Import', 'Theirs'])
})

const squeezed = async (pane: any) => (await cardText(pane, 'plans')).replace(/\s+/g, ' ')
test('landing: a plan whose landing line a run changed to keep says so in its row, with the buttons (A3.81)', async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('keep'), [REPORT]: GREEN })
  putLanding(w)
  await w.clock.advance(READ_AGAIN)
  expect([await squeezed(pane), await buttonsOf(pane)]).toEqual([expect.stringMatching(/🔔 Export orders to CSV · not landed: its landing line is not as you answered it/), ['Merge', 'Pull request', 'Dismiss']])
  await pressKey(pane, w, `land-merge-${CSV_PIECE}`)
  expect(prompts(w)).toEqual([CLOSE_HERE('merge')])
})
test('landing: the same of a plan that a worktree built, which stays on show until it lands (A3.81)', async ($, on) => {
  const { w, pane } = await landing($, on)
  const lines = (by: string) => WT_MAIN(BUILT(PLAN_TEXT)).replace('**Branch:** dforge/export-csv', `**Branch:** dforge/export-csv\n**From:** main at abc1234\n**Lands by:** ${by}`)
  put(w, D1, lines('merge'), NOW + 20)
  put(w, `${WORKTREE}/${D1}`, lines('keep'), NOW + 20)
  putLanding(w, { branch: 'dforge/export-csv', worktree: BUILT_IN })
  await w.clock.advance(2 * READ_AGAIN)
  expect([await squeezed(pane), await buttonsOf(pane)]).toEqual([expect.stringMatching(/🔔 not landed its landing line is not as you answered it 🌳 worktree export-csv Land it/), ['Merge', 'Pull request']])
})

test("landing: a plan's file that a program holds at the first look at it is read at the next one (A3.18)", async ($, on) => {
  const { w, pane } = await landsHere($, on, {})
  w.failRead.add(landingAt('import'))
  putLanding(w, { piece: 'import', path: `${WORK}/import/plan.md`, title: 'Import', landing: { state: 'not landed', why: 'a conflict in src/read.ts', at: w.clock.now() } })
  await w.clock.advance(READ_AGAIN)
  expect(await cardText(pane, 'plans')).not.toContain('not landed')
  w.failRead.clear()
  await w.clock.advance(READ_AGAIN)
  expect(await cardText(pane, 'plans')).toContain('🔔 Import · not landed: a conflict in src/read.ts')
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
  expect((await cardText(pane, 'plans')).replace(/\s/g, '')).toContain(`🔔branchkeptContinue.claude/worktrees/export-csv/${D1}:ask2isnotdone🌳worktreeexport-csvLandit`)
  put(w, `${WORKTREE}/${REPORT}`, RED_REPORT, NOW + 21)
  await w.clock.advance(READ_AGAIN)
  expect((await cardText(pane, 'plans')).replace(/\s/g, '')).toContain(`🔔branchkeptContinue.claude/worktrees/export-csv/${D1}:thegate"Lint"failed🌳`)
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

const RUNS = runsFileOf()
const COPY = RUNS.replace(/\.json$/, '.last.json')
const ZEROS = '\0'.repeat(64)
/** A session that builds a run, whose plugin is about to be loaded anew: what the host holds of that run is all that will be left of it. */
async function buildsRun($: any, on: any, isRunsTurn: boolean, breaks: (w: World) => void) {
  let isAnew = false
  const known = { root: '/repo', owner: 's1', ended: null, left: [], retryAt: null, hasOwnerTyped: false, isRunsTurn, files: [], isTakenUp: false }
  on('state.get', { plugin: 'dforge', key: 'known' }, (_: unknown, e: any, next: any) => (isAnew ? { value: { version: 1, value: { shape: 'known-1', value: known } } } : next(e)))
  const w = await runSession($, on, { shellAnswer: DONE, files: {} })
  await writesPlan($, w, TO_BUILD)
  await ownerTypes($, `Build ${D1} (dforge:using-dforge).`)
  setRuns(w, { '/repo': RUN })
  put(w, COPY, w.files[RUNS]!.text)
  breaks(w)
  w.doing = { status: isRunsTurn ? 'busy' : 'idle' }
  isAnew = true
  return w
}
/** The plugin loaded anew in it: it knows what the host holds of that run, and what it reads itself. */
async function loadedInRun(...given: Parameters<typeof buildsRun>) {
  const w = await buildsRun(...given)
  await inTime(w, sessionStart(given[0], START))
  // Its own look at the run is over before the session's next call.
  await w.clock.advance(SETTLE)
  return w
}
/** What a file that cannot be read is given before that is believed. */
async function inTime(w: World, work: Promise<unknown>): Promise<void> {
  await w.clock.advance(SETTLE)
  await work
}
test("approvals: a run whose record cannot be read is still one: what its session writes then is no answer of the owner's (D7)", async ($, on) => {
  const w = await loadedInRun($, on, false, w => put(w, RUNS, ZEROS))
  const before = landingRecord(w)
  // Its copy said which run it is. That is lost too now.
  put(w, COPY, ZEROS)
  await inTime(w, writesPlan($, w, TO_BUILD.replace('rejected', 'approved')))
  expect(landingRecord(w)).toEqual(before)
  // Once a record says that it was stopped, the same words are the owner's.
  setRuns(w, { '/repo': { ...RUN, state: 'stopped', kind: 'owner', stampedAt: w.clock.now() } })
  await writesPlan($, w, TO_BUILD)
  await writesPlan($, w, TO_BUILD.replace('rejected', 'approved'))
  expect(landingRecord(w).approvals[2].answer).toBe('approved')
})
test("approvals: a run's turn is still one when the plugin is loaded anew in it and neither the record nor its copy can be read: it answers nothing and pushes nothing (D7)", async ($, on) => {
  const w = await loadedInRun($, on, true, w => [RUNS, COPY].forEach(path => put(w, path, ZEROS)))
  const before = landingRecord(w)
  await inTime(w, writesPlan($, w, TO_BUILD.replace('rejected', 'approved')))
  expect(landingRecord(w)).toEqual(before)
  expect(await denied($, 'git push')).toContain(NOT_SENT)
  expect(await asksNow($)).toContain('this is an auto run')
  // The owner's own turn after it is theirs, though the record is asked for once more in it.
  await turnEnd($, { ...TURN, answer: 'Phase 1 goes on.' })
  await says($, w, 'idle')
  await ownerTypes($, 'the purge is fine too')
  await says($, w, 'busy')
  await mainStep($)
  await w.clock.advance(120_000)
  await inTime(w, writesPlan($, w, TO_BUILD))
  await inTime(w, writesPlan($, w, TO_BUILD.replace('rejected', 'approved')))
  expect(landingRecord(w).approvals[2].answer).toBe('approved')
})

test("approvals: the owner's next turn is theirs, also when it begins while the plugin, loaded anew in the run's turn, still looks for the record (D7)", async ($, on) => {
  const w = await buildsRun($, on, true, w => [RUNS, COPY].forEach(path => put(w, path, ZEROS)))
  const starting = sessionStart($, START)
  await w.clock.advance(100)
  await starting
  // The run's turn ends within that look, and what its owner typed meanwhile goes in at once.
  await turnEnd($, { ...TURN, answer: 'Phase 1 goes on.' })
  await says($, w, 'idle')
  await ownerTypes($, 'the purge is fine too, write it down')
  await says($, w, 'busy')
  await mainStep($)
  await w.clock.advance(SETTLE)
  await inTime(w, writesPlan($, w, TO_BUILD))
  await inTime(w, writesPlan($, w, TO_BUILD.replace('rejected', 'approved')))
  expect([landingRecord(w).approvals[2].answer, await denied($, 'git push')]).toEqual(['approved', undefined])
})
test("approvals: a landing's turn stays the landing's when the plugin is loaded anew in it and the run's record cannot be read: its question is refused, and what it writes answers nothing (D7, E3.152)", async ($, on) => {
  // What the host holds of the landing, for a process that has read nothing of its run: the run ended with the turn before.
  let isAnew = false
  const kept = {
    known: { shape: 'known-1', value: { root: '/repo', owner: 's1', ended: null, left: [], retryAt: null, hasOwnerTyped: false, isRunsTurn: false, files: [], isTakenUp: false } },
    carried: { shape: 'carried-1', value: { session: 's1', isHalted: false, files: [], landing: { at: '/repo', path: D1, mainRoot: '/repo', title: CSV, owner: 's1', then: null, theirs: [], known: [], loose: [], by: 'merge', into: 'main', view: LANDING_VIEW, isSent: true, hasPrompt: true, ended: null, isAsked: false, isBeaten: false, isTaken: false, moves: 0, waitsSince: null, quiet: 0 } } },
  }
  const holds = (value: unknown) => (_: unknown, e: any, next: any) => (isAnew ? { value: { version: 1, value } } : next(e))
  on('state.get', { plugin: 'dforge', key: 'known' }, holds(kept.known))
  on('state.get', { plugin: 'dforge', key: 'carried' }, holds(kept.carried))
  const w = await runSession($, on, { shellAnswer: DONE, files: {} })
  branchIs(w)
  await writesPlan($, w, LANDS('merge'))
  for (const path of [RUNS, COPY]) put(w, path, ZEROS)
  w.doing = { status: 'busy' }
  isAnew = true
  await inTime(w, sessionStart($, START))
  await w.clock.advance(SETTLE)
  expect(await asksNow($)).toContain('the cockpit sent this landing')
  await inTime(w, writesPlan($, w, LANDS('pull request')))
  expect(landingRecord(w).landsBy).toBe('merge')
})

test('approvals: a run takes the answers at its start only when none were taken before (D7)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: TO_BUILD } })
  expect([landingRecord(w).landsBy, usesOf(w)]).toEqual(['merge', [0, 0, 0]])
})

test("approvals: a file from before the asks were kept takes them as a run starts, and no other answer (C3.59)", async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: TO_BUILD } })
  putLanding(w, { landsBy: 'keep' })
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  const { asks, landsBy, approvals } = landingRecord(w)
  expect([asks, landsBy, approvals]).toEqual([expect.stringContaining('1. Export the filtered orders to CSV. 2. Keep the column order of the table.'), 'keep', []])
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

test('approvals: a run whose plan names no step hears that each destructive or paid one is deferred, in its first prompt and again after a compaction (B3.99)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: LANDS('merge', UNMARKED) } })
  expect(prompts(w).at(-1)!.split('\n')).toContain(NO_STEP)
  await says($, w, 'busy')
  await mainStep($)
  await compacts($, 'auto')
  expect(w.said().at(-1)!.split('\n')).toContain(NO_STEP)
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
  // Nor does one whose count cannot be read, changed by another session as it is; what no line speaks of runs all the same.
  put(w, landingAt(), landingText(w))
  w.failRead.add(landingAt())
  expect((await waited(w, rm($))).deny).toContain('could not be counted')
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

// ---- The file of answers cut off, or gone from a build that has begun (plan 2026-12-22-2340-where-data-lives, D14) ----

const LOST = (why: string) => `the file with your answers to "${CSV}" ${why}, so nobody knows which of its approved steps have run. Each counts as used, so an auto run leaves it to you. To allow one again, raise the count on its line, as from once to twice.`
const USED_UP = (n: number, times: number) => NOT_AGAIN(n, `is used up, ${times} of ${times}: a use that was cut off counts too, so look at what it did and never repeat it.`)
/** What a full disk, or a terminal that dies as it writes, leaves of the file. */
const cutOff = (w: World, text = landingText(w).slice(0, 150)) => put(w, landingAt(), text)
const landingText = (w: World) => w.files[landingAt()]!.text
/** What has to wait for a file that cannot be read: the clock goes on meanwhile. */
async function waited(w: World, work: Promise<any>): Promise<any> {
  await w.clock.advance(2000)
  return work
}
/** What is kept of files of answers that could not be read. */
const keptAsides = (w: World) => Object.entries(w.files).flatMap(([path, { text }]) => (path.startsWith(`${landingAt()}.broken-`) ? [text] : []))
const stopsRun = async ($: any, w: World) => {
  await answered($, 'stop')
  await turnEnd($, { ...TURN, answer: 'Stopped.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
}

for (const [what, text] of [['cut off', undefined], ['zeros', '\0'.repeat(200)], ['no such record', '{}']] as const) {
  test(`approvals: a file of answers that is ${what} after a use allows no second one, in that run and in one started anew, and the owner is told (A3.16, F3.35)`, async ($, on) => {
    const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
    await says($, w, 'busy')
    await mainStep($)
    expect((await rm($)).deny).toBe(undefined)
    cutOff(w, text)
    const cut = landingText(w)
    // The run itself knows no count any more: no line's step starts, and every other call does.
    for (const step of [() => rm($), () => charge($)]) expect((await waited(w, step())).deny).toContain('could not be counted')
    expect((await shell($, { command: 'npm test', timeout: undefined })).deny).toBe(undefined)
    await stopsRun($, w)
    await answered($, 'stop')
    expect(record(w)).toBe(null)
    // Told in the conversation that the run starts in: what was said before the clear went with it.
    let beforeClear: string[] = []
    w.onClear = async () => void (beforeClear = [...w.logs])
    await picks($, w, 'Auto run')
    await turn($, w, 'The cockpit starts it.')
    await w.clock.advance(2000)
    expect([record(w).state, usesOf(w)]).toEqual(['running', [1, 2, 1]])
    // What stood there may still show a person what was used: it stays beside, as with any file of the cockpit's.
    expect(keptAsides(w)).toEqual(text === '{}' ? [] : [cut])
    expect([beforeClear.includes(LOST('could not be read')), w.logs.filter(one => one === LOST('could not be read')).length]).toEqual([false, 1])
    expect(prompts(w).at(-1)).toContain("No approved step is left in the plan's Approvals")
    await says($, w, 'busy')
    await mainStep($)
    expect((await rm($)).deny).toBe(USED_UP(1, 1))
    expect(w.ran.map(one => one.tool)).toEqual(['Bash', 'Bash'])
  })
}

test('approvals: beside a file that is cut off a write of the plan by its owner counts each step as used, but for what that write allows itself (D14)', async ($, on) => {
  const w = await runSession($, on, { shellAnswer: DONE, files: {} })
  await writesPlan($, w, TO_BUILD)
  cutOff(w)
  const raised = TO_BUILD.replace('`rm -rf data/exports/2024`:', '`rm -rf data/exports/2024`, twice:').replace('— rejected', '— approved')
  await waited(w, writesPlan($, w, raised))
  expect(landingRecord(w).approvals.map((one: any) => [one.times, one.used])).toEqual([[2, 1], [2, 2], [1, 0]])
  expect([keptAsides(w).length, w.logs.at(-1)]).toEqual([1, LOST('could not be read')])
  const said = w.logs.length
  // Whole again, it is told of no more, and the next raise counts from there.
  await writesPlan($, w, raised.replace('`invoice-7`, twice', '`invoice-7`, 3 times'))
  expect([landingRecord(w).approvals.map((one: any) => [one.times, one.used]), w.logs.length]).toEqual([[[2, 1], [3, 2], [1, 0]], said])
})

test('approvals: a file in the middle of its writing is read once it is whole, and keeps its counts (D14)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
  await says($, w, 'busy')
  await mainStep($)
  await rm($)
  const whole = landingText(w)
  cutOff(w)
  const again = rm($)
  await w.clock.advance(100)
  put(w, landingAt(), whole)
  expect((await waited(w, again)).deny).toBe(USED_UP(1, 1))
  expect((await charge($)).deny).toBe(undefined)
  // A program that holds it costs nothing while it stands as it was read: its counts are known, and a use goes in at that version alone.
  w.failRead.add(landingAt())
  await charge($)
  w.failRead.clear()
  expect(usesOf(w)).toEqual([1, 2, 0])
  expect((await charge($)).deny).toBe(USED_UP(2, 2))
})

test('approvals: with no file of them though the build has begun, as once the checkout was renamed, each step counts as used, and the owner is told (A3.54)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: ASKED_FOR(LANDS('merge', PLAN_TEXT)) } })
  expect([record(w).state, usesOf(w), w.logs]).toEqual(['running', [1, 2, 1], [LOST('is not there, though its build has begun')]])
  await says($, w, 'busy')
  await mainStep($)
  expect((await rm($)).deny).toBe(USED_UP(1, 1))
  expect((await charge($)).deny).toBe(USED_UP(2, 2))
  expect(w.ran).toEqual([])
})

test('approvals: a step that its owner approves in the middle of a build is theirs to use, though there was no file (A3.54)', async ($, on) => {
  const built = LANDS(null, PLAN_TEXT)
  const w = await runSession($, on, { files: { [D1]: built } })
  await writesPlan($, w, ASKED_FOR(built))
  expect([usesOf(w), w.logs]).toEqual([[0, 0, 0], []])
})

test("approvals: a worktree's stand in the main checkout's file, also while Git does not answer (R8)", async ($, on) => {
  const w = world(on, { files: {}, status: CLEAN, sessionRoot: WORKTREE, options: { openAtStart: 'never' } })
  makesWorktree(w)
  stands(w, WORKTREE)
  w.engine = $
  await sessionStart($, START)
  w.failVcs = true
  await edits($, w, `${WORKTREE}/${D1}`, TO_BUILD, { tool: 'Write', file_path: `${WORKTREE}/${D1}`, content: TO_BUILD })
  w.failVcs = false
  expect([usesOf(w), Object.keys(w.files).filter(path => path.startsWith(LANDINGS)).length]).toEqual([[0, 0, 0], 1])
})

test("approvals: in the owner's own session a use is counted, and nothing is refused (D5)", async ($, on) => {
  const w = await runSession($, on, { shellAnswer: DONE, files: {} })
  await writesPlan($, w, TO_BUILD)
  await ownerTypes($, `Build ${D1} (dforge:using-dforge).`)
  for (let n = 0; n < 2; n += 1) expect((await rm($)).deny).toBe(undefined)
  expect((await rm($, { command: 'npm run purge' })).deny).toBe(undefined)
  expect([usesOf(w), w.ran.length]).toEqual([[1, 0, 0], 3])
})

const NOT_SENT = 'dforge: no session of a run pushes, merges, releases or publishes'
const denied = async ($: any, command: string, over: Record<string, unknown> = {}) => (await shell($, { command, timeout: undefined, ...over })).deny
test('approvals: a run pushes, merges, releases and publishes nothing by habit, by whichever shell or agent, and with no count to be read; a trial goes (F3.01)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
  await says($, w, 'busy')
  await mainStep($)
  for (const command of ['git push --force origin main', 'cd /repo && git push -u origin feat/export-csv', 'gh pr create --fill', 'gh pr merge 12 --squash', 'gh release create v2.0.0', 'npm publish']) expect(await denied($, command)).toContain(NOT_SENT)
  expect(await denied($, 'git push', { tool: 'PowerShell' })).toContain(NOT_SENT)
  expect(await denied($, 'git push', { agentId: 'a' })).toContain(NOT_SENT)
  w.failRead.add(landingAt())
  expect(await denied($, 'git push')).toContain(NOT_SENT)
  w.failRead.clear()
  expect(w.ran).toEqual([])
  for (const command of ['npm publish --dry-run', 'git pull', 'git commit -m "docs: what git push does"']) expect(await denied($, command)).toBe(undefined)
})

test('approvals: a push that a line names runs as the line says, in a run too, and none beside it (F3.01)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: ASKED_FOR(LANDS('merge', UNMARKED), '## Approvals\n\n1. `git push staging`: the test server; at most 1 MB — approved\n') } })
  await says($, w, 'busy')
  await mainStep($)
  expect(await denied($, 'git push staging')).toBe(undefined)
  expect(usesOf(w)).toEqual([1])
  expect(await denied($, 'git push staging')).toContain('is used up, 1 of 1')
  expect(await denied($, 'git push origin main')).toContain(NOT_SENT)
})

test('approvals: the landing after a run pushes, and opens its pull request (F3.01)', async ($, on) => {
  const w = await endsRun($, on, { by: 'pull request', shellAnswer: DONE })
  await says($, w, 'busy')
  await mainStep($)
  for (const command of ['git push -u origin dforge/x', 'gh pr create --title x --body-file b.md']) expect(await denied($, command)).toBe(undefined)
})
test('approvals: the push of a Close typed into the turn of a run is no push of the run (F3.01)', async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
  await says($, w, 'busy')
  await mainStep($)
  expect(await denied($, 'git push')).toContain(NOT_SENT)
  await ownerTypes($, CLOSE_HERE(PR_CLOSE))
  expect(await denied($, 'git push')).toBe(undefined)
})

/** A run in whose turn its owner typed a Close, which begins its own turn once that one is over: what it did there, and the claim it holds, as `does` finds them. */
async function closeInRun($: any, on: any) {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
  await says($, w, 'busy')
  await mainStep($)
  await ownerTypes($, CLOSE_HERE(PR_CLOSE))
  await turnEnd($, { ...TURN, answer: 'Phase 1 goes on.' })
  await mainStep($)
  expect([await denied($, 'git push'), claimOf(w)?.session]).toEqual([undefined, w.sessionId])
  return w
}
/** A turn of the run that somebody else than its owner began. */
const nextTurn = async ($: any, w: World) => {
  await says($, w, 'busy')
  await mainStep($)
}
test("approvals: a Close typed into a run opens the way for its own turn and those that the host begins behind it; the owner's next prompt ends that, and the claim to merge goes (F3.301)", async ($, on) => {
  const w = await closeInRun($, on)
  await stopsWith($, [SHELL], 'The gates run.')
  await turnEnd($, { ...TURN, answer: 'The gates run.' })
  await says($, w, 'idle')
  await $.prompt.submit({ text: 'the gates ended', origin: { kind: 'task-notification' } } as any)
  await nextTurn($, w)
  expect([await denied($, 'git push'), claimOf(w)?.session]).toEqual([undefined, w.sessionId])
  await turnEnd($, { ...TURN, answer: 'Not landed: the plan has no report yet.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  await ownerTypes($, 'go on')
  for (let n = 0; n < 2; n += 1) {
    await nextTurn($, w)
    for (const command of ['git push', 'npm publish']) expect(await denied($, command)).toContain(NOT_SENT)
    expect([claimOf(w), ['running', 'waiting'].includes(record(w).state)]).toEqual([null, true])
    await turnEnd($, { ...TURN, answer: 'Phase 1 goes on.' })
    await says($, w, 'idle')
    await w.clock.advance(SETTLE)
  }
})
test("approvals: a prompt typed into the turn of a Close leaves that turn its way, and ends it with the turn (F3.301)", async ($, on) => {
  const w = await closeInRun($, on)
  await ownerTypes($, 'and how many phases are left?')
  expect(await denied($, 'git push')).toBe(undefined)
  await turnEnd($, { ...TURN, answer: 'Not landed: the plan has no report yet. One phase is left.' })
  await nextTurn($, w)
  expect([await denied($, 'git push'), claimOf(w)]).toEqual([expect.stringContaining(NOT_SENT), null])
})
/** The turn of a Close that another prompt followed before it began: it has its way and the claim, and the turn after it neither. */
async function closeHasItsTurn($: any, w: World) {
  await nextTurn($, w)
  for (const command of ['git push', 'gh pr create --fill']) expect(await denied($, command)).toBe(undefined)
  expect(claimOf(w)?.session).toBe(w.sessionId)
  await turnEnd($, { ...TURN, answer: 'Not landed: the plan has no report yet.' })
  await nextTurn($, w)
  expect([await denied($, 'git push'), claimOf(w)]).toEqual([expect.stringContaining(NOT_SENT), null])
}
test("approvals: a Close typed between a run's turns keeps the way for its own turn, though another prompt follows before that begins (F3.301)", async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
  await turn($, w, 'Shall I go on?')
  await ownerTypes($, CLOSE_HERE(PR_CLOSE))
  await ownerTypes($, 'and tell me when it is out')
  await closeHasItsTurn($, w)
})
test("approvals: a Close typed into a run's turn keeps the way for its own turn, though another prompt follows in that same turn (F3.301)", async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
  await nextTurn($, w)
  await ownerTypes($, CLOSE_HERE(PR_CLOSE))
  await ownerTypes($, 'and tell me when it is out')
  await turnEnd($, { ...TURN, answer: 'Phase 1 goes on.' })
  await closeHasItsTurn($, w)
})
test("approvals: a prompt of the run's own ends the way that a Close had opened (F3.301)", async ($, on) => {
  const w = await closeInRun($, on)
  await turnEnd($, { ...TURN, answer: 'Not landed: the plan has no report yet.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect(record(w).state).toBe('waiting')
  await answered($, 'run')
  await w.clock.advance(SETTLE)
  expect(prompts(w).at(-1)).toBe(NUDGE)
  await nextTurn($, w)
  expect([await denied($, 'git push'), claimOf(w)]).toEqual([expect.stringContaining(NOT_SENT), null])
})
test("close: outside a run a typed one holds its claim in each turn of the owner's until the plan has landed (F3.301)", async ($, on) => {
  const w = await runSession($, on, { shellAnswer: DONE, files: { [D1]: LANDS('merge') } })
  await ownerTypes($, CLOSE_HERE('merge'))
  await turn($, w, 'main has a conflict. Shall I take ours?')
  await ownerTypes($, 'yes, ours')
  await nextTurn($, w)
  expect([await denied($, 'git push'), claimOf(w)?.session]).toEqual([undefined, w.sessionId])
})

test("approvals: in the owner's own session, and once a run is stopped, a push is theirs to order (F3.01)", async ($, on) => {
  const w = await started($, on, { shellAnswer: DONE, files: { [D1]: TO_BUILD } })
  await says($, w, 'busy')
  await mainStep($)
  await answered($, 'stop')
  // What the run's turn still does is the run's.
  expect(await denied($, 'git push')).toContain(NOT_SENT)
  await turnEnd($, { ...TURN, answer: 'Stopped.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  await ownerTypes($, 'push the branch now')
  await says($, w, 'busy')
  await mainStep($)
  expect(await denied($, 'git push')).toBe(undefined)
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

test('approvals: outside Git nobody is asked how a plan lands, until a repository is made there; Git is asked nothing for it (D15)', async ($, on) => {
  const w = await runSession($, on, { files: {}, detect: null, dirs: new Set(['/repo']), fetchedAt: null })
  const writes = async (title: string) => {
    const text = ASKED_FOR(LANDS(null, UNMARKED), APPROVALS.replace(' — rejected', '')).replace('# Export', title)
    return ((await edits($, w, PIECE_PLAN, text, { tool: 'Write', file_path: `/repo/${PIECE_PLAN}`, content: text })).context ?? []).join('\n')
  }
  const [LANDING, STEP] = ['No "**Lands by:**" line', 'line 3 of the Approvals ends in neither']
  const asked = w.vcsPaths.length
  const first = await writes('# The export')
  expect([first.includes(LANDING), first.includes(STEP), w.vcsPaths.length]).toEqual([false, true, asked])
  w.dirs.add('/repo/.git')
  expect(await writes('# One export')).toContain(LANDING)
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
  expect(w.notices.at(-1)).toBe(MERGED_SAID)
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
  ["the owner's own check by the run's word alone", 'merge', GREEN.replace('| 5 | Excel opens the file | done and checked | e |', '| 5 | Excel opens the file | not verified | item 1 |'), [], { state: 'kept', why: 'no judge has confirmed item 1 as your check' }, 'unjudged'],
  ['two phases that nobody built', 'merge', GREEN, [], { state: 'kept', why: 'phases 3-4 are not built' }, 'unbuilt'],
  ['an open item that a phase waits for', 'merge', GREEN, [], { state: 'kept', why: 'item 1 is open' }, 'item'],
  ['a failed gate', 'merge', HEADED(RED_REPORT), [], { state: 'open', why: 'the gate "Lint" failed' }, undefined],
  ['a gate that did not run', 'merge', GREEN.replace('| E2E | npm run e2e | pass |', '| E2E | npm run e2e | not run: no docker here |'), [], { state: 'kept', why: 'the gate "E2E": not run: no docker here' }, undefined],
  ['nobody else has read the change', 'merge', GREEN.replace(/\*\*Reviewed:\*\* .*/, '**Reviewed:** nobody, the 312 lines are small and clear'), [], { state: 'kept', why: 'no review on record' }, undefined],
  ['a report from before the review had its lines', 'pull request', GREEN.replace(/\*\*Reviewed:\*\*[^]*$/, 'One reviewer, one judge; 2 confirmed.\n'), [], { state: 'kept', why: 'no review on record' }, undefined],
  ['a confirmed finding is left', 'merge', GREEN.replace('not fixed:** none', 'not fixed:** F1 [High] src/export.ts:12'), [], { state: 'kept', why: 'a confirmed finding is not fixed: F1 [High] src/export.ts:12' }, undefined],
  ['a gate of the plan with no row', 'merge', GREEN.replace(/\| Lint .*\n/, ''), [], { state: 'open', why: 'no row for the gate "Lint"' }, 'gates'],
] as [string, string | null, string, string[], unknown, string | undefined][]) {
  test(`landing by itself: ${name}: ${sent.length > 0 ? 'it lands' : 'nothing is sent'} (D10)`, async ($, on) => {
    const gates = extra === 'ci' ? ON_CI_GATE : ON_CI_GATE.replace('on CI, after the push', 'npm run lint')
    const w = await endsRun($, on, {
      by,
      report,
      act: w => {
        if (extra === 'phone') put(w, ITEM_FILE, PHONE, NOW + 1000)
        if (extra === 'unjudged') put(w, ITEM_FILE, PHONE.replace(/Judged: .*\n/, ''), NOW + 1000)
        if (extra === 'unbuilt') put(w, D1, LANDS(by, PLAN_TEXT), NOW + 1001)
        if (extra === 'item') put(w, ITEM_FILE, ITEMS, NOW + 1000)
        if (extra === 'ci' || extra === 'gates') put(w, D1, `${LANDS(by)}${gates}`, NOW + 1001)
      },
    })
    expect([closes(w), told(w)]).toEqual([sent, after])
    expect(record(w)?.state ?? 'finished').toBe('finished')
  })
}

/** Commits of the default branch that no remote has, and what is said of a push that would take them along. */
const OWNERS = ['1a2b3c4 prices, not pushed yet', '2b3c4d5 import', '3c4d5e6 a key', '4d5e6f7 notes']
const ALONG = '4 commits of main that the remote does not have would be pushed with it: 1a2b3c4 prices, not pushed yet, 2b3c4d5 import, 3c4d5e6 a key, and 1 more'
/** Two commits that the report was written without; the last one of the branch may be the report's own (plan 2026-12-23-0010-cockpit-layout, RM-21). */
const LATER = { tip: 'cccc0000', changed: ['src/export.ts'], unread: ['bbbb000', 'aaaa000'] }
const AFTER = 'its report does not cover bbbb000, aaaa000'
const NOT_TOLD = 'git does not know main of the remote here, so what else would be pushed with it cannot be told'
for (const [name, given, why, isMendable = false] of [
  ['the landing line was changed in the run', { act: (w: World) => put(w, D1, LANDS('pull request'), NOW + 1001) }, 'its landing line is not as you answered it'],
  ['an answer was changed in the run', { act: (w: World) => put(w, D1, ASKED_FOR(LANDS('merge'), '## Approvals\n\n1. `npm run purge`: the cache; at most 1 GB — approved\n'), NOW + 1001) }, 'line 1 of its Approvals is not as you answered it'],
  ['an ask was made smaller in the run', { act: (w: World) => put(w, D1, LANDS('merge').replace('Keep the column order of the table', 'Keep the columns'), NOW + 1001) }, 'its asks are not as you approved them'],
  ['the report names no commit', { report: FINISHED_REPORT }, 'its report names no commit', true],
  ['the report has words in its place', { report: HEADED(FINISHED_REPORT, 'see the last commit of the branch') }, 'its report names no commit', true],
  ['code was committed after the report', { refs: { tip: 'cccc0000', changed: [`${FOLDER}/x.md`, 'src/export.ts'], unread: ['bbbb000', 'aaaa000'] } }, AFTER, true],
  ['code was committed after the report, and git cannot name it', { refs: { tip: 'cccc0000', changed: ['src/export.ts'], unread: null } }, 'its report does not cover all that its branch has', true],
  ['the branch is gone', { refs: { tip: '' } }, `git finds no commit of its branch ${HERE}`, true],
  ['code was committed after its review', { refs: { unread: ['cccc000', 'dddd000'] } }, 'its review did not read cccc000, dddd000', true],
  ['much code was committed after its review', { refs: { unread: ['a1', 'b2', 'c3', 'd4', 'e5'] } }, 'its review did not read a1, b2, c3, and 2 more', true],
  ['git does not know the commit its review names', { refs: { unread: null } }, 'git cannot say what came after b0b1b2b3, which its review names', true],
  ["the branch was made from another of the owner's", { act: (w: World) => put(w, D1, LANDS('merge').replace('**From:** main', '**From:** feat/base'), NOW + 1001) }, 'its branch was made from feat/base, not from main'],
  ['the checkout is on another branch', { act: (w: World) => (w.detect = detect({ branch: 'main' })) }, `this checkout is on main, not on ${HERE}`],
  ['another plan that is approved is still to be built on its branch', { act: (w: World) => put(w, SECOND, ON(HERE, PLAN_TEXT.replace('# Export orders to CSV', '# Other plan').replace(/ \(done\)/g, '')), NOW + 5) }, '"Other plan" is approved and still to be built on its branch'],
  ['another build is in hand here', { act: (w: World) => put(w, SECOND, ON(HERE, BUILT_OTHER), NOW + 5) }, 'this checkout has a build in hand: "Other plan"'],
  ["its push would take commits of the owner's along that the remote lacks (F3.302)", { by: 'pull request', refs: { along: OWNERS } }, ALONG],
  ['git cannot say what its push would take along (F3.302)', { by: 'pull request', refs: { along: null } }, NOT_TOLD],
] as [string, Record<string, unknown>, string, boolean?][]) {
  test(`landing by itself: ${name}: nothing is sent, and the row says why with the buttons (D8)`, async ($, on) => {
    const w = await endsRun($, on, given)
    expect([closes(w), told(w), w.clears]).toEqual([[], isMendable ? TO_MEND(why) : NOT_LANDED(why), 1])
    expect(w.notices.at(-1)).toBe(KEPT_SAID(why, isMendable))
    // Nothing looks again: it is the owner's now.
    await w.clock.advance(3 * 60_000)
    expect(closes(w)).toEqual([])
  })
}

test('landing by itself: git is asked for the code after the review up to the last commit, less what the default branch and the plans bring (E3.04)', async ($, on) => {
  const w = await endsRun($, on)
  expect(closes(w)).toEqual([OWN_CLOSE()])
  expect(w.branch.logs).toEqual([`--no-merges --format=%h b0b1b2b3..${TIP} --ignore-missing --not refs/heads/main refs/remotes/origin/main -- . :(exclude)docs/dforge`])
})

// ---- What is known against the landing before the run begins (plan 2026-12-22-2350-what-lands, D11a) ----

const LANDS_BY = (text: string, by = 'merge') => text.replace(/(\*\*Approved:\*\* \S+)/, `$1\n**Lands by:** ${by}`)
const WONT = (why: string) => `▲ As things stand its branch will not land by itself: ${why}.`
/** The same in the words of a background session's start. */
const WONT_LOG = (why: string) => `"${CSV}" will not land by itself after its report, as things stand: ${why}.`
/** What the line at a run's start says against its landing. */
const WONT_START = (w: World) => w.terms.map(one => /^this run lands nothing by itself as things stand: (.*)\. It may take /.exec(one)?.[1] ?? null)
for (const [name, text, copy, why] of [
  ['a merge beside a gate on CI', `${LANDS('merge', UNMARKED)}${ON_CI_GATE}`, {}, 'the gate "Lint" runs on CI, and a merge waits for none'],
  ["a branch made from another of the owner's", LANDS('merge', UNMARKED).replace('**From:** main', '**From:** feat/base'), {}, 'its branch was made from feat/base, not from main'],
  ['no landing line', LANDS(null, UNMARKED), {}, 'its plan has no "Lands by" line'],
  ["a merge on a branch of the owner's", LANDS_BY(UNMARKED), {}, `it is built on ${HERE}, a branch of yours`],
  ['no default branch that is known', LANDS('merge', UNMARKED), { defaultBranch: null }, 'the default branch is not known here'],
  ['a branch made from the default one', LANDS('merge', UNMARKED), {}, null],
  ['no branch yet, on the default one', LANDS_BY(UNMARKED), { branch: 'main' }, null],
  ['a pull request beside a gate on CI', `${LANDS('pull request', UNMARKED)}${ON_CI_GATE}`, {}, null],
  ["a branch to be kept, the owner's own", LANDS_BY(UNMARKED, 'keep'), {}, null],
  ["no landing line, on a branch of the owner's, where none is asked for", UNMARKED, {}, null],
] as [string, string, Record<string, unknown>, string | null][]) {
  test(`start: ${name}: the question and the transcript ${why === null ? 'say nothing of the landing' : 'say that it will not land by itself, and why'} (A3.210)`, async ($, on) => {
    const w = await runSession($, on, { files: { [D1]: text }, tokens: 100_000, detect: detect(copy) })
    const pane = await asked($, w)
    const rows = (await askText(pane)).join(' ')
    expect([rows.includes('[Start]'), rows.includes('will not land by itself')]).toEqual([true, why !== null])
    if (why !== null) expect(rows).toContain(WONT(why))
    // A landing is promised only where the plan's line asks for one.
    expect(rows.includes("the branch lands as the plan's line says")).toBe(why === null && /\*\*Lands by:\*\* (?:merge|pull request)/.test(text))
    await pane.press({ key: 'run-start' })
    await w.clock.advance(SETTLE)
    expect([record(w)?.state, WONT_START(w)]).toEqual(['running', [why]])
  })
}

for (const [name, text, over, range] of [
  ['a branch made from the default one', LANDS('pull request', UNMARKED), {}, 'abc1234'],
  ['no branch yet', LANDS_BY(UNMARKED, 'pull request'), { branch: 'main' }, 'refs/heads/main'],
] as [string, string, Record<string, unknown>, string][]) {
  test(`start: a pull request that would push commits of the owner's along, ${name}: the question and the line at the start say so (F3.302)`, async ($, on) => {
    const w = await runSession($, on, { files: { [D1]: text }, tokens: 100_000, detect: detect(over) })
    const git = branchIs(w, { along: OWNERS.slice(0, 1) })
    const why = '1 commit of main that the remote does not have would be pushed with it: 1a2b3c4 prices, not pushed yet'
    const pane = await asked($, w)
    expect((await askText(pane)).join(' ')).toContain(WONT(why))
    await pane.press({ key: 'run-start' })
    await w.clock.advance(SETTLE)
    expect([record(w)?.state, WONT_START(w)]).toEqual(['running', [why]])
    expect([...new Set(git.logs)]).toEqual([`--format=%h %s refs/remotes/origin/main..${range} --`])
  })
}

test('landing by itself: kept for what its push would take along, a press of Pull request is the word for it: the session is asked nothing of it again (F3.302)', async ($, on) => {
  const w = await endsRun($, on, { by: 'pull request', refs: { along: OWNERS } })
  setRuns(w, {})
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(READ_AGAIN)
  await pressKey(pane, w, 'land-pr')
  expect(closes(w)).toEqual([CLOSE_HERE(PR_CLOSE)])
  await says($, w, 'busy')
  await mainStep($)
  expect(w.said().filter(one => one.includes('would be pushed'))).toEqual([])
})

test('start: the command says at once that a run of another session is on here, and starts nothing (A3.210)', async ($, on) => {
  const w = await runSession($, on, { files: { [D1]: LANDS('merge', UNMARKED), [SECOND]: OTHER('Other plan') }, tokens: 100_000 })
  setRuns(w, { '/repo': { ...RUN, plan: SECOND, owner: 'other', stampedAt: w.clock.now() } })
  expect(await answered($, `run ${D1}`)).toBe('Auto run not started: A run is on in another session.')
  await w.clock.advance(2 * SETTLE)
  expect([w.clears, w.logs, record(w).owner]).toEqual([0, [], 'other'])
})

/** The plan of a worktree, with what its landing goes by; the main checkout as `main` says. */
async function standsThere($: any, on: any, main: Record<string, unknown> = {}, changes: string[] = []) {
  const lined = (text: string) => text.replace('**Branch:** dforge/export-csv', '**Branch:** dforge/export-csv\n**From:** main at abc1234\n**Lands by:** merge')
  on('vcs.status', { path: /./ }, (_: unknown, e: any) => (e.path.replace(/\\/g, '/').includes('/.claude/worktrees/') ? CLEAN : uncommitted(...changes)))
  const w = await runSession($, on, { tokens: 100_000 })
  inWorktree(w)
  for (const at of ['/repo', WORKTREE]) w.files[`${at}/${D1}`] = { text: lined(WT_MAIN()), mtimeMs: NOW + 1 }
  placedAt(w, WORKTREE, detect({ mainRoot: '/repo', branch: 'main', ...main }))
  return w
}
for (const [name, main, changes, why] of [
  ['has an uncommitted change', {}, ['src/a.ts'], 'the main checkout has 1 uncommitted change: src/a.ts'],
  ['is on another branch', { branch: 'fix/tax' }, [], 'the main checkout is on fix/tax, not main'],
  ['is on another branch, with no remote', { branch: 'fix/tax', remote: null, defaultBranch: null }, [], 'the main checkout is on fix/tax, not main'],
  ['is free', {}, [], null],
] as [string, Record<string, unknown>, string[], string | null][]) {
  test(`start: in a worktree whose main checkout ${name}: ${why === null ? 'nothing is said' : 'the question says so, and the transcript as the run starts'} (A3.210)`, async ($, on) => {
    const w = await standsThere($, on, main, changes)
    const rows = (await askText(await asked($, w))).join(' ')
    expect([rows.includes('[Start]'), rows.includes(why === null ? 'will not land by itself' : WONT(why))]).toEqual([true, why !== null])
    expect(await answered($, `run ${WORKTREE}/${D1}`)).toContain('Auto run starting')
    await w.clock.advance(2 * SETTLE)
    expect([record(w)?.state ?? recordAt(w, WORKTREE)?.state, WONT_START(w)]).toEqual(['running', [why]])
  })
  test(`start: a background session for a plan whose main checkout ${name}: ${why === null ? 'nothing more is said' : 'the words of its start say it'} (A3.210)`, async ($, on) => {
    const w = await standsThere($, on, main, changes)
    placedAt(w, '/repo', detect({ mainRoot: '/repo', branch: 'main', ...main }))
    const said = await answered($, `run ${D1}`)
    expect([w.bgCalls.length, said.includes('Background session 5f3a9c1e started')]).toEqual([1, true])
    expect(said.split('stops it.')[1]).toBe(why === null ? '' : ` ${WONT_LOG(why)}`)
  })
}

for (const [name, text, built, said] of [
  ["on a branch of the owner's", LANDS_BY(UNMARKED), LANDS_BY(ON(HERE, BUILT(PLAN_TEXT))), `"${CSV}" is not landed: it is built on ${HERE}, a branch of yours.`],
  ['with no landing line', LANDS(null, UNMARKED), LANDS(null), KEPT_SAID('its plan has no "Lands by" line')],
  ["with none on a branch of the owner's", UNMARKED, ON(HERE, BUILT(PLAN_TEXT)), null],
] as [string, string, string, string | null][]) {
  test(`landing by itself: a plan built ${name} lands nothing, and the run's end ${said === null ? 'has no word of it' : 'says so'} (A3.210)`, async ($, on) => {
    const w = await started($, on, { files: { [D1]: text }, tokens: 100_000 })
    branchIs(w)
    await turn($, w, 'Verified.', 'answer', () => {
      put(w, D1, built, NOW + 1000)
      put(w, REPORT, GREEN, NOW + 1000)
    })
    await w.clock.advance(SETTLE)
    expect([closes(w), w.notices]).toEqual([[], [`dforge auto run finished${said === null ? '' : `. ${said}`}`]])
  })
}

test("landing by itself: commits after the report that touch only the plan's folder do not hold it (D8)", async ($, on) => {
  const w = await endsRun($, on, { refs: { tip: 'cccc0000', changed: [`${FOLDER}/2026-12-10-export-csv.verify.md`] } })
  expect(closes(w)).toEqual([OWN_CLOSE()])
})

/** A run begun beside a changed file of the owner's; its last turn leaves `left` uncommitted. */
const besideTheirs = async ($: any, on: any, refs: Partial<Branch> = {}, left: string[] = [], act: (w: World) => void = () => {}) =>
  endsRun($, on, { refs, status: uncommitted('config/key.ts'), act: w => (act(w), (w.status = left.length === 0 ? CLEAN : uncommitted(...left))) })
const SWEPT = 'its commits hold config/key.ts, which had uncommitted changes of yours'

for (const [name, refs, why] of [
  ["a commit of its holds the owner's file", { files: ['src/a.ts', 'config/key.ts'] }, SWEPT],
  ['git does not say what its commits hold', { files: null }, 'git cannot list the files of its commits'],
  ["no commit of its holds the owner's file", { files: ['src/a.ts', 'config/keys.ts'] }, null],
] as [string, Partial<Branch>, string | null][]) {
  test(`landing by itself: beside a file that was the owner's as the run began, ${name}: ${why === null ? 'it lands' : 'nothing is sent, and the row says why'} (B3.92, F3.56, D3.03)`, async ($, on) => {
    const w = await besideTheirs($, on, refs)
    expect([closes(w), told(w)]).toEqual(why === null ? [[OWN_CLOSE()], LANDING_VIEW] : [[], NOT_LANDED(why)])
    // Asked from the commit on that the run began at: what the branch held before is not its own.
    expect(w.branch.logs.at(-1)).toBe(`--no-merges --no-renames --name-only --format= -z ${TIP} --ignore-missing --not refs/heads/main refs/remotes/origin/main a1b2c3d4e5f60718`)
  })
}

/** A run beside a changed file of the owner's stops; a commit of its took that one, and the owner changes another, which the run had made. Then they go on by the press `key`. */
async function goesOnBeside($: any, on: any, key: string, act: (w: World) => void = () => {}) {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) }, tokens: 100_000, status: uncommitted('config/key.ts') })
  const git = branchIs(w)
  await turn($, w, 'Auto run stopped: look at the export.', 'answer', () => (w.status = uncommitted('src/half.ts')))
  w.status = uncommitted('src/half.ts', 'src/export.ts')
  w.detect = detect({ revision: 'c0c1c2c3' })
  act(w)
  const pane = await asked($, w)
  await pane.press({ key })
  await w.clock.advance(SETTLE)
  return { w, git }
}
const BOTH_THEIRS = [{ since: 'a1b2c3d4e5f60718', files: ['config/key.ts'] }, { since: 'c0c1c2c3', files: ['src/export.ts'] }]

for (const [way, key] of [
  ['a fresh session', 'run-fresh'],
  ['the same session', 'run-here'],
] as const) {
  test(`landing by itself: a commit's hold on the owner's file is remembered over a stop, and what they changed meanwhile counts from there on, in ${way} (D3.03)`, async ($, on) => {
    const { w, git } = await goesOnBeside($, on, key)
    expect(record(w).theirs).toEqual(BOTH_THEIRS)
    const inner = w.onProc!
    // What the branch holds of the owner's second file is from before their change.
    w.onProc = argv => (argv.includes('--name-only') && argv.at(-1) === 'c0c1c2c3' ? { exitCode: 0, stdout: '', stderr: '' } : inner(argv))
    git.files = ['src/export.ts', 'config/key.ts']
    await turn($, w, 'Verified.', 'answer', () => {
      w.status = CLEAN
      put(w, D1, LANDS('merge'), NOW + 1000)
      put(w, REPORT, GREEN, NOW + 1000)
    })
    await w.clock.advance(SETTLE)
    expect([closes(w), told(w)]).toEqual([[], NOT_LANDED(SWEPT)])
  })
}

test("landing by itself: what the owner changed over a stop is on record before the conversation is cleared: a terminal closed just then forgets none of it (D3.03)", async ($, on) => {
  let atClear: unknown = null
  await goesOnBeside($, on, 'run-fresh', w => (w.onClear = async () => void (atClear = record(w).theirs)))
  expect(atClear).toEqual(BOTH_THEIRS)
})

/** A run whose sessions write files themselves: `earlier` in its first one, `last` in the one that reports; `left` is uncommitted as it ends. */
async function writesFiles($: any, on: any, { earlier = [], last = [], left = [], report = GREEN, given = {} }: { earlier?: string[]; last?: string[]; left?: string[]; report?: string; given?: Given }) {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) }, tokens: 100_000, ...given })
  branchIs(w)
  const session = async (paths: string[], answer: string, act: () => void) => {
    await says($, w, 'busy')
    await mainStep($)
    for (const path of paths) await edits($, w, path, 'x', { tool: 'Write', file_path: `/repo/${path}`, content: 'x' })
    act()
    await turnEnd($, { ...TURN, answer })
    await says($, w, 'idle')
    await w.clock.advance(SETTLE)
  }
  if (earlier.length > 0) await session(earlier, READY, () => builds(w, LANDS('merge', PLAN_TEXT)))
  await session(last, 'Verified.', () => {
    put(w, D1, LANDS('merge'), NOW + 1000)
    put(w, REPORT, report, NOW + 1000)
    w.status = uncommitted(...left)
  })
  await w.clock.advance(SETTLE)
  return w
}
const ZIP = 'src/export/zip.ts'
const LIES = (path: string) => `"${CSV}" lands without what lies uncommitted where it was built: ${path}.`

for (const [name, given, why] of [
  ['one that its last session wrote', { last: [ZIP], left: [ZIP, 'notes.md'] }, `${ZIP} is not committed where it was built`],
  ['two that an earlier session and the last one wrote', { earlier: ['src/gen/api.ts'], last: [ZIP], left: [ZIP, 'src/gen/'] }, `${ZIP}, src/gen/api.ts are not committed where it was built`],
  ["one that the report's evidence names", { left: ['tests/export.test.ts'], report: GREEN.replace('| done and checked | a |', '| done and checked | `tests/export.test.ts` passes |') }, 'tests/export.test.ts is not committed where it was built'],
] as [string, Parameters<typeof writesFiles>[2], string][]) {
  test(`landing by itself: a file of the work that no commit holds, ${name}: nothing is sent (E3.105)`, async ($, on) => {
    const w = await writesFiles($, on, given)
    expect([closes(w), told(w), w.notices.at(-1)]).toEqual([[], TO_MEND(why), KEPT_SAID(why)])
  })
}

const LOCK = 'package-lock.json'
for (const [name, wrote, view, notices] of [
  ['is what the branch needs once a session of the run wrote it: nothing is sent', [LOCK], TO_MEND(`${LOCK} is not committed where it was built`), []],
  ['is named, and holds nothing, while none did', [], LANDING_VIEW, [LIES(LOCK)]],
] as [string, string[], object, string[]][]) {
  test(`landing by itself: a file that the set-up of a new worktree left uncommitted ${name} (E3.105, D3.06)`, async ($, on: any) => {
    on('vcs.status', { path: /./ }, (_: unknown, e: any) => (e.path.replace(/\\/g, '/').includes('/.claude/worktrees/') ? uncommitted(LOCK) : CLEAN))
    const w = await reportsThere($, on, () => {}, { given: { env: { HOME, CLAUDE_CONFIG_DIR: '', CLAUDE_JOB_DIR: 'C:\\jobs\\1' } }, wrote })
    expect([recordAt(w, WORKTREE).setUp, told(w), closes(w).length, w.logs.filter(one => one.includes('uncommitted'))]).toEqual([[LOCK], view, notices.length, notices])
  })
}

/** A run that stopped in a process which is gone, its last session's files uncommitted, goes on here and reports; `left` is uncommitted then. */
async function goesOnFromGone($: any, on: any, leftFiles: string[], left: string[], files: Record<string, string> = {}) {
  const w = await runSession($, on, { files: { [D1]: LANDS('merge', UNMARKED), ...files }, status: uncommitted('config/key.ts', ...leftFiles) })
  setRuns(w, { '/repo': { ...DEAD, state: 'stopped', kind: 'closed', ownerFiles: ['config/key.ts'], leftFiles: ['config/key.ts', ...leftFiles] } })
  putLanding(w)
  branchIs(w)
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  await turn($, w, 'Verified.', 'answer', () => {
    put(w, D1, LANDS('merge'), NOW + 1000)
    put(w, REPORT, GREEN, NOW + 1000)
    w.status = uncommitted('config/key.ts', ...left)
  })
  await w.clock.advance(SETTLE)
  return w
}

const BIG_GEN = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`src/gen/f${100 + i}.ts`, 'x']))
for (const [name, leftFiles, left, files, why] of [
  ['a file', [ZIP], [ZIP, 'notes.md'], {}, `${ZIP} is not committed where it was built`],
  ['a folder too big to list', ['src/gen/'], ['src/gen/', 'notes.md'], BIG_GEN, 'src/gen/f100.ts, src/gen/f101.ts, src/gen/f102.ts, and 198 more are not committed where it was built'],
] as [string, string[], string[], Record<string, string>, string][]) {
  test(`landing by itself: ${name} that a session left in a process which is gone, and that no commit holds at the end: nothing is sent (E3.105)`, async ($, on) => {
    const w = await goesOnFromGone($, on, leftFiles, left, files)
    expect([closes(w), told(w)]).toEqual([[], TO_MEND(why)])
  })
}

test('landing by itself: with all of that committed or put away the branch lands, beside what the owner had open and what they made since (E3.105, D3.18)', async ($, on) => {
  const w = await goesOnFromGone($, on, [ZIP], ['notes.md'])
  expect([closes(w), told(w)]).toEqual([[OWN_CLOSE()], LANDING_VIEW])
})

test('landing by itself: what no session of the run wrote holds nothing, though it lay there as the run stopped in this same process (D3.18)', async ($, on) => {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) }, tokens: 100_000 })
  branchIs(w)
  await turn($, w, 'Auto run stopped: look at the export.', 'answer', () => (w.status = uncommitted('notes.md')))
  expect(record(w).leftFiles).toEqual(['notes.md'])
  const pane = await asked($, w)
  await pane.press({ key: 'run-fresh' })
  await w.clock.advance(SETTLE)
  await turn($, w, 'Verified.', 'answer', () => {
    put(w, D1, LANDS('merge'), NOW + 1000)
    put(w, REPORT, GREEN, NOW + 1000)
  })
  await w.clock.advance(SETTLE)
  expect([closes(w), told(w), w.logs.filter(one => one.includes('uncommitted'))]).toEqual([[OWN_CLOSE()], LANDING_VIEW, [LIES('notes.md')]])
})

test('landing by itself: any other file that lies uncommitted is named and holds nothing; what was the owner\'s is not even named (D3.18)', async ($, on) => {
  const report = GREEN.replace('## Review', '## Not in scope, noticed\n\n- src/gen/api.ts is new here.\n\n## Review')
  const w = await writesFiles($, on, { last: [ZIP, 'docs/dforge/work/orders/design.md'], left: ['config/key.ts', 'src/gen/api.ts', 'docs/dforge/work/orders/design.md'], report, given: { status: uncommitted('config/key.ts') } })
  expect([closes(w), told(w)]).toEqual([[OWN_CLOSE()], LANDING_VIEW])
  expect(w.logs.filter(one => one.includes('uncommitted'))).toEqual([LIES('src/gen/api.ts, docs/dforge/work/orders/design.md')])
  // Brought up to date, it says so no second time.
  await lands($, w, UP)
  expect([closes(w).length, w.logs.filter(one => one.includes('uncommitted')).length]).toEqual([2, 1])
})

test('landing by itself: with nothing uncommitted nothing is said, and what cannot be read lands nothing (E3.105)', async ($, on) => {
  const w = await writesFiles($, on, { last: [ZIP] })
  expect([closes(w), w.logs.filter(one => one.includes('uncommitted'))]).toEqual([[OWN_CLOSE()], []])
  await lands($, w, UP, () => (w.status = { unknown: 'git failed' } as any))
  expect([closes(w).length, told(w)]).toEqual([1, NOT_LANDED('what is uncommitted where it was built cannot be read')])
})

// ---- What every Close is told of its branch (plan 2026-12-22-2350-what-lands, D7) ----

/** What a session is told at the first step of its Close: pressed in the pane by `key`, or typed. */
async function closesHere($: any, on: any, { by = 'merge', key = 'land-merge', typed = null, files = {}, refs = {}, act = () => {} }: { by?: string; key?: string; typed?: string | null; files?: Record<string, string>; refs?: Partial<Branch>; act?: (w: World) => void } = {}) {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS(by), [REPORT]: GREEN, ...files }, { status: CLEAN, shellAnswer: DONE })
  putLanding(w)
  const git = branchIs(w, refs)
  act(w)
  await w.clock.advance(READ_AGAIN)
  if (typed === null) await pressKey(pane, w, key)
  else await ownerTypes($, typed)
  await says($, w, 'busy')
  await mainStep($)
  const said = w.said().filter(one => one.startsWith(closeWhereWords('/repo')))
  expect(said.length).toBe(1)
  return { w, git, said: said[0]!.slice(closeWhereWords('/repo').length + 1).replace(/`[^`]*\/skills\//g, '`…/') }
}
const RULES = 'Read `…/planning/worktree.md`, "Close it", first, and look before each step: a Close that broke off may have done a part.'
const PR_STEP = 'Its pull request is the step of that name in §3 of `…/verifying/landing.md`: push, open it, write its line into the plan.'
const ASK_FIRST = (...doubts: string[]) => `${RULES} The cockpit sees what the owner may not know: ${doubts.join('; ')}. Say so and ask them before you land anything.`
const UP_FIRST = 'main has commits that the branch lacks: first bring the branch up to date as §2 of `…/verifying/landing.md` says, its gates too; once they pass land it in this same turn, else land nothing and say why.'

/** What the plan's file keeps of a run that was begun beside a changed file of the owner's. */
const BESIDE_THEIRS = { theirs: [{ since: 'aaa', files: ['config/key.ts'] }] }
const SWEPT_NOTE = 'its commits hold config/key.ts, which the owner had changed and not committed'

for (const [name, given, want] of [
  ['nothing is seen against it: the rules alone, by their whole path (E3.154, E3.164)', {}, RULES],
  ['code was committed after the report (E3.104)', { refs: LATER }, ASK_FIRST(AFTER)],
  ['code was committed after the review that its report names, and the report covers it (E3.04)', { refs: { unread: ['1a2b3c4', '2b3c4d5'] } }, ASK_FIRST('its review did not read 1a2b3c4, 2b3c4d5')],
  ["only the plan's own folder was (E3.104)", { refs: { tip: 'cccc0000', changed: [REPORT] } }, RULES],
  ['a typed Close, the same (E3.104)', { typed: CLOSE_HERE('merge'), refs: LATER }, ASK_FIRST(AFTER)],
  ['the card has told the owner of it already', { refs: LATER, act: (w: World) => putLanding(w, { landing: { ...TO_MEND(AFTER), at: w.clock.now() } }) }, RULES],
  ['the default branch has moved (E3.156, D3.35)', { refs: { lacks: ['refs/heads/main'] } }, `${RULES} ${UP_FIRST}`],
  ["it has moved here alone, for a pull request (D3.35)", { by: 'pull request', key: 'land-pr', refs: { lacks: ['refs/heads/main'] } }, `${RULES} ${PR_STEP}`],
  ["it has moved on the remote, for a pull request (D3.35)", { by: 'pull request', key: 'land-pr', refs: { lacks: ['refs/remotes/origin/main'] } }, `${RULES} ${PR_STEP} ${UP_FIRST}`],
  ["its push would take commits of the owner's along, and no card said so (F3.302)", { by: 'pull request', key: 'land-pr', refs: { along: OWNERS } }, ASK_FIRST(ALONG).replace(RULES, `${RULES} ${PR_STEP}`)],
  ["its branch was made from another plan's, for a pull request: what lies before it is not called the default branch's (F3.302)", { by: 'pull request', key: 'land-pr', files: { [D1]: LANDS('pull request').replace('**From:** main', '**From:** dforge/base') }, refs: { along: OWNERS } }, ASK_FIRST('its branch was made from dforge/base, not from main').replace(RULES, `${RULES} ${PR_STEP}`)],
  ['commits of the default branch are here alone, for a merge (F3.302)', { refs: { along: OWNERS } }, RULES],
  ['its branch was made from another one (E3.166)', { files: { [D1]: LANDS('merge').replace('**From:** main', '**From:** feat/base') } }, ASK_FIRST('its branch was made from feat/base, not from main')],
  ['another approved plan still needs the branch (E3.167)', { typed: CLOSE_HERE('merge'), files: { [SECOND]: ON(HERE, PLAN_TEXT.replace('# Export orders to CSV', '# Other plan').replace(/ \(done\)/g, '')) } }, ASK_FIRST('"Other plan" is approved and still to be built on its branch')],
  ['a file that its report rests on is in no commit (E3.105)', { files: { [REPORT]: GREEN.replace('| done and checked | a |', '| done and checked | `tests/a.test.ts` passes |') }, act: (w: World) => (w.status = uncommitted('tests/a.test.ts', 'notes.md')) }, `${ASK_FIRST('tests/a.test.ts is not committed where it was built')} Not committed where it was built, and so not in the branch: notes.md. Name that in your message and leave it as it is; it holds nothing up.`],
  ["its commits hold a file that was the owner's (B3.92, F3.56, D3.03)", { refs: { files: ['src/a.ts', 'config/key.ts'] }, act: (w: World) => putLanding(w, BESIDE_THEIRS) }, ASK_FIRST(SWEPT_NOTE)],
  ['the card has told the owner of that file already', { refs: { files: ['src/a.ts', 'config/key.ts'] }, act: (w: World) => putLanding(w, { ...BESIDE_THEIRS, landing: { ...NOT_LANDED(SWEPT), at: w.clock.now() } }) }, RULES],
  ["its commits hold none of the owner's files", { refs: { files: ['src/a.ts'] }, act: (w: World) => putLanding(w, BESIDE_THEIRS) }, RULES],
  ['it is a part of a design', { files: { [D1]: LANDS('merge').replace('**Approved:**', '**Design:** docs/dforge/work/orders/design.md · part 2 of 3\n**Approved:**') } }, `${RULES} It is a part of a design: when it is the last one to land, take "The last part to land" of \`…/planning/parts.md\` too.`],
  ['git does not answer', { act: (w: World) => (w.onProc = () => ({ exitCode: null, stdout: '', stderr: 'timed out' })) }, RULES],
] as [string, Parameters<typeof closesHere>[2], string][]) {
  test(`close: what a session is told when ${name}`, async ($, on) => {
    const { w, said } = await closesHere($, on, given)
    expect(said).toBe(want)
    // The words are there as the first request goes out, and the prompt is as it was.
    expect([w.saidAtRequest.at(-1), prompts(w).length]).toEqual([w.said().length, given?.typed ? 0 : 1])
  })
}

test('close: a look that takes longer than five seconds is given up, and the session is told to look itself (E3.104, E3.156)', async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: GREEN }, { status: CLEAN })
  putLanding(w)
  branchIs(w, { ...LATER, lacks: ['refs/heads/main'] })
  await w.clock.advance(READ_AGAIN)
  await pressKey(pane, w, 'land-merge')
  await says($, w, 'busy')
  w.hold = new Promise(() => undefined)
  const step = mainStep($)
  await w.clock.advance(5000)
  await step
  const said = w.said().filter(one => one.startsWith(closeWhereWords('/repo'))).map(one => one.replace(/`[^`]*\/skills\//g, '`…/'))
  expect(said).toEqual([`${closeWhereWords('/repo')} ${RULES} The cockpit could not look at the branch in time: look yourself. When code was committed after the commits that the report's Head and Reviewed lines name, say so and ask the owner before you land anything. When the default branch has commits that the branch lacks, ${UP_FIRST.replace('main has commits that the branch lacks: ', '')}`])
})

test("close: after a run that kept its branch for another reason, a press still tells of the owner's file in it (B3.92, F3.56, D3.03)", async ($, on) => {
  const w = await endsRun($, on, { report: GAP_REPORT, status: uncommitted('config/key.ts'), refs: { files: ['src/a.ts', 'config/key.ts'] }, act: w => (w.status = CLEAN) })
  expect(told(w)).toEqual({ state: 'kept', why: 'ask 2 is not done' })
  // The cockpit drops the record of a run whose plan has its report.
  setRuns(w, {})
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(READ_AGAIN)
  await pressKey(pane, w, 'land-merge')
  await says($, w, 'busy')
  await mainStep($)
  expect(w.said().filter(one => one.includes(SWEPT_NOTE)).length).toBe(1)
})

test('close: a plan whose files stand on its branch alone, another one being out, is read there (E3.104, E3.156)', async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: GREEN }, { status: uncommitted('src/theirs.ts') })
  putLanding(w)
  await w.clock.advance(READ_AGAIN)
  putLanding(w, { landing: { state: 'kept', why: 'ask 2 is not done', at: w.clock.now() } })
  // Git took the plan's folder along as the checkout went back to main.
  for (const path of [D1, REPORT]) delete w.files[`/repo/${path}`]
  w.detect = MAIN_COPY
  const git = branchIs(w, { ...LATER, lacks: ['refs/heads/main'] })
  const inner = w.onProc!
  const files: Record<string, string> = { [D1]: LANDS('merge'), [REPORT]: GREEN }
  w.onProc = argv => (argv[1] === 'show' ? ((text => (text === undefined ? { exitCode: 128, stdout: '', stderr: '' } : { exitCode: 0, stdout: text, stderr: '' }))(files[argv[2]!.replace(`refs/heads/${HERE}:`, '')])) : inner(argv))
  await w.clock.advance(READ_AGAIN)
  await pressKey(pane, w, `land-merge-${CSV_PIECE}`)
  expect(prompts(w)).toEqual([`${CLOSE_HERE('merge')}\n${GO_THERE(HERE)}`])
  await says($, w, 'busy')
  await mainStep($)
  const said = w.said().find(one => one.startsWith(closeWhereWords('/repo')))!.replace(/`[^`]*\/skills\//g, '`…/')
  // What lies uncommitted here is not where it was built.
  expect(said).toBe(`${closeWhereWords('/repo')} ${ASK_FIRST(AFTER)} ${UP_FIRST}`)
  expect(git.asked).toEqual(['refs/heads/main', 'refs/remotes/origin/main'])
})

test('close: Pull request without a remote is refused under the buttons, and Merge goes in (A3.210)', async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: GREEN }, { detect: detect({ mainRoot: '/repo', remote: null, defaultBranch: null }), tokens: 400_000 })
  await pressKey(pane, w, 'land-pr')
  expect([await cardText(pane, 'plans'), prompts(w), w.clears]).toEqual([expect.stringContaining('× Not landed: there is no remote to push its branch to.'), [], 0])
  await pressKey(pane, w, 'land-merge')
  expect(prompts(w)).toEqual([CLOSE_HERE('merge')])
})

test('close: "It is merged" is held against the remote before the plan reads as landed (E3.168)', async ($, on) => {
  const { said, git } = await closesHere($, on, { by: 'pull request', key: 'land-merged', files: { [D1]: PR_OPEN(LANDS('pull request')) }, refs: { lacks: ['refs/heads/main'], tip: 'cccc0000', changed: ['src/a.ts'] } })
  expect(said).toBe(`${RULES} Write its Landed line only when, after the pull, \`git merge-base --is-ancestor ${HERE} main\` or \`gh pr view ${HERE}\` says that it is merged; else write nothing and say so.`)
  expect([git.asked, git.logs]).toEqual([[], []])
})

test("close: a worktree's plan is looked at where it was built (E3.104, D3.35)", async ($, on) => {
  const { w, pane } = await landing($, on)
  const lined = (text: string) => text.replace('**Branch:** dforge/export-csv', '**Branch:** dforge/export-csv\n**From:** main at abc1234\n**Lands by:** merge')
  for (const at of ['/repo', WORKTREE]) put(w, `${at}/${D1}`, lined(WT_MAIN(BUILT(PLAN_TEXT))), NOW + 20)
  put(w, `${WORKTREE}/${REPORT}`, GREEN, NOW + 20)
  branchIs(w, { ...LATER, lacks: ['refs/heads/main'] })
  await w.clock.advance(2 * READ_AGAIN)
  await pressKey(pane, w, 'land-merge')
  await says($, w, 'busy')
  await mainStep($)
  const said = w.said().find(one => one.startsWith(closeWhereWords('/repo')))!.replace(/`[^`]*\/skills\//g, '`…/')
  expect(said).toBe(`${closeWhereWords('/repo')} ${ASK_FIRST(AFTER)} ${UP_FIRST}`)
})

test("close: the landing after a run has asked all this itself, and is told only what lies uncommitted (D7, D3.18)", async ($, on) => {
  const w = await endsRun($, on, { refs: { lacks: ['refs/heads/main'] }, act: w => (w.status = uncommitted('notes.md')) })
  await says($, w, 'busy')
  await mainStep($)
  expect(w.said().filter(one => one.startsWith(closeWhereWords('/repo')))).toEqual([`${closeWhereWords('/repo')} Not committed where it was built, and so not in the branch: notes.md. Name that in your message and leave it as it is; it holds nothing up.`])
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
  expect([told(w), w.notices.at(-1), claimOf(w)]).toEqual([{ state: 'landed', by: 'merge', into: 'main' }, MERGED_SAID, null])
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
  ['the main checkout stands on another branch and no remote names the default one', (w: World) => placedAt(w, WORKTREE, detect({ mainRoot: '/repo', branch: 'fix/tax', remote: null, defaultBranch: null })), 'the main checkout is on fix/tax, not main'],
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
  expect(await cardText(pane, 'plans')).toContain(`🔔 not landed ${more}`)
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

test('landing by itself: while it waits to send its prompt again it holds no claim, takes none for a turn of the owner\'s, and ends with it (D8, D9, G3.94)', async ($, on) => {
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
  expect([closes(w).length, told(w)]).toEqual([1, NOT_LANDED('you went on in its session')])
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
  expect(w.notices.at(-1)).toBe(KEPT_SAID('the gate "Lint" failed'))
})

test('landing by itself: an opened pull request waits for It is merged (DF5, D12)', async ($, on) => {
  const w = await endsRun($, on, { by: 'pull request' })
  await lands($, w, 'Pull request: https://github.com/acme/orders/pull/7', () => put(w, D1, PR_OPEN(LANDS('pull request')), NOW + 2000))
  expect([told(w), closes(w).length]).toEqual([{ state: 'pull request' }, 1])
  expect(w.notices.at(-1)).toBe(`"${CSV}": its pull request is open and its checks run now; /steward, typed in a session on its branch, watches them. Press "It is merged" in the cockpit once it is.`)
})

test('landing: a pressed Pull request that could not be opened: the card says what was done, and It is merged closes it (E3.138)', async ($, on) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('pull request'), [REPORT]: FINISHED_REPORT })
  putLanding(w, { landsBy: 'pull request' })
  await pressKey(pane, w, 'land-pr')
  put(w, D1, PR_OPEN(LANDS('pull request')).replace('/pull/7', `/pull/new/${HERE}`), NOW + 5)
  await w.clock.advance(READ_AGAIN)
  expect([await rowText(pane, 'plans'), await buttonsOf(pane)]).toEqual([expect.arrayContaining(['🔀 branch pushed', '   open its pull request']), ['It is merged']])
  expect(told(w)).toEqual({ state: 'pull request', isUnopened: true })
  await pressKey(pane, w, 'land-merged')
  expect(prompts(w).at(-1)).toBe(CLOSE_HERE('pull request, merged'))
})

test('landing by itself: why it did not land is the row\'s, and the plan has its buttons again (DF6, D12)', async ($, on) => {
  const w = await endsRun($, on)
  await lands($, w, 'The merge has a conflict.\n\nNot landed: main has a conflict in src/export.ts')
  const why = 'main has a conflict in src/export.ts'
  expect([told(w), claimOf(w), closes(w).length, w.notices.at(-1)]).toEqual([TO_MEND(why), null, 1, KEPT_SAID(why)])
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(READ_AGAIN)
  // The prompt that goes on holds the reason, which stands there once (plan 2026-12-23-0010-cockpit-layout, D3).
  expect((await cardText(pane, 'plans')).replace(/\s/g, '')).toContain(`🔔notlandedContinue${D1}:${why}Landit`.replace(/\s/g, ''))
  expect(await headline(pane, 'plans')).toBe('not landed')
  expect(await buttonsOf(pane)).toEqual(expect.arrayContaining(['Merge', 'Pull request']))
})
for (const [name, given, why] of [
  ['an ask is not done', { report: HEADED(GAP_REPORT) }, 'ask 2 is not done'],
  ['nobody else has read the change', { report: GREEN.replace(/\*\*Reviewed:\*\* .*/, '**Reviewed:** nobody, the 312 lines are small and clear') }, 'no review on record'],
  ['a gate failed', { report: HEADED(RED_REPORT) }, 'the gate "Lint" failed'],
] as [string, Record<string, unknown>, string][]) {
  test(`landing by itself: ${name}: the notice that the run has finished says that the branch is kept, and how it goes on (E3.200)`, async ($, on) => {
    const w = await endsRun($, on, given)
    expect(w.notices).toEqual([`dforge auto run finished. ${KEPT_SAID(why)}`])
  })
}

for (const by of ['keep', 'merge']) {
  test(`landing by itself: a branch to be ${by === 'keep' ? 'kept' : 'merged'} is no news as the run ends (E3.200)`, async ($, on) => {
    const w = await endsRun($, on, { by })
    expect(w.notices).toEqual(['dforge auto run finished'])
  })
}

test("landing by itself: the prompt that goes on names a worktree's plan by its whole path (E3.165)", async ($, on) => {
  const w = await reportsThere($, on)
  await lands($, w, 'Not landed: main has a conflict in src/export.ts')
  expect(w.notices.at(-1)).toBe(KEPT_SAID('main has a conflict in src/export.ts', true, `${WORKTREE}/${D1}`))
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

test("landing by itself: the landing line was changed to keep in the run: the run's end says why the branch stays, as its row does (A3.81)", async ($, on) => {
  const why = 'its landing line is not as you answered it'
  const w = await endsRun($, on, { act: w => put(w, D1, LANDS('keep'), NOW + 1001) })
  expect([closes(w), told(w), w.notices]).toEqual([[], NOT_LANDED(why), [`dforge auto run finished. ${KEPT_SAID(why, false)}`]])
})
for (const [name, report, view] of [
  ['an ask not done', HEADED(GAP_REPORT), { state: 'kept', why: 'ask 2 is not done' }],
  ['a failed gate', HEADED(RED_REPORT), { state: 'open', why: 'the gate "Lint" failed' }],
] as [string, string, { state: string; why: string }][]) {
  test(`landing by itself: ${name}, the landing line changed to keep in the run: the run's end says what keeps the branch (A3.81)`, async ($, on) => {
    const w = await endsRun($, on, { report, act: w => put(w, D1, LANDS('keep'), NOW + 1001) })
    expect([closes(w), told(w), w.notices]).toEqual([[], view, [`dforge auto run finished. ${KEPT_SAID(view.why)}`]])
  })
  test(`landing by itself: ${name}, on a branch that its owner keeps: the run's end says nothing of the branch (A3.81)`, async ($, on) => {
    const w = await endsRun($, on, { by: 'keep', report })
    expect([closes(w), told(w), w.notices]).toEqual([[], view, ['dforge auto run finished']])
  })
}
test("landing by itself: with no answer of the owner's kept nothing is sent, and the notice of the run's end says why (D7)", async ($, on) => {
  const w = await endsRun($, on, { act: w => delete w.files[landingAt()] })
  expect([closes(w), landingRecord(w)]).toEqual([[], null])
  expect(w.notices).toEqual([`dforge auto run finished. ${KEPT_SAID('your answer on how it lands is not kept here', false)}`])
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
  expect([await buttonsOf(pane), await cardText(pane, 'plans')]).toEqual([['Stop'], expect.stringContaining('🔀 landing merge into main')])
  putLanding(w, { landing: { ...LANDING_VIEW, at: w.clock.now() - 11 * 60_000 } })
  await w.clock.advance(READ_AGAIN)
  expect([await buttonsOf(pane), await cardText(pane, 'plans')]).toEqual([['Merge', 'Pull request'], expect.stringContaining('🔔 not landed its session ended in the middle of it')])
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

const AT_PROMPT = { state: 'waiting', why: 'a permission prompt is open' }
for (const [name, given, view] of [
  ['as it lands', {}, LANDING_VIEW],
  ['as it brings the branch up to date', { refs: { lacks: ['refs/heads/main'] } }, { state: 'moved', by: 'merge', into: 'main' }],
] as [string, Parameters<typeof endsRun>[2], object][]) {
  test(`landing by itself: its session stands at a permission prompt ${name}: every pane says so, and after a minute its owner is told, once (E3.153)`, async ($, on) => {
    const w = await endsRun($, on, given)
    await says($, w, 'busy')
    await mainStep($)
    expect(told(w)).toEqual(view)
    await says($, w, 'waiting', 'permission prompt')
    expect([told(w), w.notices]).toEqual([AT_PROMPT, ['dforge auto run finished']])
    await w.clock.advance(60_000)
    expect([told(w), w.notices.slice(1)]).toEqual([AT_PROMPT, [`"${CSV}" waits to land: a permission prompt is open.`]])
    await w.clock.advance(5 * 60_000)
    expect(w.clock.now() - landingRecord(w).landing.at).toBeLessThanOrEqual(60_000)
    await says($, w, 'busy')
    await w.clock.advance(60_000)
    expect([told(w), w.notices.length]).toEqual([view, 2])
  })
}

test('landing by itself: a permission prompt that is answered within the minute is told to nobody; nor is one of a turn that is not the landing\'s (E3.153)', async ($, on) => {
  const w = await endsRun($, on, { act: w => claimsIt(w) })
  await says($, w, 'waiting', 'permission prompt')
  await w.clock.advance(61_000)
  expect(told(w)).toEqual({ state: 'waiting', why: 'a dialog is open: answer it first' })
  await says($, w, 'idle')
  delete w.files[MERGE_CLAIM]
  await w.clock.advance(60_000)
  await says($, w, 'busy')
  await mainStep($)
  await says($, w, 'waiting', 'permission prompt')
  await w.clock.advance(30_000)
  await says($, w, 'busy')
  await w.clock.advance(60_000)
  expect([closes(w).length, told(w), w.notices]).toEqual([1, LANDING_VIEW, ['dforge auto run finished']])
  await lands($, w, 'Landed: 1a2b3c4', () => putLanded(w))
  expect([told(w).state, w.notices.at(-1)]).toEqual(['landed', MERGED_SAID])
})

test('landing by itself: a session that ends while it waits says so (D8)', async ($, on) => {
  const w = await endsRun($, on, { draft: 'and then' })
  await $.session.end({ reason: 'other', sessionId: w.sessionId, resume: { id: w.sessionId } })
  expect(told(w)).toEqual(NOT_LANDED('its session was closed'))
})

// ---- What the owner's word ends: the landing, the plan kept to follow it, a pick that has not begun (plan 2026-12-22-2350-what-lands, D8) ----

const TWO_PLANS = { [D1]: LANDS('merge', UNMARKED), [SECOND]: PLAN_TEXT.replace('# Export orders to CSV', '# Other plan').replace(/ \(done\)/g, '') }
/** A run that another plan is kept to follow, its report just written; `act` is what else that turn leaves. */
async function followed($: any, on: any, act: (w: World) => void = () => {}) {
  const w = await started($, on, { files: TWO_PLANS, tokens: 100_000 })
  setRuns(w, { '/repo': { ...record(w), then: SECOND } })
  const branch = branchIs(w)
  await turn($, w, 'Verified.', 'answer', () => {
    put(w, D1, LANDS('merge'), NOW + 1000)
    put(w, REPORT, GREEN, NOW + 1000)
    act(w)
  })
  await w.clock.advance(SETTLE)
  return Object.assign(w, { branch })
}
const STOPPED = `The landing of "${CSV}" is stopped, its branch is kept.`
const NO_LONGER = ` ${SECOND} no longer follows it.`
const WAITS_TOO = ` "Other plan" does not start by itself now: /dforge:cockpit run ${SECOND} starts it.`
const NONE_ON = 'No auto run and no landing is on here.'
/** That nothing more of the landing comes, and the other plan has no run. */
async function isOver(w: World, sent: number, why: string) {
  await passes(w, 3 * 60_000)
  expect([closes(w).length, told(w), claimOf(w), w.clears, prompts(w).filter(one => one.startsWith(`Build ${SECOND}`))]).toEqual([sent, NOT_LANDED(why), null, 1, []])
}

for (const isPaneOpen of [false, true]) {
  test(`stop: while the landing waits it ends there, with the pane ${isPaneOpen ? 'open' : 'closed'}; nothing is sent later, and the buttons are there (F3.70, G3.45)`, async ($, on) => {
    const w = await endsRun($, on, { act: w => claimsIt(w) })
    if (isPaneOpen) await answered($, '')
    await w.clock.advance(READ_AGAIN)
    expect(await answered($, 'stop')).toBe(STOPPED)
    delete w.files[MERGE_CLAIM]
    // The answer says it: no notice comes behind it.
    expect(w.notices).toEqual(['dforge auto run finished'])
    await isOver(w, 0, 'you stopped it')
    if (!isPaneOpen) await answered($, '')
    const pane = await paneOf($)
    await w.clock.advance(READ_AGAIN)
    expect(await buttonsOf(pane)).toEqual(expect.arrayContaining(['Merge', 'Pull request']))
    expect(await answered($, 'stop')).toBe(NONE_ON)
  })
}

for (const [name, follows, act, said] of [
  ['it is answered with that landing', false, w => setRuns(w, {}), STOPPED],
  ['the answer names the plan kept to follow too', true, () => {}, `${STOPPED}${NO_LONGER}`],
  ['what that turn had landed by then is told as landed', false, putLanded, `Too late to stop the landing: ${MERGED_SAID}`],
] as [string, boolean, (w: World) => void, string][]) {
  test(`stop: held back by the turn that lands and then sent at once, which cuts that turn off: ${name} (F3.70)`, async ($, on) => {
    const w = await (follows ? followed($, on) : endsRun($, on))
    await says($, w, 'busy')
    await mainStep($)
    act(w)
    await turnEnd($, { ...TURN, answer: '', reason: 'aborted', isAborted: true })
    expect(await answered($, 'stop')).toBe(said)
    // The word was heard once.
    expect(await answered($, 'stop')).toBe(NONE_ON)
  })
}

for (const [name, act, said] of [
  ['what another session lands here is stopped', async (_: any, w: World) => putLanding(w, { piece: 'theirs', title: 'Theirs', landing: { ...LANDING_VIEW, at: w.clock.now() } }), 'The landing of "Theirs" in another session is stopped: it takes no further step.'],
  ['once it was landed by hand all the same it is no word on that landing', async (_: any, w: World) => putLanded(w), NONE_ON],
  ['once its owner has gone on it is no word on that landing', async ($: any, w: World) => (await ownerTypes($, 'Which files did it touch?'), await turn($, w, 'Only src/export.ts.')), NONE_ON],
] as [string, ($: any, w: World) => Promise<void>, string][]) {
  test(`stop: after an Escape in the turn that lands, ${name} (F3.70)`, async ($, on) => {
    const w = await endsRun($, on)
    setRuns(w, {})
    await lands($, w, '', () => {}, 'aborted')
    await act($, w)
    expect(await answered($, 'stop')).toBe(said)
  })
}

test('stop: typed over the turn that brings the branch up to date, it ends the landing as that turn is over, and gives its claim back (F3.70)', async ($, on) => {
  const w = await endsRun($, on, { refs: { lacks: ['refs/heads/main'] } })
  await says($, w, 'busy')
  await mainStep($)
  w.branch.lacks = []
  await turnEnd($, { ...TURN, answer: UP })
  await says($, w, 'idle')
  expect(await answered($, 'stop')).toBe(STOPPED)
  await isOver(w, 1, 'you stopped it')
})

test('stop: what has landed by then is told as landed (F3.70)', async ($, on) => {
  const w = await followed($, on)
  await says($, w, 'busy')
  await mainStep($)
  putLanded(w)
  await turnEnd($, { ...TURN, answer: 'Merged.\n\nLanded: def5678' })
  await says($, w, 'idle')
  expect(await answered($, 'stop')).toBe(`Too late to stop the landing: ${MERGED_SAID}${NO_LONGER}`)
  await passes(w, 60_000)
  expect([told(w).state, w.clears, prompts(w).length]).toEqual(['landed', 1, 2])
})

test('stop: the plan kept to follow goes with the landing, and the answer names it (F3.70, G3.45)', async ($, on) => {
  const w = await followed($, on, w => (w.draft = 'and then'))
  expect(told(w).state).toBe('waiting')
  expect(await answered($, 'stop')).toBe(`${STOPPED}${NO_LONGER}`)
  w.draft = ''
  await isOver(w, 0, 'you stopped it')
})

// Each state of a landing, by whom it is in hand, and what the owner hears of their press.
const IN_THEIRS = `The landing of "${CSV}" in another session is stopped: it takes no further step.`
const theirsIs = (landing: Record<string, unknown>) => async ($: any, on: any) => {
  const { w, pane } = await landsHere($, on, { [D1]: LANDS('merge'), [REPORT]: GREEN })
  putLanding(w, { landing: { ...landing, at: w.clock.now() } })
  return Object.assign(w, { pane })
}
const asksOnce = async ($: any, on: any) => {
  const w = await endsRun($, on)
  await lands($, w, 'All done here.')
  await w.clock.advance(60_000)
  return w
}
for (const [name, begins, state, said] of [
  ['at work', followed, 'landing', `${STOPPED}${NO_LONGER}`],
  ['waiting', ($: any, on: any) => followed($, on, w => (w.draft = 'and then')), 'waiting', `${STOPPED}${NO_LONGER}`],
  ['asked how it ended', asksOnce, 'asked', STOPPED],
  ['at work, the record of its run gone', async ($: any, on: any) => Object.assign(await followed($, on), { isAlone: true }), 'landing', `${STOPPED}${NO_LONGER}`],
  ["another session's, at work", theirsIs(LANDING_VIEW), 'landing', IN_THEIRS],
  ["another session's, waiting", theirsIs({ state: 'waiting', why: 'the owner is typing' }), 'waiting', IN_THEIRS],
  ["another session's, asked how it ended", theirsIs({ state: 'asked', by: 'merge', into: 'main' }), 'asked', IN_THEIRS],
] as [string, ($: any, on: any) => Promise<World & { isAlone?: boolean; pane?: any }>, string, string][]) {
  test(`stop: the Stop beside a landing ends it, ${name}, and its card says so at once (F3.70; plan 2026-12-23-0010-cockpit-layout, D3, RM-17, RM-20)`, async ($, on) => {
    const w = await begins($, on)
    if (w.isAlone) setRuns(w, {})
    setPicked(w, { '/repo': D1 })
    if (w.pane === undefined) await answered($, '')
    const pane = w.pane ?? (await paneOf($))
    await w.clock.advance(READ_AGAIN)
    expect([told(w).state, await buttonsOf(pane)]).toEqual([state, ['Stop']])
    await pane.press({ key: 'run-stop' })
    await w.clock.advance(0)
    expect([w.logs.at(-1), told(w)]).toEqual([said, NOT_LANDED('you stopped it')])
    expect([await headline(pane, 'plans'), await buttonsOf(pane)]).toEqual(['not landed', ['Merge', 'Pull request']])
    const sent = prompts(w).length
    w.draft = ''
    await passes(w, 3 * 60_000)
    expect([prompts(w).length, told(w), record(w)]).toEqual([sent, NOT_LANDED('you stopped it'), null])
  })
}

test("stop: the Stop beside another session's landing leaves this one's own alone (plan 2026-12-23-0010-cockpit-layout, RM-17)", async ($, on) => {
  const w = await endsRun($, on, { act: w => (w.draft = 'and then') })
  const piece = '2026-12-01-other'
  put(w, SECOND, LANDS('merge').replace('# Export orders to CSV', '# Other plan'))
  put(w, `${FOLDER}/${piece}.verify.md`, GREEN.replace(D1, SECOND))
  putLanding(w, { piece, path: SECOND, title: 'Other plan', landing: { ...LANDING_VIEW, at: w.clock.now() } })
  setPicked(w, { '/repo': SECOND })
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(READ_AGAIN)
  await pressKey(pane, w, 'run-stop')
  expect([w.logs.at(-1), landingRecord(w, piece).landing.state, told(w).state]).toEqual(['The landing of "Other plan" in another session is stopped: it takes no further step.', 'not landed', 'waiting'])
})

for (const [name, landing, run, said, left] of [
  ['the landing has ended', NOT_LANDED('main has a conflict'), { state: 'finished', plan: D1 }, NONE_ON, NOT_LANDED('main has a conflict')],
  ["another plan's run is on here", LANDING_VIEW, { state: 'running', plan: SECOND }, IN_THEIRS, NOT_LANDED('you stopped it')],
] as [string, Record<string, unknown>, Record<string, unknown>, string, Record<string, unknown>][]) {
  test(`stop: since the Stop beside a landing was drawn ${name}: the press does only what it says, and the run stays (plan 2026-12-23-0010-cockpit-layout, RM-17)`, async ($, on) => {
    const w = await theirsIs(LANDING_VIEW)($, on)
    await w.clock.advance(READ_AGAIN)
    const theirs = { ...OLD_RUN, ...run, stampedAt: w.clock.now() }
    putLanding(w, { landing: { ...landing, at: w.clock.now() } })
    setRuns(w, { '/repo': theirs })
    await w.pane.press({ key: 'run-stop' })
    await w.clock.advance(0)
    expect([w.logs.at(-1), told(w), record(w)?.state]).toEqual([said, left, run.state])
  })
}

test("landing by itself: from the moment its plan has landed to the end of its turn, and after it, a row says what became of it (plan 2026-12-23-0010-cockpit-layout, RM-25)", async ($, on) => {
  const w = await endsRun($, on)
  await answered($, '')
  const pane = await paneOf($)
  // The next look at the other plans' landings is three seconds off.
  await w.clock.advance(READ_AGAIN + 2000)
  await says($, w, 'busy')
  await mainStep($)
  putLanded(w)
  for (const ms of [1000, 500]) await w.clock.advance(ms)
  expect(await cardText(pane, 'plans')).toContain('✅ Export orders to CSV · merged into main')
  await turnEnd($, { ...TURN, answer: 'Merged.\n\nLanded: def5678' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect(await cardText(pane, 'plans')).toContain('✅ Export orders to CSV · merged into main')
})

test("stop: pressed while the landing's turn runs, it lets that turn clean up and land nothing more (F3.70)", async ($, on) => {
  const w = await started($, on, { files: TWO_PLANS, tokens: 100_000, shellAnswer: DONE })
  setRuns(w, { '/repo': { ...record(w), then: SECOND } })
  branchIs(w)
  await turn($, w, 'Verified.', 'answer', () => {
    put(w, D1, LANDS('merge'), NOW + 1000)
    put(w, REPORT, GREEN, NOW + 1000)
  })
  await w.clock.advance(SETTLE)
  setPicked(w, { '/repo': D1 })
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(READ_AGAIN)
  await says($, w, 'busy')
  await mainStep($)
  const runs = (command: string, over: Record<string, unknown> = {}) => shell($, { command, timeout: undefined, ...over })
  expect((await runs('git merge-base --is-ancestor main dforge/x')).deny).toBe(undefined)
  await pressKey(pane, w, 'run-stop')
  expect(w.logs.at(-1)).toBe(`${STOPPED} This session still finishes its turn.${NO_LONGER}`)
  for (const command of ['git merge --ff-only dforge/x', 'git merge-base --is-ancestor origin/main dforge/x && git merge --ff-only dforge/x', 'cd /repo; git push -u origin dforge/x', 'gh pr create --base main']) {
    expect((await runs(command)).deny).toContain('the owner stopped this landing')
  }
  // An agent of that turn's is no way around it, and what puts things back goes through.
  expect((await runs('git merge dforge/x', { agentId: 'a1', tool: 'PowerShell' })).deny).toContain('the owner stopped this landing')
  for (const command of ['git merge --abort', 'git switch dforge/x', 'git status']) expect((await runs(command)).deny).toBe(undefined)
  await turnEnd($, { ...TURN, answer: 'I landed nothing.' })
  await says($, w, 'idle')
  // Nor does a turn that a command of that one wakes.
  await says($, w, 'busy')
  await mainStep($)
  expect((await runs('git push')).deny).toContain('the owner stopped this landing')
  await turnEnd($, { ...TURN, answer: 'The gates have ended.' })
  await says($, w, 'idle')
  await isOver(w, 1, 'you stopped it')
  // The next one is the owner's own.
  await ownerTypes($, 'merge it by hand')
  await says($, w, 'busy')
  await mainStep($)
  expect((await runs('git merge dforge/x')).deny).toBe(undefined)
})

test("stop: typed as /cockpit stop while the landing's turn runs, it is heard in that turn: nothing more is merged or pushed, and nothing is sent later (F3.70)", async ($, on) => {
  const w = await endsRun($, on, { shellAnswer: DONE })
  const denied = async (command: string) => (await shell($, { command, timeout: undefined })).deny
  await says($, w, 'busy')
  await mainStep($)
  expect(await denied('git merge --ff-only dforge/x')).toBe(undefined)
  expect(await answered($, 'stop', true)).toBe(`${STOPPED} This session still finishes its turn.`)
  expect([told(w), claimOf(w)]).toEqual([NOT_LANDED('you stopped it'), null])
  for (const command of ['git merge --ff-only dforge/x', 'git push -u origin dforge/x']) expect(await denied(command)).toContain('the owner stopped this landing')
  await turnEnd($, { ...TURN, answer: 'I landed nothing.' })
  await says($, w, 'idle')
  await isOver(w, 1, 'you stopped it')
})

for (const [name, given] of [
  ['Merge pressed', {}],
  ['Pull request pressed', { by: 'pull request', key: 'land-pr' }],
  ['a Close typed', { typed: CLOSE_HERE('merge') }],
] as [string, Parameters<typeof closesHere>[2]][]) {
  test(`stop: typed as /cockpit stop in the turn of a landing that its owner began, ${name}: nothing more is merged or pushed, and the claim is given back (F3.323)`, async ($, on) => {
    const { w } = await closesHere($, on, given)
    expect([await denied($, 'git merge --ff-only dforge/x'), claimOf(w)?.session]).toEqual([undefined, w.sessionId])
    expect(await answered($, 'stop', true)).toBe(`${STOPPED} This session still finishes its turn.`)
    expect(claimOf(w)).toBe(null)
    for (const command of ['git merge --ff-only dforge/x', 'git push -u origin dforge/x', 'gh pr create --fill']) expect(await denied($, command)).toContain('the owner stopped this landing')
    await turnEnd($, { ...TURN, answer: 'I landed nothing.' })
    await says($, w, 'idle')
    // Between turns nothing lands: there is nothing left to stop.
    expect(await answered($, 'stop')).toBe(NONE_ON)
    await ownerTypes($, CLOSE_HERE('merge'))
    await says($, w, 'busy')
    await mainStep($)
    expect([await denied($, 'git merge --ff-only dforge/x'), claimOf(w)?.session]).toEqual([undefined, w.sessionId])
  })
}

test('stop: words typed into the turn that still runs are no leave to land, nor is the turn that begins with them; the next ones are (F3.70)', async ($, on) => {
  const w = await endsRun($, on, { shellAnswer: DONE })
  const merges = async () => (await shell($, { command: 'git merge --ff-only dforge/x', timeout: undefined })).deny
  await says($, w, 'busy')
  await mainStep($)
  await answered($, 'stop')
  await ownerTypes($, 'What happened?')
  expect(await merges()).toContain('the owner stopped this landing')
  await turnEnd($, { ...TURN, answer: 'I landed nothing.' })
  await mainStep($)
  expect(await merges()).toContain('the owner stopped this landing')
  await turnEnd($, { ...TURN, answer: 'You stopped it.' })
  await says($, w, 'idle')
  await ownerTypes($, 'Merge it after all.')
  await says($, w, 'busy')
  await mainStep($)
  expect(await merges()).toBe(undefined)
})

test("stop: a Close that the owner types into the turn that still runs is their order to land (F3.70)", async ($, on) => {
  const w = await endsRun($, on, { shellAnswer: DONE })
  const merges = async () => (await shell($, { command: 'git merge --ff-only dforge/x', timeout: undefined })).deny
  await says($, w, 'busy')
  await mainStep($)
  await answered($, 'stop')
  expect(await merges()).toContain('the owner stopped this landing')
  await ownerTypes($, CLOSE_HERE('merge'))
  await turnEnd($, { ...TURN, answer: 'I landed nothing.' })
  await mainStep($)
  expect(await merges()).toBe(undefined)
})

test('stop: in the main checkout it reaches the landing that another session carries out there, and no other (F3.70, G3.45)', async ($, on) => {
  const w = await runSession($, on, { files: {}, detect: MAIN_COPY })
  const at = w.clock.now()
  putLanding(w, { landing: { state: 'waiting', why: 'the last look still runs', at } })
  putLanding(w, { piece: 'theirs', title: 'Theirs', root: '/elsewhere', landing: { ...LANDING_VIEW, at } })
  putLanding(w, { piece: 'dead', title: 'Dead', landing: { ...LANDING_VIEW, at: at - 11 * 60_000 } })
  putLanding(w, { piece: 'over', title: 'Over', landing: { state: 'landed', by: 'merge', into: 'main', at } })
  expect(await answered($, 'stop')).toBe(`The landing of "${CSV}" in another session is stopped: it takes no further step.`)
  expect(told(w)).toEqual(NOT_LANDED('you stopped it'))
  expect(['theirs', 'dead', 'over'].map(piece => landingRecord(w, piece).landing.state)).toEqual(['landing', 'landing', 'landed'])
  expect(await answered($, 'stop')).toBe(NONE_ON)
  // The plan kept to follow its run goes with it, and the answer says so.
  setRuns(w, { '/repo': { ...RUN, state: 'finished', owner: 'other', then: SECOND } })
  putLanding(w, { landing: { ...LANDING_VIEW, at } })
  expect(await answered($, 'stop')).toBe(`The landing of "${CSV}" in another session is stopped: it takes no further step.${NO_LONGER}`)
})

/** Carries `act` out in the moment that a file is written while `isDue`: as the run's record comes to say finished, unless told otherwise. Resolves once that is done. */
function asItFinishes(w: World, act: () => Promise<unknown>, at: 'onWritten' | 'onWrite' = 'onWritten', isDue = (): boolean => record(w)?.state === 'finished'): () => Promise<unknown> {
  let done: Promise<unknown> = Promise.reject(new Error('that moment never came'))
  done.catch(() => undefined)
  const waits = () => void (w[at] = () => (isDue() ? void (done = act()) : waits()))
  waits()
  return () => done
}
const reportsNow = (w: World) => {
  put(w, D1, LANDS('merge'), NOW + 1000)
  put(w, REPORT, GREEN, NOW + 1000)
}

for (const [name, act] of [
  ['stop', ($: any) => answered($, 'stop')],
  ['a clear', ($: any) => $.command.run({ command: 'clear' } as any)],
  ['words of theirs', ($: any) => ownerTypes($, 'One thing first.')],
] as [string, ($: any) => Promise<unknown>][]) {
  test(`${name}, typed as the run has just finished and before its landing begins: nothing is sent, and the plan kept to follow does not start (F3.70, G3.45, G3.94)`, async ($, on) => {
    const w = await started($, on, { files: TWO_PLANS, tokens: 100_000 })
    branchIs(w)
    setRuns(w, { '/repo': { ...record(w), then: SECOND } })
    let done = async (): Promise<unknown> => null
    await turn($, w, 'Verified.', 'answer', () => (reportsNow(w), (done = asItFinishes(w, () => act($)))))
    await done()
    await w.clock.advance(3 * SETTLE)
    expect([closes(w), record(w)?.plan === SECOND, w.notices.at(-1)]).toEqual([[], false, expect.stringContaining(WAITS_TOO.trim())])
  })
}

for (const [name, at, isDue, said] of [
  ['before its landing begins', 'onWritten', undefined, 'Not stopped: it has finished.'],
  // The pane has brought the plan's file up to date: what goes in next is the landing's first word.
  ['as its landing begins', 'onWrite', (w: World) => record(w)?.state === 'finished' && w.calls.at(-1) === `write ${landingAt()}`, `The landing of "${CSV}" is stopped, its branch is kept.`],
] as [string, 'onWritten' | 'onWrite', ((w: World) => boolean) | undefined, string][]) {
  test(`stop: pressed as the run has just finished, ${name}, the pane still showing the button: nothing is sent (F3.70)`, async ($, on) => {
    const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) }, tokens: 100_000 })
    branchIs(w)
    await answered($, '')
    const pane = await paneOf($)
    await pane.press({ key: 'pane-refresh' })
    await w.clock.advance(1000)
    let done = async (): Promise<unknown> => null
    await turn($, w, 'Verified.', 'answer', () => (reportsNow(w), (done = asItFinishes(w, () => pane.press({ key: 'run-stop' }), at, isDue && (() => isDue(w))))))
    await done()
    await w.clock.advance(3 * SETTLE)
    expect([closes(w), w.logs[0]]).toEqual([[], said])
  })
}

test("stop: the disk is busy as it goes in, and the run's end gets there first: the landing that began meanwhile ends (F3.70)", async ($, on) => {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) }, tokens: 100_000 })
  branchIs(w)
  await says($, w, 'busy')
  await mainStep($)
  reportsNow(w)
  await turnEnd($, { ...TURN, answer: 'Verified.' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE - 50)
  w.failProject = () => true
  const said = answered($, 'stop')
  await w.clock.advance(10)
  w.failProject = null
  await w.clock.advance(3 * SETTLE)
  expect([await said, closes(w), told(w)]).toEqual([`The landing of "${CSV}" is stopped, its branch is kept.`, [], NOT_LANDED('you stopped it')])
})

test('stop: typed as the landing ends: it has landed, and the plan kept to follow does not start (G3.45)', async ($, on) => {
  const w = await followed($, on)
  let done = async (): Promise<unknown> => null
  await turn($, w, 'Landed: abc1234.', 'answer', () => (putLanded(w), (done = asItFinishes(w, () => answered($, 'stop'), 'onWrite'))))
  await w.clock.advance(3 * SETTLE)
  await done()
  await passes(w, 60_000)
  expect([told(w).state, record(w)?.plan === SECOND]).toEqual(['landed', false])
})

test("stop: in a plan's worktree it reaches that plan's landing in another session, and no other's (F3.70)", async ($, on) => {
  const w = await runSession($, on)
  inWorktree(w)
  placedAt(w, WORKTREE)
  const at = w.clock.now()
  putLanding(w, { worktree: WORKTREE.replace('/repo/', ''), landing: { ...LANDING_VIEW, at } })
  putLanding(w, { piece: 'theirs', title: 'Theirs', landing: { ...LANDING_VIEW, at } })
  putLanding(w, { piece: 'far', title: 'Far', worktree: '.claude/worktrees/far', landing: { ...LANDING_VIEW, at } })
  expect(await answered($, 'stop')).toBe(`The landing of "${CSV}" in another session is stopped: it takes no further step.`)
  expect([told(w), ...['theirs', 'far'].map(piece => landingRecord(w, piece).landing.state)]).toEqual([NOT_LANDED('you stopped it'), 'landing', 'landing'])
})

/** The owner's stop in another session, as it stands in the plan's file. */
const stoppedThere = (w: World) => put(w, landingAt(), JSON.stringify({ ...landingRecord(w), landing: { ...NOT_LANDED('you stopped it'), at: w.clock.now() } }), w.clock.now())
test('stop: said in another session while this one waits to land, it is read within a minute, and nothing is sent (F3.70)', async ($, on) => {
  const w = await followed($, on, w => (w.draft = 'and then'))
  stoppedThere(w)
  w.draft = ''
  await isOver(w, 0, 'you stopped it')
  expect(w.notices.at(-1)).toBe(`${KEPT_SAID('you stopped it', false)}${WAITS_TOO}`)
})

test("stop: said in another session while the landing's turn runs, it is read before the next step that lands (F3.70)", async ($, on) => {
  const w = await started($, on, { files: { [D1]: LANDS('merge', UNMARKED) }, tokens: 100_000, shellAnswer: DONE })
  branchIs(w)
  await turn($, w, 'Verified.', 'answer', () => {
    put(w, D1, LANDS('merge'), NOW + 1000)
    put(w, REPORT, GREEN, NOW + 1000)
  })
  await w.clock.advance(SETTLE)
  await says($, w, 'busy')
  await mainStep($)
  const runs = (command: string) => shell($, { command, timeout: undefined })
  expect((await runs('git merge --ff-only dforge/x')).deny).toBe(undefined)
  stoppedThere(w)
  expect((await runs('git status')).deny).toBe(undefined)
  expect((await runs('git merge --ff-only dforge/x')).deny).toContain('the owner stopped this landing')
  expect([told(w), claimOf(w)]).toEqual([NOT_LANDED('you stopped it'), null])
  await turnEnd($, { ...TURN, answer: 'I landed nothing.' })
  await says($, w, 'idle')
  await isOver(w, 1, 'you stopped it')
})

test('stop: what an earlier landing of the plan was stopped with does not stop a later one', async ($, on) => {
  const w = await endsRun($, on, { act: w => stoppedThere(w) })
  expect([closes(w), told(w)]).toEqual([[OWN_CLOSE()], LANDING_VIEW])
  await w.clock.advance(60_000)
  expect(told(w)).toEqual(LANDING_VIEW)
})

for (const [name, queued] of [['alone', false], ['with a prompt of theirs in the queue, which begins its turn at once', true]] as [string, boolean][]) {
  test(`escape: ${name}: the landing ends as its turn is cut off, and the plan kept to follow does not start (G3.45)`, async ($, on) => {
    const w = await followed($, on)
    await says($, w, 'busy')
    await mainStep($)
    if (queued) await ownerTypes($, 'stop, do not merge this yet')
    await turnEnd($, { ...TURN, answer: '', reason: 'aborted', isAborted: true })
    if (queued) {
      await mainStep($)
      await turnEnd($, { ...TURN, answer: 'I merged nothing. The branch stays as it is.' })
    }
    await says($, w, 'idle')
    await isOver(w, 1, 'its turn was interrupted')
    expect(w.notices.at(-1)).toBe(`${KEPT_SAID('its turn was interrupted', false)}${WAITS_TOO}`)
  })
}

for (const [name, answer, why] of [
  ['with no', '', 'its turn was interrupted'],
  ['with no and what to do instead', 'Then I leave the branch as it is.', 'its session did not say how it ended'],
] as [string, string, string][]) {
  test(`escape: a permission prompt of the landing's that the owner answers ${name}: it is not asked to finish what they refused (G3.45)`, async ($, on) => {
    const w = await endsRun($, on)
    await says($, w, 'busy')
    await mainStep($)
    await says($, w, 'waiting', 'permission prompt')
    await says($, w, 'busy')
    await turnEnd($, { ...TURN, answer })
    await says($, w, 'idle')
    await isOver(w, 1, why)
    expect(prompts(w).length).toBe(2)
  })
}

test('escape: what a cut off turn of the landing left running wakes the session, and lands nothing all the same (G3.45)', async ($, on) => {
  const w = await endsRun($, on, { shellAnswer: DONE })
  await lands($, w, '', () => {}, 'aborted')
  await says($, w, 'busy')
  await mainStep($)
  expect((await shell($, { command: 'git merge --ff-only dforge/x', timeout: undefined })).deny).toContain('the owner stopped this landing')
  await turnEnd($, { ...TURN, answer: 'I landed nothing.' })
  await says($, w, 'idle')
  // Their press is the word that lands it.
  await answered($, '')
  const pane = await paneOf($)
  await w.clock.advance(READ_AGAIN)
  await pressKey(pane, w, 'land-merge')
  await says($, w, 'busy')
  await mainStep($)
  expect((await shell($, { command: 'git merge dforge/x', timeout: undefined })).deny).toBe(undefined)
})

for (const [name, act, why] of [
  ['stop', ($: any) => answered($, 'stop'), 'you stopped it'],
  ['a question', ($: any) => ownerTypes($, 'which files did ask 3 touch?'), 'you went on in its session'],
] as [string, ($: any) => Promise<unknown>, string][]) {
  test(`${name}: typed while the conversation is cleared for the landing, nothing is sent into it (F3.70, G3.94)`, async ($, on) => {
    const w = await endsRun($, on, {
      act: w => {
        w.tokens = 400_000
        w.onClear = () => act($)
      },
    })
    await w.clock.advance(3 * SETTLE)
    expect([closes(w), told(w)]).toEqual([[], NOT_LANDED(why)])
  })
}

test('clear: the plan kept to follow does not start in the new conversation, and the owner is told (G3.45)', async ($, on) => {
  const w = await followed($, on, w => (w.draft = 'and then'))
  await $.command.run({ command: 'clear' } as any)
  w.draft = ''
  await passes(w, 3 * 60_000)
  expect([closes(w), told(w), prompts(w).length, w.notices.at(-1)]).toEqual([[], NOT_LANDED('its conversation was left'), 1, `${KEPT_SAID('its conversation was left', false)}${WAITS_TOO}`])
})

for (const [name, act] of [
  ['Escape', async ($: any, w: World) => {
    await mainStep($)
    await turnEnd($, { ...TURN, answer: '', reason: 'aborted', isAborted: true })
    await says($, w, 'idle')
  }],
  ['a clear', async ($: any, w: World) => {
    await mainStep($)
    await turnEnd($, { ...TURN, answer: '', reason: 'error' })
    await says($, w, 'idle')
    await $.command.run({ command: 'clear' } as any)
  }],
  ['stop', async ($: any, w: World) => {
    await mainStep($)
    await turnEnd($, { ...TURN, answer: '', reason: 'error' })
    await says($, w, 'idle')
    await answered($, 'stop')
  }],
] as [string, ($: any, w: World) => Promise<void>][]) {
  for (const pick of ['Background', 'New worktree']) {
    test(`${name}: a ${pick} pick that has not begun goes with it: the next turn's end starts nothing (G3.45)`, async ($, on) => {
      const w = await runSession($, on)
      await picks($, w, pick, {}, 'Where', WHERE, BG_PLACES.map(one => one.replace(' (Recommended)', '')))
      makesWorktree(w)
      await act($, w)
      await says($, w, 'busy')
      await mainStep($)
      expect([await stopsWith($, [], 'Nothing is built.'), w.bgCalls, w.enters]).toEqual([undefined, [], []])
      if (name === 'Escape') expect(w.logs).toEqual([`${pick === 'Background' ? 'Background session' : 'New worktree'} not started: you interrupted the turn that makes its worktree.`])
    })
  }
}

const TAKEN = 'you went on in its session'
test('taken up: a conversation the owner goes on in while the landing waits is theirs: it is not cleared, nothing is sent into it, and the plan kept to follow waits with the landing (G3.94)', async ($, on) => {
  const w = await followed($, on, w => Object.assign(w, { draft: 'which files?', tokens: 400_000 }))
  expect(told(w).state).toBe('waiting')
  w.draft = ''
  await ownerTypes($, 'which files did ask 3 touch?')
  // At once, and not at the next look a minute later: the buttons are there as they read the answer.
  expect(told(w)).toEqual(NOT_LANDED(TAKEN))
  await turn($, w, 'src/export.ts. Shall I show you the mapping?')
  await isOver(w, 0, TAKEN)
  expect(w.notices.at(-1)).toBe(`${KEPT_SAID(TAKEN, false)}${WAITS_TOO}`)
})

test("taken up: a typed Close of the owner's own ends the landing that waits, and keeps its own claim (G3.94)", async ($, on) => {
  const w = await endsRun($, on, { draft: 'Close' })
  w.draft = ''
  await ownerTypes($, CLOSE_HERE('merge'))
  await says($, w, 'busy')
  await mainStep($)
  await w.clock.advance(2 * 60_000)
  expect([told(w), claimOf(w)?.session]).toEqual([NOT_LANDED(TAKEN), w.sessionId])
})

for (const [name, answer] of [['is not asked how it ended', 'b0b1b2b3. I wait for your word.'], ['gets no second prompt once the branch is up to date', UP]] as [string, string][]) {
  test(`taken up: a landing over whose turn the owner typed ${name} (G3.94)`, async ($, on) => {
    const w = await endsRun($, on)
    await says($, w, 'busy')
    await mainStep($)
    await ownerTypes($, 'wait: which commit do you merge?')
    await turnEnd($, { ...TURN, answer })
    await says($, w, 'idle')
    await isOver(w, 1, TAKEN)
  })
}

test('taken up: a landing that went through all the same has landed, and the plan kept to follow waits for its press (G3.94)', async ($, on) => {
  const w = await followed($, on)
  await says($, w, 'busy')
  await mainStep($)
  await ownerTypes($, 'how far is it?')
  putLanded(w)
  await turnEnd($, { ...TURN, answer: 'Merged.\n\nLanded: def5678' })
  await says($, w, 'idle')
  await passes(w, 60_000)
  expect([told(w).state, w.clears, w.notices.at(-1)]).toEqual(['landed', 1, `${MERGED_SAID}${WAITS_TOO}`])
})

test("taken up: the cockpit's own command is no word in the conversation (G3.94)", async ($, on) => {
  const w = await endsRun($, on, { draft: '/dforge:cockpit' })
  w.draft = ''
  await ownerTypes($, '/dforge:cockpit deferred')
  expect(told(w).state).toBe('waiting')
  await w.clock.advance(60_000)
  expect(closes(w)).toEqual([OWN_CLOSE()])
})

test("taken up: words typed while the landing's turn runs do not hide what it said, though their own turn begins right behind it (G3.94)", async ($, on) => {
  const w = await endsRun($, on)
  await says($, w, 'busy')
  await mainStep($)
  await ownerTypes($, 'which lines?')
  await turnEnd($, { ...TURN, answer: 'Not landed: main has a conflict in src/export.ts' })
  await mainStep($)
  await turnEnd($, { ...TURN, answer: 'Lines 4 to 9.' })
  await says($, w, 'idle')
  await passes(w, 60_000)
  expect([closes(w).length, told(w)]).toEqual([1, TO_MEND('main has a conflict in src/export.ts')])
})

test('taken up: words typed in the second after the landing\'s turn do not hide what it said (G3.94)', async ($, on) => {
  const w = await endsRun($, on)
  await says($, w, 'busy')
  await mainStep($)
  await turnEnd($, { ...TURN, answer: 'Not landed: main has a conflict in src/export.ts' })
  await says($, w, 'idle')
  await ownerTypes($, 'which lines?')
  expect(told(w)).toEqual(TO_MEND('main has a conflict in src/export.ts'))
})

for (const [name, text, isTaken] of [
  ['a question', 'which files did ask 3 touch?', true],
  ['"go on", the word that a run waits for', 'go on', false],
] as [string, string, boolean][]) {
  test(`taken up: ${name}, typed before the run has come to its end, its report already there: ${isTaken ? 'nothing lands by itself, and no other plan starts' : 'it lands'} (G3.94)`, async ($, on) => {
    const w = await started($, on, { files: TWO_PLANS, tokens: 100_000 })
    setRuns(w, { '/repo': { ...record(w), then: SECOND } })
    branchIs(w)
    await says($, w, 'busy')
    await mainStep($)
    put(w, D1, LANDS('merge'), NOW + 1000)
    put(w, REPORT, GREEN, NOW + 1000)
    await turnEnd($, { ...TURN, answer: 'Verified.' })
    await says($, w, 'idle')
    await ownerTypes($, text)
    await turn($, w, 'src/export.ts.')
    await w.clock.advance(SETTLE)
    if (!isTaken) return expect([closes(w), told(w)]).toEqual([[OWN_CLOSE()], LANDING_VIEW])
    await isOver(w, 0, TAKEN)
    expect(w.notices).toEqual([`dforge auto run finished. ${KEPT_SAID(TAKEN, false)}${WAITS_TOO}`])
  })
}

test('taken up: words typed as the plan that follows a run is about to start hold it: their conversation is not cleared (G3.94)', async ($, on) => {
  const w = await started($, on, { files: { ...TWO_PLANS, [D1]: LANDS('keep', UNMARKED) }, tokens: 100_000 })
  setRuns(w, { '/repo': { ...record(w), then: SECOND } })
  await turn($, w, 'Verified.', 'answer', () => {
    put(w, D1, LANDS('keep'), NOW + 1000)
    put(w, REPORT, GREEN, NOW + 1000)
  })
  await ownerTypes($, 'show me the report')
  await turn($, w, 'Here it is.')
  await passes(w, 60_000)
  expect([w.clears, w.logs.at(-1)]).toEqual([1, WAITS_TOO.trim()])
})

for (const [name, reason] of [['interrupted its last turn', 'aborted'], ['had interrupted it, and their own prompt brought the report', 'typed']] as [string, string][]) {
  test(`stop: a run whose owner ${name} starts no plan kept to follow it (G3.45)`, async ($, on) => {
    const w = await started($, on, { files: TWO_PLANS, tokens: 100_000 })
    setRuns(w, { '/repo': { ...record(w), then: SECOND } })
    branchIs(w)
    const reports = () => {
      put(w, D1, LANDS('merge'), NOW + 1000)
      put(w, REPORT, GREEN, NOW + 1000)
    }
    await turn($, w, '', 'aborted', reason === 'aborted' ? reports : undefined)
    if (reason === 'typed') {
      await ownerTypes($, 'finish it by hand')
      await turn($, w, 'Verified.', 'answer', reports)
    }
    await passes(w, 60_000)
    expect([w.clears, closes(w), prompts(w).length]).toEqual([1, [], 1])
    expect([...w.logs, ...w.notices].some(one => one.includes(WAITS_TOO.trim()))).toBe(true)
  })
}

// ---- What the owner asks for while a landing has the conversation ----

const LANDS_HERE = `this session lands "${CSV}": let it end, or end it with /cockpit stop.`
/** The landing's prompt is in, and its turn has ended with `reason`: the gates that it left run on, or nothing does. */
async function landsOn($: any, on: any, { files = {}, tasks = [SHELL] as unknown[], reason = 'answer' } = {}) {
  const w = await endsRun($, on, { files: { ...TWO_PLANS, ...files }, shellAnswer: DONE })
  await says($, w, 'busy')
  await mainStep($)
  if (reason === 'answer') await stopsWith($, tasks, 'The gates run.')
  await turnEnd($, { ...TURN, answer: reason === 'answer' ? 'The gates run.' : '', reason })
  await says($, w, 'idle')
  return w
}
/** What a question of the model's, asked in the turn that runs, is refused with. */
const asksNow = async ($: any): Promise<string | undefined> => (await $.tool.call({ tool: 'AskUserQuestion', questions: [{ question: 'Merge or squash?', header: 'Merge', multiSelect: false, options: ['Merge', 'Squash'].map(label => ({ label, description: 'x' })) }] })).deny

test('landing in hand: an auto run and a hand-off asked for while its gates run are refused by its name, it ends as it would have, and the run starts then (F3.300)', async ($, on) => {
  const w = await landsOn($, on)
  await w.clock.advance(60_000)
  expect(await answered($, `run ${SECOND}`)).toBe(`Auto run not started: ${LANDS_HERE}`)
  expect(await answered($, 'run')).toBe(`Auto run not started: ${LANDS_HERE}`)
  expect(await answered($, 'handoff')).toBe(`Not handed off: ${LANDS_HERE}`)
  await w.clock.advance(60_000)
  expect([prompts(w).length, w.clears, told(w)]).toEqual([2, 1, LANDING_VIEW])
  // What the host begins behind the landing's turn is still the landing's.
  await says($, w, 'busy')
  await $.prompt.submit({ text: 'the gates ended', origin: { kind: 'task-notification' } } as any)
  await compacts($, 'auto')
  await mainStep($)
  expect(await answered($, `run ${SECOND}`)).toBe(`Auto run not started: ${LANDS_HERE}`)
  expect([await denied($, 'git push -u origin dforge/x'), await asksNow($), claimOf(w)?.session]).toEqual([undefined, expect.stringContaining('the cockpit sent this landing'), w.sessionId])
  putLanded(w)
  await turnEnd($, { ...TURN, answer: 'Landed: def5678' })
  await says($, w, 'idle')
  await w.clock.advance(SETTLE)
  expect([told(w).state, await answered($, `run ${SECOND}`)]).toEqual(['landed', `Auto run starting: ${SECOND}.`])
  await w.clock.advance(SETTLE)
  expect([record(w).plan, record(w).state, prompts(w).at(-1)]).toEqual([SECOND, 'running', expect.stringContaining(`Build ${SECOND}`)])
})

for (const [label, lead] of [['Auto run', 'Auto run not started'], ['New session', 'New session not started']] as [string, string][]) {
  test(`landing in hand: ${label}, picked before and due now, is not carried out over it (F3.300)`, async ($, on) => {
    const w = await landsOn($, on)
    await picks($, w, label, {}, 'Build', `How should ${SECOND} be built?`)
    await says($, w, 'idle')
    await w.clock.advance(SETTLE)
    expect([w.logs.at(-1), prompts(w).length, w.clears, told(w)]).toEqual([`${lead}: ${LANDS_HERE}`, 2, 1, LANDING_VIEW])
  })
}

test('landing in hand: in the minute after its turn failed, Resume and Plan them are refused by its name too (F3.300)', async ($, on) => {
  const w = await landsOn($, on, { files: { [SECOND.replace('.md', '.handoff.md')]: NOTE_TEXT, ...ROADMAP }, reason: 'error' })
  expect(await answered($, 'resume')).toBe(`Not resumed: ${LANDS_HERE}`)
  await answered($, 'deferred')
  const pane = await paneOf($)
  await pickItem(pane, w, PIECE, 1)
  await pressKey(pane, w, 'deferred-plan')
  expect(await cardText(pane, 'plans')).toContain('× Not planned: this session lands')
  expect([prompts(w).length, w.clears, told(w)]).toEqual([2, 1, LANDING_VIEW])
})

test('landing in hand: Start, pressed in a question that was drawn while the landing still waited, says there why nothing starts (F3.300)', async ($, on) => {
  const w = await endsRun($, on, { files: TWO_PLANS, act: w => claimsIt(w) })
  expect(await answered($, 'run')).toBe('Cockpit opened.')
  const pane = await paneOf($)
  delete w.files[MERGE_CLAIM]
  await w.clock.advance(60_000)
  expect(closes(w)).toEqual([OWN_CLOSE()])
  await pressKey(pane, w, 'run-start')
  await w.clock.advance(SETTLE)
  expect((await askText(pane)).join(' ')).toContain('this session lands')
  expect([prompts(w).length, w.clears, told(w)]).toEqual([2, 1, LANDING_VIEW])
})

test('landing in hand: a start asked for while the landing only waits goes, and the landing ends with its words (F3.300)', async ($, on) => {
  const w = await endsRun($, on, { files: TWO_PLANS, act: w => claimsIt(w) })
  expect(await answered($, `run ${SECOND}`)).toBe(`Auto run starting: ${SECOND}.`)
  await w.clock.advance(SETTLE)
  delete w.files[MERGE_CLAIM]
  await turn($, w, 'Phase 1 goes on.')
  await w.clock.advance(60_000)
  expect([closes(w), record(w).plan, told(w).state, told(w).why]).toEqual([[], SECOND, 'not landed', 'the auto run of "Other plan" is on. Stop it first'])
})

test("landing in hand: a turn that another prompt began is not the landing's, though what came of it is not judged yet: the run pushes nothing, and hears no word of the landing (F3.300)", async ($, on) => {
  // The host hands the landing over with another prompt behind its own: nothing that the owner can press leads there.
  let isPassed = false
  on('state.get', { plugin: 'dforge', key: 'carried' }, async (_: unknown, e: any, next: any) => {
    const kept = await next(e)
    if (!isPassed) return kept
    const { shape, value } = kept.value.value
    return { value: { ...kept.value, value: { shape, value: { ...value, landing: { ...value.landing, hasPrompt: false } } } } }
  })
  const w = await landsOn($, on)
  setRuns(w, { '/repo': { ...RUN, plan: SECOND, owner: w.sessionId, stampedAt: w.clock.now() } })
  isPassed = true
  await sessionStart($, START)
  await w.clock.advance(0)
  isPassed = false
  await says($, w, 'busy')
  await mainStep($)
  for (const command of ['git push origin main', 'gh pr merge 12 --squash', 'npm publish']) expect(await denied($, command)).toContain(NOT_SENT)
  expect(await asksNow($)).toContain('this is an auto run')
  await turnEnd($, { ...TURN, answer: 'Phase 1 goes on.' })
  await says($, w, 'idle')
  await passes(w, 52 * 60_000)
  expect(told(w)).toEqual(NOT_LANDED('its session was given other work'))
  expect(prompts(w).filter(one => one.includes('ended without one of the'))).toEqual([])
})

test('deferred: the button opens the list: the main checkout, a worktree, the old file and a kept branch that is out nowhere, old copies passed over (D14, DF10, DF12)', async ($, on) => {
  const old = '# Deferred\n\n## 1. ~~the first~~\n\nWhy it is left: x\n\n## 2. the second\n\nWhy it is left: y\n'
  const { w, pane } = await defers($, on, { ...ROADMAP, ...IN_TREE, 'docs/dforge/deferred.md': old }, { ...KEPT_IMPORT, 'dforge/export-csv': { folder: WORKTREE } })
  // Its own items have a row of their own, which opens the list: a card has one button for it.
  expect(await listRows(pane)).toContain('✅ finished, branch kept')
  expect((await buttonsOf(pane)).filter(one => one === 'Deferred')).toEqual(['Deferred'])
  await pressKey(pane, w, 'deferred')
  expect(await headline(pane, 'plans')).toBe('6 deferred')
  expect(await listRows(pane)).toEqual([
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
  expect([await headline(pane, 'plans'), ...(await listRows(pane)).slice(0, 2)]).toEqual(['6 of 6 deferred', 'docs/dforge/deferred.md', '[ ] 2 the second'])
  expect((await listRows(pane)).join(' ')).toContain('1 picked')
  await pressKey(pane, w, 'handoffs-more')
  expect((await listRows(pane))[3]).toBe('[x] 1 look at the file on a phone · your check')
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
    const isDrawn = (state: string) => expectCard(pane, 'terminal', mockOf(state, columns).find((one: any) => one.kind === 'card'), state)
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
  expect((await listRows(pane)).filter(row => /deferred|kept/.test(row))).toEqual(['✅ finished, branch kept'])
  expect(await buttonsOf(pane)).toEqual(['Deferred', 'Merge', 'Pull request'])
  putLanding(w)
  put(w, D1, HAS_LANDED(LANDS('merge')), NOW + 6)
  await w.clock.advance(2 * READ_AGAIN)
  expect((await listRows(pane)).slice(1)).toEqual(['✅ Export orders to CSV · merged into main', '📌 2 deferred items in 1 plan'])
  expect(await buttonsOf(pane)).toEqual(['Dismiss', 'Show'])
  // The same button by another word, with the same key.
  expect((await pane.find({ key: 'deferred' })).props.hotkey).toBe('f')
  await pressKey(pane, w, 'deferred')
  expect(await headline(pane, 'plans')).toBe('2 deferred')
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
  expect((await listRows(pane)).at(-1)).toBe('📌 5 deferred items in 3 plans')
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
  expect([git.asked, await headline(pane, 'plans')]).toEqual([[], '2 deferred'])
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
  expect([await headline(pane, 'plans'), ...(await listRows(pane)).slice(0, 4)]).toEqual(['3 deferred', `${CSV} · on its kept branch`, '[ ] 1 the column order · not done', 'Studio roadmap', '[ ] 1 look at the file on a phone · your check'])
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
  expect([await headline(pane, 'plans'), ...(await listRows(pane)).slice(0, 3)]).toEqual(['4 deferred', CSV, '[ ] 1 a sound for the rain · later', '[ ] 2 the column order · approval'])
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
  expect([await headline(pane, 'plans'), ...(await listRows(pane)).slice(0, 2)]).toEqual(['1 deferred', CSV, '[ ] 3 a sound for the rain · later'])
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
  expect((await $.command.run(run('nonsense')) as any).text).toBe('Usage: /dforge:cockpit [full | settings | run [<plan>] | stop | resume | handoff | deferred]')
})

test('deferred: with the Plans card hidden the command says where to show it (D14)', async ($, on) => {
  const w = await runSession($, on, { files: ROADMAP })
  setOptions(w, { hidden: ['plans'] })
  await sessionStart($, START)
  expect(await answered($, 'deferred')).toBe('The Deferred list stands in the Plans card: show that card in the settings.')
})

test("check: deferred.md is read as it is written, and a report is held against the items beside it (C3.50, E3.48)", async ($, on) => {
  const w = await runSession($, on, { files: { [PIECE_PLAN]: BUILT(STUDIO(PLAN_TEXT)), [D1]: LANDS('merge', UNMARKED) } })
  const writes = async (file: string, text: string) => {
    const path = `${WORK}/${PIECE}/${file}`
    w.onRun = () => put(w, path, text)
    const called: any = await $.tool.call({ tool: 'Write', tool_use_id: `i${file}${text.length}`, file_path: `/repo/${path}`, content: text })
    return (called.context ?? []).join('\n')
  }
  const WAITS = PHONE.replace('Affects: nothing', 'Affects: asked 5')
  const UNJUDGED = WAITS.replace(/Judged: .*\n/, '')
  const open = FINISHED_REPORT.replace('| 5 | Excel opens the file | done and checked | e |', '| 5 | Excel opens the file | not verified | item 1 |')
  expect(await writes('deferred.md', WAITS.replace('## 1. look', '### 1. look'))).toContain('- line 3: an item that is not read: write "## 1. <what>"')
  expect(await writes('verify.md', open)).toContain('row 5 names item 1, and deferred.md has no item of that number')
  // With the owner here they are asked about the row: no judge is.
  expect([await writes('deferred.md', UNJUDGED), await writes('verify.md', open)]).toEqual(['', ''])
  await picks($, w, 'Auto run')
  await turn($, w, 'The cockpit starts it.')
  await says($, w, 'busy')
  await mainStep($)
  expect(await writes('deferred.md', UNJUDGED)).toContain('item 1 is "your check", and no judge has confirmed it')
  // The report that lands by it is told too: the item may be of an earlier session's.
  expect(await writes('verify.md', open)).toContain('item 1 is "your check", and no judge has confirmed it')
  expect([await writes('deferred.md', WAITS), await writes('verify.md', open)]).toEqual(['', ''])
})

test('deferred: a Takes line that names no item there is told as it is written (D15)', async ($, on) => {
  const { w } = await defers($, on, ROADMAP, KEPT_IMPORT)
  const path = IN_PIECE('2026-12-22-0900-small')
  const writes = async (takes: string) => ((await edits($, w, path, DONE_PLAN('Small', `**Takes:** ${takes}\n**Lands by:** keep`), { tool: 'Write', file_path: `/repo/${path}` })).context ?? []).join('\n')
  expect(await writes(`${PIECE} 1, 7 · ${IMPORT} 1 · nobody 1`)).toContain(`"**Takes:**" names no item with "${PIECE} 7"`)
  expect(await writes(`${PIECE} 1, 8`)).not.toContain('nobody')
  expect(await writes(`${PIECE} 1 · ${SMALL} 4`)).not.toContain('Takes')
})
