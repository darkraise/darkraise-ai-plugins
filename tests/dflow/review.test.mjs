import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { PLAN, PLAN_FILE, dflow, dflowAsync, git, makeProject, read, write } from './helpers.mjs';

function build(root, { sourceLines = 30, testLines = 10 } = {}) {
  write(root, 'verify1.mjs', '\n');
  write(root, 'verify2.mjs', '\n');
  write(root, 'src/limit.mjs', `${Array.from({ length: sourceLines }, (_, index) => `export const a${index} = ${index};`).join('\n')}\n`);
  write(root, 'tests/limit.test.mjs', `${Array.from({ length: testLines }, (_, index) => `assert.equal(a${index}, ${index});`).join('\n')}\n`);
  git(root, 'add', 'src', 'tests');
  assert.equal(dflow(root, ['done', '1', '-m', 'feat: parse']).status, 0);
  write(root, 'src/meter.mjs', 'export const drawMeter = () => "";\n');
  git(root, 'add', 'src');
  assert.equal(dflow(root, ['done', '2', '-m', 'feat: draw']).status, 0);
}

const pack = (root, ...args) => JSON.parse(dflow(root, ['review', 'pack', '--json', ...args]).stdout);

test('the tier follows diff size and risk', t => {
  const small = makeProject(t);
  build(small, { sourceLines: 5, testLines: 2 });
  assert.equal(pack(small).tier, 0);

  const normal = makeProject(t);
  build(normal);
  assert.deepEqual([pack(normal).tier, pack(normal).lines], [1, 41]);

  const risky = makeProject(t, { plan: PLAN.replace('**Risk:** none', '**Risk:** security') });
  build(risky, { sourceLines: 5, testLines: 2 });
  assert.equal(pack(risky).tier, 2);
  assert.match(dflow(risky, ['review', 'record', '--tier', '1']).stderr, /needs a tier 2 review/);
});

