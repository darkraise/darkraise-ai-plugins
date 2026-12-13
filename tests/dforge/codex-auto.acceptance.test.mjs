import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lib = path.join(root, 'plugins/dforge/scripts/lib');
function fixture(t) {
  // The long name: Windows hands out TEMP in its 8.3 form, git prints the long one.
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'dforge-auto-')));
  const cwd = path.join(temp, 'repo'); fs.mkdirSync(cwd);
  const env = { ...process.env, HOME: temp, CODEX_HOME: path.join(temp, 'codex'), CODEX_THREAD_ID: '', CODEX_SESSION_ID: '', CLAUDE_CODE_SESSION_ID: '' };
  const git = (...args) => spawnSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(git('init', '-q').status, 0);
  fs.writeFileSync(path.join(cwd, 'plan.md'), '# Approved work\nImplement and verify the requested change.\n');
  assert.equal(git('add', '.').status, 0);
  assert.equal(git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'initial').status, 0);
  const guard = path.join(temp, 'plugins.json'); fs.writeFileSync(guard, '[]'); env.WORKFLOW_GUARD_CODEX_LIST = guard;
  const call = (script, args = [], more = {}) => spawnSync(process.execPath, [path.join(lib, `${script}.mjs`), ...args], { cwd, env: { ...env, ...more }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 });
  t.after(async () => {
    const listed = call('codex-auto', ['status']);
    if (listed.status === 0) {
      for (const state of JSON.parse(listed.stdout)) if (state.workerAlive) call('codex-auto', ['stop', state.id]);
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const r = call('codex-auto', ['status']);
        if (r.status !== 0 || !JSON.parse(r.stdout).some(s => s.workerAlive)) break;
        await delay(50);
      }
    }
    // Windows keeps the checkout busy for up to ~20 s after a background worker
    // exits, with no process of ours left (probe runs 48500306759, 48501219368).
    // rmSync's maxRetries does not cover EBUSY on a nested directory, so wait here.
    // A worker also exits a moment after its state reads it gone, still
    // releasing its state lock (ENOTEMPTY) or holding its cwd (EPERM on Windows).
    for (let waited = 0; ; waited += 250) {
      try { fs.rmSync(temp, { recursive: true, force: true }); break; }
      catch (error) { if (!['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(error.code) || waited >= 30000) throw error; }
      await delay(250);
    }
  });
  return { temp, cwd, env, call, git };
}

function runner(f, mode = 'journey') {
  return { ...f.env, NODE_ENV: 'test', DFORGE_CODEX_TEST_SERVER: path.join(root, 'tests/dforge/fixtures/codex-auto-server.mjs'), DFORGE_AUTO_TEST_MODE: mode, DFORGE_AUTO_TEST_LOG: path.join(f.temp, 'rpc.jsonl') };
}
const startArgs = ['start', '--plan', 'plan.md', '--isolation', 'current', '--finish', 'keep'];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function statusUntil(f, id, predicate) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    // A failed run exits 1 with its reason in the state on stdout.
    const r = f.call('codex-auto', ['status', id]); assert.equal(r.status, 0, r.stderr || r.stdout);
    const state = JSON.parse(r.stdout); if (predicate(state)) return state;
    await delay(40);
  }
  assert.fail('runner did not reach the expected state');
}

