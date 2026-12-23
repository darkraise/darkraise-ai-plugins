// The card above the input (hooks/cockpit/strip.mjs) as rows of runs: what glanceOf of status.mjs says of every state,
// against its pictures at the four widths of a terminal, then what no picture draws.
import assert from 'node:assert/strict';
import test from 'node:test';

import { iconsOf } from '../../plugins/dforge/hooks/cockpit/icons.mjs';
import LAYOUT from '../../plugins/dforge/hooks/cockpit/mockups.fixture.mjs';
import { cellWidth } from '../../plugins/dforge/hooks/cockpit/meter.mjs';
import { glanceOf } from '../../plugins/dforge/hooks/cockpit/status.mjs';
import { stripRows } from '../../plugins/dforge/hooks/cockpit/strip.mjs';
import { ACCOUNT, CARDS, classOf, DP, ENGINE, IMPORT, landedRow, LISTED, NOT_DONE, NOTE, NOW, other, PLANS } from './cockpit-states.mjs';

// ---- Every state against its pictures ----

const SIZES = ['card 110', 'card 80', 'card 60', 'card 44'];

/** The cells of one look as one run, for where a run splits does not count; the ellipsis of a cut text by its glyph alone. */
function merged(pairs) {
  const out = [];
  for (const pair of pairs) {
    if (!Array.isArray(pair)) out.push({ button: pair.button });
    else {
      for (const char of pair[0]) {
        const look = char === '…' ? '…' : pair[1];
        const last = out.at(-1);
        if (last?.[1] === look) last[0] += char;
        else out.push([char, look]);
      }
    }
  }
  return out;
}
const drawn = row => merged(row.map(one => (one.button === undefined ? [one.text, classOf(one)] : one)));

test('the card of every state is its picture, at the four widths and in each icon set', () => {
  let count = 0;
  for (const [name, sizes] of Object.entries(LAYOUT)) {
    const [key, set = 'picture'] = name.split(' ');
    for (const size of SIZES.filter(one => sizes[one] !== undefined)) {
      const [{ width, rows }] = sizes[size];
      const { facts, maxRows } = CARDS[key];
      assert.deepEqual(stripRows(glanceOf(facts), { columns: width, maxRows }, iconsOf(set)).map(drawn), rows.map(merged), `${name}@${size}`);
      count += 1;
    }
  }
  assert.ok(count > 500, `only ${count} pictures were compared`);
});

test('each state with a card has its facts, and no facts are without a picture', () => {
  const drawnFor = Object.keys(LAYOUT).filter(key => !key.includes(' ') && LAYOUT[key][SIZES[0]] !== undefined);
  assert.deepEqual(Object.keys(CARDS).sort(), drawnFor.sort());
});

// ---- At every size ----

const textOf = row => row.map(one => one.text).join('');
const { facts: PAUSED } = CARDS.C2;
const PAST = { context: { tokens: 560_000, window: 1_000_000 }, effective: 50 };
const HAND = { words: 'hand off after phase 3', hasButton: true };
const WRITES = { isWriting: true, hasButton: false };
const STEP = { text: 'Continue docs/dforge/work/x/plan.md at phase 3', isAsking: false, canResume: true };
const NO_NOTE = { ...PAUSED.shown, note: null, noteEnd: null };

const GLANCES = Object.entries(CARDS).map(([key, { facts }]) => [key, glanceOf(facts)]);
// The same few texts stand in most of the drawings.
const widths = new Map();
const cells = text => widths.get(text) ?? widths.set(text, cellWidth(text)).get(text);
const widthOf = row => row.reduce((sum, one) => sum + cells(one.text), 0);

