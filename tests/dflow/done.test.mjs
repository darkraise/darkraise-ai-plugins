import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseBoard } from '../../plugins/dflow/lib/board.mjs';
import { parsePlan } from '../../plugins/dflow/lib/plan.mjs';
import { PLAN, PLAN_FILE, dflow, git, makeProject, read, write } from './helpers.mjs';

const PASS = 'process.exit(0)\n';
const FAIL = 'console.log("line one"); console.error("expected 5, got 4"); process.exit(3)\n';

function stageTask1(root, verify = PASS) {
  write(root, 'verify1.mjs', verify);
  write(root, 'src/limit.mjs', 'export const parseLimit = () => null;\n');
  write(root, 'tests/limit.test.mjs', 'assert(parseLimit() === null);\n');
  // A new test file is not a weakened one, whatever its text holds.
  write(root, 'tests/fixture.test.mjs', 'const sample = \'it.skip("x", () => {})\';\n');
  git(root, 'add', 'src', 'tests');
}

test('a passing verify ticks the task, commits code with plan and board, and prints the next brief', t => {
  const root = makeProject(t);
  stageTask1(root);
  const done = dflow(root, ['done', '1', '-m', 'feat(meter): parse limit header']);
  assert.equal(done.status, 0, done.stderr + done.stdout);
  assert.match(done.stdout, /^Task 1 done · [0-9a-f]{7} · 1\/2/);
  assert.match(done.stdout, /### Task 2: Draw the meter/);
  assert.doesNotMatch(done.stdout, /## Design/);
  assert.equal(git(root, 'log', '-1', '--format=%s'), 'feat(meter): parse limit header');
  assert.deepEqual(git(root, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort(), ['docs/dflow/board.md', PLAN_FILE, 'src/limit.mjs', 'tests/fixture.test.mjs', 'tests/limit.test.mjs']);
  const plan = parsePlan(read(root, PLAN_FILE));
  assert.deepEqual(plan.tasks.map(task => task.done), [true, false]);
  assert.equal(parseBoard(read(root, 'docs/dflow/board.md')).rows[0].state, 'doing');
  assert.equal(dflow(root, ['done', '1', '-m', 'x']).status, 1);

  write(root, 'verify2.mjs', PASS);
  write(root, 'src/meter.mjs', 'export const drawMeter = () => "";\n');
  git(root, 'add', 'src');
  const last = dflow(root, ['done', '2', '-m', 'feat(meter): draw']);
  assert.match(last.stdout, /Every task is done\. Next: \/dflow:review/);
  const row = parseBoard(read(root, 'docs/dflow/board.md')).rows[0];
  assert.deepEqual([row.state, row.note], ['verify', 'all 2 tasks done 2026-11-12']);
  assert.equal(git(root, 'status', '--porcelain', '--untracked-files=no'), '');
});

test('done refuses out of order and with nothing staged, and leaves unstaged files out of the commit', t => {
  const root = makeProject(t);
  assert.match(dflow(root, ['done', '2', '-m', 'x']).stderr, /Task 2 waits on Task 1/);
  write(root, 'verify1.mjs', PASS);
  assert.match(dflow(root, ['done', '1', '-m', 'x']).stderr, /nothing is staged/);
  stageTask1(root);
  write(root, 'src/limit.mjs', 'export const parseLimit = () => 1;\n');
  write(root, 'notes with space.txt', 'scratch\n');
  const done = dflow(root, ['done', '1', '-m', 'x']);
  assert.equal(done.status, 0, done.stderr);
  assert.equal(git(root, 'show', 'HEAD:src/limit.mjs'), 'export const parseLimit = () => null;');
  assert.match(git(root, 'diff', '--name-only'), /^src\/limit\.mjs$/m);
});

test('block is derived from the log, skips the task and unblock restores it', t => {
  const root = makeProject(t, { plan: PLAN.replace('**After:** 1', '**After:** —') });
  const blocked = dflow(root, ['block', '1', 'the API key is missing']);
  assert.equal(blocked.status, 0, blocked.stderr);
  assert.match(blocked.stdout, /Continue with Task 2/);
  fs.rmSync(path.join(root, '.dflow'), { recursive: true });
  const status = JSON.parse(dflow(root, ['status', '--json']).stdout);
  assert.deepEqual(status.plan.blocked, [{ number: 1, reason: 'the API key is missing' }]);
  assert.match(dflow(root, ['next']).stdout, /### Task 2/);
  assert.match(dflow(root, ['done', '1', '-m', 'x']).stderr, /Task 1 is blocked/);
  assert.equal(dflow(root, ['unblock', '1', 'key issued']).status, 0);
  assert.deepEqual(JSON.parse(dflow(root, ['status', '--json']).stdout).plan.blocked, []);
});

test('the reset line appears once the context passes the threshold', t => {
  const root = makeProject(t);
  stageTask1(root);
  write(root, '.dflow/context/sess-a.json', JSON.stringify({ session: 'sess-a', tokens: 162000, window: 1000000, at: new Date().toISOString() }));
  const env = { CLAUDE_CODE_SESSION_ID: 'sess-a' };
  const done = dflow(root, ['done', '1', '-m', 'feat: parse'], { env });
  assert.match(done.stdout, /RESET: the context is 162k, past the 150k threshold/);
  assert.match(dflow(root, ['context'], { env }).stdout, /context 162k of 1M · resets at 150k · read from the mod/);
  // Another session open in this checkout has a figure of its own.
  assert.match(dflow(root, ['context'], { env: { CLAUDE_CODE_SESSION_ID: 'sess-b' } }).stdout, /^context size unknown/);
  // Run by hand, the CLI reads the freshest figure.
  assert.match(dflow(root, ['context']).stdout, /context 162k of 1M/);
});

test('a context read only from the transcript prints no reset line, since only the mod compacts', t => {
  const root = makeProject(t);
  stageTask1(root);
  write(root, '.transcripts/big.jsonl', `${JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 162000 } } })}\n`);
  dflow(root, ['status']);
  const file = path.join(root, '.dflow/state.json');
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...state, transcript: path.join(root, '.transcripts/big.jsonl') }));
  assert.match(dflow(root, ['context']).stdout, /context 162k/);
  const done = dflow(root, ['done', '1', '-m', 'feat: parse']);
  assert.equal(done.status, 0, done.stderr + done.stdout);
  assert.doesNotMatch(done.stdout, /RESET:/);
  assert.equal(fs.existsSync(path.join(root, '.dflow/reset.json')), false);
});

test('a transcript moved by entering a worktree is found by its session id', t => {
  const root = makeProject(t);
  dflow(root, ['status']);
  const file = path.join(root, '.dflow/state.json');
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...state, transcripts: { 'sess-a': path.join(root, '.transcripts/gone/sess-a.jsonl') } }));
  write(root, '.test-home/.claude/projects/worktree/sess-a.jsonl', `${JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 162000 } } })}\n`);
  assert.match(dflow(root, ['context'], { env: { CLAUDE_CODE_SESSION_ID: 'sess-a' } }).stdout, /context 162k/);
  assert.match(dflow(root, ['context'], { env: { CLAUDE_CODE_SESSION_ID: 'sess-b' } }).stdout, /^context size unknown/);
});

