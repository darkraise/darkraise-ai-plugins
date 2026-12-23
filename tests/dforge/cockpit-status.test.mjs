// How a plan stands (hooks/cockpit/status.mjs): each state's status against the second row of its new picture of
// Plans, then what no picture draws. What the card above the input makes of it is cockpit-strip.test.mjs's.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ICONS, iconsOf } from '../../plugins/dforge/hooks/cockpit/icons.mjs';
import LAYOUT from '../../plugins/dforge/hooks/cockpit/mockups.fixture.mjs';
import { cellWidth } from '../../plugins/dforge/hooks/cockpit/meter.mjs';
import { parsePlan, parseReport } from '../../plugins/dforge/hooks/cockpit/model.mjs';
import { statusOf } from '../../plugins/dforge/hooks/cockpit/status.mjs';
import { BG, CHANGED, CHECKED, classOf, closedAs, D1, D1u, D3a, DF_CLEAN, DF_GAP, did, DONE_4, FAILED_GATE, HALF, LAND, LEFT_OUT, local, NOW, PARALLEL, phased, PLANS, REPORT_TEXT, running, sessions, STUCK, WP, WT_PATH } from './cockpit-states.mjs';

// ---- Every state against its picture ----

const SIGN = iconsOf();
const NAMES = Object.fromEntries(Object.keys(ICONS).map(name => [SIGN(name), name]));
const bare = text => text.replace(/\s/g, '');

/** What a picture of Plans says of the status: its first row below the plan's name, and the rows under it that begin with a blank. Where a row breaks does not count. */
function drawnIn({ rows }) {
  const [, first, ...rest] = rows;
  const end = rest.findIndex(row => !Array.isArray(row[0]) || !row[0][0].startsWith(' '));
  const under = end < 0 ? rest : rest.slice(0, end);
  const [[head, look], ...beside] = first;
  const sign = [...head][0];
  const texts = under.map(row => row.filter(Array.isArray)).filter(row => row.length > 0);
  const inLook = wanted => bare(texts.flat().filter(([, one]) => one === wanted).map(([text]) => text).join(''));
  return {
    icon: NAMES[sign] ?? sign,
    look,
    words: bare(head.slice(sign.length)) + inLook(look),
    says: inLook(''),
    copy: inLook('cyan'),
    dim: look === 'd' ? '' : inLook('d'),
    busy: beside.filter(Array.isArray).map(([text]) => text.trim()).join(''),
    buttons: [...first, ...under.flat()].filter(one => !Array.isArray(one)).map(one => one.button),
  };
}

const saidBy = ({ icon, look, words, why, say, did, refused, then, busy, buttons }) => ({
  icon,
  look: classOf(look),
  words: bare(words),
  says: bare([say !== null && why !== null && say.endsWith(why) ? '' : (why ?? ''), refused ?? ''].join('')),
  copy: bare(say ?? ''),
  dim: bare([did.join(' · '), then === null ? '' : `then: ${then}`].join('')),
  busy: busy ?? '',
  buttons: [...buttons],
});

// A why stands on three rows at most, its last then cut.
const cutLike = (text, drawn) => (drawn.endsWith('…') ? `${text.slice(0, drawn.length - 1)}…` : text);

// The plan's worktree has a row of its own in the pane, which says it already.
const BY_ITS_FOLDER = ['P3', 'U2'];

test('the status of every state is what its picture of Plans says', () => {
  for (const [key, given] of Object.entries(PLANS)) {
    if (LAYOUT[key] === undefined || BY_ITS_FOLDER.includes(key)) continue;
    for (const outer of ['56', '40']) {
      const cards = (LAYOUT[key][outer] ?? []).filter(one => one.key === 'plans' && !one.collapsed);
      [given].flat().slice(0, cards.length).forEach((facts, i) => {
        const drawn = drawnIn(cards[i]);
        const said = saidBy(statusOf(facts));
        assert.deepEqual({ ...said, says: cutLike(said.says, drawn.says) }, drawn, `${key}@${outer}`);
      });
    }
  }
});

test('folded, Plans says the status in its short words', () => {
  const [{ head }] = LAYOUT.R3c['56'];
  const { icon, short, look } = statusOf(PLANS.R3c);
  assert.deepEqual([`${SIGN(icon)} ${short}`, classOf(look)], [head.map(([text]) => text).join(''), head[0][1]]);
});

