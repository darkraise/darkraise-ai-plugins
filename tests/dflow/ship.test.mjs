import assert from 'node:assert/strict';
import test from 'node:test';
import { parseBoard } from '../../plugins/dflow/lib/board.mjs';
import { parsePlan } from '../../plugins/dflow/lib/plan.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { PLAN, PLAN_FILE, dflow, git, makeProject, read, write } from './helpers.mjs';

const UI_PLAN = PLAN.replace('- A1:', '- A2 UI: the meter turns red below 10%\n- A3 UI visual: the meter fills the bar\n- A1:')
  .replace('**Docs:** none — the fixture has no living docs', '**Docs:** project.md, decisions.md')
  .replace('## Tasks', '## UI\n\n- Meter: empty, loading, error and filled states.\n\n## Tasks');

function buildAll(root) {
  for (const name of ['verify1.mjs', 'verify2.mjs', 'check.mjs']) write(root, name, '\n');
  write(root, 'src/limit.mjs', 'export const a = 1;\n');
  git(root, 'add', 'src');
  assert.equal(dflow(root, ['done', '1', '-m', 'feat: parse']).status, 0);
  write(root, 'src/meter.mjs', 'export const b = 2;\n');
  git(root, 'add', 'src');
  assert.equal(dflow(root, ['done', '2', '-m', 'feat: draw']).status, 0);
}

test('ship --check names every unmet condition', t => {
  const root = makeProject(t, { plan: UI_PLAN, config: { gates: [{ name: 'test', cmd: 'node suite.mjs' }] } });
  let check = dflow(root, ['ship', '--check']);
  assert.equal(check.status, 1);
  assert.match(check.stdout, /not every task is done: Task 1, Task 2/);

  buildAll(root);
  check = dflow(root, ['ship', '--check']);
  assert.deepEqual(check.stdout.trim().split('\n'), [
    'Not done: 5 condition(s) of the definition of done are unmet.',
    '- A2 (UI) has no proof; drive it in the running app and record it with `dflow proof A2`',
    '- A3 (UI) has no proof; drive it in the running app and record it with `dflow proof A3`',
    '- no review is recorded; this diff needs tier 0 (/dflow:review)',
    '- Docs names project.md, but this branch does not change it',
    '- Docs names decisions.md, but the plan log has no `D:` line to promote and the file is unchanged',
    'Not yet run, `dflow ship` runs them: the gates: test; A1: `node check.mjs`',
  ]);
});

test('a proof is of a commit, needs text unless visual, and goes stale when a UI file changes', t => {
  const root = makeProject(t, { plan: UI_PLAN });
  buildAll(root);
  write(root, 'shot.png', 'png');
  assert.match(dflow(root, ['proof', 'A1', '--shot', 'shot.png']).stderr, /A1 is not a UI line/);
  assert.match(dflow(root, ['proof', 'A2', '--shot', 'shot.png']).stderr, /proven on text/);
  assert.match(dflow(root, ['proof', 'A2', '--shot', 'none.png', '--text', 'x']).stderr, /no screenshot/);
  write(root, 'src/meter.mjs', 'export const b = 3;\n');
  assert.match(dflow(root, ['proof', 'A3', '--shot', 'shot.png']).stderr, /uncommitted changes/);
  git(root, 'commit', '-q', '-am', 'fix: meter');

  assert.match(dflow(root, ['proof', 'A2', '--shot', 'shot.png', '--text', 'meter has class "low"']).stdout, /^A2 proven at [0-9a-f]{7}: \.dflow\/proof\/2026-11-12-meter\/A2\.png/);
  assert.equal(dflow(root, ['proof', 'A3', '--shot', 'shot.png']).status, 0);
  assert.equal(dflow(root, ['proof', '--list']).status, 0);

  write(root, 'tests/meter.test.mjs', 'assert.ok(1);\n');
  git(root, 'add', '-A', 'tests');
  git(root, 'commit', '-q', '-m', 'test: meter');
  assert.equal(dflow(root, ['proof', '--list']).status, 0, 'a test-only commit leaves the proof valid');

  write(root, 'src/meter.mjs', 'export const b = 4;\n');
  git(root, 'commit', '-q', '-am', 'fix: meter again');
  const stale = dflow(root, ['proof', '--list']);
  assert.equal(stale.status, 1);
  assert.match(stale.stdout, /^A2 stale \(changed since: src\/meter\.mjs\)/m);
});

test('a proof refuses an untracked file but not a draft under docs/dflow', t => {
  const root = makeProject(t, { plan: UI_PLAN });
  buildAll(root);
  write(root, 'shot.png', 'png');
  write(root, 'docs/dflow/my notes ü.md', 'draft\n');
  write(root, 'src/extra.mjs', 'export const c = 3;\n');
  assert.match(dflow(root, ['proof', 'A3', '--shot', 'shot.png']).stderr, /uncommitted changes/);
  fs.rmSync(path.join(root, 'src/extra.mjs'));
  assert.equal(dflow(root, ['proof', 'A3', '--shot', 'shot.png']).status, 0);
});