test('the pack lists the mechanical facts', t => {
  const root = makeProject(t);
  write(root, 'verify1.mjs', '\n');
  write(root, 'verify2.mjs', '\n');
  write(root, 'src/limit.mjs', 'export const a = 1; // TODO tidy\n');
  write(root, 'tests/limit.test.mjs', `${Array.from({ length: 9 }, () => 'assert.ok(true);').join('\n')}\n`);
  write(root, 'config.mjs', 'export default {};\n');
  git(root, 'add', 'src', 'tests', 'config.mjs');
  dflow(root, ['done', '1', '-m', 'feat: parse']);
  dflow(root, ['log', '2', 'A', 'the meter needs the flag']);
  write(root, 'src/meter.mjs', '1\n');
  write(root, 'tests/limit.test.mjs', 'assert.ok(true);\n');
  git(root, 'add', 'src', 'tests');
  dflow(root, ['done', '2', '-m', 'feat: draw']);

  const { facts } = pack(root);
  assert.deepEqual(facts.outsidePlan, ['config.mjs']);
  assert.equal(facts.todos, 1);
  assert.deepEqual(facts.deviations.map(entry => entry.kind), ['A']);
  assert.deepEqual(Object.keys(facts).sort(), ['amendedAcceptance', 'configuration', 'deviations', 'outsidePlan', 'todos', 'weakenedTests']);

  const printed = dflow(root, ['review', 'pack']);
  assert.match(printed.stdout, /Changed outside every task's Files: config\.mjs/);
  assert.match(printed.stdout, /Pack: \.dflow\/review\/2026-11-12-meter\/pack\.md/);
  const written = read(root, '.dflow/review/2026-11-12-meter/pack.md');
  assert.match(written, /## Design\n- D1: a parser function/);
  assert.match(written, /- A1: `node check\.mjs` passes/);
});

test('add validates a finding and a quote must be in the file', t => {
  const root = makeProject(t);
  build(root);
  const base = ['review', 'add', '--file', 'src/meter.mjs', '--line', '1', '--severity', 'blocking', '--claim', 'drawMeter ignores its input', '--breaks', 'the meter is always empty'];
  assert.match(dflow(root, base).stderr, /exactly one piece of evidence/);
  assert.match(dflow(root, [...base, '--quote', 'not in the file']).stderr, /quoted text is not within five lines/);
  assert.match(dflow(root, [...base.slice(0, 3), 'src/none.mjs', ...base.slice(4), '--cmd', 'false']).stderr, /does not exist/);
  assert.match(dflow(root, [...base, '--quote', 'drawMeter = () => ""']).stdout, /^F1 recorded \(blocking, quote evidence\)/);
  assert.match(dflow(root, [...base, '--cmd', 'node probe.mjs']).stdout, /^F2 recorded/);
  const status = JSON.parse(dflow(root, ['status', '--json']).stdout);
  assert.deepEqual([status.review.open, status.review.blocking], [2, 2]);
  // The HUD draws the Next line, which carries no finding count.
  assert.equal(status.next, 'fix the blocking findings (dflow review list), then dflow review verify');
});

test('verify never runs a reviewer\'s command; the session runs it and records the exit status with check', t => {
  const root = makeProject(t);
  build(root);
  const add = (...evidence) => dflow(root, ['review', 'add', '--file', 'src/meter.mjs', '--line', '1', '--severity', 'blocking', '--claim', 'c', '--breaks', 'b', ...evidence]);
  write(root, 'probe.mjs', 'import fs from "node:fs";\nfs.writeFileSync("ran.txt", "");\nprocess.exit(1);\n');
  add('--cmd', 'node probe.mjs');
  add('--cmd', 'node -e 0');
  add('--quote', 'drawMeter = () => ""');
  add('--cmd', 'nodee probe.mjs');

  let verified = dflow(root, ['review', 'verify']);
  assert.ok(!fs.existsSync(path.join(root, 'ran.txt')), 'verify ran an evidence command');
  assert.match(verified.stdout, /^F3 blocking reproduced/m);
  assert.match(verified.stdout, /^3 finding\(s\) carry an evidence command a reviewer wrote\./m);
  assert.match(verified.stdout, /^ {2}F1: node probe\.mjs\n {6}dflow review check F1 --exit <status>$/m);

  const check = (id, status) => dflow(root, ['review', 'check', id, '--exit', String(status)]);
  assert.match(check('F1', 1).stdout, /^F1 blocking reproduced/m);
  assert.match(check('F2', 0).stdout, /^F2 blocking unproven/m);
  const broken = check('F4', 127);
  assert.match(broken.stdout, /^F4 blocking unchecked .*\n {3}the evidence command could not run \(exit 127\)/m);
  assert.match(broken.stdout, /3 open \(3 blocking\); fix the 2 with reproduced evidence/);
  assert.match(check('F3', 0).stderr, /F3 carries quote evidence/);
  assert.match(check('F2', 1).stderr, /F2 is already unproven/);
  assert.match(dflow(root, ['review', 'check', 'F1']).stderr, /usage: dflow review check <id> --exit <status>/);

  assert.match(check('F1', 0).stdout, /^F1 blocking fixed/m);
  write(root, 'src/meter.mjs', 'export const drawMeter = value => String(value);\n');
  verified = dflow(root, ['review', 'verify']);
  assert.match(verified.stdout, /2 open \(2 blocking\)/);
  assert.match(dflow(root, ['review', 'list']).stdout, /quoted text is no longer at that place/);
  assert.match(dflow(root, ['review', 'resolve', 'F3', 'declined']).stderr, /needs a note/);
  assert.equal(dflow(root, ['review', 'resolve', 'F3', 'fixed']).status, 0);
  assert.equal(dflow(root, ['review', 'resolve', 'F4', 'declined', 'the command cannot run here']).status, 0);
  assert.match(dflow(root, ['review', 'list']).stdout, /No open findings/);
  assert.equal(dflow(root, ['review', 'list', '--all']).stdout.match(/^F\d/gm).length, 4);
});

test('judge refutes a finding and record stores the review at the head', t => {
  const root = makeProject(t);
  build(root);
  dflow(root, ['review', 'add', '--file', 'src/meter.mjs', '--line', '1', '--severity', 'should', '--claim', 'c', '--breaks', 'b', '--cmd', 'false', '--lens', 'correctness']);
  assert.equal(dflow(root, ['review', 'judge', 'F1', 'refuted', 'the caller never passes a value']).status, 0);
  const recorded = dflow(root, ['review', 'record', '--tier', '1']);
  assert.equal(recorded.status, 0);
  assert.match(recorded.stdout, /^Next: report the review to the owner and end your turn; shipping is their call \(\/dflow:ship\)\.$/m);
  const status = JSON.parse(dflow(root, ['status', '--json']).stdout);
  assert.deepEqual([status.review.recorded.tier, status.review.recorded.sha, status.review.open], [1, git(root, 'rev-parse', 'HEAD'), 0]);
});

test('with autoShip on, a recorded review goes straight on to ship', t => {
  const root = makeProject(t, { config: { autoShip: true } });
  build(root);
  assert.match(dflow(root, ['review', 'record', '--tier', '1']).stdout, /^Next: continue with the dflow:ship skill\.$/m);
});

test('findings recorded at the same moment are all kept', async t => {
  const root = makeProject(t);
  build(root);
  const add = index => dflowAsync(root, ['review', 'add', '--file', 'src/meter.mjs', '--line', '1', '--severity', 'nit', '--claim', `claim ${index}`, '--breaks', 'b', '--cmd', 'false']);
  const results = await Promise.all(Array.from({ length: 24 }, (_, index) => add(index)));
  assert.deepEqual(results.filter(result => result.status !== 0).map(result => result.stderr), []);
  const findings = JSON.parse(dflow(root, ['review', 'list', '--json']).stdout);
  assert.equal(findings.length, 24);
  assert.equal(new Set(findings.map(finding => finding.id)).size, 24);
});

test('a file named from a subdirectory is taken as typed there', t => {
  const root = makeProject(t);
  build(root);
  const added = dflow(root, ['review', 'add', '--file', 'meter.mjs', '--line', '1', '--severity', 'nit', '--claim', 'c', '--breaks', 'b', '--cmd', 'false'], { cwd: 'src' });
  assert.equal(added.status, 0, added.stderr);
  assert.equal(JSON.parse(dflow(root, ['review', 'list', '--json']).stdout)[0].file, 'src/meter.mjs');
});

test('a changed dflow configuration is a fact of the pack', t => {
  const root = makeProject(t);
  write(root, 'verify1.mjs', '\n');
  write(root, 'verify2.mjs', '\n');
  write(root, 'src/limit.mjs', '1\n');
  write(root, 'docs/dflow/config.json', JSON.stringify({ gates: [] }));
  git(root, 'add', 'src', 'docs');
  dflow(root, ['done', '1', '-m', 'feat: parse']);
  assert.deepEqual(pack(root).facts.configuration, ['docs/dflow/config.json']);
  assert.match(dflow(root, ['review', 'pack']).stdout, /dflow configuration changed \(gates, test patterns, thresholds\): docs\/dflow\/config\.json/);
});

test('a task with a risk gets no review instruction and no pending record, and pack --task is gone', t => {
  const root = makeProject(t, { plan: PLAN.replace('**Run:** inline · **Size:** S\n- [ ] Test', '**Run:** inline · **Size:** S · **Risk:** security\n- [ ] Test') });
  write(root, 'src/limit.mjs', '1\n');
  git(root, 'add', 'src');
  const done = dflow(root, ['done', '1', '-m', 'feat: parse']);
  assert.equal(done.status, 0, done.stderr);
  assert.doesNotMatch(done.stdout, /carries risk|review pack/);
  assert.doesNotMatch(read(root, '.dflow/state.json'), /reviewPending/);
  assert.deepEqual(JSON.parse(dflow(root, ['status', '--json']).stdout).plan.tasks.map(task => task.state), ['done', 'todo']);
  assert.notEqual(dflow(root, ['review', 'pack', '--task', '1']).status, 0);
  assert.notEqual(dflow(root, ['review', 'record', '--tier', '1', '--task', '1']).status, 0);
});

test('the pack reports a file outside every task and a removed assertion', t => {
  const root = makeProject(t);
  // The test file is on the default branch, so the branch removes a line of it.
  git(root, 'switch', '-q', 'main');
  write(root, 'tests/limit.test.mjs', 'assert.equal(a0, 0);\nassert.equal(a1, 1);\n');
  git(root, 'add', 'tests');
  git(root, 'commit', '-q', '-m', 'test: limit');
  git(root, 'switch', '-q', 'feat/x');
  git(root, 'merge', '-q', '--no-edit', 'main');
  write(root, 'src/limit.mjs', '1\n');
  write(root, 'stray.mjs', '1\n');
  write(root, 'tests/limit.test.mjs', 'assert.equal(a0, 0);\n');
  git(root, 'add', 'src', 'stray.mjs', 'tests');
  assert.equal(dflow(root, ['done', '1', '-m', 'feat: parse']).status, 0);
  const printed = dflow(root, ['review', 'pack']).stdout;
  assert.match(printed, /Changed outside every task's Files: stray\.mjs/);
  assert.match(printed, /Weakened test: tests\/limit\.test\.mjs/);
});

test('the retired test budgets change nothing, and the pack names no test ratio or suite time', t => {
  const packText = config => {
    const root = makeProject(t, { config });
    build(root);
    return dflow(root, ['review', 'pack']).stdout;
  };
  const plain = packText(undefined);
  const budgeted = packText({ verifyTimeout: 1, tests: { maxRatio: 0.01, maxSuiteGrowth: 0 } });
  assert.equal(budgeted, plain);
  assert.doesNotMatch(plain, /ratio|test lines|Suite time|OVER/i);
});

test('plan approve needs a panel record of the current text with every lens and no open finding', t => {
  const root = makeProject(t, { approve: false });
  const approve = () => dflow(root, ['plan', 'approve']);
  const lenses = ['requirements', 'design', 'feasibility', 'verification'];
  const record = list => dflow(root, ['review', 'record', '--plan', '--lenses', list.join(',')]);
  assert.match(approve().stderr, /no panel/);
  assert.equal(record(lenses).status, 0);
  write(root, PLAN_FILE, read(root, PLAN_FILE).replace('- D1: a parser function', '- D1: a parser function, pure'));
  assert.match(approve().stderr, /changed since the panel/);
  assert.equal(record(lenses.filter(lens => lens !== 'verification')).status, 0);
  assert.match(approve().stderr, /verification/);
  assert.equal(record(lenses).status, 0);
  assert.equal(dflow(root, ['review', 'add', '--file', PLAN_FILE, '--line', '1', '--severity', 'should', '--claim', 'c', '--breaks', 'b', '--quote', '# Rate-limit meter', '--lens', 'feasibility']).status, 0);
  assert.match(approve().stderr, /open finding.*F1/);
  assert.equal(dflow(root, ['review', 'resolve', 'F1', 'fixed']).status, 0);
  const approved = approve();
  assert.equal(approved.status, 0, approved.stderr);
});

test('a pack over review.maxLines is split into parts, and tier 2 is recorded only once every part is', t => {
  const root = makeProject(t);
  build(root, { sourceLines: 1700, testLines: 1700 });
  const built = pack(root);
  assert.equal(built.lines, 3401);
  assert.equal(built.tier, 2);
  assert.equal(built.parts.length, 2);
  for (const part of built.parts) assert.ok(part.lines <= 3000, JSON.stringify(part));
  assert.deepEqual(built.parts.map(part => part.n), [1, 2]);
  assert.deepEqual(built.parts.flatMap(part => part.files).sort(), built.files.map(entry => entry.file).sort());

  assert.match(dflow(root, ['review', 'record', '--part', '3']).stderr, /part 3/);
  assert.equal(dflow(root, ['review', 'record', '--part', '1']).status, 0);
  const early = dflow(root, ['review', 'record', '--tier', '2']);
  assert.notEqual(early.status, 0);
  assert.match(early.stderr, /part 2/);
  assert.equal(dflow(root, ['review', 'record', '--part', '2']).status, 0);
  assert.equal(dflow(root, ['review', 'record', '--tier', '2']).status, 0);
});

test('a pack whose one file is over the limit is one part, and a pack within it has none', t => {
  const root = makeProject(t);
  write(root, 'verify1.mjs', '\n');
  write(root, 'verify2.mjs', '\n');
  write(root, 'src/limit.mjs', `${Array.from({ length: 3400 }, (_, index) => `export const a${index} = ${index};`).join('\n')}\n`);
  git(root, 'add', 'src');
  assert.equal(dflow(root, ['done', '1', '-m', 'feat: parse']).status, 0);
  assert.equal(dflow(root, ['done', '2', '-m', 'feat: draw', '--allow-empty']).status, 0);
  assert.deepEqual(pack(root).parts, [{ n: 1, files: ['src/limit.mjs'], lines: 3400 }]);

  const small = makeProject(t);
  build(small);
  assert.equal(pack(small).parts, undefined);
});
