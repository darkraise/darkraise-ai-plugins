// The cockpit's cards as text: every row and headline equals the mockup's
// (docs/dforge/plans/2026-12-15-dforge-cockpit.mockups.html, kept locally).
// Version 2's cards are compared, text and colour, with fixtures/cockpit/mockups-2.json:
// `python docs/dforge/plans/2026-12-15-dforge-cockpit-2.mockgen/mockgen.py --json <it>`
// writes it from the generator of the approved mockups.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { accountFrom } from '../../plugins/dforge/hooks/cockpit/account.mjs';
import { cellWidth } from '../../plugins/dforge/hooks/cockpit/meter.mjs';
import { parseHandoff, parsePlan, parseReport } from '../../plugins/dforge/hooks/cockpit/model.mjs';
import { repoFrom } from '../../plugins/dforge/hooks/cockpit/repo.mjs';
import { effectiveBudget } from '../../plugins/dforge/hooks/cockpit/settings.mjs';
import {
  accountCard,
  contextCard as contextCard2,
  contextCardV1 as contextCard,
  dueLines,
  emptyPlanCard,
  handoffCard,
  logCard,
  meterRuns,
  noPlansCard,
  phasesCard,
  planCard,
  plansCard,
  repoCard,
  switcherText,
  unreadPlanCard,
  verifyCard as verifyCard2,
  verifyCardV1 as verifyCard,
  withoutControls,
  wrap,
  wrapRuns,
} from '../../plugins/dforge/hooks/cockpit/view.mjs';

