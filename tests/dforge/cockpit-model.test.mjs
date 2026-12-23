// The cockpit's parser: what the cards read from a plan, its handoff note and
// its verification report (the parsing table in the cockpit's mockups).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { accountFrom, accountKey, effortValue, startEffort } from '../../plugins/dforge/hooks/cockpit/account.mjs';
import { checkWords, kindOf, problemsOf } from '../../plugins/dforge/hooks/cockpit/check.mjs';
import {
  asksWithoutRow,
  choicesOf,
  currentPhase,
  currentPhases,
  designOf,
  findReport,
  inTheWay,
  isClosed,
  isInFlight,
  isPlan,
  namedNote,
  nextPrompt,
  noteNames,
  noteStands,
  notesIn,
  parseHandoff,
  parsePlan,
  parseReport,
  piecesIn,
  placeOf,
  planOrder,
  promptForm,
  reportSummary,
  sessionOf,
  standsIn,
  whereOf,
  worktreeFolder,
} from '../../plugins/dforge/hooks/cockpit/model.mjs';
import { FETCH_TIMEOUT_MS, fetchFrom, fetchHeadPaths, fetchWords, gitDirOf, repoFrom, repoName, trackFrom } from '../../plugins/dforge/hooks/cockpit/repo.mjs';
import {
  CARDS,
  HIDEABLE,
  DEFAULT_OPTIONS,
  effectiveBudget,
  optionsFrom,
  stepBudget,
} from '../../plugins/dforge/hooks/cockpit/settings.mjs';