/** Whatever its room, the card keeps in it, its button is whole and in the first line, and of a plan's name twelve cells stay. */
function holds(name, glance, columns, maxRows) {
  const rows = stripRows(glance, { columns, maxRows });
  const at = `${name}@${columns}x${maxRows}`;
  const isFramed = columns >= 48 && maxRows >= 4;
  const hasSecond = glance.context !== null || glance.limits.length > 0 || glance.model !== null || glance.branch !== null;
  const lines = isFramed ? rows.slice(1, -1) : rows;
  assert.equal(lines.length, hasSecond && maxRows > 1 ? 2 : 1, at);
  for (const row of rows) assert.ok(isFramed ? widthOf(row) === columns : widthOf(row) <= columns, `${at}: ${widthOf(row)} cells`);
  const buttons = rows.flat().filter(one => one.button !== undefined);
  assert.deepEqual(buttons.map(one => [one.button, one.text]), glance.press === null ? [] : [[glance.press, `[ ${glance.press} ]`]], at);
  assert.ok(buttons.every(one => lines[0].includes(one)), at);
  if (glance.title !== null) {
    const [title, next] = lines[0].slice(isFramed ? 2 : 1);
    assert.ok(cells(title.text) + (next?.text === '…' ? 1 : 0) >= Math.min(12, cells(glance.title)), `${at}: ${title.text}`);
  }
  const most = Math.max(0, ...glance.limits.map(one => one.percent));
  if (most >= 90 && lines.length > 1) assert.ok(lines[1].some(one => one.text === `▲${most}%`), at);
}

test('at every width from 35 to 200 no row is wider than its room and no button is cut', () => {
  for (const [key, glance] of GLANCES) {
    for (let columns = 35; columns <= 200; columns += 1) {
      holds(key, glance, columns, 2);
      if (columns >= 48) holds(key, glance, columns, 4);
    }
  }
});

test('with one row the first line stands alone, three rows are two lines, and more than four change nothing', () => {
  const same = (key, glance, columns) => {
    const at = maxRows => stripRows(glance, { columns, maxRows });
    assert.deepEqual(at(1), at(2).slice(0, 1), `${key}@${columns}`);
    assert.deepEqual(at(3), at(2), `${key}@${columns}`);
    for (const maxRows of [5, 6]) assert.deepEqual(at(maxRows), at(4), `${key}@${columns}`);
  };
  // What the rows do is no matter of the state: every state at four widths, every width with one of each kind.
  for (const [key, glance] of GLANCES) for (const columns of [35, 47, 48, 105]) same(key, glance, columns);
  for (const key of ['C2', 'W1', 'M5']) for (let columns = 35; columns <= 200; columns += 1) same(key, glanceOf(CARDS[key].facts), columns);
});

test('names as long as they come keep to the room too, and characters of two cells', () => {
  const LONG = 'feature/a-name-that-somebody-has-typed-without-a-thought-for-the-width-of-a-terminal';
  const long = {
    ...CARDS.M1.facts,
    account: { ...ACCOUNT, email: `${LONG}@example.com`, plan: LONG },
    engine: { model: LONG.replaceAll('-', '_'), effort: 'high' },
    limits: ['five_hour', 'seven_day', 'seven_day_opus', 'spend_limit'].map((kind, i) => ({ kind, percent: 100 - i, resetsAt: null })),
    repo: { branch: LONG, track: { upstream: 'origin/x', ahead: 1234, behind: 5678, isGone: false } },
  };
  const titled = title => ({ ...long.shown, plan: { ...long.shown.plan, title } });
  const WIDE = '訂單匯出為 CSV 檔案並保留表格的欄位順序，日期以文字排序';
  for (const [name, facts] of Object.entries({
    long,
    wide: { ...long, shown: titled(WIDE) },
    'without a name': { ...long, shown: titled('') },
    'the model alone': { ...long, limits: [], hidden: ['context', 'repo'] },
    'no plan': { ...long, shown: null, notes: [{ name: LONG, step: LONG }] },
    'another plan': { ...long, shown: null, waiting: null, landings: [other(WIDE, { state: 'landed', by: 'merge', into: LONG })] },
  })) {
    const glance = glanceOf(facts);
    for (let columns = 35; columns <= 200; columns += 1) for (const maxRows of [2, 4]) holds(name, glance, columns, maxRows);
  }
});