test('runner continues across turns and a fresh handoff, then completes and reaps its server', t => {
  const f = fixture(t);
  const r = f.call('codex-auto', [...startArgs, '--foreground'], runner(f));
  assert.equal(r.status, 0, r.stderr);
  const state = JSON.parse(r.stdout);
  assert.equal(state.status, 'complete'); assert.equal(state.turns, 3);
  const messages = fs.readFileSync(path.join(f.temp, 'rpc.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(messages.filter(x => x.method === 'thread/start').length, 2);
  assert.equal(messages.filter(x => x.method === 'turn/start').length, 3);
  assert.equal(messages.find(x => x.method === 'thread/start').params.approvalPolicy, 'on-request');
  assert.equal(messages.find(x => x.method === 'thread/start').params.approvalsReviewer, 'user');
  const turn = messages.find(x => x.method === 'turn/start').params;
  assert.equal(turn.approvalsReviewer, 'user');
  assert.equal(turn.sandboxPolicy.networkAccess, false);
  assert.equal(turn.sandboxPolicy.excludeTmpdirEnvVar, true);
  assert.equal(turn.sandboxPolicy.excludeSlashTmp, true);
  assert.ok(fs.statSync(state.reviewScratch).isDirectory());
  assert.deepEqual(turn.sandboxPolicy.writableRoots.map(p => path.resolve(p)), [path.resolve(f.cwd), state.reviewScratch]);
  assert.ok(path.relative(state.reviewScratch, state.stateFile).startsWith('..'));
  assert.ok(path.relative(f.cwd, state.reviewScratch).startsWith('..'));
  assert.match(turn.input[0].text, /DFORGE_CODEX_REVIEW_SCRATCH/);
  assert.equal(messages.find(m => m.fixtureScratch).fixtureScratch, state.reviewScratch);
  assert.ok(path.relative(f.cwd, state.stateFile).startsWith('..'), 'the model cannot write its approval channel');
});

test('runner rejects malformed output and unexpected server exit, and pauses at limits', t => {
  for (const mode of ['malformed', 'crash', 'failed', 'oversized', 'stall', 'hang']) {
    const f = fixture(t);
    assert.equal(f.call('codex-config', ['set', 'turnTimeoutSeconds', '1']).status, 0);
    const r = f.call('codex-auto', [...startArgs, '--foreground'], runner(f, mode));
    const state = JSON.parse(r.stdout);
    assert.equal(state.status, ['stall', 'hang'].includes(mode) ? 'paused' : 'failed', r.stderr + r.stdout);
    assert.ok(state.reason);
  }
});

test('background approval waits for an explicit response and duplicate runners cannot edit the checkout', async t => {
  const f = fixture(t); const env = runner(f, 'approval');
  const r = f.call('codex-auto', startArgs, env); assert.equal(r.status, 0, r.stderr);
  const { id } = JSON.parse(r.stdout);
  const waiting = await statusUntil(f, id, s => s.status === 'waiting');
  assert.equal(waiting.pending.method, 'item/commandExecution/requestApproval');
  const duplicate = f.call('codex-auto', [...startArgs, '--foreground'], env);
  assert.notEqual(duplicate.status, 0);
  const response = path.join(f.temp, 'response.json'); fs.writeFileSync(response, '{"decision":"accept"}');
  assert.equal(f.call('codex-auto', ['respond', id, '--request', 'wrong', '--response-file', response]).status, 2);
  assert.equal(f.call('codex-auto', ['respond', id, '--request', waiting.pending.token, '--response-file', response]).status, 0);
  const done = await statusUntil(f, id, s => s.status === 'complete' && !s.workerAlive);
  assert.equal(done.turns, 1);
});

test('pause interrupts; explicit resume continues the saved thread; stop is terminal', async t => {
  const f = fixture(t);
  const r = f.call('codex-auto', startArgs, runner(f, 'hang')); assert.equal(r.status, 0, r.stderr);
  const { id } = JSON.parse(r.stdout);
  await statusUntil(f, id, s => s.status === 'running' && s.turnId);
  assert.equal(f.call('codex-auto', ['pause', id]).status, 0);
  const paused = await statusUntil(f, id, s => s.status === 'paused' && !s.workerAlive);
  assert.ok(paused.threadId);
  const resumed = f.call('codex-auto', ['resume', id, '--foreground'], runner(f, 'complete'));
  assert.equal(resumed.status, 0, resumed.stderr); assert.equal(JSON.parse(resumed.stdout).status, 'complete');
  assert.notEqual(f.call('codex-auto', ['resume', id]).status, 0);
});

test('invalid starts do not corrupt status and terminal workers cannot be restarted privately', t => {
  const f = fixture(t);
  assert.deepEqual(JSON.parse(f.call('codex-auto', ['status']).stdout), []);
  assert.equal(fs.existsSync(path.join(f.temp, '.dforge')), false, 'status must not create user storage');
  assert.equal(f.call('codex-auto', ['start', '--plan', 'missing.md', '--isolation', 'current', '--finish', 'keep'], runner(f)).status, 2);
  assert.deepEqual(JSON.parse(f.call('codex-auto', ['status']).stdout), []);
  const completed = JSON.parse(f.call('codex-auto', [...startArgs, '--foreground'], runner(f, 'complete')).stdout);
  assert.equal(f.call('codex-auto', ['_worker', completed.id, 'fake-token'], runner(f)).status, 2);
  assert.equal(JSON.parse(f.call('codex-auto', ['status', completed.id]).stdout).status, 'complete');
});

test('stop cannot be downgraded by pause, and a stopped unclaimed launch cannot start later', t => {
  const f = fixture(t);
  const done = JSON.parse(f.call('codex-auto', [...startArgs, '--foreground'], runner(f, 'complete')).stdout);
  const original = fs.readFileSync(done.stateFile, 'utf8');
  try {
    fs.writeFileSync(done.stateFile, JSON.stringify({ ...JSON.parse(original), status: 'running', pid: process.pid, control: 'stop' }));
    assert.equal(JSON.parse(f.call('codex-auto', ['pause', done.id]).stdout).control, 'stop');
    fs.writeFileSync(done.stateFile, JSON.stringify({ ...JSON.parse(original), status: 'starting', pid: null, control: null, launchToken: 'not-yet-claimed' }));
    assert.equal(JSON.parse(f.call('codex-auto', ['stop', done.id]).stdout).status, 'stopped');
    assert.equal(f.call('codex-auto', ['_worker', done.id, 'not-yet-claimed'], runner(f)).status, 2);
  } finally { fs.writeFileSync(done.stateFile, original); }
});

test('failure to write a handoff mirror cannot undo an authoritative completed result', async t => {
  const f = fixture(t);
  const r = f.call('codex-auto', startArgs, runner(f, 'approval'));
  assert.equal(r.status, 0, r.stderr); const { id } = JSON.parse(r.stdout);
  const waiting = await statusUntil(f, id, s => s.status === 'waiting');
  fs.mkdirSync(path.join(path.dirname(waiting.stateFile), 'handoff.json'));
  const response = path.join(f.temp, 'response.json'); fs.writeFileSync(response, '{"decision":"accept"}');
  f.call('codex-auto', ['respond', id, '--request', waiting.pending.token, '--response-file', response]);
  const done = await statusUntil(f, id, s => s.status === 'complete' && !s.workerAlive);
  assert.equal(done.last.status, 'complete');
  assert.equal(f.call('codex-auto', ['resume', id], runner(f)).status, 2);
});

test('resume rejects changed branches, keeps captured permissions, and refreshes its bounded budget', t => {
  const f = fixture(t);
  f.call('codex-config', ['set', 'maxTurns', '1']);
  f.call('codex-config', ['set', 'sandbox', 'read-only']);
  const first = JSON.parse(f.call('codex-auto', [...startArgs, '--foreground'], runner(f)).stdout);
  assert.equal(first.status, 'paused'); assert.equal(first.workerAlive, false); assert.equal(first.turns, 1);
  const original = f.git('branch', '--show-current').stdout.trim();
  assert.equal(f.git('checkout', '-qb', 'another').status, 0);
  assert.equal(f.call('codex-auto', ['resume', first.id, '--foreground'], runner(f, 'complete')).status, 2);
  assert.equal(f.git('checkout', '-q', original).status, 0);
  f.call('codex-config', ['set', 'sandbox', 'workspace-write']);
  f.call('codex-config', ['set', 'networkAccess', 'true']);
  const r = f.call('codex-auto', ['resume', first.id, '--foreground'], runner(f, 'complete'));
  assert.equal(r.status, 0, r.stderr); const done = JSON.parse(r.stdout);
  assert.equal(done.config.sandbox, 'read-only'); assert.equal(done.config.networkAccess, false);
  assert.equal(done.status, 'complete'); assert.equal(done.turns, 2);
});

test('file approvals expose the diff for a child thread and user-input responses are validated', async t => {
  for (const mode of ['files', 'question']) {
    const f = fixture(t), env = runner(f, mode);
    const r = f.call('codex-auto', startArgs, env); assert.equal(r.status, 0, r.stderr);
    const { id } = JSON.parse(r.stdout);
    const waiting = await statusUntil(f, id, s => s.status === 'waiting');
    if (mode === 'files') {
      assert.equal(waiting.pending.params.threadId, 'review-child');
      assert.match(waiting.pending.proposedChanges[0].diff, /proposed change/);
    }
    const response = path.join(f.temp, 'response.json');
    fs.writeFileSync(response, mode === 'files' ? '{"decision":"acceptForSession"}' : '{"answers":{}}');
    assert.equal(f.call('codex-auto', ['respond', id, '--request', waiting.pending.token, '--response-file', response]).status, 2);
    if (mode === 'question') {
      fs.writeFileSync(response, '{"answers":{"choice":{"answers":["  "]}}}');
      assert.equal(f.call('codex-auto', ['respond', id, '--request', waiting.pending.token, '--response-file', response]).status, 2);
      assert.equal(JSON.parse(f.call('codex-auto', ['status', id]).stdout).pending.token, waiting.pending.token);
    }
    fs.writeFileSync(response, mode === 'files' ? '{"decision":"decline"}' : '{"answers":{"choice":{"answers":["first"]}}}');
    assert.equal(f.call('codex-auto', ['respond', id, '--request', waiting.pending.token, '--response-file', response]).status, 0);
    await statusUntil(f, id, s => s.status === 'complete' && !s.workerAlive);
  }
});

test('restart invalidates old request tokens even when server IDs repeat; live duplicate worker cannot clobber state', async t => {
  const f = fixture(t), env = runner(f, 'approval');
  const r = f.call('codex-auto', startArgs, env); assert.equal(r.status, 0, r.stderr);
  const { id } = JSON.parse(r.stdout);
  const first = await statusUntil(f, id, s => s.status === 'waiting');
  assert.equal(f.call('codex-auto', ['_worker', id, 'fake-token'], env).status, 2);
  assert.equal(JSON.parse(f.call('codex-auto', ['status', id]).stdout).status, 'waiting');
  f.call('codex-auto', ['pause', id]); await statusUntil(f, id, s => s.status === 'paused' && !s.workerAlive);
  assert.equal(f.call('codex-auto', ['resume', id], env).status, 0);
  const second = await statusUntil(f, id, s => s.status === 'waiting');
  assert.equal(first.pending.id, second.pending.id); assert.notEqual(first.pending.token, second.pending.token);
  const response = path.join(f.temp, 'response.json'); fs.writeFileSync(response, '{"decision":"accept"}');
  assert.equal(f.call('codex-auto', ['respond', id, '--request', first.pending.token, '--response-file', response]).status, 2);
  f.call('codex-auto', ['pause', id]); f.call('codex-auto', ['stop', id]);
  await statusUntil(f, id, s => s.status === 'stopped' && !s.workerAlive);
  assert.equal(f.call('codex-auto', ['resume', id], env).status, 2);
});

test('configured external docs can be run without granting the controller directory to the worker', t => {
  const f = fixture(t);
  const dir = path.join(f.temp, '.dforge'), mirror = path.join(dir, 'mirror/project');
  const docs = path.join(mirror, 'dforge'); fs.mkdirSync(docs, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ darkmemEnabled: true, darkmem: { url: 'http://127.0.0.1:9', api_key_env: 'DARKMEM_API_KEY', repos: { [f.cwd]: { project: 'project' } } } }));
  fs.writeFileSync(path.join(dir, 'stores.json'), JSON.stringify({ [f.cwd]: { project: 'project', mirror, documents: 'darkmem', progress: 'darkmem' } }));
  const plan = path.join(docs, 'plan.md'); fs.writeFileSync(plan, '# Approved plan');
  const r = f.call('codex-auto', ['start', '--plan', plan, '--isolation', 'current', '--finish', 'keep', '--foreground'], { ...runner(f, 'complete'), DARKMEM_API_KEY: 'fixture' });
  assert.equal(r.status, 0, r.stderr); const state = JSON.parse(r.stdout);
  assert.equal(path.resolve(state.artifact), plan);
  assert.ok(state.writableRoots.some(p => path.resolve(p) === docs));
  assert.ok(state.writableRoots.some(p => path.resolve(p) === path.join(mirror, 'work/sdd')));
  assert.ok(state.writableRoots.some(p => path.resolve(p) === path.join(mirror, 'work/handoff')));
  assert.ok(!state.writableRoots.some(p => path.resolve(p) === dir));
});

