// Acceptance tests A1-A11 of docs/dforge/specs/2026-12-11-node-hooks-design.md,
// as far as phase 1 reaches: the `hook edit` and `hook stop` registrations,
// scripts/ui-lint, scripts/ui-proof and phase 1's deletions. Hooks run as Claude
// Code runs them: bash -c "<registration command>" with the hook input on stdin.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = fileURLToPath(new URL('../', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '');
const BASE = 'e26a3152';
// CI's suite shards check out one commit, and a squash merge drops BASE from main's history.
const NO_BASE = spawnSync('git', ['-C', REPO, 'cat-file', '-e', `${BASE}^{commit}`], { timeout: 60000 }).status === 0 ? false : `${BASE} is not in this clone (a shallow checkout)`;
const WIN = process.platform === 'win32';
const fwd = (p) => p.replace(/\\/g, '/');

const PLUGINS = ['dforge', 'dagents'].map((name) => ({
  name,
  upper: name.toUpperCase(),
  root: `${REPO}/plugins/${name}`,
  version: JSON.parse(readFileSync(`${REPO}/plugins/${name}/.claude-plugin/plugin.json`, 'utf8')).version,
}));

function findOnPath(name) {
  for (const dir of (process.env.PATH ?? process.env.Path ?? '').split(delimiter)) {
    for (const file of WIN ? [`${name}.exe`] : [name]) {
      const full = join(dir, file);
      if (dir && existsSync(full)) return full;
    }
  }
  throw new Error(`${name} is not on PATH`);
}
const BASH = findOnPath('bash');

const cleanup = [];
after(() => {
  for (const dir of cleanup) rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
});

function tmpDir(prefix = 'nhqa-') {
  const dir = fwd(realpathSync.native(mkdtempSync(join(tmpdir(), prefix))));
  cleanup.push(dir);
  return dir;
}

const sleeper = new Int32Array(new SharedArrayBuffer(4));
const sleep = (ms) => Atomics.wait(sleeper, 0, 0, ms);

const GIT_ENV = {
  GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com', GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
};

function git(cwd, ...args) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, ...GIT_ENV }, timeout: 60000 });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

const put = (file, text) => {
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  writeFileSync(file, text);
};

// A checkout the way hook-budget's and ui-hooks' fixtures build it: a UI file,
// a plain file, and with `profile` a committed UI profile so the UI gate is on.
function makeWorld(p, { profile = false } = {}) {
  const tmp = tmpDir();
  const home = `${tmp}/home`;
  mkdirSync(home, { recursive: true });
  const repo = `${tmp}/repo`;
  mkdirSync(repo);
  git(repo, 'init', '-q');
  git(repo, 'config', 'core.autocrlf', 'false');
  put(`${repo}/src/App.tsx`, 'export const App = () => <main>Hi</main>;\n');
  put(`${repo}/README.md`, '# readme\n');
  if (profile) put(`${repo}/docs/${p.name}/ui-ux/profile.md`, '# UI profile\n\n**Platform:** web\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'base');
  return { p, tmp, home, repo, state: `${repo}/.${p.name}`, turns: `${home}/.claude/${p.name}/sessions/turns` };
}

function pathKey(env) {
  return Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
}

function envFor(w, extra = {}) {
  const env = { ...process.env, ...GIT_ENV };
  for (const key of Object.keys(env)) {
    if (/^(DFORGE|DAGENTS)_/.test(key) || ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_SESSION_ID', 'AR_SESSION', 'CLAUDE_PROJECT_DIR', 'CLAUDE_PLUGIN_DATA'].includes(key)) delete env[key];
  }
  Object.assign(env, {
    HOME: w.home,
    WORKFLOW_GUARD_CLAUDE_DIR: `${w.tmp}/workflow-guard`,
    WORKFLOW_GUARD_MANAGED_DIR: `${w.tmp}/workflow-guard`,
    WORKFLOW_GUARD_PROJECT_DIR: `${w.tmp}/workflow-guard`,
  });
  return Object.assign(env, extra);
}

function registration(p, name, rootDir = p.root) {
  const hooks = JSON.parse(readFileSync(`${rootDir}/hooks/hooks.json`, 'utf8')).hooks;
  const entry = Object.values(hooks).flat().flatMap((e) => e.hooks).map((h) => h.command).find((c) => c.endsWith(` hook ${name}`));
  assert.ok(entry, `${p.name}: a registration ending in " hook ${name}"`);
  return entry;
}

// runHook(w, name, input, {env, root, timeout}) → {status, stdout, stderr}
function runHook(w, name, input, { env = {}, root, timeout = 120000 } = {}) {
  const command = registration(w.p, name);
  const r = spawnSync(BASH, ['-c', command], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    timeout,
    cwd: w.tmp,
    env: envFor(w, { CLAUDE_PLUGIN_ROOT: root ?? w.p.root, ...env }),
  });
  // A hook that exits before reading its input (A5's failing node) closes the
  // pipe under the write: EPIPE on Linux, EOF on Windows. The child's status
  // and output are still collected, so only other errors are the test's.
  if (r.error && r.error.code !== 'EPIPE' && r.error.code !== 'EOF') throw r.error;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function runHookAsync(w, name, input, { env = {}, timeout = 150000 } = {}) {
  const command = registration(w.p, name);
  return new Promise((resolve, reject) => {
    const child = spawn(BASH, ['-c', command], { cwd: w.tmp, env: envFor(w, { CLAUDE_PLUGIN_ROOT: w.p.root, ...env }), stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`hook ${name} timed out after ${timeout} ms`)); }, timeout);
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}

const editInput = (w, file, session = 'e-1', extra = {}) => ({
  hook_event_name: 'PostToolUse', session_id: session, cwd: w.repo, transcript_path: '', tool_name: 'Edit', tool_input: { file_path: file }, ...extra,
});
const stopInput = (w, session, message, extra = {}) => ({
  hook_event_name: 'Stop', session_id: session, cwd: w.repo, transcript_path: '', stop_hook_active: false, last_assistant_message: message, ...extra,
});

// The turn stamp scripts/turn-start.sh writes when the user's prompt arrives.
function prompt(w, session, cwd = w.repo) {
  const r = spawnSync(BASH, [`${w.p.root}/scripts/turn-start.sh`], {
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: session, cwd, prompt: 'go' }),
    encoding: 'utf8', timeout: 120000, cwd: w.tmp, env: envFor(w),
  });
  assert.equal(r.status, 0, `turn-start: ${r.stderr}`);
  sleep(1100);
}

const WS = '2026-10-08-example';
// A ledger written after the turn's stamp, last line `Task 1: complete`.
function writeLedger(w, text = 'Task 1: complete (commits a..b, review clean)') {
  put(`${w.state}/sdd/${WS}/progress.md`, `# SDD ledger — plan: docs/superpowers/plans/${WS}.md\n${text}\n`);
}
function commitUiChange(w, note = 'ui change') {
  writeFileSync(`${w.repo}/src/App.tsx`, `${readFileSync(`${w.repo}/src/App.tsx`, 'utf8')}// ${note}\n`);
  git(w.repo, 'commit', '-q', '-am', note);
}

const TE_MESSAGE = 'Task 1 is done. Everything looks good.';
let sessions = 0;
const nextSession = (prefix = 's') => `${prefix}-${process.pid}-${++sessions}`;