// No plan is on show in these: the card says it (cockpit-strip.test.mjs), or a list stands in the plan's place.
const WITHOUT_PLAN = ['M5', 'M6', 'M7', 'X5', 'X5b', 'X17', 'X17b', 'P5', 'C1', 'C11', 'H2', 'H2b', 'H2c', 'H3b', 'DF1', 'DF1b', 'DF8', 'DF10', 'DF10b', 'DF11', 'DF11b', 'DF11c', 'DF12', 'DF12b', 'F1', 'F1b'];
// The same plan as in the state without the letter, its checkout another one.
const AS_ANOTHER = ['M1w', 'M8w'];

test('each picture of Plans has its facts in the table of states', () => {
  const drawn = Object.keys(LAYOUT).filter(key => !/ (nerd|plain)$/.test(key) && LAYOUT[key]['56']?.some(one => one.key === 'plans'));
  assert.deepEqual(drawn.filter(key => PLANS[key] === undefined).sort(), [...WITHOUT_PLAN, ...AS_ANOTHER].sort());
});

// ---- What no picture draws ----

// A plan paused after phase 2, its note beside it.
const PAUSED = PLANS.C2;
const statusWith = over => statusOf({ ...PAUSED, ...over });
const wordsOf = ({ words, why }) => [words, why];
const stopped = (over, seen) => running({ state: 'stopped', ...over }, seen);
const RESET = { kind: 'limit', limit: 'five_hour', resetsAt: NOW + 7_800_000 };

test('of the rules that hold the first says how a plan stands (D3)', () => {
  const half = { ...parsePlan(HALF), approved: null, worktree: `.claude/worktrees/${WP}` };
  const done = { ...parsePlan(D3a), approved: null };
  const order = [
    ['plan.md could not be read', { error: null }],
    ['closed 2026-12-14', { plan: half }],
    ['starts once plan mode is off', { startsAfter: null }],
    ['auto run 2 of 3', { run: running({ state: 'finished' }) }],
    ['waits to land', { landing: null }],
    ['finished, 2 asks open', { report: null }],
    ['built in a worktree', { stands: 'here' }],
    ['phase 3 was left half built', { isLeft: false }],
    ['building phase 3', { plan: done }],
    ['built, not verified yet', { plan: parsePlan(D1u.replace('**Approved:** 2026-12-10', '**Approved:** -')) }],
    ['not approved', { plan: parsePlan(D1u) }],
    ['progress not recorded', { note: null }],
    ['not started', { plan: parsePlan(D1) }],
    ['paused after phase 2', {}],
  ];
  let facts = { ...PAUSED, plan: { ...half, closed: { date: '2026-12-14', why: '' } }, error: 'unreadable', last: half, startsAfter: 'plan mode', run: running(), landing: { state: 'waiting', why: 'another lands' }, report: FAILED_GATE, stands: 'elsewhere', isLeft: true };
  for (const [words, without] of order) {
    assert.equal(statusOf(facts).words, words);
    facts = { ...facts, ...without };
  }
});

test('a plan that cannot be read keeps the buttons of its run, and says of a last reading only where there is one', () => {
  const lost = { plan: null, error: 'not found', last: null };
  assert.deepEqual(statusWith({ ...lost, run: running() }).buttons, ['Stop']);
  for (const run of ['offer', DONE_4, running({}, { isElsewhere: true })]) assert.deepEqual(statusWith({ ...lost, run }).buttons, []);
  const { why, below } = statusWith(lost);
  assert.deepEqual([why, below], [null, null]);
});

test('a closed plan tells a run of it that is still there, and only that (P4, P4c)', () => {
  const plan = parsePlan(closedAs(D3a, '2026-12-14 — accepted'));
  const told = run => {
    const { why, buttons, card } = statusWith({ plan, run });
    return [why, buttons, card];
  };
  assert.deepEqual(told(running()), ['accepted · its auto run is on', ['Stop'], 'Stop']);
  assert.deepEqual(told(stopped({ kind: 'note', reason: 'x' })), ['accepted · its auto run is stopped', ['Dismiss'], null]);
  assert.deepEqual(told(stopped({ kind: 'note', reason: 'x' }, { isAside: true })), ['accepted · its auto run is set aside', ['Dismiss'], null]);
  for (const over of ['offer', null, DONE_4]) assert.deepEqual(told(over), ['accepted', [], null]);
});

