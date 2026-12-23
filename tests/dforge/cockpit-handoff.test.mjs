// The handoff that comes in time (plan 2026-12-20-2304-handoff-in-time): pure, no engine.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import { awayText, leftoverText, wakeText } from '../../plugins/dforge/hooks/cockpit/agents.mjs';
import { checkWords } from '../../plugins/dforge/hooks/cockpit/check.mjs';
import { ASKED_GAP, budgetWords, compactedWords, groupFiles, isNextTooBig, lacksRows, lacksWords, largestPhase, madeWork, marksMade, mendPrompt, noteLacks, phaseEndWords, phaseSizes, pieceOf, planIn, pressPrompt, promptWork, runLacks, secondWords, sizesFrom, sizesWords, transcriptWords, withPhase, workNamed, worksInWork } from '../../plugins/dforge/hooks/cockpit/handoff.mjs';
import { RUN_RULES, advance, decide, freshPrompt, goOn, newRun, rulesAgain, runFrom, stopRow, stopWords } from '../../plugins/dforge/hooks/cockpit/run.mjs';
import { handoffLines } from '../../plugins/dforge/hooks/cockpit/settings.mjs';
import { decideStart, decideStop } from '../../plugins/dforge/hooks/codex/run.mjs';

const NOW = 1_800_000_000_000;
const ROOT = 'D:/work/shop';
const FOLDER = 'docs/dforge/work/2026-05-02-0930-export';
const PLAN = `${FOLDER}/plan.md`;
const NOTE = `${FOLDER}/handoff.md`;

test('lines: they follow the setting and the window, and the second one gives way to compaction and a full context', () => {
  const tokens = (budget, window, compact = null) => {
    const { first, second } = handoffLines(budget, compact);
    return [first, second].map(one => (one === null ? null : (one * window) / 100));
  };
  assert.deepEqual(tokens(35, 1_000_000), [350_000, 450_000]);
  assert.deepEqual(tokens(35, 200_000), [70_000, 90_000]);
  assert.deepEqual(handoffLines(50, null), { first: 50, second: 60 });
  // Compaction before the second line, or at it: there is none.
  assert.deepEqual(handoffLines(35, 45), { first: 35, second: null });
  assert.deepEqual(handoffLines(35, 46), { first: 35, second: 45 });
  // The budget held under the compaction point leaves no room for a second line.
  assert.deepEqual(handoffLines(90, 80), { first: 75, second: null });
  // 95% and over is the full context's own rule.
  assert.deepEqual(handoffLines(80, null), { first: 80, second: 90 });
  assert.deepEqual(handoffLines(85, null), { first: 85, second: null });
  assert.deepEqual(handoffLines(90, null), { first: 90, second: null });
});

// ---- The note's check ----

const note = ({ where = `${ROOT} · dforge/export · abc1234`, resume = '**Resume:** with dforge:handoff.', plan = `- The plan: ${PLAN}`, body = '', next = "1. Phase 3, write the CSV writer's test." } = {}) =>
  ['# Export handoff 2 — 2026-05-02', ...(where === null ? [] : [`**Where:** ${where}`]), resume, '', '## Where things are', '', plan, body, '', '## Next', '', next, ''].join('\n');
const facts = over => ({ root: ROOT, branch: 'dforge/export', head: 'abc1234def567890abc1234def567890abc12345', note: NOTE, plan: PLAN, changes: [], ...over });
const lacks = (text, over) => noteLacks(text, facts(over));
const words = (text, over) => lacks(text, over).map(one => one.words);

test('note: one that has it all lacks nothing, its folder in any spelling', () => {
  assert.deepEqual(lacks(note()), []);
  assert.deepEqual(lacks(note({ where: 'd:\\Work\\Shop\\ · dforge/export · abc1234' })), []);
  assert.deepEqual(lacks(note({ where: '/d/work/shop · dforge/export · abc1234' })), [], "Git Bash's (plan 2026-12-22-2352-removing-pressing-showing, D4a, H3.17)");
  assert.deepEqual(lacks(note({ where: `${ROOT} · detached · abc1234` }), { branch: null }), []);
  assert.deepEqual(lacks(note({ where: `${ROOT} · dforge/export` }), { head: null }), [], 'a repository with no commit');
});

test('note: each part of the Where line, missing or wrong; a missing branch or commit alone is soft', () => {
  const cases = [
    [null, ['the folder', 'the branch', 'the commit'], false],
    ['D:/work/other · dforge/export · abc1234', ['the right folder'], false],
    ['/c/work/shop · dforge/export · abc1234', ['the right folder'], false],
    ['dforge/export · abc1234', ['the folder'], false],
    [`${ROOT} · abc1234`, ['the branch'], true],
    [`${ROOT} · dforge/export`, ['the commit'], true],
    [ROOT, ['the branch', 'the commit'], true],
    [`${ROOT} · main · abc1234`, ['the right branch'], false],
    [`${ROOT} · detached · abc1234`, ['the right branch'], false],
    [`${ROOT} · dforge/export · fff9999`, ['the right commit'], false],
  ];
  for (const [where, want, isSoft] of cases) {
    const gaps = lacks(note({ where }));
    assert.deepEqual([gaps.map(one => one.words), runLacks(gaps).isSoft], [want, isSoft], String(where));
    // The session is given the line as it has to be.
    assert.match(lacksRows(gaps), /^- its `\*\*Where:\*\*` line, which has to be: `\*\*Where:\*\* D:\/work\/shop · dforge\/export · abc1234`$/);
  }
});

test('note: the Resume line, the next step, the plan', () => {
  assert.deepEqual(words(note({ resume: '' })), ['the Resume line']);
  for (const next of ['', 'Go on.']) assert.deepEqual(words(note({ next })), ['the next step'], next);
  assert.deepEqual(words(note({ plan: '- Phase 3 is next.' })), ['the plan']);
  assert.deepEqual(words(note({ plan: '- The plan: `plan.md`, beside this note.' })), []);
  assert.deepEqual(words(note({ plan: '- The plan: D:\\work\\shop\\docs\\dforge\\work\\2026-05-02-0930-export\\plan.md' })), []);
  assert.deepEqual(words(note({ plan: '- The plan: docs/dforge/work/2026-05-01-1000-other/plan.md' })), ['the plan'], "another piece's plan");
  assert.deepEqual(words(note({ plan: '- The plan: docs/dforge/plans/2026-05-02-export.md' }), { note: 'docs/dforge/plans/2026-05-02-export.handoff.md', plan: 'docs/dforge/plans/2026-05-02-export.md' }), []);
});