test('ship runs gates and acceptance, promotes the log, closes the plan and the board row', t => {
  const root = makeProject(t, { config: { gates: [{ name: 'test', cmd: 'node suite.mjs' }] }, plan: PLAN.replace('**Docs:** none — the fixture has no living docs', '**Docs:** decisions.md, gotchas.md') });
  buildAll(root);
  dflow(root, ['log', '1', 'D', 'a parser function, not a class, because there is one call site']);
  dflow(root, ['log', '-', 'G', 'the suite needs TZ=UTC or the date tests fail']);
  git(root, 'commit', '-q', '-am', 'docs: log decisions');
  dflow(root, ['review', 'record', '--tier', '0']);

  write(root, 'suite.mjs', 'process.exit(1)\n');
  write(root, 'check.mjs', 'process.exit(1)\n');
  let shipped = dflow(root, ['ship']);
  assert.equal(shipped.status, 1);
  assert.match(shipped.stdout, /- a gate fails/);
  assert.match(shipped.stdout, /- A1 fails: `node check\.mjs` exited 1/);
  assert.equal(parsePlan(read(root, PLAN_FILE)).fields.shipped, undefined);

  write(root, 'suite.mjs', '\n');
  write(root, 'check.mjs', '\n');
  const check = dflow(root, ['ship', '--check']);
  assert.equal(check.status, 0);
  assert.match(check.stdout, /^Nothing is unmet at [0-9a-f]{7}\. `dflow ship` still has to run: the gates: test; A1: `node check\.mjs`/);
  shipped = dflow(root, ['ship']);
  assert.equal(shipped.status, 0, shipped.stdout + shipped.stderr);
  assert.match(shipped.stdout, /^Shipped docs\/dflow\/plans\/2026-11-12-meter\.md at [0-9a-f]{7}; promoted 1 decision\(s\) to decisions\.md and 1 gotcha\(s\) to gotchas\.md\. Board row 1 is done\./m);
  assert.match(shipped.stdout, /- a parser function, not a class/);
  assert.match(shipped.stdout, /open a pull request, or merge into main/);

  assert.match(read(root, 'docs/dflow/decisions.md'), /## D-2026-11-12-meter\/1 · 2026-11-12\n\na parser function, not a class, because there is one call site\n\nSource: plans\/2026-11-12-meter\.md, Task 1\n$/);
  assert.match(read(root, 'docs/dflow/gotchas.md'), /- the suite needs TZ=UTC or the date tests fail \(plans\/2026-11-12-meter\.md, 2026-11-12\)\n$/);
  assert.equal(parsePlan(read(root, PLAN_FILE)).fields.shipped, '2026-11-12');
  const row = parseBoard(read(root, 'docs/dflow/board.md')).rows[0];
  assert.deepEqual([row.state, row.note], ['done', 'shipped 2026-11-12']);
  assert.equal(git(root, 'log', '-1', '--format=%s'), 'docs(dflow): ship 2026-11-12-meter');
  assert.match(dflow(root, ['status']).stdout, /no active plan/);
});

test('an Acceptance line changed after approval stops ship until the owner\'s agreement is logged', t => {
  const root = makeProject(t);
  buildAll(root);
  write(root, PLAN_FILE, read(root, PLAN_FILE).replace('- A1: `node check.mjs` passes', '- A1: `true` passes'));
  git(root, 'commit', '-q', '-am', 'docs: loosen A1');
  dflow(root, ['review', 'record', '--tier', '0']);
  let check = dflow(root, ['ship', '--check']);
  assert.equal(check.status, 1);
  assert.match(check.stdout, /- Acceptance A1 changed after approval with no record of the owner agreeing \(was: `node check\.mjs` passes; now: `true` passes\)/);
  assert.match(dflow(root, ['status']).stdout, /^Check {3}Acceptance A1 changed after approval/m);
  assert.match(dflow(root, ['review', 'pack']).stdout, /Acceptance A1 changed after approval WITHOUT a record of the owner agreeing/);

  dflow(root, ['log', '-', 'A', 'A1: the owner agreed to drop the check script; it now runs `true`']);
  git(root, 'commit', '-q', '-am', 'docs: log the owner decision');
  check = dflow(root, ['ship', '--check']);
  assert.equal(check.status, 0, check.stdout);
});

test('an open blocking finding or a review below the needed tier stops ship', t => {
  const root = makeProject(t, { plan: PLAN.replace('**Risk:** none', '**Risk:** security') });
  buildAll(root);
  dflow(root, ['review', 'add', '--file', 'src/meter.mjs', '--line', '1', '--severity', 'blocking', '--claim', 'c', '--breaks', 'b', '--cmd', 'false']);
  const check = dflow(root, ['ship', '--check']);
  assert.match(check.stdout, /no review is recorded; this diff needs tier 2/);
  assert.match(check.stdout, /1 blocking finding\(s\) are open: F1/);
});

function readyToShip(t, options) {
  const root = makeProject(t, options);
  buildAll(root);
  dflow(root, ['review', 'record', '--tier', '0']);
  return root;
}

test('a refused closing commit leaves the plan unshipped and every file as it was', t => {
  const root = readyToShip(t, { plan: PLAN.replace('**Docs:** none — the fixture has no living docs', '**Docs:** decisions.md') });
  dflow(root, ['log', '1', 'D', 'a function, not a class']);
  git(root, 'commit', '-q', '-am', 'docs: log');
  dflow(root, ['review', 'record', '--tier', '0']);
  write(root, '.git/hooks/pre-commit', '#!/bin/sh\necho refused by the hook >&2\nexit 1\n');
  fs.chmodSync(path.join(root, '.git/hooks/pre-commit'), 0o755);
  const before = [PLAN_FILE, 'docs/dflow/board.md', 'docs/dflow/decisions.md'].map(file => read(root, file));
  const shipped = dflow(root, ['ship']);
  assert.equal(shipped.status, 1);
  // Git for Windows warns about line endings before the hook's own output.
  assert.match(shipped.stdout, /closing commit failed, so the plan is not shipped and nothing was changed:\n(?:.*\n)*refused by the hook$/m);
  assert.deepEqual([PLAN_FILE, 'docs/dflow/board.md', 'docs/dflow/decisions.md'].map(file => read(root, file)), before);
  assert.equal(git(root, 'status', '--porcelain', '--untracked-files=no'), '');
  fs.rmSync(path.join(root, '.git/hooks/pre-commit'));
  assert.equal(dflow(root, ['ship']).status, 0);
});

test('ship commits only what it wrote, and a draft of other work does not block it', t => {
  const root = readyToShip(t);
  write(root, 'docs/dflow/plans/2026-11-13-draft.md', '# Draft\n\n**Branch:** feat/later\n**Goal:** …\n');
  write(root, 'docs/dflow/scratch.md', 'notes\n');
  const shipped = dflow(root, ['ship']);
  assert.equal(shipped.status, 0, shipped.stdout);
  assert.deepEqual(git(root, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort(), ['docs/dflow/board.md', PLAN_FILE]);
  assert.match(git(root, 'status', '--porcelain'), /\?\? docs\/dflow\/plans\/2026-11-13-draft\.md/);
});

test('a task ticked by hand is done, and ship raises no unrecorded-tick problem', t => {
  const root = makeProject(t);
  write(root, PLAN_FILE, read(root, PLAN_FILE).replaceAll('- [ ]', '- [x]'));
  git(root, 'commit', '-q', '-am', 'docs: tick by hand');
  dflow(root, ['review', 'record', '--tier', '0']);
  const status = JSON.parse(dflow(root, ['status', '--json']).stdout);
  assert.deepEqual(status.plan.tasks.map(task => task.state), ['done', 'done']);
  assert.deepEqual(status.checks, []);
  const checked = dflow(root, ['ship', '--check']);
  assert.doesNotMatch(checked.stdout + checked.stderr, /ticked without/);
});

test('an untracked file outside docs/dflow stops ship, and a gate pass beside it is dirty', t => {
  const root = readyToShip(t, { config: { gates: [{ name: 'test', cmd: 'node suite.mjs' }] } });
  write(root, 'suite.mjs', '\n');
  write(root, 'src/helper.mjs', 'export const h = 1;\n');
  assert.equal(dflow(root, ['gate']).status, 0);
  assert.equal(JSON.parse(dflow(root, ['status', '--json']).stdout).gates.stale, true);
  const check = dflow(root, ['ship', '--check']);
  assert.equal(check.status, 1);
  assert.match(check.stdout, /uncommitted changes: src\/helper\.mjs/);
});

test('a commit made while ship runs its checks stops ship before the closing commit', t => {
  const root = readyToShip(t);
  write(root, 'check.mjs', 'import { execFileSync } from \'node:child_process\';\nexecFileSync(\'git\', [\'commit\', \'-q\', \'--allow-empty\', \'-m\', \'chore: during ship\']);\n');
  const shipped = dflow(root, ['ship']);
  assert.equal(shipped.status, 1, shipped.stdout);
  assert.match(shipped.stdout, /- the head commit moved while ship ran its checks/);
  assert.equal(parsePlan(read(root, PLAN_FILE)).fields.shipped, undefined);
  assert.equal(git(root, 'log', '-1', '--format=%s'), 'chore: during ship');
  assert.equal(JSON.parse(read(root, '.dflow/state.json')).plans['2026-11-12-meter'].acceptance?.A1, undefined);
});

test('a rebase onto the default branch does not count its changes as made after the review', t => {
  const root = readyToShip(t);
  git(root, 'switch', '-q', 'main');
  write(root, 'other.txt', 'main moved\n');
  git(root, 'add', 'other.txt');
  git(root, 'commit', '-q', '-m', 'chore: main moves');
  git(root, 'switch', '-q', 'feat/x');
  git(root, 'rebase', '-q', 'main');
  const check = dflow(root, ['ship', '--check']);
  assert.equal(check.status, 0, check.stdout);
});

test('the screenshot being recorded does not make the tree dirty for its own proof', t => {
  const root = makeProject(t, { plan: UI_PLAN });
  buildAll(root);
  write(root, 'capture.png', 'png');
  const proven = dflow(root, ['proof', 'A2', '--shot', 'capture.png', '--text', 'meter is red']);
  assert.equal(proven.status, 0, proven.stderr);
});

test('a file put back to the base after the review still counts as changed since it', t => {
  const root = readyToShip(t);
  git(root, 'rm', '-q', 'src/meter.mjs');
  git(root, 'commit', '-q', '-m', 'refactor: drop the meter');
  const check = dflow(root, ['ship', '--check']);
  assert.equal(check.status, 1, check.stdout);
  assert.match(check.stdout, /1 file\(s\) changed after the recorded review \(src\/meter\.mjs\)/);
});

test('a review or a proof of a commit git no longer has counts as stale', t => {
  const root = makeProject(t, { plan: UI_PLAN });
  buildAll(root);
  write(root, 'shot.png', 'png');
  assert.equal(dflow(root, ['proof', 'A2', '--shot', 'shot.png', '--text', 'meter is red']).status, 0);
  dflow(root, ['review', 'record', '--tier', '0']);
  git(root, 'commit', '-q', '--amend', '-m', 'feat: draw the meter');
  git(root, 'reflog', 'expire', '--expire=now', '--all');
  git(root, 'gc', '-q', '--prune=now');
  const check = dflow(root, ['ship', '--check']);
  assert.equal(check.status, 1);
  assert.match(check.stdout, /- the recorded review is of [0-9a-f]{7}, which git cannot compare with HEAD/);
  assert.match(check.stdout, /- A2 \(UI\) was proven at [0-9a-f]{7}, which git cannot compare with HEAD/);
  assert.match(dflow(root, ['proof', '--list']).stdout, /^A2 stale \(its commit cannot be compared with HEAD\)/m);
});

test('code committed after the review, and a gate that passed on uncommitted changes, both stop ship', t => {
  const root = readyToShip(t, { config: { gates: [{ name: 'test', cmd: 'node suite.mjs' }] } });
  write(root, 'suite.mjs', '\n');
  write(root, 'src/meter.mjs', 'export const b = 99;\n');
  assert.equal(dflow(root, ['gate']).status, 0);
  git(root, 'checkout', '-q', '--', 'src/meter.mjs');
  assert.match(dflow(root, ['ship', '--check']).stdout, /still has to run: the gates: test/);

  write(root, 'src/meter.mjs', 'export const b = 3;\n');
  git(root, 'commit', '-q', '-am', 'fix: meter');
  const check = dflow(root, ['ship', '--check']);
  assert.equal(check.status, 1);
  assert.match(check.stdout, /1 file\(s\) changed after the recorded review \(src\/meter\.mjs\); review them and run `dflow review record` again/);
  dflow(root, ['review', 'record', '--tier', '0']);
  assert.equal(dflow(root, ['ship']).status, 0);
});

test('ship runs nothing slow while a cheap condition is unmet, and nothing twice once it holds', t => {
  const cmd = 'node -e "require(\'fs\').appendFileSync(\'.dflow/runs\', \'x\')"';
  const root = makeProject(t, {
    config: { gates: [{ name: 'test', cmd }] },
    plan: PLAN.replace('- A1: `node check.mjs` passes', `- A1: \`${cmd}\` passes\n- A4: \`node check.mjs\` passes`),
  });
  buildAll(root);
  write(root, 'check.mjs', 'import fs from \'node:fs\';\nfs.appendFileSync(\'.dflow/checks\', \'x\');\n');
  const runs = name => (fs.existsSync(path.join(root, '.dflow', name)) ? read(root, `.dflow/${name}`).length : 0);

  const early = dflow(root, ['ship']);
  assert.equal(early.status, 1);
  assert.match(early.stdout, /- no review is recorded/);
  assert.match(early.stdout, /^Not yet run, `dflow ship` runs them: the gates: test; A1: /m);
  assert.equal(runs('runs'), 0, 'no gate ran for a plan that could not ship');

  dflow(root, ['review', 'record', '--tier', '0']);
  assert.equal(dflow(root, ['gate']).status, 0);
  dflow(root, ['log', '-', 'N', 'a note that changes no code']);
  git(root, 'commit', '-q', '-am', 'docs: log a note');
  const shipped = dflow(root, ['ship']);
  assert.equal(shipped.status, 0, shipped.stdout + shipped.stderr);
  assert.match(shipped.stdout, /^held  A1: .* passed as the gate test$/m);
  assert.deepEqual([runs('runs'), runs('checks')], [1, 1], 'the gate ran once, before the docs commit, and its command was not run again for A1');
});

test('an acceptance command takes the gate default budget', t => {
  const root = readyToShip(t, { config: { gateTimeout: 1 } });
  write(root, 'check.mjs', 'setTimeout(() => {}, 20000);\n');
  const shipped = dflow(root, ['ship']);
  assert.equal(shipped.status, 1, shipped.stdout);
  assert.match(shipped.stdout, /A1 fails: `node check\.mjs` timed out after 1s/);
});

test('an untagged plan ships through its final gates', t => {
  const root = readyToShip(t, { config: { gates: [{ name: 'e2e', cmd: 'node suite.mjs', when: 'final' }] } });
  write(root, 'suite.mjs', 'import fs from "node:fs"; fs.writeFileSync(".dflow/e2e-ran", "1");\n');
  const shipped = dflow(root, ['ship']);
  assert.equal(shipped.status, 0, shipped.stdout);
  assert.ok(fs.existsSync(path.join(root, '.dflow/e2e-ran')));
});

test('a plan approved without an Asked line still ships', t => {
  const root = readyToShip(t);
  write(root, PLAN_FILE, read(root, PLAN_FILE).replace(/^\*\*Asked:\*\*.*\n/m, ''));
  git(root, 'commit', '-q', '-am', 'docs: a 1.x plan has no Asked line');
  dflow(root, ['review', 'record', '--tier', '0']);
  const checked = dflow(root, ['ship', '--check']);
  assert.equal(checked.status, 0, checked.stdout);
  assert.doesNotMatch(checked.stdout, /Asked/);
});

const TAGGED = rows => `# board\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n${rows.map(row => `| ${row.join(' | ')} |`).join('\n')}\n`;
const M1 = TAGGED([['1', '[M1] Meter', '-', 'It works', 'open', '-'], ['2', '[M1] Gauge', '-', 'It works', 'open', '-']]);
const rowsOf = text => parseBoard(text).rows.map(({ line, ...row }) => JSON.stringify(row));
const carries = root => /^carried/m.test(dflow(root, ['review', 'pack']).stdout);

test('a small plan on a milestone with another open row carries: no review, its range recorded, only its row changed', t => {
  const root = makeProject(t, { board: M1, config: { gates: [{ name: 'e2e', cmd: 'node suite.mjs', when: 'final' }] } });
  write(root, 'suite.mjs', 'import fs from "node:fs"; fs.writeFileSync(".dflow/e2e-ran", "1");\n');
  buildAll(root);
  const base = git(root, 'merge-base', 'HEAD', 'main');
  assert.equal(carries(root), true);
  assert.equal(fs.existsSync(path.join(root, '.dflow/review/2026-11-12-meter/pack.md')), false);
  const shipped = dflow(root, ['ship']);
  assert.equal(shipped.status, 0, shipped.stdout);
  assert.equal(fs.existsSync(path.join(root, '.dflow/e2e-ran')), false);
  const plan = parsePlan(read(root, PLAN_FILE));
  assert.deepEqual([plan.fields.range, plan.fields.carried], [`base ${base}; src/limit.mjs, src/meter.mjs`, 'yes']);
  const before = rowsOf(git(root, 'show', `${base}:docs/dflow/board.md`));
  const after = rowsOf(read(root, 'docs/dflow/board.md'));
  assert.deepEqual(after.map((row, index) => row !== before[index]), [true, false]);
  assert.equal(parseBoard(read(root, 'docs/dflow/board.md')).rows[0].note, `unreviewed ${base.slice(0, 7)}`);
  assert.deepEqual(JSON.parse(dflow(root, ['status', '--json']).stdout).carried.map(entry => entry.row), [1]);
});

test('a plan with a risk, the last open row of its milestone, or an untagged plan does not carry', t => {
  const cases = [
    { board: M1, plan: PLAN.replace('**Risk:** none', '**Risk:** security') },
    { board: TAGGED([['1', '[M1] Meter', '-', 'It works', 'open', '-'], ['2', '[M1] Gauge', '-', 'It works', 'done', 'shipped 2026-11-01']]) },
    {},
  ];
  for (const options of cases) {
    const root = makeProject(t, options);
    buildAll(root);
    assert.equal(carries(root), false, JSON.stringify(options).slice(0, 80));
    assert.match(dflow(root, ['ship']).stdout, /no review is recorded/);
  }
});

test('the lines of the milestone\'s carried plans count toward the minimum', t => {
  const other = 'docs/dflow/plans/2026-11-01-other.md';
  const root = makeProject(t, {
    board: TAGGED([['1', '[M1] Meter', '-', 'It works', 'open', '-'], ['2', '[M1] Other', other, 'It works', 'done', 'unreviewed 0000000'], ['3', '[M1] Third', '-', 'It works', 'open', '-']]),
    onMain: main => {
      const base = git(main, 'rev-parse', 'HEAD');
      write(main, 'other.txt', `${Array.from({ length: 390 }, (_, index) => `line ${index}`).join('\n')}\n`);
      write(main, other, `${PLAN.replace('**Board:** 1', '**Board:** 2').replace('# Rate-limit meter', '# Other')}`.replace('**Risk:** none', `**Risk:** none\n**Approved:** 2026-11-01\n**Shipped:** 2026-11-01\n**Range:** base ${base}; other.txt\n**Carried:** yes`));
      git(main, 'add', '-A');
      git(main, 'commit', '-q', '-m', 'feat: other');
    },
  });
  write(root, 'src/limit.mjs', `${Array.from({ length: 30 }, (_, index) => `export const a${index} = ${index};`).join('\n')}\n`);
  git(root, 'add', 'src');
  assert.equal(dflow(root, ['done', '1', '-m', 'feat: parse']).status, 0);
  write(root, 'src/meter.mjs', '1\n');
  git(root, 'add', 'src');
  assert.equal(dflow(root, ['done', '2', '-m', 'feat: draw']).status, 0);
  assert.equal(carries(root), false);
});

// A plan that shipped carried on the default branch: it changed `file` from
// the head it started at, which its **Range:** records.
function carriedOnMain(main, { row, file, lines = 3 }) {
  const base = git(main, 'rev-parse', 'HEAD');
  const plan = `docs/dflow/plans/2026-11-0${row}-row${row}.md`;
  write(main, file, `${Array.from({ length: lines }, (_, index) => `row ${row} line ${index}`).join('\n')}\n`);
  write(main, plan, PLAN.replace('**Board:** 1', `**Board:** ${row}`).replace('# Rate-limit meter', `# Row ${row}`)
    .replace('**Risk:** none', `**Risk:** none\n**Approved:** 2026-11-01\n**Shipped:** 2026-11-01\n**Range:** base ${base}; ${file}\n**Carried:** yes`));
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', `feat: row ${row}`);
  return { base, plan };
}

// Row 1, the active plan, is the last open row of M1; rows 2 and 3 of M1
// carried from different bases, and row 4 carried in M2, which is finished.
// Row 5 keeps the programme open, so row 1 ships without the final.
function coveringProject(t) {
  const plans = {};
  const assigned = row => `docs/dflow/plans/2026-11-0${row}-row${row}.md`;
  const root = makeProject(t, {
    board: TAGGED([
      ['1', '[M1] Meter', '-', 'It works', 'open', '-'],
      ['2', '[M1] Two', assigned(2), 'It works', 'done', 'unreviewed 0000002'],
      ['3', '[M1] Three', assigned(3), 'It works', 'done', 'unreviewed 0000003'],
      ['4', '[M2] Four', assigned(4), 'It works', 'done', 'unreviewed 0000004'],
      ['5', '[M3] Later', '-', 'It works', 'open', '-'],
    ]),
    onMain: main => {
      plans[2] = carriedOnMain(main, { row: 2, file: 'two.txt' });
      plans[3] = carriedOnMain(main, { row: 3, file: 'three.txt' });
      plans[4] = carriedOnMain(main, { row: 4, file: 'four.txt' });
    },
  });
  buildAll(root);
  return { root, plans };
}

test('the last open row of a milestone never carries, and its pack covers the carried plans from the oldest base', t => {
  const { root, plans } = coveringProject(t);
  assert.equal(carries(root), false);
  const pack = JSON.parse(dflow(root, ['review', 'pack', '--json']).stdout);
  assert.equal(pack.range.base, plans[2].base);
  assert.deepEqual(pack.files.map(entry => entry.file).sort(), ['four.txt', 'src/limit.mjs', 'src/meter.mjs', 'three.txt', 'two.txt']);
  assert.deepEqual(pack.carried.map(entry => entry.row), [2, 3, 4]);
  assert.deepEqual(pack.facts.outsidePlan, [], 'a carried plan\'s files are not outside this plan');
  assert.match(dflow(root, ['review', 'pack']).stdout, /^Pack: /m);
});

test('a carried plan whose base git cannot resolve fails the pack', t => {
  const root = makeProject(t, {
    board: TAGGED([['1', '[M1] Meter', '-', 'It works', 'open', '-'], ['2', '[M1] Two', 'docs/dflow/plans/2026-11-02-row2.md', 'It works', 'done', 'unreviewed 0000002']]),
    onMain: main => {
      carriedOnMain(main, { row: 2, file: 'two.txt' });
      write(main, 'docs/dflow/plans/2026-11-02-row2.md', read(main, 'docs/dflow/plans/2026-11-02-row2.md').replace(/base [0-9a-f]+/, 'base 0123456789abcdef0123456789abcdef01234567'));
      git(main, 'commit', '-q', '-am', 'docs: a base git never had');
    },
  });
  buildAll(root);
  const result = dflow(root, ['review', 'pack']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /0123456/);
});

test('the covering plan ships naming the rows it reviewed, changing only its own row', t => {
  const { root } = coveringProject(t);
  const base = git(root, 'merge-base', 'HEAD', 'main');
  assert.deepEqual(JSON.parse(dflow(root, ['status', '--json']).stdout).carried.map(entry => entry.row), [2, 3, 4]);
  assert.equal(dflow(root, ['review', 'record', '--tier', '2']).status, 0);
  const shipped = dflow(root, ['ship']);
  assert.equal(shipped.status, 0, shipped.stdout);
  assert.equal(parsePlan(read(root, PLAN_FILE)).fields.reviewed, '#2 #3 #4');
  const before = rowsOf(git(root, 'show', `${base}:docs/dflow/board.md`));
  const after = rowsOf(read(root, 'docs/dflow/board.md'));
  assert.deepEqual(after.map((row, index) => row !== before[index]), [true, false, false, false, false]);
  assert.equal(parseBoard(read(root, 'docs/dflow/board.md')).rows[0].note, 'shipped 2026-11-12; reviewed #2 #3 #4');
  assert.deepEqual(JSON.parse(dflow(root, ['status', '--json']).stdout).carried, []);
});

// A plan that shipped on the default branch under dflow 2: its **Range:**
// records the head it started at and the files it changed; `header` adds
// lines such as **Carried:** or **Final:**.
function shippedOnMain(main, { row, files, header = '', design = '' }) {
  const base = git(main, 'rev-parse', 'HEAD');
  const plan = `docs/dflow/plans/2026-11-0${row}-row${row}.md`;
  for (const file of files) write(main, file, `${fs.existsSync(path.join(main, file)) ? read(main, file) : ''}row ${row}\n`);
  write(main, plan, PLAN.replace('**Board:** 1', `**Board:** ${row}`).replace('# Rate-limit meter', `# Row ${row}`)
    .replace('- D1: a parser function — one call site', `- D1: a parser function — one call site${design}`)
    .replace('**Risk:** none', `**Risk:** none\n**Approved:** 2026-11-01\n**Shipped:** 2026-11-01\n**Range:** base ${base}; ${files.join(', ')}${header}`));
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', `feat: row ${row}`);
  return { base, plan };
}
const planOf = row => `docs/dflow/plans/2026-11-0${row}-row${row}.md`;

// Rows 1 and 2 of M1 shipped reviewed; row 3, the active plan, is the
// programme's last open row.
function finalProject(t, { config, rows } = {}) {
  const plans = {};
  const root = makeProject(t, {
    config,
    plan: PLAN.replace('**Board:** 1', '**Board:** 3'),
    board: TAGGED(rows ?? [
      ['1', '[M1] One', planOf(1), 'It works', 'done', 'shipped 2026-11-01'],
      ['2', '[M2] Two', planOf(2), 'It works', 'done', 'shipped 2026-11-01'],
      ['3', '[M2] Meter', '-', 'It works', 'open', '-'],
    ]),
    onMain: main => {
      plans[1] = shippedOnMain(main, { row: 1, files: ['one.txt', 'shared.txt'] });
      plans[2] = shippedOnMain(main, { row: 2, files: ['two.txt', 'shared.txt'], design: '\n- Interfaces: `api.txt` exports `call(x)`; see lib/seam.mjs:open' });
      write(main, 'api.txt', 'api\n');
      write(main, 'lib/seam.mjs', 'seam\n');
      git(main, 'add', '-A');
      git(main, 'commit', '-q', '-m', 'chore: files the interfaces name');
    },
  });
  buildAll(root);
  write(root, 'api.txt', 'api changed\n');
  write(root, 'lib/seam.mjs', 'seam changed\n');
  git(root, 'commit', '-q', '-am', 'fix: touch the interfaces');
  return { root, plans };
}

test('the programme\'s last open row ends with the final: status names it, plain ship refuses, and the pack holds the seams', t => {
  const { root, plans } = finalProject(t);
  const status = dflow(root, ['status']).stdout;
  assert.match(status, /^Next {4}.*\/dflow:review --final.*dflow ship --final/m);
  const shipped = dflow(root, ['ship']);
  assert.equal(shipped.status, 1);
  assert.match(shipped.stdout, /dflow ship --final/);
  const pack = JSON.parse(dflow(root, ['review', 'pack', '--final', '--json']).stdout);
  assert.equal(pack.range.base, plans[1].base);
  assert.deepEqual(pack.rows, [1, 2, 3]);
  assert.deepEqual(pack.carried, []);
  assert.deepEqual(pack.files.map(entry => entry.file).sort(), ['api.txt', 'lib/seam.mjs', 'shared.txt']);
  assert.match(dflow(root, ['review', 'pack', '--final']).stdout, /^Pack: \.dflow\/review\/2026-11-12-meter\/final-pack\.md$/m);
});

test('ship --final needs the final review, runs the final gates, and records the head and the programme\'s rows', t => {
  const { root } = finalProject(t, { config: { gates: [{ name: 'e2e', cmd: 'node suite.mjs', when: 'final' }] } });
  const base = git(root, 'merge-base', 'HEAD', 'main');
  write(root, 'suite.mjs', 'process.exit(1);\n');
  const own = dflow(root, ['review', 'record', '--tier', '2']);
  assert.match(own.stdout, /^Next: .*`dflow review pack --final`/m);
  assert.match(dflow(root, ['status']).stdout, /^Next {4}dflow review pack --final/m);
  let result = dflow(root, ['ship', '--final']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /no final review is recorded/);
  assert.equal(dflow(root, ['review', 'record', '--final', '--tier', '2']).status, 0);
  result = dflow(root, ['ship', '--final']);
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /a gate fails/);
  write(root, 'suite.mjs', '\n');
  const sha = git(root, 'rev-parse', 'HEAD');
  result = dflow(root, ['ship', '--final']);
  assert.equal(result.status, 0, result.stdout);
  assert.equal(parsePlan(read(root, PLAN_FILE)).fields.final, `${sha} #1 #2 #3`);
  const after = rowsOf(read(root, 'docs/dflow/board.md'));
  const before = rowsOf(git(root, 'show', `${base}:docs/dflow/board.md`));
  assert.deepEqual(after.map((row, index) => row !== before[index]), [false, false, true]);
  assert.equal(parseBoard(read(root, 'docs/dflow/board.md')).rows[2].note, `final ${sha.slice(0, 7)} #1 #2 #3`);
});

test('two plans that both carried are in the final pack, and ship --final refuses a review that does not cover them', t => {
  const { root } = finalProject(t, {
    rows: [
      ['1', '[M1] One', planOf(1), 'It works', 'done', 'unreviewed 0000001'],
      ['2', '[M1] Two', planOf(2), 'It works', 'done', 'shipped 2026-11-01'],
      ['3', '[M2] Meter', '-', 'It works', 'open', '-'],
    ],
  });
  const marked = file => write(root, file, read(root, file).replace('**Shipped:** 2026-11-01', '**Shipped:** 2026-11-01\n**Carried:** yes'));
  marked(planOf(1));
  git(root, 'commit', '-q', '-am', 'docs: row 1 carried');
  assert.equal(dflow(root, ['review', 'record', '--tier', '2']).status, 0);
  assert.equal(dflow(root, ['review', 'record', '--final', '--tier', '2']).status, 0);
  // Row 2's plan turns out to have carried too: it saw row 1 open.
  marked(planOf(2));
  git(root, 'commit', '-q', '-am', 'docs: row 2 carried');
  const pack = JSON.parse(dflow(root, ['review', 'pack', '--final', '--json']).stdout);
  assert.deepEqual(pack.carried.map(entry => entry.row), [1, 2]);
  assert.ok(pack.files.some(entry => entry.file === 'two.txt'), 'a carried plan is in the final pack whole');
  const refused = dflow(root, ['ship', '--final']);
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /does not cover the carried plan\(s\) of #2/);
  assert.equal(dflow(root, ['review', 'record', '--tier', '2']).status, 0);
  assert.equal(dflow(root, ['review', 'record', '--final', '--tier', '2']).status, 0);
  const shipped = dflow(root, ['ship', '--final']);
  assert.equal(shipped.status, 0, shipped.stdout);
});

test('after a final, a new tagged row is a programme of one, and a dflow 1 row is in no programme', t => {
  const root = makeProject(t, {
    plan: PLAN.replace('**Board:** 1', '**Board:** 4'),
    board: TAGGED([
      ['1', '[M1] One', planOf(1), 'It works', 'done', 'unreviewed 0000001'],
      ['2', '[M1] Two', planOf(2), 'It works', 'done', 'shipped 2026-11-01'],
      ['3', '[M1] Three', planOf(3), 'It works', 'done', 'final 0000003 #1 #2 #3'],
      ['4', '[M2] New', '-', 'It works', 'open', '-'],
      ['5', '[bug] Old fix', planOf(5), 'It works', 'done', 'shipped 2026-10-01'],
    ]),
    onMain: main => {
      shippedOnMain(main, { row: 1, files: ['shared.txt'], header: '\n**Carried:** yes' });
      shippedOnMain(main, { row: 2, files: ['shared.txt'] });
      shippedOnMain(main, { row: 3, files: ['shared.txt'], header: '\n**Reviewed:** #1\n**Final:** 0000003 #1 #2 #3' });
      write(main, planOf(5), PLAN.replace('**Board:** 1', '**Board:** 5').replace('**Risk:** none', '**Risk:** none\n**Approved:** 2026-10-01\n**Shipped:** 2026-10-01'));
      write(main, 'shared.txt', 'the 1.x fix\n');
      git(main, 'add', '-A');
      git(main, 'commit', '-q', '-m', 'fix: old');
    },
  });
  buildAll(root);
  assert.deepEqual(JSON.parse(dflow(root, ['status', '--json']).stdout).carried, []);
  assert.match(dflow(root, ['status']).stdout, /dflow ship --final/);
  assert.deepEqual(JSON.parse(dflow(root, ['review', 'pack', '--json']).stdout).carried, []);
  const pack = JSON.parse(dflow(root, ['review', 'pack', '--final', '--json']).stdout);
  assert.deepEqual([pack.rows, pack.carried, pack.files], [[4], [], []]);
});

test('the final runs a final gate whose paths only an earlier plan of the programme changed', t => {
  const { root } = finalProject(t, { config: { gates: [{ name: 'e2e', cmd: 'node suite.mjs', when: 'final', paths: ['two.txt'] }] } });
  write(root, 'suite.mjs', 'import fs from "node:fs"; fs.writeFileSync(".dflow/e2e-ran", "1");\n');
  assert.equal(dflow(root, ['review', 'record', '--tier', '2']).status, 0);
  assert.equal(dflow(root, ['review', 'record', '--final', '--tier', '2']).status, 0);
  const shipped = dflow(root, ['ship', '--final']);
  assert.equal(shipped.status, 0, shipped.stdout);
  assert.ok(fs.existsSync(path.join(root, '.dflow/e2e-ran')), 'the final gate ran');
});

test('a path with a non-ASCII letter or a comma is recorded and covered as it is', t => {
  const root = makeProject(t, {
    board: TAGGED([['1', '[M1] Meter', '-', 'It works', 'open', '-'], ['2', '[M1] Two', 'docs/dflow/plans/2026-11-02-row2.md', 'It works', 'done', 'unreviewed 0000002'], ['3', '[M2] Later', '-', 'It works', 'open', '-']]),
    onMain: main => carriedOnMain(main, { row: 2, file: 'café,menu.txt' }),
  });
  buildAll(root);
  write(root, 'données.txt', 'x\n');
  git(root, 'add', 'données.txt');
  git(root, 'commit', '-q', '-m', 'feat: data');
  const pack = JSON.parse(dflow(root, ['review', 'pack', '--json']).stdout);
  assert.ok(pack.files.some(entry => entry.file === 'café,menu.txt'), JSON.stringify(pack.files));
  assert.ok(pack.files.some(entry => entry.file === 'données.txt'), JSON.stringify(pack.files));
  assert.equal(dflow(root, ['review', 'record', '--tier', '2']).status, 0);
  assert.equal(dflow(root, ['ship']).status, 0);
  assert.match(parsePlan(read(root, PLAN_FILE)).fields.range, /; données\.txt, src\/limit\.mjs, src\/meter\.mjs$/);
});

test('an Interfaces path written from inside a package still reaches the final pack', t => {
  const root = makeProject(t, {
    plan: PLAN.replace('**Board:** 1', '**Board:** 3'),
    board: TAGGED([['1', '[M1] One', planOf(1), 'It works', 'done', 'shipped 2026-11-01'], ['3', '[M1] Meter', '-', 'It works', 'open', '-']]),
    onMain: main => {
      write(main, 'packages/meter/core/api.mjs', 'api\n');
      git(main, 'add', '-A');
      git(main, 'commit', '-q', '-m', 'chore: a package');
      shippedOnMain(main, { row: 1, files: ['one.txt'], design: '\n- Interfaces: `core/api.mjs` exports `read()`' });
    },
  });
  buildAll(root);
  write(root, 'packages/meter/core/api.mjs', 'api changed\n');
  git(root, 'commit', '-q', '-am', 'fix: the api');
  const pack = JSON.parse(dflow(root, ['review', 'pack', '--final', '--json']).stdout);
  assert.deepEqual(pack.files.map(entry => entry.file), ['packages/meter/core/api.mjs']);
});

test('ship refuses a gate CI cannot run that gives no reason, even when nothing makes it due', t => {
  const root = readyToShip(t, { config: { gates: [{ name: 'perf', cmd: 'node probe.mjs', ci: false, paths: ['bench/'] }] } });
  const checked = dflow(root, ['ship', '--check']);
  assert.equal(checked.status, 1);
  assert.match(checked.stdout, /gate perf has "ci": false but no "why"/);
});

test('a deferred or n/a row counts as closed: the last real plan does not carry, and the final is not held back', t => {
  const root = makeProject(t, {
    board: TAGGED([
      ['1', '[M1] Meter', '-', 'It works', 'open', '-'],
      ['2', '[M1] Gauge', '-', 'It works', 'n/a', 'dropped by the owner'],
      ['3', '[M2] Later', '-', 'It works', 'deferred', 'next quarter'],
    ]),
  });
  buildAll(root);
  assert.equal(carries(root), false);
  assert.match(dflow(root, ['status']).stdout, /^Next {4}\/dflow:review --final/m);
  assert.deepEqual(JSON.parse(dflow(root, ['review', 'pack', '--final', '--json']).stdout).rows, [1]);
});
