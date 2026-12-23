// The cockpit's cards as runs: every card is compared, text and colour, with the pictures that
// plugins/dforge/hooks/cockpit/mockups.fixture.mjs gives (the plugin's tests read it too), which says what
// generator writes them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { accountColor, accountFrom } from '../../plugins/dforge/hooks/cockpit/account.mjs';
import { NO_AGENTS, addAgent, addUse, agentTotals } from '../../plugins/dforge/hooks/cockpit/agents.mjs';
import { cellWidth, withoutControls } from '../../plugins/dforge/hooks/cockpit/meter.mjs';
import { pickKey } from '../../plugins/dforge/hooks/cockpit/deferred.mjs';
import { ICONS, SETS, iconsOf, setOn } from '../../plugins/dforge/hooks/cockpit/icons.mjs';
import LAYOUT, { mockOf } from '../../plugins/dforge/hooks/cockpit/mockups.fixture.mjs';
import { parsePlan, parseReport, placeOf, stuckOf, stuckWords, withItems } from '../../plugins/dforge/hooks/cockpit/model.mjs';
import { PALETTES, paint, paletteFor } from '../../plugins/dforge/hooks/cockpit/palette.mjs';
import { repoFrom, trackFrom } from '../../plugins/dforge/hooks/cockpit/repo.mjs';
import { statusText } from '../../plugins/dforge/hooks/cockpit/run.mjs';
import { RADIOS, automaticRows, iconsRows, resetRows, settingsRows } from '../../plugins/dforge/hooks/cockpit/pages.mjs';
import { effectiveBudget, optionsFrom } from '../../plugins/dforge/hooks/cockpit/settings.mjs';
import {
  accountCard,
  agentsCard,
  askFocus,
  askRows,
  builtCard,
  contextCard,
  deferredCard,
  designsCard,
  deferredKey,
  escapeKeeps,
  escapeList,
  deferredPages,
  dueWords,
  heatOf,
  leftWords,
  handKey,
  handoffPages,
  handoffsCard,
  headerRow,
  wholeHeaderRows,
  headKey,
  noPlansCard,
  notFilledWords,
  plansCard,
  promptRows,
  RESUME_LINE,
  resumeRows,
  stopRows,
  repoCard,
  rowsInApp,
  shellsCard,
  staysWords,
  wrap,
  wrapParts,
  saidRows,
} from '../../plugins/dforge/hooks/cockpit/view.mjs';
import {
  ACCOUNT,
  BG,
  builtOn,
  CARDS,
  CHANGED,
  CHECKED,
  chosen,
  CLEAN_REPORT,
  closedAs,
  D1,
  D1u,
  D3a,
  D4,
  D5,
  DF_CI,
  DF_CLEAN,
  DF_GAP,
  DF_PATH,
  DF_RED,
  DF_TEXT,
  did,
  DONE_4,
  DP,
  ENGINE,
  entry,
  FAILED_GATE,
  HALF,
  IMPORT,
  ITEMS,
  LAND,
  landedRow,
  LEFT_OUT,
  LIMITS_2,
  LISTED,
  local,
  NOT_DONE,
  NOTE,
  NOTE_3,
  NOW,
  ON_CI,
  other,
  PARALLEL,
  PATH,
  phased,
  PLAN_NEXT,
  PLANS,
  PROSE,
  REASON,
  REPORT_TEXT,
  running,
  sessions,
  STUCK,
  STUDIO,
  THIRTY,
  titled,
  VERIFIED,
  VERIFY_PATH,
  WP,
  WT_PATH,
  WT_TEXT,
} from './cockpit-states.mjs';

const text = runs => runs.map(one => one.text).join('');

test('the header is one row at every width from 36 to 100, with two plans, with twelve and with a list in their place: when room runs out the version goes first, then the words of the place, its buttons never (RM-2)', () => {
  const plansOf = (index, count, isList = false) => ({ index, count, isList });
  // From which width on it reads how, at its left end.
  for (const [of, reads] of [
    [plansOf(0, 2), { 36: ' dforge  ◂ 1/2 ▸', 38: ' dforge   ◂ 1 of 2 ▸', 46: ' dforge  v6.17.0  ◂ 1 of 2 ▸' }],
    [plansOf(11, 12), { 36: ' dforge  ◂ 12/12 ▸', 40: ' dforge   ◂ 12 of 12 ▸', 48: ' dforge  v6.17.0  ◂ 12 of 12 ▸' }],
    [plansOf(0, 2, true), { 36: ' dforge  ◂ 2 ▸', 39: ' dforge   ◂ 2 plans ▸', 47: ' dforge  v6.17.0  ◂ 2 plans ▸' }],
    [plansOf(0, 12, true), { 36: ' dforge  ◂ 12 ▸', 40: ' dforge   ◂ 12 plans ▸', 48: ' dforge  v6.17.0  ◂ 12 plans ▸' }],
    [plansOf(0, 1, true), { 36: ' dforge  ◂ 1 ▸', 38: ' dforge   ◂ 1 plan ▸', 46: ' dforge  v6.17.0  ◂ 1 plan ▸' }],
    [plansOf(0, 1), { 36: ' dforge  v6.17.0' }],
    [plansOf(0, 0), { 36: ' dforge  v6.17.0' }],
    [plansOf(0, 0, true), { 36: ' dforge  v6.17.0' }],
  ]) {
    for (let width = 36; width <= 100; width += 1) {
      const row = headerRow({ version: '6.17.0', ...of }, width);
      const left = reads[Object.keys(reads).findLast(from => Number(from) <= width)];
      assert.equal(text(row), `${left}${' '.repeat(width - cellWidth(`${left}Settings  Refresh`))}Settings  Refresh`, `${JSON.stringify(of)}@${width}`);
      assert.deepEqual(row.filter(one => one.button).map(one => one.button), [...(left.includes('◂') ? ['◂', '▸'] : []), 'Settings', 'Refresh']);
    }
  }
  const nameless = width => text(headerRow({ version: null, ...plansOf(0, 2) }, width));
  assert.deepEqual([56, 36].map(nameless), [` dforge   ◂ 1 of 2 ▸${' '.repeat(19)}Settings  Refresh`, ' dforge  ◂ 1/2 ▸   Settings  Refresh'], 'before the version is known');
});

test('the keys of the dock: s and r on the cards, [ and ] where the arrows stand, b on a page (plan 2026-12-23-0010-cockpit-layout, D13)', () => {
  const pressed = (view, count, isList = false) => ['s', 'r', '[', ']', 'b'].map(key => headKey({ key, view, count, isList }));
  for (const [count, isList] of [[2, false], [1, true]]) assert.deepEqual(pressed('cards', count, isList), ['Settings', 'Refresh', '◂', '▸', null]);
  for (const [count, isList] of [[1, false], [0, false], [0, true]]) assert.deepEqual(pressed('cards', count, isList), ['Settings', 'Refresh', null, null, null]);
  for (const view of ['settings', 'reset', 'icons', 'automatic', 'run']) assert.deepEqual(pressed(view, 2), [null, null, null, null, 'Back'], view);
});

test('the whole view: a header of two rows where the host\'s keys leave no room for one, the words of a refused press, the plan\'s whole name (F1, F1b, RM-23)', () => {
  const pictures = (key, width, kind) => LAYOUT[key][width].find(one => one.kind === kind);
  for (const width of [80, 56, 40]) {
    for (const [key, count] of [['F1', 3], ['F1b', 1]]) {
      const { rows } = pictures(key, width, 'header');
      // Only the room between the two ends is the host's: three cells of a key before each button.
      const wordsOf = row => row.map(one => (Array.isArray(one) ? one[0].trim() : one.button)).filter(Boolean);
      const own = wholeHeaderRows({ version: '6.17.0', index: 0, count, isList: false }, width);
      assert.deepEqual(own.map(row => row.map(one => one.text.trim()).filter(Boolean)), rows.map(wordsOf), `${key}@${width}`);
      for (const row of own) assert.ok(cellWidth(text(row)) + 3 * row.filter(one => one.button).length <= width, `${key}@${width}`);
    }
    assert.deepEqual(saidRows('▲ ', { color: 'yellow', bold: true }, 'not resumed: the input holds text you have not sent.', width).map(drawn), pictures('F1b', width, 'covered').rows.map(merged));
    const named = whole => plans(D1.replace('Export orders to CSV', 'Rebuild the nursery character pipeline and its shared wardrobe assets'), width - 4, { isWhole: whole }).rows;
    const picture = pictures('F1b', width, 'card').rows.filter(([one]) => one?.[1] === 'bold').map(([one]) => one[0]);
    assert.deepEqual(named(true).slice(0, picture.length).map(text), picture);
    if (picture.length > 1) assert.match(text(named(false)[0]), /…$/);
  }
});

test('wrap keeps whole words and never returns an empty row', () => {
  assert.deepEqual(wrap('one two three', 7), ['one two', 'three']);
  assert.deepEqual(wrap('', 10), []);
  assert.deepEqual(wrap('averyveryverylongword x', 5), ['averyveryverylongword', 'x']);
});

// ---- Every card of C1–C11 against the mockups, at 56 and 40 columns ----

const SIZES = [[56, 52], [40, 36]];
// A run's look as the mockups name it: its colour or "d" for dim, "bold", "on:" its ground.
const classOf = run => [run.dim ? 'd' : (run.color ?? ''), run.bold ? 'bold' : '', run.on ? `on:${run.on}` : ''].filter(Boolean).join(' ');

// Cells of one class joined into one run, so where a run splits does not count.
// The ellipsis of a cut row compares by its glyph alone: the mockups draw it in
// the cut run's colour, runsCut dims it.
function merged(pairs) {
  const out = [];
  for (const pair of pairs) {
    if (!Array.isArray(pair)) {
      out.push(pair.runs ? { button: pair.button, runs: merged(pair.runs) } : { button: pair.button });
      continue;
    }
    const [text, look] = pair;
    for (const char of text) {
      const cls = char === '…' ? '…' : look;
      const last = out[out.length - 1];
      if (last && last[1] === cls) last[0] += char;
      else out.push([char, cls]);
    }
  }
  return out;
}
const isPlain = run => run.text === `[ ${run.button} ]`;
// An item of the Deferred list, Copied and the buttons of the header have words of their own: they count.
const drawn = runs => merged(runs.map(run => (run.button === undefined ? [run.text, classOf(run)] : isPlain(run) ? run : { button: run.button, runs: (run.parts ?? [run]).map(one => [one.text, classOf(one)]) })));

function assertCard(card, mock, label) {
  assert.equal(card.key, mock.key, `${label}: key`);
  assert.equal(card.title, mock.title, `${label}: title`);
  assert.equal(card.titleColor, mock.titleColor, `${label} ${mock.title}: title colour`);
  assert.equal(card.color, mock.color, `${label} ${mock.title}: frame colour`);
  assert.equal(card.icon, mock.icon, `${label} ${mock.title}: icon`);
  assert.deepEqual(drawn(card.headline), merged(mock.head), `${label} ${mock.title}: headline`);
  if (!mock.collapsed) assert.deepEqual(card.rows.map(drawn), mock.rows.map(merged), `${label} ${mock.title}: rows`);
  for (const row of card.rows) assert.ok(cellWidth(row.map(run => run.text).join('')) <= Number(label.split('@')[1]) - 4, `${label}: a row too wide`);
}

/** Compares the cards (and the header) a state draws with its mockup at both widths. */
function assertState(key, make) {
  for (const [outer, width] of SIZES) {
    const label = `${key}@${outer}`;
    const mock = mockOf(key, outer);
    const { header, cards } = make(width);
    const mockCards = mock.filter(one => one.kind === 'card');
    const mockHeader = mock.find(one => one.kind === 'header');
    assert.equal(cards.length, mockCards.length, `${label}: card count`);
    cards.forEach((card, i) => assertCard(card, mockCards[i], label));
    if (mockHeader) assert.deepEqual([drawn(header)], mockHeader.rows.map(merged), `${label}: header`);
  }
}

/** The same with each icon set: the pictures have `<state> nerd` and `<state> plain` beside it. */
const inEverySet = (key, make, sets = SETS) => sets.forEach(set => assertState(set === 'picture' ? key : `${key} ${set}`, width => make(width, iconsOf(set))));

/** The header over cards of `width`, a frame narrower than the pane. */
const header = (index, count, width, isList = false) => headerRow({ version: '6.17.0', index, count, isList }, width + 4);
const HOME = 'C:/Users/dev';
const account = (width, over = {}, ic = undefined) =>
  accountCard({ account: ACCOUNT, engine: ENGINE, remote: true, limits: LIMITS_2, hasReply: true, now: NOW, showLimits: true, ...over }, width, ic);

const M = 1_000_000;
/** So much of a hundred tokens in came from the prompt cache. */
const hit = cached => ({ spent: { input: 100, cached, output: 10 } });
const context = (tokens, width, over = {}, ic = undefined) => contextCard({ context: { tokens, window: M, compactAt: null }, effective: 50, ...over }, width, ic);

const plans = (text, width, over = {}) => plansCard({ plan: parsePlan(text), path: PATH, note: null, error: null, last: null, ...over }, width);

/** The plan of a picture, as Plans is given it (cockpit-states.mjs). */
const planOf = (key, width, over = {}, ic = undefined) => plansCard({ ...PLANS[key], ...over }, width, ic);
const ROOT = 'D:/work/acme/orders';
const SESSION_REPO = { root: ROOT, remote: 'https://github.com/acme/orders.git', internal: false, name: null };
const detect = over => ({ vcs: 'git', root: ROOT, mainRoot: null, revision: 'a1b2c3d4e5f60718', branch: 'feat/export-csv', defaultBranch: 'main', remote: SESSION_REPO.remote, ...over });
const changes = counts => Object.entries(counts).flatMap(([state, n]) => Array.from({ length: n }, (_, i) => ({ path: `${state}-${i}`, state })));
const MINUTE = 60_000;
const fetched = (goodAt, over = {}) => ({ goodAt, failedAt: null, isRunning: false, ...over });
const DIRTY = repoFrom(SESSION_REPO, detect(), { changes: changes({ modified: 2, added: 1, untracked: 1 }), unpublished: 3 }, trackFrom('origin/feat/export-csv\tahead 3, behind 5\n'), fetched(NOW - 120 * MINUTE));
const repo = (width, reading = DIRTY, over = {}, ic = undefined) => repoCard({ ...reading, failed: false, now: NOW, ...over }, width, ic);
const CLEAN = repoFrom(SESSION_REPO, detect({ branch: 'main' }), { changes: [], unpublished: 0 }, trackFrom('origin/main\t\n'), fetched(NOW - 4 * MINUTE));

const due = (text, over = {}) => dueWords({ plan: text === null ? null : parsePlan(text), ...over });
const hand = (words, hasButton = false) => ({ hand: { words, hasButton } });

test('C1: no plan, before the first reply', () => {
  assertState('C1', width => ({
    header: header(0, 0, width),
    cards: [account(width, { limits: [], hasReply: false }), contextCard({ context: null, effective: 50 }, width), noPlansCard({ oldPlans: 0 }, width), repo(width, CLEAN)],
  }));
});

test('C2: building, at 380k with a 50% budget', () => {
  assertState('C2', width => ({
    header: header(0, 2, width),
    cards: [account(width), context(380_000, width, hit(96)), planOf('C2', width), repo(width)],
  }));
});

test('C2 with the other two sets of icons', () => {
  for (const set of ['nerd', 'plain']) assertState(`C2 ${set}`, width => ({ header: header(0, 2, width), cards: [account(width, {}, iconsOf(set)), context(380_000, width, hit(96), iconsOf(set)), planOf('C2', width, {}, iconsOf(set)), repo(width, DIRTY, {}, iconsOf(set))] }));
});

test('C3: past a 40% budget, compaction at 65%', () => {
  assertState('C3', width => ({
    cards: [context(450_000, width, { context: { tokens: 450_000, window: M, compactAt: 650_000 }, effective: 40, ...hand(due(D1), true) }), planOf('C3', width)],
  }));
});

test('C3u: past the budget with an unmarked plan and a note', () => {
  assertState('C3u', width => ({ cards: [context(560_000, width, hand(due(D1u), true)), planOf('C3u', width)] }));
});

test('C3b: past the budget, all built and no report', () => {
  assertState('C3b', width => ({ cards: [context(560_000, width, hand(due(D3a), true)), planOf('C3b', width)] }));
});

test('C3n: past the budget a session on no plan is due a handoff', () => {
  assertState('C3n', width => ({ cards: [context(560_000, width, hand(due(null)))] }));
});

test('Hand off stands once: at the end of its row, under 48 columns at the end of the next, beside what a note lacks alone, and not at the budget itself', () => {
  const rows = (tokens, outer, over) => context(tokens, outer - 4, { hand: { hasButton: true, ...over } }).rows.slice(1).map(text);
  assert.deepEqual([47, 48].map(outer => rows(560_000, outer, { words: due(D1) }).length), [2, 1]);
  // The mod gives the words of a session past its budget at the same time.
  assert.deepEqual(rows(560_000, 56, { words: due(null), lacks: 'the right commit' }), [`▲ the note lacks: the right commit${' '.repeat(6)}[ Hand off ]`]);
  assert.deepEqual(rows(500_000, 56, { words: due(D1) }), []);
});

test('C3w: a 200k window, the budget set above compaction is held under it', () => {
  const effective = effectiveBudget(90, 80);
  assert.equal(effective, 75);
  assertState('C3w', width => ({
    cards: [contextCard({ context: { tokens: 120_000, window: 200_000, compactAt: 160_000 }, effective, ...hit(92) }, width)],
  }));
});

test('C5s: a Sessions section not read is a problem row, wrapped whole at the width (D10)', () => {
  for (const [, width] of SIZES) {
    const rows = plans(PROSE, width).rows.map(row => row.map(one => one.text).join(''));
    const at = rows.findIndex(row => row.startsWith('× '));
    const end = rows.findIndex((row, i) => i > at && !row.startsWith('  '));
    assert.equal(rows.slice(at, end).map(row => row.slice(2)).join(' '), '"## Sessions" not read: one session a phase', `${width}`);
    assert.ok(rows.slice(at, end).every(row => !row.includes('…')), `${width}: nothing cut`);
    assert.equal(end - at, width < 40 ? 2 : 1, `${width}: rows`);
  }
});

test('C6: the shown plan cannot be read: the error leads its last reading', () => {
  assertState('C6', width => ({
    header: header(0, 2, width),
    cards: [planOf('C6', width)],
  }));
});

test('C7: no claude.ai login with a spend limit; a phone and no limits; no account file', () => {
  const noLogin = accountFrom({ numStartups: 3 }, 'D:\\work\\.claude-api\\', HOME);
  const team = accountFrom({ oauthAccount: { emailAddress: 'a.very.long.address.for.the.worst.case@example-company.com', planDisplayName: 'Claude Team' } }, '', HOME);
  const unread = accountFrom(null, '', HOME);
  inEverySet('C7', (width, ic) => ({
    cards: [
      account(width, { account: noLogin, engine: { model: 'claude-sonnet-5-5', effort: 'medium' }, remote: false, limits: [{ kind: 'spend_limit', percent: 64, resetsAt: null }] }, ic),
      account(width, { account: team, engine: null, remote: true, limits: [] }, ic),
      account(width, { account: unread, engine: null, remote: null, limits: [], hasReply: false }, ic),
    ],
  }));
});