test('the way to the cards stands on the bottom edge wherever it fits beside the whole words, else it goes', () => {
  const { facts } = CARDS.R5;
  const glance = glanceOf(facts);
  // The short form is heard in the middle of a turn, the long one where another command has that name.
  for (const command of ['cockpit', 'dforge:cockpit']) {
    const hint = `/${command} full`;
    for (let columns = 48; columns <= 200; columns += 1) {
      const bottom = textOf(stripRows(glance, { columns, maxRows: 4, command }).at(-1));
      const isWhole = bottom.includes(glance.below.words);
      assert.equal(bottom.includes(` ${hint} `), cellWidth(`🔔 ${glance.below.words}${hint}`) + 9 <= columns, `${hint}@${columns}`);
      assert.ok(isWhole || !bottom.includes(hint), `${hint}@${columns}`);
    }
  }
});

test('what the first line holds gives way by its rank, each part standing as long as it has the cells', () => {
  const plan = titled => ({ ...PAUSED.shown, note: null, noteEnd: null, plan: { ...PAUSED.shown.plan, title: titled } });
  const first = (facts, columns, maxRows = 2) => textOf(stripRows(glanceOf({ ...PAUSED, ...facts }), { columns, maxRows })[maxRows > 3 ? 1 : 0]);
  // The phase's name from 72 cells on, with twelve cells at least.
  const short = { shown: plan('CSV') };
  assert.match(first(short, 72), /^📋 CSV {3}2 of 4 {3}▸ 3 Streaming writer +⏳ \[ Auto run \]$/);
  assert.doesNotMatch(first(short, 71), /Streaming/);
  const isNamed = title => first({ shown: plan('x'.repeat(title)) }, 80).includes('▸ 3 Streami');
  assert.deepEqual([isNamed(36), isNamed(37)], [true, false]);
  // Three blanks between the parts from sixty cells on, else two.
  assert.match(first(short, 60), /CSV {3}2 of 4/);
  assert.match(first(short, 59), /CSV {2}2 of 4/);
  // The words in the plan's place stand whole where they fit to the cell, with and without a button.
  const none = { shown: null, hand: null };
  assert.equal(first(none, 44), '📋 No open plan. Say what you want to build.');
  assert.equal(first(none, 43), '📋 No open plan.');
  const talk = { ...none, ...PAST, hand: HAND };
  assert.equal(first(talk, 53), '📋 No open plan. This talk is past 500k. [ Hand off ]');
  assert.equal(first(talk, 52), '📋 This talk is past 500k.              [ Hand off ]');
});

test('of the session’s line and the edges too a part goes only when it has no room', () => {
  const second = (facts, columns) => textOf(stripRows(glanceOf({ ...PAUSED, ...facts }), { columns, maxRows: 2 })[1]);
  const limits = [{ kind: 'five_hour', percent: 96, resetsAt: null }, { kind: 'seven_day', percent: 41, resetsAt: null }];
  const whole = '🧠 ▰▰▰▰▰▱ 380k of 500k   5h ▲96% 7d 41%';
  assert.equal(second({ limits }, cellWidth(whole)), whole);
  assert.equal(second({ limits }, cellWidth(whole) - 1), '🧠 ▰▰▰▰▰▱ 380k of 500k   5h ▲96%');
  const near = '🧠 ▰▰▰▰▰▱ 380k of 500k   5h ▲96%';
  assert.equal(second({ limits, hidden: [] }, 35), near);
  const marks = (ahead, behind) => second({ limits: [], account: null, engine: null, repo: { branch: 'main', track: { upstream: 'origin/main', ahead, behind, isGone: false } } }, 60).split('main')[1];
  assert.deepEqual([marks(0, 0), marks(2, 0), marks(0, 3), marks(1, 1)], [' ✓', ' ↑2', ' ↓3', ' ↑1 ↓1']);
  const top = account => textOf(stripRows(glanceOf({ ...PAUSED, account: { ...ACCOUNT, ...account } }), { columns: 48, maxRows: 4 })[0]);
  assert.equal(top({ email: 'a'.repeat(33) }), `╭─ 👤 ${'a'.repeat(33)} ─ Max ─╮`);
  assert.equal(top({ email: 'a'.repeat(34) }), `╭─ 👤 ${'a'.repeat(32)}… ─ Max ─╮`);
  assert.match(top({ email: null, plan: null, billing: null, hasLogin: false }), /^╭─ 👤 Account ─+ no claude\.ai login ─╮$/);
});