test('a torn context file reads as no figure and breaks no command', t => {
  const root = makeProject(t);
  stageTask1(root);
  write(root, '.dflow/context/sess-a.json', '{"session":"sess-a","tok');
  const env = { CLAUDE_CODE_SESSION_ID: 'sess-a' };
  assert.equal(dflow(root, ['status'], { env }).status, 0);
  assert.equal(dflow(root, ['status']).status, 0);
  const done = dflow(root, ['done', '1', '-m', 'feat: parse'], { env });
  assert.equal(done.status, 0, done.stderr + done.stdout);
  assert.match(done.stdout, /### Task 2: Draw the meter/);
  assert.equal(fs.existsSync(path.join(root, '.dflow/context/sess-a.json')), false);
});

test('log appends a decision line and rejects kinds the CLI writes itself', t => {
  const root = makeProject(t);
  assert.equal(dflow(root, ['log', '1', 'D', 'a function, not a class']).status, 0);
  assert.equal(dflow(root, ['log', '-', 'G', 'the suite needs TZ=UTC']).status, 0);
  assert.equal(dflow(root, ['log', '1', 'B', 'x']).status, 1);
  assert.deepEqual(parsePlan(read(root, PLAN_FILE)).log.map(entry => [entry.task, entry.kind]), [[1, 'D'], [null, 'G']]);
});

test('done runs no command named in the plan: a failing verify still ticks and commits', t => {
  const root = makeProject(t);
  stageTask1(root, 'import fs from "node:fs"; fs.writeFileSync("side-effect.txt", "ran\\n"); process.exit(3);\n');
  const done = dflow(root, ['done', '1', '-m', 'feat: parse']);
  assert.equal(done.status, 0, done.stderr + done.stdout);
  assert.equal(git(root, 'log', '-1', '--format=%s'), 'feat: parse');
  assert.equal(parsePlan(read(root, PLAN_FILE)).tasks[0].done, true);
  assert.equal(fs.existsSync(path.join(root, 'side-effect.txt')), false);
});

test('done refuses neither files outside the task nor a deleted test, and keeps no count', t => {
  const root = makeProject(t);
  stageTask1(root);
  write(root, 'other.mjs', '1\n');
  git(root, 'add', 'other.mjs');
  const first = dflow(root, ['done', '1', '-m', 'feat: parse']);
  assert.equal(first.status, 0, first.stderr);
  assert.match(git(root, 'show', '--name-only', '--format=', 'HEAD'), /^other\.mjs$/m);
  write(root, 'src/meter.mjs', '1\n');
  git(root, 'rm', '-q', 'tests/limit.test.mjs');
  git(root, 'add', 'src');
  const second = dflow(root, ['done', '2', '-m', 'feat: draw']);
  assert.equal(second.status, 0, second.stderr);
  assert.match(git(root, 'show', '--name-status', '--format=', 'HEAD'), /^D\ttests\/limit\.test\.mjs$/m);
  assert.equal(dflow(root, ['done', '2', '-m', 'again']).status, 1);
  assert.equal(parsePlan(read(root, PLAN_FILE)).log.length, 0);
  assert.doesNotMatch(read(root, '.dflow/state.json'), /attempts/);
});

test('amend is an unknown command, and --extra and --weaken are unknown options', t => {
  const root = makeProject(t);
  const amend = dflow(root, ['amend', '1', '--verify', 'x', '--reason', 'y']);
  assert.notEqual(amend.status, 0);
  assert.match(amend.stderr, /unknown command "amend"/);
  stageTask1(root);
  for (const flag of ['--extra', '--weaken']) {
    const result = dflow(root, ['done', '1', '-m', 'feat: parse', flag, 'why']);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, new RegExp(`Unknown option '${flag}'`));
  }
  assert.equal(parsePlan(read(root, PLAN_FILE)).tasks[0].done, false);
});
