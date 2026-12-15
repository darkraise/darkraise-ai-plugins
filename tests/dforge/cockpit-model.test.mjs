// The cockpit's parser: what the cards read from a plan, its handoff note and
// its verification report (the parsing table in the cockpit's mockups).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  currentPhase,
  findReport,
  isFinished,
  isPlan,
  parseHandoff,
  parsePlan,
  parseReport,
  planOrder,
  reportSummary,
  sessionOf,
} from '../../plugins/dforge/hooks/cockpit/model.mjs';
import { DEFAULTS, ESCAPE_FOCUS, cleanFolder, escapeStep, optionsFrom, toggleCard } from '../../plugins/dforge/hooks/cockpit/settings.mjs';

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

test('parsePlan reads the title, asks, panel, approval, phases, sessions and log of D1', () => {
  for (const text of [D1, crlf(D1)]) {
    const plan = parsePlan(text);
    assert.equal(plan.title, 'Export orders to CSV');
    assert.equal(plan.asks, 6);
    assert.deepEqual(plan.panel, { confirmed: 3, refuted: 1 });
    assert.equal(plan.approved, '2026-12-10');
    assert.deepEqual(plan.phases, [
      { n: 1, name: 'Parse the order query', done: true },
      { n: 2, name: 'Column mapping', done: true },
      { n: 3, name: 'Streaming writer', done: false },
      { n: 4, name: 'Download button', done: false },
    ]);
    assert.equal(plan.marked, true);
    assert.deepEqual(plan.sessions, [
      { k: 1, phases: [1, 2] },
      { k: 2, phases: [3, 4] },
      { k: 3, phases: 'verify' },
    ]);
    assert.equal(plan.log.length, 5);
    assert.equal(plan.log[4], '2026-12-12 phase 3: the writer flushes every 1000 rows — memory stays flat on the 2M-row sample');
    assert.deepEqual(plan.problems, []);
  }
});

test('asks are counted 1, 2, 3 in sequence, so a number inside an item is not an ask', () => {
  assert.equal(parsePlan('# T\n\n**Asked:** 1. Support Node 22. 2. Keep 3.5 working.\n').asks, 2);
  assert.equal(parsePlan('# T\n\n**Asked:** 1. One\n2. Two on the next line\n3. Three\n\n4. Not part of it\n').asks, 3);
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
});

test('an approval with words after its date reads as the date', () => {
  assert.equal(parsePlan(fixture('older-format.md')).approved, '2026-11-03');
  assert.equal(parsePlan('# T\n**Approved:** yes, by the owner\n').approved, 'yes, by the owner');
});