// ---- What the card says, and which button it has (D6, D7) ----

const said = facts => {
  const { state, says, press, below } = glanceOf(facts);
  return [(state ?? says).words, press, below?.words ?? null];
};

test('beside a plan at rest the session’s own state comes first: its note, the budget, its step, the note of the plan', () => {
  const at = over => said({ ...PAUSED, ...PAST, hand: HAND, next: STEP, ...over });
  const next = `Next: ${NOTE.step}`;
  assert.deepEqual(at({ hand: WRITES }), ['writes its note', null, null]);
  assert.deepEqual(at({ hand: { ...HAND, lacks: 'your asks' } }), ['the note lacks something', 'Hand off', 'your asks']);
  assert.deepEqual(at({}), ['hand off after phase 3', 'Hand off', null]);
  assert.deepEqual(at({ hand: { ...HAND, hasButton: false } }), ['hand off after phase 3', null, null]);
  // The words count past the budget alone, and before the first reply nobody knows.
  for (const context of [{ tokens: 500_000, window: 1_000_000 }, null]) assert.deepEqual(at({ context }), ['paused after phase 2', 'Resume', STEP.text]);
  for (const hand of [null, { words: null, hasButton: true }]) assert.deepEqual(at({ hand, next: null }), ['handoff 2 ready', 'Resume', next]);
  assert.deepEqual(at({ hand: null, next: { ...STEP, canResume: false } }), ['handoff 2 ready', 'Resume', next]);
  assert.deepEqual(at({ hand: null, next: null, shown: { ...PAUSED.shown, note: { ...NOTE, n: null, step: null } } }), ['handoff ready', 'Resume', null]);
  // One that the run uses, and one that nothing here can go on with, is no way on.
  for (const noteEnd of ['used', null]) assert.deepEqual(at({ hand: null, next: null, shown: { ...PAUSED.shown, noteEnd } }), ['paused after phase 2', 'Auto run', null]);
  assert.deepEqual(at({ hand: null, next: null, shown: NO_NOTE }), ['paused after phase 2', 'Auto run', null]);
});

test('what the session has to do is said while it builds too, and never over a run, a landing or a report', () => {
  const at = (key, over = {}) => said({ ...CARDS[key].facts, ...PAST, hand: HAND, next: STEP, ...over });
  assert.deepEqual(at('C3m'), ['hand off after phase 3', 'Hand off', null]);
  assert.deepEqual(at('C3m', { hand: null }), ['building phase 3', 'Resume', STEP.text]);
  assert.deepEqual(at('C5'), ['hand off after phase 3', 'Hand off', null]);
  assert.deepEqual(at('R3', { next: null }), ['auto run 2 of 3 · 1 choice', 'Stop', null]);
  assert.deepEqual(at('DF3'), ['landing', 'Stop', 'merge into main']);
  assert.deepEqual(at('R5').slice(0, 2), ['stopped, needs you', 'Go on']);
  assert.deepEqual(at('M4').slice(0, 2), ['finished, branch kept', 'Deferred']);
  // A step of its own takes the place of Open alone, and stands where the state has no button (H3).
  assert.deepEqual(at('C4'), ['verified, 2 asks open', 'Resume', STEP.text]);
  assert.deepEqual(at('P4b'), ['closed 2026-12-15', 'Resume', STEP.text]);
});