const fixture = name => fs.readFileSync(fileURLToPath(new URL(`fixtures/cockpit/${name}`, import.meta.url)), 'utf8');
const crlf = text => text.replace(/\n/g, '\r\n');
const D1 = fixture('export-csv.md');
const D1u = D1.replace(/ \(done\)/g, '');
const D3a = D1.replace(/(### Phase [34]: [^\n]+)/g, '$1 (done)');

test('isPlan: a Markdown file with an Asked line in its first 20 lines, not a note, report or mockup', () => {
  assert.equal(isPlan('2026-12-10-export-csv.md', D1), true);
  assert.equal(isPlan('2026-12-10-export-csv.handoff.md', D1), false);
  assert.equal(isPlan('2026-12-10-export-csv.verify.md', D1), false);
  assert.equal(isPlan('2026-12-10-export-csv.mockups.md', D1), false);
  assert.equal(isPlan('notes.txt', D1), false);
  assert.equal(isPlan('readme.md', '# Readme\n\nNo asks here.\n'), false);
  assert.equal(isPlan('late.md', `${'line\n'.repeat(20)}**Asked:** 1. too late\n`), false);
  assert.equal(isPlan('crlf.md', crlf(D1)), true);
});

test('parsePlan reads the title, asks, panel, approval, phases and sessions of D1, and no log', () => {
  for (const text of [D1, crlf(D1)]) {
    const plan = parsePlan(text);
    assert.equal(plan.title, 'Export orders to CSV');
    assert.equal(plan.asks, 6);
    assert.deepEqual(plan.panel, { confirmed: 3, refuted: 1 });
    assert.equal(plan.approved, '2026-12-10');
    assert.deepEqual(plan.phases, [
      { n: 1, name: 'Parse the order query', done: true, building: null },
      { n: 2, name: 'Column mapping', done: true, building: null },
      { n: 3, name: 'Streaming writer', done: false, building: null },
      { n: 4, name: 'Download button', done: false, building: null },
    ]);
    assert.equal(plan.marked, true);
    assert.deepEqual(plan.sessions, [
      { k: 1, phases: [1, 2] },
      { k: 2, phases: [3, 4] },
      { k: 3, phases: 'verify' },
    ]);
    assert.equal(plan.closed, null);
    assert.equal(plan.worktree, null);
    assert.equal('log' in plan, false);
    assert.deepEqual(plan.problems, []);
  }
});

test('the Run line of an auto run that is on in Codex is read as it stands; one that stopped or finished is none (plan 2026-12-22-2340-where-data-lives, D13)', () => {
  const runOf = line => parsePlan(`# T\n\n**Asked:** 1. One.\n**Approved:** 2026-12-10\n${line}\n**Branch:** dforge/t\n\n## Phases\n\n### Phase 1: One\n`).codexRun;
  const on = 'auto run in Codex since 2026-12-19 22:00';
  for (const line of [`**Run:** ${on}`, `**Run:** \`${on}\``, `- **Run**: ${on}  `]) assert.equal(runOf(line), on, line);
  assert.equal(runOf('**Run:** Auto run in Codex'), 'Auto run in Codex');
  for (const line of ['', '**Run:**', '**Run:** -', '**Run:** stopped 2026-12-19 23:10 — the owner asked', '**Run:** finished 2026-12-20 02:00', `**Run:** ${on}, finished 2026-12-20 02:00`, `**Run:** ${on} (stopped 2026-12-19 23:10)`, `Codex writes **Run:** ${on}`]) assert.equal(runOf(line), null, line);
  // Under its first section a plan only tells of such a line.
  assert.equal(parsePlan(`# T\n\n**Asked:** 1. One.\n\n## Log\n\n**Run:** ${on}\n`).codexRun, null);
});

test('asks are counted 1, 2, 3 in sequence, so a number inside an item is not an ask', () => {
  assert.equal(parsePlan('# T\n\n**Asked:** 1. Support Node 22. 2. Keep 3.5 working.\n').asks, 2);
  assert.equal(parsePlan('# T\n\n**Asked:** 1. One\n2. Two on the next line\n3. Three\n\nNot part of it:\n4. A step\n').asks, 3);
  assert.equal(parsePlan('# T\n\n**Asked:** 1. One\n**Panel:** 2. no\n').asks, 1);
  assert.equal(parsePlan(fixture('importer-rework.md')).asks, 14);
  assert.equal(parsePlan(fixture('older-format.md')).asks, 0);
});

test('placeholders and other panel lines', () => {
  const plan = parsePlan(fixture('not-approved.md'));
  assert.equal(plan.panel, null);
  assert.equal(plan.approved, null);
  assert.equal(parsePlan('# T\n**Panel:** requirements, design; judge opus\n').panel, 'done');
  assert.equal(parsePlan('# T\n**Panel:**\n').panel, null);
  assert.equal(parsePlan('# T\n**Approved:**   \n').approved, null);
  for (const hint of ['-', 'filled at approval', 'filled after the panel']) {
    const { panel, approved, worktree } = parsePlan(`# T\n**Panel:** ${hint}\n**Approved:** ${hint}\n**Worktree:** ${hint}\n`);
    assert.deepEqual([panel, approved, worktree], [null, null, null], hint);
  }
});

test('an approval with words after its date reads as the date', () => {
  assert.equal(parsePlan(fixture('older-format.md')).approved, '2026-11-03');
});

test('a plan with no Phases heading has no phases and says so', () => {
  const older = parsePlan(fixture('older-format.md'));
  assert.equal(older.title, 'Plan: migrate the importer to the queue');
  assert.equal(older.phases, null);
  assert.equal(older.marked, false);
  assert.deepEqual(older.problems, ['No asks read: write "## Asked" and under it "1. …"', 'No "## Phases" heading: phases not shown.']);
  assert.deepEqual(older.sessions, []);
});

test('an unmarked plan is not marked, and has no current phase', () => {
  const plan = parsePlan(D1u);
  assert.equal(plan.marked, false);
  assert.ok(plan.phases.every(phase => !phase.done));
  assert.equal(currentPhase(plan.phases), null);
});

test('currentPhase is the first phase not done, or built when every one is', () => {
  assert.equal(currentPhase(parsePlan(D1).phases), 3);
  assert.equal(currentPhase(parsePlan(D3a).phases), 'built');
  assert.equal(currentPhase(null), null);
  assert.equal(currentPhase([]), null);
  assert.equal(currentPhase(parsePlan(fixture('importer-rework.md')).phases), 6);
});

test('sessionOf finds the session that holds the current phase, or the Verify session once built', () => {
  const plan = parsePlan(D1);
  assert.deepEqual(sessionOf(plan.sessions, 3), { k: 2, of: 3, phases: [3, 4] });
  assert.deepEqual(sessionOf(plan.sessions, 1), { k: 1, of: 3, phases: [1, 2] });
  assert.deepEqual(sessionOf(plan.sessions, 'built'), { k: 3, of: 3, phases: 'verify' });
  assert.equal(sessionOf(plan.sessions, null), null);
  assert.equal(sessionOf([], 3), null);
  const rework = parsePlan(fixture('importer-rework.md'));
  assert.deepEqual(sessionOf(rework.sessions, 6), { k: 3, of: 5, phases: [5, 6, 7] });
  assert.deepEqual(parsePlan('# T\n## Sessions\n\nSession 1: phase 1 · Session 2: phases 2, 3 · Session 3: Verify\n').sessions, [
    { k: 1, phases: [1] },
    { k: 2, phases: [2, 3] },
    { k: 3, phases: 'verify' },
  ]);
});

const closedBy = line => parsePlan(`# T\n\n**Asked:** 1. One\n**Approved:** 2026-12-01\n${line}\n`).closed;

test('a Closed line gives its date and why; the template\'s placeholder and an empty one close nothing', () => {
  assert.deepEqual(closedBy('**Closed:** 2026-12-14 — accepted with 1 gap'), { date: '2026-12-14', why: 'accepted with 1 gap' });
  assert.deepEqual(closedBy('**Closed:** 2026-12-14 - given up'), { date: '2026-12-14', why: 'given up' });
  assert.deepEqual(closedBy('**Closed:** 2026-12-14'), { date: '2026-12-14', why: '' });
  for (const line of ['**Closed:** <filled when the owner accepts the report>', '**Closed:**', '']) assert.equal(closedBy(line), null, line);
  for (const line of ['**Closed:** -', '**Closed:** filled when the owner accepts the report or gives the plan up', '**Closed:** Filled after the report']) assert.equal(closedBy(line), null, line);
});

test('a Worktree line gives the folder under the main checkout', () => {
  const at = line => parsePlan(`# T\n**Asked:** 1. One\n${line}\n`).worktree;
  assert.equal(at('**Worktree:** .claude/worktrees/export-csv'), '.claude/worktrees/export-csv');
  assert.equal(at('**Worktree:** `.claude\\worktrees\\export-csv\\`'), '.claude/worktrees/export-csv');
  assert.equal(at('**Worktree:** <path>'), null);
});

test('D16: a plan stands here, elsewhere, or its worktree is gone', () => {
  const plan = { worktree: '.claude/worktrees/export-csv' };
  const folder = '/repo/.claude/worktrees/export-csv';
  assert.equal(worktreeFolder(plan, '/repo'), folder);
  assert.equal(worktreeFolder({ worktree: './.claude/worktrees/export-csv' }, '/repo/'), folder);
  assert.equal(standsIn({ worktree: null }, '/repo', '/repo', false), 'here', 'no line: built in place, in any checkout');
  assert.equal(standsIn(plan, folder, '/repo', true), 'here', 'the session is in the worktree');
  assert.equal(standsIn(plan, '/repo', '/repo', true), 'elsewhere', 'from the main checkout');
  assert.equal(standsIn(plan, '/repo/.claude/worktrees/other', '/repo', true), 'elsewhere', "from another plan's worktree");
  assert.equal(standsIn(plan, `${folder}-2`, '/repo', true), 'elsewhere', 'a folder whose name starts the same');
  assert.equal(standsIn(plan, '/repo', '/repo', false), 'gone');
  assert.equal(standsIn(plan, 'D:\\Work\\repo\\.claude\\worktrees\\export-csv', 'd:/work/repo', true), 'here', 'Windows spells one folder in several ways');
  assert.equal(standsIn(plan, '/Repo/.claude/worktrees/export-csv', '/repo', true), 'elsewhere', 'elsewhere case counts');
});

const phasesOf = (...headings) => parsePlan(`# T\n\n## Phases\n\n${headings.map((one, i) => `### Phase ${i + 1}: ${one}`).join('\n')}\n`);

test('a phase marked building says from which commit, and its mark is no part of its name', () => {
  const plan = phasesOf('A (done)', 'B (building from 1a2b3c4)', 'C (building)', 'D (building from main)', 'E (building from 1a2b3c4) (done)', 'F (a building)');
  assert.deepEqual(plan.phases, [
    { n: 1, name: 'A', done: true, building: null },
    { n: 2, name: 'B', done: false, building: '1a2b3c4' },
    { n: 3, name: 'C', done: false, building: true },
    { n: 4, name: 'D', done: false, building: true },
    { n: 5, name: 'E', done: true, building: null },
    { n: 6, name: 'F (a building)', done: false, building: null },
  ]);
  assert.equal(phasesOf('A (building from 1a2b3c4)', 'B').marked, true, 'the first phase in hand is progress too');
});

test('currentPhases: every phase marked building, else the first not done', () => {
  const of = (...headings) => currentPhases(phasesOf(...headings).phases);
  assert.deepEqual(of('A (done)', 'B (building from 1a2b3c4)', 'C (building from 1a2b3c4)', 'D'), [2, 3]);
  assert.deepEqual(of('A (done)', 'B', 'C (building from 1a2b3c4)'), [3]);
  assert.deepEqual(of('A (done)', 'B', 'C'), [2]);
  assert.deepEqual(of('A (done)', 'B (done)'), []);
  assert.deepEqual(of('A', 'B'), []);
  assert.deepEqual(currentPhases(null), []);
  assert.equal(currentPhase(phasesOf('A (done)', 'B', 'C (building from 1a2b3c4)').phases), 3);
  assert.equal(currentPhase(phasesOf('A (building from 1a2b3c4)', 'B').phases), 1);
});

// Plan 2026-12-19-1336-parallel-bg-sessions, D8: a group `in parallel` is built in order, so its session is its phases.
test('a session of a group in parallel is read as its phases, built in order', () => {
  const { sessions } = parsePlan('# T\n## Sessions\n\nSession 1: phase 1 · Session 2: phases 2-4 in parallel · Session 3: Verify — each ends with a handoff note\n');
  assert.deepEqual(sessions, [
    { k: 1, phases: [1] },
    { k: 2, phases: [2, 3, 4] },
    { k: 3, phases: 'verify' },
  ]);
  assert.deepEqual(sessionOf(sessions, 3), { k: 2, of: 3, phases: [2, 3, 4] });
});

// ---- D10: "## Sessions" is read as a line or a table (2026-12-18, asked 2) ----

const SESSIONS_NOT_READ = '"## Sessions" not read: one session a phase';
const sessionsOf = body => parsePlan(`# T\n\n**Asked:** 1. a\n\n## Phases\n\n### Phase 1: a\n### Phase 2: b\n\n## Sessions\n\n${body}\n\n## Log\n`);

test('D10: a "| Session | Phases |" table is read one session a row, its ranges with any dash', () => {
  for (const text of [fixture('sessions-table.md'), crlf(fixture('sessions-table.md'))]) {
    const plan = parsePlan(text);
    assert.deepEqual(plan.sessions, [
      { k: 1, phases: [1, 2] },
      { k: 2, phases: [3] },
      { k: 3, phases: [4] },
      { k: 4, phases: [5] },
      { k: 5, phases: [6] },
      { k: 6, phases: [7] },
      { k: 7, phases: [8] },
      { k: 8, phases: [9, 10] },
      { k: 9, phases: 'verify' },
    ]);
    assert.deepEqual(plan.problems, []);
    assert.deepEqual(sessionOf(plan.sessions, 7), { k: 6, of: 9, phases: [7] });
    assert.deepEqual(sessionOf(plan.sessions, 'built'), { k: 9, of: 9, phases: 'verify' });
  }
  assert.deepEqual(sessionsOf('| session | phases | note |\n|:-|:-|-|\n| 1 | phases 1 – 2 | x |\n| 2 | 3-4 in parallel | |\n| 3 | Verify | |').sessions, [
    { k: 1, phases: [1, 2] },
    { k: 2, phases: [3, 4] },
    { k: 3, phases: 'verify' },
  ]);
  assert.deepEqual(sessionsOf('Sessions, one a row:\n\n| Session | Phases |\n|---|---|\n| 1 | 1 |\n| 2 | Verify |').sessions.length, 2, 'the first table, text above it');
});

test('D10: a Sessions line keeps a dash between two numbers, and its ranges take any dash', () => {
  assert.deepEqual(sessionsOf('Session 1: phases 1 — 2 · Session 2: Verify').sessions, [
    { k: 1, phases: [1, 2] },
    { k: 2, phases: 'verify' },
  ]);
  assert.deepEqual(sessionsOf('Session 1: phases 1–2 · Session 2: phases 3—4 · Session 3: Verify — each ends with a handoff note').sessions, [
    { k: 1, phases: [1, 2] },
    { k: 2, phases: [3, 4] },
    { k: 3, phases: 'verify' },
  ]);
  assert.deepEqual(sessionsOf('Session 1: phases 1-2 · Session 2: Verify — 2 notes').sessions.length, 2, 'the dash after Verify still ends the line');
});

test('D10: a Sessions section with text and no session read is a plan problem; none, or no section, is not', () => {
  for (const body of ['Two sessions, then Verify.', '| Step | Phases |\n|---|---|\n| 1 | 1-2 |', '| Session | Phases |\n|---|---|']) {
    const plan = sessionsOf(body);
    assert.deepEqual(plan.sessions, [], body);
    assert.deepEqual(plan.problems, [SESSIONS_NOT_READ], body);
  }
  assert.deepEqual(sessionsOf('').problems, []);
  assert.deepEqual(parsePlan('# T\n\n**Asked:** 1. a\n\n## Phases\n\n### Phase 1: a\n').problems, []);
});

test('the 92-character title and the CRLF importer plan read whole', () => {
  const plan = parsePlan(crlf(fixture('importer-rework.md')));
  assert.ok(plan.title.length >= 92);
  assert.equal(plan.phases.length, 11);
  assert.equal(plan.phases[3].name, 'Retry policy for the remote store that handles every transient failure');
  assert.deepEqual(plan.panel, { confirmed: 6, refuted: 2 });
});

test('parseHandoff reads the note number, date, next step and the item counts', () => {
  for (const text of [fixture('export-csv.handoff.md'), crlf(fixture('export-csv.handoff.md'))]) {
    assert.deepEqual(parseHandoff(text), {
      n: 2,
      date: '2026-12-12',
      next: 'Phase 3: write the streaming writer test',
      step: 'Phase 3: write the streaming writer test',
      done: 2,
      notVerified: 1,
      gaps: 1,
    });
  }
});

test('a section whose only item is None, Nothing or n/a counts 0; numbered and starred items count', () => {
  const note = [
    '# X handoff 1 — 2026-12-01',
    '## Done and checked',
    '1. one',
    '2. two',
    '* three',
    '## Not verified',
    '- None.',
    '## Gaps against the ask',
    '- n/a',
    '## Next',
    '- Start phase 2',
  ].join('\n');
  assert.deepEqual(parseHandoff(note), { n: 1, date: '2026-12-01', next: 'Start phase 2', step: 'Start phase 2', done: 3, notVerified: 0, gaps: 0 });
  assert.deepEqual(parseHandoff('# Nothing here\n'), { n: null, date: null, next: null, step: null, done: 0, notVerified: 0, gaps: 0 });
  assert.equal(parseHandoff(''), null);
});

test('only items at the start of a line count: sub-items under an item are part of it', () => {
  const note = ['# X handoff 3 — 2026-12-02', '## Done and checked', '- Phase 1: the tests cover:', '  - a', '  - b', '- Phase 2: done.', '## Next', '  - a sub-item', '1. Verify'].join('\n');
  assert.equal(parseHandoff(note).done, 2);
  assert.equal(parseHandoff(note).next, 'Verify');
});

test('the first next step is read whole: its lines, and what is indented under it, joined to one', () => {
  const step = (...rows) => parseHandoff(['# X handoff 1 — 2026-12-01', '## Next', '', ...rows].join('\n'));
  assert.deepEqual([step('1. Phase 3: write', '   the test, then', 'the writer.', '2. Next.')].map(one => [one.next, one.step]), [['Phase 3: write', 'Phase 3: write the test, then the writer.']]);
  assert.equal(step('1. Do it:', '   - a', '', '   Then check it.', '', 'Nothing else is open.').step, 'Do it: - a Then check it.');
  assert.equal(step('1. Do it.', '### Later', 'x').step, 'Do it.');
  assert.equal(step('1. Do it.', '## Open questions', '- x').step, 'Do it.');
});

test('a lone item that starts None, Nothing or n/a counts 0, a word that only begins so still counts', () => {
  const note = gaps => ['# X handoff 1 — 2026-12-01', '## Gaps against the ask', `- ${gaps}`].join('\n');
  assert.equal(parseHandoff(note('None known. Asked 1 and 2 are built; Verify decides.')).gaps, 0);
  assert.equal(parseHandoff(note('Nothing left.')).gaps, 0);
  assert.equal(parseHandoff(note('Nonetheless the export is slow.')).gaps, 1);
});

test('a None known item beside others is not counted; an item that says what none of something did is', () => {
  const note = (...gaps) => ['# X handoff 1 — 2026-12-01', '## Gaps against the ask', ...gaps.map(gap => `- ${gap}`)].join('\n');
  assert.equal(parseHandoff(note('None known. Every asked item is built.', 'The budget is held only once a breakdown was read.')).gaps, 1);
  assert.equal(parseHandoff(note('Nothing.', 'n/a', 'One gap.')).gaps, 1);
  assert.equal(parseHandoff(note('None of the exports stream.', 'Dates sort as text.')).gaps, 2);
});

test('a file that starts with a byte-order mark reads as one without', () => {
  assert.equal(parsePlan('\uFEFF# Export orders\n\n**Asked:** 1. a 2. b\n').title, 'Export orders');
  assert.equal(parseHandoff('\uFEFF# X handoff 2 — 2026-12-02\n').n, 2);
  assert.equal(isPlan('x.md', '\uFEFF**Asked:** 1. a'), true);
});

// ---- Pieces of work, in their own folders and in the older layout ----

const PIECE = '2026-12-17-1905-export';
const WORK = `docs/dforge/work/${PIECE}`;
const filesOf = names => Object.entries(names).map(([name, mtimeMs]) => ({ name, mtimeMs }));

test('D23: both layouts read to the same pieces: name, plan, note and report, and whether old', () => {
  const old = { folder: 'docs/dforge/plans', files: filesOf({ [`${PIECE}.md`]: 1, [`${PIECE}.handoff.md`]: 2, [`${PIECE}.verify.md`]: 3 }), heads: { [`${PIECE}.md`]: D1 } };
  const own = { folder: WORK, files: filesOf({ 'plan.md': 1, 'handoff.md': 2, 'verify.md': 3, 'design.md': 4 }), heads: { 'plan.md': D1 } };
  assert.deepEqual(piecesIn([own, old]), [
    { name: PIECE, plan: { path: `${WORK}/plan.md`, mtimeMs: 1 }, note: { path: `${WORK}/handoff.md`, mtimeMs: 2 }, report: { path: `${WORK}/verify.md`, mtimeMs: 3 }, isOld: false },
    { name: PIECE, plan: { path: `docs/dforge/plans/${PIECE}.md`, mtimeMs: 1 }, note: { path: `docs/dforge/plans/${PIECE}.handoff.md`, mtimeMs: 2 }, report: { path: `docs/dforge/plans/${PIECE}.verify.md`, mtimeMs: 3 }, isOld: true },
  ]);
  const bare = piecesIn([{ folder: WORK, files: filesOf({ 'plan.md': 1 }), heads: { 'plan.md': D1 } }])[0];
  assert.deepEqual([bare.note, bare.report], [null, null]);
  const named = { folder: 'docs/dforge/plans', files: filesOf({ 'a.md': 1, 'r.md': 2 }), heads: { 'a.md': D1, 'r.md': '# Verification: x\n\n**Plan:** docs/plans/a.md' } };
  assert.deepEqual(piecesIn([named]).map(one => [one.name, one.report.path]), [['a', 'docs/dforge/plans/r.md']], 'a report by its Plan line, as before');
});

test('D23: a note alone, a design alone and an unknown file are no plan', () => {
  const planOf = (names, heads = {}) => piecesIn([{ folder: WORK, files: filesOf(names), heads }]).map(one => one.plan);
  assert.deepEqual(planOf({ 'handoff.md': 1 }), [null]);
  assert.deepEqual(planOf({ 'design.md': 1 }, { 'design.md': '# Export\n\n**Status:** not planned\n**Asked:** 1. a' }), [null]);
  assert.deepEqual(planOf({ 'notes.md': 1 }, { 'notes.md': D1 }), [null]);
  assert.deepEqual(planOf({ 'plan.md': 1 }, { 'plan.md': '# Ideas' }), [null]);
  assert.deepEqual(planOf({}), [null]);
  assert.deepEqual(piecesIn([{ folder: 'docs/dforge/plans', files: filesOf({ 'HANDOFF.md': 1, 'a.handoff.md': 1, 'notes.md': 1 }), heads: { 'notes.md': '# Notes' } }]), []);
});

test("D23: a plan's path gives its piece's name and where its own files are", () => {
  assert.deepEqual(placeOf(`${WORK}/plan.md`), { name: PIECE, folder: WORK, note: `${WORK}/handoff.md`, report: `${WORK}/verify.md`, isOld: false });
  assert.deepEqual(placeOf(`docs/dforge/plans/${PIECE}.md`), { name: PIECE, folder: 'docs/dforge/plans', note: `docs/dforge/plans/${PIECE}.handoff.md`, report: `docs/dforge/plans/${PIECE}.verify.md`, isOld: true });
});

test('D12: a Branch line says where a plan is built: here on that branch alone, whatever folder the copy lies in', () => {
  const branchOf = value => parsePlan(`# T\n\n**Asked:** 1. One\n**Branch:** ${value}\n`).branch;
  assert.deepEqual(['dforge/x', '`feat/y-1`', '-', '<filled when the build starts>', ''].map(branchOf), ['dforge/x', 'feat/y-1', null, null, null]);
  assert.equal(parsePlan('# T\n\n**Asked:** 1. One\n\n## Design\n\n**Branch:** x\n').branch, null);
  const at = '/repo/.claude/worktrees/x';
  const stands = (plan, branch, { root = '/repo', isThere = true } = {}) => standsIn({ worktree: null, branch: null, ...plan }, root, '/repo', isThere, branch);
  assert.equal(stands({ branch: 'dforge/x' }, 'dforge/x'), 'here');
  assert.equal(stands({ branch: 'dforge/x' }, 'main'), 'elsewhere', 'a copy on another branch');
  assert.equal(stands({ branch: 'dforge/x' }, null), 'elsewhere', 'a detached head');
  assert.equal(stands({ branch: 'dforge/x' }, undefined), 'here', 'outside Git the folder alone counts');
  assert.equal(stands({ branch: null }, 'main'), 'here', 'no line: free');
  const own = { branch: 'dforge/x', worktree: '.claude/worktrees/x' };
  assert.equal(stands(own, 'dforge/x', { root: at }), 'here');
  assert.equal(stands(own, 'main'), 'elsewhere');
  assert.equal(stands(own, 'other', { root: at }), 'elsewhere', 'the worktree was switched');
  assert.equal(stands(own, 'main', { isThere: false }), 'gone');
  assert.equal(stands(own, 'dforge/x', { isThere: false }), 'here', 'the main checkout took the branch');
});

test('D15: what is in the way of a start in this checkout, and what is not', () => {
  const marks = text => text.replace('Parse the order query', 'Parse the order query (done)');
  const piece = (path, { branch = null, isMarked = false, report = null, closed = null } = {}) =>
    ({ path, plan: { ...parsePlan(isMarked ? marks(D1u) : D1u), branch, closed }, report });
  const start = piece('b');
  const report = parseReport(fixture('export-csv.verify.md'));
  const block = (others, one = start, branch = 'feat/x') => inTheWay([one, ...others], one, branch)?.path ?? null;
  assert.equal(block([piece('a', { branch: 'feat/x', isMarked: true })]), 'a');
  assert.equal(block([piece('a', { branch: 'feat/x' })]), 'a', 'a line and no mark yet');
  assert.equal(block([piece('a', { branch: 'other', isMarked: true })]), null);
  assert.equal(block([piece('a', { isMarked: true })]), null, 'a tracker, or an old plan: no Branch line');
  assert.equal(block([piece('a', { branch: 'feat/x', isMarked: true, report })]), null, 'one that has its report');
  assert.equal(block([piece('a', { branch: 'feat/x', closed: { date: null, why: 'given up' } })]), null);
  const [one, two] = ['a', 'b'].map(path => piece(path, { branch: 'feat/x', isMarked: true }));
  assert.deepEqual([block([two], one), block([one], two)], [null, null], 'two builds in hand both go on');
  assert.equal(block([one], piece('b', { branch: 'feat/x' })), null, 'a build that has its line has started');
  assert.equal(block([one], piece('b', { isMarked: true })), null, 'an old build in hand');
  for (const branch of [null, undefined]) assert.equal(inTheWay([start, piece('a', { branch: 'feat/x' })], start, branch), null, 'no branch is checked out');
});

test("D19: a note is told by its folder and its name, and by a variable only when it is the one new note", () => {
  const A = `/repo/${WORK}/handoff.md`;
  const B = '/repo/docs/dforge/work/2026-12-18-0900-import/handoff.md';
  const OLD = `/repo/docs/dforge/plans/${PIECE}.handoff.md`;
  const ROOT = '/my repo/HANDOFF.md';
  const named = (text, ...paths) => namedNote(paths.map((path, i) => ({ path, mtimeMs: 10 - i })), noteNames(text))?.path ?? null;
  assert.deepEqual(noteNames(`cat > ${WORK}/handoff.md`), [{ folder: PIECE, name: 'handoff.md', isEnd: false }]);
  assert.equal(named(`D:/x/${WORK}/handoff.md`, B, A), A);
  assert.equal(named(`D:/x/${WORK}/handoff.md`, B), null, "another piece's note");
  assert.equal(named(`${WORK}/questions.handoff.md`, A), null);
  for (const text of ['cat > "$W/handoff.md"', 'cat > "${W}"/handoff.md', '$(pwd)/handoff.md', `cd ${WORK} && cat > handoff.md`, '"docs/dforge/work/$NAME/handoff.md"', 'docs/dforge/work/2026-$N/handoff.md']) {
    assert.equal(named(text, A), A, text);
    assert.equal(named(text, A, B), null, `${text}: two new ones`);
    assert.equal(named(text, OLD), null, text);
  }
  assert.equal(named('cat > "$P.handoff.md"', OLD), OLD);
  assert.equal(named('cat > "$P.handoff.md"', OLD, OLD.replace('export', 'import')), null);
  assert.equal(named(`cat docs/${PIECE}.handoff.md`, B, OLD), OLD);
  for (const text of ['C:/my repo/HANDOFF.md', 'cat > HANDOFF.md']) assert.equal(named(text, A, ROOT), ROOT, text);
  assert.equal(named('cat > HANDOFF.md', A), null, "the root's note is no piece's");
  assert.equal(named(`${WORK}/handoff.md`, ROOT), null);
  assert.equal(named('ls docs/dforge/work/*/handoff.md; echo *handoff.md', A), null, 'a glob names none');
  assert.equal(namedNote([], noteNames(A)), null);
});

test('findReport prefers <plan>.verify.md, then a # Verification: file naming the plan', () => {
  const name = '2026-12-10-export-csv.md';
  assert.equal(findReport(name, ['2026-12-10-export-csv.verify.md', name], {}), '2026-12-10-export-csv.verify.md');
  const heads = {
    'report-old.md': '# Verification: Export orders to CSV\n\n**Plan:** docs/plans/2026-12-10-export-csv.md · **Head:** abc',
    'other.md': '# Verification: Something else\n\n**Plan:** docs/plans/other.md',
    'notes.md': '# Notes\n**Plan:** docs/plans/2026-12-10-export-csv.md',
  };
  assert.equal(findReport(name, [name, 'other.md', 'notes.md', 'report-old.md'], heads), 'report-old.md');
  assert.equal(findReport(name, [name, 'other.md'], heads), null);
  assert.equal(findReport(name, ['report-old.md'], { 'report-old.md': `\uFEFF${heads['report-old.md']}` }), 'report-old.md');
});

test('telling plans and reports apart reads only the top of a file, so large and many files stay cheap', () => {
  const body = 'A long line of a plan or a report, again and again.\n'.repeat(1000);
  const heads = {};
  for (let i = 0; i < 400; i += 1) heads[`p${i}.md`] = `# Plan ${i}\n\n**Asked:** 1. a\n${body}`;
  heads['r.md'] = `# Verification: Plan 7\n\n**Plan:** docs/dforge/plans/p7.md\n${body}`;
  const names = Object.keys(heads);
  const start = performance.now();
  const plans = names.filter(name => isPlan(name, heads[name]));
  const found = plans.filter(name => findReport(name, names, heads) === 'r.md');
  const ms = performance.now() - start;
  assert.equal(plans.length, 400);
  assert.deepEqual(found, ['p7.md']);
  // Splitting each whole file takes seconds here; the tops take a few ms.
  assert.ok(ms < 1000, `${ms} ms`);
});

test('parseReport counts the asked rows by result and the gates by pass', () => {
  for (const text of [fixture('export-csv.verify.md'), crlf(fixture('export-csv.verify.md'))]) {
    const report = parseReport(text);
    assert.equal(report.rows.length, 6);
    assert.deepEqual(report.rows[4], { n: 5, label: '5', asked: 'Excel opens the file', result: 'not verified' });
    assert.deepEqual(report.rows[5], { n: 6, label: '6', asked: 'Export over 1M rows', result: 'gap' });
    assert.deepEqual(report.gates, { pass: 3, fail: 0, ci: 0, none: 0 });
    assert.deepEqual(reportSummary(report), { done: 4, notVerified: 1, gap: 1, total: 6, gatesPass: 3, gatesOnCi: 0, gatesTotal: 3, finished: false });
  }
  assert.deepEqual(parseReport('# Verification: x\n\nno table'), { error: 'No "## Asked items" table' });
});

const gates = (...rows) => ['# Verification: x', '', '## Asked items', '', '| # | Asked | Result | Evidence |', '|---|---|---|---|', '| 1 | One | done and checked | a |', '', '## Gates', '', '| Gate | Command | Result | Time |', '|---|---|---|---|', ...rows].join('\n');

test('gates: known failures only is a pass, one left to CI is neither, and a row that says none is no gate', () => {
  const of = (...results) => parseReport(gates(...results.map((one, i) => `| G${i} | \`x\` | ${one} | 1 s |`))).gates;
  assert.deepEqual(of('pass', 'pass, known failures only', 'pass: 198', '**pass**'), { pass: 4, fail: 0, ci: 0, none: 0 });
  assert.deepEqual(of('on CI', '`on CI`', 'On CI: run 12'), { pass: 0, fail: 0, ci: 3, none: 0 });
  assert.deepEqual(of('fail (also at base: yes)', 'not run to the end', ''), { pass: 0, fail: 3, ci: 0, none: 0 });
  assert.deepEqual(of('none', 'n/a'), { pass: 0, fail: 0, ci: 0, none: 2 });
  assert.deepEqual(parseReport(gates('| None | | | |')).gates, { pass: 0, fail: 0, ci: 0, none: 1 });
  assert.deepEqual(parseReport(gates('| Nonesuch suite | `x` | fail | |')).gates, { pass: 0, fail: 1, ci: 0, none: 0 });
});

test('isClosed: by its line, whatever the report says, or by a report that is clean', () => {
  const open = { ...parsePlan(D3a), askNumbers: [1] };
  const closed = parsePlan(D3a.replace('**Approved:** 2026-12-10', '**Approved:** 2026-12-10\n**Closed:** 2026-12-14 — accepted with 1 gap'));
  const withGap = parseReport(fixture('export-csv.verify.md'));
  const clean = (...rows) => parseReport(gates(...rows));
  assert.equal(isClosed(open, null), false);
  assert.equal(isClosed(closed, null), true);
  assert.equal(isClosed(closed, withGap), true);
  assert.equal(isClosed(open, withGap), false);
  assert.equal(isClosed(open, clean('| G | x | pass, known failures only | |')), true);
  assert.equal(isClosed(open, clean('| None | | | |')), true, 'a plan with no gates');
  assert.equal(isClosed(open, clean('| G | x | fail | |')), false);
  assert.equal(isClosed(open, clean('| G | x | pass | |', '| H | x | on CI | |')), false);
  assert.equal(isClosed(open, { error: 'x' }), false);
  assert.equal(isClosed(open, parseReport('# Verification: x\n\n## Asked items\n')), false, 'a report of nothing closes nothing');
});

test("parsePlan: a plan's own fields stand above its first section; the same words in its body are text", () => {
  const body = '\n## Design decisions\n\nThe lines read:\n**Worktree:** .claude/worktrees/x\n**Closed:** 2026-12-14 — accepted\n';
  const plan = parsePlan(`# T\n\n**Asked:** 1. One\n**Approved:** 2026-12-01\n${body}`);
  assert.deepEqual([plan.worktree, plan.closed], [null, null]);
  const own = parsePlan(`# T\n\n**Asked:** 1. One\n**Approved:** 2026-12-01\n**Closed:** 2026-12-13 — given up\n**Worktree:** .claude/worktrees/own\n${body}`);
  assert.deepEqual([own.worktree, own.closed], ['.claude/worktrees/own', { date: '2026-12-13', why: 'given up' }]);
});

test('planOrder: plans with a note first (newest note first), then those with no report, then the rest', () => {
  const order = planOrder([
    { path: 'a.md', mtimeMs: 50 },
    { path: 'b.md', mtimeMs: 10, noteMtimeMs: 20 },
    { path: 'c.md', mtimeMs: 90, report: {} },
    { path: 'd.md', mtimeMs: 5, noteMtimeMs: 70 },
    { path: 'e.md', mtimeMs: 60 },
    { path: 'f.md', mtimeMs: 99, report: {} },
  ]);
  assert.deepEqual(order, ['d.md', 'b.md', 'e.md', 'a.md', 'f.md', 'c.md']);
});

// The maintainers' own plans are kept out of git: read them when they are here.
const local = fileURLToPath(new URL('../../docs/dforge/plans/2026-12-14-in-out-verification.md', import.meta.url));
test('the real in-out plan reads as the mockups say', { skip: !fs.existsSync(local) && 'local plans not present' }, () => {
  const plan = parsePlan(fs.readFileSync(local, 'utf8'));
  assert.equal(plan.title, 'Plan: IN and OUT verification for dforge and dflow');
  assert.equal(plan.approved, '2026-12-14');
  assert.equal(plan.phases, null);
});
const own = fileURLToPath(new URL('../../docs/dforge/plans/2026-12-15-dforge-cockpit.md', import.meta.url));
test('the cockpit plan itself reads', { skip: !fs.existsSync(own) && 'local plans not present' }, () => {
  const text = fs.readFileSync(own, 'utf8');
  assert.equal(isPlan('2026-12-15-dforge-cockpit.md', text), true);
  const plan = parsePlan(text);
  assert.equal(plan.title, 'dforge cockpit');
  assert.equal(plan.asks, 2);
  assert.equal(plan.approved, '2026-12-15');
  assert.equal(plan.phases.length, 5);
  assert.equal(plan.sessions.length, 3);
});

test('isInFlight: approved, not closed, no report, and a phase marked or a handoff note', () => {
  const D3a = D1.replace(/(### Phase [34]: [^\n]+)/g, '$1 (done)');
  const report = parseReport(fixture('export-csv.verify.md'));
  const unapproved = parsePlan(D1.replace('**Approved:** 2026-12-10', '**Approved:** <filled at approval>'));
  assert.equal(isInFlight(parsePlan(D1), null, false), true);
  assert.equal(isInFlight(parsePlan(D1), null, true), true);
  assert.equal(isInFlight(parsePlan(D1u), null, false), false);
  assert.equal(isInFlight(parsePlan(D1u), null, true), true);
  assert.equal(isInFlight(unapproved, null, true), false);
  assert.equal(isInFlight(parsePlan(D3a), null, false), true);
  assert.equal(isInFlight(parsePlan(D3a), report, false), false);
  assert.equal(isInFlight(parsePlan(D3a), { error: 'No "## Asked items" table' }, true), false);
  assert.equal(isInFlight(parsePlan(fixture('not-approved.md')), null, true), false);
  assert.equal(isInFlight(parsePlan(D1u.replace('Parse the order query', 'Parse the order query (building from 1a2b3c4)')), null, false), true);
  assert.equal(isInFlight(parsePlan(D1.replace('**Approved:** 2026-12-10', '**Approved:** 2026-12-10\n**Closed:** 2026-12-14 — given up')), null, true), false);
});

test('options: the cards in their fixed order, the defaults, and every old key ignored', () => {
  assert.deepEqual(CARDS, ['account', 'context', 'shells', 'agents', 'plans', 'repo']);
  assert.deepEqual(DEFAULT_OPTIONS, {
    hidden: [], limits: true, openAtStart: 'always', collapsed: [], budget: 50, icons: 'picture', fetch: false,
    handOff: true, handOffInside: true, offerHandoff: true, keepWarm: true, away: true, carryOn: true, defer: true, land: true, holdShell: true,
  });
  assert.deepEqual(optionsFrom({}), DEFAULT_OPTIONS);
  const old = { cards: ['plan', 'context'], folders: ['elsewhere'], plans: 'x.md', limits: false, openAtStart: 'never', collapsed: ['log', 'context', 'phases'] };
  assert.deepEqual(optionsFrom(old), { ...DEFAULT_OPTIONS, limits: false, openAtStart: 'never', collapsed: ['context'] });
});

test('options: bad values read as their defaults', () => {
  const bad = { hidden: 'repo', limits: 'yes', openAtStart: 'sometimes', collapsed: [1, 'nope'], budget: '40', fetch: 'yes' };
  assert.deepEqual(optionsFrom(bad), DEFAULT_OPTIONS);
  assert.deepEqual(optionsFrom({ hidden: ['verify'], collapsed: ['verify', 'plans'] }), { ...DEFAULT_OPTIONS, collapsed: ['plans'] }, 'the Verify card, now part of Plans, is dropped');
  assert.deepEqual(optionsFrom({ hidden: ['repo', 'log', 'account', 'repo'] }).hidden, ['account', 'repo']);
  assert.deepEqual(optionsFrom({ hidden: [...CARDS] }).hidden, [], 'every card hidden shows them all');
  assert.deepEqual(optionsFrom({ hidden: [...HIDEABLE] }).hidden, [], 'and so do the five that can be hidden');
  // Shells says what the session waits for: it folds and cannot be hidden (plan 2026-12-23-0010-cockpit-layout, Decision 9).
  assert.deepEqual(optionsFrom({ hidden: ['shells', 'repo'], collapsed: ['repo', 'shells'] }), { ...DEFAULT_OPTIONS, hidden: ['repo'], collapsed: ['shells', 'repo'] });
  for (const budget of [15, 95, 42, 50.5, NaN, null, Infinity]) assert.equal(optionsFrom({ budget }).budget, 50, String(budget));
  for (const budget of [20, 35, 90]) assert.equal(optionsFrom({ budget }).budget, budget);
  assert.equal(optionsFrom({ fetch: true }).fetch, true, 'fetching by itself, once turned on');
  assert.equal(optionsFrom({ fetch: 1 }).fetch, false);
});

test('stepBudget: 5% steps from 20 to 90, refused at either end', () => {
  assert.deepEqual(stepBudget(50, -5), { budget: 45 });
  assert.deepEqual(stepBudget(50, 5), { budget: 55 });
  assert.deepEqual(stepBudget(25, -5), { budget: 20 });
  assert.deepEqual(stepBudget(20, -5), { refused: '20% is the least' });
  assert.deepEqual(stepBudget(85, 5), { budget: 90 });
  assert.deepEqual(stepBudget(90, 5), { refused: '90% is the most' });
});

test('effectiveBudget: the setting, held one step under compaction, never under 20%', () => {
  assert.equal(effectiveBudget(50, null), 50);
  assert.equal(effectiveBudget(90, undefined), 90);
  assert.equal(effectiveBudget(50, 65), 50);
  assert.equal(effectiveBudget(70, 65), 60);
  assert.equal(effectiveBudget(90, 80), 75);
  assert.equal(effectiveBudget(80, 80), 75, 'a budget at compaction is held under it');
  assert.equal(effectiveBudget(75, 80), 75);
  assert.equal(effectiveBudget(90, 83.4), 80);
  assert.equal(effectiveBudget(50, 25), 20, 'compaction at 25% holds it at the least');
  assert.equal(effectiveBudget(50, 10), 20);
  assert.equal(effectiveBudget(20, 100), 20);
});

test('accountFrom: a login, no login, no file, and a long email', () => {
  const home = 'C:\\Users\\dev';
  const full = accountFrom({ oauthAccount: { emailAddress: 'dev@example.com', planDisplayName: 'Claude Max', billingType: 'stripe_subscription' } }, '', home);
  assert.equal(full.email, 'dev@example.com');
  assert.equal(full.plan, 'Claude Max');
  assert.equal(full.billing, 'stripe_subscription');
  assert.equal(full.hasLogin, true);
  assert.equal(full.isRead, true);
  assert.equal(full.key, '~/.claude');
  assert.equal(full.color, '#ffaf5f');
  const none = accountFrom({ numStartups: 1 }, 'D:/work/.claude-api', home);
  assert.deepEqual([none.email, none.plan, none.hasLogin, none.isRead, none.key], [null, null, false, true, 'D:/work/.claude-api']);
  const unread = accountFrom(null, '', home);
  assert.deepEqual([unread.email, unread.plan, unread.hasLogin, unread.isRead, unread.key], [null, null, false, false, '~/.claude']);
  const long = 'a.very.long.address.for.the.worst.case@example-company.com';
  assert.equal(accountFrom({ oauthAccount: { emailAddress: long, planDisplayName: '' } }, '', home).email, long);
  assert.equal(accountFrom({ oauthAccount: { emailAddress: long, planDisplayName: '' } }, '', home).plan, null);
  assert.equal(accountKey('C:\\Users\\dev\\.claude-work\\', home), '~/.claude-work');
});

const REPO = { root: 'C:/src/orders', remote: 'git@github.com:acme/orders.git', internal: false, name: null };
const WORKING = { vcs: 'git', root: 'C:/src/orders', mainRoot: null, revision: 'a1b2c3d4e5f6', branch: 'main', defaultBranch: 'main', remote: null };

test('repoFrom: a reading of every Repo state', () => {
  assert.deepEqual(repoFrom(null, null, null), { repo: null, state: 'none' });
  assert.deepEqual(repoFrom(REPO, null, null), { repo: null, state: 'none' });
  assert.deepEqual(repoFrom(REPO, undefined, undefined), { repo: { name: 'acme/orders' }, state: 'reading' });
  assert.deepEqual(repoFrom(REPO, WORKING, undefined), { repo: { name: 'acme/orders' }, state: 'reading' });
  assert.deepEqual(repoFrom(REPO, { unknown: 'untrusted' }, { unknown: 'untrusted' }), { repo: { name: 'acme/orders' }, state: 'untrusted' });
  assert.deepEqual(repoFrom(REPO, WORKING, { unknown: 'untrusted' }), { repo: { name: 'acme/orders' }, state: 'untrusted' });
  const status = {
    changes: ['modified', 'modified', 'added', 'deleted', 'untracked', 'conflict'].map((state, i) => ({ path: `f${i}`, state })),
    unpublished: 2,
  };
  assert.deepEqual(repoFrom(REPO, WORKING, status), {
    repo: { name: 'acme/orders', path: 'C:/src/orders', branch: 'main', revision: 'a1b2c3d4e5f6', unpublished: 2, counts: { conflict: 1, modified: 2, added: 1, deleted: 1, untracked: 1 }, track: null, fetch: null },
    state: null,
  });
  const detached = repoFrom(REPO, { ...WORKING, branch: null }, { changes: [], unpublished: 0 }).repo;
  assert.equal(detached.branch, null);
  assert.equal(detached.revision, 'a1b2c3d4e5f6');
  // The folder as the pane shows and copies it, in one spelling on every system.
  const rooted = root => repoFrom(REPO, { ...WORKING, root }, status).repo.path;
  assert.deepEqual(['C:\\src\\orders\\', '/home/dev/orders', undefined].map(rooted), ['C:/src/orders', '/home/dev/orders', null]);
});

test('repoFrom: the name is the engine\'s, else owner/name from the origin, else the root folder', () => {
  assert.equal(repoFrom({ ...REPO, internal: true, name: 'acme/shop' }, undefined, undefined).repo.name, 'acme/shop');
  assert.equal(repoFrom({ ...REPO, remote: null }, undefined, undefined).repo.name, 'orders');
  assert.equal(repoFrom(null, WORKING, { changes: [], unpublished: 0 }).repo.name, 'orders', 'detect alone still names it');
  assert.equal(repoName('https://host/group/sub/repo.git/', 'C:/x'), 'sub/repo');
});

test("startEffort: the effort the settings keep for the session's model, then the top-level one (D1)", () => {
  const kept = { modelSettings: { 'claude-opus-5-5': { effortLevel: 'high' } } };
  assert.equal(startEffort(kept, 'claude-opus-5-5'), 'high', "the owner's profiles keep it only in modelSettings");
  assert.equal(startEffort(kept, 'claude-opus-5-5[1m]'), 'high', 'the 1M window is the same model');
  assert.equal(startEffort({ ...kept, effortLevel: 'low' }, 'claude-opus-5-5'), 'high', "the model's own is the more precise");
  assert.equal(startEffort({ ...kept, effortLevel: 'low' }, 'claude-haiku-5-5'), 'low');
  assert.equal(startEffort(kept, 'claude-haiku-5-5'), null, 'no effort kept for the model');
  assert.equal(startEffort({ modelSettings: { 'claude-opus-5-5': { effortLevel: 42 } } }, 'claude-opus-5-5'), 42, 'a number too');
  assert.equal(startEffort({ modelSettings: { 'claude-opus-5-5': { effortLevel: '' } }, effortLevel: 'max' }, 'claude-opus-5-5'), 'max');
  for (const settings of [null, undefined, 'x', [], { modelSettings: null }, { modelSettings: { 'claude-opus-5-5': 'high' } }]) assert.equal(startEffort(settings, 'claude-opus-5-5'), null);
  assert.equal(startEffort({ effortLevel: 'high' }, null), 'high', 'no model known: the top-level one');
});

test('effortValue: a level or a finite number, else null', () => {
  assert.deepEqual(['high', 42, '', 0, NaN, Infinity, null, undefined, {}, -1].map(effortValue), ['high', 42, null, 0, null, null, null, null, null, -1]);
});

test("trackFrom: every form of git's upstream:track (D2)", () => {
  assert.deepEqual(trackFrom('origin/feat/export-csv\tahead 3, behind 5\n'), { upstream: 'origin/feat/export-csv', ahead: 3, behind: 5, isGone: false });
  assert.deepEqual(trackFrom('origin/main\tbehind 1\n'), { upstream: 'origin/main', ahead: 0, behind: 1, isGone: false });
  assert.deepEqual(trackFrom('origin/main\tahead 12\r\n'), { upstream: 'origin/main', ahead: 12, behind: 0, isGone: false });
  assert.deepEqual(trackFrom('origin/main\t\n'), { upstream: 'origin/main', ahead: 0, behind: 0, isGone: false }, 'level with it');
  assert.deepEqual(trackFrom('origin/feat/old-export\tgone\n'), { upstream: 'origin/feat/old-export', ahead: 0, behind: 0, isGone: true });
  assert.deepEqual(trackFrom('\t\n'), { upstream: null, ahead: 0, behind: 0, isGone: false }, 'no upstream');
  assert.deepEqual(trackFrom(''), { upstream: null, ahead: 0, behind: 0, isGone: false }, 'no such branch');
});

test('gitDirOf and fetchHeadPaths: every FETCH_HEAD of the repository, the main one and each worktree (D4)', () => {
  assert.equal(gitDirOf(null, 'C:/src/orders'), 'C:/src/orders/.git', 'a .git folder');
  assert.equal(gitDirOf('gitdir: C:/src/orders/.git/worktrees/wt\n', 'C:/src/orders-wt'), 'C:/src/orders/.git/worktrees/wt');
  assert.equal(gitDirOf('gitdir: ../orders/.git/worktrees/wt\n', 'C:/src/orders-wt'), 'C:/src/orders/.git/worktrees/wt', 'relative to the worktree');
  assert.equal(gitDirOf('gitdir: C:\\src\\orders\\.git\\worktrees\\wt', 'C:\\src\\wt'), 'C:/src/orders/.git/worktrees/wt');
  assert.equal(gitDirOf('nonsense', 'C:/src/wt'), null);
  const main = fetchHeadPaths({ gitdir: 'C:/src/orders/.git', commondir: null, worktrees: ['wt', 'b'] });
  assert.deepEqual(main, { common: 'C:/src/orders/.git', paths: ['C:/src/orders/.git/FETCH_HEAD', 'C:/src/orders/.git/worktrees/wt/FETCH_HEAD', 'C:/src/orders/.git/worktrees/b/FETCH_HEAD'] });
  const linked = fetchHeadPaths({ gitdir: 'C:/src/orders/.git/worktrees/wt', commondir: '../..\n', worktrees: ['wt'] });
  assert.deepEqual(linked, { common: 'C:/src/orders/.git', paths: ['C:/src/orders/.git/FETCH_HEAD', 'C:/src/orders/.git/worktrees/wt/FETCH_HEAD'] }, 'a linked worktree finds the same files');
  assert.equal(fetchHeadPaths({ gitdir: '/home/dev/x/.git/worktrees/y', commondir: '/home/dev/x/.git', worktrees: [] }).common, '/home/dev/x/.git');
});

test('fetchFrom: the last good fetch, a failed one, and whose it was (D4)', () => {
  const at = (mtimeMs, size) => ({ mtimeMs, size });
  const T = 1_000_000_000;
  const N = T + 700_000;
  const done = (goodAt, failedAt, over = {}) => ({ goodAt, failedAt, busyAt: null, isRunning: false, ...over });
  assert.deepEqual(fetchFrom([null, null], null, null, N), done(null, null), 'never fetched');
  assert.deepEqual(fetchFrom([at(T, 90), at(T + 5000, 80)], null, null, N), done(T + 5000, null), 'the newest file with content');
  assert.deepEqual(fetchFrom([at(T, 90)], T + 9000, null, N), done(T + 9000, null), 'the kept time survives a file emptied since');
  assert.deepEqual(fetchFrom([at(T + 60_000, 0), at(T, 90)], null, null, N), done(T, T + 60_000), 'an empty file newer and over ten minutes old: a failed fetch elsewhere');
  assert.deepEqual(fetchFrom([at(T - 60_000, 0), at(T, 90)], null, null, N), done(T, null), 'an empty file older than the good one is no failure now');
  const own = { at: T + 61_000, words: 'terminal prompts disabled' };
  assert.deepEqual(fetchFrom([at(T + 60_000, 0)], T, { isRunning: false, failure: own }, N), done(T, T + 61_000, { own }), "this session's own failure, with git's words");
  assert.deepEqual(fetchFrom([at(T + 90_000, 0)], T, { isRunning: false, failure: own }, N), done(T, T + 90_000), 'a failure elsewhere after ours');
  assert.deepEqual(fetchFrom([at(T + 90_000, 50)], T, { isRunning: false, failure: own }, N), done(T + 90_000, null), 'a good fetch after ours');
  assert.deepEqual(fetchFrom([], null, { isRunning: true, failure: null }, N), done(null, null, { isRunning: true }));
  const noStart = { at: T + 5000, words: 'git could not start' };
  assert.deepEqual(fetchFrom([at(T, 90)], null, { isRunning: false, failure: noStart }, N), done(T, T + 5000, { own: noStart }), 'a failure that left FETCH_HEAD alone');
});

test('fetchFrom: an empty FETCH_HEAD under ten minutes old, as long as the cockpit gives its own, is a fetch still running, unless it is this session\'s own (F2, D1; plan 2026-12-22-2352-removing-pressing-showing, D4a, H3.200)', () => {
  const at = (mtimeMs, size) => ({ mtimeMs, size });
  const T = 1_000_000_000;
  const done = (goodAt, failedAt, busyAt, over = {}) => ({ goodAt, failedAt, busyAt, isRunning: false, ...over });
  const good = at(T, 90);
  for (const age of [20_000, 61_000, 599_000]) {
    const empty = at(T + 100_000, 0);
    assert.deepEqual(fetchFrom([empty, good], null, null, T + 100_000 + age), done(T, null, T + 100_000), `${age / 1000} s old: no failure, busy`);
  }
  assert.deepEqual(fetchFrom([at(T + 100_000, 0), good], null, null, T + 700_000), done(T, T + 100_000, null), 'ten minutes old: a failure elsewhere');
  const own = { at: T + 100_500, words: 'terminal prompts disabled' };
  assert.deepEqual(fetchFrom([at(T + 100_000, 0), good], null, { isRunning: false, failure: own }, T + 101_000), done(T, T + 100_500, null, { own }), "this session's failure, its file 1 s old");
  assert.deepEqual(
    fetchFrom([at(T + 130_000, 0), good], null, { isRunning: false, failure: own }, T + 140_000),
    done(T, T + 100_500, T + 130_000, { own }),
    "this session's failure stays its own while a younger empty file from elsewhere comes after it",
  );
  const shownElse = { goodAt: T, failedAt: T + 100_000, busyAt: null, isRunning: false };
  assert.deepEqual(fetchFrom([at(T + 300_000, 0), good], null, null, T + 310_000, shownElse), done(T, T + 100_000, T + 300_000), 'a failure from elsewhere shown stays while a new attempt runs');
  const shownOwn = { ...shownElse, failedAt: own.at, own };
  assert.deepEqual(fetchFrom([at(T + 300_000, 0), good], null, null, T + 310_000, shownOwn), done(T, own.at, T + 300_000, { own }), 'its words too');
  assert.deepEqual(fetchFrom([at(T + 300_000, 0), good], null, null, T + 900_000, shownElse), done(T, T + 300_000, null), 'once ten minutes old it is the newest failure');
  assert.deepEqual(fetchFrom([at(T + 300_000, 0), at(T + 305_000, 90)], null, null, T + 310_000, shownElse), done(T + 305_000, null, null), 'once filled it is a good fetch');
  assert.deepEqual(fetchFrom([at(T + 300_000, 0), good], T + 300_000, null, T + 301_000, shownElse), done(T + 300_000, null, null), 'a kept time as new as the empty file: a good fetch with no refs, no failure and not busy');
  assert.deepEqual(fetchFrom([at(T + 300_000, 0), good], T + 300_500, null, T + 301_000), done(T + 300_500, null, null), 'a kept time newer than the empty file');
  assert.deepEqual(
    fetchFrom([at(T + 300_000, 0), good], null, null, T + 310_000, { goodAt: T + 400_000, failedAt: T + 100_000, busyAt: null, isRunning: false }),
    done(T, T + 100_000, T + 300_000),
    'a shown failure is kept by its own time',
  );
  assert.deepEqual(fetchFrom([at(T + 300_000, 0), at(T + 200_000, 90)], null, null, T + 310_000, shownElse), done(T + 200_000, null, T + 300_000), 'a shown failure older than the good fetch is gone');
});

test("fetchWords: git's own words for a failed fetch, or why there are none (D5)", () => {
  const ASK = 'C:/Users/dev/AppData/Local/Temp/dforge-no-askpass';
  const https = `error: unable to start ${ASK}: No such file or directory\nfatal: could not read Username for 'https://git.example-company.com': terminal prompts disabled\n`;
  assert.equal(fetchWords({ stderr: https, exitCode: 128 }, ASK), "could not read Username for 'https://git.example-company.com': terminal prompts disabled");
  const ssh = '\nssh: connect to host git.example-company.com port 22: Connection refused\r\nfatal: Could not read from remote repository.\n';
  assert.equal(fetchWords({ stderr: ssh, exitCode: 128 }, ASK), 'ssh: connect to host git.example-company.com port 22: Connection refused');
  assert.equal(FETCH_TIMEOUT_MS, 600_000, 'the most that the host gives a program (plan 2026-12-22-2352-removing-pressing-showing, D4a, H3.200)');
  assert.equal(fetchWords({ rejectedAfterMs: 600_000 }, ASK), 'no answer in 10 minutes', 'the limit that ran out');
  assert.equal(fetchWords({ rejectedAfterMs: 601_250 }, ASK), 'no answer in 10 minutes');
  assert.equal(fetchWords({ rejectedAfterMs: 40 }, ASK), 'git could not start');
  assert.equal(fetchWords({ stderr: '  \n', exitCode: 1 }, ASK), 'git ended with code 1');
  assert.equal(fetchWords({ stderr: `error: cannot run ${ASK}\n`, exitCode: 128 }, ASK), 'git ended with code 128', 'only the askpass line');
});

// ---- No text freezes the cockpit (2026-12-17, D9): a hook has 10 s of its own time ----

const MB = 1_000_000;
const planWith = ({ title = 'T', asked = '1. a', fields = '', phases = '### Phase 1: x (done)', sessions = 'Session 1: phase 1', log = '' }) =>
  `# ${title}\n\n**Asked:** ${asked}\n${fields}\n\n## Phases\n\n${phases}\n\n## Sessions\n\n${sessions}\n\n## Log\n\n${log}\n`;
const HOSTILE = {
  'one long word': 'a'.repeat(MB),
  'one long number': '1'.repeat(MB),
  'inner spaces': `a${' '.repeat(MB)}b`,
  'slashes': `${'/'.repeat(MB)}x`,
  'parentheses': `${' ('.repeat(MB / 2)}x`,
  'dashes': `1${'-'.repeat(MB)}x`,
  'table bars': '| '.repeat(MB / 2),
};

const quick = (what, work) => {
  const since = performance.now();
  const read = work();
  const ms = performance.now() - since;
  assert.ok(ms < 1000, `${what}: ${Math.round(ms)} ms`);
  return read;
};

for (const [shape, text] of Object.entries(HOSTILE)) {
  test(`1 MB of ${shape} is read in under a second, wherever it stands`, () => {
    const at = {
      title: { title: text },
      asked: { asked: `1. ${text}` },
      panel: { fields: `**Panel:** ${text}` },
      approved: { fields: `**Approved:** ${text}` },
      closed: { fields: `**Closed:** 2026-12-17 ${text}` },
      worktree: { fields: `**Worktree:** ${text}` },
      heading: { phases: `### Phase 1: ${text}` },
      'heading, done': { phases: `### Phase 1: ${text} (building from ${text}) (done)` },
      sessions: { sessions: `Session 1: phases ${text}` },
      log: { log: `- Owner choice 1 (${text}): x` },
    };
    for (const [where, parts] of Object.entries(at)) {
      const plan = planWith(parts);
      quick(`parsePlan, ${where}`, () => parsePlan(plan));
      quick(`choicesOf, ${where}`, () => choicesOf(plan));
    }
    quick('isPlan', () => isPlan('a.md', text));
    quick('parseHandoff', () => parseHandoff(`# x handoff ${text}\n\n## Next\n\n1. ${text}\n\n## Not verified\n\n- none${text}\n`));
    quick('parseReport', () => parseReport(`# Verification: x\n\n## Asked items\n\n| # | Asked | Result |\n|---|---|---|\n| 1 | ${text} | done and checked |\n| ${text} |\n\n## Gates\n\n| a | b | c |\n|---|---|---|\n| x | y | ${text} |\n`));
    quick('findReport', () => findReport('a.md', ['b.md'], { 'b.md': `# Verification: ${text}` }));
  });
}

test('many of a thing are read in under a second too', () => {
  const spaced = Array.from({ length: 500 }, (_, i) => `### Phase ${i + 1}: a${' '.repeat(2000)}b (done)`).join('\n');
  assert.equal(quick('500 headings of 2,000 spaces', () => parsePlan(planWith({ phases: spaced }))).phases.length, 500);
  const asks = Array.from({ length: 100_000 }, (_, i) => `${i + 1}. a`).join(' ');
  assert.equal(quick('100,000 asks', () => parsePlan(planWith({ asked: asks }))).asks, 100_000);
  quick('a step of 100,000 lines', () => parseHandoff(`## Next\n\n1. a\n${'   b\n\n'.repeat(100_000)}`));
  const line = '- Owner choice 1 ('.repeat(MB / 18);
  assert.deepEqual(quick('a Log line of open choices', () => choicesOf(planWith({ log: line }))), []);
  assert.equal(quick('the same, closed at its end', () => choicesOf(planWith({ log: `${line}a): x` }))).length, 1);
});

test('a Sessions line gives its first 500 phase numbers in all, ranges together', () => {
  const read = sessions => quick(sessions.slice(0, 40), () => parsePlan(planWith({ sessions }))).sessions;
  assert.equal(read('Session 1: phases 1-100000000')[0].phases.length, 500);
  assert.equal(read('Session 1: phases 99999999999999999999-999999999999999999999999')[0].phases.length, 500);
  const many = read(Array.from({ length: 5000 }, (_, i) => `Session ${i + 1}: phases 1-999`).join(' · '));
  assert.equal(many.length, 5000);
  assert.equal(many.reduce((sum, one) => sum + one.phases.length, 0), 500);
  assert.deepEqual(read('Session 1: phases 1 - 3, 5 · Session 2: phases 7-8 in parallel · Session 3: Verify — each ends'), [
    { k: 1, phases: [1, 2, 3, 5] },
    { k: 2, phases: [7, 8] },
    { k: 3, phases: 'verify' },
  ]);
});

test('a Sessions table gives its first 500 phase numbers in all, and a hostile one is read in under a second', () => {
  const table = rows => `| Session | Phases |\n|---|---|\n${rows}`;
  const read = sessions => quick(sessions.slice(0, 40), () => parsePlan(planWith({ sessions }))).sessions;
  const many = read(table(Array.from({ length: 5000 }, (_, i) => `| ${i + 1} | 1–999 |`).join('\n')));
  assert.equal(many.length, 5000);
  assert.equal(many.reduce((sum, one) => sum + one.phases.length, 0), 500);
  for (const text of Object.values(HOSTILE)) {
    read(table(`| 1 | ${text} |`));
    read(table(`| ${text} | 1 |`));
    read(`| Session | Phases ${text}`);
  }
  read(table('| 1 — 2 '.repeat(MB / 8)));
  read(`Session 1: phases ${'1 — '.repeat(MB / 4)}2`);
  read(`Session 1: phases 1${' '.repeat(MB)}— 2 —${' '.repeat(MB)}3`);
});

test('the one-pass readers read what the patterns did', () => {
  const heading = text => parsePlan(planWith({ phases: `### Phase 2: ${text}` })).phases[0];
  assert.deepEqual(heading('  a (b)  (building from a1b2c3d)  (done) '), { n: 2, name: 'a (b)', done: true, building: null });
  assert.deepEqual(heading('a (building from a1b2c3d)'), { n: 2, name: 'a', done: false, building: 'a1b2c3d' });
  assert.deepEqual(heading('a (building)'), { n: 2, name: 'a', done: false, building: true });
  assert.deepEqual(heading('a (building from the top)'), { n: 2, name: 'a', done: false, building: true });
  assert.deepEqual(heading('a (building of x)'), { n: 2, name: 'a (building of x)', done: false, building: null });
  const asks = asked => parsePlan(planWith({ asked })).asks;
  assert.equal(asks('1. Node 22. works 2. b\n3. c'), 3);
  assert.equal(asks('1. 2. x'), 1, 'two asks share no space');
  assert.equal(asks('1. a 02. b 3. c'), 1);
  assert.deepEqual(choicesOf(planWith({ log: 'x · Owner choice 2 (Quote (every) field): y · Owner choice 3 (b): z\nOwner choice 1 (a): b' })), [{ n: 1, name: 'a' }, { n: 2, name: 'Quote (every) field' }]);
});

test('D8: the note names of a call, as the pattern before found them', () => {
  const OLD = /(\*|\$\w+|[})%])?([\w.-]*handoff\.md)/gi;
  const old = text => [...text.matchAll(OLD)].filter(one => one[1] !== '*').map(([, before, name]) => ({ name, isEnd: before !== undefined || /^[.-]/.test(name) }));
  const N = '2026-12-10-export-csv.handoff.md';
  for (const text of [
    `cat docs/dforge/plans/${N}`, `cat > "\${P}.handoff.md"`, `cat > "docs/$DAY-export-csv.handoff.md"`, "($plan + '.handoff.md')", '"$DAY"-export-csv.handoff.md', 'ls plans/*.handoff.md', 'ls *handoff.md',
    `cat HANDOFF.md docs/${N}; cat > "$P.handoff.md"`, '%P%.handoff.md', '$handoff.md', '$xhandoff.md', '$x.handoff.md.bak', 'a.handoff.md.handoff.md', 'handoff.mdx', '-handoff.md', 'Write the handoff.md note', '$(x)a-handoff.md', 'no note here', '$$a.handoff.md', '*$a.handoff.md',
  ]) assert.deepEqual(noteNames(text).map(({ name, isEnd }) => ({ name, isEnd })), old(text), text);
});

test('D8: a megabyte of any of it is looked through in under a second', () => {
  for (const [shape, text] of Object.entries({ ...HOSTILE, 'folders': 'a/'.repeat(MB / 2) + 'handoff.md', 'one folder': `${'a'.repeat(MB)}/handoff.md`, 'noted folders': 'a/handoff.md '.repeat(MB / 13), 'note names': 'handoff.md '.repeat(MB / 11), 'names in one word': 'handoff.md'.repeat(MB / 10), 'variables': '$a'.repeat(MB / 2) })) quick(shape, () => noteNames(text));
  assert.deepEqual(noteNames(`${'a'.repeat(MB)}-x.handoff.md`), [{ folder: null, name: `${'a'.repeat(187)}-x.handoff.md`, isEnd: true }], 'a name is at most 200 characters');
});

// ---- Resume: the notes, where one belongs, and the next step (plan 2026-12-20-1505-resume-button) ----

test('notes: of plans, of a folder with none, the questions ones and those in a folder of plans/; none of a plan that is over', () => {
  const work = (name, files) => ({ folder: `docs/dforge/work/${name}`, files: filesOf(files) });
  const listings = [
    work('2026-12-20-0930-csv', { 'plan.md': 1, 'handoff.md': 50, 'questions.handoff.md': 60 }),
    work('2026-12-20-1000-nursery-characters', { 'design.md': 1, 'handoff.md': 40 }),
    work('2026-12-20-1100-over', { 'plan.md': 1, 'handoff.md': 90 }),
    work('2026-12-20-1200-unread', { 'plan.md': 1, 'handoff.md': 5 }),
    { folder: 'docs/dforge/plans', files: filesOf({ '2026-12-10-old.md': 1, '2026-12-10-old.handoff.md': 30, '2026-12-10-old-questions.handoff.md': 35, '2026-12-10-plant-physics.handoff.md': 20, 'a-questions.md': 1, 'a-questions.handoff.md': 3, 'HANDOFF.md': 99, 'notes.md': 99 }) },
    { folder: 'docs/dforge/plans/2026-12-01-nested', files: filesOf({ 'plan.md': 1, 'handoff.md': 10 }) },
    { folder: 'docs/dforge/plans/2026-12-02-done', files: filesOf({ 'plan.md': 1, 'handoff.md': 80 }) },
  ];
  const plans = {
    'docs/dforge/work/2026-12-20-0930-csv/plan.md': { title: 'Export CSV', isOver: false },
    'docs/dforge/work/2026-12-20-1100-over/plan.md': { title: 'Over', isOver: true },
    'docs/dforge/plans/2026-12-10-old.md': { title: 'Old', isOver: false },
    'docs/dforge/plans/a-questions.md': { title: 'A questions', isOver: false },
    'docs/dforge/plans/2026-12-01-nested/plan.md': { title: 'Nested', isOver: false },
    'docs/dforge/plans/2026-12-02-done/plan.md': { title: 'Done', isOver: true },
  };
  const notes = notesIn(listings, plans);
  assert.deepEqual(notes.map(one => [one.name, one.mtimeMs, one.isQuestions, one.plan === null]), [
    ['Export CSV', 60, true, false],
    ['Export CSV', 50, false, false],
    ['nursery-characters', 40, false, true],
    ['Old', 35, true, false],
    ['Old', 30, false, false],
    ['plant-physics', 20, false, true],
    ['Nested', 10, false, false],
    ['unread', 5, false, false],
    ['A questions', 3, false, false],
  ]);
  assert.equal(notes[0].path, 'docs/dforge/work/2026-12-20-0930-csv/questions.handoff.md');
  assert.equal(notes.at(-2).plan, 'docs/dforge/work/2026-12-20-1200-unread/plan.md', 'a plan that cannot be read is still its plan');
});

test('whereOf: each part of the line by its kind, a missing one not guessed', () => {
  const where = line => whereOf(`# X handoff 1 — 2026-12-20\n**Where:** ${line}\n**Resume:** with dforge:handoff.\n`);
  const none = { folder: null, branch: null, isDetached: false, commit: null };
  assert.deepEqual(where('D:/Repositories/darkraise-games/plant-tycoon · main · 3372efbd7'), { folder: 'D:/Repositories/darkraise-games/plant-tycoon', branch: 'main', isDetached: false, commit: '3372efbd7' });
  assert.deepEqual(where('`D:\\work\\shop\\` · `dforge/x` · `abc1234`'), { folder: 'D:/work/shop', branch: 'dforge/x', isDetached: false, commit: 'abc1234' });
  assert.deepEqual(where('/srv/shop · detached · abc1234'), { folder: '/srv/shop', branch: null, isDetached: true, commit: 'abc1234' });
  assert.deepEqual(where('abc1234'), { ...none, commit: 'abc1234' });
  assert.deepEqual(where('main'), { ...none, branch: 'main' });
  assert.deepEqual(where('main · abc1234'), { ...none, branch: 'main', commit: 'abc1234' });
  assert.deepEqual(where('/srv/shop'), { ...none, folder: '/srv/shop' });
  assert.deepEqual(where('/srv/shop · not pushed yet'), { ...none, folder: '/srv/shop' }, 'words are no branch');
  assert.deepEqual(where('~/shop · abc1234'), { ...none, commit: 'abc1234' }, 'a path from home is neither');
  for (const text of ['# X handoff 1\n', '', null, undefined]) assert.deepEqual(whereOf(text), none);
});

test("noteStands: the folder, then the branch, the plan's before the note's, then the only worktree", () => {
  const at = (line, over = {}) => noteStands({ where: whereOf(line === null ? '' : `**Where:** ${line}`), plan: null, root: 'D:/work/shop', branch: 'main', worktrees: 1, ...over });
  const HERE = { kind: 'here' };
  const UNKNOWN = { kind: 'unknown' };
  assert.deepEqual(at('D:/work/shop · main · abc1234'), HERE);
  assert.deepEqual(at('d:\\Work\\Shop · main · abc1234', { worktrees: 4 }), HERE, 'one folder, two spellings');
  assert.deepEqual(at('/d/work/shop · main · abc1234', { worktrees: 4 }), HERE, 'a drive as Git Bash writes it (plan 2026-12-22-2352-removing-pressing-showing, D4a, H3.17)');
  assert.deepEqual(at('/d/work/other · main · abc1234'), { kind: 'folder', folder: 'd:/work/other' }, 'which any shell of Windows finds');
  assert.deepEqual(at('/d/work/shop · main · abc1234', { root: '/srv/d/work/shop' }), { kind: 'folder', folder: '/d/work/shop' }, 'where no path has a drive it is a folder');
  assert.deepEqual(at('/D/work/shop · main · abc1234', { root: '/d/work/shop' }), { kind: 'folder', folder: '/D/work/shop' });
  assert.deepEqual(at('D:/work/other · main · abc1234'), { kind: 'folder', folder: 'D:/work/other' });
  assert.deepEqual(at('D:/work/shop · dforge/x · abc1234'), { kind: 'branch', branch: 'dforge/x', now: 'main' });
  assert.deepEqual(at('D:/work/shop · dforge/x · abc1234', { branch: null }), { kind: 'branch', branch: 'dforge/x', now: null });
  assert.deepEqual(at('D:/work/shop · detached · abc1234'), { kind: 'branch', branch: null, now: 'main' });
  assert.deepEqual(at('D:/work/shop · detached · abc1234', { branch: null }), HERE);
  // The plan's line wins over the note's, both ways.
  const plan = branch => ({ branch, folder: null });
  assert.deepEqual(at('D:/work/shop · old · abc1234', { plan: plan('main') }), HERE);
  assert.deepEqual(at('D:/work/shop · detached · abc1234', { plan: plan('main') }), HERE);
  assert.deepEqual(at('D:/work/shop · main · abc1234', { plan: plan('dforge/x') }), { kind: 'branch', branch: 'dforge/x', now: 'main' });
  // No folder on the line, or no line: never another folder.
  for (const line of ['abc1234', null]) {
    assert.deepEqual(at(line), HERE);
    assert.deepEqual(at(line, { worktrees: 4 }), UNKNOWN);
    assert.deepEqual(at(line, { worktrees: 4, plan: plan(null) }), UNKNOWN);
    assert.deepEqual(at(line, { worktrees: 4, plan: plan('main') }), HERE);
    assert.deepEqual(at(line, { worktrees: 4, plan: plan('dforge/x') }), { kind: 'branch', branch: 'dforge/x', now: 'main' });
  }
  assert.deepEqual(at('main', { worktrees: 4 }), HERE, 'one worktree alone has a branch out');
  assert.deepEqual(at('dforge/x'), { kind: 'branch', branch: 'dforge/x', now: 'main' });
  // dforge 6.7 named the worktree alone.
  assert.deepEqual(at(null, { plan: { branch: null, folder: 'D:/work/shop/.claude/worktrees/x' } }), { kind: 'folder', folder: 'D:/work/shop/.claude/worktrees/x' });
  // Outside Git the folder alone counts.
  assert.deepEqual(at('D:/work/shop', { branch: undefined, worktrees: 0 }), HERE);
  assert.deepEqual(at(null, { branch: undefined, worktrees: 0 }), HERE);
  assert.deepEqual(at('D:/work/other', { branch: undefined, worktrees: 0 }), { kind: 'folder', folder: 'D:/work/other' });
});

const VERIFY_ANSWER = `The branch is one commit ahead of main. It's left as it is, unpushed and unmerged.

How should the branch land: push it for a pull request, or leave it?

## Next

1. **Recommended:** Plan the cockpit's small bugs — the design's next part, and it waits for nothing · \`Plan docs/dforge/work/2026-12-20-1032-owner-list-1220/design.md part A1 with dforge:planning.\`
2. Push the branch for a pull request — CI is the one check left · \`git push -u origin dforge/2026-12-20-1505-resume-button\`
`;

test('nextPrompt: the last code of the first step under Next, else the last line alone', () => {
  const plan = 'Plan docs/dforge/work/2026-12-20-1032-owner-list-1220/design.md part A1 with dforge:planning.';
  assert.deepEqual(nextPrompt(VERIFY_ANSWER), { text: plan, isCode: true });
  // Words of a real answer (2026-12-20): a step with code in its middle.
  assert.equal(nextPrompt("Done.\n\n## Next\n\n1. **Recommended:** Fix F1 before this lands, so a `../` start line ends a waiting run as it did on main. · `Plan F1 of docs/dforge/work/x/verify.md with dforge:planning.`\n2. Push · `git push`").text, 'Plan F1 of docs/dforge/work/x/verify.md with dforge:planning.');
  assert.equal(nextPrompt('## Next\n\n1. First,\n   then `git push`\n2. Last · `gh pr create`').text, 'git push', 'a step that wraps');
  assert.equal(nextPrompt('## Next\n\n1. Wait for CI.\n2. Merge · `gh pr merge 1`'), null, 'the first step alone counts');
  assert.deepEqual(nextPrompt('Ready.\n\n`Build docs/dforge/work/x/plan.md (dforge:using-dforge).`'), { text: 'Build docs/dforge/work/x/plan.md (dforge:using-dforge).', isCode: true });
  assert.deepEqual(nextPrompt('Ready.\n\nContinue docs/dforge/work/x/plan.md\n'), { text: 'Continue docs/dforge/work/x/plan.md', isCode: false });
  assert.deepEqual(nextPrompt('```\nContinue docs/dforge/work/x/plan.md\n```'), { text: 'Continue docs/dforge/work/x/plan.md', isCode: false });
  assert.equal(nextPrompt(''), null);
});

test('promptForm: only the two forms, whole and under this checkout; the others are to copy, or nothing', () => {
  const form = (text, isCode = true) => promptForm({ text, isCode }, 'D:/work/shop');
  const design = 'docs/dforge/work/2026-12-20-1032-x/design.md';
  const plan = 'docs/dforge/work/2026-12-20-1032-x/plan.md';
  assert.deepEqual(form(`Plan ${design} part A1 with dforge:planning.`), { kind: 'plan', path: design });
  assert.deepEqual(form(`Plan ${design} with dforge:planning.`, false), { kind: 'plan', path: design });
  assert.deepEqual(form(`Plan d:\\Work\\shop\\${design.replace(/\//g, '\\')} with dforge:planning.`.replace('\\design.md', '/design.md')), { kind: 'plan', path: design });
  for (const text of [`Build ${plan}`, `Build ${plan} (dforge:using-dforge).`, `Continue ${plan}.`, `Continue D:/work/shop/${plan}`, `Continue /d/work/shop/${plan}`]) assert.deepEqual(form(text), { kind: 'build', path: plan }, text);
  for (const text of [
    `Plan F2 and F3 of ${plan.replace('plan.md', 'verify.md')} with dforge:planning.`,
    `Plan ${design} part A1 with dforge:planning. Then push it.`,
    `Plan ${design} part A1 and B with dforge:planning.`,
    `Please build ${plan}`,
    `Continue ${plan} and push it`,
    `Build D:/work/other/${plan}`,
    `Build /c/work/shop/${plan}`,
    'Build docs/dforge/work/../../../x/plan.md',
    'Build docs/dforge/work/../plan.md',
    'Build docs/plans/x/plan.md',
    `Build ../shop/${plan}`,
    'Brainstorm porting dforge with dforge:brainstorming.',
    'rm -rf ~/toy',
  ]) assert.equal(form(text), null, text);
  for (const text of ['git push -u origin x', 'gh pr merge 102 --merge', "cd 'D:/work/shop'; claude 'Plan x'", `Close ${plan}: landed by PR #1.`]) {
    assert.deepEqual(form(text), { kind: 'copy' }, text);
    assert.equal(form(text, false), null, 'a sentence that begins so is no line to copy');
  }
});

// ---- A stricter reader (plan 2026-12-20-1946-cockpit-bugs, D1-D3); the shapes are those of real plans, made anonymous ----

const headed = (...top) => parsePlan(`# T\n\n${top.join('\n')}\n\n## Phases\n\n### Phase 1: a\n`);

test('reader: a field reads with its colon inside, outside or missing, and after a dash', () => {
  for (const of of [name => `**${name}:**`, name => `**${name}**`, name => `**${name}**:`, name => `- **${name}:**`, name => `* **${name}**`]) {
    const text = ['Asked', 'Design', 'Panel', 'Approved', 'Branch', 'Worktree', 'Closed'].map((name, i) => `${of(name)} ${['1. One. 2. Two.', 'docs/x/design.md · part 1', 'ui; 2 confirmed and fixed, 0 refuted', '2026-12-20', 'dforge/x', '.claude/worktrees/x', '2026-12-21 — done'][i]}`);
    const plan = headed(...text);
    assert.deepEqual([plan.askNumbers, plan.isPart, plan.panel, plan.approved, plan.branch, plan.worktree, plan.closed], [[1, 2], true, { confirmed: 2, refuted: 0 }, '2026-12-20', 'dforge/x', '.claude/worktrees/x', { date: '2026-12-21', why: 'done' }], text[0]);
    assert.equal(isPlan('plan.md', `# T\n\n${text.join('\n')}\n`), true);
  }
  for (const label of ['**Where**', '**Where**:', '- **Where:**']) assert.equal(whereOf(`# x handoff 1\n${label} C:/a/b · main · a1b2c3d\n`).branch, 'main', label);
  assert.equal(headed('**Asked:** 1. a', '**Approvedly** 2026-12-20').approved, null);
  assert.equal(headed('**Asked:** 1. a').isPart, false);
});

test('reader: asks in a list under the label or under "## Asked", with gaps and from above 1', () => {
  const asks = text => parsePlan(`# T\n\n${text}\n\n## Phases\n`).askNumbers;
  assert.deepEqual(asks('**Asked:**\n2. The second\n3. The third'), [2, 3]);
  assert.deepEqual(asks('**Asked:** the part of the list this plan takes:\n\n2. The second\n5. The fifth,\n   on two lines\n9. The ninth'), [2, 5, 9]);
  assert.deepEqual(asks('**Panel:** -\n\n## Asked\n\n2. Two\n\n3. Three\n   1. its own list\n   4. of steps'), [2, 3]);
  assert.deepEqual(asks('**Asked:** 1. Node 22. 2. b\n4. d'), [1, 2, 4]);
  assert.deepEqual(asks('**Asked:** 1. Support Node\n22. 2. Keep it'), [1, 2], 'a number that a line only happens to begin with');
  assert.deepEqual(asks('**Asked:** see below\n\n## Asked\n\n1. One'), [1]);
  assert.deepEqual(asks('**Asked (changed by the owner at approval: 2024 stays):** 1. One 2. Two'), [1, 2], 'a word on the label');
  assert.deepEqual(asks('**Asked:** 2. Two 3. Three'), [2, 3]);
  assert.deepEqual(asks('**Asked:**\n\n1. One\n\n2. Two\n\n   more of it\n\n5. Five\n\n**Approved:** -'), [1, 2, 5], 'a blank line between the asks');
  assert.deepEqual(asks('**Asked:** 1. One\n\n2. Two'), [1, 2]);
  assert.deepEqual(asks('**Asked:** 1. One 2. Two\n\nWhat was read: 3. the code 4. the tests'), [1, 2], 'a paragraph after them');
  assert.deepEqual(asks('**Asked:** 1. One 2. Two\n\n1. A step\n2. Another'), [1, 2]);
  // Under "## Asked" a real session noted what the other part takes: the "2." of its "part 2." is no ask, or the report would owe it a row and the branch be kept.
  assert.deepEqual(asks('## Asked\n\n1. One\n3. Three\n\n(Asks 4 and 5, the import, are part 2. Ask 2 was dropped.)'), [1, 3]);
  assert.deepEqual(asks('## Asked\n\n1. One\n3. Three\nThe rest is part 2.'), [1, 3], 'right under the list');
  assert.deepEqual(asks('## Asked\n\n1. One\n\nThe rest is part 2. It comes\nlater, as part 3.'), [1]);
  assert.deepEqual(asks('## Asked\n\nFrom the talk of May 2.\n\n1. One\n\n~~2. Two~~ — dropped: no use\n\n3. Three,\n   on two lines\n'), [1, 3], 'a dropped one between blank lines');
  assert.deepEqual(asks('## Asked\n\nThe owner said: 1. One 2. Two'), [1, 2], 'a list in one line');
});

test('reader: a fenced example gives no heading, field or phase; a fence that stays open hides nothing', () => {
  const example = fence => [fence, '**Approved:** 2026-01-01', '## Phases', '### Phase 9: never', '## Sessions', 'Session 9: phase 9', fence.slice(0, 3).replace('`js', '```')].join('\n');
  for (const fence of ['```', '~~~', '```markdown']) {
    const plan = parsePlan(`# T\n\n**Asked:** 1. a\n\n${example(fence)}\n\n**Approved:** 2026-12-20\n\n## Phases\n\n### Phase 1: a\n\n${example(fence)}\n\n### Phase 2: b\n`);
    assert.deepEqual([plan.approved, plan.phases.map(one => one.n), plan.sessions], ['2026-12-20', [1, 2], []], fence);
  }
  const nested = parsePlan('# T\n\n**Asked:** 1. a\n\n````\n```\n## Phases\n```\n````\n\n## Phases\n\n### Phase 1: a\n');
  assert.equal(nested.phases.length, 1);
  assert.equal(parsePlan('# T\n\n**Asked:** 1. a\n\n```\n\n## Phases\n\n### Phase 1: a\n').phases.length, 1);
  assert.equal(parsePlan('# T\n\n**Asked:** 1. a\n\n```js x``` y\n\n## Phases\n\n### Phase 1: a\n').phases.length, 1);
});

test('reader: an approval and a closing count only when they begin with a date, and say so', () => {
  const at = value => headed('**Asked:** 1. a', `**Approved:** ${value}`);
  for (const value of ['no', 'yes, by the owner', 'Phase 0 only (owner, 2026-12-18)', 'December 19, 2026, the plan below']) {
    assert.equal(at(value).approved, null, value);
    assert.deepEqual(at(value).problems, ['"**Approved:**" has no date: not approved'], value);
  }
  assert.equal(at('`2026-12-20`, by the owner').approved, '2026-12-20');
  for (const value of ['-', '', '<filled at approval>']) assert.deepEqual(at(value).problems, [], value);
  const closed = headed('**Asked:** 1. a', '**Closed:** given up by the owner');
  assert.deepEqual([closed.closed, closed.problems], [null, ['"**Closed:**" has no date: not closed']]);
});

test('reader: a plan with no asks read says so', () => {
  assert.deepEqual(headed('**Asked:** the register, rows 1-12').problems, ['No asks read: write "## Asked" and under it "1. …"']);
  assert.deepEqual(headed('**Approved:** 2026-12-20').problems, ['No asks read: write "## Asked" and under it "1. …"']);
});

test('reader: Sessions are read from every line, and one that also verifies keeps its phases', () => {
  const read = (body, phases = 2) => parsePlan(`# T\n\n**Asked:** 1. a\n\n## Phases\n\n${Array.from({ length: phases }, (_, i) => `### Phase ${i + 1}: a`).join('\n')}\n\n## Sessions\n\n${body}\n\n## Log\n`);
  const want = [{ k: 1, phases: [1, 2] }, { k: 2, phases: [3, 4], verify: true }];
  assert.deepEqual(read('The sessions:\n\n- Session 1: phases 1-2\n- **Session 2:** phases 3-4 and Verify — each ends with a note').sessions, want);
  assert.deepEqual(read('Session 1: phases 1-2 ·\nSession 2: phases 3-4 and Verify').sessions, want);
  assert.deepEqual(read('Session 1: phases 1-2 · Session 2: Verify\n\nSession 2: may take 3 hours').sessions, [{ k: 1, phases: [1, 2] }, { k: 2, phases: 'verify' }]);
  assert.deepEqual(sessionOf(want, 'built'), { k: 2, of: 2, phases: [3, 4], verify: true });
  const each = 'One phase per session, sessions 1 to 3 in phase order; session 3 pushes the\nbranch · Session 4: Verify — each ends with a handoff note. Phases 1 and 2\nmay each take two.';
  assert.deepEqual(read(each, 3).sessions, [{ k: 1, phases: [1] }, { k: 2, phases: [2] }, { k: 3, phases: [3] }, { k: 4, phases: 'verify' }]);
  assert.deepEqual([read(each, 5).sessions, read(each, 5).problems], [[], [SESSIONS_NOT_READ]], 'numbers that do not agree are not guessed');
});

const reportOf = (rows, gateRows = ['| Unit | `npm test` | pass | 1 s |'], header = '| # | Asked | Result | Evidence |') => `# Verification: x\n\n## Asked items\n\n${header}\n|---|---|---|---|\n${rows.join('\n')}\n\n## Gates\n\n| Gate | Command | Result | Time |\n|---|---|---|---|\n${gateRows.join('\n')}\n`;
const askedPlan = (...numbers) => parsePlan(`# T\n\n**Asked:**\n${numbers.map(n => `${n}. Ask`).join('\n')}\n`);
const ONE = '| 1 | One | done and checked | a |';
const TWO = '| 2 | Two | done and checked | b |';

test('report: closed only with a row for every ask, each one of the three words, and its gates', () => {
  const plan = askedPlan(1, 2);
  const closes = (...given) => isClosed(plan, parseReport(reportOf(...given)));
  assert.equal(closes([ONE, TWO]), true);
  assert.equal(closes([ONE, '| **2** | Two | **done and checked** | b |']), true, 'bold or not');
  assert.equal(closes([ONE, '| 2a | Two | `done and checked` | b |', '| 2b | Two | Done and checked | b |']), true, 'the parts of an ask');
  for (const result of ['**gap**', 'half met', 'done and checked, but not on Windows', 'done', '', 'not verified']) assert.equal(closes([ONE, `| 2 | Two | ${result} | b |`]), false, result);
  assert.equal(closes([ONE]), false, 'a missing row');
  assert.equal(closes([ONE, TWO, TWO]), false, 'a doubled row');
  assert.equal(closes([ONE, TWO, '| extra | Three | done and checked | b |']), false, 'a row of no ask');
  assert.equal(closes([ONE, TWO], []), false, 'no gates');
  assert.equal(closes([ONE, TWO], ['| None | | | |']), true, 'a table that says there is none');
  assert.equal(closes([ONE, TWO], ['| Unit | x | none | |']), true);
  assert.equal(isClosed(askedPlan(2, 5), parseReport(reportOf([TWO, '| 5 | Five | done and checked | |']))), true, 'asks with a gap between them');
  assert.equal(isClosed(askedPlan(2, 5), parseReport(reportOf([ONE, TWO]))), false);
});

test('report: what does not read counts as not verified and is named', () => {
  const report = parseReport(reportOf([ONE, '| 2 | Two | half met | b |', '| 3 | Three | **gap**: no tests | c |', '| 1 | One | done and checked | again |', '| x | Four | done and checked | d |']));
  assert.deepEqual(report.rows.map(row => [row.n, row.label, row.result]), [[1, '1', 'done and checked'], [2, '2', 'not verified'], [3, '3', 'gap'], [1, '1', 'not verified'], [null, 'x', 'not verified']]);
  assert.deepEqual(report.unread, ['2', '3', '1', 'x']);
  assert.equal(reportSummary(report).finished, false);
  assert.deepEqual(asksWithoutRow([1, 2, 7, 9], report), [7, 9]);
});

// `| A3 | … | gap |` among the asks was read as ask 3, whose own row said "done and checked".
test('report: an acceptance line among the asks answers the ask of its number only when no other row does', () => {
  const read = rows => parseReport(reportOf(rows)).rows.map(row => [row.label, row.n, row.isLine ?? false, row.result]);
  const line = (label, result = 'done and checked') => `| ${label} | Line | ${result} | c |`;
  assert.deepEqual(read([ONE, TWO, line('A1'), line('**A2** UI', 'gap'), line('A9: Escape', 'not verified')]), [
    ['1', 1, false, 'done and checked'],
    ['2', 2, false, 'done and checked'],
    ['A1', null, true, 'done and checked'],
    ['A2 UI', null, true, 'gap'],
    ['A9: Escape', 9, true, 'not verified'],
  ]);
  assert.deepEqual(parseReport(reportOf([ONE, line('A1', 'gap')])).unread, [], 'such a row reads');
  const closes = (...rows) => isClosed(askedPlan(1, 2), parseReport(reportOf(rows)));
  assert.equal(closes(ONE, TWO, line('A1'), line('A9')), true);
  assert.equal(closes(ONE, TWO, line('A1', 'gap')), false);
  // What closed before goes on closing: an ask that has the line of its number alone, and asks that are called so themselves.
  assert.equal(closes(ONE, line('A2')), true);
  assert.deepEqual(asksWithoutRow([1, 2, 7], parseReport(reportOf([ONE, line('A2')]))), [7]);
  assert.equal(closes(line('A1'), line('A2: Two')), true);
  assert.deepEqual(read([line('A1'), line('A2: Two', 'gap')]), [['A1', 1, false, 'done and checked'], ['A2: Two', 2, false, 'gap']]);
});

test('report: only the first table under Asked items holds the asks; one that cannot be read is an error', () => {
  const second = reportOf([ONE]).replace('\n## Gates', '\nMeasured:\n\n| Case | Before | After |\n|---|---|---|\n| 1 | 20 s | 4 s |\n\n## Gates');
  assert.deepEqual(parseReport(second).rows.length, 1);
  assert.equal(isClosed(askedPlan(1), parseReport(second)), true);
  for (const text of ['# Verification: x\n\n## Asked items\n\nAll of it.\n', reportOf([]), reportOf(['| a | One | done and checked | |'])]) assert.deepEqual(parseReport(text), { error: 'No "## Asked items" table' });
  const fenced = reportOf([ONE]).replace('## Asked items', '```\n## Asked items\n\n| 1 | x | gap | |\n```\n\n## Asked items');
  assert.equal(isClosed(askedPlan(1), parseReport(fenced)), true);
});

test("finding: a pipe in a table's cell does not shift its columns", () => {
  const rows = ['| 1 | Read `a \\| b` and `c | d` | done and checked | `x | y` |', '| 2 | A \\| B | done and checked | |'];
  const report = parseReport(reportOf(rows, ['| Unit | `npm test | tail -5` | pass | 1 s |', '| Lint | ``a ` | b`` | pass | 1 s |']));
  assert.deepEqual(report.rows.map(row => row.result), ['done and checked', 'done and checked']);
  assert.equal(report.rows[0].asked, 'Read `a | b` and `c | d`');
  assert.deepEqual(report.gates, { pass: 2, fail: 0, ci: 0, none: 0 });
  const lone = parseReport(reportOf(['| 1 | A line of ``` alone, then ` again | done and checked | the rest |']));
  assert.equal(lone.rows[0].result, 'done and checked', 'a lone run of backticks keeps the row as it is');
});

test('finding: a report of csv-export.md is not the report of export.md', () => {
  const heads = { 'csv-export.verify.md': '# Verification: CSV\n\n**Plan:** docs/dforge/plans/csv-export.md · **Head:** abc' };
  assert.equal(findReport('export.md', ['export.md', 'csv-export.md', 'csv-export.verify.md'], heads), null);
  assert.equal(findReport('csv-export.md', ['r.md'], { 'r.md': heads['csv-export.verify.md'] }), 'r.md');
  for (const plan of ['`docs\\x\\export.md`', 'export.md.', '[p](x/export.md)']) assert.equal(findReport('export.md', ['r.md'], { 'r.md': `# Verification: x\n\n**Plan:** ${plan}` }), 'r.md', plan);
});

test('folder plan: a plan.md in a folder of plans/ is a piece of its own, also with an Approved line alone', () => {
  const folder = 'docs/dforge/plans/2026-12-18-ui';
  const piece = head => piecesIn([{ folder, files: filesOf({ 'plan.md': 1, 'handoff.md': 2, 'verify.md': 3 }), heads: { 'plan.md': head } }])[0];
  const approved = '# The interface\n\n**Approved:** 2026-12-19\n\nText.\n';
  for (const head of [D1, approved]) assert.deepEqual(piece(head), { name: '2026-12-18-ui', plan: { path: `${folder}/plan.md`, mtimeMs: 1 }, note: { path: `${folder}/handoff.md`, mtimeMs: 2 }, report: { path: `${folder}/verify.md`, mtimeMs: 3 }, isOld: false });
  assert.equal(piece('# Ideas\n\n## Later\n\n**Approved:** 2026-12-19\n').plan, null);
  assert.deepEqual(placeOf(`${folder}/plan.md`), { name: '2026-12-18-ui', folder, note: `${folder}/handoff.md`, report: `${folder}/verify.md`, isOld: false });
  assert.deepEqual(piecesIn([{ folder: 'docs/dforge/plans', files: filesOf({ 'old.md': 1, 'plan.md': 2 }), heads: { 'old.md': approved, 'plan.md': approved } }]), [], 'a flat file still needs its asks');
});

const told = (kind, text, given) => problemsOf(kind, text, given).map(one => `${one.line}: ${one.words}`);

test('check: a label in another form is named with its line and the right one', () => {
  const plan = top => `# T\n\n${top}\n\n## Phases\n\n### Phase 1: a\n`;
  assert.deepEqual(told('plan', plan('**Asked:** 1. a\n**Approved:** -')), []);
  for (const label of ['**Asked**', '**Asked**:', '- **Asked:**', 'Asked:', '__Asked:__', '### Asked:']) {
    const [first] = problemsOf('plan', plan(`${label} 1. a`));
    assert.equal(first.line, 3, label);
    assert.match(first.words, /write "\*\*Asked:\*\*"/, label);
  }
  assert.match(told('plan', plan('**Asked:** 1. a\n**Design** x'))[0], /^4: .*"\*\*Design:\*\*"/);
  // What the owner changed at the approval stands on that label: the reader takes it, and nobody is sent to take it out.
  assert.deepEqual(told('plan', plan('**Asked (changed by the owner at approval: 2024 stays):** 1. a\n**Approved:** -')), []);
  for (const label of ['- **Asked (2024 stays):**', '**Asked (2024 stays)**:', '**asked (2024 stays):**']) assert.match(told('plan', plan(`${label} 1. a`))[0], /^3: a label in another form/, label);
});

test('check: what the reader leaves out of a plan, by line', () => {
  const text = '# T\n\n**Asked:** all of it\n**Approved:** yes\n**Closed:** done\n\n## Phases\n\n### Phase 1 - a\n\n#### Phase 2: b\n\n## Sessions\n\nTwo.\n';
  const said = told('plan', text);
  assert.deepEqual(said.map(one => one.split(':')[0]), ['3', '4', '5', '9', '11', '13']);
  assert.match(said[0], /No asks read: write "## Asked" and under it "1\. …"/);
  assert.match(said[1], /not approved.*2026-12-20/);
  assert.match(said[3], /write "### Phase 1: /);
  assert.match(said[5], /Session 1: phases 1-2 · Session 2: Verify/);
  assert.match(told('plan', '# T\n\n**Asked:** 1. a\n\n## Phases\n\nOne.\n')[0], /^5: No phase read/);
  assert.deepEqual(told('plan', crlf(D1)), []);
  assert.deepEqual(told('plan', '# T\n\n**Asked:** 1. a\n\n## Phases\n\n### Phase 1: a\n\n```\n### Phase 2 - x\n**Asked** y\n```\n'), [], 'a fenced example');
});

test('check: a design needs its status and its asks', () => {
  assert.deepEqual(told('design', '# T\n**Status:** not planned\n\n## Asked\n\n1. a\n'), []);
  assert.deepEqual(told('design', '# T\n**Status** planned\n\n## Asked\n\n- a\n').map(one => one.slice(0, 2)), ['2:', '4:']);
  assert.match(told('design', '# T\n\n## Asked\n\n1. a\n')[0], /No "\*\*Status:\*\*" line/);
});

// The owner lost four of 22 asks so: every part landed clean, and no list had them (C3.69, E3.37).
test('check: an ask of a design that no part of its roadmap takes is told', () => {
  const design = (roadmap, asked = '1. a\n2. b\n3. c\n4. d') => `# T\n**Status:** partly planned — 1 of 2 parts\n\n## Asked\n\n${asked}\n\n## Roadmap\n\n${roadmap}\n\n## Next\n\nPart 9.\n`;
  const table = (...cells) => `| Part | Asks | Areas it changes | Depends on | Folder |\n|---|---|---|---|---|\n${cells.map((asks, i) => `| ${i + 1} | ${asks} | src/ | - | - |`).join('\n')}`;
  const [one, ...others] = told('design', design(table('1, 2', '4')));
  assert.match(one, /^11: no part of the roadmap takes ask 3: give each to one, or strike it out under "## Asked" with the reason/);
  assert.deepEqual(others, []);
  assert.match(told('design', design(table('2')))[0], /^11: no part of the roadmap takes ask 1, 3, 4/);
  // The forms that real roadmaps have.
  for (const cells of [['1, 2', '3, 4'], ['1-3', '4'], ['1 to 4'], ['1 and 2', '3', "4's button"], ['1 (Codex), 2', 'from 3 (A2) the skill files', '9 (4)'], ['1', 'all the others'], ['1, 2; one merge at a time (3)', '4']]) assert.deepEqual(told('design', design(table(...cells))), [], cells.join(' | '));
  assert.deepEqual(told('design', design(table('1, 2', '4'), '1. a\n2. b\n~~3. c~~ — dropped: not wanted\n4. d')), [], 'one that is struck out');
  assert.deepEqual(told('design', design(table('1, 2', '4'), '1. a\n2. b\n3. ~~c~~ dropped: not wanted\n4. d')), [], 'or behind its number');
  assert.deepEqual(told('design', design('One plan; no parts.')), []);
  assert.deepEqual(told('design', design(table('<the asks it takes>'))), [], "a row of the template's that nobody has filled");
  assert.match(told('design', design(table('1, 2, 4', '-')))[0], /takes ask 3/, 'a part that takes none');
  assert.deepEqual(told('design', design('| Part | What |\n|---|---|\n| 1 | the reader |')), [], 'a table with no asks');
  assert.deepEqual(told('design', design(table('1')).replace('## Roadmap', '## Ways')), [], 'and one that is no roadmap');
});

test('check: a report is held against the asks of its plan', () => {
  const plan = askedPlan(1, 2, 3);
  assert.deepEqual(told('verify', reportOf([ONE, TWO, '| 3 | Three | gap | c |']), { plan }), []);
  const said = told('verify', reportOf([ONE, '| 2 | Two | half met | b |', '| 1 | One | gap | |', '| x | One | gap | |'], []), { plan });
  assert.deepEqual(said.map(one => one.split(':')[0]), ['3', '8', '9', '10', '12']);
  assert.match(said[0], /No row for ask 3/);
  assert.match(said[1], /"half met".*"done and checked", "not verified" or "gap"/);
  assert.match(said[4], /No gate read/);
  assert.match(told('verify', '# Verification: x\n')[0], /^1: No "## Asked items" table/);
  assert.deepEqual(told('verify', reportOf([ONE])), [], 'with no plan known its asks are not asked for');
});

// A mark that is not read counts as none: the phase is built again, or a run stops for want of progress (D3.12).
test('check: a phase whose mark is in another form is told, with the right ones', () => {
  const plan = heading => `# T\n\n**Asked:** 1. a\n\n## What there is\n\n### Phase 1: not of this plan (Done)\n\n## Phases\n\n### Phase 1: One (done)\n\n${heading}\n`;
  for (const mark of ['(Done)', '(done, abc1234)', '— done', '- done', '(done).', '**(done)**', '(done) ✓', '(in progress)', '(done) 538a494)', '(deferred: 1)', '(deferred: item 1)', '(building abc1234)', '(built)', '(finished)', '✅', '(done) (abc1234)']) {
    const [one, ...others] = told('plan', plan(`### Phase 2: Two ${mark}`));
    assert.match(one, /^13: a mark that is not read, so phase 2 counts as not begun: end its heading with "\(done\)", "\(deferred 1\)" or "\(building from <sha7>\)"/, mark);
    assert.deepEqual(others, [], mark);
  }
  for (const heading of ['### Phase 2: Two', '### Phase 2: Two (done)', '### Phase 2: Two (building)', '### Phase 2: Two (building from HEAD)', '### Phase 2: Two (building from abc1234)', '### Phase 2: Two (deferred 1)', '### Phase 2: Two (deferred items 1 and 2)', '### Phase 2: The queue (started by the cockpit)', '### Phase 2: Say what is done', '### Phase 2: Docs — building the site', '### Phase 2: Undone work (a second look)']) assert.deepEqual(told('plan', plan(heading)), [], heading);
});

// The card said "panel done", in green, of a plan whose line said "not run" (C3.25, E3.09).
test('a Panel line that says that nobody has read the plan is no panel, and the owner is told before it is built', () => {
  const plan = (panel, phases = '### Phase 1: One') => `# T\n\n**Asked:** 1. a\n${panel === null ? '' : `**Panel:** ${panel}\n`}**Approved:** 2026-12-22\n**Lands by:** keep\n\n## Phases\n\n${phases}\n`;
  for (const panel of ['not run; the owner approved the mockups and the plan directly', 'none before the build (a removal, no design question open)', 'nobody could be reached', 'self-reviewed', '**not run**: the reviewer gave no answer', 'no panel: a small fix', 'skipped', '- (left out at the owner\'s word)', '-', null]) {
    assert.equal(parsePlan(plan(panel)).panel, null, String(panel));
    const [one, ...others] = told('plan', plan(panel), { isOwnerHere: true });
    assert.match(one, /^\d: no reviewer has read this plan: say so to the owner before it is built/, String(panel));
    assert.deepEqual(others, []);
    assert.deepEqual(told('plan', plan(panel)), [], 'in a run nobody is told');
    assert.deepEqual(told('plan', plan(panel, '### Phase 1: One (done)'), { isOwnerHere: true }), [], 'nor once it is being built');
  }
  assert.deepEqual(told('plan', plan('-').replace('**Approved:** 2026-12-22', '**Approved:** -'), { isOwnerHere: true }), [], 'a draft is on its way to its panel');
  for (const panel of ['requirements, design; judge opus', "the design was read by the programme's reviewer and judge", 'No findings: requirements, design; judge opus', 'requirements; no judge (no findings)']) {
    assert.equal(parsePlan(plan(panel)).panel, 'done', panel);
    assert.deepEqual(told('plan', plan(panel), { isOwnerHere: true }), [], panel);
  }
});

// The landing goes by the asked rows: a difference that stands in the UI table alone went to main under "done and checked" (G3.121).
test('check: a screen that is not as approved is held against its ask, and a plan with UI lines needs a UI row', () => {
  const plan = parsePlan('# T\n\n**Asked:** 1. Retry. 2. Sort. 3. Print.\n\n## Acceptance\n\n- A1 UI (asked 1): the error state has a Retry button — driven\n- A2 (asked 2): test `sorts`\n- A3 UI (asked 1, 3): the empty state\n- A10 UI (UX-4 focus): Escape\n');
  assert.deepEqual(plan.uiLines, [{ name: 'A1', asks: [1] }, { name: 'A3', asks: [1, 3] }, { name: 'A10', asks: [] }]);
  assert.equal(parsePlan(D1).uiLines, undefined, 'only a plan that has some');
  const says = (rows, ask1 = 'done and checked', asks = [`| 1 | Retry | ${ask1} | a |`]) => told('verify', `${reportOf([...asks, TWO, '| 3 | Print | done and checked | c |'])}${rows === null ? '' : `\n## UI\n\n| Line | Flow and state | Screenshot | Matches the mockup |\n|---|---|---|---|\n${rows.join('\n')}\n`}`, { plan });
  assert.deepEqual(says(['| A1 | the load fails | evidence/a.png | yes |', '| A3 | empty | - | tests only: no such width |']), []);
  const [one, ...others] = says(['| A1, UX-1 to UX-3 | the load fails | evidence/a.png | no: the Retry button is missing |', '| A3 | empty | evidence/b.png | yes |']);
  assert.match(one, /^21: "no" for A1, UX-1 to UX-3, and its ask reads "done and checked": fix the screen, or write "gap" there, or "not verified" when only the owner's yes is missing/);
  assert.deepEqual(others, []);
  // The ask says it already, whichever of the two words it has.
  for (const result of ['gap', 'not verified']) assert.deepEqual(says(['| A1 | x | - | **no**: the button is missing |'], result), [], result);
  // An acceptance line among the asks says it for its ask only when that one has no row of its own.
  const NO = ['| A1 | x | - | no: the button is missing |'];
  assert.equal(says(NO, '', [ONE, '| A1 | the button | gap | a |']).length, 1);
  assert.deepEqual(says(NO, '', ['| A1 | the button | gap | a |']), []);
  assert.equal(says(['| A10 | focus | - | No: Escape leaves it |']).length, 1, 'a line that names no ask is held against all');
  assert.deepEqual(says(['| A10 | focus | - | no: Escape leaves it |'], 'gap'), []);
  assert.deepEqual(says(['| A1 | x | a.png | nothing differs |']), [], 'another word that begins so');
  for (const none of [null, []]) assert.match(says(none)[0], /No row under "## UI", and the plan marks A1, A3, A10 as UI: one row each, with its screenshot, or "tests only: <why>"/);
  assert.deepEqual(told('verify', reportOf([ONE, TWO]), { plan: askedPlan(1, 2) }), [], 'a plan with no screen');
});

test('check: the words the model is given, and none when all is read', () => {
  assert.equal(checkWords('docs/dforge/work/x/plan.md', []), null);
  const words = checkWords('docs/dforge/work/x/plan.md', [{ line: 3, words: 'One' }, { line: 9, words: 'Two' }]);
  assert.match(words, /^dforge: .*docs\/dforge\/work\/x\/plan\.md/);
  assert.match(words, /\n- line 3: One\n- line 9: Two/);
  assert.equal(kindOf('docs/dforge/work/x/plan.md'), 'plan');
  assert.equal(kindOf('docs/dforge/plans/x/design.md'), 'design');
  assert.equal(kindOf('docs/dforge/work/x/verify.md'), 'verify');
  for (const path of ['docs/dforge/work/x/handoff.md', 'docs/dforge/work/x/evidence/plan.md', 'docs/plans/x/plan.md', 'docs/dforge/plans/plan.md']) assert.equal(kindOf(path), null, path);
});

test('check: no text freezes it', () => {
  for (const [shape, text] of Object.entries({ ...HOSTILE, 'fences': '```a\n'.repeat(MB / 5), 'growing fences': Array.from({ length: 1400 }, (_, i) => '`'.repeat(1403 - i)).join('\n'), 'backticks': '` `` '.repeat(MB / 5) })) {
    for (const kind of ['plan', 'design', 'verify']) quick(`${kind}, ${shape}`, () => problemsOf(kind, `# T\n\n**Asked** 1. ${text}\n\n${text}\n\n## Asked items\n\n| a | b | c |\n|---|---|---|\n| 1 | ${text.replaceAll('\n', ' ')} | gap |\n`, { plan: askedPlan(1) }));
  }
});

// ---- Designs without a plan (plan 2026-12-23-0010-cockpit-layout, D5) ----

const design = (status, table = '') => `# Nursery characters\n\n${status}\n\n## Asked\n\n1. a\n${table === '' ? '' : `\n## Roadmap\n\n${table}\n`}`;
const roadmap = (...rows) => ['| Part | Asks | Areas it changes | Depends on | Folder |', '|---|---|---|---|---|', ...rows.map(([part, needs, folder]) => `| ${part} | 1 | \`a.mjs\` | ${needs} | ${folder} |`)].join('\n');

test('designOf: only a Status that says not or partly planned asks for a plan', () => {
  for (const [status, isPlanned] of [
    ['**Status:** not planned', false],
    ['**Status**: Not planned — waits for the drawings', false],
    ['**Status:** partly planned — 1 of 3 parts', false],
    ['**Status:** planned — plan.md', true],
    ['**Status:** done — 2026-12-20', true],
    ['**Status:** dropped — not worth it', true],
    ['**Status:** built without a plan — a1b2c3d', true],
    ['', true],
    // The words of its text are no status.
    ['## Decided\n\n**Status:** not planned', true],
    ['```\n**Status:** not planned\n```', true],
  ]) assert.deepEqual(designOf(design(status)), { name: 'Nursery characters', isPlanned, parts: null }, status);
});

test('designOf: of a roadmap the parts with no folder are left, and the next is the first whose needs have one', () => {
  const partly = (...rows) => designOf(design('**Status:** partly planned — 1 of 3 parts', roadmap(...rows)));
  const parts = (...rows) => partly(...rows).parts;
  assert.deepEqual(parts(['1 dflow retired', '-', '`docs/dforge/work/a`'], ['8 The list and the CI', '5, 7', ''], ['9 The layout', '8', '-'], ['10 The desktop', '9', '']), { left: ['8 The list and the CI', '9 The layout', '10 The desktop'], all: 4, next: '8' });
  for (const [next, ...rows] of [
    ['C', ['A — the skills', 'B', ''], ['B the relay', 'C (landed; A shares it)', ''], ['C — Codex', '-', '']],
    ['A1', ['A1 Bugs', 'R', ''], ['R Resume', '-', '`docs/dforge/work/r`']],
    ['2', ['Part 2: the store', '-', '<its folder once it has one>']],
    // No number of its own: by its place. Two that wait for each other: the first.
    ['2', ['1 One', '-', 'x'], ['The import', '-', '']],
    ['1', ['1 One', '2', ''], ['2 Two', '1', '']],
    // A capital letter that is a word of the name is no label; with a blank behind it one only where every part has one.
    ['1', ['A settings page', '-', ''], ['Icons', '-', '']],
    ['1', ['A settings page', '-', '']],
    ['1', ['I/O layer', '-', ''], ['Store', '-', '']],
    ['1', ['E-mail import', '-', ''], ['2 Store', '-', '']],
    ['B', ['B Worktrees', '-', ''], ['C1 Handoff', '-', '']],
    ['A', ['A — the cockpit', '-', ''], ['B — the store', '-', '']],
    ['A', ['A: the cockpit', '-', ''], ['Icons', '-', '']],
    ['B', ['A', 'B', ''], ['B', '-', '']],
    ['C', ['A) the cockpit', '-', 'x'], ['B) the store', 'C', ''], ['C) the list', '-', '']],
    // Two that begin with the same letter have no label by it; a part struck out has kept its own.
    ['1', ['A settings page', '-', ''], ['A list of files', '-', '']],
    ['C', ['~~A Bugs~~', '-', ''], ['B Worktrees', 'C', ''], ['C Handoff', '-', '']],
    // Struck out it is not to be planned, and nothing waits for it.
    ['3', ['~~2 Two~~', '-', ''], ['3 Three', '2', '']],
  ]) assert.equal(parts(...rows)?.next, next, JSON.stringify(rows));
  // Every part has its folder: only the line was not written anew. A table with no Folder says nothing of its parts.
  assert.deepEqual([partly(['1 One', '-', 'x']).isPlanned, partly(['1 One', '-', 'x']).parts], [true, null]);
  assert.deepEqual(designOf(design('**Status:** not planned', '| Part | Asks |\n|---|---|\n| 1 | 1 |')).parts, null);
});

test('designOf: no text freezes it', () => {
  for (const [shape, text] of Object.entries({ ...HOSTILE, brackets: '('.repeat(MB), 'a word': 'a'.repeat(MB) })) {
    const cell = text.replaceAll('\n', ' ');
    quick(shape, () => designOf(`# ${cell}\n\n**Status:** not planned ${text}\n\n${text}\n\n## Roadmap\n\n${roadmap([cell, cell, ''], ['2', cell, ''])}\n`));
  }
  quick('many parts', () => designOf(design('**Status:** not planned', roadmap(...Array.from({ length: 20_000 }, (_, i) => [`${i + 1} x`, `${i}`, ''])))));
});