// The fixture server removes its own working directory, which Windows refuses while a process runs in it.
const removesLiveCwd = { skip: process.platform === 'win32' };
test('completed cleanup may remove its worktree without turning a verified result into a failure', removesLiveCwd, t => {
  const f = fixture(t);
  const r = f.call('codex-auto', ['start', '--plan', 'plan.md', '--isolation', 'current', '--finish', 'merge', '--foreground'], runner(f, 'removed'));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).status, 'complete');
  assert.equal(fs.existsSync(f.cwd), false);
});

test('a stopped worker releases its checkout lock before its state reads it gone', async t => {
  const f = fixture(t);
  // At the release of the checkout lock (base/checkout-*/.sync.lock), the
  // worker (argv: self _worker <id> <token>) logs whether its state
  // (base/<id>/state.json) already shows no pid.
  const hook = path.join(f.temp, 'release-order.mjs'), log = path.join(f.temp, 'release-order.log');
  fs.writeFileSync(hook, `import fs from 'node:fs';\nimport path from 'node:path';\nconst rename = fs.renameSync;\n`
    + `fs.renameSync = (from, to) => {\n  const m = /^(.*)[\\\\/]checkout-[0-9a-f]+[\\\\/]\\.sync\\.lock$/.exec(String(from));\n`
    + `  if (m) fs.appendFileSync(${JSON.stringify(log)}, JSON.parse(fs.readFileSync(path.join(m[1], process.argv[3], 'state.json'), 'utf8')).pid === null ? 'gone\\n' : 'held\\n');\n`
    + `  return rename(from, to);\n};\n`);
  const env = { ...runner(f, 'hang'), NODE_OPTIONS: `--import=${pathToFileURL(hook).href}` };
  const started = f.call('codex-auto', startArgs, env); assert.equal(started.status, 0, started.stderr);
  const { id } = JSON.parse(started.stdout);
  await statusUntil(f, id, s => s.status === 'running' && s.turnId);
  assert.equal(f.call('codex-auto', ['stop', id]).status, 0);
  await statusUntil(f, id, s => !s.workerAlive);
  assert.equal(fs.readFileSync(log, 'utf8'), 'held\n', 'the checkout lock was released after the state cleared the pid');
});