test('with no plan the first line says the session’s own state, then the notes, what waits to land, what is deferred', () => {
  const NONE = { ...PAUSED, ...PAST, shown: null };
  const notes = LISTED.slice(0, 3);
  const deferred = { items: 1, plans: 1 };
  const all = { ...NONE, hand: HAND, next: STEP, notes, landings: [IMPORT, landedRow()], deferred, left: ['the store key'] };
  assert.deepEqual(said({ ...all, hand: WRITES }), ['No open plan. The session writes its note.', null, 'Import · not landed: a conflict in src/read.ts']);
  assert.deepEqual(said({ ...all, hand: { ...HAND, lacks: 'your asks' } }), ['No open plan. The note lacks something.', 'Hand off', 'your asks']);
  assert.deepEqual(said(all).slice(0, 2), ['No open plan. This talk is past 500k.', 'Hand off']);
  assert.deepEqual(said({ ...all, hand: null }), ['No open plan. Say what you want to build.', 'Resume', STEP.text]);
  assert.deepEqual(said({ ...all, hand: null, next: null }), ['3 handoffs to choose from', 'Handoffs', 'Export orders to CSV · nursery-characters']);
  assert.deepEqual(said({ ...all, hand: null, next: null, notes: notes.slice(2) }), ['nursery-characters', 'Resume', 'Next: Write the design from the talk']);
  const rest = { ...all, hand: null, next: null, notes: [] };
  assert.deepEqual(said(rest), ['1 plan waits to land', 'Open', 'Import · not landed: a conflict in src/read.ts']);
  assert.deepEqual(said({ ...rest, landings: [landedRow()] }), ['1 deferred item in 1 plan', 'Deferred', 'the store key']);
  assert.deepEqual(said({ ...rest, landings: [], left: [] })[2], '1 deferred item in 1 plan');
  // Beside designs both are counted in the last row, and a landing under way needs nobody.
  assert.deepEqual(said({ ...rest, landings: [], designs: 2 }), ['No open plan. Say what you want to build.', null, '2 designs to plan · 1 deferred item']);
  assert.deepEqual(said({ ...rest, landings: [other('Prices', { state: 'landing', by: 'merge', into: 'main' })], deferred: { items: 0, plans: 0 } }), ['No open plan. Say what you want to build.', null, 'Prices · landing: merge into main']);
  assert.deepEqual([said({ ...rest, fails: 'broken' }).slice(0, 2), said({ ...PAUSED, fails: 'reading' }).slice(0, 2)], [['Plans could not be drawn.', null], ['reading…', null]]);
});

test('the last row is the first of nine that there is (D6)', () => {
  const run = CARDS.R5.facts.shown.run;
  const waiting = { counts: [['agent', 2], ['shell', 1]], kept: 3, shown: [{ kind: 'agent', name: 'Build phase 3', age: '6m05s' }, { kind: 'shell', name: 'Run every suite', age: '3m20s' }] };
  const stuck = { ...PLANS.DF9b, run: null };
  const order = [
    [STEP.text, { next: { ...STEP, canResume: false } }],
    ['waiting 6m05s · 2 agents, 1 shell: Build phase 3', { waiting: null }],
    ['2 deferred items: a phone · the store key', { items: [] }],
    ['1 phase deferred', { shown: { ...stuck, plan: PAUSED.shown.plan } }],
    [STEP.text, { next: null }],
    ['Import · not landed: a conflict in src/read.ts', { landings: [landedRow()] }],
    ['1 design to plan · 3 deferred items', { designs: 0 }],
    ['3 deferred items in 2 plans', { deferred: null }],
    ['Export CSV · merged into main', { landings: [] }],
    [null, {}],
  ];
  let facts = { ...PAUSED, shown: stuck, next: STEP, waiting, items: ['a phone', 'the store key'], landings: [landedRow(), other('Orders', NOT_DONE), IMPORT], designs: 1, deferred: { items: 3, plans: 2 }, left: ['a phone'] };
  // Beside `Go on` a step has no button. Why the owner is needed then stands before what is waited for, any other why after it.
  assert.equal(said({ ...facts, shown: { ...stuck, run } })[2], 'Phase 3 needs the staging S3 key, which is not in this checkout.');
  for (const [words, without] of order) {
    assert.equal(said(facts)[2], words);
    facts = { ...facts, ...without };
  }
});