test('a plan with no Phases heading has no phases and says so; its Log may be empty or missing', () => {
  const older = parsePlan(fixture('older-format.md'));
  assert.equal(older.title, 'Plan: migrate the importer to the queue');
  assert.equal(older.phases, null);
  assert.equal(older.marked, false);
  assert.deepEqual(older.problems, ['No "## Phases" heading: phases not shown.']);
  assert.equal(older.log, null);
  assert.deepEqual(older.sessions, []);

  const draft = parsePlan(fixture('not-approved.md'));
  assert.deepEqual(draft.log, []);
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

test('the 92-character title and the CRLF importer plan read whole', () => {
  const plan = parsePlan(crlf(fixture('importer-rework.md')));
  assert.ok(plan.title.length >= 92);
  assert.equal(plan.phases.length, 11);
  assert.equal(plan.phases[3].name, 'Retry policy for the remote store that handles every transient failure');
  assert.deepEqual(plan.panel, { confirmed: 6, refuted: 2 });
  assert.deepEqual(plan.log, []);
});

test('parseHandoff reads the note number, date, next step and the item counts', () => {
  for (const text of [fixture('export-csv.handoff.md'), crlf(fixture('export-csv.handoff.md'))]) {
    assert.deepEqual(parseHandoff(text), {
      n: 2,
      date: '2026-12-12',
      next: 'Phase 3: write the streaming writer test',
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
  assert.deepEqual(parseHandoff(note), { n: 1, date: '2026-12-01', next: 'Start phase 2', done: 3, notVerified: 0, gaps: 0 });
  assert.deepEqual(parseHandoff('# Nothing here\n'), { n: null, date: null, next: null, done: 0, notVerified: 0, gaps: 0 });
  assert.equal(parseHandoff(''), null);
});

test('only items at the start of a line count: sub-items under an item are part of it', () => {
  const note = ['# X handoff 3 — 2026-12-02', '## Done and checked', '- Phase 1: the tests cover:', '  - a', '  - b', '- Phase 2: done.', '## Next', '  - a sub-item', '1. Verify'].join('\n');
  assert.equal(parseHandoff(note).done, 2);
  assert.equal(parseHandoff(note).next, 'Verify');
});

test('a lone item that starts None, Nothing or n/a counts 0, a word that only begins so still counts', () => {
  const note = gaps => ['# X handoff 1 — 2026-12-01', '## Gaps against the ask', `- ${gaps}`].join('\n');
  assert.equal(parseHandoff(note('None known. Asked 1 and 2 are built; Verify decides.')).gaps, 0);
  assert.equal(parseHandoff(note('Nothing left.')).gaps, 0);
  assert.equal(parseHandoff(note('Nonetheless the export is slow.')).gaps, 1);
});

test('a file that starts with a byte-order mark reads as one without', () => {
  assert.equal(parsePlan('\uFEFF# Export orders\n\n**Asked:** 1. a 2. b\n').title, 'Export orders');
  assert.equal(parseHandoff('\uFEFF# X handoff 2 — 2026-12-02\n').n, 2);
  assert.equal(isPlan('x.md', '\uFEFF**Asked:** 1. a'), true);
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
});

test('parseReport counts the asked rows by result and the gates by pass', () => {
  for (const text of [fixture('export-csv.verify.md'), crlf(fixture('export-csv.verify.md'))]) {
    const report = parseReport(text);
    assert.equal(report.rows.length, 6);
    assert.deepEqual(report.rows[4], { n: 5, asked: 'Excel opens the file', result: 'not verified' });
    assert.deepEqual(report.rows[5], { n: 6, asked: 'Export over 1M rows', result: 'gap' });
    assert.deepEqual(report.gates, { pass: 3, fail: 0 });
    assert.deepEqual(reportSummary(report), { done: 4, notVerified: 1, gap: 1, total: 6, gatesPass: 3, gatesTotal: 3, finished: false });
    assert.equal(isFinished(report), false);
  }
  const clean = parseReport(fixture('export-csv.verify.md').replace(/not verified/, 'done and checked').replace(/\| gap \|/, '| done and checked |').replace('| pass | 12 s', '| fail | 12 s'));
  assert.deepEqual(clean.gates, { pass: 2, fail: 1 });
  assert.equal(isFinished(clean), true);
  assert.deepEqual(parseReport('# Verification: x\n\nno table'), { error: 'No "## Asked items" table' });
  assert.equal(isFinished({ error: 'x' }), false);
});

test('planOrder: plans with a note first (newest note first), then those with no report, then the rest', () => {
  const order = planOrder([
    { path: 'a.md', mtimeMs: 50 },
    { path: 'b.md', mtimeMs: 10, noteMtimeMs: 20 },
    { path: 'c.md', mtimeMs: 90, report: { finished: true } },
    { path: 'd.md', mtimeMs: 5, noteMtimeMs: 70 },
    { path: 'e.md', mtimeMs: 60 },
    { path: 'f.md', mtimeMs: 99, report: { finished: false } },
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
  assert.equal(plan.log, null);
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

test('settings: a stored value that fails its check reads as the default', () => {
  assert.deepEqual(optionsFrom({}), { cards: ['plan', 'phases', 'handoff', 'verify', 'log', 'context'], limits: true, openAtStart: 'always', collapsed: [] });
  assert.deepEqual(optionsFrom({ cards: 'plan', limits: 'yes', openAtStart: 'sometimes', collapsed: 7 }), optionsFrom({}));
  assert.deepEqual(optionsFrom({ cards: [], collapsed: ['nope'] }).cards, DEFAULTS.cards);
  assert.deepEqual(optionsFrom({ cards: ['log', 'plan', 'nope'], limits: false, openAtStart: 'with-plan', collapsed: ['log'] }), { cards: ['plan', 'log'], limits: false, openAtStart: 'with-plan', collapsed: ['log'] });
});

test('settings: a card toggles in its fixed place, and the last shown one stays', () => {
  assert.deepEqual(toggleCard(DEFAULTS.cards, 'log'), ['plan', 'phases', 'handoff', 'verify', 'context']);
  assert.deepEqual(toggleCard(['plan', 'context'], 'log'), ['plan', 'log', 'context']);
  assert.equal(toggleCard(['verify'], 'verify'), null);
  assert.deepEqual(toggleCard(['verify'], 'plan'), ['plan', 'verify']);
});

test('settings: a typed folder keeps its words, with forward slashes and no trailing one', () => {
  assert.equal(cleanFolder('  docs/specs/plans/ '), 'docs/specs/plans');
  assert.equal(cleanFolder('..\\shared\\plans\\'), '../shared/plans');
  assert.equal(cleanFolder('/srv/plans'), '/srv/plans');
  assert.equal(cleanFolder('C:\\work\\plans'), 'C:/work/plans');
  assert.equal(cleanFolder('   '), null);
  assert.equal(cleanFolder('/'), '/');
});

test('settings: Escape steps back one level, and leaves the cards view alone', () => {
  assert.equal(escapeStep('settings', true), 'close-field');
  assert.equal(escapeStep('reset', false), 'settings');
  assert.equal(escapeStep('settings', false), 'cards');
  assert.equal(escapeStep('cards', false), null);
});

test('settings: after each Escape step the focus lands on the control that led into what was left, one the pane draws', () => {
  assert.deepEqual({ ...ESCAPE_FOCUS }, { 'close-field': 'folder-change', settings: 'options-reset', cards: 'pane-settings' });
  const pane = fs.readFileSync(fileURLToPath(new URL('../../plugins/dforge/hooks/cockpit/register.tsx', import.meta.url)), 'utf8');
  for (const key of Object.values(ESCAPE_FOCUS)) assert.match(pane, new RegExp(`<Button key="${key}"`));
  assert.match(pane, /ESCAPE_FOCUS\[step\]/);
});