test('C8: clean, a detached head with a conflict, a failed read kept, reading, not a repository, untrusted', () => {
  const conflict = repoFrom(SESSION_REPO, detect({ branch: null }), { changes: changes({ conflict: 1, modified: 3 }), unpublished: 0 });
  assertState('C8', width => ({
    cards: [
      repo(width, CLEAN),
      repo(width, conflict),
      repo(width, DIRTY, { failed: true }),
      repo(width, repoFrom(SESSION_REPO, undefined, undefined)),
      repo(width, repoFrom(null, null, null)),
      repo(width, repoFrom(SESSION_REPO, detect(), { unknown: 'untrusted workspace' })),
    ],
  }));
});

test('C9: collapsed cards keep their title and headline', () => {
  assertState('C9', width => ({ header: header(1, 2, width), cards: [account(width), context(380_000, width, hit(96)), repo(width)] }));
});

const LONG_BRANCH = repoFrom(SESSION_REPO, detect({ branch: 'feature/a-very-long-branch-name-for-the-importer-rework' }), {
  changes: changes({ modified: 128, untracked: 4 }),
  unpublished: 12,
}, trackFrom('origin/feature/a-very-long-branch-name-for-the-importer-rework\tahead 12, behind 1043\n'), fetched(NOW - 12 * MINUTE));

test('C10: the worst case: a long title, 11 phases, a long branch', () => {
  assertState('C10', width => ({
    header: header(1, 3, width),
    cards: [planOf('C10', width, { others: 1 }), repo(width, LONG_BRANCH)],
  }));
});

test('C11: plans left in docs/plans are named', () => {
  assertState('C11', width => ({ cards: [noPlansCard({ oldPlans: 3 }, width)] }));
});

// ---- The bar that warns (B1-B5) ----

const H = 3_600_000;
const DAY = 24 * H;
/** The Account card of the B states: the model alone, with limits as [kind, percent, time left]. */
const limitsAt = (width, ...limits) => limitsOf(ACCOUNT, width, ...limits);
const limitsOf = (who, width, ...limits) =>
  accountCard({ account: who, engine: { model: 'claude-opus-5-5', effort: null }, remote: null, limits: limits.map(([kind, percent, left]) => ({ kind, percent, resetsAt: NOW + left })), hasReply: true, now: NOW, showLimits: true }, width);

test('B1: usage limits at each step, the whole filled part in one colour', () => {
  assertState('B1', width => ({
    cards: [
      limitsAt(width, ['five_hour', 49, 2 * H], ['seven_day', 50, 3 * DAY]),
      limitsAt(width, ['five_hour', 74, H], ['seven_day', 75, 2 * DAY]),
      limitsAt(width, ['five_hour', 12, 4 * H], ['seven_day', 89, DAY]),
    ],
  }));
});

test('B2: usage limits running out: red, with ▲ before the figure and in the headline', () => {
  assertState('B2', width => ({
    cards: [limitsAt(width, ['five_hour', 90, 30 * 60_000], ['seven_day', 96, DAY]), limitsAt(width, ['five_hour', 100, 45 * 60_000], ['seven_day', 41, 4 * DAY])],
  }));
});

test('B3, B4: the context before, at and past the handoff budget', () => {
  assertState('B3', width => ({ cards: [240_000, 260_000, 380_000, 440_000].map(tokens => context(tokens, width)) }));
  assertState('B4', width => ({ cards: [context(490_000, width), context(560_000, width, hand(due(D1)))] }));
});

test('B5: the headline of a folded card warns', () => {
  const week = percent => [['five_hour', 12, 4 * H], ['seven_day', percent, DAY]];
  assertState('B5', width => ({ cards: [...[380_000, 490_000, 560_000].map(tokens => context(tokens, width)), limitsAt(width, ...week(89)), limitsAt(width, ...week(92))] }));
});

test('B7: a card that cannot be drawn has its name and the reason, and the others are drawn (plan 2026-12-22-2352-removing-pressing-showing, D7, G3.37)', () => {
  const nameless = width => limitsAt(width, [undefined, 12, H]);
  assertState('B7', width => ({ cards: [builtCard('account', () => nameless(width), width), builtCard('context', () => nameless(width), width), builtCard('repo', () => repo(width, CLEAN), width)] }));
  assert.equal(builtCard('repo', () => null, 52), null);
  const long = builtCard('plans', () => { throw new Error(`\u001b[2J${'a/b '.repeat(300)}`); }, 36).rows.map(text);
  assert.ok(long.length <= 3 && long.every(row => cellWidth(row) <= 36 && !row.includes('\u001b')), long.join('\n'));
});

test('B6: a limit whose reset has passed is not used up, and no forecast stands without its figure (G3.08, G3.14)', () => {
  assertState('B6', width => ({
    cards: [limitsAt(width, ['five_hour', 95, -3 * H], ['seven_day', 41, 4 * DAY]), limitsAt(width, ['five_hour', 99.6, H], ['seven_day', 41, 4 * DAY])],
  }));
  // On both sides of the reset; the next highest limit takes the headline.
  const week = ['seven_day', 92, DAY];
  const at = left => [text(limitsAt(52, ['five_hour', 95, left], week).headline), text(limitsAt(52, ['five_hour', 95, left], week).rows[1])];
  assert.deepEqual(at(0), ['▲ 7d 92% · Max', '5h  has reset since the last reply']);
  assert.equal(at(1)[0], '▲ 5h 95% · Max');
  assert.match(at(1)[1], /▰/);
  // A label as wide as its place keeps a blank before the words.
  assert.equal(text(limitsAt(52, ['spend_limit', 95, 0]).rows[1]), 'spend has reset since the last reply');
  for (let percent = 1; percent < 100; percent += 0.2) {
    for (const row of limitsAt(52, ['five_hour', percent, H]).rows) assert.doesNotMatch(text(row), /\s$/, `${percent}%: ${text(row)}`);
  }
});

test('the time under a limit: on pace to the minute, the time left alone while nobody can say, and the week only as it warns', () => {
  const under = (...limit) => text(limitsAt(52, limit).rows[2] ?? []).trim();
  // 80.1% after four of five hours runs out 22 seconds before the reset, 81% three minutes.
  assert.deepEqual([80, 80.1, 81].map(percent => under('five_hour', percent, H)), ['1h0m left  on pace', '1h0m left  on pace', '1h0m left  runs out 3m early']);
  assert.equal(under('five_hour', 3, 5 * H - 5 * MINUTE), '4h55m left');
  assert.deepEqual([12, 100].map(percent => under('five_hour', percent, 30_000)), ['under a minute left  on pace', 'used up, back in under a minute']);
  assert.deepEqual([under('seven_day', 89, 13 * H), under('seven_day', 92, 13 * H)], ['', '13h0m left  on pace']);
});

test('A2: each threshold on its two sides, by the rounded figure, for a limit and for the share of the budget', () => {
  const steps = [[0, 'green'], [49, 'green'], [49.4, 'green'], [49.6, 'yellow'], [50, 'yellow'], [74, 'yellow'], [75, 'orange'], [89, 'orange'], [89.4, 'orange'], [89.6, 'red'], [90, 'red'], [100, 'red'], [130, 'red']];
  for (const [percent, color] of steps) {
    assert.equal(heatOf(percent / 100), color, `${percent}%`);
    const [limit, ofBudget] = [limitsAt(52, ['seven_day', percent, DAY]), context(percent * 4000, 52, { effective: 40 })];
    for (const [bar, figure] of [[limit.rows[1], limit.rows[1].at(-1)], [ofBudget.rows[0], ofBudget.headline.at(-1)]]) {
      assert.equal(figure.color, color, `${percent}%: the figure`);
      assert.equal(figure.text.includes('▲'), color === 'red', `${percent}%: ${figure.text}`);
      assert.equal(cellWidth(text(bar)), 52);
      for (const one of bar.filter(run => run.text.includes('▰'))) assert.equal(one.color, color, `${percent}%: the filled part`);
    }
  }
});

test('the headline of Account warns only for limits it shows, in its own words without a plan, and when stale', () => {
  const head = (over, width = 52) => text(account(width, { limits: [{ kind: 'spend_limit', percent: 89.6, resetsAt: null }, { kind: 'seven_day', percent: 41, resetsAt: NOW + DAY }], ...over }).headline);
  assert.equal(head({}), '▲ spend 90% · Max');
  assert.equal(head({ showLimits: false }), 'Max');
  assert.equal(head({ hasReply: false }), 'Max');
  assert.equal(head({ account: { ...ACCOUNT, plan: null, billing: null } }), '▲ spend 90%');
  assert.equal(head({ account: { ...ACCOUNT, isStale: true } }), 'stale · ▲ spend 90% · Max');
  assert.equal(head({}, 36), '▲ spend 90%');
  assert.equal(head({ account: { ...ACCOUNT, isStale: true } }, 36), 'stale · ▲ spend 90%');
});

// ---- Part D1: the effort at the start, remote on or off, the email as the title, ahead and behind ----

const LONG_EMAIL = 'a.very.long.address.for.the.worst.case@example-company.com';

test('D1A: Account at the start: the effort the settings keep, the email as the title, remote off', () => {
  assertState('D1A', width => ({ cards: [account(width, { remote: false, showLimits: false }), account(width)] }));
});

test('D1B: no effort kept for the model, then the request\'s; an effort as a number', () => {
  const haiku = effort => ({ engine: { model: 'claude-haiku-5-5', effort }, hasReply: false });
  assertState('D1B', width => ({ cards: [account(width, { ...haiku(null), remote: null }), account(width, haiku('medium')), account(width, { engine: { ...ENGINE, effort: 42 }, hasReply: false })] }));
});

test('Account: remote on, remote off, and no word of it before it was heard (D8; plan 2026-12-22-2352-removing-pressing-showing, D7, G3.13)', () => {
  const row = remote => account(52, { remote }).rows[0];
  assert.deepEqual([true, false, null].map(remote => text(row(remote))), ['Opus 5.5   ⚡ high   📡 remote on', 'Opus 5.5   ⚡ high   📡 remote off', 'Opus 5.5   ⚡ high']);
  assert.deepEqual([true, false].map(remote => classOf(row(remote).at(-1))), ['green', 'd']);
});

test('Account: the title is the email, cut at its end beside a whole headline, never under 10 cells; Account without a login', () => {
  const titled = (who, width, over = {}) => account(width, { account: accountFrom({ oauthAccount: { emailAddress: who, planDisplayName: 'Claude Max' } }, '', HOME), ...over });
  assert.equal(titled('dev@example.com', 52).title, 'dev@example.com');
  assert.equal(titled('dev@example.com', 52).titleColor, '', 'in the ink');
  assert.equal(account(52, { account: accountFrom({ numStartups: 1 }, '', HOME) }).title, 'Account');
  for (const width of [52, 36]) {
    const card = titled(LONG_EMAIL, width);
    assert.ok(card.title.endsWith('…'));
    assert.ok(LONG_EMAIL.startsWith(card.title.slice(0, -1)));
    assert.equal(cellWidth(`▾ 👤 ${card.title}  ${text(card.headline)}`), width, `${width}: the title takes what the headline leaves`);
  }
  const red = titled(LONG_EMAIL, 36, { limits: [{ kind: 'seven_day', percent: 99, resetsAt: NOW + DAY }, { kind: 'spend_limit', percent: 99, resetsAt: null }] });
  assert.ok(cellWidth(red.title) >= 10);
  assert.equal(titled('x\u001b[31m@y.z', 52).title, 'x@y.z', 'cleaned like every other run');
});

test('D1G: the email beside the widest headlines', () => {
  const who = accountFrom({ oauthAccount: { emailAddress: LONG_EMAIL, planDisplayName: 'Claude Max', billingType: 'stripe_subscription' } }, '', HOME);
  assertState('D1G', width => ({ cards: [limitsOf(who, width, ['seven_day', 96, 421_200_000]), account(width, { account: { ...who, isStale: true } })] }));
  assertState('D1K', width => ({ cards: [account(width, { account: { ...ACCOUNT, isStale: true }, limits: [{ kind: 'five_hour', percent: 95, resetsAt: NOW + 45 * MINUTE }, LIMITS_2[1]] })] }));
});

const onMain = (track, fetch, over = {}) => repoFrom(SESSION_REPO, detect({ branch: 'main', ...over }), { changes: [], unpublished: 0 }, track === null ? null : trackFrom(track), fetch);
const BEHIND_2 = 'origin/main\tbehind 2\n';

test('D1C: ahead and behind, and the worst case', () => {
  assertState('D1C', width => ({ cards: [repo(width), repo(width, LONG_BRANCH)] }));
});

test('D1D: no upstream, a gone one, never fetched', () => {
  const local = repoFrom(SESSION_REPO, detect({ branch: 'spike/csv-dates' }), { changes: [], unpublished: 3 }, trackFrom('\t\n'), fetched(NOW - DAY));
  const gone = repoFrom(SESSION_REPO, detect({ branch: 'feat/old-export' }), { changes: [], unpublished: 0 }, trackFrom('origin/feat/old-export\tgone\n'), fetched(NOW - DAY));
  assertState('D1D', width => ({ cards: [repo(width, local), repo(width, gone), repo(width, onMain(BEHIND_2, fetched(null)))] }));
});

test("D1E: a fetch failed here with git's words, elsewhere without; git cannot run", () => {
  const own = (ago, words) => fetched(NOW - 180 * MINUTE, { failedAt: NOW - ago, own: { at: NOW - ago, words } });
  assertState('D1E', width => ({
    cards: [
      repo(width, onMain(BEHIND_2, own(4 * MINUTE, "could not read Username for 'https://git.example-company.com': terminal prompts disabled"))),
      repo(width, onMain(BEHIND_2, own(4 * MINUTE, 'ssh: connect to host git.example-company.com port 22: Connection refused'))),
      repo(width, onMain(BEHIND_2, own(MINUTE, 'no answer in 10 minutes'))),
      repo(width, onMain(BEHIND_2, fetched(NOW - 180 * MINUTE, { failedAt: NOW - 12 * MINUTE }))),
      repo(width, onMain(null, fetched(NOW - 180 * MINUTE))),
    ],
  }));
});

test('D1H: a fetch in flight, then done', () => {
  assertState('D1H', width => ({ cards: [repo(width, onMain(BEHIND_2, fetched(NOW - 180 * MINUTE, { isRunning: true }))), repo(width, onMain(BEHIND_2, fetched(NOW - 20_000)))] }));
});

test('D1I: a fetch still running elsewhere keeps the card; a fetch of a remote with no refs reads as good', () => {
  const gone = repoFrom(SESSION_REPO, detect({ branch: 'main' }), { changes: [], unpublished: 1 }, trackFrom('origin/main\tgone\n'), fetched(NOW - 5000));
  assertState('D1I', width => ({ cards: [repo(width, onMain(BEHIND_2, fetched(NOW - 180 * MINUTE, { busyAt: NOW - 20_000 }))), repo(width, gone)] }));
});

test('D1J: a detached head with commits no remote holds, then the worst case', () => {
  const detached = unpublished => repoFrom(SESSION_REPO, detect({ branch: null }), { changes: [], unpublished });
  assertState('D1J', width => ({ cards: [repo(width, detached(2)), repo(width, detached(128))] }));
});

/** The two ends of a row: its words, and what stands at its right end. */
const endsOf = row => text(row).split(/ {3,}/);

test('Repo: the fetch age reads in whole units at the end of the changes, and a failure under a minute old is just now', () => {
  const last = goodAt => repo(52, onMain(BEHIND_2, fetched(goodAt))).rows.at(-1);
  const times = [NOW - 59_999, NOW - MINUTE, NOW - 119 * MINUTE, NOW - 2 * DAY - 5 * H].map(last);
  assert.deepEqual(times.map(endsOf), ['just now', '1m ago', '1h ago', '2d ago'].map(ago => ['✓ clean', `fetched ${ago}`]));
  assert.deepEqual(times.map(row => cellWidth(text(row))), [52, 52, 52, 52]);
  const failed = repo(52, onMain(BEHIND_2, fetched(NOW - H, { failedAt: NOW - 5000, own: { at: NOW - 5000, words: 'x' } })));
  assert.ok(failed.rows.some(row => text(row) === '× fetch failed just now'));
  const gone = repoFrom(SESSION_REPO, detect({ branch: 'feat/old-export' }), { changes: [], unpublished: 2 }, trackFrom('origin/feat/old-export\tgone\n'), fetched(NOW - H));
  assert.equal(text(repo(52, gone).rows[0]), '🌿 feat/old-export  ▲ upstream gone  ↑2 unpublished');
  assert.equal(text(repo(52, onMain('\t\n', null)).rows[0]), '🌿 main  no upstream');
  assert.equal(text(repo(52, onMain('origin/main\tahead 4\n', null)).rows[0]), '🌿 main  ↑4 ahead', 'only the numbers above 0');
  assert.equal(text(repo(52, onMain('origin/main\tahead 4\n', null)).rows.at(-1)), '✓ clean', 'no fetch reading: no age');
});

const DEEP = 'D:/work/customers/acme/projects/webshop/shop';
const SHOP = repoFrom({ ...SESSION_REPO, remote: 'https://github.com/acme/shop.git' }, detect({ root: DEEP, branch: 'main' }), { changes: changes({ modified: 3, untracked: 1 }), unpublished: 2 }, trackFrom('origin/main\tahead 2, behind 5\n'), fetched(NOW - 120 * MINUTE));

test('X8: the folder copied, and a copy that failed, which says why with the folder whole (plan 2026-12-23-0010-cockpit-layout, D16)', () => {
  assertState('X8', width => ({ cards: [repo(width, SHOP, { copied: { path: DEEP, refusal: null } }), repo(width, SHOP, { copied: { path: DEEP, refusal: 'Not copied: no clipboard here.' } })] }));
  // The folder stands as it stood: no name of it comes and goes with the two cells that Copied leaves.
  for (let width = 32; width <= 96; width += 1) {
    const folder = over => text(repo(width, SHOP, over).rows.find(row => text(row).startsWith('📁'))).replace(/ +(?:\[ Copy \]|Copied)$/, '');
    assert.equal(folder({ copied: { path: DEEP, refusal: null } }), folder({}), `${width}`);
  }
  // The press on another checkout than the one on show says nothing of this one.
  assert.deepEqual(repo(52, SHOP, { copied: { path: ROOT, refusal: null } }), repo(52, SHOP));
});

test('Repo: the folder stands with Copy at its end, whole where there is room, else by as many of its last folders as fit; what the engine does not name has no row (plan 2026-12-23-0010-cockpit-layout, D2)', () => {
  const folder = width => text(repo(width, SHOP).rows[1]).replace(/ +\[ Copy \]$/, '');
  assert.deepEqual([60, 52, 36, 26].map(folder), [`📁 ${DEEP}`, '📁 …/customers/acme/projects/webshop/shop', '📁 …/projects/webshop/shop', '📁 …/webshop/shop']);
  // A folder whose own name has no room keeps its end.
  assert.equal(text(repo(20, SHOP, { ...repoFrom(SESSION_REPO, detect({ root: 'D:/work/a-long-name-of-a-checkout' }), { changes: [], unpublished: 0 }) }).rows.at(-2)), '📁 …heckout [ Copy ]');
  const nameless = repoFrom(SESSION_REPO, detect({ root: undefined }), { changes: [], unpublished: 0 });
  assert.deepEqual(repo(52, nameless).rows.map(text), ['🌿 feat/export-csv  nothing unpublished', '✓ clean']);
});

// ---- Plans open, closed and building (P1-P5, V1) ----

test('P1: finished phases are dim, upcoming ones normal, and every phase marked building is the current one', () => {
  assertState('P1', width => ({ header: header(0, 2, width), cards: [planOf('P1', width)] }));
});