test('native finish seeding honors repo overrides and a live run choice over shared user defaults', async t => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.temp, '.dforge'), { recursive: true });
  fs.writeFileSync(path.join(f.temp, '.dforge/config.json'), '{"finishAction":"pr"}');
  assert.equal(f.call('codex-config', ['set', 'finishAction', 'keep']).status, 0);
  const finish = (plan, env) => spawnSync('bash', [path.join(root, 'plugins/dforge/scripts/finish-choice'), 'get', '--plan', plan], { cwd: f.cwd, env: { ...f.env, DFORGE_NO_SETTINGS: '', ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const seeded = finish('plan.md', { CODEX_THREAD_ID: 'native-test' });
  assert.equal(seeded.status, 0, seeded.stderr); assert.equal(JSON.parse(seeded.stdout).action, 'keep');
  f.call('codex-config', ['set', 'finishAction', 'pr']);
  fs.writeFileSync(path.join(f.cwd, 'run-plan.md'), '# Approved plan');
  const started = f.call('codex-auto', ['start', '--plan', 'run-plan.md', '--isolation', 'current', '--finish', 'keep'], runner(f, 'hang'));
  assert.equal(started.status, 0, started.stderr);
  const { id } = JSON.parse(started.stdout);
  await statusUntil(f, id, s => s.status === 'running' && s.turnId);
  const during = finish('run-plan.md', { DFORGE_CODEX_RUN_ID: id, CODEX_THREAD_ID: 'worker' });
  assert.equal(during.status, 0, during.stderr); assert.equal(JSON.parse(during.stdout).action, 'keep');
  const startup = f.call('codex-session', ['show'], { DFORGE_CODEX_RUN_ID: id, CODEX_THREAD_ID: 'worker' });
  assert.equal(startup.status, 0, startup.stderr);
  const shown = JSON.parse(startup.stdout); assert.equal(shown.autoRun.activeRun, id); assert.deepEqual(shown.questions, []);
});

test('linked worktree runner grants checkpoint storage and uses a writable checkout-local temp directory', t => {
  const f = fixture(t), work = path.join(f.temp, 'linked');
  assert.equal(f.git('worktree', 'add', '-qb', 'linked', work).status, 0);
  const r = spawnSync(process.execPath, [path.join(lib, 'codex-auto.mjs'), 'start', '--plan', 'plan.md', '--isolation', 'separate', '--finish', 'keep', '--foreground'],
    { cwd: work, env: runner(f, 'complete'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 });
  assert.equal(r.status, 0, r.stderr); const state = JSON.parse(r.stdout);
  assert.ok(state.writableRoots.some(p => path.resolve(p) === path.join(f.cwd, '.dforge/native')));
  assert.ok(path.resolve(state.tempDir).startsWith(work + path.sep));
  const checkpoint = spawnSync(process.execPath, [path.join(lib, 'codex-session.mjs'), 'checkpoint', 'plan.md', '1'], { cwd: work, env: { ...f.env, CODEX_THREAD_ID: 'worker', TMPDIR: state.tempDir }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(checkpoint.status, 0, checkpoint.stderr);
});

test('fast workflow does not ask for auto-run or isolation preferences', t => {
  const f = fixture(t);
  f.call('codex-config', ['set', 'fastMode', 'always']);
  const r = f.call('codex-session', ['show']); assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).questions, []);
});

test('native config validates values and reports scoped precedence without changing Claude settings', t => {
  const f = fixture(t);
  let r = f.call('codex-config', ['show']); assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).values.autoRun, 'ask');
  assert.equal(f.call('codex-config', ['set', '--scope', 'user', 'worktree', 'always']).status, 0);
  assert.equal(f.call('codex-config', ['set', 'worktree', 'never']).status, 0);
  r = f.call('codex-config', ['show']); const result = JSON.parse(r.stdout);
  assert.equal(result.values.worktree, 'never'); assert.equal(result.sources.worktree, 'repo');
  assert.equal(f.call('codex-config', ['set', 'maxTurns', '0']).status, 2);
  assert.equal(f.call('codex-config', ['set', 'sandbox', 'danger-full-access']).status, 2);
  assert.equal(f.call('codex-config', ['unset', 'worktree']).status, 0);
  assert.equal(JSON.parse(f.call('codex-config', ['show']).stdout).values.worktree, 'always');
  assert.equal(fs.existsSync(path.join(f.temp, '.claude/settings.json')), false);
  const env = JSON.parse(f.call('codex-config', ['show'], { DFORGE_CODEX_WORKTREE: 'never' }).stdout);
  assert.equal(env.values.worktree, 'never'); assert.equal(env.sources.worktree, 'environment');
  assert.equal(JSON.parse(f.call('codex-config', ['show'], { DFORGE_CODEX_WORKTREE: 'invalid' }).stdout).values.worktree, 'always');
  fs.writeFileSync(path.join(f.temp, '.dforge/config.json'), '{"autoRun":"invalid"}');
  const invalid = JSON.parse(f.call('codex-config', ['show']).stdout);
  assert.equal(invalid.values.autoRun, 'ask'); assert.equal(invalid.schema.autoRun.default, 'ask');
});