test('the buttons of a run in each of its states, and the one that the card has', () => {
  const note = { kind: 'note', reason: 'the next step' };
  for (const [run, buttons, card] of [
    [null, [], null],
    ['offer', ['Auto run'], 'Auto run'],
    [running(), ['Stop'], 'Stop'],
    [running({}, { isElsewhere: true }), [], null],
    [running({ state: 'waiting', waitingFor: 'input needed' }), ['Stop'], 'Stop'],
    [running({ state: 'waiting', waitingFor: 'you' }), ['Go on', 'Stop'], 'Go on'],
    [stopped(note), ['Go on', 'Dismiss'], 'Go on'],
    [stopped(note, { canGoOn: false }), ['Dismiss'], null],
    [stopped(note, { isAside: true }), ['Dismiss'], null],
    [stopped({ kind: 'context', auto: true }), ['Go on', 'Dismiss'], 'Go on'],
    // It goes on by itself: the press that changes that is Stop, and the pane has all three.
    [stopped({ ...RESET, auto: true }), ['Go on', 'Stop', 'Dismiss'], 'Stop'],
    [stopped({ ...RESET, auto: true }, { canGoOn: false }), ['Stop', 'Dismiss'], 'Stop'],
  ]) {
    const status = statusWith({ run });
    assert.deepEqual([status.buttons, status.card], [buttons, card], status.words);
  }
});

test('only a stop that waits for its owner says so; a full context goes on in a fresh session by itself', () => {
  assert.deepEqual(wordsOf(statusWith({ run: stopped({ kind: 'context', auto: true }) })), ['goes on in a fresh session', 'its context is full']);
  assert.deepEqual(wordsOf(statusWith({ run: stopped({ kind: 'context' }) })), ['stopped, needs you', 'its context is full']);
  assert.deepEqual(wordsOf(statusWith({ run: stopped(RESET) })), ['stopped, needs you', '5-hour limit reached, resets in 2h10m']);
});

test('what holds the next step back is told before a try after an API error, to the next full minute', () => {
  const run = running({}, { retryAt: NOW + 60_000 });
  const now = local(13, 0);
  const why = by => statusWith({ run, now, waits: { what: '1 agent', by } }).why;
  assert.equal(why(local(14, 20)), 'waits for 1 agent, goes on by 14:20 at the latest');
  assert.equal(why(local(14, 20) + 1), 'waits for 1 agent, goes on by 14:21 at the latest');
});

test('a start that waits names the mode it waits for', () => {
  const { words, short, buttons } = statusWith({ startsAfter: 'dontAsk mode' });
  assert.deepEqual([words, short, buttons], ['starts once dontAsk mode is off', 'waits for dontAsk mode', ['Stop']]);
});

test("Codex's line keeps the date of another day, gives way to a run of its own, and ends with a report", () => {
  const plan = PLANS.X4.plan;
  const line = 'auto run in Codex since 2026-12-21 14:02';
  assert.equal(statusWith({ plan, now: local(23, 59) }).words, 'auto run in Codex since 14:02');
  assert.equal(statusWith({ plan, now: local(24, 0) }).words, line);
  assert.deepEqual([statusWith({ plan, run: null }).buttons, statusWith({ plan, run: 'offer' }).buttons], [[], ['Auto run']]);
  assert.equal(statusWith({ plan, run: running() }).words, 'auto run 2 of 3');
  assert.equal(statusWith({ plan, run: stopped({ kind: 'note' }, { isAside: true }) }).words, line);
  assert.equal(statusWith({ plan, report: DF_CLEAN }).words, 'verified');
});