test('note: with no plan it names a design.md, or holds the asks', () => {
  const talk = over => words(note({ plan: '', ...over }), { plan: null });
  assert.deepEqual(talk(), ['the asks']);
  assert.deepEqual(talk({ body: `The design: ${FOLDER}/design.md` }), []);
  assert.deepEqual(talk({ body: '## Asked\n\n1. Export to CSV.' }), []);
  assert.deepEqual(talk({ body: '**Asked:** 1. Export to CSV.' }), []);
  assert.deepEqual(talk({ body: '## Asked\n' }), ['the asks'], 'an empty heading');
});

test('note: every uncommitted file is named by its path, a folder it is in, or a file name of its own', () => {
  const changes = ['src/ui/run.mjs', 'src/view.mjs', 'assets/a.png.meta', 'assets/b.png.meta'];
  const left = (body, over) => lacks(note({ body }), { changes, ...over }).filter(one => one.kind === 'file').map(one => one.words);
  assert.deepEqual(left(''), changes);
  assert.deepEqual(left('Uncommitted: `src/ui/run.mjs`, src/view.mjs; everything in `assets`.'), []);
  assert.deepEqual(left('Uncommitted: src/ and the files in assets/.'), []);
  assert.deepEqual(left('Uncommitted: D:\\work\\shop\\src\\ui\\run.mjs, ./src/view.mjs:12, assets/*.meta.'), []);
  assert.deepEqual(left('Uncommitted: /d/work/shop/src/ui/run.mjs, `/d/work/shop/src/view.mjs`, /d/work/shop/assets/*.meta.'), []);
  assert.deepEqual(left('Uncommitted: /c/work/shop/src/view.mjs'), changes, 'of another drive');
  assert.deepEqual(left('Uncommitted: run.mjs, …/view.mjs and `assets/{a,b}.png.meta`.'), []);
  assert.deepEqual(left('Uncommitted: `src/{view,ui/run}.mjs`, `assets/`'), []);
  // A file of the same name elsewhere names none here, and a word of the text no folder.
  assert.deepEqual(left('Uncommitted: lib/run.mjs. The assets are done, and so is src.'), changes);
  // The path of one file names no other in its folder.
  assert.deepEqual(left('Uncommitted: assets/a.png.meta'), ['src/ui/run.mjs', 'src/view.mjs', 'assets/b.png.meta']);
  // Two changed files of one name: the name alone tells nothing.
  const two = ['a/index.ts', 'b/index.ts'];
  assert.deepEqual(left('Uncommitted: index.ts', { changes: two }), two);
  assert.deepEqual(left('Uncommitted: a/index.ts', { changes: two }), ['b/index.ts']);
  // What an engine keeps beside a file goes with it; a file that only starts like it does not.
  assert.deepEqual(left('Uncommitted: src/view.gd', { changes: ['src/view.gd', 'src/view.gd.uid', 'src/view.gdshader'] }), ['src/view.gdshader']);
  // A name with a space, and a new folder Git names whole.
  assert.deepEqual(left('Uncommitted: art/big tree (2).png, new/x.ts', { changes: ['art/big tree (2).png', 'new/'] }), []);
  assert.deepEqual(left('**Uncommitted:** nothing.', { changes: ['a.ts'] }), ['a.ts'], 'bold is no glob');
});

test('note: a path in a command names no file, under Commands or anywhere else', () => {
  const changes = ['src/ui/run.mjs', 'src/view.mjs', 'My Art/a b.png'];
  const left = (body, over) => lacks(note({ body, ...over }), { changes }).filter(one => one.kind === 'file').map(one => one.words);
  const none = [
    '## Commands\n\n- Tests: node --test src/ui/*.mjs, and `claude plugin validate src`\n- src/view.mjs',
    '## Commands\n\n```bash\n# the types, for src/\nnpx tsc -p src/\n```\n- src/',
    '## Commands, as typed\n\n### Tests\n\nnode src/view.mjs; src/ui/run.mjs',
    'Nothing is uncommitted: `node --test src/ui/*.mjs src/view.mjs` passes.',
    'Run `SCRATCH=C:/tmp bash src/check.sh src/ui`, `./go.sh src/`, `$env:A = 1; node src/` or `cd src/ui && ls`.',
    '```\n$ node --test src/ui/run.mjs\nnpx tsc \\\n  -p src/\n```',
    '   ~~~sh\n   node src/view.mjs\n   ~~~',
    '`git add "My Art/a b.png"`',
  ];
  for (const body of none) assert.deepEqual(left(body), changes, body);
  assert.deepEqual(left('', { next: '1. Run `node --test src/ui/*.mjs src/view.mjs`.' }), changes);
  // What is no command still names: a list in a fence, Git's own rows, a path with a space, several in one span.
  const all = [
    'Uncommitted, all mine:\n\n```\nsrc/ui/run.mjs\n M src/view.mjs\n?? My Art/a b.png\n```',
    '```\nmodified:   src/ui/run.mjs\nnew file:   src/view.mjs\n```\nand `My Art/a b.png`',
    '`src/ui/run.mjs src/view.mjs`, `My Art/`',
    '`M src/ui/run.mjs`, `run.mjs view.mjs`, `D:/work/shop/My Art/a b.png`',
    "## Commands\n\n`node src/`\n\n## Uncommitted\n\n- `src`, mine\n- My Art/a b.png, the owner's",
    'Run `node src/view.mjs`. Uncommitted: src/ui/run.mjs, `src/view.mjs`, My Art/a b.png.',
  ];
  for (const body of all) assert.deepEqual(left(body), [], body);
});

