import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DEFAULTS } from '../../plugins/dflow/lib/repo.mjs';
import { dflow, git, makeProject, write } from './helpers.mjs';

const CONFIG = { gates: [{ name: 'lint', cmd: 'node lint.mjs' }, { name: 'test', cmd: 'node suite.mjs' }] };

test('gate prints failures only and records a full run with the head commit', t => {
  const root = makeProject(t, { config: CONFIG });
  write(root, 'lint.mjs', 'console.log("lint noise")\n');
  write(root, 'suite.mjs', 'console.log("3 passed"); console.error("1 failed: meter is NaN"); process.exit(1)\n');
  const failed = dflow(root, ['gate']);
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /^ok    lint \(/m);
  assert.doesNotMatch(failed.stdout, /lint noise/);
  assert.match(failed.stdout, /^FAIL  test: `node suite\.mjs` exited 1/m);
  assert.match(failed.stdout, /1 failed: meter is NaN/);
  let gates = JSON.parse(dflow(root, ['status', '--json']).stdout).gates;
  assert.deepEqual([gates.ok, gates.failed, gates.stale], [false, ['test'], false]);

  write(root, 'suite.mjs', 'process.exit(0)\n');
  assert.equal(dflow(root, ['gate']).status, 0);
  gates = JSON.parse(dflow(root, ['status', '--json']).stdout).gates;
  assert.deepEqual([gates.ok, gates.sha], [true, git(root, 'rev-parse', 'HEAD')]);

  write(root, 'src/meter.mjs', 'export const b = 2;\n');
  git(root, 'add', 'src');
  git(root, 'commit', '-q', '-m', 'feat: change code');
  gates = JSON.parse(dflow(root, ['status', '--json']).stdout).gates;
  assert.deepEqual([gates.stale, gates.due], [true, ['lint', 'test']]);
});

// Each run of a gate adds its name to .dflow/runs, which git ignores.
const COUNTED = 'import fs from \'node:fs\';\nfs.appendFileSync(\'.dflow/runs\', `${process.argv[2]}\\n`);\nif (fs.existsSync(`.dflow/fail-${process.argv[2]}`)) process.exit(1);\n';
const counted = (...names) => ({ gates: names.map(name => (typeof name === 'string' ? { name, cmd: `node suite.mjs ${name}` } : name)) });
const runs = root => (fs.existsSync(path.join(root, '.dflow/runs')) ? fs.readFileSync(path.join(root, '.dflow/runs'), 'utf8').trim().split('\n') : []);