const fixture = name => fs.readFileSync(fileURLToPath(new URL(`fixtures/cockpit/${name}`, import.meta.url)), 'utf8');
const D1 = fixture('export-csv.md');
const D1u = D1.replace(/ \(done\)/g, '');
const D3a = D1.replace(/(### Phase [34]: [^\n]+)/g, '$1 (done)');
const D4 = fixture('importer-rework.md');
const D5 = fixture('not-approved.md');
const NOTE = parseHandoff(fixture('export-csv.handoff.md'));
const REPORT = parseReport(fixture('export-csv.verify.md'));
const NOTE_PATH = 'docs/plans/2026-12-10-export-csv.handoff.md';
const REPORT_PATH = 'docs/plans/2026-12-10-export-csv.verify.md';
const AT_380K = { tokens: 380_000, window: 1_000_000 };
const AT_560K = { tokens: 560_000, window: 1_000_000 };
const WIDE = 52;
const NARROW = 36;
const text = runs => runs.map(one => one.text).join('');
const rows = card => card.rows.map(text);
const AUTO = ['docs/plans', 'docs/dforge/plans', 'plans'];
const LIMITS = [{ kind: 'five_hour', percent: 22 }, { kind: 'seven_day', percent: 41 }];

test('every row of every card fits its width', () => {
  const cards = [
    planCard({ plan: parsePlan(D4), path: 'docs/plans/2026-12-01-importer-rework.md' }, NARROW),
    phasesCard({ plan: parsePlan(D4) }, NARROW),
    contextCard({ context: { tokens: 380_000, window: 1_000_000 }, limits: LIMITS, showLimits: true }, NARROW),
    emptyPlanCard({ folders: AUTO, isSet: false }, NARROW),
    handoffCard({ plan: parsePlan(D1), note: NOTE, notePath: NOTE_PATH, context: AT_560K }, NARROW),
    verifyCard({ report: REPORT, reportPath: REPORT_PATH }, NARROW),
    logCard({ plan: parsePlan(D1) }, NARROW),
  ];
  for (const card of cards) for (const row of rows(card)) assert.ok(cellWidth(row) <= NARROW, `${card.key}: ${row}`);
});

test('S1: no plan in the auto folders, and no context reading yet', () => {
  const plan = emptyPlanCard({ folders: AUTO, isSet: false }, WIDE);
  assert.equal(text(plan.headline), 'none');
  assert.deepEqual(rows(plan), [
    'No dforge plan in docs/plans, docs/dforge/plans or',
    'plans.',
    'dforge:planning writes one; Settings can name',
    'another folder.',
  ]);
  const context = contextCard({ context: null, limits: LIMITS, showLimits: true }, WIDE);
  assert.equal(text(context.headline), 'no reading yet');
  assert.deepEqual(rows(context), ['Shown after the first reply of this session.']);
  assert.deepEqual(rows(contextCard({ context: { window: 1_000_000 }, limits: [], showLimits: true }, WIDE)), ['Shown after the first reply of this session.']);
  assert.equal(switcherText(0, 0), 'no plan');
});

test('S1b: a stored folder with no plan names that folder', () => {
  assert.deepEqual(rows(emptyPlanCard({ folders: ['docs/specs/plans'], isSet: true }, WIDE)), ['No dforge plan in docs/specs/plans (set in', 'Settings).']);
});

test('S2: the Plan, Phases and Context cards of D1 at 380k', () => {
  const plan = parsePlan(D1);
  const planShown = planCard({ plan, path: 'docs/plans/2026-12-10-export-csv.md' }, WIDE);
  assert.equal(text(planShown.headline), 'approved 2026-12-10');
  assert.deepEqual(rows(planShown), ['Export orders to CSV', 'docs/plans/2026-12-10-export-csv.md', '6 asks · panel: 3 confirmed and fixed, 1 refuted']);
  assert.equal(planShown.rows[0][0].bold, true);
  assert.equal(planShown.rows[1][0].dim, true);

  const phases = phasesCard({ plan }, WIDE);
  assert.equal(text(phases.headline), '2 of 4');
  assert.deepEqual(rows(phases), [
    '✓ 1 Parse the order query',
    '✓ 2 Column mapping',
    '▸ 3 Streaming writer',
    '· 4 Download button',
    'Session 2 of 3: phases 3-4, then Verify',
  ]);
  assert.equal(phases.rows[0][0].color, 'green');
  assert.equal(phases.rows[2][0].bold, true);
  assert.equal(phases.rows[3][0].dim, true);

  const context = contextCard({ context: { tokens: 380_000, window: 1_000_000 }, limits: LIMITS, showLimits: true }, WIDE);
  assert.equal(text(context.headline), '38% of 1M');
  assert.equal(context.color, 'cyan');
  assert.deepEqual(rows(context), [
    '████████████████████······┃·························',
    '380k of 1M · line 500k (50%) · 120k to the line',
    '5h limit 22% · weekly 41%',
  ]);
  assert.equal(switcherText(0, 1), 'plan 1 of 1');
});

test('the limits row follows its option and the readings', () => {
  const context = { tokens: 380_000, window: 1_000_000 };
  assert.equal(rows(contextCard({ context, limits: LIMITS, showLimits: false }, WIDE)).length, 2);
  assert.equal(rows(contextCard({ context, limits: [], showLimits: true }, WIDE)).length, 2);
});

test('S2u: an unmarked plan claims no progress', () => {
  const phases = phasesCard({ plan: parsePlan(D1u) }, WIDE);
  assert.equal(text(phases.headline), '4 · progress not recorded');
  assert.deepEqual(rows(phases), [
    '· 1 Parse the order query',
    '· 2 Column mapping',
    '· 3 Streaming writer',
    '· 4 Download button',
    'Sessions: 1: phases 1-2 · 2: phases 3-4 · 3: Verify',
  ]);
  assert.notEqual(phases.rows[0][0].dim, true);
});

test('S3: past the line the Context card turns yellow and says so', () => {
  const context = contextCard({ context: { tokens: 560_000, window: 1_000_000 }, limits: [], showLimits: true }, WIDE);
  assert.equal(text(context.headline), '56% of 1M · past line');
  assert.equal(context.color, 'yellow');
  assert.equal(rows(context)[1], '560k of 1M · line 500k (50%) · 60k past the line');
});

test('the compaction point is marked when it comes before the window ends', () => {
  const marked = text(meterRuns({ tokens: 380_000, window: 1_000_000, compactAt: 650_000 }, WIDE));
  assert.equal(marked.indexOf('◆'), Math.round(0.65 * WIDE));
  assert.equal(text(meterRuns({ tokens: 380_000, window: 1_000_000, compactAt: 1_000_000 }, WIDE)).includes('◆'), false);
  assert.equal(text(meterRuns({ tokens: 380_000, window: 1_000_000, compactAt: null }, WIDE)).includes('◆'), false);
});

test('S5: every phase built names Verify next', () => {
  const phases = phasesCard({ plan: parsePlan(D3a) }, WIDE);
  assert.equal(text(phases.headline), '4 of 4 · all built');
  assert.equal(rows(phases).at(-1), 'All phases built · next: Verify (session 3)');
});

test('S7: an older, unapproved plan names what is missing', () => {
  const plan = parsePlan(D5);
  const shown = planCard({ plan, path: 'docs/plans/2026-11-02-importer.md' }, WIDE);
  assert.equal(text(shown.headline), 'not approved');
  assert.deepEqual(rows(shown), ['Migrate the importer', 'docs/plans/2026-11-02-importer.md', '2 asks · panel not run', '✗ No "## Phases" heading: phases not shown.']);
  const phases = phasesCard({ plan }, WIDE);
  assert.equal(text(phases.headline), '?');
  assert.deepEqual(rows(phases), ['The plan has no phases to show.']);
});

test('S8: an unreadable plan keeps its last reading, marked', () => {
  const shown = unreadPlanCard({ path: 'docs/plans/2026-12-10-export-csv.md', why: 'not found', readAt: '12:04:31' }, WIDE);
  assert.equal(text(shown.headline), 'could not read');
  assert.deepEqual(rows(shown), ['✗ docs/plans/2026-12-10-export-csv.md: not found', 'Showing the reading from 12:04:31.']);
  // A path too long for the row gives way to the reason, which stays whole.
  const narrow = unreadPlanCard({ path: 'docs/plans/2026-12-10-export-csv.md', why: 'unreadable', readAt: '12:04' }, NARROW);
  assert.deepEqual(rows(narrow), ['✗ …/2026-12-10-export-c…: unreadable', 'Showing the reading from 12:04.']);
});

test('S9: the worst case at 40 columns', () => {
  const plan = parsePlan(D4);
  const shown = planCard({ plan, path: 'docs/plans/2026-12-01-importer-rework.md' }, NARROW);
  assert.equal(text(shown.headline), 'approved 2026-12-02');
  assert.deepEqual(rows(shown), ['Rework the importer so that large u…', '…/2026-12-01-importer-rework.md', '14 asks · panel: 6 confirmed and fi…']);
  const phases = phasesCard({ plan }, NARROW);
  assert.equal(text(phases.headline), '5 of 11');
  assert.deepEqual(rows(phases), [
    '✓ 3 Batch the inserts',
    '✓ 4 Retry policy for the remote sto…',
    '✓ 5 Dead-letter queue',
    '▸ 6 Metrics',
    '· 7 Backfill command',
    '· 8 Docs',
    '· 9 Remove the old importer',
    '+2 before · +2 after',
    'Session 3 of 5: phases 5-7',
  ]);
  const context = contextCard({ context: { tokens: 380_000, window: 1_000_000 }, limits: LIMITS, showLimits: true }, NARROW);
  assert.deepEqual(rows(context).slice(1), ['380k of 1M · line 500k (50%)', '120k to the line', '5h limit 22% · weekly 41%']);
  assert.equal(switcherText(1, 3), '2 of 3');
  assert.equal(switcherText(1, 3, true), '2 of 3 ✓');
  assert.equal(switcherText(0, 1, true), 'plan 1 of 1 ✓');
});

test('wrap keeps whole words and never returns an empty row', () => {
  assert.deepEqual(wrap('one two three', 7), ['one two', 'three']);
  assert.deepEqual(wrap('', 10), []);
  assert.deepEqual(wrap('averyveryverylongword x', 5), ['averyveryverylongword', 'x']);
});

test('S2: no note, no report, and the last three decisions of the Log', () => {
  const plan = parsePlan(D1);
  const handoff = handoffCard({ plan, note: null, notePath: NOTE_PATH, context: AT_380K }, WIDE);
  assert.equal(handoff.color, 'blue');
  assert.equal(text(handoff.headline), 'no note');
  assert.deepEqual(rows(handoff), ['Hand off after phase 4 (the session break).']);
  assert.equal(handoff.rows[0][0].dim, true);

  const verify = verifyCard({ report: null, reportPath: null }, WIDE);
  assert.equal(verify.color, 'green');
  assert.equal(text(verify.headline), 'not run');
  assert.deepEqual(rows(verify), ['No report next to the plan yet.']);
  assert.equal(verify.rows[0][0].dim, true);

  const log = logCard({ plan }, WIDE);
  assert.equal(log.color, 'gray');
  assert.equal(text(log.headline), '5 entries · last 3');
  assert.deepEqual(rows(log), [
    '2026-12-11 phase 2: CSV dialect RFC 4180 with CRLF —',
    '  Excel opens it unchanged',
    '2026-12-11 phase 2: dates as ISO 8601 UTC — sortable',
    '2026-12-12 phase 3: the writer flushes every 1000',
    '  rows — memory stays flat on the 2M-row sample',
  ]);
  assert.equal(log.rows[0][0].dim, undefined);
});

test('S3: past the line, the due line leads the Handoff card, above the note', () => {
  const handoff = handoffCard({ plan: parsePlan(D1), note: NOTE, notePath: NOTE_PATH, context: AT_560K }, WIDE);
  assert.equal(handoff.color, 'blue');
  assert.equal(text(handoff.headline), 'due · note 2 · 2026-12-12');
  assert.deepEqual(handoff.headline.map(one => [one.color, one.bold]), [['yellow', true]]);
  assert.deepEqual(rows(handoff), [
    'Hand off at the end of phase 3: past the line.',
    'Commit the phase, then run dforge:handoff.',
    '…/2026-12-10-export-csv.handoff.md',
    'Next: Phase 3: write the streaming writer test',
    '2 done and checked · 1 not verified · ✗ 1 gap',
  ]);
  assert.deepEqual([handoff.rows[0][0].color, handoff.rows[0][0].bold], ['yellow', true]);
  assert.equal(handoff.rows[1][0].dim, undefined);
});

test('S3: the due line shows with no note too', () => {
  const handoff = handoffCard({ plan: parsePlan(D1), note: null, notePath: NOTE_PATH, context: AT_560K }, WIDE);
  assert.equal(text(handoff.headline), 'due · no note');
  assert.deepEqual(rows(handoff), ['Hand off at the end of phase 3: past the line.', 'Commit the phase, then run dforge:handoff.']);
});

test('S4: a note below the line: its path, its next step and its counts', () => {
  const handoff = handoffCard({ plan: parsePlan(D1), note: NOTE, notePath: NOTE_PATH, context: AT_380K }, WIDE);
  assert.equal(text(handoff.headline), 'note 2 · 2026-12-12');
  assert.equal(handoff.headline[0].dim, true);
  assert.deepEqual(rows(handoff), ['…/2026-12-10-export-csv.handoff.md', 'Next: Phase 3: write the streaming writer test', '2 done and checked · 1 not verified · ✗ 1 gap']);
  assert.equal(handoff.rows[0][0].dim, true);
  const gap = handoff.rows[2].at(-1);
  assert.deepEqual([gap.text, gap.color], ['✗ 1 gap', 'red']);
});

test('a note with no gap and no Next item says so plainly', () => {
  const note = { ...NOTE, gaps: 0, next: null };
  const handoff = handoffCard({ plan: parsePlan(D1), note, notePath: NOTE_PATH, context: AT_380K }, WIDE);
  assert.deepEqual(rows(handoff), ['…/2026-12-10-export-csv.handoff.md', '2 done and checked · 1 not verified · 0 gaps']);
  assert.equal(handoff.rows[1].some(one => one.color === 'red'), false);
  assert.equal(text(handoffCard({ plan: parsePlan(D1), note: { ...NOTE, n: null, date: null }, notePath: NOTE_PATH, context: AT_380K }, WIDE).headline), 'note');
});

test('S5: every phase built, no note: the next step is Verify', () => {
  const handoff = handoffCard({ plan: parsePlan(D3a), note: null, notePath: NOTE_PATH, context: AT_380K }, WIDE);
  assert.equal(text(handoff.headline), 'no note');
  assert.deepEqual(rows(handoff), ['Next: run dforge:verifying (session 3).']);
  assert.equal(handoff.rows[0][0].dim, undefined);
  assert.equal(text(verifyCard({ report: null, reportPath: null }, WIDE).headline), 'not run');
});

test('the Handoff card with no session line or no progress names the rule, not a phase', () => {
  const plain = parsePlan(D1.replace(/## Sessions[\s\S]*?(?=## Acceptance)/, ''));
  assert.deepEqual(rows(handoffCard({ plan: plain, note: null, notePath: NOTE_PATH, context: AT_380K }, WIDE)), ['Hand off at a phase end once past the line.']);
  const unmarked = parsePlan(D1u);
  assert.deepEqual(rows(handoffCard({ plan: unmarked, note: null, notePath: NOTE_PATH, context: AT_560K }, WIDE)).slice(0, 1), ['Hand off at the end of this phase: past the line.']);
  assert.deepEqual(rows(handoffCard({ plan: parsePlan(D3a), note: null, notePath: NOTE_PATH, context: AT_560K }, WIDE)), ['Hand off before Verify: past the line.', 'Run dforge:handoff, then Verify in a fresh session.']);
  assert.deepEqual(rows(handoffCard({ plan: parsePlan(D3a.replace(/## Sessions[\s\S]*?(?=## Acceptance)/, '')), note: null, notePath: NOTE_PATH, context: AT_380K }, WIDE)), ['Next: run dforge:verifying.']);
});

test('S6: a report with a gap counts its rows by result and its gates', () => {
  const verify = verifyCard({ report: REPORT, reportPath: REPORT_PATH }, WIDE);
  assert.equal(text(verify.headline), '4 of 6 checked');
  assert.deepEqual(rows(verify), [
    '…/2026-12-10-export-csv.verify.md',
    '✓ 4 done and checked',
    '? 1 not verified: 5 Excel opens the file',
    '✗ 1 gap: 6 Export over 1M rows',
    'Gates 3 of 3 pass',
  ]);
  assert.equal(verify.rows[0][0].dim, true);
  assert.deepEqual(verify.rows.slice(1, 4).map(row => row[0].color), ['green', 'yellow', 'red']);
});

test('a finished report drops the empty rows, and failed gates are marked', () => {
  const report = { rows: REPORT.rows.map(row => ({ ...row, result: 'done and checked' })), gates: { pass: 2, fail: 1 } };
  const verify = verifyCard({ report, reportPath: REPORT_PATH }, WIDE);
  assert.equal(text(verify.headline), '6 of 6 checked');
  assert.deepEqual(rows(verify), ['…/2026-12-10-export-csv.verify.md', '✓ 6 done and checked', '✗ Gates 2 of 3 pass']);
  assert.equal(verify.rows[2][0].color, 'red');
  assert.deepEqual(rows(verifyCard({ report: { rows: report.rows, gates: { pass: 0, fail: 0 } }, reportPath: REPORT_PATH }, WIDE)), ['…/2026-12-10-export-csv.verify.md', '✓ 6 done and checked']);
});

test('a report that cannot be read says so, apart from not run', () => {
  const verify = verifyCard({ report: { error: 'No "## Asked items" table' }, reportPath: REPORT_PATH }, WIDE);
  assert.equal(text(verify.headline), 'could not read');
  assert.deepEqual(rows(verify), ['✗ …/2026-12-10-export-csv.verify.md: No "## Asked i…']);
  assert.equal(verify.rows[0][0].color, 'red');
});

test('S7: a Log holding only the placeholder is empty; a missing one is named', () => {
  const empty = logCard({ plan: parsePlan(D5) }, WIDE);
  assert.equal(text(empty.headline), 'empty');
  assert.deepEqual(rows(empty), ['No decisions logged yet.']);
  const missing = logCard({ plan: parsePlan(D5.replace(/## Log[\s\S]*$/, '')) }, WIDE);
  assert.equal(text(missing.headline), '?');
  assert.deepEqual(rows(missing), ['No ## Log heading.']);
});

test('the Log counts one entry, and cuts a third row', () => {
  const one = parsePlan(D1.replace(/## Log[\s\S]*$/, '## Log\n\n- 2026-12-11 phase 1: short\n'));
  assert.equal(text(logCard({ plan: one }, WIDE).headline), '1 entry');
  const long = parsePlan(D1.replace(/## Log[\s\S]*$/, `## Log\n\n- ${'word '.repeat(40).trim()}\n- second\n`));
  const log = logCard({ plan: long }, WIDE);
  assert.equal(text(log.headline), '2 entries');
  assert.equal(rows(log).length, 3);
  assert.ok(rows(log)[1].startsWith('  word') && rows(log)[1].endsWith('…'));
});

// ---- Version 2: every card of C1–C11 against the mockups, at 56 and 40 columns ----

const MOCK = JSON.parse(fixture('mockups-2.json'));
const SIZES = [[56, 52], [40, 36]];
// The mockups' classes for the colours a run names; the account colour of ~/.claude is "p".
const LOOK = { yellow: 'y', warning: 'y', cyan: 'c', green: 'g', success: 'g', red: 'r', error: 'r', magenta: 'm', blue: 'b', gray: 'gr', '#ff8700': 'o', '#ffaf5f': 'p' };
const classOf = run => [run.dim ? 'd' : run.color ? (LOOK[run.color] ?? run.color) : '', run.bold ? 'bold' : ''].filter(Boolean).join(' ');

// Cells of one class joined into one run, so where a run splits does not count.
// The ellipsis of a cut row compares by its glyph alone: the mockups draw it in
// the cut run's colour, runsCut dims it.
function merged(pairs) {
  const out = [];
  for (const [text, look] of pairs) {
    for (const char of text) {
      const cls = char === '…' ? '…' : look;
      const last = out[out.length - 1];
      if (last && last[1] === cls) last[0] += char;
      else out.push([char, cls]);
    }
  }
  return out;
}
const drawn = runs => merged(runs.map(run => [run.text, classOf(run)]));

function assertCard(card, mock, label) {
  assert.equal(card.title, mock.title, `${label}: title`);
  assert.equal(LOOK[card.color] ?? card.color, mock.color, `${label} ${mock.title}: frame colour`);
  assert.deepEqual(drawn(card.headline), merged(mock.head), `${label} ${mock.title}: headline`);
  if (!mock.collapsed) assert.deepEqual(card.rows.map(drawn), mock.rows.map(merged), `${label} ${mock.title}: rows`);
  for (const row of card.rows) assert.ok(cellWidth(row.map(run => run.text).join('')) <= Number(label.split('@')[1]) - 4, `${label}: a row too wide`);
}

/** Compares the cards (and the header's place) a state draws with its mockup at both widths. */
function assertState(key, make) {
  for (const [outer, width] of SIZES) {
    const label = `${key}@${outer}`;
    const mock = MOCK[key][String(outer)];
    const { header, cards } = make(width);
    const mockCards = mock.filter(one => one.kind === 'card');
    const mockHeader = mock.find(one => one.kind === 'header');
    assert.equal(cards.length, mockCards.length, `${label}: card count`);
    cards.forEach((card, i) => assertCard(card, mockCards[i], label));
    if (mockHeader) assert.equal(header, mockHeader.place, `${label}: header`);
  }
}

const HOME = 'C:/Users/dev';
const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);
const ACCOUNT = accountFrom({ oauthAccount: { emailAddress: 'dev@example.com', planDisplayName: 'Claude Max', billingType: 'stripe_subscription' } }, '', HOME);
const ENGINE = { model: 'claude-opus-5-5[1m]', effort: 'high' };
const REMOTE_ON = { clients: [], setting: 'true' };
const LIMITS_2 = [
  { kind: 'seven_day', percent: 41, resetsAt: NOW + 421_200_000 },
  { kind: 'five_hour', percent: 22, resetsAt: NOW + 9_900_000 },
];
const account = (width, over = {}) =>
  accountCard({ account: ACCOUNT, engine: ENGINE, remote: REMOTE_ON, limits: LIMITS_2, hasReply: true, now: NOW, showLimits: true, ...over }, width);

const M = 1_000_000;
const context = (tokens, width, over = {}) => contextCard2({ context: { tokens, window: M, compactAt: null }, budget: 50, effective: 50, due: null, ...over }, width);

const PATH = 'docs/dforge/plans/2026-12-10-export-csv.md';
const VERIFY_PATH = 'docs/dforge/plans/2026-12-10-export-csv.verify.md';
const plans = (text, width, over = {}) => plansCard({ plan: parsePlan(text), path: PATH, note: null, error: null, last: null, ...over }, width);

const SESSION_REPO = { root: 'C:/src/orders', remote: 'https://github.com/acme/orders.git', internal: false, name: null };
const detect = over => ({ vcs: 'git', root: 'C:/src/orders', mainRoot: null, revision: 'a1b2c3d4e5f60718', branch: 'feat/export-csv', defaultBranch: 'main', remote: SESSION_REPO.remote, ...over });
const changes = counts => Object.entries(counts).flatMap(([state, n]) => Array.from({ length: n }, (_, i) => ({ path: `${state}-${i}`, state })));
const DIRTY = repoFrom(SESSION_REPO, detect(), { changes: changes({ modified: 2, added: 1, untracked: 1 }), unpublished: 3 });
const repo = (width, reading = DIRTY, failed = false) => repoCard({ ...reading, failed }, width);
const CLEAN = repoFrom(SESSION_REPO, detect({ branch: 'main' }), { changes: [], unpublished: 0 });

const due = (text, report = null) => dueLines(parsePlan(text), report);

test('C1: no plan, before the first reply', () => {
  assertState('C1', width => ({
    header: switcherText(0, 0),
    cards: [account(width, { limits: [], hasReply: false }), contextCard2({ context: null, budget: 50, effective: 50, due: null }, width), noPlansCard({ oldPlans: 0 }, width), repo(width, CLEAN)],
  }));
});

test('C2: building, at 380k with a 50% budget', () => {
  assertState('C2', width => ({
    header: switcherText(0, 2),
    cards: [account(width), context(380_000, width), plans(D1, width, { note: NOTE }), verifyCard2({ report: null, reportPath: null }, width), repo(width)],
  }));
});

test('C3: past a 40% budget, compaction at 65%', () => {
  assertState('C3', width => ({
    cards: [context(450_000, width, { context: { tokens: 450_000, window: M, compactAt: 650_000 }, budget: 40, effective: 40, due: due(D1) }), plans(D1, width, { note: NOTE })],
  }));
});

test('C3u: past the budget with an unmarked plan and a note', () => {
  assertState('C3u', width => ({ cards: [context(560_000, width, { due: due(D1u) }), plans(D1u, width, { note: NOTE })] }));
});

test('C3b: past the budget, all built and no report', () => {
  assertState('C3b', width => ({ cards: [context(560_000, width, { due: due(D3a) }), plans(D3a, width)] }));
});

test('C3n: past the budget with no plan in flight draws no due line', () => {
  assertState('C3n', width => ({ cards: [context(560_000, width)] }));
});

test('C3w: a 200k window, the budget set above compaction is held under it', () => {
  const effective = effectiveBudget(90, 80);
  assert.equal(effective, 75);
  assertState('C3w', width => ({
    cards: [contextCard2({ context: { tokens: 120_000, window: 200_000, compactAt: 160_000 }, budget: 90, effective, due: null }, width)],
  }));
});

const REPORT_TEXT = fixture('export-csv.verify.md');
const FAILED_GATE = parseReport(REPORT_TEXT.replace('| `npm run lint` | pass |', '| `npm run lint` | fail |'));

test('C4: all built, verified with a gap and a failed gate', () => {
  assertState('C4', width => ({ cards: [plans(D3a, width), verifyCard2({ report: FAILED_GATE, reportPath: VERIFY_PATH }, width)] }));
});

test('C5: an unmarked plan, and an older one with no phases, not approved', () => {
  assertState('C5', width => ({
    cards: [plans(D1u, width), plans(D5, width, { path: 'docs/dforge/plans/2026-11-02-importer.md' })],
  }));
});

test('C6: the shown plan cannot be read: the error leads its last reading', () => {
  assertState('C6', width => ({
    header: switcherText(0, 2),
    cards: [plansCard({ plan: null, path: PATH, note: null, error: 'unreadable', last: parsePlan(D1) }, width)],
  }));
});

test('C7: no claude.ai login with a spend limit; a phone and no limits; no account file', () => {
  const noLogin = accountFrom({ numStartups: 3 }, 'D:\\work\\.claude-api\\', HOME);
  const team = accountFrom({ oauthAccount: { emailAddress: 'a.very.long.address.for.the.worst.case@example-company.com', planDisplayName: 'Claude Team' } }, '', HOME);
  const unread = accountFrom(null, '', HOME);
  assertState('C7', width => ({
    cards: [
      account(width, { account: noLogin, engine: { model: 'claude-sonnet-5-5', effort: 'medium' }, remote: { clients: [], setting: 'false' }, limits: [{ kind: 'spend_limit', percent: 64, resetsAt: null }] }),
      account(width, { account: team, engine: null, remote: { clients: [{ surface: 'mobile' }], setting: 'false' }, limits: [] }),
      account(width, { account: unread, engine: null, remote: { clients: [], setting: null }, limits: [], hasReply: false }),
    ],
  }));
});

test('C8: clean, a detached head with a conflict, a failed read kept, reading, not a repository, untrusted', () => {
  const conflict = repoFrom(SESSION_REPO, detect({ branch: null }), { changes: changes({ conflict: 1, modified: 3 }), unpublished: 0 });
  assertState('C8', width => ({
    cards: [
      repo(width, CLEAN),
      repo(width, conflict),
      repo(width, DIRTY, true),
      repo(width, repoFrom(SESSION_REPO, undefined, undefined)),
      repo(width, repoFrom(null, null, null)),
      repo(width, repoFrom(SESSION_REPO, { unknown: 'untrusted workspace' }, { unknown: 'untrusted workspace' })),
    ],
  }));
});

test('C9: collapsed cards keep their title and headline; a finished plan has ✓ after its place', () => {
  assertState('C9', width => ({ header: switcherText(1, 2, true), cards: [account(width), context(380_000, width), repo(width)] }));
});

const LONG_BRANCH = repoFrom(SESSION_REPO, detect({ branch: 'feature/a-very-long-branch-name-for-the-importer-rework' }), {
  changes: changes({ modified: 128, untracked: 4 }),
  unpublished: 12,
});

test('C10: the worst case: a long title, 11 phases, a long branch', () => {
  assertState('C10', width => ({
    header: switcherText(1, 3),
    cards: [plans(D4, width, { path: 'docs/dforge/plans/2026-12-01-importer-rework.md' }), repo(width, LONG_BRANCH)],
  }));
});

const THIRTY = D1.replace('# Export orders to CSV', '# A long migration')
  .replace(/## Phases[\s\S]*?## Sessions/, `## Phases\n\n${Array.from({ length: 30 }, (_, i) => `### Phase ${i + 1}: Step ${i + 1}${i < 12 ? ' (done)' : ''}\n`).join('\n')}\n## Sessions`)
  .replace(/Session 1: phases 1-2 .*/, 'Session 1: phases 1-3 · Session 2: phases 4-7 · Session 3: phases 8-11 · Session 4: phases 12-15 · Session 5: phases 16-19 · Session 6: phases 20-23 · Session 7: phases 24-27 · Session 8: phases 28-30 · Session 9: Verify');

test('C10b: more phases than the bar has segments turns it proportional', () => {
  assertState('C10b', width => ({ cards: [plans(THIRTY, width)] }));
});

test('C11: plans left in docs/plans are named', () => {
  assertState('C11', width => ({ cards: [noPlansCard({ oldPlans: 3 }, width)] }));
});

test('dueLines: after the current phase, at the end of an unmarked one, before Verify; none once reported or unapproved', () => {
  assert.deepEqual(due(D1), ['Hand off after phase 3.', 'Commit, then run dforge:handoff.']);
  assert.deepEqual(due(D1u), ['Hand off at the end of this phase.', 'Commit, then run dforge:handoff.']);
  assert.deepEqual(due(D3a), ['Hand off before Verify.', 'Run dforge:handoff; verify fresh.']);
  assert.equal(due(D3a, parseReport(REPORT_TEXT)), null);
  assert.equal(due(D5), null);
});

test('the budget held at 20% when compaction comes first says so', () => {
  const card = contextCard2({ context: { tokens: 100_000, window: M, compactAt: 240_000 }, budget: 50, effective: effectiveBudget(50, 24), due: null }, 52);
  assert.equal(card.rows.at(-1).map(run => run.text).join(''), '50% held at 20%: compaction first');
  assert.equal(card.rows[0].find(run => run.text === '┃') !== undefined, true);
});

test('wrapRuns splits a row at its " · " separators, keeping the separator\'s look', () => {
  const runs = [{ text: 'one two' }, { text: ' · ', dim: true }, { text: 'three', color: 'green' }, { text: ' · ', dim: true }, { text: 'four' }];
  assert.deepEqual(wrapRuns(runs, 40), [runs]);
  assert.deepEqual(wrapRuns(runs, 15), [[runs[0], runs[1], runs[2]], [runs[4]]]);
  assert.deepEqual(wrapRuns(runs, 5), [[runs[0]], [runs[2]], [runs[4]]]);
});

test('withoutControls strips escape sequences, control characters and bidi overrides', () => {
  assert.equal(withoutControls('a\u001b[31mred\u001b[0m b'), 'ared b');
  assert.equal(withoutControls('title\u001b]0;pwned\u0007 end'), 'title end');
  assert.equal(withoutControls('safe\u202Etxt.exe\u2066x\u2069'), 'safetxt.exex');
  assert.equal(withoutControls('tab\there\r\n'), 'tabhere');
  assert.equal(withoutControls('Ünïcode · ✓ 漢字'), 'Ünïcode · ✓ 漢字');
});

test('control characters in a plan, a note, an email and a branch never reach a card', () => {
  const evil = '\u001b[2J\u202E';
  const plan = parsePlan(D1.replace('# Export orders to CSV', `# Export${evil} orders`));
  const text = card => [...card.headline, ...card.rows.flat()].map(run => run.text).join('\n');
  const bad = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;
  assert.doesNotMatch(text(plansCard({ plan, path: PATH, note: { ...NOTE, next: `go${evil}` }, error: null, last: null }, 52)), bad);
  const who = accountFrom({ oauthAccount: { emailAddress: `x${evil}@y.z`, planDisplayName: `Max${evil}` } }, '', HOME);
  assert.doesNotMatch(text(accountCard({ account: who, engine: ENGINE, remote: REMOTE_ON, limits: [], hasReply: true, now: NOW, showLimits: true }, 52)), bad);
  const branch = repoFrom(SESSION_REPO, detect({ branch: `main${evil}` }), { changes: [], unpublished: 0 });
  assert.doesNotMatch(text(repoCard({ ...branch, failed: false }, 52)), bad);
});