test('what is waited for goes by its name, several by their count and the longest', () => {
  const words = (counts, kept = 0) => glanceOf({ ...PAUSED, shown: NO_NOTE, waiting: { counts, kept, shown: [{ kind: counts[0][0], name: 'Run every suite', age: '3m20s' }] } }).below.words;
  assert.equal(words([['shell', 1]], 2), 'waiting 3m20s · Run every suite');
  assert.equal(words([['shell', 2]]), 'waiting 3m20s · 2 shells: Run every suite');
  assert.equal(words([['agent', 1], ['workflow', 1]]), 'waiting 3m20s · 1 agent, 1 workflow: Run every suite');
  assert.equal(said({ ...PAUSED, shown: NO_NOTE, items: ['a phone'] })[2], '1 deferred item: a phone');
});

// ---- The session's own line ----

test('what the settings hide is on the card neither, but for the plan and its last row', () => {
  const drawnWith = over => stripRows(glanceOf({ ...PAUSED, ...over }), { columns: 105, maxRows: 4 }).map(textOf);
  const [top, first, second, bottom] = drawnWith({});
  const hides = (hidden, ...gone) => {
    const rows = drawnWith(hidden);
    assert.equal(rows[1], first);
    assert.equal(rows.at(-1), bottom);
    for (const one of gone) assert.ok(`${top}${second}`.includes(one) && !rows.join('').includes(one), one);
    return rows;
  };
  assert.match(hides({ hidden: ['account'] }, ACCOUNT.email, 'Max', '5h ', 'Opus 5.5', 'high')[0], /^╭─+╮$/);
  hides({ hidden: ['context'] }, '380k of 500k');
  hides({ hidden: ['repo'] }, 'feat/export-csv', '↑3');
  hides({ showLimits: false }, '5h ', '7d ');
  assert.equal(hides({ hidden: ['account', 'context', 'repo'] }, ' of 500k').length, 3);
});

test('a limit counts from the first reply until its reset, the two windows first; the account by its name, else by how it pays', () => {
  const limits = [{ kind: 'spend_limit', percent: 63.6, resetsAt: null }, { kind: 'seven_day', percent: 89.6, resetsAt: NOW + 1 }, { kind: 'five_hour', percent: 12, resetsAt: NOW }];
  const of = over => glanceOf({ ...PAUSED, limits, ...over });
  assert.deepEqual(of({}).limits, [{ label: '7d', percent: 90 }, { label: 'spend', percent: 64 }]);
  for (const none of [{ hasReply: false }, { account: { ...ACCOUNT, isRead: false } }, { account: null }]) assert.deepEqual(of(none).limits, []);
  const plan = account => of({ account }).account;
  assert.deepEqual(plan(ACCOUNT), { email: 'dev@example.com', color: ACCOUNT.color, plan: 'Max' });
  assert.deepEqual(plan({ ...ACCOUNT, plan: null, billing: 'stripe_subscription' }).plan, 'subscription');
  assert.deepEqual(plan({ ...ACCOUNT, email: null, plan: null, billing: null, hasLogin: false }), { email: null, color: 'gray', plan: 'no claude.ai login' });
  assert.deepEqual(plan(null), { email: null, color: 'gray', plan: null });
  assert.deepEqual([of({ engine: { ...ENGINE, effort: null } }).model, of({ engine: { model: null, effort: 'high' } }).model], [{ name: 'Opus 5.5', effort: null }, null]);
});