test('note: what only looks like a command still names its files', () => {
  const changes = ['scripts/a.sh', 'scripts/b.sh', 'src/a.ts'];
  const left = (text, over) => lacks(text, { changes, ...over }).filter(one => one.kind === 'file').map(one => one.words);
  const all = [
    '```\n- src/a.ts (mine)\n- scripts/a.sh\n- scripts/b.sh\n```',
    '`scripts/a.sh scripts/b.sh`, src/a.ts',
    '```\nscripts/a.sh  mine\nscripts/b.sh  mine\nsrc/a.ts\n```',
    "## Commands and files\n\n- scripts/, src/a.ts: the owner's",
    '## Commands\n\n```npm test```\n\n## Uncommitted\n\nscripts/, src/a.ts',
    'Checked: `node --test\nsrc/x.mjs` first, and src/a.ts is mine, `scripts/` too.',
    'One stray ` here.\n- `scripts/` and src/a.ts, mine, `node x.mjs` passes.',
  ];
  for (const body of all) assert.deepEqual(left(note({ body })), [], body);
  // A title that begins so is no Commands part.
  const titled = note({ body: 'Uncommitted: scripts/, src/a.ts' }).replace(/^# .*/, '# Commands in the pane handoff 2');
  assert.deepEqual(left(titled), []);
  // A command wrapped over two rows is one all the same, and so is a Commands part by any of its names.
  for (const body of ['`node --test scripts/*.sh\nsrc/a.ts` passes.', '## Commands:\n\nsrc/, scripts/', '## Commands (as typed)\n\nsrc/, scripts/']) assert.deepEqual(left(note({ body })), changes, body);
});

test("note: the plan's own files, the note and the owner's listed ones need no name", () => {
  const changes = [PLAN, NOTE, `${FOLDER}/evidence/a.txt`, 'notes/todo.md', 'drafts/x.md', 'src/a.ts'];
  const files = over => lacks(note(), { changes, ...over }).map(one => one.words);
  assert.deepEqual(files({ ownerFiles: ['notes/todo.md', 'drafts/'] }), ['src/a.ts']);
  // An attended build lists them in the plan's Log.
  const planText = "## Log\n\n- 2026-05-02: built here.\n- Owner's files: notes/todo.md, `drafts`\n";
  assert.deepEqual(files({ planText }), ['src/a.ts']);
  // A talk's own folder is its note's to point at.
  assert.deepEqual(lacks(note({ plan: `- ${FOLDER}/design.md` }), { plan: null, changes: [`${FOLDER}/design.md`, `${FOLDER}/mockups/a.html`] }), []);
});

test('note: outside Git only the folder, the plan or the asks, and the step count; with Git unread there is no answer', () => {
  const bare = { branch: undefined, head: null, changes: null };
  assert.deepEqual(lacks(note({ where: ROOT, resume: '' }), bare), []);
  assert.deepEqual(words(note({ where: null, resume: '', plan: '', next: '' }), bare), ['the folder', 'the plan', 'the next step']);
  assert.match(lacksRows(lacks(note({ where: null }), bare)), /`\*\*Where:\*\* D:\/work\/shop`$/);
  assert.equal(lacks(note({ where: null }), { changes: null }), null);
});

test('note: what it lacks is cut to three for the owner, and told whole to the session (UX-3)', () => {
  const gaps = lacks(note({ next: '', plan: '' }), { changes: ['a\u001b[2J.ts', 'b.ts', 'c.ts'] });
  assert.equal(lacksWords(gaps), 'a.ts, b.ts, c.ts, +2 more');
  assert.equal(lacksWords(gaps.slice(0, 2)), 'a.ts, b.ts');
  const rows = lacksRows(gaps);
  assert.match(rows, /does not name, by path or by folder \(in a command does not count\), with whose they are: a\.ts, b\.ts, c\.ts\n- the plan's path: docs\/dforge\/work\/2026-05-02-0930-export\/plan\.md\n- the next step/);
  assert.match(mendPrompt(NOTE, gaps), /^The next session of this auto run has not started: the handoff note docs\/.*handoff\.md lacks\n- uncommitted files[\s\S]*end your last message with the note's `Continue from …` line again\.$/);
  // A question of a run's last message goes into the note, once, and stops nothing (plan 2026-12-22-2351-runs-and-sessions, D4).
  const asked = mendPrompt(NOTE, [...gaps.slice(0, 1), ASKED_GAP]);
  assert.match(asked, /with whose they are: a\.ts\n- what your last message asks, which nobody reads: write it under the note's `## Open questions`, its options with the one you recommend first\nPut that in, change nothing else, commit nothing, and end /);
  assert.deepEqual(runLacks([ASKED_GAP]), { words: 'the question of its last message', isSoft: true });
  assert.deepEqual(runLacks([...gaps.slice(0, 1), ASKED_GAP]), { words: 'a.ts', isSoft: false });
  // The owner's press (D6): on its plan or on none, with what the note of the last press lacked and the transcript.
  const press = pressPrompt({ plan: PLAN, transcript: 'C:\\x\\s1.jsonl', gaps });
  assert.match(press, /^Hand off now, with dforge:handoff: [^\n]*\nIt is on the plan docs\/\S+plan\.md: commit what stands on its own/);
  // The reminder of the turn before may travel with it, and says not to hand off by itself.
  assert.match(press.split('\n')[0], /The owner pressed for it: that stands, whatever a reminder of the budget beside this says\.$/);
  assert.ok(press.includes(`The note before this one lacked\n${rows}\nAsk nothing: `));
  assert.match(press, /transcript, for the note: C:\/x\/s1\.jsonl$/);
  assert.equal(promptWork(press, ROOT), null, 'it starts no piece of work');
  const talk = pressPrompt({ plan: null });
  assert.match(talk, /\nIt is on no plan: commit nothing, /);
  assert.equal(/lacked|transcript/.test(talk), false);
  const many = lacks(note(), { changes: Array.from({ length: 130 }, (_, i) => `f${i}.ts`) });
  assert.match(lacksRows(many), /f99\.ts and 30 more$/);
  assert.equal(runLacks([]), null);
  assert.equal(runLacks(null), null);
  // The soft ones stay out of the words a run would stop with.
  assert.deepEqual(runLacks(lacks(note({ where: ROOT, next: '' }))), { words: 'the next step', isSoft: false });
});

// ---- The sizes of phases ----

test('size: a phase built over two sessions has the sum of both, and counts once it is done', () => {
  let kept = withPhase(undefined, { plan: PLAN, n: 1, tokens: 60_000, isDone: false });
  assert.equal(phaseSizes(kept), null);
  assert.equal(largestPhase(kept, PLAN), 0);
  kept = withPhase(kept, { plan: PLAN, n: 1, tokens: 30_000.4, isDone: true });
  assert.deepEqual(kept, [{ plan: PLAN, phases: { 1: { tokens: 90_000, done: true } } }]);
  kept = withPhase(kept, { plan: PLAN, n: 2, tokens: 20_000, isDone: true });
  assert.deepEqual(phaseSizes(kept), { count: 2, middle: 55_000, largest: 90_000 });
  kept = withPhase(kept, { plan: 'docs/dforge/work/b/plan.md', n: 1, tokens: 200_000, isDone: true });
  assert.deepEqual(phaseSizes(kept), { count: 3, middle: 90_000, largest: 200_000 });
  // The largest of this plan alone (D5).
  assert.equal(largestPhase(kept, PLAN), 90_000);
  assert.equal(largestPhase(kept, 'docs/dforge/work/c/plan.md'), 0);
});

test('size: nothing measured keeps nothing, twenty plans stay, and a stored value is checked', () => {
  assert.deepEqual(withPhase([], { plan: PLAN, n: 1, tokens: -5, isDone: true }), []);
  const half = withPhase([], { plan: PLAN, n: 1, tokens: 5, isDone: false });
  assert.equal(largestPhase(withPhase(half, { plan: PLAN, n: 1, tokens: 0, isDone: true }), PLAN), 5, 'done in a session with no reading');
  let kept = [];
  for (let i = 0; i < 25; i += 1) kept = withPhase(kept, { plan: `p${i}`, n: 1, tokens: 1000 + i, isDone: true });
  assert.deepEqual([kept.length, kept[0].plan, kept.at(-1).plan], [20, 'p5', 'p24']);
  assert.equal(withPhase(kept, { plan: 'p5', n: 2, tokens: 10, isDone: true }).at(-1).plan, 'p5', 'the plan in hand goes last');
  for (const bad of [null, 'x', [null, { plan: 3 }, { plan: 'a', phases: null }]]) assert.deepEqual(sizesFrom(bad), []);
  assert.deepEqual(sizesFrom([{ plan: 'a', phases: { 1: { tokens: 'x' }, y: { tokens: 1 }, 2: { tokens: 7, done: 1 } } }]), [{ plan: 'a', phases: { 2: { tokens: 7 } } }]);
});

test('size: the planner is told the middle and the largest', () => {
  assert.equal(sizesWords([], 1_000_000), null);
  const kept = [{ plan: 'a', phases: { 1: { tokens: 84_000, done: true }, 2: { tokens: 210_000, done: true }, 3: { tokens: 40_000, done: true } } }];
  assert.equal(sizesWords(kept, 1_000_000), "dforge: the last 3 phases built in this repository took 84k tokens in the middle and 210k at most (15% of this window is 150k). Size this plan's phases with that in mind.");
  assert.match(sizesWords([{ plan: 'a', phases: { 1: { tokens: 84_000, done: true } } }], null), /^dforge: the one phase built in this repository took 84k tokens in the middle and 84k at most\. Size/);
});

// ---- What a session is told ----

const told = over => ({ tokens: 360_000, line: 350_000, plan: null, isTerminal: true, isAttended: true, ...over });

test('budget: on a plan, on none, and beside another plan in flight, each in its own words', () => {
  assert.equal(
    budgetWords(told({ plan: 'CSV export' })),
    "dforge: the context is past the handoff budget (360k of 350k). Finish the phase in hand, commit it, run dforge:handoff and stop. When you write the note, dforge:handoff's note.md has what it holds.",
  );
  assert.match(budgetWords(told({ plan: 'CSV export', isVerify: true })), /Finish the step of Verify in hand, commit its fixes, run dforge:handoff and stop\./);
  // A fresh session would read the diff and every result again to write that one file (plan 2026-12-22-2351-runs-and-sessions, D6).
  assert.match(budgetWords(told({ plan: 'CSV export', isVerify: true })), / and stop\. When only the report is left, write it now instead, and stop\. When you write the note,/);
  for (const other of [told({ plan: 'CSV export' }), told(), told({ others: ['CSV export'] })]) assert.doesNotMatch(budgetWords(other), /report/);
  const talk = budgetWords(told());
  assert.match(talk, /\. Finish the step in hand, then say in one line that a handoff is due: `Hand off` in the cockpit or \/dforge:cockpit handoff does it in one press\. Do not hand off by yourself\.$/);
  for (const over of [{ isTerminal: false }, { isAttended: false }]) {
    const other = budgetWords(told(over));
    assert.match(other, /say in one line that a handoff is due and offer to run dforge:handoff\./);
    assert.doesNotMatch(other, /cockpit/, 'no control that is not there is named');
  }
  const beside = budgetWords(told({ others: ['CSV export', 'Login'] }));
  assert.match(beside, /If you are building or verifying "CSV export" or "Login", finish the phase in hand \(or the Verify step\), commit it, run dforge:handoff and stop\. If not, finish the step in hand, then say/);
  assert.match(budgetWords(told({ others: ['a', 'b', 'c'] })), /one of the 3 plans in flight here/);
});

test('lines: past the second one a build stops inside its phase, Verify has words of its own, a talk is reminded again', () => {
  const at = over => secondWords(told({ tokens: 455_000, line: 450_000, ...over }));
  assert.match(at({ plan: 'CSV export' }), /\(455k of 450k\)\. Stop inside the phase now, do not finish it: commit what stands on its own, .* name every other uncommitted file in the note and say whose it is, run dforge:handoff and stop\./);
  assert.match(at({ plan: 'CSV export', isVerify: true }), /Stop inside Verify now: commit its fixes, name in the note the gates and the findings that are done and those that are left/);
  assert.match(at(), /\. Again: finish the step in hand, then say in one line that a handoff is due/);
  assert.match(at({ others: ['CSV export'] }), /If you are building or verifying "CSV export": stop inside the phase now.* If not, finish the step in hand/);
});

test('D19: with no offer to a session on no plan it hears nothing at either line, and only what is meant for the plans beside it', () => {
  for (const words of [budgetWords, secondWords]) {
    const at = over => words(told({ isOffered: false, ...over }));
    assert.equal(at(), null, words.name);
    assert.match(at({ others: ['CSV export'] }), /"CSV export".*run dforge:handoff and stop\. If not, go on, and say nothing of a handoff\.$/, words.name);
    assert.equal(at({ plan: 'CSV export' }), words(told({ plan: 'CSV export' })), words.name);
  }
});

test('phase end: told when the largest phase of this plan would not fit under the budget any more, with both numbers', () => {
  assert.equal(isNextTooBig({ tokens: 60_000, largest: 20_000, line: 70_000 }), true);
  assert.equal(isNextTooBig({ tokens: 60_000, largest: 5_000, line: 70_000 }), false);
  assert.equal(isNextTooBig({ tokens: 50_000, largest: 20_000, line: 70_000 }), false, 'it still fits');
  assert.equal(isNextTooBig({ tokens: 60_000, largest: 0, line: 70_000 }), false, 'no phase measured');
  assert.match(phaseEndWords({ tokens: 60_000, largest: 20_000, line: 70_000 }), /the context is at 60k and the largest phase of this plan so far took 20k: one more like it would pass the handoff budget \(70k\)\. Commit this phase, start no other, run dforge:handoff and stop\./);
});

test('compaction: the paths of what the session was on, and nothing with none', () => {
  assert.equal(compactedWords({}), null);
  assert.equal(compactedWords({ plan: PLAN, note: NOTE }), `dforge: this conversation was compacted. Before you go on, read again what it was on: the plan ${PLAN}, the handoff note ${NOTE}.`);
  assert.match(compactedWords({ design: `${FOLDER}/design.md` }), /: the design docs\/dforge\/work\/2026-05-02-0930-export\/design\.md\.$/);
  assert.equal(transcriptWords('C:\\p\\a.jsonl'), "This conversation's transcript, for the note: C:/p/a.jsonl");
});

// ---- The auto run ----

const READY = `The phase stands.\n\nContinue from ${NOTE}: phase 3, the writer.`;
const run = over => ({ ...newRun({ plan: PLAN, owner: 's1', now: NOW, planned: 4, phasesDone: 1, head: 'aaa', ownerFiles: [] }), ...over });
const seen = over => ({ reason: 'answer', answer: READY, hasReport: false, limit: null, isContextFull: false, isNoteFresh: true, isMoved: false, phasesDone: 1, isBuilt: false, head: 'bbb', lacks: null, ...over });
const CUT = { isCut: true, phase: 2 };

test('cut: a hand-off inside a phase goes on with a commit or a written file, and counts against the phase, not as one that finished none', () => {
  const relay = { act: 'relay', isCut: true, cuts: { phase: 2, n: 1 } };
  assert.deepEqual(decide(run(), seen(CUT)), relay, 'a commit');
  assert.deepEqual(decide(run(), seen({ ...CUT, head: 'aaa', hasWritten: true })), relay, 'a file');
  assert.deepEqual(decide(run({ still: 1 }), seen(CUT)), { ...relay, still: 1 }, 'the count of the others stands');
  // A phase done on the way clears it.
  assert.deepEqual(decide(run({ still: 1, cuts: { phase: 2, n: 2 } }), seen({ ...CUT, phase: 3, phasesDone: 2 })), { act: 'relay', isCut: true, cuts: { phase: 3, n: 1 } });
  // An old note stops it as ever.
  assert.deepEqual(decide(run(), seen({ ...CUT, isNoteFresh: false })), { act: 'stop', kind: 'progress' });
  // Told to stop inside it, the session finished the phase after all: a hand-off like any other.
  assert.deepEqual(decide(run(), seen({ isCut: true, phase: null, phasesDone: 2 })), { act: 'relay' });
});

test('cut: two in a row that wrote nothing stop it, and so does the third of one phase', () => {
  const nothing = seen({ ...CUT, head: 'aaa' });
  const first = decide(run(), nothing);
  assert.deepEqual(first, { act: 'relay', isCut: true, idle: 1, cuts: { phase: 2, n: 1 } });
  const second = advance(run(), first, NOW, { session: 's2', phasesDone: 1, head: 'aaa' });
  assert.deepEqual(decide(second, nothing), { act: 'stop', kind: 'progress', why: 'idle' });
  const worked = advance(second, decide(second, seen(CUT)), NOW, { session: 's3', phasesDone: 1, head: 'bbb' });
  assert.deepEqual([worked.idle, worked.cuts], [undefined, { phase: 2, n: 2 }]);
  const third = decide(worked, seen({ ...CUT, head: 'ccc' }));
  assert.deepEqual(third, { act: 'stop', kind: 'progress', why: 'cuts', phase: 2 });
  const stopped = advance(worked, third, NOW);
  assert.equal(stopRow(stopped, NOW, ROOT).why, 'Auto run stopped: phase 2 filled three sessions.');
  assert.equal(stopWords(run({ state: 'stopped', kind: 'progress', why: 'idle' }), NOW), 'two sessions in a row stopped inside a phase and wrote nothing');
  // The owner's Go on starts the counts again, and the stop's phase is gone.
  const on = advance(stopped, { act: 'fresh' }, NOW, { session: 's4' });
  for (const key of ['cuts', 'idle', 'phase', 'why']) assert.equal(key in on, false, key);
});

test('cut: a plain hand-off keeps a phase\'s count until the phase is done', () => {
  const twice = run({ cuts: { phase: 2, n: 2 }, idle: 1, cutFiles: { phase: 2, ours: [], unknown: [] } });
  const still = advance(twice, decide(twice, seen()), NOW, { session: 's2', phasesDone: 1, head: 'bbb' });
  assert.deepEqual([still.still, still.cuts, 'idle' in still, 'cutFiles' in still], [1, { phase: 2, n: 2 }, false, false]);
  const done = advance(twice, decide(twice, seen({ phasesDone: 2 })), NOW, { session: 's2', phasesDone: 2, head: 'bbb' });
  assert.equal('cuts' in done, false);
});

test("cut: in Verify it is one of Verify's three", () => {
  const built = over => run({ phasesDone: 4, ...over });
  const at = over => seen({ isCut: true, phase: null, isBuilt: true, phasesDone: 4, ...over });
  assert.deepEqual(decide(built(), at()), { act: 'relay', after: 1, isCut: true });
  assert.deepEqual(decide(built(), at({ head: 'aaa' })), { act: 'relay', after: 1, isCut: true, idle: 1 });
  assert.deepEqual(decide(built({ after: 2 }), at()), { act: 'stop', kind: 'progress', why: 'verify' });
});

test('cut: the next session hears that it starts inside a phase, and whose the files are in three groups', () => {
  const at = cutFiles => run({ ownerFiles: ['2026.md'], cutFiles });
  const rows = freshPrompt(at({ phase: 2, ours: ['src/a.ts'], unknown: ['notes\u001b[2J.md'] }), NOTE).split('\n');
  assert.deepEqual(rows, [
    `Continue from ${NOTE} as an auto run (dforge:handoff, "Resume" and "In an auto run"). ${RUN_RULES}`,
    "These files have uncommitted changes of the owner's, made outside the run: 2026.md. List them in the plan's Log and leave them alone: commit your own files by name, `git add -- <files> && git commit -- <files>`, never `-A`, `.` or a folder, and never use `git stash`, `checkout .`, `restore .`, `reset --hard` or `clean` here.",
    "You start inside phase 2: the last session stopped in it at the handoff budget. Before you build, take up what it left as dforge:handoff's reconcile.md says. Its uncommitted files, beside the plan's own: src/a.ts.",
    "Uncommitted too, and not known whose: notes.md. The note says which of them are the run's. One it does not claim is the owner's: list it with theirs in the plan's Log and leave it alone.",
  ]);
  const verify = freshPrompt(at({ phase: null, ours: [], unknown: [] }), NOTE);
  assert.match(verify, /\nYou start inside Verify: .* Beside the plan's own files it left no uncommitted file that is surely its own\.$/);
  // A session that died after it: what nobody knows is still named ahead of "every other".
  const dead = freshPrompt({ ...at({ phase: 2, ours: ['src/a.ts'], unknown: ['x.md'] }), state: 'stopped', kind: 'closed' }, NOTE);
  assert.match(dead, /not known whose: x\.md[\s\S]*\nThe last session of this run ended early\./);
  assert.doesNotMatch(dead, /You start inside/);
});

test('cut: after a session that died no note tells whose the files are: what belongs to the phase in hand is taken up and not thrown away (F3.320)', () => {
  const dead = note => freshPrompt(run({ state: 'stopped', kind: 'closed', leftFiles: [], cutFiles: { phase: null, ours: [], unknown: ['src/half.ts'], isDead: true } }), note);
  const row = claims =>
    `\nUncommitted too, and not known whose: src/half.ts. Its last session died before it could say which are its own. One that belongs to the phase in hand by the plan's text${claims} is the run's: take it up, and throw none of it away. Any other is the owner's: list it with theirs in the plan's Log and leave it alone.\n`;
  assert.ok(dead(null).includes(row('')), dead(null));
  assert.ok(dead(NOTE).includes(row(', or that the note claims for the run,')), dead(NOTE));
});

test("cut: the files in three groups: the owner's stay out, the run's are what it wrote or was left, the rest nobody knows", () => {
  const changes = ['mine.md', 'src/a.ts', 'src/b.ts', 'out.txt', 'new/', 'drafts/x.md'];
  const known = { ownerFiles: ['mine.md', 'drafts/'], written: ['src/a.ts', 'mine.md', 'new/one.ts', 'gone.ts'], before: ['src/b.ts'] };
  assert.deepEqual(groupFiles(changes, known), { ours: ['src/a.ts', 'src/b.ts', 'new/one.ts'], unknown: ['out.txt', 'new/'] });
});

test('run: a lacking note is told once, and the second one of that session stops it', () => {
  const bad = { words: 'src/a.ts, the next step', isSoft: false };
  assert.deepEqual(decide(run(), seen({ lacks: bad })), { act: 'mend' });
  const asked = advance(run(), { act: 'mend' }, NOW + 1);
  assert.deepEqual([asked.mended, asked.state, asked.sessions.length], [true, 'running', 1]);
  assert.deepEqual(decide(asked, seen()), { act: 'relay', still: 1 }, 'mended');
  const stop = decide(asked, seen({ lacks: bad }));
  assert.deepEqual(stop, { act: 'stop', kind: 'note', reason: 'src/a.ts, the next step' });
  const stopped = advance(asked, stop, NOW);
  assert.equal(stopRow(stopped, NOW, ROOT).why, 'Auto run stopped: its handoff note lacks src/a.ts, the next step.');
  assert.deepEqual(goOn(stopped, { isTurnRunning: false, isSessionOpen: true }), { here: false, fresh: true });
  assert.equal('mended' in advance(stopped, { act: 'fresh' }, NOW, { session: 's2' }), false);
});

test('run: a lacking note: each session starts with a clean count, and a stop for its own reason comes first', () => {
  const bad = { words: 'the next step', isSoft: false };
  const asked = run({ mended: true });
  const next = advance(asked, decide(asked, seen({ phasesDone: 2 })), NOW, { session: 's2', phasesDone: 2, head: 'bbb' });
  assert.equal('mended' in next, false);
  assert.deepEqual(decide(next, seen({ lacks: bad, head: 'ccc' })), { act: 'mend' }, 'a later session is told anew');
  assert.deepEqual(decide(run(), seen({ lacks: bad, head: 'aaa' })), { act: 'stop', kind: 'progress' });
  assert.deepEqual(decide(run(), seen({ lacks: bad, hasReport: true })), { act: 'finish' });
  assert.deepEqual(decide(run(), seen({ ...CUT, lacks: bad })), { act: 'mend' }, 'a cut too');
});

test('run: a lacking note: a branch or a commit that is not there is asked for once and stops nothing', () => {
  const soft = { words: 'the commit', isSoft: true };
  assert.deepEqual(decide(run(), seen({ lacks: soft })), { act: 'mend' });
  assert.deepEqual(decide(run({ mended: true }), seen({ lacks: soft })), { act: 'relay', still: 1 });
});

test('run: one begun under an older dforge reads on, with none of the new fields', () => {
  const old = JSON.parse(JSON.stringify(run()));
  assert.deepEqual(runFrom(old, NOW), old);
  assert.deepEqual(decide(old, seen({ phasesDone: 2, lacks: undefined })), { act: 'relay' });
  assert.equal(freshPrompt(old, NOTE).split('\n').length, 1);
});

test('work: the pieces a call names, whole, in any spelling, and one named alone when the session is on it', () => {
  assert.deepEqual(workNamed(`sed -i s/a/b/ ${PLAN} && git add -A`), [FOLDER]);
  assert.deepEqual(workNamed(JSON.stringify(`D:\\\\work\\\\shop\\\\${FOLDER.replaceAll('/', '\\\\')}\\\\design.md`)), [FOLDER]);
  assert.deepEqual(workNamed('cat docs/dforge/plans/2026-05-01-a.md docs/dforge/plans/2026-05-01-b.handoff.md docs/dforge/plans/2026-05-01-c.verify.md'), ['a', 'b', 'c'].map(one => `docs/dforge/plans/2026-05-01-${one}.md`));
  assert.deepEqual(workNamed('ls docs/dforge/work/* docs/dforge/work/../x $D/plan.md'), []);
  assert.deepEqual(workNamed('cd x; sed -i s/a/b/ plan.md', FOLDER), [FOLDER]);
  for (const file of ['design.md', 'handoff.md', 'verify.md', 'deferred.md']) assert.deepEqual(workNamed(`cat > ${file}`, FOLDER), [FOLDER], file);
  assert.deepEqual(workNamed('cat my-plan.md plan.mdx', FOLDER), []);
  assert.deepEqual(workNamed('vi 2026-05-01-a.md', 'docs/dforge/plans/2026-05-01-a.md'), ['docs/dforge/plans/2026-05-01-a.md']);
  assert.equal(workNamed(Array.from({ length: 30 }, (_, n) => `docs/dforge/work/p${n}/`).join(' ')).length, 8);
});

test('a folder whose name the command builds is the new one in work/ that it names', () => {
  const made = 'd=docs/dforge/work/$(date +%Y-%m-%d-%H%M)-bag-discount; mkdir -p docs/dforge/work && mkdir "$d"';
  for (const text of [made, 'mkdir -p docs/dforge/work && mkdir "$d"', 'cd docs\\dforge\\work; mkdir $d', 'ls docs/dforge/work/']) assert.equal(worksInWork(text), true, text);
  for (const text of [`cat ${PLAN}`, `mkdir ${FOLDER}`, 'cd docs/dforge/workshop', 'ls docs/dforge/', '']) assert.equal(worksInWork(text), false, text);
  const before = ['2026-12-19-0900-tags'];
  assert.equal(madeWork(made, before, [...before, '2026-12-20-2353-bag-discount']), 'docs/dforge/work/2026-12-20-2353-bag-discount');
  // Another session's folder, made meanwhile, is not the command's.
  assert.equal(madeWork(made, before, [...before, '2026-12-20-2353-bag-discount', '2026-12-20-2353-opening-hours']), 'docs/dforge/work/2026-12-20-2353-bag-discount');
  assert.equal(madeWork('ls docs/dforge/work/', before, [...before, '2026-12-20-2353-opening-hours']), null);
  assert.equal(madeWork(made, before, before), null);
});

test('work: the piece a prompt starts on: a note, a plan or a design of this checkout, and no other words', () => {
  for (const text of [`Continue from ${ROOT}/${NOTE}: phase 3, write it.`, `Continue from ${NOTE} as an auto run (dforge:handoff).`, `Build ${PLAN} (dforge:using-dforge).`, `\`Continue from d:\\work\\shop\\${NOTE.replaceAll('/', '\\')}\``, `Plan ${FOLDER}/design.md part A with dforge:planning.`]) assert.equal(promptWork(text, ROOT), FOLDER, text);
  assert.equal(promptWork(`Continue from /d/work/shop/${NOTE}: phase 3, write it.`, ROOT), FOLDER);
  for (const text of [`Continue from D:/work/other/${NOTE}: x.`, `Continue from /c/work/shop/${NOTE}: x.`, `Close ${ROOT}/${PLAN}: merged.`, `Look at ${PLAN}`, 'Continue.', `Build it as ${PLAN} says`]) assert.equal(promptWork(text, ROOT), null, text);
  assert.equal(promptWork('Build docs/dforge/plans/2026-05-01-a.md (dforge:using-dforge).', ROOT), 'docs/dforge/plans/2026-05-01-a.md');
  // The name alone, as the cockpit's own lines say it: a folder in work/ has the hour in it, an older plan none.
  assert.equal(promptWork('Continue 2026-12-22-2351-runs-and-sessions', ROOT), 'docs/dforge/work/2026-12-22-2351-runs-and-sessions');
  assert.equal(promptWork('`Continue 2026-05-01-a.b`.', ROOT), 'docs/dforge/plans/2026-05-01-a.b.md');
  for (const text of ['Continue the plan', 'Continue 2026-05-01', 'Continue 2026-05-01-a and look at the tests', 'Look at 2026-05-01-a', 'Plan 2026-05-01-a']) assert.equal(promptWork(text, ROOT), null, text);
  assert.deepEqual([planIn(FOLDER), pieceOf(PLAN), planIn('docs/dforge/plans/a.md'), pieceOf('docs/dforge/plans/a.md')], [PLAN, FOLDER, 'docs/dforge/plans/a.md', 'docs/dforge/plans/a.md']);
});

test('work: the marks a change made', () => {
  const at = (...phases) => phases.map(([done, building], index) => ({ n: index + 1, done, building }));
  assert.deepEqual(marksMade(at([true, null], [false, null]), at([true, null], [false, 'abc1234'])), { begun: 2, ended: [] });
  assert.deepEqual(marksMade(at([true, null], [false, 'abc1234'], [false, null]), at([true, null], [true, null], [false, 'abc1235'])), { begun: 3, ended: [2] });
  assert.deepEqual(marksMade(at([true, null], [false, 'abc1234']), at([true, null], [false, 'abc1234'])), { begun: null, ended: [] });
  assert.deepEqual(marksMade(null, null), { begun: null, ended: [] });
  // A phase left out for an item ends too (plan 2026-12-22-0422-runs-to-the-end, D3).
  const left = [{ n: 1, done: false, building: null, deferred: [1] }];
  assert.deepEqual(marksMade(at([false, 'abc1234']), left), { begun: null, ended: [1] });
  assert.deepEqual(marksMade(left, left), { begun: null, ended: [] });
  assert.deepEqual(marksMade(left, at([true, null])), { begun: null, ended: [] }, 'it had ended');
});

test('compaction: no line of the cockpit starts one', () => {
  const folder = new URL('../../plugins/dforge/hooks/cockpit/', import.meta.url);
  for (const name of readdirSync(folder).filter(one => /\.(?:mjs|tsx)$/.test(one) && !/fixture|\.test\./.test(one))) {
    const text = readFileSync(new URL(name, folder), 'utf8');
    assert.doesNotMatch(text, /session\.compact\(|command:\s*'compact'|['"`]\/compact/, name);
  }
});

// ---- What dforge puts into a session by itself has an upper size, whatever the files that it quotes hold (plan 2026-12-22-2351-runs-and-sessions, D8a; B3.200) ----

const MOST = 25_000;
const SKILLS = 'C:/plugins/dforge/skills';
const manyFiles = n => Array.from({ length: n }, (_, i) => `packages/component-${String(i).padStart(4, '0')}/src/an-export-of-orders.ts`);
const manyLeft = {
  ...newRun({ plan: PLAN, owner: 's1', now: NOW, planned: 3, phasesDone: 0, head: 'abc1234', ownerFiles: manyFiles(1000) }),
  leftFiles: manyFiles(2000).slice(1000),
  cutFiles: { phase: 2, ours: manyFiles(3000).slice(2000), unknown: manyFiles(4000).slice(3000) },
};
const manySteps = Array.from({ length: 20 }, (_, i) => ({ n: i + 1, command: `npm run purge -- data/exports/${i}`, tool: null, words: [], times: 2, left: 1 }));
const manyGaps = [ASKED_GAP, ...manyFiles(1000).map(words => ({ kind: 'file', words, detail: words }))];
const longTitle = 'A title '.repeat(20_000);
const twoPlans = { tokens: 510_000, line: 500_000, plan: null, others: [longTitle, longTitle], isTerminal: true, isAttended: true };
const codex = {
  input: { session_id: 'S1', transcript_path: 'C:/codex/a.jsonl', cwd: ROOT, source: 'compact', last_assistant_message: 'x' },
  run: { session: 'S1', plan: `${ROOT}/${PLAN}`, transcript: 'C:/codex/a.jsonl', note: `${ROOT}/${NOTE}`, state: 'on', counted: 0, done: 0, noteText: null, lastReason: null },
  owner: { session: 'S1' },
  plan: '# Export\n\n**Approved:** 2026-12-22\n**Closed:** -\n\n## Phases\n\n### Phase 1: Parse\n',
  note: `# Export handoff 1\n\n## Next\n\n1. Phase 1, ${'write the parser; '.repeat(20_000)}\n`,
  reportExists: false,
};
/** Every text of dforge's own by what it says, built with much to name, and the words that its first row has whole. */
const SAID = {
  "a run's first prompt": [freshPrompt(manyLeft, NOTE, false, manySteps, null, null, SKILLS), RUN_RULES],
  "a run's rules after a compaction": [rulesAgain(manyLeft, { approvals: manySteps, skills: SKILLS }), RUN_RULES],
  'a note that is sent back': [mendPrompt(NOTE, manyGaps), `the handoff note ${NOTE} lacks`],
  'Hand off after a note that lacked something': [pressPrompt({ plan: PLAN, transcript: 'C:/t.jsonl', gaps: manyGaps }), 'start nothing else'],
  'the lines of a plan that are not read': [checkWords(PLAN, manyFiles(1000).map((words, line) => ({ line, words, isOwners: line % 2 === 0 }))), 'Put them right when the file is otherwise done'],
  'the commands that still run': [leftoverText(manyFiles(100).map((name, i) => ({ id: `b${i}`, name: name.repeat(100), since: 0 })), 60_000), 'these commands of yours still run'],
  'past the budget, with plans in flight': [budgetWords(twoPlans), 'finish the phase in hand'],
  'far past the budget, with plans in flight': [secondWords(twoPlans), 'stop inside the phase now'],
  'after a compaction': [compactedWords({ plan: PLAN, note: NOTE, design: `${FOLDER}/design.md` }), 'read again what it was on'],
  'a wake-up': [wakeText(manyFiles(1000).map(() => ({ kind: 'shell' })), 3_000_000), 'do not stop, restart, change or commit anything'],
  'an owner who is away': [awayText(3_000_000, true), 'Run dforge:handoff now'],
  "Codex, at a turn's end": [decideStop(codex).answer.reason, 'End your turn only with the report written'],
  'Codex, after a compaction': [decideStart(codex).answer.hookSpecificOutput.additionalContext, `dforge auto run of ${ROOT}/${PLAN}`],
};
for (const [what, [text, words]] of Object.entries(SAID)) {
  test(`size: ${what} stays below 25,000 characters however much there is to name, its first row whole (B3.200)`, () => {
    assert.ok(text.length < MOST, `${text.length} characters`);
    assert.ok(text.split('\n')[0].includes(words), text.split('\n')[0]);
  });
}