test('a pass stands across a commit that changes only living docs, and bare gate runs only what is due', t => {
  const root = makeProject(t, { config: counted('lint', 'test') });
  write(root, 'suite.mjs', COUNTED);
  assert.equal(dflow(root, ['gate']).status, 0);
  write(root, 'docs/dflow/project.md', '# fixture\n\nNow with a meter.\n');
  git(root, 'commit', '-q', '-am', 'docs: describe the meter');
  const held = dflow(root, ['gate']);
  assert.equal(held.status, 0, held.stdout);
  assert.match(held.stdout, /^held  lint \(passed at [0-9a-f]{7}; nothing it covers has changed\)/m);
  assert.match(held.stdout, /^Nothing to run at [0-9a-f]{7}: every gate's pass still stands\./m);
  assert.deepEqual(runs(root), ['lint', 'test']);
  assert.equal(JSON.parse(dflow(root, ['status', '--json']).stdout).gates.stale, false);

  assert.equal(dflow(root, ['gate', '--force']).status, 0);
  assert.deepEqual(runs(root), ['lint', 'test', 'lint', 'test']);
});

test('the gates stop at the first failure unless told to keep going, and a named rerun is recorded', t => {
  const root = makeProject(t, { config: counted('lint', 'test', 'build') });
  write(root, 'suite.mjs', COUNTED);
  write(root, '.dflow/fail-lint', '');
  const stopped = dflow(root, ['gate']);
  assert.equal(stopped.status, 1);
  assert.match(stopped.stdout, /^FAIL  lint:/m);
  assert.match(stopped.stdout, /^skip  test \(not run: lint failed\)\nskip  build \(not run: lint failed\)/m);
  assert.deepEqual(runs(root), ['lint']);
  const gates = JSON.parse(dflow(root, ['status', '--json']).stdout).gates;
  assert.deepEqual([gates.ok, gates.failed, gates.due], [false, ['lint'], ['test', 'build']]);

  assert.equal(dflow(root, ['gate', '--keep-going']).status, 1);
  assert.deepEqual(runs(root), ['lint', 'lint', 'test', 'build']);

  fs.rmSync(path.join(root, '.dflow/fail-lint'));
  assert.equal(dflow(root, ['gate', 'lint']).status, 0);
  const after = dflow(root, ['gate']);
  assert.equal(after.status, 0, after.stdout);
  assert.deepEqual(runs(root), ['lint', 'lint', 'test', 'build', 'lint'], 'the named pass and the two earlier passes all stand');
});

test('a gate with paths is skipped on a branch that changes none of them and stands until one changes', t => {
  const root = makeProject(t, { config: counted('test', { name: 'ui', cmd: 'node suite.mjs ui', paths: ['src/ui/', '*.css'] }) });
  write(root, 'suite.mjs', COUNTED);
  const first = dflow(root, ['gate']);
  assert.equal(first.status, 0, first.stdout);
  assert.match(first.stdout, /^n\/a   ui \(this branch changes none of its paths\)/m);
  assert.deepEqual(runs(root), ['test']);

  write(root, 'src/ui/meter.mjs', 'export const m = 1;\n');
  git(root, 'add', 'src');
  git(root, 'commit', '-q', '-m', 'feat: a meter');
  assert.equal(dflow(root, ['gate']).status, 0);
  assert.deepEqual(runs(root), ['test', 'test', 'ui']);

  write(root, 'src/limit.mjs', 'export const a = 1;\n');
  git(root, 'add', 'src');
  git(root, 'commit', '-q', '-m', 'feat: a parser');
  const third = dflow(root, ['gate']);
  assert.match(third.stdout, /^held  ui /m);
  assert.deepEqual(runs(root), ['test', 'test', 'ui', 'test']);
});

test('a pass does not stand once its commit is no longer beneath the head, or its command changed', t => {
  const root = makeProject(t, { config: counted('test') });
  write(root, 'suite.mjs', COUNTED);
  assert.equal(dflow(root, ['gate']).status, 0);
  git(root, 'commit', '-q', '--amend', '-m', 'docs: redraft the plan');
  assert.equal(dflow(root, ['gate']).status, 0);
  assert.deepEqual(runs(root), ['test', 'test']);

  write(root, 'docs/dflow/config.json', JSON.stringify({ gates: [{ name: 'test', cmd: 'node suite.mjs test2' }] }));
  git(root, 'commit', '-q', '-am', 'chore: change the gate');
  assert.equal(dflow(root, ['gate']).status, 0);
  assert.deepEqual(runs(root), ['test', 'test', 'test2']);
});

test('a named run alone leaves the gates not run, and an unknown name is refused', t => {
  const root = makeProject(t, { config: CONFIG });
  write(root, 'lint.mjs', '\n');
  assert.equal(dflow(root, ['gate', 'lint']).status, 0);
  assert.equal(JSON.parse(dflow(root, ['status', '--json']).stdout).gates, null);
  assert.match(dflow(root, ['gate', 'build']).stderr, /no gate named build; configured: lint, test/);
});

test('a commit or an edit made while the gates run is refused and nothing is recorded', t => {
  const root = makeProject(t, { config: CONFIG });
  write(root, 'lint.mjs', '\n');
  write(root, 'suite.mjs', 'import { execFileSync } from \'node:child_process\';\nexecFileSync(\'git\', [\'commit\', \'-q\', \'--allow-empty\', \'-m\', \'chore: during the gate\']);\n');
  const committed = dflow(root, ['gate']);
  assert.equal(committed.status, 1, committed.stdout);
  assert.match(committed.stdout, /the head commit moved while the gates ran; nothing was recorded/);
  assert.equal(JSON.parse(dflow(root, ['status', '--json']).stdout).gates, null);
  assert.equal(fs.existsSync(path.join(root, '.dflow/gate-history.jsonl')), false);

  write(root, 'suite.mjs', 'import fs from \'node:fs\';\nfs.writeFileSync(\'README.md\', \'# edited\\n\');\n');
  const edited = dflow(root, ['gate']);
  assert.equal(edited.status, 1, edited.stdout);
  assert.match(edited.stdout, /the working tree changed \(README\.md\) while the gates ran; nothing was recorded/);
  assert.equal(JSON.parse(dflow(root, ['status', '--json']).stdout).gates, null);
});

test('a draft under docs/dflow leaves a gate pass clean, whatever its name', t => {
  const root = makeProject(t, { config: CONFIG });
  write(root, 'lint.mjs', '\n');
  write(root, 'suite.mjs', '\n');
  write(root, 'docs/dflow/my notes ü.md', 'draft\n');
  assert.equal(dflow(root, ['gate']).status, 0);
  assert.equal(JSON.parse(dflow(root, ['status', '--json']).stdout).gates.stale, false);
});

test('an untracked file under docs/dflow that is not a document leaves the pass dirty', t => {
  const root = makeProject(t, { config: CONFIG });
  write(root, 'lint.mjs', '\n');
  write(root, 'suite.mjs', '\n');
  write(root, 'docs/dflow/drafts/helper.sh', 'exit 0\n');
  assert.equal(dflow(root, ['gate']).status, 0);
  assert.equal(JSON.parse(dflow(root, ['status', '--json']).stdout).gates.stale, true);
});

test('a piped gate fails when an earlier stage fails', t => {
  const root = makeProject(t, { config: { gates: [{ name: 'test', cmd: 'node suite.mjs 2>&1 | tail -1' }] } });
  write(root, 'suite.mjs', 'console.log("1 failed"); process.exit(1)\n');
  const failed = dflow(root, ['gate']);
  assert.equal(failed.status, 1, failed.stdout);
  assert.match(failed.stdout, /^FAIL  test: `node suite\.mjs 2>&1 \| tail -1` exited 1/m);
});

test('a gate with green passes only when its output matches', t => {
  const root = makeProject(t, { config: { gates: [
    { name: 'matches', cmd: `node -e "console.log('pass 3')"`, green: '^pass [1-9]' },
    { name: 'empty', cmd: `node -e "console.log('pass 0')"`, green: '^pass [1-9]' },
  ] } });
  const r = dflow(root, ['gate']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^ok {4}matches/m);
  assert.match(r.stdout, /^FAIL {2}empty: output does not match green \/\^pass \[1-9\]\//m);
});

test('a gate without green is unchanged, and a bad green fails without running', t => {
  const root = makeProject(t, { config: { gates: [
    { name: 'plain', cmd: `node -e "process.exit(0)"` },
    { name: 'bad', cmd: `node -e "require('fs').writeFileSync('ran', '')"`, green: '(' },
    { name: 'typed', cmd: `node -e "process.exit(0)"`, green: 5 },
  ] } });
  const r = dflow(root, ['gate']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^ok {4}plain/m);
  assert.match(r.stdout, /^FAIL {2}bad: green is not a valid pattern/m);
  assert.match(r.stdout, /^FAIL {2}typed: green is not a valid pattern/m);
  assert.equal(fs.existsSync(path.join(root, 'ran')), false, 'a bad pattern does not run its command');
});

test('green matches any line of the output, not only the first', t => {
  const root = makeProject(t, { config: { gates: [
    { name: 'summary', cmd: `node -e "console.log('header'); console.log('pass 3')"`, green: '^pass [1-9]' },
  ] } });
  const r = dflow(root, ['gate']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^ok {4}summary/m);
});

test('a gate with no timeout is stopped at the default budget, and the message names the key to set', t => {
  assert.equal(DEFAULTS.gateTimeout, 300);
  const root = makeProject(t, { config: { gateTimeout: 1, gates: [{ name: 'slow', cmd: 'node suite.mjs' }] } });
  write(root, 'suite.mjs', 'setTimeout(() => {}, 20000);\n');
  const started = Date.now();
  const result = dflow(root, ['gate']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /^FAIL {2}slow: `node suite\.mjs` timed out after 1s/m);
  assert.match(result.stdout, /set `timeout`/);
  assert.ok(Date.now() - started < 15000);
});

test('a final gate runs only under --final', t => {
  const root = makeProject(t, { config: counted('test', { name: 'e2e', cmd: 'node suite.mjs e2e', when: 'final' }) });
  write(root, 'suite.mjs', COUNTED);
  assert.equal(dflow(root, ['gate']).status, 0);
  assert.deepEqual(runs(root), ['test']);
  assert.equal(dflow(root, ['gate', '--final']).status, 0);
  assert.deepEqual(runs(root), ['test', 'e2e']);
});

test('a gate CI cannot run needs a reason and its own budget, checked before anything runs', t => {
  const cases = [
    [{ name: 'perf', cmd: 'node suite.mjs perf', ci: false, timeout: 60 }, /perf.*why/],
    [{ name: 'perf', cmd: 'node suite.mjs perf', ci: false, why: 'it needs the GPU box' }, /perf.*timeout/],
  ];
  for (const [gate, message] of cases) {
    const root = makeProject(t, { config: counted('test', gate) });
    write(root, 'suite.mjs', COUNTED);
    const result = dflow(root, ['gate']);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, message);
    assert.deepEqual(runs(root), []);
  }
  const root = makeProject(t, { config: counted('test', { name: 'perf', cmd: 'node suite.mjs perf', ci: false, why: 'it needs the GPU box', timeout: 60 }) });
  write(root, 'suite.mjs', COUNTED);
  assert.equal(dflow(root, ['gate']).status, 0);
});