test('P3, P3b: a plan built in a worktree shows where, or that it is gone, and none of its phases', () => {
  const text = D1.replace('**Approved:** 2026-12-10', '**Approved:** 2026-12-10\n**Worktree:** .claude/worktrees/export-csv');
  assertState('P3', width => ({ cards: [plans(text, width, { stands: 'elsewhere' })] }));
  assertState('P3b', width => ({ cards: [plans(text, width, { stands: 'gone' })] }));
});

test("a plan's worktree is named by its folder at every width: without the word where they do not fit together, then cut at its front", () => {
  const folder = '2026-12-15-every-order-of-the-year';
  for (let width = 36 - 4; width <= 100 - 4; width += 1) {
    const { rows } = plans(builtOn('dforge/x', `.claude/worktrees/${folder}`), width, { stands: 'elsewhere' });
    assert.deepEqual(rows.map(text).slice(1), [width >= 46 ? `🌳 worktree ${folder}` : width >= 37 ? `🌳 ${folder}` : `🌳 …${folder.slice(38 - width)}`], `${width}`);
  }
});

test("U1, U2: a plan whose branch is not this checkout's names it, and its worktree by its last part", () => {
  assertState('U1', width => ({ cards: [plans(builtOn('feat/gamed-studio'), width, { path: STUDIO, stands: 'elsewhere' })] }));
  assertState('U2', width => ({ cards: [plans(builtOn('dforge/2026-12-17-1905-studio-roadmap', '.claude/worktrees/2026-12-17-1905-studio-roadmap'), width, { path: STUDIO, stands: 'elsewhere' })] }));
});

test('U1: a branch longer than a row goes on in the next one, whole, broken after a slash or a dash', () => {
  const branch = `feature/team-orders/export-of-every-order-to-csv-and-${'x'.repeat(40)}`;
  for (const [, width] of SIZES) {
    const rows = plans(builtOn(branch), width, { path: STUDIO, stands: 'elsewhere' }).rows.map(text);
    const [head, ...rest] = rows.slice(1, rows.findIndex(row => row.startsWith('   Its phases show')));
    assert.equal(`${head}${rest.map(row => row.slice(3)).join('')}`, `🌿 built on ${branch}`, rows.join('\n'));
    assert.match(head, /[/-]$/);
  }
});

test('a plan that was never read is named by its folder, cut in its date when it does not fit and never at its end; so is the folder of a worktree that is gone', () => {
  const path = 'docs/dforge/work/2026-12-17-1905-export-every-single-order/plan.md';
  const unread = width => plansCard({ plan: null, path, note: null, error: 'unreadable', last: null }, width).rows.map(text);
  assert.deepEqual(unread(52), ['2026-12-17-1905-export-every-single-order', '❌ plan.md could not be read']);
  assert.equal(unread(36)[0], '…2-17-1905-export-every-single-order');
  const gone = plans(builtOn('dforge/x', '.claude/worktrees/2026-12-17-1905-export-every-single-order'), 36, { path, stands: 'gone' }).rows.map(text);
  assert.deepEqual(gone.slice(2), ['   Say: Continue 2026-12-17-1905-', '   export-every-single-order', '🌳 …7-1905-export-every-single-order']);
});

test('P5: every plan closed', () => {
  assertState('P5', width => ({ header: header(0, 0, width), cards: [noPlansCard({ oldPlans: 0 }, width)] }));
});

// ---- G1–G3: the Agents card; W1–W7, H4, X10: what runs beside the session ----

const MIN = 60_000;
const K = 1000;
/** A count with `types` as [type, count] and `running` as [description, type, minutes]. */
const counted = (types, running = []) => agentTotals({
  types: types.map(([type, count]) => ({ type, count, input: 0, cached: 0, output: 0 })),
  running: running.map(([description, type, minutes], i) => ({ id: `a${i}`, type, description, startedAt: NOW - minutes * MIN, input: 0, output: 0 })),
});
const RUNNING = [['Review the plan through every lens', 'judge-fable', 3], ['Build phase 3', 'general-purpose', 1]];
const TYPES = [['Explore', 2], ['general-purpose', 4], ['judge-fable', 1]];
const agents = (totals, width, ic = undefined, over = {}) => agentsCard({ totals, now: NOW, ...over }, width, ic);
const LONG_WORK = 'Compare every state of the importer with its mockup at both widths';
const MANY = counted(
  [['general-purpose', 22], ['a-very-long-agent-type-name-of-a-plugin', 6], ['judge-opus', 4], ['Explore', 3], ['judge-fable', 2], ['Plan', 2], ['web-fetch', 1], ['statusline-setup', 1]],
  // Not in the order of their start: the longest stands first whatever the list says.
  [[LONG_WORK, 'a-very-long-agent-type-name-of-a-plugin', 72], ...[2, 3, 4, 5, 6, 7, 8, 9].map(n => [`Build phase ${n}`, 'general-purpose', n])],
);

test('G1: two agents running, by what they do and since when; then every call so far by its kind', () => {
  assertState('G1', width => ({ cards: [agents(counted(TYPES, RUNNING), width)] }));
});

test('G2: three of nine running agents, the longest first, and how many more; five of eight kinds, and the others', () => {
  inEverySet('G2', (width, ic) => ({ cards: [agents(MANY, width, ic)] }));
});

test('G3: every agent finished, open and folded', () => {
  assertState('G3', width => {
    const card = agents(counted(TYPES), width);
    return { cards: [card, card] };
  });
});

test('the Agents card: an agent of dforge\'s own goes by its bare name, as in M8, one that runs without a description too', () => {
  const card = agents(counted([['dforge:judge-opus', 2], ['Explore', 1]], [['', 'dforge:judge-fable', 3]]), 56);
  assert.match(rowTexts(card)[0], /^● judge-fable /);
  assert.match(rowTexts(card).at(-1), /■ judge-opus 2/);
  assert.doesNotMatch(rowTexts(card).join('\n'), /dforge:/);
});

test('the Agents card: a description left out, a name with control characters, one call, and what no agent used', () => {
  const evil = '\u001b[2J\u202E';
  let count = addAgent(NO_AGENTS, { id: 'a', type: `Expl${evil}ore`, description: ` ${evil}`, startedAt: NOW - 59_000 });
  // The engine's own fork is no call: its tokens count, and the bar is of the calls.
  count = addUse(count, 'fork', { input: 900, cached: 0, output: 12 });
  const card = agents(agentTotals(count), 52);
  assert.deepEqual([text(card.headline), ...rowTexts(card)], ['1 running · 1 call', `● Explore${' '.repeat(38)}1m00s`, '█'.repeat(52), '■ Explore 1']);
  assert.equal(agentTotals(count).total.input, 900);
  // A kind's name is cut once it is clean, and three that run are all there is.
  assert.equal(text(agents(counted([[`${'a'.repeat(24)}${evil}bcdef`, 1]]), 52).rows[1]), `■ ${'a'.repeat(24)}b… 1`);
  assert.equal(agents(counted(TYPES, ['a', 'b', 'c'].map(name => [name, 'Plan', 1])), 52).rows.length, 5);
  // No kind is lost beside one that was called a thousand times.
  const uneven = agents(counted([['general-purpose', 1000], ...'abcdefg'.split('').map(type => [type, 1])]), 36);
  assert.deepEqual(uneven.rows[0].map(one => [one.text.length, one.color]), [[31, 'blue'], [1, 'orange'], [1, 'green'], [1, 'magenta'], [1, 'cyan'], [1, 'gray']]);
  for (const width of [10, 12, 20]) for (const row of agents(MANY, width).rows) assert.ok(cellWidth(text(row)) <= width, text(row));
});

test('a run says what it is, for a surface that draws it as something else: the blank between a row\'s ends, a bar with its share and mark, a stack with the share of each, a rule (plan 2026-12-23-0010-cockpit-layout, Interfaces)', () => {
  const kinds = row => row.filter(one => one.kind).map(({ kind, share, mark }) => [kind, share, mark]);
  const [running, , stack] = agents(counted(TYPES, RUNNING), 52).rows;
  assert.deepEqual(kinds(running), [['gap', undefined, undefined]]);
  assert.deepEqual(kinds(stack), [4, 2, 1].map(count => ['stack', count / 7, undefined]));
  const [bar, press] = context(560_000, 52, hand(due(D1), true)).rows;
  assert.deepEqual(kinds(bar), [['bar', 0.56, 0.5], ...Array(3).fill(['bar', undefined, undefined])]);
  assert.deepEqual(kinds(press), [['gap', undefined, undefined]]);
  assert.deepEqual(kinds(limitsAt(52, ['seven_day', 41, 4 * DAY]).rows[1]), [['bar', 0.41, undefined], ['bar', undefined, undefined]]);
  const { rows } = repo(52, CLEAN, { strays: { base: 'main', isHere: true, isFetched: false, branches: [{ branch: 'dforge/x', hasWorktree: false }] } });
  assert.deepEqual(rows.map(kinds).map(all => all.map(([kind]) => kind)), [[], ['gap'], ['gap'], ['rule'], [], []]);
});

/** What runs, as [name, seconds, kind]. */
const ran = (...work) => work.map(([name, seconds, kind = 'shell']) => ({ kind, name, since: NOW - seconds * K }));
const shells = (work, width, over = {}, ic = undefined) => shellsCard({ running: ran(...work), watching: null, kept: 0, now: NOW, isCollapsed: false, ...over }, width, ic);
const WATCHED = 'comments on an artifact';
const SUITE = ['Run every suite', 200];
const FIVE = [['Bring the integration stack up and run it to its end', 72 * 60], ['Render previews', 1100], ['npm run dev', 575], ['Watch the types', 60], ['npm test', 5]];
/** What the session waits for, each in its own card, with the plan's place over them. */
const waits = (key, { work, running, kept = 0, at = [0, 2] }) =>
  inEverySet(key, (width, ic) => ({
    header: header(...at, width),
    cards: [...(work ? [shells(work, width, { kept }, ic)] : []), ...(running ? [agents(counted(TYPES, running), width, ic, { kept, isAlone: !work })] : [])],
  }), key === 'W5' ? SETS : ['picture']);

test('W1, W2: a shell that runs, by the name given with it, and beside agents, each with its own time', () => {
  waits('W1', { work: [SUITE] });
  waits('W2', { work: [['npm run build', 45]], running: [['Build phase 3', 'general-purpose', 365 / 60], ['Build phase 4', 'general-purpose', 6]] });
});

test('W3: five shells and four agents, three of each by name, over an hour', () => {
  const running = [['Compare every state of the importer with its mockup at both widths', 'judge-fable', 3490 / 60], ['Build phase 2', 'general-purpose', 575 / 60], ['Read the validator', 'Explore', 255 / 60], ['Look', 'Explore', 1]];
  waits('W3', { work: FIVE, running, at: [11, 14] });
});

test('W4, W5, W6: how often the session was woken to keep its cache, and that the third was the last; beside the shells, else beside the agents', () => {
  waits('W4', { work: [['Run every suite', 62 * 60]], kept: 1 });
  waits('W5', { work: [['npm run dev', 132 * 60]], running: [['Build phase 3', 'general-purpose', 160]], kept: 3 });
  waits('W6', { running: [['Build phase 3', 'general-purpose', 62]], kept: 1 });
});

test('W7: other work than commands stands among them, and the last row counts it by its kind', () => {
  waits('W7', { work: [SUITE, ['review the branch', 60, 'workflow'], ['the CI run', 45, 'monitor'], ['npm test', 5]] });
});

test('H4: what only watches is one dim row, not counted, and beside a shell it says that it only watches where there is room', () => {
  assertState('H4', width => ({ header: header(0, 2, width), cards: [shells([], width, { watching: WATCHED })] }));
  const rows = width => rowTexts(shells([SUITE], width, { watching: WATCHED, kept: 1 }));
  const [both, alone] = [`👀 ${WATCHED} · only watching`, `👀 ${WATCHED}`].map(watches => [watches, '🔥 cache kept warm 1 of 3 times']);
  assert.deepEqual([52, 42, 41, 36].map(width => rows(width).slice(1)), [both, both, alone, alone]);
  assert.equal(text(shells([SUITE], 52, { watching: WATCHED }).headline), '1 running');
  assert.equal(shells([], 52), null, 'nothing runs or watches');
  // Nothing is waited for: no cache is kept for it.
  assert.equal(shells([], 52, { watching: WATCHED, kept: 1 }).rows.length, 1);
});

test('X10: folded, Shells and Agents alone name the longest, since when, and how many more', () => {
  const alone = width => agents(counted(TYPES, [['Build phase 3', 'general-purpose', 62]]), width, undefined, { isAlone: true, isCollapsed: true });
  assertState('X10', width => ({ cards: [shells([SUITE], width, { isCollapsed: true }), alone(width), shells([], width, { watching: WATCHED, isCollapsed: true }), shells(FIVE, width, { isCollapsed: true })] }));
  // Beside a shell its own headline stands.
  assert.equal(text(agents(counted(TYPES, RUNNING), 52, undefined, { isAlone: false, isCollapsed: true }).headline), '2 running · 7 calls');
  assert.equal(text(agents(counted(TYPES), 52, undefined, { isAlone: true, isCollapsed: true }).headline), '7 calls', 'none runs');
  assert.equal(agents(counted(TYPES, RUNNING), 52, undefined, { isAlone: true }).rows.length, 4, 'not woken yet');
});

test('M1 to M4, M7, M8: every card of the mockup that the owner approved, in the main checkout and in a worktree, with each set of icons', () => {
  const [HERE, TREE] = ['D:/work/customers/acme/projects/webshop/shop', 'D:/work/acme/shop/.claude/worktrees/2026-12-20-0930-export-csv'];
  const piece = TREE.split('/').pop();
  const repoAt = (root, branch) => repoFrom({ ...SESSION_REPO, root, remote: 'https://github.com/acme/shop.git' }, detect({ root, branch }), { changes: changes({ modified: 3, untracked: 1 }), unpublished: 2 }, trackFrom(`origin/${branch}\tahead 2, behind 5\n`), fetched(NOW - 120 * MINUTE));
  const inMain = [repoAt(HERE, 'main'), {}];
  const inTree = [repoAt(TREE, `dforge/${piece}`), { worktree: { piece } }];
  // Of each: the cache, the calls and who of them runs, the shells, and what else the picture has.
  const pictures = {
    M1: [96, [['Explore', 5], ['general-purpose', 3], ['judge-fable', 2], ['judge-opus', 2]], [["Write the writer's tests", 'general-purpose', 65 / 60]], [['Run the export tests', 250]]],
    M2: [94, [['Explore', 6], ['general-purpose', 3], ['judge-fable', 2], ['judge-opus', 2]]],
    M3: [97, [['Explore', 9], ['judge-fable', 3], ['judge-opus', 3]]],
    M4: [93, [['judge-opus', 4], ['judge-fable', 3], ['general-purpose', 2]]],
    M7: [95, [['Explore', 4], ['general-purpose', 2]], [], [], { index: [0, 1] }],
    M8: [
      71,
      [['general-purpose', 31], ['Explore', 14], ['judge-fable', 9], ['judge-opus', 8], ['game-asset-reviewer-with-a-long-name', 6], ['Plan', 3], ['web-fetch', 2]],
      [['Compare every garment with its sheet at full size', 'judge-fable', 72], ['Read the validator', 'Explore', 730 / 60], ['Name the joints of the shared skeleton', 'general-purpose', 565 / 60], ['Look', 'Plan', 1]],
      [['Export all 64 garments at full size', 62 * 60], ['Validate the catalogue', 1100], ['Render previews', 365]],
      { watches: { watching: 'Comments on the mockup page', kept: 1 }, sevenDay: 170_000_000 },
    ],
  };
  for (const [key, [cache, calls, running = [], work = [], { index = [0, 3], watches = {}, sevenDay = null } = {}]] of Object.entries(pictures)) {
    const { facts } = CARDS[key];
    const limits = facts.limits.map(one => (sevenDay !== null && one.kind === 'seven_day' ? { ...one, resetsAt: NOW + sevenDay } : one));
    for (const [state, [reading, over]] of [[key, inMain], ...(LAYOUT[`${key}w`] === undefined ? [] : [[`${key}w`, inTree]])]) {
      inEverySet(state, (width, ic) => ({
        header: header(...index, width),
        cards: [
          account(width, { account: facts.account, limits }, ic),
          contextCard({ context: facts.context, effective: facts.effective, hand: facts.hand ?? null, ...hit(cache) }, width, ic),
          ...(work.length === 0 ? [] : [shells(work, width, watches, ic)]),
          agents(counted(calls, running), width, ic),
          PLANS[key] === undefined ? noPlansCard({ oldPlans: 0 }, width, ic) : planOf(key, width, {}, ic),
          repo(width, reading, over, ic),
        ],
      }), SETS.filter(set => set === 'picture' || LAYOUT[`${state} ${set}`] !== undefined));
    }
  }
});

test('Shells is no wider than its frame, however narrow and whatever runs', () => {
  for (const width of [10, 16, 24]) for (const row of shells([['漢字漢字漢字漢字', 5], ['npm', 1]], width, { watching: WATCHED, kept: 3 }).rows) assert.ok(cellWidth(text(row)) <= width, text(row));
});

// ---- Resume: the notes, the list and the next step (plan 2026-12-20-1505-resume-button) ----

const buttonsOf = card => card.rows.flat().filter(one => one.button !== undefined).map(one => [one.button, one.at]);