test('what a stopped run did by itself counts from its owner’s last act, why it did not go on in its place (R5f, R5g)', () => {
  const told = (list, over = {}) => {
    const status = statusWith({ run: stopped({ kind: 'note', reason: 'the next step', did: list, ...over }) });
    return [status.did, status.refused];
  };
  assert.deepEqual(told([did('retry', 90), did('fresh', 60), did('nudge', 0)]), [['asked for its closing line, just now'], null]);
  assert.deepEqual(told([did('fresh', 90, { isAuto: true }), did('retry', 60), did('retry', 30), did('mend', 9), did('retry', 5)]), [['went on by itself, 1h ago', 'tried again ×2, 30m ago', 'sent back for its note, 9m ago', 'tried again, 5m ago'], null]);
  assert.deepEqual(told([did('refused', 90, { why: 'a draft was in the input.' }), did('here', 30)]), [[], null]);
  assert.deepEqual(told([did('nudge', 90), did('refused', 9, { why: CHANGED })]), [[], "did not go on by itself, 9m ago: the plan's text changed while it waited (you, or another session)"]);
  // A record of before it was kept, one that something else wrote, and the stops that ask for nothing.
  for (const list of [undefined, 'retry']) assert.deepEqual(told(list), [[], null]);
  assert.deepEqual(told([did('retry', 5)], { kind: 'owner' }), [[], null]);
  assert.deepEqual(told([did('retry', 5)], { ...RESET, auto: true }), [[], null]);
  assert.deepEqual(told([did('retry', 5)], { kind: 'context', auto: true }), [['tried again, 5m ago'], null]);
});

test('a finished run says nothing by itself: its report, its landing or the phases do', () => {
  assert.equal(statusWith({ run: DONE_4 }).words, 'paused after phase 2');
  assert.equal(statusWith({ run: DONE_4, report: DF_CLEAN, land: LAND }).words, 'finished, not landed yet');
  assert.equal(statusWith({ run: DONE_4, report: DF_GAP }).words, 'finished, 1 ask open');
});

test('a landing in each of its states, with and without items that only the owner can do', () => {
  const own = { own: 1, items: 1, plans: 1 };
  const by = { by: 'merge', into: 'main' };
  for (const [landing, words, card, cardWithItems = card] of [
    [{ state: 'not landed', why: 'a conflict' }, 'not landed', 'Open'],
    [{ state: 'open', why: 'the gate "Unit" failed' }, 'branch kept', 'Open'],
    [{ state: 'kept', why: 'ask 2 is not done' }, 'branch kept', 'Open', 'Deferred'],
    [{ state: 'pull request' }, 'pull request open', 'Open'],
    [{ state: 'waiting', why: 'another lands' }, 'waits to land', 'Stop'],
    [{ state: 'landing', ...by }, 'landing', 'Stop'],
    [{ state: 'asked', ...by }, 'landing', 'Stop'],
    [{ state: 'moved', ...by }, 'landing', 'Stop'],
    [{ state: 'landed', ...by }, 'merged into main', null, 'Deferred'],
    [{ state: 'landed', by: 'pull request', into: 'main' }, 'pull request merged', null, 'Deferred'],
    [{ state: 'left' }, 'finished, branch kept', null, 'Deferred'],
  ]) {
    const alone = statusWith({ landing });
    const withItems = statusWith({ landing, deferred: own });
    assert.deepEqual([alone.words, alone.card, withItems.card], [words, card, cardWithItems], words);
    assert.equal(withItems.icon, withItems.card === 'Deferred' ? 'ok' : alone.icon);
  }
  assert.equal(statusWith({ landing: { state: 'landing', by: 'pull request', into: 'main' } }).why, 'pull request to main');
  // With no link of a request in the plan's line the branch alone is pushed.
  const isUnopened = true;
  for (const over of [{ landing: { state: 'pull request', isUnopened } }, { land: { kind: 'pull request', isUnopened } }]) assert.deepEqual(wordsOf(statusWith(over)), ['branch pushed', 'open its pull request']);
});

test('the line that goes on with a branch kept names the plan where it is built', () => {
  const kept = { landing: { state: 'kept', why: 'no review on record' }, path: WT_PATH, plan: { ...PAUSED.plan, worktree: `.claude/worktrees/${WP}` } };
  assert.equal(statusWith(kept).say, `Continue ${WT_PATH}: no review on record`);
  assert.equal(statusWith({ ...kept, stands: 'elsewhere' }).say, `Continue .claude/worktrees/${WP}/${WT_PATH}: no review on record`);
});

