// The cockpit's cards as text: every row and headline equals the mockup's
// (docs/dforge/plans/2026-12-15-dforge-cockpit.mockups.html, kept locally).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { cellWidth } from '../../plugins/dforge/hooks/cockpit/meter.mjs';
import { parsePlan } from '../../plugins/dforge/hooks/cockpit/model.mjs';
import {
  contextCard,
  emptyPlanCard,
  meterRuns,
  phasesCard,
  planCard,
  switcherText,
  unreadPlanCard,
  wrap,
} from '../../plugins/dforge/hooks/cockpit/view.mjs';

const fixture = name => fs.readFileSync(fileURLToPath(new URL(`fixtures/cockpit/${name}`, import.meta.url)), 'utf8');
const D1 = fixture('export-csv.md');
const D1u = D1.replace(/ \(done\)/g, '');
const D3a = D1.replace(/(### Phase [34]: [^\n]+)/g, '$1 (done)');
const D4 = fixture('importer-rework.md');
const D5 = fixture('not-approved.md');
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
});

test('wrap keeps whole words and never returns an empty row', () => {
  assert.deepEqual(wrap('one two three', 7), ['one two', 'three']);
  assert.deepEqual(wrap('', 10), []);
  assert.deepEqual(wrap('averyveryverylongword x', 5), ['averyveryverylongword', 'x']);
});
