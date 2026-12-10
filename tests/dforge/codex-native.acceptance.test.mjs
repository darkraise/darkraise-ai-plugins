import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const plugin = fileURLToPath(new URL('../../plugins/dforge/', import.meta.url));
function world(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'native-workflow-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, HOME: root, CODEX_HOME: path.join(root, 'codex'), CODEX_THREAD_ID: 'thread-a', DFORGE_NO_SETTINGS: '1' };
  for (const key of ['CLAUDE_CODE_SESSION_ID', 'CODEX_SESSION_ID', 'CLAUDE_CONFIG_DIR', 'AR_SESSION', 'DFORGE_STORES_SHARED']) delete env[key];
  function run(command, args, extra = {}) {
    return spawnSync(command, args, { cwd: root, env: { ...env, ...extra }, encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] });
  }
  const git = (...args) => { const r = run('git', args); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  git('init', '-q'); git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'fixture');
  const script = (name, args, extra) => run('bash', [path.join(plugin, 'scripts', name), ...args], extra);
  return { root, script, git, run };
}

test('native next-step infers host and stable key; claims exclude another thread and surface questions', t => {
  const w = world(t);
  const args = ['--adhoc', '--phase', 'design', '--next', 'Continue the repair'];
  const first = w.script('next-step', args);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /codex -m/);
  assert.equal(fs.existsSync(path.join(w.root, '.claude/dforge/sessions/turns')), false);
  const target = w.script('next-step', ['--target', ...args]).stdout.trim();
  assert.equal(fs.existsSync(target), true);
  assert.equal(w.script('next-step', ['--target', ...args]).stdout.trim(), target);
  assert.equal(w.script('handoff', ['question', target, 'Choose the deployment target']).status, 0);
  const claim = w.script('handoff', ['claim', target]);
  assert.equal(claim.status, 0, claim.stderr);
  assert.match(claim.stdout, /open questions: 1/);
  assert.equal(w.script('handoff', ['claim', target], { CODEX_THREAD_ID: 'thread-b' }).status, 3);
  assert.equal(w.script('next-step', ['--key', path.basename(target, '.md'), ...args], { CODEX_THREAD_ID: 'thread-b' }).status, 7);
  assert.equal(w.script('handoff', ['release', target]).status, 0);
  assert.equal(w.script('handoff', ['claim', target], { CODEX_THREAD_ID: 'thread-b' }).status, 0);
});

test('an unidentified resume reports questions without pretending it acquired a claim', t => {
  const w = world(t);
  const file = path.join(w.root, 'pending.md');
  fs.writeFileSync(file, '## Open questions\n- Which target?\n');
  const r = w.script('handoff', ['claim', file], { CODEX_THREAD_ID: '' });
  assert.equal(r.status, 6);
  assert.match(r.stdout, /open questions: 1/);
});

test('native risk-3 completion requires a reviewed result', t => {
  const w = world(t);
  const plan = 'risk.md';
  fs.writeFileSync(path.join(w.root, plan), '# Risk\n\n**Host:** codex\n\n### Task 1: change\n\n**Evaluation:** files=0, spec=0, coupling=0, risk=3; weighted routing score=6\n');
  const ledger = path.join(w.root, '.dforge/sdd/risk'); fs.mkdirSync(ledger, { recursive: true });
  fs.writeFileSync(path.join(ledger, 'progress.md'), `# SDD ledger — plan: ${plan}\nTask 1: implementer inline (assigned; base ${w.git('rev-parse', '--short', 'HEAD')})\n`);
  const r = w.script('task-close', [plan, '1', 'done: change; verified: check; remaining: none; discovered: none; assumptions: none']);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /risk.3.*review/i);
  assert.doesNotMatch(fs.readFileSync(path.join(ledger, 'progress.md'), 'utf8'), /Task 1: complete/);
});

test('startup resolves paths, explains auto run, and remembers explicit choices per thread', t => {
  const w = world(t);
  const first = w.script('codex-session', ['show']);
  assert.equal(first.status, 0, first.stderr);
  const state = JSON.parse(first.stdout);
  assert.equal(path.resolve(state.docs), path.resolve(w.root, 'docs/dforge'));
  assert.equal(typeof state.autoRun.available, 'boolean');
  assert.equal(state.autoRun.requested, 'ask');
  const questions = ['workflow', 'worktree', 'finish'];
  assert.deepEqual(state.questions, questions);
  for (const [key, value] of [['workflow', 'full'], ['worktree', 'current'], ['finish', 'keep'], ['autoRun', 'off']]) {
    assert.equal(w.script('codex-session', ['set', key, value]).status, 0);
  }
  const saved = JSON.parse(w.script('codex-session', ['show']).stdout);
  assert.deepEqual(saved.questions, []);
  assert.equal(saved.choices.worktree, 'current');
  const other = JSON.parse(w.script('codex-session', ['show'], { CODEX_THREAD_ID: 'thread-b' }).stdout);
  assert.deepEqual(other.questions, questions);
  assert.equal(w.script('codex-session', ['set', 'workflow', 'auto']).status, 2);
});

test('native checkpoints request a handoff after three distinct tasks, without double-counting retries', t => {
  const w = world(t);
  for (const n of ['1', '1', '2']) {
    const r = w.script('codex-session', ['checkpoint', 'plan.md', n]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /continue/);
  }
  assert.match(w.script('codex-session', ['checkpoint', 'plan.md', '3']).stdout, /handoff/);
  assert.match(w.script('codex-session', ['checkpoint', 'plan.md', '4'], { CODEX_THREAD_ID: 'thread-b' }).stdout, /continue/);
});


test('preferences survive entering a worktree and simultaneous answers are retained', t => {
  const w = world(t);
  const helper = path.join(plugin, 'scripts/codex-session');
  const batch = w.run('bash', ['-c', 'bash "$1" set workflow full >/dev/null & a=$!; bash "$1" set worktree separate >/dev/null & b=$!; bash "$1" set finish keep >/dev/null & c=$!; wait "$a" && wait "$b" && wait "$c"', '_', helper]);
  assert.equal(batch.status, 0, batch.stderr);
  const choices = JSON.parse(w.script('codex-session', ['show']).stdout).choices;
  assert.deepEqual(choices, { workflow: 'full', worktree: 'separate', finish: 'keep', autoRun: 'ask' });
  const linked = path.join(w.root, 'linked');
  w.git('worktree', 'add', '-qb', 'fix', linked);
  const entered = w.run('bash', ['-c', 'cd "$1" && bash "$2" show', '_', linked, helper]);
  assert.equal(entered.status, 0, entered.stderr);
  const state = JSON.parse(entered.stdout);
  assert.equal(state.choices.workflow, 'full');
  assert.equal(state.choices.finish, 'keep');
  assert.deepEqual(state.questions, state.autoRun.available ? ['autoRun'] : []);
  assert.equal(path.resolve(state.docs), path.resolve(linked, 'docs/dforge'));
  assert.equal(w.script('codex-session', ['set', 'workflow', 'fast']).status, 2, 'request-only fast must not become a thread preference');
  assert.equal(w.script('codex-session', ['set', 'workflow', 'fast-session']).status, 0);
});