test('the branch by its name, a detached head by its commit; ahead and behind only of what is on the remote', () => {
  const branch = repo => glanceOf({ ...PAUSED, repo }).branch;
  const track = { upstream: 'origin/main', ahead: 2, behind: 0, isGone: false };
  assert.deepEqual(branch({ branch: 'main', track }), { name: 'main', track: { ahead: 2, behind: 0 } });
  for (const none of [null, { ...track, upstream: null }, { ...track, isGone: true }]) assert.deepEqual(branch({ branch: 'main', track: none }), { name: 'main', track: null });
  assert.deepEqual(branch({ branch: null, revision: 'a1b2c3d4e5f6', track: null }), { name: '@a1b2c3d', track: null });
  assert.equal(branch({ branch: null, revision: null, track: null }), null);
});

test('a plan’s figure and phase are those of this checkout, and only where its marks are kept', () => {
  const of = over => {
    const { title, figure, phase } = glanceOf({ ...PAUSED, shown: { ...PAUSED.shown, ...over } });
    return [title, figure === null ? null : `${figure.done} of ${figure.of}`, phase];
  };
  const { plan } = PAUSED.shown;
  assert.deepEqual(of({}), ['Export orders to CSV', '2 of 4', '3 Streaming writer']);
  assert.deepEqual(of({ stands: 'elsewhere', plan: { ...plan, worktree: '.claude/worktrees/x' } }), ['Export orders to CSV', null, null]);
  assert.deepEqual(of({ plan: { ...plan, marked: false } }), ['Export orders to CSV', null, null]);
  assert.deepEqual(of({ plan: { ...plan, marked: false }, note: null }).slice(1), ['2 of 4', '3 Streaming writer']);
  assert.deepEqual(of({ plan: { ...plan, phases: null, marked: false } }).slice(1), [null, null]);
  assert.deepEqual(of({ plan: { ...plan, phases: plan.phases.slice(2, 3), marked: false }, note: null }).slice(1), ['0 of 1', '3 Streaming writer']);
  assert.deepEqual(of({ plan: { ...plan, phases: plan.phases.map((one, i) => ({ ...one, done: i !== 2, ...(i === 2 ? { deferred: [1] } : {}) })) } }).slice(1), ['3 of 4', null]);
  assert.deepEqual(of({ plan: null, error: 'unreadable', last: plan }).slice(0, 2), ['Export orders to CSV', '2 of 4']);
  assert.deepEqual(of({ plan: null, error: 'not found', last: null }), ['2026-12-10-export-csv', null, null]);
  assert.equal(of({ plan: { ...plan, title: '' } })[0], '2026-12-10-export-csv');
});

test('nothing reaches the card with its control characters (G3.89)', () => {
  const bad = text => `\u001b[31m${text}\u0007‮`;
  const facts = {
    ...PAUSED,
    account: { ...ACCOUNT, email: bad('dev'), plan: bad('Max') },
    engine: { model: bad('m'), effort: bad('high') },
    limits: [{ kind: bad('spend'), percent: 5, resetsAt: null }],
    repo: { branch: bad('main'), track: null },
    landings: [other(bad('Import'), { state: 'not landed', why: bad('why') }, { piece: DP })],
  };
  for (const over of [
    { shown: { ...NO_NOTE, plan: { ...PAUSED.shown.plan, title: bad('T') } } },
    { shown: NO_NOTE, waiting: { counts: [[bad('shell'), 2]], kept: 0, shown: [{ kind: 'shell', name: bad('x'), age: '1m' }] } },
    { shown: NO_NOTE, items: [bad('item')] },
    { shown: NO_NOTE, next: { ...STEP, text: bad('step') } },
    { shown: null },
    { shown: null, landings: [], deferred: { items: 1, plans: 1 }, left: [bad('left')] },
    { shown: null, notes: [{ name: bad('note'), step: bad('step') }] },
    { shown: null, ...PAST, hand: { ...HAND, lacks: bad('asks') } },
  ]) assert.doesNotMatch(stripRows(glanceOf({ ...facts, ...over }), { columns: 200, maxRows: 4 }).map(textOf).join(''), /[\u0000-\u001f‮]|\[31m/, JSON.stringify(over).slice(0, 80));
});