test('what a report leaves open: the asks by their numbers, then the gates', () => {
  // Of the fixture's report each ask is done here, and `edits` take from it.
  const reportOf = (...edits) => parseReport(edits.reduce((text, [from, to]) => text.replace(from, to), REPORT_TEXT.replace('| not verified |', '| done and checked |').replace('| gap |', '| done and checked |')));
  const lint = result => ['| `npm run lint` | pass |', `| \`npm run lint\` | ${result} |`];
  const without = row => [new RegExp(`\n\\| ${row} \\|[^\n]*`), ''];
  const NOT_2 = [/(\| 2 \|[^|]*\|) done and checked/, '$1 gap'];
  const plan = { ...parsePlan(D3a), gates: ['Unit', 'E2E', 'Lint'].map(name => ({ name, isCi: false })) };
  const leftToCi = { plan: { ...plan, gates: plan.gates.map(one => ({ ...one, isCi: true })) } };
  const told = (report, over = {}) => wordsOf(statusWith({ plan, note: null, run: null, report, ...over }));
  assert.deepEqual(told(reportOf()), ['verified', null]);
  assert.deepEqual(told(reportOf(), { land: LAND }), ['verified, not landed yet', null]);
  assert.deepEqual(told(reportOf(without(6), NOT_2)), ['verified, 2 asks open', 'ask 2 is not done, no row for ask 6: see the report']);
  assert.deepEqual(told(reportOf(without(5), without(6))), ['verified, 2 asks open', 'no row for asks 5 and 6 in the report']);
  assert.deepEqual(told(reportOf([/\| 2 \|([^|]*)\| done and checked/, '| 2a |$1| gap'], NOT_2)), ['verified, 1 ask open', 'ask 2 is not done: see the report']);
  assert.deepEqual(told(reportOf(lint('fail'), NOT_2)), ['verified, 1 ask open', 'ask 2 is not done: see the report']);
  assert.deepEqual(told(reportOf(lint('fail'), ['| `npm test` | pass |', '| `npm test` | failed: 2 of 40 |'])), ['verified, 2 gates failed', 'the gate "Unit" failed: see the report']);
  assert.deepEqual(told(reportOf(lint(''))), ['verified, gates open', 'no result for the gate "Lint" in the report']);
  assert.deepEqual(told(reportOf(without('Lint'))), ['verified, gates open', 'no row for the gate "Lint" in the report']);
  assert.deepEqual(told(reportOf([/## Gates[^]*/, ''])), ['verified, gates open', 'no gate read in the report']);
  assert.deepEqual(told(reportOf(lint('on CI'))), ['verified, gates open', 'the gate "Lint" was left to CI, and the plan does not leave it there: see the report']);
  assert.deepEqual(told(reportOf(lint('not run: no such machine here'))), ['verified, 1 gate in doubt', 'the gate "Lint": not run: no such machine here']);
  assert.deepEqual(told(reportOf(lint('on CI')), leftToCi), ['verified, 1 gate on CI', 'the gate "Lint" is still on CI']);
  assert.deepEqual(told(reportOf(lint('on CI')), { ...leftToCi, land: LAND }), ['verified, not landed yet', null]);
});

test('of a report in a worktree the counts say what is open, and what runs on CI is not', () => {
  const told = over => wordsOf(statusWith({ stands: 'elsewhere', worktree: { kind: 'report', summary: { ...CHECKED.summary, ...over } } }));
  assert.deepEqual(told({}), ['verified', null]);
  assert.deepEqual(told({ done: 4, gatesPass: 3 }), ['verified, 2 asks open', 'see the report in its worktree']);
  assert.deepEqual(told({ gatesPass: 3 }), ['verified, 1 gate not passed', 'see the report in its worktree']);
  assert.deepEqual(told({ gatesPass: 3, gatesOnCi: 1 }), ['verified', null]);
});

test('a background run says what it needs and where, seen from the main checkout', () => {
  const seen = record => {
    const { words, why, say, card, below } = statusOf({ ...PLANS.WT1, worktree: { ...PLANS.WT1.worktree, record: { sessions: [{}, {}], planned: 3, ...record } } });
    return [words, why, say, card, below?.words ?? null];
  };
  const LINE = `claude attach ${BG}`;
  assert.deepEqual(seen({ state: 'waiting', waitingFor: 'input needed' }), ['waits for you', 'it asked a question: answer it in', LINE, 'Open', `it asked a question · ${LINE}`]);
  assert.deepEqual(seen({ state: 'waiting', waitingFor: 'you' }), ['waits for you', 'you are talking in its session: go on in', LINE, 'Open', `you are talking in its session · ${LINE}`]);
  assert.deepEqual(seen({ state: 'stopped', kind: 'owner' }), ['stopped by you', 'go on in', LINE, 'Open', LINE]);
  assert.deepEqual(seen({ state: 'stopped', kind: 'context', auto: true }), ['goes on in a fresh session', 'its context is full', LINE, null, null]);
  assert.deepEqual(seen({ state: 'finished' }), ['auto run finished', null, LINE, null, null]);
  const long = statusOf({ ...PLANS.WT1, worktree: { ...PLANS.WT1.worktree, record: running({ sessions: sessions(14), planned: 12 }).record } });
  assert.deepEqual([long.words, long.short], ['auto run 14 (12 planned) in the background', 'auto run 14']);
  assert.deepEqual(statusOf({ ...PLANS.WT1c, worktree: { ...PLANS.WT1c.worktree, now: local(-24, 0) } }).tiny, 'until Mon 14:00');
});

test('what lies between the phases of a paused plan: none done yet, some left out, those left that wait for an item', () => {
  const at = names => wordsOf(statusWith({ plan: parsePlan(phased(D1, names)) }));
  assert.deepEqual(at(['A (deferred 1)', 'B\nNeeds: none', 'C']), ['paused before phase 2', null]);
  assert.deepEqual(at(['A (done)', 'B (deferred 1)', 'C\nNeeds: phase 1']), ['paused after phase 1', null]);
  assert.deepEqual(at(['A (done)', 'B (deferred 1)', 'C (done)']), ['built, not verified yet', '1 phase deferred']);
  assert.deepEqual(wordsOf(statusWith({ plan: STUCK })), ['paused after phase 3', 'phases 5 and 6 need item 1']);
  assert.deepEqual(at(['A (done)', 'B (deferred 1)', 'C', 'D (done)', 'E']), ['paused after phase 1', 'phases 3 and 5 need item 1']);
  assert.deepEqual(wordsOf(statusWith({ plan: LEFT_OUT })), ['built, not verified yet', '1 phase deferred']);
});

test('phases in hand are named together, in this session, left half built and in another session (RM-12)', () => {
  const plan = parsePlan(PARALLEL);
  assert.equal(statusWith({ plan }).words, 'building phases 3-4');
  assert.deepEqual(statusWith({ plan, isLeft: true }).short, 'phases 3-4 half built');
  const theirs = statusWith({ plan, isLeft: true, worker: '3f00a668' });
  assert.deepEqual([theirs.words, theirs.why, theirs.say, theirs.card], ['phases 3-4 are being built', 'session 3f00a668 works in this checkout', null, null]);
  // One that works here while no phase is marked says nothing of a plan that rests.
  assert.equal(statusWith({ worker: '3f00a668' }).words, 'paused after phase 2');
});

test('the shorter words are no longer than the whole ones, and without a button short enough for the narrowest card', () => {
  const all = Object.entries(PLANS).flatMap(([key, given]) => [given].flat().map(facts => [key, statusOf(facts)]));
  const more = [{ run: stopped({ kind: 'note' }, { canGoOn: false }) }, { run: stopped({ kind: 'owner' }, { canGoOn: false }) }, { run: stopped({ kind: 'context', auto: true }, { canGoOn: false }) }, { landing: { state: 'left' } }, { landing: { state: 'landed', by: 'merge', into: 'release/2026-12-a-long-name' } }, { landing: { state: 'landed', by: 'pull request', into: 'main' } }];
  for (const [key, { words, short, tiny, card, busy }] of [...all, ...more.map(over => [JSON.stringify(over), statusWith(over)])]) {
    assert.ok(cellWidth(short) <= cellWidth(words) && cellWidth(tiny) <= cellWidth(short), `${key}: ${words} / ${short} / ${tiny}`);
    if (card === null) assert.ok(cellWidth(busy ?? tiny) <= 12, `${key}: ${tiny}`);
  }
});

test('nothing that a file, Git or a program wrote reaches the card with its control characters (G3.89)', () => {
  const hostile = value => (typeof value === 'string' && !(value in ICONS) ? `\u001b[31m${value}\u0007‮` : Array.isArray(value) ? value.map(hostile) : value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, ['kind', 'state', 'by', 'result', 'limit'].includes(key) ? one : hostile(one)])) : value);
  for (const [key, given] of Object.entries(PLANS)) {
    const [facts] = [given].flat();
    const { stands = 'here', run = null } = facts;
    const status = statusOf({ ...hostile(facts), stands, ...(run === 'offer' ? { run } : {}) });
    assert.doesNotMatch(JSON.stringify(status), /\\u001b|\\u0007|‮|\[31m/, key);
  }
});