// A world whose turn left a ledger written without the finishing block (the
// turn-end hold), UI changes without a proof (the UI hold), or both.
function stopWorld(p, { turnEnd = false, ui = false }) {
  const w = makeWorld(p, { profile: true });
  const session = nextSession();
  prompt(w, session);
  if (turnEnd) writeLedger(w);
  if (ui) commitUiChange(w);
  return { w, session, input: stopInput(w, session, turnEnd ? TE_MESSAGE : 'Done.') };
}

const only = (p, which) => ({ [`${p.upper}_STOP_ONLY_FOR_TEST`]: which });

function spawnLog(w, name, input, env = {}) {
  const log = `${w.tmp}/spawns-${name}-${++sessions}.log`;
  writeFileSync(log, '');
  const r = runHook(w, name, input, { env: { [`${w.p.upper}_SPAWN_LOG_FOR_TEST`]: log, ...env } });
  const programs = readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => {
    const record = JSON.parse(line);
    return (record.file ?? `exec:${record.command}`).replace(/^.*[\\/]/, '').replace(/\.exe$/i, '');
  });
  return { ...r, programs };
}

const parse = (text) => JSON.parse(text);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
function assertJsonOrNothing(out, label) {
  if (out.stdout === '') return;
  let value;
  assert.doesNotThrow(() => { value = JSON.parse(out.stdout); }, `${label}: stdout is one JSON document, got ${JSON.stringify(out.stdout)}`);
  assert.ok(isObject(value), `${label}: stdout is one JSON object`);
}

// ---------------------------------------------------------------- A1