test('native config is shared across worktrees and concurrent answers survive', async t => {
  const f = fixture(t);
  const write = (key, value) => new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(lib, 'codex-config.mjs'), 'set', key, value], { cwd: f.cwd, env: f.env, stdio: 'ignore' }); child.on('exit', resolve);
  });
  assert.deepEqual(await Promise.all([write('maxTurns', '5'), write('finishAction', 'keep')]), [0, 0]);
  const work = path.join(f.temp, 'work'); assert.equal(f.git('worktree', 'add', '-qb', 'work', work).status, 0);
  const r = spawnSync(process.execPath, [path.join(lib, 'codex-config.mjs'), 'show'], { cwd: work, env: f.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(r.status, 0, r.stderr); const result = JSON.parse(r.stdout);
  assert.equal(result.values.maxTurns, 5); assert.equal(result.values.finishAction, 'keep');
});

const rpcCalls = (f, method) => fs.readFileSync(path.join(f.temp, 'rpc.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(m => m.method === method);
const planWithPair = '# Approved plan\n**Execution:** inline — codex gpt-6.2-astra / xhigh — implementation\n';

test('an asynchronous question survives server resolution and turn completion', t => {
  const f = fixture(t);
  const paused = JSON.parse(f.call('codex-auto', [...startArgs, '--foreground'], runner(f, 'async')).stdout);
  assert.equal(paused.status, 'paused');
  assert.match(JSON.stringify(paused.openQuestions), /Which target/);
  assert.match(JSON.stringify(paused.openQuestions), /Which region/);
  assert.equal(paused.pending, null);
  assert.equal(rpcCalls(f, 'turn/start').length, 1);
  assert.match(paused.nextAction, /--message/);
  assert.equal(f.call('codex-auto', ['resume', paused.id, '--foreground'], runner(f, 'complete')).status, 2);
  const resumed = f.call('codex-auto', ['resume', paused.id, '--foreground', '--message', 'Use staging in Europe'], runner(f, 'complete'));
  assert.equal(JSON.parse(resumed.stdout).status, 'complete');
  assert.match(rpcCalls(f, 'turn/start').at(-1).params.input[0].text, /Which target/);
});

test('a blocking question survives its deadline and the live token expires', async t => {
  const f = fixture(t);
  const env = { ...runner(f, 'question'), DFORGE_CODEX_TURN_TIMEOUT_SECONDS: '2' };
  const { id } = JSON.parse(f.call('codex-auto', startArgs, env).stdout);
  const waiting = await statusUntil(f, id, s => s.pending);
  const paused = await statusUntil(f, id, s => s.status === 'paused' && !s.workerAlive);
  assert.match(JSON.stringify(paused.openQuestions), /Which option/);
  assert.match(paused.nextAction, /--message/);
  assert.equal(paused.pending, null);
  const reply = path.join(f.temp, 'reply.json');
  fs.writeFileSync(reply, '{"answers":{"choice":{"answers":["first"]}}}');
  assert.equal(f.call('codex-auto', ['respond', id, '--request', waiting.pending.token, '--response-file', reply]).status, 2);
  assert.equal(f.call('codex-auto', ['resume', id, '--message', '  '], env).status, 2);
  const resumed = f.call('codex-auto', ['resume', id, '--message', 'first', '--foreground'], runner(f, 'complete'));
  assert.equal(JSON.parse(resumed.stdout).status, 'complete');
});

for (const mode of ['eof', 'lost-completion', 'lost-start-reply', 'crash']) {
  test(`${mode} reconciles the previous turn before any new dispatch`, t => {
    const f = fixture(t);
    let state = JSON.parse(f.call('codex-auto', [...startArgs, '--foreground'], runner(f, mode)).stdout);
    if (mode !== 'eof') {
      assert.equal(state.status, 'failed'); assert.ok(state.turnId || state.dispatchId);
      state = JSON.parse(f.call('codex-auto', ['resume', state.id, '--foreground'], runner(f, 'paged-history')).stdout);
    }
    assert.equal(state.status, mode === 'crash' ? 'paused' : 'complete');
    if (mode === 'lost-completion') assert.equal(state.last.verification, 'persisted verification');
    assert.equal(rpcCalls(f, 'turn/start').length, 1);
  });
}

test('a branch switch during work never changes the authorized continuation', t => {
  const f = fixture(t), original = f.git('symbolic-ref', 'HEAD').stdout.trim();
  const state = JSON.parse(f.call('codex-auto', [...startArgs, '--foreground'], runner(f, 'switch-branch')).stdout);
  assert.match(state.reason, /identity|branch/);
  assert.equal(state.identity.branch, original);
  assert.equal(rpcCalls(f, 'turn/start').length, 1);
});

test('plan pair is used across handoffs with per-setting overrides', t => {
  for (const override of [false, true]) {
    const f = fixture(t);
    fs.writeFileSync(path.join(f.cwd, 'plan.md'), planWithPair);
    const env = runner(f);
    if (override) env.DFORGE_CODEX_EFFORT = 'high';
    const done = JSON.parse(f.call('codex-auto', [...startArgs, '--foreground'], env).stdout);
    assert.equal(done.status, 'complete');
    assert.deepEqual(rpcCalls(f, 'thread/start').map(m => m.params.model), ['gpt-6.2-astra', 'gpt-6.2-astra']);
    assert.deepEqual(rpcCalls(f, 'turn/start').map(m => m.params.effort), Array(3).fill(override ? 'high' : 'xhigh'));
  }
});

test('spec planning names the generated plan explicitly or waits for its path', t => {
  for (const mode of ['spec-handoff', 'spec-ambiguous']) {
    const f = fixture(t);
    fs.writeFileSync(path.join(f.cwd, 'created-plan.md'), planWithPair);
    const env = runner(f, mode);
    let done = JSON.parse(f.call('codex-auto', ['start', '--spec', 'plan.md', '--finish', 'keep', '--isolation', 'current', '--foreground'], env).stdout);
    if (mode === 'spec-ambiguous') {
      assert.equal(done.status, 'paused');
      assert.match(done.nextAction, /--plan/);
      assert.equal(rpcCalls(f, 'turn/start').length, 1);
      done = JSON.parse(f.call('codex-auto', ['resume', done.id, '--plan', 'created-plan.md', '--foreground'], runner(f, 'complete')).stdout);
    }
    assert.equal(done.status, 'complete');
    assert.equal(rpcCalls(f, 'thread/start').at(-1).params.model, 'gpt-6.2-astra');
    assert.equal(rpcCalls(f, 'turn/start').at(-1).params.effort, 'xhigh');
  }
});

test('older failed controller records reconcile the latest saved server turn', t => {
  const f = fixture(t);
  const failed = JSON.parse(f.call('codex-auto', [...startArgs, '--foreground'], runner(f, 'lost-completion')).stdout);
  const older = JSON.parse(fs.readFileSync(failed.stateFile));
  delete older.execution; delete older.dispatchId; delete older.openQuestions;
  older.turnId = null;
  fs.writeFileSync(failed.stateFile, JSON.stringify(older));
  const done = JSON.parse(f.call('codex-auto', ['resume', failed.id, '--foreground'], runner(f, 'paged-history')).stdout);
  assert.equal(done.last.verification, 'persisted verification');
  assert.equal(rpcCalls(f, 'turn/start').length, 1);
});

test('turn completion and server cleanup cannot authorize an unanswered blocking question', t => {
  for (const mode of ['resolved-question', 'completed-question']) {
    const f = fixture(t);
    const state = JSON.parse(f.call('codex-auto', [...startArgs, '--foreground'], runner(f, mode)).stdout);
    assert.equal(state.status, 'paused');
    assert.match(JSON.stringify(state.openQuestions), /Which target/);
    const done = JSON.parse(f.call('codex-auto', ['resume', state.id, '--foreground', '--message', 'staging'], runner(f, 'complete')).stdout);
    assert.equal(done.status, 'paused');
    assert.match(done.nextAction, /review/i);
    assert.equal(rpcCalls(f, 'turn/start').length, 1, 'a completed finish cannot be repeated to deliver the answer');
  }
});

test('keep and wait reject a terminal result from a changed branch', t => {
  for (const finish of ['keep', 'wait']) {
    const f = fixture(t);
    const branch = f.git('branch', '--show-current').stdout.trim();
    const done = JSON.parse(f.call('codex-auto', ['start', '--plan', 'plan.md', '--isolation', 'current', '--finish', finish, '--foreground'], runner(f, 'switch-and-finish')).stdout);
    assert.equal(done.status, 'failed');
    assert.match(done.reason, /branch/);
    assert.equal(f.git('switch', '-q', branch).status, 0);
    assert.equal(f.call('codex-auto', ['resume', done.id, '--foreground'], runner(f, 'complete')).status, 2);
    assert.equal(rpcCalls(f, 'turn/start').length, 1);
  }
});

test('recovery can adopt verified integration after its authorized worktree was removed', removesLiveCwd, t => {
  const f = fixture(t), work = path.join(f.temp, 'linked');
  assert.equal(f.git('worktree', 'add', '-qb', 'linked', work).status, 0);
  const start = spawnSync(process.execPath, [path.join(lib, 'codex-auto.mjs'), 'start', '--plan', 'plan.md', '--isolation', 'separate', '--finish', 'merge', '--foreground'],
    { cwd: work, env: runner(f, 'lost-cleanup'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 });
  assert.equal(start.status, 1, start.stderr);
  assert.equal(fs.existsSync(work), false);
  const done = f.call('codex-auto', ['resume', JSON.parse(start.stdout).id, '--foreground'], runner(f, 'complete'));
  assert.equal(done.status, 0, done.stderr);
  assert.equal(JSON.parse(done.stdout).last.verification, 'persisted verification');
  assert.equal(rpcCalls(f, 'thread/read').length, 1);
  assert.equal(rpcCalls(f, 'thread/resume').length, 0);
  assert.equal(rpcCalls(f, 'turn/start').length, 1);
});

test('recovering an unseen blocked decision requires an answer to that question', t => {
  const f = fixture(t);
  const failed = JSON.parse(f.call('codex-auto', [...startArgs, '--foreground'], runner(f, 'lost-blocked')).stdout);
  const paused = JSON.parse(f.call('codex-auto', ['resume', failed.id, '--message', 'check progress', '--foreground'], runner(f, 'complete')).stdout);
  assert.equal(paused.status, 'paused');
  assert.match(paused.nextAction, /--message/);
  assert.equal(f.call('codex-auto', ['resume', failed.id, '--foreground'], runner(f, 'complete')).status, 2);
  assert.equal(rpcCalls(f, 'turn/start').length, 1);
});

test('pause invalidates the live approval token as soon as the stop is requested', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), env = runner(f, 'question');
  const { id } = JSON.parse(f.call('codex-auto', startArgs, env).stdout);
  const waiting = await statusUntil(f, id, s => s.pending);
  const reply = path.join(f.temp, 'reply.json');
  fs.writeFileSync(reply, '{"answers":{"choice":{"answers":["first"]}}}');
  process.kill(waiting.pid, 'SIGSTOP');
  try {
    const pausing = JSON.parse(f.call('codex-auto', ['pause', id]).stdout);
    assert.doesNotMatch(pausing.nextAction, /respond/);
    assert.equal(f.call('codex-auto', ['respond', id, '--request', waiting.pending.token, '--response-file', reply]).status, 2);
  } finally { process.kill(waiting.pid, 'SIGCONT'); }
});

test('a configured store inside another run directory cannot become a writable root', t => {
  const f = fixture(t), dir = path.join(f.temp, '.dforge');
  const mirror = path.join(dir, 'codex-runs', 'other-repository', 'mirror');
  fs.mkdirSync(path.join(mirror, 'dforge'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ darkmemEnabled: true, darkmem: { url: 'http://127.0.0.1:9', api_key_env: 'DARKMEM_API_KEY', repos: { [f.cwd]: { project: 'project' } } } }));
  fs.writeFileSync(path.join(dir, 'stores.json'), JSON.stringify({ [f.cwd]: { project: 'project', mirror, documents: 'darkmem', progress: 'darkmem' } }));
  const r = f.call('codex-auto', [...startArgs, '--foreground'], { ...runner(f, 'complete'), DARKMEM_API_KEY: 'fixture' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /controller storage overlaps/);
});

test('history-only recovery permanently rejects nonterminal work from a changed checkout', t => {
  const f = fixture(t), branch = f.git('branch', '--show-current').stdout.trim();
  const start = f.call('codex-auto', ['start', '--plan', 'plan.md', '--isolation', 'current', '--finish', 'merge', '--foreground'], runner(f, 'lost-continue-switch'));
  const { id } = JSON.parse(start.stdout);
  const rejected = JSON.parse(f.call('codex-auto', ['resume', id, '--foreground'], runner(f, 'complete')).stdout);
  assert.equal(rejected.status, 'failed');
  assert.equal(rejected.rejectedResult?.status, 'continue');
  assert.equal(f.git('switch', '-q', branch).status, 0);
  assert.equal(f.call('codex-auto', ['resume', id, '--foreground'], runner(f, 'complete')).status, 2);
  assert.equal(rpcCalls(f, 'turn/start').length, 1);
});