test('H1: a handoff note has its Resume beside it, or below where it does not fit, and its whole next step', () => {
  assertState('H1b', width => ({ cards: [planOf('H1b', width, { others: 2 })] }));
  assertState('H1c', width => ({ cards: [planOf('H1c', width, { others: 1 })] }));
  const long = { ...NOTE_3, step: Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ') };
  for (const width of [52, 36, 20, 10]) {
    const card = plans(D1, width, { note: long, noteEnd: 'main' });
    const rows = card.rows.map(text);
    const step = rows.slice(rows.findIndex(row => row.startsWith('word')));
    assert.equal(step.filter(row => row.startsWith('word')).join(' '), long.step, `${width}: whole`);
    assert.ok(rows.every(row => cellWidth(row) <= width), `${width}: too wide`);
    assert.deepEqual(buttonsOf(card), [['Resume', undefined]]);
  }
  // Beside the next step's Resume it has a name of its own.
  assert.deepEqual(buttonsOf(plans(D1, 52, { note: NOTE_3, noteEnd: { at: 'a' }, next: { text: PLAN_NEXT, isAsking: false, canResume: true } })), [['Resume', 'a'], ['Resume', undefined]]);
  for (const end of [null, 'used', 'here']) assert.deepEqual(buttonsOf(plans(D1, 36, { note: NOTE_3, noteEnd: end })), [], String(end));
});

const list = (width, over = {}) => handoffsCard({ notes: LISTED, page: 0, usedPlan: 'importer', canResume: true, now: NOW, ...over }, width);

test('H2, M5: the list, five to a page, each with its own Resume but the one the run uses, and its way out (RM-26)', () => {
  assertState('H2', width => ({ header: header(0, 2, width, true), cards: [list(width)] }));
  assertState('H2b', width => ({ header: header(0, 2, width, true), cards: [list(width, { page: 1 })] }));
  assertState('H2c', width => ({ header: header(0, 0, width, true), cards: [list(width, { notes: LISTED.slice(2, 3) })] }));
  const two = [entry('e', 'Export CSV', 2 * 60 * MINUTE, 'phase 6, build the settings screen'), entry('n', 'Nursery characters', 24 * 60 * MINUTE, 'write the design from the talk', { plan: null })];
  for (const [outer, width] of SIZES) assertCard(list(width, { notes: two }), mockOf('M5', outer).find(one => one.key === 'plans'), `M5@${outer}`);
  const CLOSE = ['Close list', 'handoffs'];
  assert.deepEqual(buttonsOf(list(52)), [['Resume', 'q'], ['Resume', 'e'], ['Resume', 'n'], ['Resume', 's'], CLOSE, ['More', undefined]]);
  assert.deepEqual(buttonsOf(list(52, { notes: LISTED.slice(2, 3) })), [['Resume', undefined], CLOSE], 'one alone is the one on show');
  assert.deepEqual(buttonsOf(list(52, { canResume: false })), [CLOSE, ['More', undefined]], 'the desktop has none');
  assert.deepEqual(buttonsOf(list(52, { page: 2 })), buttonsOf(list(52)), 'More goes round');
  assert.deepEqual([0, 1, 5, 6, 10, 11].map(handoffPages), [1, 1, 1, 2, 2, 3]);
  const when = one => text(list(52, { notes: [one], usedPlan: null, canResume: false }).rows[2]);
  assert.deepEqual([when(entry('a', 'A', 0, 'x')), when(entry('a', 'A', 59_000, 'x', { plan: null })), when(entry('a', 'A', 60_000, 'x', { isQuestions: true }))], ['just now', 'no plan yet, just now', 'questions for you, 1m ago']);
  assert.deepEqual(list(52, { notes: [entry('a', 'A', 0, null)], canResume: false }).rows.slice(0, 2).map(text), ['📝 A', 'just now'], 'a note with no next step has no row for it');
});

test('H3: the step an answer ended with: its Resume, the open question, and no button for a line to copy', () => {
  assertState('H3', width => ({ cards: [planOf('H3', width, { next: { text: PLAN_NEXT, isAsking: true, canResume: true } })] }));
  assertState('H3b', width => ({ header: header(0, 0, width), cards: [noPlansCard({ oldPlans: 0, next: { text: 'Close docs/dforge/plans/2026-12-10-export-csv.md: accepted.', isAsking: false, canResume: false } }, width)] }));
  const card = noPlansCard({ oldPlans: 0, others: 1, next: { text: 'x'.repeat(120), isAsking: false, canResume: true } }, 36);
  assert.ok(card.rows.every(row => cellWidth(text(row)) <= 36));
  assert.equal(card.rows.map(text).filter(row => row.startsWith('x')).join(''), 'x'.repeat(120), 'one word longer than a row is whole too');
  assert.deepEqual(buttonsOf(card), [['Handoffs', undefined], ['Resume', undefined]]);
});

// ---- The auto run: its row in Plans (R1, R3-R7), and its question (R2) ----

test('the line under the input says of each run what its picture has', () => {
  for (const [key, { run, then = null }] of Object.entries(PLANS)) {
    const [status] = LAYOUT[key]?.line ?? [];
    // The longest reason is cut by each in its own words; a plan built elsewhere has no line here; for its agents, and for a mode, a run waits in words of the mod's own.
    if (status === undefined || ['R5a', 'X1', 'X3'].includes(key) || run?.record === undefined) continue;
    const { choices = [] } = PLANS[key];
    const said = Number(/(\d+) choices?/.exec(status.text)?.[1] ?? choices.length);
    assert.equal(statusText(run.record, said, NOW, run.retryAt ?? null, then), status.text, key);
  }
});

test('Plans in every state that has moved, as its picture: the name, how it stands, the phases, the note, the report, what stands beside it (plan 2026-12-23-0010-cockpit-layout, D4)', () => {
  // What a picture shows beside the plan's own facts.
  const besides = { H1b: { others: 2 }, H1c: { others: 1 }, C10: { others: 1 }, H3: { next: { text: PLAN_NEXT, isAsking: true, canResume: true } }, DF1c: { landings: [landedRow()] }, R3c: { isCollapsed: true }, X16: { designs: DESIGNS_5.slice(0, 2) },
    DF5c: { landings: [other('Prices', { state: 'pull request', isUnopened: true })] }, DF6: { landings: [IMPORT] },
    // What the last press was refused for goes with the next one.
    DF6d: { landings: [IMPORT] }, DF6e: { landings: [{ ...IMPORT, refusal: 'the main checkout has 2 uncommitted changes.', isSending: true }] } };
  const keys = Object.keys(PLANS).filter(key => LAYOUT[key]?.[56] !== undefined);
  assert.ok(keys.length >= 65, `${keys.length}`);
  for (const key of keys) {
    for (const set of SETS) {
      const pictures = LAYOUT[set === 'picture' ? key : `${key} ${set}`];
      if (pictures === undefined) continue;
      for (const [outer, width] of SIZES) {
        const mocks = pictures[outer].filter(one => one.key === 'plans');
        const made = [PLANS[key]].flat().map(one => plansCard({ ...one, ...besides[key] }, width, iconsOf(set)));
        assert.equal(made.length, mocks.length, key);
        made.forEach((card, i) => assertCard(card, mocks[i], `${key} ${set}@${outer}`));
      }
    }
  }
});

// Plan 2026-12-22-2351-runs-and-sessions, D7: what a run did of its own accord left a trace nowhere, and its owner asked the next day.
test('a stopped run says what it did by itself since its owner last acted on it, the latest in two rows at most (B3.77, R4)', () => {
  const second = (list, over = {}, seen = {}) => {
    const rows = plans(D1, 52, { run: running({ state: 'stopped', kind: 'lines', did: list, ...over }, seen), now: NOW }).rows.map(text);
    return rows.slice(2, rows.indexOf('─'.repeat(52))).map(row => row.trim()).filter(row => row !== 'a session ended without saying why');
  };
  assert.deepEqual(second([did('nudge', 3), did('stop', 1)]), ['asked for its closing line, 3m ago']);
  assert.deepEqual(second([did('relay', 500), did('fresh', 90, { isAuto: true }), did('stop', 1)]), ['went on by itself, 1h ago'], 'a hand-off is no news');
  // Two outages with a hand-off between them are two things; tries in a row are one, as old as the last.
  assert.deepEqual(second([did('retry', 200), did('retry', 190), did('relay', 150), did('retry', 100), did('stop', 1)]), ['tried again ×2, 3h ago · tried again, 1h ago']);
  // What came before the owner's own Go on they have seen.
  for (const act of ['fresh', 'here', 'unstop']) assert.deepEqual(second([did('nudge', 300), did('refused', 200, { why: CHANGED }), did(act, 100), did('mend', 9), did('stop', 1)]), ['sent back for its note, 9m ago'], act);
  const many = second([did('nudge', 900), did('relay', 800), did('nudge', 700), did('relay', 600), did('mend', 500), did('relay', 400), did('nudge', 5), did('stop', 1)]);
  assert.deepEqual([many.length, many.join(' ')], [2, 'sent back for its note, 8h ago · asked for its closing line, 5m ago'], 'the oldest go first');
  // The reason of a refused Go on, its first sentence: the button beside it says how to go on.
  assert.deepEqual(second([did('stop', 200), did('refused', 0, { why: 'docs/plan.md cannot be read.' })]), ['did not go on by itself, just now: docs/plan.md', 'cannot be read']);
  assert.equal(second([did('refused', 1, { why: 'x '.repeat(99) })]).length, 3);
  for (const list of [undefined, [], [did('stop', 1)]]) assert.deepEqual(second(list), [], 'nothing, as in a record of an older dforge');
  // Your own stop, a wait that goes on by itself, and a run set aside have no such line.
  assert.deepEqual(second([did('nudge', 3)], { kind: 'owner' }), []);
  assert.deepEqual(second([did('nudge', 3)], {}, { isAside: true }), []);
  const waits = plans(D1, 52, { run: running({ state: 'stopped', kind: 'limit', limit: 'five_hour', resetsAt: NOW + 60_000, auto: true, did: [did('nudge', 3)] }), choices: [], now: NOW }).rows.map(text);
  assert.equal(waits.some(row => row.includes('closing line')), false);
});

test('a folded Plans says how the plan stands, beside its title at any width, its first icon and all; what is at rest leaves the count (plan 2026-12-23-0010-cockpit-layout, D4)', () => {
  const head = (over, seen, width = 36) => text(plans(D1, width, { run: running(over, seen), isCollapsed: true, choices: chosen(1), now: NOW }).headline);
  assert.equal(head({ state: 'waiting', waitingFor: 'you' }), '🔔 waits for you');
  assert.equal(head({ state: 'stopped', kind: 'owner' }), '⏳ stopped by you');
  assert.equal(head({ state: 'stopped', kind: 'lines' }), '🔔 stopped, needs you');
  assert.equal(head({ state: 'stopped', kind: 'limit', limit: 'five_hour', resetsAt: NOW + 1, auto: true }), '⏳ waits for a limit', 'a limit waited out (D7)');
  assert.equal(head({ planned: 12, sessions: sessions(14) }), '🚀 auto run 14');
  assert.equal(head({}, { retryAt: NOW + 60_000 }), '🚀 auto run 2 of 3');
  assert.equal(head({}, { isElsewhere: true }), '2 of 4', 'nothing here to do');
  assert.equal(text(plans(D1, 52, { run: 'offer', isCollapsed: true }).headline), '2 of 4', 'an offer is no news');
  assert.equal(text(plans(D1, 52, { startsAfter: "don't ask mode", isCollapsed: true }).headline), "⏳ waits for don't ask mode");
  assert.equal(text(plans(HALF, 36, { isLeft: true, isCollapsed: true }).headline), '🔔 phase 3 half built');
  assert.equal(text(plans(D3a, 36, { ...VERIFIED, isCollapsed: true }).headline), '🔔 verified, 2 asks open');
});

test('the run is drawn where the plan itself cannot be, and where no terminal can go on with it', () => {
  const stopped = running({ state: 'stopped', kind: 'closed' }, { canGoOn: false });
  const buttons = card => card.rows.flat().flatMap(one => one.button ?? []);
  assert.deepEqual(buttons(plans(D1, 52, { run: stopped })), ['Dismiss']);
  const unread = plansCard({ plan: null, path: PATH, note: null, error: 'unreadable', last: parsePlan(D1), run: running() }, 52);
  assert.deepEqual(buttons(unread), ['Stop']);
  assert.deepEqual(buttons(plansCard({ plan: null, path: PATH, note: null, error: 'unreadable', last: parsePlan(D1), run: 'offer' }, 52)), []);
});

test('the choices stay in the card once the run is dismissed, for the report names them; without one they stand beside the run alone', () => {
  const rows = over => plans(D3a, 52, { choices: chosen(1), now: NOW, ...over }).rows.map(text);
  assert.ok(rows(VERIFIED).includes('▲ 1 choice made for you, in the report'));
  assert.ok(!rows({ run: 'offer' }).some(row => row.includes('choice')));
});

const ASK = { plan: PATH, title: 'Export orders to CSV', left: leftWords(parsePlan(D1)), branch: 'feat/export-csv', revision: 'a1b2c3d4e5f60718', changes: 4, mode: 'auto', refused: null, ways: null, kind: null, sessions: 0, choices: [], unlisted: null, folders: {} };
const GO_ON = { ...ASK, ways: { here: false, fresh: true }, kind: 'closed', sessions: 2, choices: chosen(2) };
const LONG_PLAN = parsePlan(
  THIRTY.replace(/ \(done\)/g, '').replace(/Session 1: .*/, [...Array.from({ length: 11 }, (_, i) => `Session ${i + 1}: phases ${i * 3 + 1}-${Math.min(30, i * 3 + 3)}`), 'Session 12: Verify'].join(' · ')),
);
for (const [key, ask] of [
  ['R2', ASK],
  ['R2b', { ...ASK, title: 'Rework the importer so that large uploads stream to the queue in batches and never block the web tier', left: leftWords(LONG_PLAN), branch: 'feature/a-very-long-branch-name-for-the-importer-rework', changes: 132, mode: 'bypassPermissions' }],
  ['R2c', { ...ASK, changes: 0, mode: 'default' }],
  // What is in the way of the landing stands above what the mode asks (plan 2026-12-22-2350-what-lands, D11a).
  ['R2i', { ...ASK, mode: 'default', lands: 'the main checkout has 1 uncommitted change: src/a.ts' }],
  ['R2d', { ...ASK, mode: 'plan', refused: 'Plan mode cannot build. Change it with shift+tab, then ask again.' }],
  ['R2e', { ...GO_ON, ways: { here: true, fresh: true }, kind: 'session' }],
  ['R2f', GO_ON],
  ['R2g', { ...GO_ON, kind: 'cap', sessions: 6 }],
  ['R2h', { ...ASK, notStarted: 'the conversation could not be cleared.' }],
  ['R2j', { ...GO_ON, choices: [], changes: 3, unlisted: ['src/export.ts', 'src/export.test.ts', 'src/notes.ts'] }],
]) {
  test(`${key}: the auto run's question`, () => {
    for (const outer of [56, 40]) {
      const [, ...rows] = mockOf(key, outer)[0].rows;
      assert.deepEqual(askRows(ask, outer).map(drawn), rows.map(merged), `${key}@${outer}`);
    }
  });
}

test('R2: the question with the other two sets of icons', () => {
  for (const set of ['nerd', 'plain']) for (const outer of [56, 40]) assert.deepEqual(askRows(ASK, outer, iconsOf(set)).map(drawn), mockOf(`R2 ${set}`, outer)[0].rows.slice(1).map(merged), `${set}@${outer}`);
});

// ---- The settings and the pages behind them (plan 2026-12-23-0010-cockpit-layout, D17, D18) ----

const [WINDOW, ALL] = [1_000_000, optionsFrom({ fetch: true })];
const settingsAt = (stored, over = {}) => (room, ic) => settingsRows({ options: optionsFrom(stored), figures: { window: WINDOW, compact: 65 }, radios: RADIOS, hasHome: true, ...over }, room, ic);
const automaticAt = (options, over = {}) => room => automaticRows({ options, figures: { window: WINDOW, compact: null }, acted: {}, now: local(15, 0), paused: null, ...over }, room);
const acted = {
  handOff: local(11, 20), keepWarm: local(14, 5), away: local(23, 10) - 86_400_000, carryOn: local(9, 0), defer: local(12, 41), holdShell: local(14, 31),
  checkPlan: local(10, 2), judgeReads: local(10, 15),
};
const AT_35 = { budget: 35 };
const PAGES = {
  T1: settingsAt({}),
  T3: settingsAt({ budget: 20, hidden: ['repo'] }, { figures: { window: WINDOW, compact: null } }),
  T4: resetRows,
  T5: settingsAt({ budget: 90 }, { figures: { window: WINDOW, compact: 80 }, hasHome: false }),
  S1: automaticAt(optionsFrom(AT_35), { acted }),
  S1b: automaticAt({ ...ALL, ...AT_35, keepWarm: false, defer: false, land: false }, { paused: 'folded' }),
  S1c: automaticAt(optionsFrom(AT_35), { figures: null }),
  S1d: automaticAt(optionsFrom(AT_35), { figures: { window: WINDOW, compact: 40 } }),
  D1F: automaticAt({ ...ALL, ...AT_35 }),
  D1F2: automaticAt({ ...ALL, ...AT_35 }, { paused: 'hidden' }),
  S2: room => iconsRows({ picked: 'picture' }, room),
  F2: (room, ic) => settingsAt({})({ ...room, isWhole: true }, ic),
};
const inSet = { nerd: { T1: settingsAt({ icons: 'nerd' }), S1: PAGES.S1, S2: room => iconsRows({ picked: 'nerd' }, room) }, plain: { T1: settingsAt({ icons: 'plain' }), S1: PAGES.S1, S2: room => iconsRows({ picked: 'plain' }, room) } };

for (const key of Object.keys(PAGES)) {
  test(`${key}: a page of the settings, as drawn`, () => {
    for (const outer of [...(key === 'F2' ? [80] : []), 56, 40]) assert.deepEqual(PAGES[key]({ width: outer }).map(drawn), mockOf(key, outer)[0].rows.map(merged), `${key}@${outer}`);
    for (const set of ['nerd', 'plain']) {
      const page = inSet[set][key];
      if (page) for (const outer of [56, 40]) assert.deepEqual(page({ width: outer }, iconsOf(set)).map(drawn), mockOf(`${key} ${set}`, outer)[0].rows.map(merged), `${key} ${set}@${outer}`);
    }
  });
}

test('every row of the settings and of the pages behind them holds its words whole, at every width from 36 to 100 (RM-1)', () => {
  const pages = [...Object.entries(PAGES), ...Object.entries(inSet).flatMap(([set, of]) => Object.entries(of).map(([key, page]) => [`${key} ${set}`, room => page(room, iconsOf(set))]))];
  const wordsOf = rows => new Set(rows.slice(1).map(text).join(' ').split(/\s+/));
  const signs = new Set(Object.values(ICONS).flatMap(signsOf => signsOf.slice(0, 3)));
  for (const [key, page] of pages) {
    // A row in the narrow form shows no signs beside the name of their set.
    const all = [...wordsOf(page({ width: 100 }))].filter(word => !signs.has(word));
    for (let width = 36; width <= 100; width += 1) {
      const rows = page({ width });
      for (const row of rows) assert.ok(cellWidth(text(row)) <= width && !text(row).includes('…'), `${key}@${width}: ${text(row)}`);
      // The whole view has the host's key before the button of the title.
      const titled = page({ width, isWhole: true })[0];
      assert.ok(cellWidth(text(titled)) <= width - 3 && !text(titled).includes('…'), `${key}@${width}, whole: ${text(titled)}`);
      const here = wordsOf(rows);
      assert.deepEqual(all.filter(word => !here.has(word)), [], `${key}@${width}`);
    }
  }
});

test('before the first reply the settings make no figure of the window or its compaction, and the page Automatic counts in percent (RM-27)', () => {
  const rows = settingsAt({}, { figures: null })({ width: 56 }).map(text);
  assert.deepEqual(rows.filter(row => /\dk|1M|compaction/.test(row)), []);
  assert.equal(rows.length, settingsAt({})({ width: 56 }).length - 1);
  // Past 85% there is no second line, whoever compacts.
  const lines = automaticAt(optionsFrom({ budget: 85 }), { figures: null })({ width: 56 }).map(text).slice(3, 8).map(row => row.trim().replace(/\s{2,}/g, ' '));
  assert.deepEqual([lines[0], ...lines.slice(3)], ['✓ Hand off at 85% on', '✓ Hand off inside a phase on', 'not here: the context is all but full by then']);
});

test('the settings count the switches that are on', () => {
  const count = stored => settingsAt(stored)({ width: 56 }).map(text).find(row => row.startsWith('Automatic'));
  assert.deepEqual([{}, { keepWarm: false }, { fetch: true }].map(one => /\d+ of \d+ on/.exec(count(one))[0]), ['9 of 10 on', '8 of 10 on', '10 of 10 on']);
});

test('the question opens on Cancel, on Go on here, or on Back when it is refused', () => {
  assert.equal(askFocus(ASK), 'Cancel');
  assert.equal(askFocus(GO_ON), 'Cancel');
  assert.equal(askFocus({ ...GO_ON, ways: { here: true, fresh: true } }), 'Go on here');
  assert.equal(askFocus({ ...GO_ON, ways: { here: true, fresh: true }, refused: 'Plan mode cannot build.' }), 'Back');
});

test('the question says why only a fresh session can go on', () => {
  const say = (kind, over = {}) => askRows({ ...GO_ON, kind, ...over }, 200)[6].map(one => one.text).join('');
  assert.equal(say('context'), "The stopped session's context is full: only a fresh one can go on.");
  assert.equal(say('cap'), 'This dforge has no session cap: the run goes on to its report.', 'a run stopped at the cap of an older dforge');
  assert.equal(say('progress'), 'The last session handed off with nothing new built. A fresh one tries again from its note.');
  assert.equal(say('progress', { why: 'cuts' }), 'That phase filled three sessions. A fresh one goes on inside it from the note.');
  assert.equal(say('note'), "The last session's handoff note lacks something. A fresh one works from what it says, the commits and the changes.");
  assert.equal(say('cockpit'), 'The cockpit could not start its next step: only a fresh session can go on.');
  assert.equal(say('branch', { why: 'away' }), "The last session handed off on another branch than the plan's. A fresh one first looks where its commits went, then goes on from the note.");
  assert.equal(say('branch', { why: 'default' }), "What is built stands on the default branch. A fresh session first makes the plan's branch from there and takes it along.");
  for (const kind of ['closed', 'cleared', 'owner']) assert.match(say(kind), /^The stopped session is closed\./);
});

const U1 = { ...GO_ON, title: 'Export', left: null, branch: 'feat/export', changes: 3, choices: [], unlisted: ['src/export.ts', 'src/export.test.ts', 'src/notes.ts'] };
const asked = (ask, width) => askRows(ask, width).map(row => row.map(one => one.text).join(''));

test('U1: a session that left no list: the question names the files and whose they can be', () => {
  assert.deepEqual(asked(U1, 56), [
    '', 'Export', '🌿 feat/export  ● 3 uncommitted changes', 'auto mode', '',
    '▲ The last session ended without saying which of these', 'files are its work:', '  src/export.ts', '  src/export.test.ts', '  src/notes.ts',
    "The run's work: the next session takes them up and", 'commits them. Mine: it leaves them alone, and stops if', 'it needs one. Some of each? Commit or stash yours first,', 'then ask again.',
    'This conversation is cleared first; /resume brings it', 'back.', '', `${' '.repeat(16)}[ The run's work ]  [ Mine ]  [ Cancel ]`,
  ]);
  const narrow = asked(U1, 40);
  assert.equal(narrow.at(-1).trim(), "[ The run's work ]  [ Mine ]  [ Cancel ]");
  for (const row of narrow) assert.ok(cellWidth(row) <= 40, row);
  assert.equal(askFocus({ ...U1, ways: { here: true, fresh: true } }), 'Cancel');
});

test('U1: up to twelve files, then how many more; a big folder with its number; a path cut from its front', () => {
  const files = Array.from({ length: 14 }, (_, i) => `src/f${i}.ts`);
  assert.ok(asked({ ...U1, unlisted: files.slice(0, 12) }, 56).includes('  src/f11.ts'));
  const rows = asked({ ...U1, unlisted: files }, 56);
  assert.deepEqual(rows.slice(rows.indexOf('  src/f11.ts'), rows.indexOf('  src/f11.ts') + 2), ['  src/f11.ts', '  +2 more, see git status']);
  assert.ok(asked({ ...U1, unlisted: ['web/'], folders: { 'web/': 312 } }, 56).includes('  web/ (312 files)'));
  assert.ok(asked({ ...U1, unlisted: ['web/'], folders: { 'web/': 1000 } }, 56).includes('  web/ (1000 files or more)'));
  assert.ok(asked({ ...U1, unlisted: [`${'deep/'.repeat(12)}name.ts`] }, 40).includes(`  …/${'deep/'.repeat(5)}name.ts`));
});

test('U1: nothing to ask about, or a mode that cannot build, keeps the question as it is', () => {
  assert.deepEqual(asked({ ...U1, unlisted: [] }, 56), asked({ ...U1, unlisted: null }, 56));
  assert.ok(!asked({ ...U1, refused: 'Plan mode cannot build.' }, 56).some(row => row.includes('Mine')));
});

test('what a picture has at one width or in one case holds in the others: a run that tries again says when, and what matters of a run is never cut', () => {
  const card = plans(D1, 52, { run: running({}, { retryAt: NOW + 15 * 60_000 }), now: NOW });
  assert.deepEqual(rowTexts(card).slice(1, 3), [`🚀 auto run 2 of 3${' '.repeat(26)}[ Stop ]`, '   API error, tries again in 15m']);
  // A step under way in the place of the buttons of the row that was pressed; the longest words of a landing whole, their buttons under them.
  const long = 'Rework the importer so that large uploads stream to the queue in batches and never block the web tier';
  for (const width of [52, 36]) {
    const [, , ...rows] = rowTexts(noPlansCard({ oldPlans: 0, landings: [{ ...IMPORT, title: long }] }, width));
    const at = rows.findIndex(row => row.includes('[ '));
    assert.equal(rows.slice(0, at).map(row => row.slice(3)).join(' '), `${long} · not landed: a conflict in src/read.ts`, `${width}`);
  }
});

test('the question leaves out what the checkout or the host does not say', () => {
  const rows = over => askRows({ ...ASK, ...over }, 56).map(row => row.map(one => one.text).join(''));
  assert.deepEqual(rows({ branch: null, revision: null, changes: null, mode: null, left: null }).slice(0, 4), ['', 'Export orders to CSV', '', 'It builds phase by phase, hands off to fresh sessions,']);
  assert.ok(rows({ branch: null }).includes('🌿 detached @a1b2c3d  ● 4 uncommitted changes'));
  assert.ok(rows({ changes: 1 }).includes('🌿 feat/export-csv  ● 1 uncommitted change'));
  assert.ok(rows({ mode: 'acceptEdits' }).some(row => row.startsWith('▲ In this mode it waits for you')));
});

test('the question before a run says only what holds: of the landing, of changes that there are, and the mode in words', () => {
  const said = over => askRows({ ...ASK, ...over }, 400).map(row => row.map(one => one.text).join('')).join('\n');
  const [lands, leaves] = [/the branch lands as the plan's line says/, /left alone/];
  assert.match(said(), lands);
  assert.match(said(), leaves);
  const held = said({ lands: 'its plan has no "Lands by" line' });
  assert.doesNotMatch(held, lands);
  assert.match(held, /None of them pushes or merges\.\n/);
  assert.match(held, /its branch will not land by itself/);
  for (const landsBy of ['keep', null]) assert.doesNotMatch(said({ landsBy }), lands);
  for (const landsBy of ['merge', 'pull request']) assert.match(said({ landsBy }), lands);
  for (const changes of [0, null]) assert.doesNotMatch(said({ changes }), leaves);
  assert.match(said({ mode: 'bypassPermissions' }), /^bypass permissions mode$/m);
  assert.match(said({ mode: 'bypassPermissions' }), /In this mode no prompt stops a deletion, only a deny rule of your settings does\./);
  assert.match(said({ mode: 'dontAsk' }), /^don't ask mode$/m);
});

test('leftWords: the phases still to build, Verify, and the sessions they take', () => {
  assert.equal(leftWords(parsePlan(D1)), 'Phases 3-4, then Verify · 2 sessions');
  assert.equal(leftWords(parsePlan(D3a)), 'Verify · 1 session');
  assert.equal(leftWords(parsePlan(D1.replace('Column mapping (done)', 'Column mapping').replace('Streaming writer', 'Streaming writer (done)'))), 'Phases 2, 4, then Verify · 3 sessions');
  assert.equal(leftWords({ ...parsePlan(D5), approved: '2026-12-10' }), '2 sessions');
});

test('dueWords: after the current phase, inside it past the second line, before Verify and in it, and on no plan (D6)', () => {
  assert.deepEqual([due(D1), due(D1, { isFar: true })], ['hand off after phase 3', 'hand off now, inside phase 3']);
  assert.deepEqual([due(D1u), due(D1u, { isFar: true })], ['hand off after this phase', 'hand off now, inside this phase']);
  for (const isFar of [false, true]) {
    assert.deepEqual([due(D3a, { isFar }), due(D3a, { isFar, isVerifying: true }), due(null, { isFar })], ['hand off before Verify', 'hand off after this step', 'handoff due']);
  }
  // Plan 2026-12-19-1336-parallel-bg-sessions, D8: a group in parallel is built in order, and handed off at each phase's end.
  assert.deepEqual([due(PARALLEL), due(HALF)], ['hand off after phase 3', 'hand off after phase 3']);
});

test('O1-O5: Hand off at the end of its row, on the next in a narrow pane; the note being written, and what it lacks (A6, A7)', () => {
  const past = (words, width, tokens = 560_000) => context(tokens, width, hand(words, true));
  const lacks = (words, width, ic) => context(560_000, width, { hand: { lacks: words, hasButton: true } }, ic);
  const writing = { hand: { isWriting: true, hasButton: false } };
  assertState('O1', width => ({ cards: [past(due(D1), width), past(due(D1, { isFar: true }), width, 610_000)] }));
  assertState('O2', width => ({ cards: [past(due(D3a), width), past(due(D3a, { isVerifying: true }), width)] }));
  assertState('O4', width => ({ cards: [context(560_000, width, writing), context(240_000, width, writing)] }));
  assertState('O4b', width => ({ cards: [context(560_000, width, { ...writing, ...hit(95) })] }));
  inEverySet('O5', (width, ic) => ({ cards: [lacks('hooks/run.mjs, the next step', width, ic), lacks('the right commit, plugins/dforge/hooks/cockpit/register.test.tsx, the plan, +2 more', width, ic)] }));
  assertState('O5b', width => ({ cards: [context(560_000, width, { hand: { lacks: 'your asks', hasButton: true }, ...hit(95) })] }));
});

test('O3: on no plan the figure says that a handoff is due, and Hand off stands beside the cache; without a button the words do', () => {
  assertState('O3', width => ({ cards: [context(560_000, width, { ...hand(due(null), true), ...hit(95) })] }));
  const rows = (over, tokens = 560_000) => rowTexts(context(tokens, 36, over)).slice(1).map(row => row.trim());
  assert.deepEqual(rows(hand(due(null), true)), ['[ Hand off ]'], 'before a request was counted, alone at the end of its row');
  assert.deepEqual(rows({ ...hand(due(null)), ...hit(95) }), ['▲ handoff due', '🔥 95% cache hit']);
  assert.deepEqual(rows({ ...hand(due(null), true), ...hit(95) }, 440_000), ['🔥 95% cache hit'], 'nothing is due before the budget');
});

test('X13, X19: a session that has handed off, past the budget, has nothing to do; a reading that is old', () => {
  assertState('X13', width => ({ cards: [context(560_000, width, hit(97)), planOf('X13', width)] }));
  assertState('X19', width => ({ cards: [context(0, width, { context: { tokens: 490_000, window: M, compactAt: null, isStale: true }, ...hit(96) }), planOf('X19', width)] }));
});

test('handKey: h presses with Context folded, says that a note is being written, and is nobody\'s else (UX-1, UX-4)', () => {
  const key = (over = {}) => handKey({ view: 'cards', hidden: [], collapsed: [], isWriting: false, hasButton: true, ...over });
  // Open, the button has the key itself.
  assert.deepEqual([key(), key({ collapsed: ['context'] }), key({ collapsed: ['context'], hasButton: false })], [null, 'press', null]);
  assert.deepEqual([key({ isWriting: true, hasButton: false }), key({ isWriting: true, collapsed: ['context'] })], ['busy', 'busy']);
  for (const over of [{ hidden: ['context'] }, { view: 'settings' }, { view: 'run' }]) assert.deepEqual([key({ ...over, collapsed: ['context'] }), key({ ...over, isWriting: true })], [null, null]);
});

test('under the budget the words of a hand-off are not there; a note written by the command is, with no reading too', () => {
  assert.equal(rowTexts(context(240_000, 52, hand(due(D1), true))).join().includes('hand off'), false);
  const unread = contextCard({ context: null, effective: 50, hand: { isWriting: true, hasButton: false } }, 52);
  assert.deepEqual(rowTexts(unread), ['Shown after the first reply.', '⏳ the session writes its note']);
});

const rowTexts = card => card.rows.map(text);

test('the context bar is the whole window with its size behind it: it marks the handoff alone, and compaction stands in the settings', () => {
  const bar = (compactAt, effective, width = 52) => text(contextCard({ context: { tokens: 100_000, window: M, compactAt }, effective }, width).rows[0]);
  for (const compactAt of [null, 180_000, 930_000]) assert.deepEqual([bar(compactAt, 50).indexOf('┃'), bar(compactAt, 50)], [24, `▰▰▰▰▰${'▱'.repeat(19)}┃${'▱'.repeat(24)} 1M`]);
  assert.deepEqual([bar(null, 20).indexOf('┃'), bar(null, 90).indexOf('┃'), bar(null, 90, 36).indexOf('┃')], [9, 44, 29]);
  const full = contextCard({ context: { tokens: 200_000, window: 200_000, compactAt: null }, effective: 75 }, 52);
  assert.match(text(full.rows[0]), /^▰{35}┃▰{11} 200k$/);
  assert.match(text(context(999_000, 52).rows[0]), /▰▱ 1M$/, 'never full before the window is');
});

test('the cache hit: never rounded up, green from 80%, none before a request was counted, and kept after a compaction', () => {
  const row = spent => context(380_000, 52, { spent }).rows[1];
  assert.deepEqual([4_050_000 / 42_000, 99.9, 80, 79.9, 0].map(cached => text(row({ input: 100, cached, output: 1 }))), ['🔥 96% cache hit', '🔥 99% cache hit', '🔥 80% cache hit', '🔥 79% cache hit', '🔥 0% cache hit']);
  assert.deepEqual([80, 79.9].map(cached => classOf(row({ input: 100, cached, output: 1 })[0])), ['green', 'yellow']);
  for (const spent of [null, undefined, { input: 0, cached: 0, output: 0 }, { input: 0, cached: 0, output: 5 }]) assert.equal(row(spent), undefined);
  assert.deepEqual(rowTexts(contextCard({ context: { window: M }, effective: 50, ...hit(96) }, 52)), ['Shown after the first reply.', '🔥 96% cache hit']);
});

test('more gates than a row holds wrap, every dot and the count kept', () => {
  for (const width of [52, 36]) {
    for (const [pass, fail] of [[18, 2], [14, 0], [40, 1], [0, 30]]) {
      const card = plans(D3a, width, { report: { rows: [], unread: [], gates: { pass, fail, ci: 0, none: 0 } }, reportPath: 'docs/dforge/plans/x.verify.md' });
      const rows = rowTexts(card);
      const gates = rows.slice(rows.findIndex(row => row.startsWith('🚦 gates ')));
      assert.equal([...gates.join('')].filter(ch => ch === '●').length, pass);
      assert.equal([...gates.join('')].filter(ch => ch === '×').length, fail);
      assert.ok(gates.at(-1).endsWith(`${pass} of ${pass + fail} pass`), gates.at(-1));
      assert.ok(gates.every(row => cellWidth(row) <= width && !row.includes('…')));
    }
  }
});

test('the report comes last of what is the plan\'s own, under its rule; what cannot be read of it is the status, and the phases stay', () => {
  const shown = over => rowTexts(plans(D3a, 52, { note: NOTE, landings: [landedRow()], ...over }));
  assert.ok(!shown({}).some(row => row.includes('gates')));
  const rows = shown({ report: FAILED_GATE, reportPath: VERIFY_PATH });
  const [note, bar, gates, other] = ['📝 handoff note', '4/6 ▰', '🚦 gates', '✅ Export CSV'].map(start => rows.findIndex(row => row.startsWith(start)));
  assert.ok(note > 0 && note < bar && bar < gates && gates < other, rows.join('\n'));
  assert.equal(rows[bar - 1], '─'.repeat(52));
  assert.ok(!rows.some(row => row.startsWith('4/4')), 'the report counts, not the phases');
  assert.match(shown({ report: { ...FAILED_GATE, gates: { pass: 1, fail: 2, ci: 0, none: 0 }, gateRows: [{ name: 'a', result: 'doubt', said: 'not run' }] } }).join('\n'), /gates ● × \? {2}1 of 3 pass, 1 in doubt/);
});

test('every bar of the cockpit is the one small bar: ▰▱ after a label and a percent behind it, that of Context the window with its size', () => {
  const cards = [account(52), context(380_000, 52), plans(D3a, 52, { report: FAILED_GATE, reportPath: VERIFY_PATH })];
  const bars = cards.flatMap(rowTexts).filter(row => /[▰▱█▓░▒]/.test(row));
  assert.equal(bars.length, 4);
  for (const bar of bars) assert.match(bar, /^((5h|7d) +[▰▱]{41} +\d+%|4\/6 +[▰▱]{41} +\d+%|[▰▱┃]{49} 1M)$/);
});

test('a stale headline fits beside its title, the least of it dropped', () => {
  const stale = (width, tokens, window = M) => contextCard({ context: { tokens, window, compactAt: null, isStale: true }, effective: 40 }, width);
  assert.equal(text(stale(52, 450_000).headline), 'stale · ▲ 450k of 400k');
  assert.equal(text(stale(36, 450_000).headline), 'stale · ▲ 450k of 400k');
  assert.equal(text(stale(34, 450_000).headline), 'stale · ▲ 450k', 'the mark on the bar has the budget');
  assert.deepEqual([35, 34].map(width => text(stale(width, 120_000, 200_000).headline)), ['stale · ▲ 120k of 80k', 'stale · ▲ 120k']);
  const card = plans(D4.replace(/(### Phase \d+: [^\n(]+)(?: \(done\))?(?=\n)/g, '$1 (done)'), 36, { isNoteStale: true });
  assert.equal(text(card.headline), 'stale · 11 of 11');
});

test('Repo: where its name would keep less than ten cells beside both, a reading that failed says stale alone', () => {
  const conflict = repoFrom(SESSION_REPO, detect(), { changes: changes({ conflict: 1 }), unpublished: 0 });
  const head = width => {
    const card = repo(width, conflict, { failed: true });
    return [card.title, text(card.headline)];
  };
  assert.deepEqual([32, 34, 35, 36].map(head), [['acme/orders', 'stale'], ['acme/orders', 'stale'], ['acme/orde…', 'stale · × conflict'], ['acme/orders', 'stale · × conflict']]);
});

test('Account draws at any width the pane allows, a spend limit included', () => {
  for (const width of [10, 12, 20]) {
    for (const kind of ['spend_limit', 'five_hour']) account(width, { limits: [{ kind, percent: 64, resetsAt: NOW + 1000 }] });
  }
});

/** A card's headline stands whole beside its title, two blanks at least between them. */
const assertHead = (card, width, label) => assert.ok(cellWidth(`▾ ${card.icon} ${card.title}  ${text(card.headline)}`) <= width && !text(card.headline).includes('…'), `${label}@${width}: ${card.title} ${text(card.headline)}`);

/** What a card of the pane holds at `width`: its headline, no row too wide, and each button whole. */
function assertFits(card, width, label) {
  assertHead(card, width, label);
  for (const row of card.rows) assert.ok(cellWidth(text(row)) <= width, `${label}@${width}: ${text(row)}`);
  // One in the row's middle would be pushed out of sight by a longer name: each stands at its row's end, Copied in its own words.
  for (const row of card.rows.filter(cells => cells.some(run => run.button))) {
    for (const one of row.filter(run => run.button)) assert.ok(isPlain(one) || (one.button === 'Copy' && one.text === 'Copied'), `${label}@${width}: ${text(row)}`);
    if (card.key === 'repo') assert.deepEqual([row.at(-1).button === undefined, cellWidth(text(row))], [false, width], `${label}@${width}: ${text(row)}`);
  }
}

const THERE = `${ROOT}/.claude/worktrees/2026-12-20-1946-a-much-longer-name-for-the-importer-rework`;
const removing = (step, ...others) => ({ removals: [{ piece: THERE.slice(THERE.lastIndexOf('/') + 1), branch: 'dforge/a-branch', step }, ...others] });
/** Repo with what takes most room: a long branch and folder, both buttons and why neither worked, a read that failed; each step of a Remove. */
const REPOS = [
  ['in a worktree', repoFrom(SESSION_REPO, detect({ root: THERE, branch: 'dforge/2026-12-20-1946-a-much-longer-name-for-the-importer-rework' }), { changes: changes({ conflict: 12, modified: 128, added: 44, deleted: 7, untracked: 4096 }), unpublished: 0 }, trackFrom('origin/x\tahead 1200, behind 1043\n'), fetched(NOW - 30 * DAY)), { failed: true, worktree: { piece: '2026-12-20-1946-a-much-longer-name-for-the-importer-rework', refusal: '/cd was refused: the folder is not trusted.' }, copied: { path: THERE, refusal: 'Not copied: no clipboard here.' } }],
  ['copied', repoFrom(SESSION_REPO, detect({ root: THERE, branch: null }), { changes: [], unpublished: 12_000 }), { copied: { path: THERE, refusal: null } }],
  ['a worktree to remove', repoFrom(SESSION_REPO, detect(), { changes: [], unpublished: 0 }), removing({ kind: 'listed' })],
  ['what goes with it', repoFrom(SESSION_REPO, detect(), { changes: [], unpublished: 0 }), removing({ kind: 'seen', seen: { status: [{ path: 'src/a/very/deep/folder/of/generated/things/index.js', state: 'untracked' }], ignored: [], sessions: ['5f3a9c1e'], branch: 'dforge/a-branch', isUnseen: true }, changed: '1 more untracked file, x.' })],
  ['held', repoFrom(SESSION_REPO, detect(), { changes: [], unpublished: 0 }), removing({ kind: 'held', session: null }, { piece: 'kept', branch: 'dforge/kept', step: { kind: 'kept', why: 'the default branch is not known here' } })],
];

test('at every width from 36 to 100, with each set of icons, a card has its headline beside its title, no row too wide and no button cut (plan 2026-12-23-0010-cockpit-layout, D2)', () => {
  const longest = accountFrom({ oauthAccount: { emailAddress: LONG_EMAIL, planDisplayName: 'Claude Enterprise' } }, '', HOME);
  const spent = [{ kind: 'spend_limit', percent: 100, resetsAt: null }, ...LIMITS_2];
  for (const ic of SETS.map(set => iconsOf(set))) {
    for (let width = 36 - 4; width <= 100 - 4; width += 1) {
      for (const isStale of [false, true]) {
        const card = account(width, { account: { ...longest, isStale }, limits: spent }, ic);
        assertFits(card, width, `Account${isStale ? ', stale' : ''}`);
        assert.ok(cellWidth(card.title) >= 10, `${card.title}@${width}`);
      }
      assertFits(account(width, { account: accountFrom(null, 'D:/a/very/deep/folder/for/the/profile/of/an/api/key/.claude-api', HOME), limits: spent }, ic), width, 'Account with no login');
      const old = { context: { tokens: 1_990_000, window: 2 * M, compactAt: null, isStale: true }, effective: 90, ...hit(100) };
      for (const [what, hand] of [['nothing to do', null], ['on no plan', { words: due(null), hasButton: true }], ['due', { words: due(D1, { isFar: true }), hasButton: true }], ['writing', { words: due(null), isWriting: true, hasButton: false }], ['lacks', { words: due(null), lacks: 'the right commit, plugins/dforge/hooks/cockpit/register.test.tsx, the plan, +2 more', hasButton: true }]]) {
        const card = context(0, width, { ...old, hand }, ic);
        assertFits(card, width, `Context, ${what}`);
        assert.equal(card.rows.flat().filter(one => one.button).length, hand?.hasButton ? 1 : 0, `Context, ${what}@${width}`);
      }
      const work = [...FIVE, ['review', 5, 'workflow'], ['the CI run', 5, 'monitor']];
      assertFits(agents(MANY, width, ic, { isAlone: true, kept: 3 }), width, 'Agents alone');
      assertFits(shells(work, width, { watching: `${WATCHED}, ${WATCHED}, ${WATCHED}`, kept: 3 }, ic), width, 'Shells');
      assertFits(shells([], width, { watching: WATCHED }, ic), width, 'Shells that watches');
      for (const [what, reading, over] of REPOS) assertFits(repo(width, reading, over, ic), width, `Repo, ${what}`);
      // Folded, the name gives way, never since when nor how many more.
      for (const folded of [agents(MANY, width, ic, { isAlone: true, isCollapsed: true }), shells(work, width, { isCollapsed: true }, ic)]) {
        const [head, label] = [text(folded.headline), `${folded.title}, folded@${width}`];
        assert.ok(cellWidth(`▸ ${folded.icon} ${folded.title}  ${head}`) <= width, `${label}: ${head}`);
        assert.match(head, folded.key === 'shells' ? /^Bring.* · 1h12m \+6$/ : /^Compare.* · 1h12m \+8$/, label);
      }
    }
  }
});

test('two blanks at least stand between the title and the headline of Plans and of Repo too, at every width from 36 to 100: the last words go first, never the one that says what is wrong', () => {
  const [ALL_BUILT, APART] = [D4.replace(/(### Phase \d+: [^\n(]+)(?: \(done\))?(?=\n)/g, '$1 (done)'), builtOn('dforge/x', '.claude/worktrees/2026-12-17-1905-x')];
  const stopped = running({ state: 'stopped', kind: 'cut' });
  const report = { report: FAILED_GATE, reportPath: VERIFY_PATH };
  const heads = {
    'phases built': [width => plans(D1, width), /^1 of 4|^2 of 4/],
    'every phase built': [width => plans(ALL_BUILT, width), /^11 of 11$/],
    'not approved': [width => plans(D5, width), /not approved/],
    'on another branch': [width => plans(builtOn('feat/csv'), width, { stands: 'elsewhere' }), /^other branch$/],
    'in a worktree': [width => plans(APART, width, { stands: 'elsewhere' }), /^in a worktree$/],
    'its pull request': [width => plans(APART, width, { stands: 'elsewhere', land: { kind: 'pull request' } }), /^pull request$/],
    'its worktree gone': [width => plans(APART, width, { stands: 'gone' }), /^worktree gone$/],
    'not landed': [width => plans(D3a, width, { ...report, landing: { state: 'not landed', why: 'x' } }), /^not landed$/],
    'a report': [width => plans(D3a, width, report), /^4 of 6 asks$/],
    'a stale note': [width => plans(ALL_BUILT, width, { isNoteStale: true }), /^stale/],
    unread: [width => plans(D1, width, { error: 'unreadable', last: parsePlan(D1) }), /^stale/],
    'a stopped run': [width => plans(D1, width, { run: stopped, isCollapsed: true }), /^🔔 (stopped, )?needs you$/],
    'the handoffs': [width => list(width, { page: 1 }), /^6-7 of 7 handoffs$/],
    'the deferred items': [width => deferredList(width), /^3 deferred$/],
    'the designs': [width => designsCard({ designs: DESIGNS_5, page: 0, now: NOW }, width), /^5 to plan$/],
    'no plan': [width => noPlansCard({ oldPlans: 0 }, width), /^none$/],
    Repo: [width => repo(width), /dirty/],
    'Repo, stale': [width => repo(width, DIRTY, { failed: true }), /^stale/],
    'Repo, clean': [width => repo(width, CLEAN), /clean/],
  };
  for (const [what, [make, says]] of Object.entries(heads)) {
    for (let width = 36 - 4; width <= 100 - 4; width += 1) {
      const card = make(width);
      assertHead(card, width, what);
      assert.match(text(card.headline), says, `${what}@${width}`);
    }
  }
});

test('wrapParts lays as many parts on a row as fit, two spaces between, and cuts none', () => {
  const [a, b, c] = ['one two', 'three', 'four'].map(word => [{ text: word }]);
  const rows = width => wrapParts([a, b, c], width).map(text);
  assert.deepEqual(rows(40), ['one two  three  four']);
  assert.deepEqual(rows(14), ['one two  three', 'four']);
  assert.deepEqual(rows(13), ['one two', 'three  four']);
  assert.deepEqual(rows(5), ['one two', 'three', 'four']);
});

const recordsOf = pictures => Object.values(pictures).flatMap(byWidth => Object.values(byWidth).flat());
const cellsOf = one => [one.head ?? [], ...(one.rows ?? [])].flat().flatMap(cell => (Array.isArray(cell) ? [cell] : [[cell.button, ''], ...(cell.runs ?? [])]));
const RECORDS = recordsOf(LAYOUT);

test('every sign of every state is a mark in Cascadia Mono, Windows Terminal\'s default font, or an icon of the table', () => {
  // The marks beyond ASCII that the pane may draw, each looked up in CascadiaMono.ttf.
  const marks = new Set([...'●○◦◉◎◆◇◈▲■▪▤█⬢◔◑◕◷⌂λΣ≡×✓→↑↓▸▾◂❯▰▱┃┊─│╭╮╰╯·…’−—•▶⇡◌']);
  const icons = new Set(SETS.flatMap(set => Object.keys(ICONS).map(iconsOf(set))));
  const drawnText = RECORDS.flatMap(one => [one.icon ?? '', one.place ?? '', one.title ?? '', ...cellsOf(one).map(([cell]) => cell)]).join('');
  const signs = new Set(drawnText.match(/[^\x20-\x7e]/gu));
  assert.deepEqual([...signs].filter(sign => !marks.has(sign) && !icons.has(sign)), []);
  for (const mark of marks) assert.equal(cellWidth(mark), 1, mark);
  for (const name of Object.keys(ICONS)) assert.ok(/[!-~]/.test(iconsOf('plain')(name)) || marks.has(iconsOf('plain')(name)), `${name}: its plain shape is one of the font's`);
});

test('an icon is one sign: two cells as a picture, one in the other sets, and the pictures of a set have its icons (plan 2026-12-23-0010-cockpit-layout, D1)', () => {
  assert.equal(Object.keys(ICONS).length, 23);
  const cells = { picture: 2, nerd: 1, plain: 1 };
  for (const set of SETS) {
    for (const name of Object.keys(ICONS)) {
      const sign = iconsOf(set)(name);
      assert.deepEqual([[...sign].length, cellWidth(sign)], [1, cells[set]], `${name}, ${set}`);
      if (set === 'nerd') assert.match(sign, /[\uf000-\uf2e0]/, `${name}: a place of the Nerd Font's`);
    }
    const drawnCards = Object.entries(LAYOUT).filter(([state]) => state.endsWith(` ${set}`) || (set === 'picture' && !state.includes(' '))).flatMap(([, byWidth]) => Object.values(byWidth).flat()).filter(one => one.kind === 'card');
    assert.ok(drawnCards.length > 0, set);
    for (const one of drawnCards) assert.equal(one.icon, iconsOf(set)(one.key), `${one.key}, ${set}`);
  }
  assert.equal(iconsOf()('plans'), '📋', 'the picture when no set is named');
});

test('every colour the cards name is in both palettes, as a hex colour, and none that no picture names', () => {
  for (const palette of [PALETTES.dark, PALETTES.light]) for (const color of Object.values(palette)) assert.match(color, /^#[0-9a-f]{6}$/);
  // The light one holds the accounts' colours besides.
  assert.deepEqual(Object.keys(PALETTES.dark), Object.keys(PALETTES.light).filter(name => !name.startsWith('#')));
  const named = new Set(RECORDS.flatMap(one => [one.color, ...cellsOf(one).flatMap(([, look]) => look.split(' '))]));
  for (const name of named) if (name && !/^(d|bold|#.*|on:.*)$/.test(name)) assert.ok(name in PALETTES.dark, name);
  const drawn = new Set(JSON.stringify(LAYOUT).match(/[a-z]+(?:-[a-z0-9]+)?/g));
  assert.deepEqual(Object.keys(PALETTES.dark).filter(name => !drawn.has(name)), [], 'nothing draws these');
  assert.equal(paletteFor('light-daltonized'), PALETTES.light);
  for (const theme of ['dark', 'auto', null]) assert.equal(paletteFor(theme), PALETTES.dark);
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
  assert.doesNotMatch(text(plans(D1, 52, { run: running({ state: 'stopped', kind: 'session', reason: `no${evil}` }), choices: [{ n: 1, name: `a${evil}` }], report: FAILED_GATE, reportPath: VERIFY_PATH })), bad);
  assert.doesNotMatch(text({ headline: [], rows: askRows({ ...GO_ON, title: `t${evil}`, branch: `b${evil}`, choices: [{ n: 1, name: `a${evil}` }] }, 56) }), bad);
  assert.doesNotMatch(text(accountCard({ account: who, engine: ENGINE, remote: true, limits: [], hasReply: true, now: NOW, showLimits: true }, 52)), bad);
  const branch = repoFrom(SESSION_REPO, detect({ branch: `main${evil}`, root: `D:/a${evil}/b` }), { changes: [], unpublished: 0 });
  const seen = { status: [{ path: `x${evil}`, state: 'untracked' }], ignored: [], sessions: [], branch: `dforge/x${evil}` };
  for (const width of [52, 20]) {
    const steps = [{ kind: 'listed' }, { kind: 'seen', seen, changed: `x${evil}` }, { kind: 'failed', words: `x${evil}` }, { kind: 'kept', why: `x${evil}` }];
    const removals = steps.map(step => ({ piece: `piece${evil}`, branch: `dforge/x${evil}`, step }));
    const card = repo(width, branch, { worktree: { piece: `piece${evil}`, refusal: `x${evil}` }, copied: { path: `D:/a${evil}/b`, refusal: `x${evil}` }, removals, strays: { base: `m${evil}`, isHere: true, isFetched: true, branches: [{ branch: `dforge/x${evil}`, hasWorktree: false }] } });
    assert.doesNotMatch(`${card.title}${text(card)}`, bad);
    // An escape sequence goes whole, also where its name is cut or wrapped.
    assert.doesNotMatch(text(card), /\[2J/, `${width}`);
  }
});

const light = hex => {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(one => (one <= 0.03928 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

test("D6: the pane's own chip can be read, dark and light", () => {
  for (const palette of [PALETTES.dark, PALETTES.light]) assert.ok(contrast(palette.ink, palette.magenta) >= 4.5);
});

test("an account's own colour can be read as a word on a light ground, and stays as it is on a dark one", () => {
  const colors = new Set(Array.from({ length: 99 }, (_, n) => accountColor(`~/.claude-${n}`)));
  assert.equal(colors.size, 8);
  for (const color of colors) {
    const ratio = contrast(paint(PALETTES.light, color), '#ffffff');
    assert.ok(ratio >= 4.5, `${color}: ${ratio}`);
    assert.equal(paint(PALETTES.dark, color), color);
  }
});

test('the handoff prompt stands alone on its line, whole, under a dim line that says what to do first', () => {
  const prompt = 'Continue from docs/dforge/plans/2026-12-16-export.handoff.md: phase 3, write the CSV test.';
  assert.deepEqual(promptRows(prompt), [{ text: 'Next session: /clear, then', dim: true }, { text: prompt, color: 'suggestion' }]);
  // Where the cockpit can do it, its one line comes first (plan 2026-12-20-1505-resume-button).
  assert.deepEqual(promptRows(prompt, true), [{ text: RESUME_LINE, dim: true }, { text: 'Or by hand: /clear, then', dim: true }, { text: prompt, color: 'suggestion' }]);
  assert.deepEqual(resumeRows(), [{ text: 'Go on: Resume in the cockpit, or /dforge:cockpit resume', dim: true }]);
});

test('stopRows: why the run stopped, dim, then the way on in the suggestion color; the way alone where there is no why (plan 2026-12-18-2202-cockpit-run-stops, D1)', () => {
  const way = 'Go on: /dforge:cockpit run, or press a in the cockpit · Dismiss: d';
  assert.deepEqual(stopRows('Auto run stopped: two sessions in a row finished no phase.', way), [
    { text: 'Auto run stopped: two sessions in a row finished no phase.', dim: true },
    { text: way, color: 'suggestion' },
  ]);
  assert.deepEqual(stopRows('', way), [{ text: way, color: 'suggestion' }]);
  assert.deepEqual(stopRows('', 'Auto run stopped by you. Go on: /dforge:cockpit run'), [{ text: 'Auto run stopped by you. Go on: /dforge:cockpit run', color: 'suggestion' }]);
});

// ---- Part B: a plan in a worktree, its landing and its removal (plan 2026-12-21-2012-worktrees) ----

const wtPlans = (width, over = {}) => plansCard({ plan: parsePlan(WT_TEXT), path: WT_PATH, note: null, error: null, last: null, stands: 'elsewhere', now: local(13, 0), ...over }, width);
const bgRun = (record, width) => wtPlans(width, { worktree: { kind: 'run', record: { sessions: [{}, {}], planned: 3, ...record }, id: BG, now: local(13, 0) } });

test('WT1-WT1i: a plan a background session builds, seen from the main checkout', () => {
  assertState('WT1', width => ({ cards: [bgRun({ state: 'running' }, width)] }));
  assertState('WT1b', width => ({ cards: [bgRun({ state: 'waiting', waitingFor: 'permission prompt' }, width)] }));
  assertState('WT1f', width => ({ cards: [bgRun({ state: 'stopped', kind: 'session', reason: 'a request failed twice' }, width)] }));
  assertState('WT1c', width => ({ cards: [bgRun({ state: 'stopped', kind: 'limit', limit: 'five_hour', auto: true, resetsAt: local(14, 0) }, width)] }));
  assertState('WT1d', width => ({ cards: [wtPlans(width, { worktree: { kind: 'session', id: BG } })] }));
  assertState('WT1e', width => ({ cards: [wtPlans(width, { worktree: { kind: 'none' } })] }));
  assertState('WT1g', width => ({ cards: [wtPlans(width, { worktree: { kind: 'unlisted' } })] }));
  assertState('WT1h', width => ({ cards: [wtPlans(width, { worktree: { kind: 'starting' } })] }));
  assertState('WT1i', width => ({ cards: [wtPlans(width, { worktree: { kind: 'none', said: 'Background session not started: error: not logged in.' } })] }));
});

test('WT2b-WT2f: the same seen from the main checkout: its report, refusals, a pull request open', () => {
  assertState('WT2b', width => ({ cards: [wtPlans(width, { worktree: CHECKED, land: { kind: 'land' } })] }));
  const refused = refusal => width => ({ cards: [wtPlans(width, { worktree: CHECKED, land: { kind: 'land', refusal } })] });
  assertState('WT2c', refused('session 7c1d0e2a is landing a plan in this checkout, since 14:02. Press again to land all the same.'));
  assertState('WT2d', refused('the main checkout has 2 uncommitted changes: src/a.mjs, README.md.'));
  assertState('WT2f', width => ({ cards: [wtPlans(width, { worktree: CHECKED, land: { kind: 'pull request' } })] }));
});

const IN_WT = repoFrom(SESSION_REPO, detect({ root: `${ROOT}/.claude/worktrees/${WP}`, branch: `dforge/${WP}` }), { changes: [], unpublished: 0 }, trackFrom(`origin/dforge/${WP}\tahead 4\n`), null);
const LONG_WP = '2026-12-20-1946-a-much-longer-name-for-the-importer-rework';

test('Repo at every width: a worktree beside its Leave, and the changes beside the age of the fetch, are whole or have a row of their own; a name longer than a row keeps its end', () => {
  const some = repoFrom(SESSION_REPO, detect({ branch: 'main' }), { changes: changes({ modified: 12, deleted: 3 }), unpublished: 0 }, trackFrom(BEHIND_2), fetched(NOW - 2 * H));
  for (let width = 32; width <= 96; width += 1) {
    for (let length = 10; length <= 60; length += 1) {
      const piece = `2026-${'x'.repeat(length - 9)}-end`;
      const rows = repo(width, some, { worktree: { piece } }).rows.map(text);
      const at = rows.findIndex(row => row.startsWith('🌳 worktree'));
      const isBeside = cellWidth(`🌳 worktree ${piece} [ Leave ]`) <= width;
      assert.equal(rows[at].includes(piece), isBeside, `${width}`);
      if (!isBeside) assert.match(rows[at + 1], length <= width - 3 ? new RegExp(`^ {3}${piece}$`) : /^ {3}….*-end$/, `${width}`);
      const last = rows.slice(-2).join(' ');
      assert.match(last, /● 12 modified {2}−3 deleted .*fetched 2h ago$/, `${width}`);
    }
  }
});

test('WT3-WT3c: Repo in a linked worktree, with Leave and its refusals', () => {
  const inWt = (refusal, width, ic) => repo(width, IN_WT, { worktree: { piece: WP, refusal } }, ic);
  inEverySet('WT3', (width, ic) => ({ cards: [inWt(null, width, ic)] }));
  assertState('WT3b', width => ({ cards: [inWt('a turn is running.', width)] }));
  assertState('WT3c', width => ({ cards: [inWt('/cd was refused: the folder is not trusted.', width)] }));
});

const SEEN = {
  status: Object.entries({ 'notes.txt': 2048, 'tmp/run.log': 14 * 1024, 'a.txt': 120, 'b.txt': 0 }).map(([path, bytes]) => ({ path, state: 'untracked', bytes })),
  missing: ['verify.md', 'evidence/export.png'],
  ignored: [{ name: '.env', bytes: 1024, isOver: false }, { name: 'artifacts/', bytes: 1.2 * 1024 ** 3, isOver: false }],
  made: [{ name: 'dist/', bytes: 15 * 1024 ** 2, isOver: false }, { name: 'node_modules/', bytes: 330 * 1024 ** 2, isOver: true }],
  sessions: [BG],
  branch: `dforge/${WP}`,
};
const NO_MAIN = staysWords({ base: 'main', hasRemote: true, isAsked: true });

test('WT4m: the branches of dforge that are in no default branch stand under the landed worktrees, by the words git was asked (plan 2026-12-22-2352-removing-pressing-showing, D7, E3.178, E3.177)', () => {
  const branches = [`dforge/${LONG_WP}`, 'dforge/2026-12-19-1336-parallel-bg-sessions', 'dforge/2026-12-18-0800-prices', 'dforge/2026-12-02-0900-bag', 'dforge/2026-12-01-1415-dates', 'dforge/2026-11-30-1000-first'].map((branch, index) => ({ branch, hasWorktree: index === 1 }));
  const removals = [{ piece: WP, branch: `dforge/${WP}`, step: { kind: 'listed' } }];
  const main = (over, width) => repo(width, CLEAN, over);
  assertState('WT4m', width => ({
    cards: [main({ removals, strays: { base: 'main', isHere: true, isFetched: true, branches } }, width), main({ strays: { base: 'main', isHere: true, isFetched: false, branches: [{ branch: 'dforge/2026-12-02-0900-bag', hasWorktree: true }] } }, width)],
  }));
  const words = (over, width = 52) => main({ strays: { base: 'trunk', isHere: true, isFetched: true, branches: branches.slice(2, 3), ...over } }, width).rows.slice(-2).map(text);
  assert.deepEqual(words({}), ['🌿 not in trunk or origin/trunk:', '  dforge/2026-12-18-0800-prices']);
  assert.deepEqual(words({ isHere: false }), ['🌿 not in origin/trunk:', '  dforge/2026-12-18-0800-prices'], 'no such branch here');
  assert.deepEqual(main({ strays: null }, 52).rows.length, main({}, 52).rows.length, 'none');
});

test('WT4-WT4l: Repo in the main checkout, landed worktrees and their removal', () => {
  const main = (removals, width, ic) => repo(width, CLEAN, { removals }, ic);
  const one = step => (width, ic) => ({ cards: [main([{ piece: WP, branch: `dforge/${WP}`, step }], width, ic)] });
  assertState('WT4', width => ({ cards: [main([WP, LONG_WP, '2026-12-19-1336-parallel-bg-sessions'].map(piece => ({ piece, branch: `dforge/${piece}`, step: { kind: 'listed' } })), width)] }));
  inEverySet('WT4b', one({ kind: 'seen', seen: SEEN, changed: null }));
  assertState('WT4u', one({ kind: 'seen', seen: { ...SEEN, isUnseen: true }, changed: null }));
  assertState('WT4c', one({ kind: 'seen', seen: { status: [], ignored: [], sessions: [], branch: `dforge/${WP}` }, changed: null }));
  const five = { status: [...SEEN.status, { path: 'out.csv', state: 'untracked', bytes: 3072 }], ignored: [], sessions: [], branch: `dforge/${WP}` };
  assertState('WT4d', one({ kind: 'seen', seen: five, changed: '1 more untracked file, out.csv.' }));
  assertState('WT4e', one({ kind: 'held', session: '1a2b3c4d' }));
  assertState('WT4f', one({ kind: 'held', session: null }));
  assertState('WT4g', one({ kind: 'reading' }));
  assertState('WT4gr', one({ kind: 'removing', size: 1.2 * 1024 ** 3 }));
  assertState('WT4h', one({ kind: 'failed', words: "git worktree remove: fatal: '…/2026-12-21-0930-export-csv' is a main working tree" }));
  assertState('WT4i', one({ kind: 'kept', why: NO_MAIN }));
  const empty = { status: [], ignored: [], sessions: [], branch: `dforge/${WP}` };
  const built = [{ name: '.env', bytes: 90, isOver: false }, { name: 'local.db', bytes: 4.8 * 1024 ** 2, isOver: false }, { name: 'src/a.o', bytes: 2048, isOver: false }];
  assertState('WT4j', one({ kind: 'seen', seen: { ...empty, ignored: built, more: [{ folder: 'src/', count: 1985 }, { folder: 'lib/', count: 12 }], sessions: null, stays: NO_MAIN }, changed: null }));
  assertState('WT4k', one({ kind: 'seen', seen: { ...empty, stays: staysWords({ base: 'main', hasRemote: false, isAsked: true }) }, changed: null }));
  assertState('WT4l', one({ kind: 'failed', words: `fatal: working trees containing submodules cannot be moved or removed. By hand: git worktree remove --force .claude/worktrees/${WP}` }));
});

test('WT4: while one worktree is looked at or removed the buttons of the others are words, for a press on them does nothing; else each names its worktree (plan 2026-12-22-2352-removing-pressing-showing, D3)', () => {
  const [listed, kept, active] = [WP, LONG_WP, '2026-12-19-1336-parallel-bg-sessions'];
  const row = (piece, step) => ({ piece, branch: `dforge/${piece}`, step });
  const runs = (step, width) => repo(width, CLEAN, { removals: [row(listed, { kind: 'listed' }), row(kept, { kind: 'kept', why: NO_MAIN }), row(active, step)] }).rows.flat();
  const buttons = (step, width) => runs(step, width).filter(one => one.button).map(one => [one.button, one.at]);
  for (const [, width] of SIZES) {
    assert.deepEqual(buttons({ kind: 'held', session: null }, width), [['Copy', undefined], ['Remove', listed], ['OK', kept], ['Retry', undefined], ['Keep it', undefined]]);
    for (const step of [{ kind: 'reading' }, { kind: 'removing' }]) {
      assert.deepEqual(buttons(step, width), [['Copy', undefined]]);
      assert.deepEqual(runs(step, width).filter(one => ['Remove', 'OK'].includes(one.text)).map(one => one.dim), [true, true]);
    }
  }
});

test("Escape answers Remove's question as Keep it does, where Repo shows one; a row, a look, a removal at work and a branch that stayed ask nothing (plan 2026-12-23-0010-cockpit-layout, RM-6, D13)", () => {
  const row = (piece, kind) => ({ piece, branch: `dforge/${piece}`, step: { kind } });
  const kept = (steps, over = {}) => escapeKeeps({ hidden: [], collapsed: [], removals: steps.map((kind, index) => row(`p${index}`, kind)), ...over });
  assert.deepEqual(['seen', 'held', 'failed'].map(kind => kept(['kept', 'listed', kind, 'listed'])), ['p2', 'p2', 'p2']);
  assert.deepEqual([[], ['listed'], ['reading'], ['removing'], ['kept', 'listed']].map(steps => kept(steps)), [null, null, null, null, null]);
  assert.equal(kept(['seen'], { collapsed: ['repo'] }), null, 'folded: nobody sees it');
  assert.equal(kept(['seen'], { hidden: ['repo'] }), null);
  assert.equal(kept(['seen'], { collapsed: ['plans'], hidden: ['agents'] }), 'p0');
});

test('Remove at every width: a size stays with its unit, the branch that goes is whole, and the command that deletes one that stayed is one row wherever it fits (plan 2026-12-23-0010-cockpit-layout, RM-8, RM-9)', () => {
  const branch = `dforge/${LONG_WP}`;
  const sizes = [90, 1.5 * 1024 ** 2, 2048, 1.2 * 1024 ** 3, 3 * 1024 ** 4].map((bytes, index) => ({ name: `log.${index}`, bytes, isOver: false }));
  const [short, command] = [`dforge/${WP}`, `git branch -D dforge/${WP}`];
  const rowsOf = (width, step, name) => repo(width, CLEAN, { removals: [{ piece: WP, branch: name, step }] }).rows.map(text);
  for (let width = 36 - 4; width <= 100 - 4; width += 1) {
    const list = rowsOf(width, { kind: 'seen', seen: { status: [], ignored: sizes, made: [{ name: 'dist 2/', bytes: 345 * 1024 ** 2, isOver: true }], sessions: [], branch }, changed: null }, branch);
    list.forEach((row, index) => assert.doesNotMatch(`${row}\n${list[index + 1]}`, /\d\n +[KMGT]?B\b/, `${width}`));
    assert.ok(list.map(row => row.trim()).join('').includes(branch.replace(/ /g, '')), `${width}: ${list.join('\n')}`);
    const kept = rowsOf(width, { kind: 'kept', why: NO_MAIN }, short);
    assert.equal(kept.includes(`  ${command}`), cellWidth(command) + 2 <= width, `${width}: ${kept.join('\n')}`);
    assert.equal(kept.some(row => row.endsWith(short)), cellWidth(short) + 2 <= width, `${width}: the branch in one piece`);
  }
});

// ---- Runs to the end (plan 2026-12-22-0422-runs-to-the-end): its UI section's DF1-DF12 ----

const dfPlans = (width, over = {}, text = DF_TEXT) => plansCard({ plan: parsePlan(text), path: DF_PATH, note: null, error: null, last: null, now: NOW, ...over }, width);
const cardText = card => card.rows.map(text).join('\n');
// The plan on show, its run finished and its report written.
const dfHere = (width, over) => dfPlans(width, { run: DONE_4, report: DF_CLEAN, reportPath: placeOf(DF_PATH).report, ...over });
const none = (width, over) => noPlansCard({ oldPlans: 0, ...over }, width);

test('DF1: a landed plan has a row of its own, alone or under the next plan', () => {
  assertState('DF1', width => ({ cards: [none(width, { landings: [landedRow()] })] }));
  assertState('DF1b', width => ({ cards: [none(width, { landings: [landedRow({ items: 1 })], deferred: { items: 1, plans: 1 } })] }));
  assert.match(cardText(none(52, { landings: [landedRow({ landing: { state: 'landed', by: 'pull request', into: 'main' } })] })), /✅ Export CSV · pull request merged/);
});

test('while the run still works, with its report written, nothing says that it finished and nothing offers to land it', () => {
  const over = { run: running(), report: DF_GAP, landing: NOT_DONE, land: LAND, deferred: { own: 2, items: 2, plans: 1 } };
  const said = cardText(dfHere(52, over));
  assert.doesNotMatch(said, /finished|branch kept|Land it|\[ Merge \]/);
  assert.match(said, /auto run 2 of 3/);
  assert.match(said, /5\/6 ▰/);
  assert.match(said, /2 deferred items in 1 plan/);
  assert.doesNotMatch(cardText(dfHere(52, { run: running(), land: LAND })), /Land it/);
});

test('a landing of the plan on show at every width from 36 to 100: its reason stands once and whole, its own buttons are the same ones and are never cut, and a card has one button for the list (plan 2026-12-23-0010-cockpit-layout, D4, RM-22)', () => {
  const [LAND_IT, MERGED] = [['Merge', 'Pull request'], ['It is merged']];
  const own = { DF2: ['Deferred', ...LAND_IT], DF2b: LAND_IT, DF3: ['Stop'], DF3b: ['Stop'], DF3c: ['Stop'], DF4: ['Stop'], DF5: MERGED, DF5b: [], DF5c: MERGED, DF6: LAND_IT, DF6b: LAND_IT, DF6c: LAND_IT, DF6d: [], DF7: [], M4: ['Deferred', ...LAND_IT] };
  for (const [key, buttons] of Object.entries(own)) {
    for (let width = 36 - 4; width <= 100 - 4; width += 1) {
      const { rows } = plansCard(PLANS[key], width);
      assert.deepEqual(rows.flat().filter(one => one.button).map(one => one.text), buttons.map(label => `[ ${label} ]`), `${key}@${width}`);
      assert.ok(rows.every(row => cellWidth(text(row)) <= width), `${key}@${width}: a row too wide`);
      const why = PLANS[key].landing?.why;
      if (why !== undefined) assert.equal(rows.map(row => text(row).trim()).join(' ').split(why).length, 2, `${key}@${width}: ${why}`);
    }
  }
  assert.match(cardText(dfHere(52, { landing: { state: 'landing', by: 'pull request', into: 'main' } })), /🔀 landing +\[ Stop \]\n {3}pull request to main/);
});

test("a worktree plan seen from the main checkout: its landing is how it stands, above its folder, with Land it once, and its report's counts last", () => {
  const card = wtPlans(52, { worktree: CHECKED, land: LAND, landing: { state: 'not landed', why: 'main has moved' } });
  assert.deepEqual(card.rows.map(text).map(row => row.trim().replace(/ {2,}/g, ' ')), [
    'Export orders to CSV',
    '🔔 not landed',
    'main has moved',
    `🌳 worktree ${WP}`,
    'Land it [ Merge ] [ Pull request ]',
    '─'.repeat(52),
    `6/6 ${'▰'.repeat(41)} 100%`,
    '🚦 gates ● ● ● ● 4 of 4 pass',
  ]);
  // Of a report there only the counts are known: what did not pass and is not left to CI has failed.
  const gaps = { kind: 'report', summary: { done: 4, total: 6, gatesPass: 1, gatesOnCi: 1, gatesTotal: 3, finished: false } };
  const open = wtPlans(52, { worktree: gaps, land: LAND });
  assert.deepEqual([headOf(open), text(open.rows.at(-1))], ['4 of 6 asks', '🚦 gates ● × ○  1 of 3 pass, 1 on CI']);
});

const headOf = card => card.headline.map(one => one.text).join('');

test('a card that is folded still warns of a branch that is not landed, and green stands over none (G3.84)', () => {
  const NOT = { state: 'not landed', why: 'main has a conflict in src/export.ts' };
  for (const landing of [NOT, { state: 'open', why: 'the gate "Unit" failed' }, { state: 'kept', why: 'no review on record' }]) {
    for (const isCollapsed of [false, true]) {
      const card = dfHere(52, { landing, isCollapsed });
      assert.equal(headOf(card), isCollapsed ? `🔔 ${landing.state === 'not landed' ? 'not landed' : 'branch kept'}` : 'not landed', `${landing.state} ${isCollapsed}`);
      assert.ok(card.headline.every(one => one.color === 'yellow'), landing.state);
    }
  }
  // An ask that is not done has its yellow count already, and what lands or has landed is no warning.
  assert.equal(headOf(dfHere(52, { report: DF_GAP, landing: NOT_DONE })), '5 of 6 asks');
  for (const landing of [null, { state: 'landing', by: 'merge', into: 'main' }, { state: 'waiting', why: 'x' }]) assert.equal(headOf(dfHere(52, { landing })), '6 of 6 asks', JSON.stringify(landing));
  // So does a plan that a worktree built, from the main checkout; and a run at work leads its folded card as before.
  for (const [landing, says] of [[NOT, 'not landed'], [{ state: 'kept', why: 'no review on record' }, 'not landed'], [{ state: 'open', why: 'x' }, 'not landed'], [{ state: 'waiting', why: 'x' }, '6 of 6 asks'], [null, '6 of 6 asks']]) {
    assert.equal(headOf(wtPlans(52, { worktree: CHECKED, land: LAND, landing })), says, JSON.stringify(landing));
  }
  assert.equal(headOf(wtPlans(52, { worktree: CHECKED, landing: NOT, isCollapsed: true })), '🔔 not landed');
  assert.equal(headOf(wtPlans(52, { worktree: { kind: 'none' }, landing: NOT })), 'not landed', 'with no report to count');
  assert.equal(headOf(wtPlans(52, { worktree: { kind: 'report', summary: { ...CHECKED.summary, done: 4, finished: false } }, landing: NOT_DONE })), '4 of 6 asks');
  assert.equal(headOf(dfHere(52, { run: running(), landing: NOT, isCollapsed: true })), '🚀 auto run 2 of 3');
});

test("the prompt that goes on names a worktree's plan where it was built, and stands for no other plan's row (E3.165)", () => {
  const conflict = { state: 'not landed', why: 'main has a conflict in a.ts', isMendable: true };
  const there = cardText(wtPlans(200, { worktree: CHECKED, land: LAND, landing: conflict }));
  assert.match(there, /🔔 not landed\n {3}Continue \.claude\/worktrees\/[^ ]+\/docs\/dforge\/work\/[^ ]+\/plan\.md: main has a conflict in a\.ts\n🌳/);
  // In the worktree's own cockpit the plan is this checkout's.
  assert.match(cardText(wtPlans(200, { stands: 'here', report: DF_CLEAN, reportPath: placeOf(WT_PATH).report, land: LAND, landing: conflict })), / {3}Continue docs\/dforge\/work\//);
  assert.doesNotMatch(cardText(none(200, { landings: [other('Import', conflict)] })), /Continue/);
});

test('a plan this checkout built keeps Land it while another branch is out (D11)', () => {
  const away = (over = {}) => cardText(dfPlans(52, { report: DF_CLEAN, reportPath: placeOf(DF_PATH).report, stands: 'elsewhere', land: LAND, ...over }, DF_TEXT.replace(/(\*\*Approved:\*\* \S+)/, '$1\n**Branch:** dforge/csv')));
  assert.equal(away().match(/Land it +\[ Merge \] {2}\[ Pull request \]/g)?.length, 1);
  assert.match(away({ landing: NOT_DONE }), /🔔 branch kept\n {3}Continue [^:]+: ask 2\s+is not done\nLand it/);
  assert.match(away({ land: { kind: 'pull request' } }), /Merged on the remote\?/);
  assert.doesNotMatch(away({ land: null }), /Land it/);
});

test('DF8, DF12: a branch kept by its own line; the items of every plan; five landings, those that need the owner first', () => {
  assertState('DF8', width => ({ cards: [none(width, { landings: [landedRow({ landing: { state: 'left' } })] })] }));
  assertState('DF12', width => ({ cards: [none(width, { deferred: { items: 3, plans: 2 } })] }));
  const five = [landedRow(), other('Prices', { state: 'pull request' }), other('Orders', NOT_DONE), landedRow({ landing: { state: 'left' } }), IMPORT];
  assertState('DF12b', width => ({ cards: [none(width, { landings: five, deferred: { items: 3, plans: 2 } })] }));
  const buttons = none(52, { landings: five }).rows.flat().filter(one => one.button !== undefined);
  assert.deepEqual(buttons.map(one => [one.button, one.at]), [
    ['Merge', IMPORT.piece], ['Pull request', IMPORT.piece], ['Dismiss', IMPORT.piece],
    ['Merge', five[2].piece], ['Pull request', five[2].piece], ['Dismiss', five[2].piece],
    ['It is merged', five[1].piece], ['Dismiss', five[1].piece],
  ]);
});

test('DF1-DF12: at most one row of a card opens the list, and a refusal stands under the landing that was pressed', () => {
  const opens = card => card.rows.flat().filter(one => ['Deferred', 'Show'].includes(one.button)).length;
  assert.equal(opens(none(52, { landings: [landedRow({ items: 1 }), other('Import', { state: 'landed', by: 'merge', into: 'main' }, { items: 2 })], deferred: { items: 3, plans: 2 } })), 1);
  assert.equal(opens(dfHere(52, { report: DF_GAP, landing: NOT_DONE, deferred: { own: 2, items: 3, plans: 2 }, landings: [landedRow({ items: 1 })] })), 1);
  assert.equal(opens(none(52, { landings: [landedRow()] })), 0);
  assert.equal(opens(none(52, { deferred: { items: 0, plans: 0 } })), 0);
  assert.match(cardText(none(52, { landings: [{ ...IMPORT, refusal: 'a turn is running.' }] })), /× Not landed: a turn is running\./);
});

test('DF9: a phase left out, and the stop when none can be built', () => {
  // More than seven phases: the window goes to those that wait.
  const names = Array.from({ length: 12 }, (_, i) => `Step ${i + 1}${i < 8 ? ' (done)' : i === 8 ? ' (deferred 1)' : ''}`);
  const many = withItems(parsePlan(phased(titled(D1), names)), [{ ...ITEMS[0], affects: { phases: [10, 11, 12], asks: [] } }]);
  assert.match(cardText(plansCard({ plan: many, path: DF_PATH, note: null, error: null, last: null, now: NOW }, 52)), /📌 9 Step 9 · deferred, item 1/);
  assert.equal(askRows({ ...GO_ON, kind: 'stuck' }, 200)[6].map(one => one.text).join(''), 'The phases left wait for a deferred item. Once it is settled, a fresh session goes on from the note.');
});

test('leftWords: a phase left out for an item is not still to build', () => {
  assert.equal(leftWords(parsePlan(D1.replace(/(### Phase 3: [^\n]+)/, '$1 (deferred 1)'))), 'Phase 4, then Verify · 2 sessions');
  assert.equal(leftWords(parsePlan(D3a.replace(/(### Phase 4: [^\n(]+) \(done\)/, '$1 (deferred 1)'))), 'Verify · 1 session');
});

const item = (n, what, kind) => ({ n, what, kind });
const GROUPS = [
  { piece: DP, title: 'Export CSV', isKept: false, items: [item(1, 'look at the file on a phone', 'your check'), item(2, 'delete the old exports', 'approval')] },
  { piece: '2026-12-21-import', title: 'Import', isKept: true, items: [item(1, 'the store key', 'only yours')] },
];
const deferredList = (width, over = {}) => deferredCard({ groups: GROUPS, page: 0, picks: [], said: null, ...over }, width);

test('DF10, DF11: the Deferred list, its picks, its pages and its messages', () => {
  assertState('DF10', width => ({ cards: [deferredList(width, { picks: [pickKey(DP, 1)] })] }));
  assertState('DF11', width => ({ cards: [deferredList(width, { said: 'Pick an item first.' })] }));
  assertState('DF11b', width => ({ cards: [deferredList(width, { picks: [pickKey('2026-12-21-import', 1)], said: 'Items of a kept branch are planned by themselves.' })] }));
  assertState('DF11c', width => ({ cards: [deferredList(width, { groups: [] })] }));
  const seven = [
    { ...GROUPS[0], items: [GROUPS[0].items[0]] },
    { ...GROUPS[1], items: [...Array.from({ length: 4 }, (_, i) => item(i + 2, `item ${i}`, 'approval')), item(6, "compare the picture of the importer's settings with the mockup on a screen with 200% scaling", 'your check'), item(7, 'the store key', null)] },
  ];
  assertState('DF10b', width => ({ cards: [deferredList(width, { groups: seven, page: 1, picks: [pickKey(DP, 1)] })] }));
  assert.equal(deferredPages(seven), 2);
  assert.equal(deferredPages(GROUPS), 1);
  assert.deepEqual(deferredList(52, { groups: seven, page: 2 }).rows, deferredList(52, { groups: seven, page: 0 }).rows, 'the last page leads to the first');
  const picks = deferredList(52).rows.flat().filter(one => one.button === 'Pick');
  assert.deepEqual(picks.map(one => one.at), [pickKey(DP, 1), pickKey(DP, 2), pickKey('2026-12-21-import', 1)], 'each item is a button of its own');
  const long = 'Rework the importer so that large uploads stream to the queue in batches';
  assert.match(cardText(deferredList(36, { groups: [{ ...GROUPS[1], title: long }] })), /(^|\n)Rewo[^\n]*… · on its kept branch\n/);
});

test('two plans of one title are told apart by their folders, whole, in the Deferred list and among the landings of other plans', () => {
  const twins = ['2026-12-20-1946-cockpit-bugs', '2026-12-22-0422-cockpit-bugs-that-the-owner-met-in-a-narrow-pane'];
  const groups = twins.map(piece => ({ ...GROUPS[0], piece, title: 'Cockpit bugs' }));
  const landings = twins.map(piece => other('Cockpit bugs', NOT_DONE, { piece }));
  for (const width of [52, 36]) for (const card of [deferredList(width, { groups }), none(width, { landings })]) {
    const words = cardText(card).replace(/\s/g, '');
    for (const piece of twins) assert.ok(words.includes(piece), `${piece}@${width}:\n${cardText(card)}`);
  }
  // Beside a plan on show that has the title too, the one row says whose it is.
  const beside = cardText(plans(D1.replace(/^# .*$/m, '# Cockpit bugs'), 52, { landings: landings.slice(0, 1) })).replace(/\s/g, '');
  assert.ok(beside.includes(twins[0]), beside);
});

// ---- Designs without a plan (plan 2026-12-23-0010-cockpit-layout, D5) ----

const aDesign = (path, name, age = 2 * DAY, parts = null) => ({ path, mtimeMs: NOW - age, name, parts });
const NURSERY = aDesign('n', 'Nursery characters');
const PROGRAMME = aDesign('p', 'dforge: the programme from 2026-12-22 on', DAY, { left: ['8 The list and the CI', '9 The layout', '10 The desktop'], all: 10, next: '8' });
const DESIGNS_5 = [NURSERY, PROGRAMME, aDesign('h', 'Hints and modes for the hidden object game'), aDesign('4', 'Four'), aDesign('5', 'Five')];
test('X5, M6: the designs without a plan, three at most each with its Plan', () => {
  const deferred = { own: 0, items: 4, plans: 2 };
  assertState('X5', width => ({ header: header(0, 0, width), cards: [noPlansCard({ oldPlans: 0, designs: DESIGNS_5 }, width)] }));
  assertState('X5b', width => ({ header: header(0, 0, width), cards: [noPlansCard({ oldPlans: 0, designs: [NURSERY], notPlanned: 'Not planned: the input holds text you have not sent.', deferred }, width)] }));
  for (const [outer, width] of SIZES) assertCard(noPlansCard({ oldPlans: 0, designs: [NURSERY], deferred }, width), mockOf('M6', outer).find(one => one.key === 'plans'), `M6@${outer}`);
  assert.deepEqual(buttonsOf(noPlansCard({ oldPlans: 0, designs: DESIGNS_5 }, 52)), [['Plan', 'n'], ['Plan', 'p'], ['Plan', 'h'], ['Show', 'designs']]);
});

test('X17: the list of them, five to a page, and the parts that are left by their names', () => {
  assertState('X17', width => ({ header: header(0, 2, width, true), cards: [designsCard({ designs: [NURSERY, PROGRAMME], page: 0, now: NOW }, width)] }));
  const six = [...DESIGNS_5, aDesign('6', 'Prices by the day', 9 * DAY)];
  assertState('X17b', width => ({ cards: [designsCard({ designs: six, page: 1, now: NOW, said: 'Not planned: its design no longer waits for a plan.' }, width)] }));
  assert.deepEqual(buttonsOf(designsCard({ designs: six, page: 2, now: NOW }, 52)).slice(-2), [['Close list', 'designs'], ['More', 'designs']]);
  const many = { left: Array.from({ length: 12 }, (_, i) => `${i} x`), all: 12, next: '0' };
  assert.match(cardText(designsCard({ designs: [aDesign('m', 'M', DAY, many)], page: 0, now: NOW }, 52)), /12 of 12 parts to plan: 0 x, 1 x, 2 x, 3 x, 4 x, and\s+7 more/);
});

test('the lists at every width from 36 to 100, with names, steps and messages of any length: no button is cut, no row too wide', () => {
  const long = 'Rework the importer so that large uploads stream to the queue in batches '.repeat(3);
  const wild = `\u001b[2J${long}`;
  const parts = { left: [long, long], all: 1000, next: '1' };
  const designs = [aDesign('a', wild, 0, parts), ...DESIGNS_5];
  const notes = [entry('a', wild, 0, wild, { isQuestions: true }), ...LISTED];
  for (let width = 36; width <= 100; width += 1) {
    const cards = [list(width, { notes }), designsCard({ designs, page: 0, now: NOW, said: long }, width), deferredList(width, { groups: [{ ...GROUPS[1], title: wild, items: [item(1, wild, 'your check')] }, { ...GROUPS[0], title: wild, items: Array.from({ length: 9 }, (_, i) => item(i + 1, long, 'approval')) }], picks: [pickKey(DP, 1)], said: long })];
    const rows = [...cards.flatMap(card => card.rows), ...noPlansCard({ oldPlans: 0, designs, notPlanned: long }, width).rows, ...plans(D1, width, { designs }).rows];
    for (const row of rows) {
      assert.ok(cellWidth(text(row)) <= width, `${width}: ${text(row)}`);
      assert.ok(!text(row).includes('\u001b'), `${width}: a control character`);
      for (const one of row) if (one.button !== undefined && one.button !== 'Pick') assert.equal(one.text, `[ ${one.button} ]`, `${width}: ${text(row)}`);
    }
  }
});

test('f is the Deferred list\'s where no button has it: Plans folded, or the handoffs in its place (UX-1)', () => {
  const does = over => deferredKey({ view: 'cards', hidden: [], collapsed: [], isOpen: false, isList: false, items: 2, ...over });
  assert.equal(does({}), false, 'the Deferred button has it');
  assert.equal(does({ isOpen: true }), false, 'Close list has it');
  assert.equal(does({ isList: true }), true);
  assert.equal(does({ collapsed: ['plans'] }), true);
  assert.equal(does({ collapsed: ['plans'], items: 0 }), false);
  assert.equal(does({ collapsed: ['plans'], items: 0, isOpen: true }), true);
  assert.equal(does({ collapsed: ['plans'], hidden: ['plans'] }), false);
  assert.equal(does({ view: 'settings', collapsed: ['plans'] }), false);
});

test('Escape closes the list that stands in the plan\'s place, but not the handoffs that nobody asked for, nor one in a folded card (RM-26)', () => {
  const closes = over => escapeList({ collapsed: [], isPicking: false, isDesigning: false, isHandoffs: false, ...over });
  assert.deepEqual([{}, { isHandoffs: true }, { isDesigning: true }, { isPicking: true, isHandoffs: true }, { isHandoffs: true, collapsed: ['plans'] }].map(closes), [null, 'handoffs', 'designs', 'deferred', null]);
  // No kit raises a key: that the hook asks it is read in the mod.
  assert.match(mod, /key: 'escape' \}, async \(\$, e, next\) => \{\n(?: {4}[^\n]*\n)*? {4}[^\n]*await leaveList\(\$\)/);
});

const mod = fs.readFileSync(fileURLToPath(new URL('../../plugins/dforge/hooks/cockpit/register.tsx', import.meta.url)), 'utf8');

test("what no test kit raises, read in the mod: a letter with Ctrl or Alt stays the prompt's, and a page begins at its first row (plan 2026-12-23-0010-cockpit-layout, D8, D13)", () => {
  const hooks = mod.split("on('ui.key', ").slice(1).filter(one => /key: \[?'\w'/.test(one.split('\n')[0]));
  assert.equal(hooks.length, 5);
  for (const hook of hooks) assert.equal(hook.split('\n')[1].trim(), 'if (e.ctrl || e.meta) return next(e)', hook.split('\n')[0]);
  // The terminal keeps one place for whatever the pane draws, a box of another key too.
  assert.match(mod, /\nasync function showView\([^\n]*\n(?:  [^\n]*\n)*?  await update\(\$, viewAtom, [^\n]*\n  await \$\.ui\.scroll\(\{ in: PANE, to: 'start' \}\)/);
});

test('the mod draws its pane, its card and its row in the transcript, and no other place where a fact would stand twice (G3.82)', () => {
  const hooks = mod.split("on('ui.render', ").slice(1);
  assert.deepEqual(hooks.map(one => /component: '(\w+)'/.exec(one.split('\n')[0])?.[1]).sort(), ['AbovePrompt', 'Pane', 'UserMessage', 'next']);
  // The host's row of an ended task is only heard: the host draws it.
  const heard = hooks.find(one => one.includes("component: 'UserMessage'")).split('\n  })')[0];
  assert.match(heard, /return next\(e\)$/);
  assert.doesNotMatch(heard, /ui\.resolve|return </);
});

// ---- What the desktop app is offered (plan 2026-12-23-0011-cockpit-desktop, D4, D5, D8) ----

const NEEDS_TERMINAL = ['Auto run', 'Go on', 'Stop', 'Resume', 'Start', 'Go on here', 'Fresh session', "The run's work", 'Mine', 'Hand off', 'Run in background'];
const asRuns = rows => rows.map(row => row.map(item => (Array.isArray(item) ? { text: item[0] } : { text: item.runs === null ? `[ ${item.button} ]` : item.runs.map(([text]) => text).join(''), button: item.button })));
const textsOf = rows => rows.map(row => row.map(one => one.text).join('').trimEnd());
const inApp = (state, columns, handed = null) => LAYOUT[state][columns].filter(one => one.kind !== 'header' && one.rows !== undefined).map(({ key, rows }) => ({ key, rows: rowsInApp(asRuns(rows), handed, columns - 4) }));

test('the app: which buttons the states of the plan have there, in every card (D4)', () => {
  const HAND = ['Copy prompt', 'Put in input'];
  for (const [state, wanted] of Object.entries({
    M1: ['Copy path'],
    M2: ['Dismiss', ...HAND, 'Copy path'],
    M3: [...HAND, 'Copy path'],
    M4: ['Deferred', 'Merge', 'Pull request', 'Copy path'],
    M5: [...HAND, ...HAND, 'Close list', 'Copy path'],
    M6: ['Plan', 'Show', 'Copy path'],
    M7: ['Copy path'],
    WT1e: [],
    WT2: ['Merge', 'Pull request'],
    X5: ['Plan', 'Plan', 'Plan', 'Show'],
    DF6: ['Merge', 'Pull request', 'Merge', 'Pull request', 'Dismiss'],
    DF10: ['Pick', 'Pick', 'Pick', 'Plan them', 'Close list'],
    R2: ['Back', 'Cancel'],
  })) for (const columns of [56, 40]) assert.deepEqual(inApp(state, columns).flatMap(one => one.rows.flat()).flatMap(one => one.button ?? []), wanted, `${state}@${columns}`);
});

test('the app: in no state a button that needs a terminal, no blank row, none that only held a button, and every other word as it was (D4)', () => {
  for (const [state, sizes] of Object.entries(LAYOUT)) for (const columns of ['56', '40']) for (const { rows } of (sizes[columns] ?? []).filter(one => one.rows !== undefined && !one.collapsed)) {
    const before = asRuns(rows);
    const after = rowsInApp(before, null, columns - 4);
    const buttons = after.flat().map(one => one.button).filter(Boolean);
    assert.deepEqual(buttons.filter(one => NEEDS_TERMINAL.includes(one)), [], state);
    assert.ok(after.every(row => row.some(one => one.text.trim() !== '')), `${state}: a blank row`);
    const words = all => all.flat().filter(one => one.button === undefined).map(one => one.text.trim()).filter(Boolean);
    assert.deepEqual(words(after).join(' ').replaceAll('Stop it with /dforge:cockpit stop', '').split(/ +/).filter(Boolean), words(before).join(' ').split(/ +/).filter(Boolean), `${state}@${columns}`);
  }
});

test('the app: Stop leaves its way by hand under the words of the run, a prompt that did not go stands whole under why (D4, D5)', () => {
  const plans = (state, columns, handed) => textsOf(inApp(state, columns, handed).find(one => one.key === 'plans').rows);
  for (const columns of [56, 40]) assert.deepEqual(plans('M1', columns).slice(1, 3), ['🚀 auto run 2 of 4', '   Stop it with /dforge:cockpit stop']);
  // Beside a button that stays, too, it is one row under the words above.
  for (const columns of [56, 40]) assert.deepEqual(plans('R5e', columns).filter(row => row.includes('/dforge:cockpit')), ['   Stop it with /dforge:cockpit stop'], `${columns}`);
  const line = 'Continue from /repo/docs/dforge/work/2026-12-23-0011-export-csv/handoff.md: Phase 5, upload to the test account';
  const from = rows => rows.slice(rows.findIndex(row => row.startsWith('📝')));
  assert.deepEqual(from(plans('M2', 56, { at: '', line, did: null, why: 'Not copied: no clipboard here.' })), ['📝 handoff note 2  [ Copy prompt ]  [ Put in input ]', '× Not copied: no clipboard here.', line, 'Phase 5, upload to the test account']);
  assert.deepEqual(from(plans('M2', 40, { at: '', line, did: 'filled', why: null })), ['📝 handoff note 2', `${' '.repeat(6)}[ Copy prompt ]  In your input`, 'Phase 5, upload to the test account']);
  // One of another note says nothing here.
  assert.equal(plans('M2', 56, { at: 'other.md', line, did: null, why: 'Not copied.' }).includes(line), false);
});

test('the app: each reason of the host for a prompt that is not in the input has its words (D5)', () => {
  assert.deepEqual(['no_composer', 'dialog', 'unanswered', undefined].map(notFilledWords), ['Not put in: the app takes no text from here.', 'Not put in: a dialog is open, answer it first.', 'Look in your input: it may stand there.', undefined]);
});

test('the app: the Nerd Font set is drawn as pictures there, the two others as they are (D8)', () => {
  assert.deepEqual([true, false].map(isDesktop => [...SETS, undefined].map(set => setOn(isDesktop, set))), [['picture', 'picture', 'plain', 'picture'], ['picture', 'nerd', 'plain', 'picture']]);
});