for (const p of PLUGINS) {
  const current = JSON.parse(readFileSync(`${p.root}/hooks/hooks.json`, 'utf8')).hooks;
  const base = NO_BASE ? null : JSON.parse(git(REPO, 'show', `${BASE}:plugins/${p.name}/hooks/hooks.json`)).hooks;
  const NODE_COMMAND = (name) => new RegExp(`^command -v node >/dev/null 2>&1 \\|\\| exit 0; (?:[A-Z_]+=\\S+ )?exec node "\\$\\{CLAUDE_PLUGIN_ROOT\\}/scripts/lib/core/entry\\.mjs" hook ${name}$`);

  test(`A1: ${p.name} PostToolUse registration runs hook edit behind the node guard with matcher, timeout and async unchanged`, () => {
    assert.equal(current.PostToolUse.length, 1);
    const entry = current.PostToolUse[0];
    assert.equal(entry.matcher, 'Edit|Write');
    assert.equal(entry.hooks.length, 1);
    const [hook] = entry.hooks;
    assert.match(hook.command, NODE_COMMAND('edit'));
    assert.equal(hook.shell, 'bash');
    assert.equal(hook.async, false);
    assert.equal(hook.timeout, 30);
    if (!base) return;
    const [was] = base.PostToolUse[0].hooks;
    assert.equal(base.PostToolUse[0].matcher, entry.matcher);
    assert.equal(was.timeout, hook.timeout);
    assert.equal(was.async, hook.async);
    assert.equal(was.shell, hook.shell);
  });

  test(`A1: ${p.name} the node guard before node is builtin-only`, () => {
    for (const name of ['edit', 'stop']) {
      const command = registration(p, name);
      const guard = command.slice(0, command.indexOf('exec node') >= 0 ? command.indexOf('exec node') : command.indexOf('node "'));
      const words = guard.replace(/[A-Z_]+=\S+ /g, '').trim();
      assert.equal(words, 'command -v node >/dev/null 2>&1 || exit 0;', `${p.name} ${name}: the guard`);
    }
  });

  test(`A1: ${p.name} has one sync Stop registration running hook stop with the larger of the two old timeouts (120 s)`, () => {
    const hooks = current.Stop.flatMap((e) => e.hooks);
    const syncOnes = hooks.filter((h) => h.async !== true);
    assert.equal(syncOnes.length, 1, 'one sync Stop registration');
    assert.match(syncOnes[0].command, NODE_COMMAND('stop'));
    assert.equal(syncOnes[0].shell, 'bash');
    assert.equal(syncOnes[0].timeout, 120);
    if (base) {
      const wasTimeouts = base.Stop.flatMap((e) => e.hooks).filter((h) => h.async !== true).map((h) => h.timeout);
      assert.equal(Math.max(...wasTimeouts), 120);
      assert.equal(base.Stop.length, current.Stop.length);
      assert.equal(base.Stop[0].matcher, current.Stop[0].matcher);
    }
    for (const h of hooks) assert.doesNotMatch(h.command, /turn-end\.sh|ui-turn-end\.sh|ui-edit-hook\.sh/);
  });

  test(`A1: ${p.name} registrations of phase 2 and 3 hooks and the async Stop push are unchanged`, { skip: NO_BASE }, () => {
    for (const event of ['SessionStart', 'UserPromptSubmit', 'SubagentStop']) assert.deepEqual(current[event], base[event], `${p.name} ${event}`);
    const asyncBase = base.Stop.flatMap((e) => e.hooks).filter((h) => h.async === true);
    const asyncNow = current.Stop.flatMap((e) => e.hooks).filter((h) => h.async === true);
    assert.deepEqual(asyncNow, asyncBase);
    assert.equal(asyncNow.length, p.name === 'dforge' ? 1 : 0);
    assert.deepEqual(Object.keys(current), Object.keys(base));
  });

  // The spellings CLAUDE_PLUGIN_ROOT can take on a Windows machine.
  test(`A1: ${p.name} the edit and stop registrations run under each spelling of the plugin root`, () => {
    const spellings = [['forward slashes', p.root, {}]];
    if (WIN) {
      spellings.push(['native backslashes', p.root.replace(/\//g, '\\'), {}]);
      spellings.push(['/x/ drive prefix', p.root.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`), {}]);
      spellings.push(['forward slashes with MSYS_NO_PATHCONV=1', p.root, { MSYS_NO_PATHCONV: '1' }]);
      spellings.push(['native backslashes with MSYS_NO_PATHCONV=1', p.root.replace(/\//g, '\\'), { MSYS_NO_PATHCONV: '1' }]);
    }
    for (const [label, root, extra] of spellings) {
      const w = makeWorld(p, { profile: true });
      writeFileSync(`${w.repo}/src/Bad.tsx`, '<img src="a.png">\n');
      const edit = runHook(w, 'edit', editInput(w, `${w.repo}/src/Bad.tsx`), { root, env: extra });
      assert.equal(edit.status, 0, `${label}: edit status; stderr ${edit.stderr}`);
      assert.match(parse(edit.stdout).hookSpecificOutput.additionalContext, /src\/Bad\.tsx:1: img-alt/, `${label}: edit ran`);
      const session = nextSession();
      prompt(w, session);
      writeLedger(w);
      const stop = runHook(w, 'stop', stopInput(w, session, TE_MESSAGE), { root, env: extra });
      assert.equal(stop.status, 0, `${label}: stop status; stderr ${stop.stderr}`);
      assert.equal(parse(stop.stdout).decision, 'block', `${label}: stop ran`);
    }
  });
}

// ---------------------------------------------------------------- A3

for (const p of PLUGINS) {
  const allGit = (programs, label) => assert.ok(programs.every((x) => x === 'git'), `${p.name} ${label}: every child is git, got ${programs.join(',')}`);

  test(`A3: ${p.name} an edit of a non-UI file starts at most 1 child, all git`, () => {
    for (const profile of [false, true]) {
      const w = makeWorld(p, { profile });
      const out = spawnLog(w, 'edit', editInput(w, `${w.repo}/README.md`));
      assert.equal(out.status, 0);
      assert.equal(out.stdout, '');
      assert.ok(out.programs.length <= 1, `profile=${profile}: ${out.programs.length} children (${out.programs.join(',')})`);
      allGit(out.programs, 'edit');
    }
  });

  test(`A3: ${p.name} a Stop with a non-UI change starts at most 4 children, all git`, () => {
    for (const profile of [false, true]) {
      const w = makeWorld(p, { profile });
      const session = nextSession('b');
      prompt(w, session);
      writeFileSync(`${w.repo}/README.md`, '# readme\nmore\n');
      const out = spawnLog(w, 'stop', stopInput(w, session, 'Done.'));
      assert.equal(out.status, 0);
      assert.equal(out.stdout, '');
      assert.ok(out.programs.length <= 4, `profile=${profile}: ${out.programs.length} children (${out.programs.join(',')})`);
      allGit(out.programs, 'stop non-UI');
    }
  });

  test(`A3: ${p.name} a Stop with a stamp, no ledger and no question starts at most 4 children, all git`, () => {
    for (const profile of [false, true]) {
      const w = makeWorld(p, { profile });
      const session = nextSession('b');
      prompt(w, session);
      const out = spawnLog(w, 'stop', stopInput(w, session, 'Done.'));
      assert.equal(out.status, 0);
      assert.equal(out.stdout, '');
      assert.ok(out.programs.length <= 4, `profile=${profile}: ${out.programs.length} children (${out.programs.join(',')})`);
      allGit(out.programs, 'stop quiet');
    }
  });
}

// ---------------------------------------------------------------- A4

for (const p of PLUGINS) {
  const blockOf = (out) => { assert.equal(out.status, 0, out.stderr); return parse(out.stdout); };

  test(`A4: ${p.name} with both holds due the Stop hook prints exactly one block, turn-end's reason first`, () => {
    const { w, session, input } = stopWorld(p, { turnEnd: true, ui: true });
    const a = blockOf(runHook(w, 'stop', input, { env: only(p, 'turn-end') }));
    const b = blockOf(runHook(w, 'stop', stopInput(w, session, TE_MESSAGE), { env: only(p, 'ui') }));
    assert.equal(a.decision, 'block');
    assert.equal(b.decision, 'block');
    assert.match(a.reason, /next-step/);
    assert.match(b.reason, /ui-proof/);
    const out = runHook(w, 'stop', input);
    assert.equal(out.status, 0, out.stderr);
    const both = parse(out.stdout);
    assert.equal(both.decision, 'block');
    assert.equal(both.reason, `${a.reason}\n\n${b.reason}`);
    assert.equal(both.systemMessage, `${a.systemMessage}\n\n${b.systemMessage}`);
    assert.deepEqual(Object.keys(both).sort(), ['decision', 'reason', 'systemMessage']);
    assert.ok(both.reason.indexOf(a.reason) < both.reason.indexOf(b.reason));
  });

  test(`A4: ${p.name} with only the turn-end hold due it prints that check's output unchanged`, () => {
    const { w, input } = stopWorld(p, { turnEnd: true, ui: false });
    const alone = runHook(w, 'stop', input, { env: only(p, 'turn-end') });
    const merged = runHook(w, 'stop', input);
    assert.equal(parse(merged.stdout).decision, 'block');
    assert.equal(merged.stdout, alone.stdout);
    assert.equal(merged.status, 0);
  });

  test(`A4: ${p.name} with only the UI hold due it prints that check's output unchanged`, () => {
    const { w, input } = stopWorld(p, { turnEnd: false, ui: true });
    const alone = runHook(w, 'stop', input, { env: only(p, 'ui') });
    const merged = runHook(w, 'stop', input);
    assert.equal(parse(merged.stdout).decision, 'block');
    assert.match(parse(merged.stdout).reason, /ui-proof/);
    assert.equal(merged.stdout, alone.stdout);
    assert.equal(merged.status, 0);
  });

  test(`A4: ${p.name} a turn-end check that throws still lets the UI hold through, exit 0`, () => {
    const { w, input } = stopWorld(p, { turnEnd: true, ui: true });
    const ui = blockOf(runHook(w, 'stop', stopInput(w, input.session_id, TE_MESSAGE), { env: only(p, 'ui') }));
    const out = runHook(w, 'stop', input, { env: { [`${p.upper}_FAIL_AT`]: 'turn-end-check' } });
    assert.equal(out.status, 0, out.stderr);
    const merged = parse(out.stdout);
    assert.equal(merged.decision, 'block');
    assert.equal(merged.reason, ui.reason);
    assert.match(out.stderr, new RegExp(`^${p.name} hook stop ${p.version.replace(/\./g, '\\.')}: internal error: `, 'm'));
    assert.match(merged.systemMessage, /internal error/);
  });

  test(`A4: ${p.name} a UI check that throws still lets the turn-end hold through, exit 0`, () => {
    const { w, input } = stopWorld(p, { turnEnd: true, ui: true });
    const te = blockOf(runHook(w, 'stop', input, { env: only(p, 'turn-end') }));
    const out = runHook(w, 'stop', input, { env: { [`${p.upper}_FAIL_AT`]: 'ui-check' } });
    assert.equal(out.status, 0, out.stderr);
    const merged = parse(out.stdout);
    assert.equal(merged.decision, 'block');
    assert.equal(merged.reason, te.reason);
    assert.match(out.stderr, new RegExp(`^${p.name} hook stop ${p.version.replace(/\./g, '\\.')}: internal error: `, 'm'));
    assert.match(merged.systemMessage, /internal error/);
  });

  test(`A4: ${p.name} the question-recording message of turn-end comes first in the UI block's systemMessage`, async () => {
    const { combine } = await import(pathToFileURL(`${p.root}/scripts/lib/core/hooks/stop.mjs`).href);
    const note = `${p.name} could not record a question asked at a clear: Which one?`;
    const uiBlock = { decision: 'block', reason: 'UI reason', systemMessage: 'UI message' };
    const merged = combine(
      { stdout: `${JSON.stringify({ systemMessage: note }, null, 2)}\n`, stderr: '', error: '' },
      { stdout: `${JSON.stringify(uiBlock, null, 2)}\n`, stderr: '', error: '' },
    );
    const value = parse(merged.stdout);
    assert.equal(value.decision, 'block');
    assert.equal(value.reason, 'UI reason');
    assert.ok(value.systemMessage.startsWith(note), value.systemMessage);
    assert.ok(value.systemMessage.indexOf(note) < value.systemMessage.indexOf('UI message'));
    assert.equal(merged.status, 0);
  });
}

// ---------------------------------------------------------------- A5

function fakeNode(w, body) {
  const dir = `${w.tmp}/fakebin`;
  put(`${dir}/node`, `#!/bin/sh\n${body}\n`);
  spawnSync('chmod', ['+x', `${dir}/node`]);
  return dir;
}
const pathWith = (env, dir) => ({ [pathKey(env)]: `${WIN ? dir.replace(/\//g, '\\') : dir}${delimiter}${env[pathKey(env)]}` });

for (const p of PLUGINS) {
  const uiEdit = (w) => {
    writeFileSync(`${w.repo}/src/Bad.tsx`, '<img src="a.png">\n');
    return editInput(w, `${w.repo}/src/Bad.tsx`);
  };
  const stopHold = (w) => {
    const session = nextSession();
    prompt(w, session);
    writeLedger(w);
    return stopInput(w, session, TE_MESSAGE);
  };

  test(`A5: ${p.name} with no node on PATH the edit and stop hooks print nothing and exit 0`, () => {
    const w = makeWorld(p, { profile: true });
    const empty = `${w.tmp}/emptybin`;
    mkdirSync(empty);
    const inputs = { edit: uiEdit(w), stop: stopHold(w) };
    // Without the guard these inputs print a hook output; the control proves they would.
    assert.notEqual(runHook(w, 'edit', inputs.edit).stdout, '');
    assert.notEqual(runHook(w, 'stop', inputs.stop).stdout, '');
    for (const name of ['edit', 'stop']) {
      const out = runHook(w, name, inputs[name], { env: { [pathKey(process.env)]: WIN ? empty.replace(/\//g, '\\') : empty } });
      assert.equal(out.stdout, '', `${name} stdout`);
      assert.equal(out.status, 0, `${name} status; stderr ${out.stderr}`);
    }
  });

  test(`A5: ${p.name} with node below 22 the edit and stop hooks print nothing and exit 0`, () => {
    const w = makeWorld(p, { profile: true });
    const inputs = { edit: uiEdit(w), stop: stopHold(w) };
    for (const name of ['edit', 'stop']) {
      assert.notEqual(runHook(w, name, inputs[name]).stdout, '', `${name} control`);
      for (const version of ['21.9.0', '20.19.0', '18.0.0']) {
        const out = runHook(w, name, inputs[name], { env: { [`${p.upper}_NODE_VERSION_FOR_TEST`]: version } });
        assert.equal(out.stdout, '', `${name} on node ${version}: stdout`);
        assert.equal(out.status, 0, `${name} on node ${version}: status; stderr ${out.stderr}`);
      }
    }
  });

  // The spec's review ruling for A5: with exec, a node that fails before it
  // prints anything is a non-blocking hook error (a non-zero status other than
  // 2, which Claude Code reads as a block), not an exit 0; the statement's
  // "exits 0" holds for no node and node below 22.
  test(`A5: ${p.name} with a node that fails before printing the edit and stop hooks print nothing and never block`, () => {
    const w = makeWorld(p, { profile: true });
    const inputs = { edit: uiEdit(w), stop: stopHold(w) };
    const env = pathWith(envFor(w), fakeNode(w, 'echo "node: failed to start" >&2\nexit 1'));
    for (const name of ['edit', 'stop']) {
      const out = runHook(w, name, inputs[name], { env });
      assert.equal(out.stdout, '', `${name} stdout`);
      assert.match(out.stderr, /node: failed to start/, `${name}: the fake node ran`);
      assert.notEqual(out.status, 2, `${name}: exit 2 would block`);
    }
  });
}

// ---------------------------------------------------------------- A6

for (const p of PLUGINS) {
  const ERROR = (name) => new RegExp(`^${p.name} hook ${name} ${p.version.replace(/\./g, '\\.')}: internal error: .+`, 'm');

  test(`A6: ${p.name} a throw inside the edit hook prints nothing on stdout, the internal error line on stderr, exit 1`, () => {
    const w = makeWorld(p, { profile: true });
    const control = runHook(w, 'edit', editInput(w, `${w.repo}/src/App.tsx`, 'e-control'));
    assert.equal(control.status, 0);
    assert.notEqual(control.stdout, '');
    const out = runHook(w, 'edit', editInput(w, `${w.repo}/src/App.tsx`, 'e-failing'), { env: { [`${p.upper}_FAIL_AT`]: 'edit-before-output' } });
    assert.equal(out.stdout, '');
    assert.match(out.stderr, ERROR('edit'));
    assert.equal(out.status, 1);
  });

  test(`A6: ${p.name} a throw inside the stop hook with no other output prints nothing on stdout, the internal error line on stderr, exit 1`, () => {
    for (const point of ['turn-end-check', 'ui-check']) {
      const w = makeWorld(p, { profile: true });
      const session = nextSession();
      prompt(w, session);
      const out = runHook(w, 'stop', stopInput(w, session, 'Done.'), { env: { [`${p.upper}_FAIL_AT`]: point } });
      assert.equal(out.stdout, '', `${point}: stdout`);
      assert.match(out.stderr, ERROR('stop'), `${point}: stderr`);
      assert.equal(out.status, 1, `${point}: status`);
    }
  });

  test(`A6: ${p.name} unreadable or non-JSON stdin stays a silent exit 0`, () => {
    const w = makeWorld(p, { profile: true });
    for (const name of ['edit', 'stop']) {
      for (const stdin of ['', 'nope', '[1,2]', '"text"', '{"session_id":', '\u0000\u0001']) {
        const out = runHook(w, name, stdin);
        assert.equal(out.stdout, '', `${name} ${JSON.stringify(stdin)}: stdout`);
        assert.equal(out.stderr, '', `${name} ${JSON.stringify(stdin)}: stderr`);
        assert.equal(out.status, 0, `${name} ${JSON.stringify(stdin)}: status`);
      }
    }
  });

  // dagents has no darkmem stores, so it has no store config to malform.
  if (p.name === 'dforge') {
    test(`A6: ${p.name} a malformed store config stays tolerated: no internal error, exit 0, the due handoff still held`, () => {
      const w = makeWorld(p, { profile: true });
      put(`${w.home}/.dforge/config.json`, `{"darkmem":{"url":"http://127.0.0.1:9","repos":{"${git(w.repo, 'rev-parse', '--show-toplevel')}":{"project":"superpowers","documentStore":"cloud"}}}}\n`);
      const edit = runHook(w, 'edit', editInput(w, `${w.repo}/src/App.tsx`));
      assert.equal(edit.status, 0, edit.stderr);
      assert.doesNotMatch(edit.stderr, /internal error/);
      const session = nextSession();
      prompt(w, session);
      const stop = runHook(w, 'stop', stopInput(w, session, 'Done.'));
      assert.equal(stop.status, 0, stop.stderr);
      assert.doesNotMatch(stop.stderr, /internal error/);
      assert.equal(stop.stdout, '');
      put(`${w.turns}/${session}.handoff`, 'due\n');
      const due = runHook(w, 'stop', stopInput(w, session, 'Done.'));
      assert.equal(due.status, 0, due.stderr);
      assert.doesNotMatch(due.stderr, /internal error/);
      assert.deepEqual(parse(due.stdout), {
        decision: 'block',
        reason: `A budget note said handoff. Finish the task in flight, run dforge:handoff, and end with the block \`bash "${p.root}/scripts/next-step"\` prints, verbatim. To ask your human partner first, run \`bash "${p.root}/scripts/ask" "<question>"\` and end on the question.`,
        systemMessage: 'dforge held the stop: a budget note said handoff, and the message ends without the next step',
      });
    });
  }
}

// ---------------------------------------------------------------- A7

function runScript(w, script, args, { env = {}, cwd = w.repo, input = '' } = {}) {
  const r = spawnSync(BASH, [`${w.p.root}/scripts/${script}`, ...args], { cwd, input, encoding: 'utf8', timeout: 120000, env: envFor(w, env) });
  if (r.error) throw r.error;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
const emptyPath = (w) => {
  const dir = `${w.tmp}/emptybin`;
  mkdirSync(dir, { recursive: true });
  return { [pathKey(process.env)]: WIN ? dir.replace(/\//g, '\\') : dir };
};

for (const p of PLUGINS) {
  test(`A7: ${p.name} ui-lint prints findings as file:line: rule, exit 1, and exit 0 for a clean file`, () => {
    const w = makeWorld(p, { profile: true });
    writeFileSync(`${w.repo}/src/Bad.tsx`, '<img src="a.png">\n');
    const bad = runScript(w, 'ui-lint', ['src/Bad.tsx']);
    assert.equal(bad.status, 1, bad.stderr);
    assert.match(bad.stdout, /^src\/Bad\.tsx:1: img-alt /);
    const good = runScript(w, 'ui-lint', ['src/App.tsx']);
    assert.equal(good.status, 0);
    assert.equal(good.stdout, '');
    assert.equal(runScript(w, 'ui-lint', []).status, 2);
  });

  test(`A7: ${p.name} ui-lint runs its node port: node below 22 prints the node line and exits 2, and so does no node`, () => {
    const w = makeWorld(p, { profile: true });
    writeFileSync(`${w.repo}/src/Bad.tsx`, '<img src="a.png">\n');
    const old = runScript(w, 'ui-lint', ['src/Bad.tsx'], { env: { [`${p.upper}_NODE_VERSION_FOR_TEST`]: '20.1.0' } });
    assert.equal(old.status, 2);
    assert.equal(old.stdout, '');
    assert.match(old.stderr, /node 22 or newer is required/);
    const none = runScript(w, 'ui-lint', ['src/Bad.tsx'], { env: emptyPath(w) });
    assert.equal(none.status, 2);
    assert.equal(none.stdout, '');
    assert.match(none.stderr, /node/);
  });

  test(`A7: ${p.name} ui-proof paths, fingerprint, changed and check run on node; check holds a UI change without a proof`, () => {
    const w = makeWorld(p, { profile: true });
    const base = git(w.repo, 'rev-parse', 'HEAD');
    commitUiChange(w, 'ui change');
    const paths = runScript(w, 'ui-proof', ['paths']);
    assert.equal(paths.status, 0, paths.stderr);
    assert.ok(paths.stdout.split('\n').includes('*.tsx'), paths.stdout);
    const fp = runScript(w, 'ui-proof', ['fingerprint']);
    assert.equal(fp.status, 0, fp.stderr);
    assert.match(fp.stdout.trim(), /^[0-9a-f]{8,}$/);
    const changed = runScript(w, 'ui-proof', ['changed', '--base', base]);
    assert.equal(changed.status, 0, changed.stderr);
    assert.ok(changed.stdout.split('\n').includes('src/App.tsx'), changed.stdout);
    const check = runScript(w, 'ui-proof', ['check', '--base', base]);
    assert.equal(check.status, 1);
    assert.match(check.stdout, /^ui-proof: FAIL /m);
    assert.equal(runScript(w, 'ui-proof', ['check', '--base', git(w.repo, 'rev-parse', 'HEAD')]).status, 0);
    assert.equal(runScript(w, 'ui-proof', ['frobnicate']).status, 2);
  });

  test(`A7: ${p.name} ui-proof runs its node port: node below 22 prints the node line and exits 2, and so does no node`, () => {
    const w = makeWorld(p, { profile: true });
    for (const args of [['paths'], ['fingerprint'], ['check', '--base', 'HEAD']]) {
      const old = runScript(w, 'ui-proof', args, { env: { [`${p.upper}_NODE_VERSION_FOR_TEST`]: '20.1.0' } });
      assert.equal(old.status, 2, args.join(' '));
      assert.equal(old.stdout, '');
      assert.match(old.stderr, /node 22 or newer is required/);
      const none = runScript(w, 'ui-proof', args, { env: emptyPath(w) });
      assert.equal(none.status, 2, args.join(' '));
      assert.equal(none.stdout, '');
      assert.match(none.stderr, /node/);
    }
  });

  for (const suite of ['ui-lint', 'ui-proof']) {
    test(`A7: ${p.name} the existing ${suite} suite passes`, () => {
      const r = spawnSync(BASH, [`${REPO}/plugins/dforge/scripts/with-timeout`, '600', BASH, `${REPO}/tests/${p.name}/${suite}.test.sh`], { encoding: 'utf8', timeout: 660000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
      assert.equal(r.status, 0, `${r.stdout.split('\n').filter((l) => /^FAIL|passed|failed/.test(l)).join('\n')}\n${r.stderr}`);
      assert.match(r.stdout, /\d+ passed, 0 failed/);
    });
  }
}

// ---------------------------------------------------------------- A9

for (const p of PLUGINS) {
  const shown = (text) => {
    const found = [];
    for (const m of text.matchAll(/bash "([^"]*)\/scripts\/[a-z-]+"/g)) found.push(m[1]);
    return found;
  };

  test(`A9: ${p.name} every Stop and edit output is one JSON object or nothing`, () => {
    const outs = [];
    const w = makeWorld(p, { profile: true });
    writeFileSync(`${w.repo}/src/Bad.tsx`, '<img src="a.png">\n');
    outs.push(['edit finding', runHook(w, 'edit', editInput(w, `${w.repo}/src/Bad.tsx`, nextSession('e')))]);
    outs.push(['edit non-UI', runHook(w, 'edit', editInput(w, `${w.repo}/README.md`, nextSession('e')))]);
    outs.push(['edit bad stdin', runHook(w, 'edit', 'nope')]);
    for (const [label, opts] of [['turn-end', { turnEnd: true }], ['ui', { ui: true }], ['both', { turnEnd: true, ui: true }]]) {
      const s = stopWorld(p, opts);
      outs.push([`stop ${label}`, runHook(s.w, 'stop', s.input)]);
      outs.push([`stop ${label} retry`, runHook(s.w, 'stop', { ...s.input, stop_hook_active: true })]);
      outs.push([`stop ${label} internal error`, runHook(s.w, 'stop', s.input, { env: { [`${p.upper}_FAIL_AT`]: 'ui-check' } })]);
    }
    outs.push(['stop quiet', (() => { const q = makeWorld(p); const sid = nextSession(); prompt(q, sid); return runHook(q, 'stop', stopInput(q, sid, 'Done.')); })()]);
    outs.push(['stop bad stdin', runHook(w, 'stop', '{')]);
    let objects = 0;
    for (const [label, out] of outs) {
      assertJsonOrNothing(out, label);
      if (out.stdout) objects++;
    }
    assert.ok(objects >= 6, `the scenarios produced ${objects} objects`);
  });

  test(`A9: ${p.name} paths in hold messages are spelled with a drive letter and forward slashes, as cygpath -m prints them`, () => {
    for (const spelling of WIN ? ['forward', 'backslash'] : ['forward']) {
      const root = spelling === 'forward' ? p.root : p.root.replace(/\//g, '\\');
      const s = stopWorld(p, { turnEnd: true, ui: true });
      const out = runHook(s.w, 'stop', s.input, { root });
      const value = parse(out.stdout);
      const texts = [value.reason, value.systemMessage];
      const roots = shown(value.reason);
      assert.ok(roots.length >= 2, `${spelling}: the reason names the plugin's scripts: ${value.reason}`);
      for (const r of roots) {
        assert.equal(r, p.root, `${spelling}: ${r}`);
        assert.doesNotMatch(r, /\\/);
        assert.doesNotMatch(r, /^\/[a-z]\//);
        if (WIN) assert.match(r, /^[A-Za-z]:\//);
      }
      for (const t of texts) {
        assert.doesNotMatch(t, /[A-Za-z]:\\/, `${spelling}: a backslash path in ${t}`);
        assert.doesNotMatch(t, /(^|[\s"`])\/[a-z]\/(Users|Repositories)/i, `${spelling}: an MSYS /x/ path in ${t}`);
      }
    }
  });
}

// ---------------------------------------------------------------- A10

// The UI check's git calls refresh the index, which runs core.fsmonitor; a
// command that sleeps past the check's 60 s bound stands in for a hung git.
// The turn-end check reads no index, so only the UI check overruns.
for (const p of PLUGINS) {
  test(`A10: ${p.name} a UI check whose git child overruns costs only its own check: the turn-end hold is still printed`, async () => {
    const { w, input } = stopWorld(p, { turnEnd: true, ui: true });
    const alone = runHook(w, 'stop', input, { env: only(p, 'turn-end') });
    assert.equal(parse(alone.stdout).decision, 'block');
    git(w.repo, 'config', 'core.fsmonitor', 'sleep 75 #');
    const started = Date.now();
    const out = await runHookAsync(w, 'stop', input, { timeout: 118000 });
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 55000, `the UI check's child did hang (${elapsed} ms)`);
    assert.ok(elapsed < 118000, `the hook ended inside its 120 s registration timeout (${elapsed} ms)`);
    assert.equal(out.status, 0, out.stderr);
    assert.equal(out.stdout, alone.stdout);
    assert.doesNotMatch(out.stderr, /internal error/);
  });
}

// ---------------------------------------------------------------- A11

// The names are spelled in parts: tests/node-hooks-phase-1.acceptance.test.mjs fails on any other file that carries one whole.
const SH = '.sh';
const PHASE_1_GONE = [`scripts/turn-end${SH}`, `scripts/ui-turn-end${SH}`, `scripts/ui-edit-hook${SH}`, `scripts/lib/last-message${SH}`, `scripts/lib/next-ending${SH}`, 'scripts/lib/ui-lint.' + 'awk'];
const SELF_FILES = ['tests/node-hooks.acceptance.test.mjs', 'tests/node-hooks-phase-1.acceptance.test.mjs', 'tests/lib-callers.test.mjs'];

function filesOf(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name === 'node_modules' || name === '.git') continue;
      const full = `${d}/${name}`;
      const s = statSync(full);
      if (s.isDirectory()) walk(full);
      else if (s.size < 5_000_000) out.push(full);
    }
  };
  walk(dir);
  return out;
}

const trees = {};
function treeAt(rev) {
  if (rev === 'HEAD') return REPO;
  if (!trees[rev]) {
    const dest = tmpDir('nhqa-tree-');
    const archive = spawnSync('git', ['-C', REPO, 'archive', '--format=tar', rev, 'plugins', 'tests', 'scripts'], { maxBuffer: 1 << 30, timeout: 300000 });
    assert.equal(archive.status, 0, `git archive ${rev}${archive.signal ? ` killed by ${archive.signal}` : ''}: ${archive.stderr?.toString()}`);
    const tar = spawnSync('tar', ['-x', '-C', dest], { input: archive.stdout, maxBuffer: 1 << 30, timeout: 300000 });
    assert.equal(tar.status, 0, tar.stderr?.toString());
    trees[rev] = dest;
  }
  return trees[rev];
}

// Shell code only: .sh files and the extensionless scripts under plugins/*/scripts.
const isShell = (rel) => /\.sh$/.test(rel) || /^plugins\/[a-z]+\/scripts\/[a-z0-9-]+$/.test(rel);
const isComment = (line) => /^\s*(#|\/\/|\*|\/\*)/.test(line);
const DEFINES = /^\s*(?:function\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(\)\s*[{(]?/;
function shellFiles(root) {
  return filesOf(root).map((f) => [f, f.slice(root.length + 1)]).filter(([, rel]) => /^(plugins|tests|scripts)\//.test(rel) && isShell(rel) && !rel.startsWith('tests/fixtures/history/') && !SELF_FILES.includes(rel));
}

test('A11: phase 1 deletes its hook scripts and libraries in both plugins, and no code mentions them', () => {
  for (const p of PLUGINS) {
    for (const rel of PHASE_1_GONE) {
      if (!NO_BASE) {
        const was = spawnSync('git', ['-C', REPO, 'cat-file', '-e', `${BASE}:plugins/${p.name}/${rel}`], { timeout: 60000 });
        assert.equal(was.status, 0, `${p.name}/${rel} existed at ${BASE}`);
      }
      assert.equal(existsSync(`${p.root}/${rel}`), false, `${p.name}/${rel} is gone`);
    }
  }
  const names = PHASE_1_GONE.map((rel) => rel.slice(rel.lastIndexOf('/') + 1));
  const hits = [];
  for (const [file, rel] of filesOf(REPO).map((f) => [f, f.slice(REPO.length + 1)])) {
    if (!/^(plugins|tests|scripts)\//.test(rel) || /\.(md|txt)$/.test(rel) || rel.startsWith('tests/fixtures/history/') || rel === 'scripts/plugin-pairs.json' || SELF_FILES.includes(rel)) continue;
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (isComment(line)) return;
      for (const name of names) if (line.includes(name)) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(hits, [], `uncommented mentions of a deleted script:\n${hits.join('\n')}`);
});

test('A11: no shell script, library or test references a bash function that phase 1 deleted, and no kept function lost its last caller', { skip: NO_BASE }, () => {
  const defs = (root) => {
    const map = new Map();
    for (const [file] of shellFiles(root)) {
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        const m = DEFINES.exec(line);
        if (m && !isComment(line) && /^[A-Za-z_]/.test(line.trimStart())) map.set(m[1], (map.get(m[1]) ?? 0) + 1);
      }
    }
    return map;
  };
  // Words on code lines of each file kind, a definition's own name left out.
  const refs = (root, files) => {
    const map = new Map();
    for (const file of files(root)) {
      for (const raw of readFileSync(file, 'utf8').split('\n')) {
        if (isComment(raw)) continue;
        const line = raw.replace(DEFINES, '');
        for (const w of line.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) map.set(w, (map.get(w) ?? 0) + 1);
      }
    }
    return map;
  };
  const shellOnly = (root) => shellFiles(root).map(([file]) => file);
  // Every code file: a test in node that runs a function through bash -c calls it too.
  const anyCode = (root) => filesOf(root).filter((file) => {
    const rel = file.slice(root.length + 1);
    return /^(plugins|tests|scripts)\//.test(rel) && !/\.(md|txt|json|png)$/.test(rel) && !rel.startsWith('tests/fixtures/history/') && !SELF_FILES.includes(rel);
  });
  const baseDefs = defs(treeAt(BASE));
  const headDefs = defs(REPO);
  const baseAll = refs(treeAt(BASE), anyCode);
  const headAll = refs(REPO, anyCode);
  const headShell = refs(REPO, shellOnly);
  const deleted = [...baseDefs.keys()].filter((n) => !headDefs.has(n) && n.includes('_'));
  assert.ok(deleted.includes('last_message') && deleted.includes('ending_released_any'), 'the libraries phase 1 deleted defined these');
  const stillReferenced = deleted.filter((n) => (headShell.get(n) ?? 0) > 0);
  assert.deepEqual(stillReferenced, [], `deleted functions still referenced in shell code: ${stillReferenced.join(', ')}`);
  const orphaned = [...headDefs.keys()].filter((n) => (baseAll.get(n) ?? 0) > 0 && (headAll.get(n) ?? 0) === 0);
  assert.deepEqual(orphaned, [], `functions that lost their last caller and stay defined: ${orphaned.join(', ')}`);
});

test('A11: no shell script sources a file that does not exist, and none that phase 1 made missing', () => {
  const SOURCE = /^\s*(?:\.|source)\s+["']?([^"'\s;]+\.sh)["']?/;
  const missing = (root) => {
    const out = new Set();
    for (const [file, rel] of shellFiles(root)) {
      const dir = file.slice(0, file.lastIndexOf('/'));
      const plugin = /^plugins\/([a-z]+)\//.exec(rel)?.[1] ?? /^tests\/([a-z]+)\//.exec(rel)?.[1];
      readFileSync(file, 'utf8').split('\n').forEach((line) => {
        const m = SOURCE.exec(line);
        if (!m) return;
        const tail = m[1].replace(/^(\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|\$\([^)]*\))\//, '').replace(/^(\.\.\/)+/, '').replace(/^\.\//, '');
        if (/\$/.test(tail)) return;
        const bases = [dir, `${dir}/..`, `${dir}/../..`];
        if (plugin) bases.push(`${root}/plugins/${plugin}`, `${root}/plugins/${plugin}/scripts`, `${root}/plugins/${plugin}/scripts/lib`, `${root}/tests/${plugin}`, `${root}/tests`);
        if (!bases.some((b) => existsSync(`${b}/${tail}`))) out.add(`${rel}: ${line.trim()}`);
      });
    }
    return out;
  };
  const now = [...missing(REPO)];
  // The heuristic misreads some sources that resolve at run time, so only a
  // comparison with the base commit can tell the ones phase 1 introduced.
  if (!NO_BASE) {
    const before = missing(treeAt(BASE));
    const introduced = now.filter((x) => !before.has(x));
    assert.deepEqual(introduced, [], `sourced files that do not exist:\n${introduced.join('\n')}`);
  }
  assert.deepEqual(now.filter((x) => /turn-end|ui-edit-hook|last-message|next-ending|ui-lint\.awk/.test(x)), []);
});

// ---------------------------------------------------------------- A2 (suites)

// Every suite that names a hook script or runs a hook registration.
const HOOK_SUITE = /run_hook|runHook|hook_stop|hook edit|hook stop|turn-end\.sh|ui-edit-hook|ui-turn-end|STOP_ONLY_FOR_TEST|entry\.mjs" hook/;
function hookSuites(prefix) {
  const out = spawnSync('git', ['-C', REPO, 'grep', '-l', '-E', HOOK_SUITE.source, '--', 'tests'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  return out.filter((f) => /\.test\.(sh|mjs)$/.test(f) && !f.includes('/fixtures/') && !f.startsWith('tests/dflow/') && !SELF.includes(f) && prefix(f)).sort();
}
const SELF = ['tests/node-hooks.acceptance.test.mjs'];
const SUITES_ALONE = process.env.DR_TEST_ALL ? 'every suite runs as its own job under test-all (DR_TEST_ALL)' : false;

function runSuite(file) {
  const started = Date.now();
  // A nested node --test under a test run only reports, and runs nothing.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const command = file.endsWith('.sh')
    ? [BASH, [`${REPO}/plugins/dforge/scripts/with-timeout`, '1100', BASH, `${REPO}/${file}`]]
    : [process.execPath, ['--test', `${REPO}/${file}`]];
  return new Promise((resolve) => {
    const child = spawn(command[0], command[1], { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'], env });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (status) => {
      const result = { file, status, seconds: Math.round((Date.now() - started) / 1000), failures: out.split('\n').filter((l) => /^FAIL|^not ok|^✖/.test(l)).slice(0, 8) };
      if (process.env.A2_SUITE_LOG) appendFileSync(process.env.A2_SUITE_LOG, `${status === 0 ? 'ok  ' : 'FAIL'} ${result.seconds}s ${file} ${result.failures.join(' | ')}\n`);
      resolve(result);
    });
  });
}

async function runAll(files, jobs = Number(process.env.A2_JOBS) || 3) {
  const results = [];
  const queue = [...files];
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let file = queue.shift(); file; file = queue.shift()) results.push(await runSuite(file));
  }));
  return results;
}

test('A2: every suite that names a dforge hook script or runs a hook registration passes', { timeout: 14400000, skip: SUITES_ALONE }, async () => {
  const files = hookSuites((f) => !f.startsWith('tests/dagents/'));
  assert.ok(files.length >= 20, `found ${files.length} suites`);
  const results = await runAll(files);
  const failed = results.filter((r) => r.status !== 0);
  console.log(`A2 dforge: ${results.length} suites, ${failed.length} failed`);
  assert.deepEqual(failed.map((r) => `${r.file} (exit ${r.status}): ${r.failures.join(' | ')}`), []);
});

test('A2: every suite that names a dagents hook script or runs a hook registration passes', { timeout: 14400000, skip: SUITES_ALONE }, async () => {
  const files = hookSuites((f) => f.startsWith('tests/dagents/'));
  assert.ok(files.length >= 10, `found ${files.length} suites`);
  const results = await runAll(files);
  const failed = results.filter((r) => r.status !== 0);
  console.log(`A2 dagents: ${results.length} suites, ${failed.length} failed`);
  assert.deepEqual(failed.map((r) => `${r.file} (exit ${r.status}): ${r.failures.join(' | ')}`), []);
});

// ---------------------------------------------------------------- A2 (against the bash hooks)

// The same turn run through the bash hooks at BASE and through the node
// registrations: stdout, stderr, exit status and the session files written
// agree, the plugin root spelled alike.
function listFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).sort();
}
function runBash(w, script, input, env = {}) {
  const r = spawnSync(BASH, [script], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', timeout: 120000, cwd: w.tmp, env: envFor(w, env) });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
// jq.exe ends its lines with CR; the node hooks print LF. That is the platform's jq, not the hook.
const normalize = (text, roots) => roots.reduce((t, r) => t.split(r).join('<ROOT>'), text.replace(/\r\n/g, '\n'));

for (const p of PLUGINS) {
  const oldRoot = () => `${treeAt(BASE)}/plugins/${p.name}`;
  const roots = () => [p.root, oldRoot()].flatMap((r) => [r, r.toLowerCase()]);

  const stopScenarios = {
    'a ledger written without the block': (w, s) => { writeLedger(w); return stopInput(w, s, TE_MESSAGE); },
    'a UI change without proof': (w, s) => { commitUiChange(w); return stopInput(w, s, 'Done.'); },
    'a quiet turn': (w, s) => stopInput(w, s, 'Done.'),
    'the retry after a hold': (w, s) => { writeLedger(w); return stopInput(w, s, TE_MESSAGE, { stop_hook_active: true }); },
    'a UI change with the pending line': (w, s) => { commitUiChange(w); return stopInput(w, s, 'Done.\n\nUI proof: pending — no browser on this host'); },
    'a UI change with a pending line without a reason': (w, s) => { commitUiChange(w); return stopInput(w, s, 'Done.\n\nUI proof: pending'); },
    'a ledger and the next-step block': (w, s) => { writeLedger(w); return stopInput(w, s, 'Stopping here.\n\n## Next session\n\n**Status:** x\n**Next:** x'); },
    'a final review clean and a summary': (w, s) => { writeLedger(w, 'Task 1: complete (commits a..b, review clean)\nFinal review: clean (commits a1b2c3d..f0e1d2c)'); return stopInput(w, s, 'All tasks complete.'); },
    'a final review clean and the finishing menu': (w, s) => { writeLedger(w, 'Task 1: complete (commits a..b, review clean)\nFinal review: clean (commits a1b2c3d..f0e1d2c)'); return stopInput(w, s, '1. Merge back to main locally\n2. Push and create a Pull Request\n3. Keep the branch as-is\n\nWhich option?'); },
    'a waiting line ending the ledger': (w, s) => { writeLedger(w, 'Task 16: waiting — run the paid model generation?'); return stopInput(w, s, 'Should I run the model generation?'); },
    'a handoff due': (w, s) => { put(`${w.turns}/${s}.handoff`, 'due\n'); return stopInput(w, s, 'Done.'); },
    'a question and the next-step block': (w, s) => { writeLedger(w); return stopInput(w, s, 'Which one?\n\n## Next session\n\n**Status:** x\n**Next:** x'); },
    'no turn stamp for the session': (w) => stopInput(w, 'never-stamped', 'Done.'),
  };

  for (const [name, build] of Object.entries(stopScenarios)) {
    test(`A2: ${p.name} stop (${name}) gives the bash hooks' stdout, stderr, status and session files`, { skip: NO_BASE }, () => {
      const ran = {};
      for (const impl of ['old', 'new']) {
        const w = makeWorld(p, { profile: true });
        const session = 'ab-session-1';
        if (name !== 'no turn stamp for the session') prompt(w, session);
        const input = build(w, session);
        if (impl === 'new') ran.new = runHook(w, 'stop', input);
        else {
          const a = runBash(w, `${oldRoot()}/scripts/turn-end${SH}`, input, { CLAUDE_PLUGIN_ROOT: oldRoot() });
          const b = runBash(w, `${oldRoot()}/scripts/ui-turn-end${SH}`, input, { CLAUDE_PLUGIN_ROOT: oldRoot() });
          assert.ok(!(a.stdout && b.stdout), 'this scenario holds with at most one of the bash hooks');
          ran.old = { stdout: a.stdout || b.stdout, stderr: a.stderr + b.stderr, status: Math.max(a.status, b.status) };
        }
        ran[`${impl}Files`] = listFiles(w.turns).map((f) => f.replace(/\.(refs|closed|holds|bg-held)$/, '.$1'));
        ran[`${impl}Holds`] = existsSync(`${w.turns}/${session}.holds`) ? readFileSync(`${w.turns}/${session}.holds`, 'utf8') : null;
      }
      assert.equal(normalize(ran.new.stdout, roots()), normalize(ran.old.stdout, roots()), 'stdout');
      assert.equal(ran.new.stderr, ran.old.stderr.replace(/\r\n/g, '\n'), 'stderr');
      assert.equal(ran.new.status, ran.old.status, 'status');
      assert.deepEqual(ran.newFiles, ran.oldFiles, 'session files');
      assert.equal(ran.newHolds, ran.oldHolds, 'hold count');
    });
  }

  test(`A2: ${p.name} edit gives the bash hook's stdout, stderr, status and session files over a series of edits`, { skip: NO_BASE }, () => {
    const outcome = {};
    const fast = (w) => {
      const f = `${w.tmp}/fast.jsonl`;
      writeFileSync(f, `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Process: fast — a one-line tweak' }] } })}\n`);
      return f;
    };
    for (const impl of ['old', 'new']) {
      const w = makeWorld(p, { profile: true });
      writeFileSync(`${w.repo}/src/Bad.tsx`, '<img src="a.png">\n');
      writeFileSync(`${w.repo}/src/Style.css`, 'a { color: #ff0000; }\n');
      const runs = [
        editInput(w, `${w.repo}/README.md`, 'e-1'),
        editInput(w, `${w.repo}/src/App.tsx`, 'e-1'),
        editInput(w, `${w.repo}/src/App.tsx`, 'e-1'),
        editInput(w, `${w.repo}/src/Bad.tsx`, 'e-1'),
        editInput(w, 'src/Bad.tsx', 'e-3'),
        { cwd: w.repo, tool_input: { file_path: 'src/Bad.tsx' } },
        editInput(w, `${w.repo}/src/Bad.tsx`, 'e-4', { transcript_path: fast(w) }),
        editInput(w, `${w.repo}/src/Style.css`, 'e-5'),
        editInput(w, `${w.repo}/does-not-exist.tsx`, 'e-6'),
        { session_id: 'e-9', cwd: w.repo, tool_input: 'x' },
        'nope',
      ];
      outcome[impl] = runs.map((input) => {
        const r = impl === 'new' ? runHook(w, 'edit', input) : runBash(w, `${oldRoot()}/scripts/ui-edit-hook${SH}`, input, { CLAUDE_PLUGIN_ROOT: oldRoot() });
        return { stdout: normalize(r.stdout, roots()), stderr: r.stderr.replace(/\r\n/g, '\n'), status: r.status };
      });
      outcome[`${impl}Files`] = listFiles(w.turns);
    }
    assert.deepEqual(outcome.new, outcome.old);
    assert.deepEqual(outcome.newFiles, outcome.oldFiles);
    assert.ok(outcome.new.filter((r) => r.stdout).length >= 4, 'the series prints several outputs');
  });
}

// ---------------------------------------------------------------- A8

test('A8: dagents hooks speak dagents: the reminder, the internal error line, the state directory and the seams', () => {
  const p = PLUGINS.find((x) => x.name === 'dagents');
  const w = makeWorld(p, { profile: true });
  const edit = runHook(w, 'edit', editInput(w, `${w.repo}/src/App.tsx`, 'a8-1'));
  assert.match(parse(edit.stdout).hookSpecificOutput.additionalContext, /Load dagents:ui-ux/);
  assert.doesNotMatch(edit.stdout, /dforge/);
  const failing = runHook(w, 'edit', editInput(w, `${w.repo}/src/App.tsx`, 'a8-2'), { env: { DAGENTS_FAIL_AT: 'edit-before-output' } });
  assert.match(failing.stderr, new RegExp(`^dagents hook edit ${p.version.replace(/\./g, '\\.')}: internal error: `, 'm'));
  const { w: sw, session, input } = stopWorld(p, { turnEnd: true, ui: true });
  assert.ok(existsSync(`${sw.home}/.claude/dagents/sessions/turns/${session}`), 'the stamp is under ~/.claude/dagents');
  assert.ok(!existsSync(`${sw.home}/.claude/dforge`), 'nothing under ~/.claude/dforge');
  const stop = runHook(sw, 'stop', input);
  const value = parse(stop.stdout);
  assert.match(value.systemMessage, /dagents/);
  assert.doesNotMatch(`${stop.stdout}${stop.stderr}`, /dforge/);
  assert.ok(existsSync(`${sw.home}/.claude/dagents`) && !existsSync(`${sw.home}/.claude/dforge`));
  const log = spawnLog(sw, 'stop', input);
  assert.ok(log.programs.length >= 1, 'DAGENTS_SPAWN_LOG_FOR_TEST is read');
  const dforgeLog = (() => {
    const file = `${sw.tmp}/dforge-spawn.log`;
    writeFileSync(file, '');
    runHook(sw, 'stop', input, { env: { DFORGE_SPAWN_LOG_FOR_TEST: file } });
    return readFileSync(file, 'utf8');
  })();
  assert.equal(dforgeLog, '', 'DFORGE_ variables do nothing in dagents');
});
