// Acceptance tests for the harness-review defect fixes (V1-V7, D1, D4), written
// from the spec's acceptance statements and run through each program's public
// surface: the plugin scripts, the sourced lock library, the repository
// scripts. Every case builds its own repository and HOME under the system
// temporary directory.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('../', import.meta.url)).replace(/[\\/]$/, '');
const PLUGINS = ['dforge', 'dagents'];
const TENTHS = { dforge: 'DR_LOCK_TENTHS', dagents: 'DAGENTS_LOCK_TENTHS' };
const win32 = process.platform === 'win32';
const plugin = name => join(ROOT, 'plugins', name);
const scriptOf = (name, program) => join(plugin(name), 'scripts', program);

// The environment a program of this repository sees when nothing of the host
// leaks in: no session, no config directory, no seam of either plugin.
function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (name === 'NODE_TEST_CONTEXT' || name === 'CLAUDE_CONFIG_DIR' || name === 'CLAUDE_PROJECT_DIR' || name === 'CLAUDE_CODE_SESSION_ID'
      || name === 'AR_SESSION' || name === 'CODEX_HOME' || name === 'CODEX_THREAD_ID' || name === 'CODEX_SESSION_ID'
      || name.startsWith('DFORGE_') || name.startsWith('DAGENTS_') || name.startsWith('CI_RUN_') || name.startsWith('CI_SCOPE_')
      || (name.startsWith('DR_') && !name.startsWith('DR_TEST_'))) delete env[name];
  }
  env.GIT_CONFIG_NOSYSTEM = '1';
  env.GIT_AUTHOR_NAME = env.GIT_COMMITTER_NAME = 'Tester';
  env.GIT_AUTHOR_EMAIL = env.GIT_COMMITTER_EMAIL = 'tester@example.invalid';
  env.MSYS_NO_PATHCONV = '1';
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  return env;
}

function run(command, args, { cwd = ROOT, env = cleanEnv(), input, timeout = 120000 } = {}) {
  return spawnSync(command, args, { cwd, env, input, encoding: 'utf8', timeout, maxBuffer: 64 << 20, stdio: ['pipe', 'pipe', 'pipe'] });
}
const bash = (script, args, options) => run('bash', [script, ...args], options);

function scratch(t, label = 'hrf') {
  const dir = mkdtempSync(join(tmpdir(), `${label}-`));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function write(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
function git(dir, ...args) {
  const r = run('git', ['-C', dir, ...args], { timeout: 60000 });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
const sha = dir => git(dir, 'rev-parse', 'HEAD');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const epoch = () => Math.floor(Date.now() / 1000);
const POSIX_ONLY = win32 ? 'needs a POSIX shell, flock and /proc' : false;

// A PATH without the entries' copies of NAME: each directory that holds it is
// mirrored by a directory of links to everything else in it.
function pathWithout(dir, name) {
  const kept = [];
  for (const entry of (process.env.PATH ?? '').split(delimiter)) {
    if (!entry || !existsSync(join(entry, name))) { kept.push(entry); continue; }
    const mirror = join(dir, 'without', entry.replace(/[^A-Za-z0-9]/g, '_'));
    mkdirSync(mirror, { recursive: true });
    for (const file of readdirSync(entry)) {
      if (file !== name) { try { symlinkSync(join(entry, file), join(mirror, file)); } catch { /* a duplicate link */ } }
    }
    kept.push(mirror);
  }
  return kept.join(delimiter);
}

// ---------------------------------------------------------------------------
// A1, A2, A18: ci-run push in an auto run
// ---------------------------------------------------------------------------

const CONSENT = '**Early CI:** after task 1 — consented 2026-12-11';
const SESSION = 'qa-session-1';

// A repository with an origin, one workflow that can be dispatched, a gates
// manifest naming it, a gh program that only logs, and two plans: one with the
// Early CI consent line and one without.
function ciWorld(t, name) {
  const dir = scratch(t, `ci-${name}`);
  const home = join(dir, 'home');
  mkdirSync(join(home, '.claude'), { recursive: true });
  const origin = join(dir, 'origin.git');
  const repo = join(dir, 'repo');
  const shim = join(dir, 'shim');
  const ghLog = join(dir, 'gh.log');
  writeFileSync(ghLog, '');
  write(join(shim, 'gh'), '#!/usr/bin/env bash\nprintf \'%s\\n\' "$*" >> "$GH_LOG"\ncase "${1-} ${2-}" in "run list") printf \'[]\\n\' ;; esac\nexit 0\n');
  chmodSync(join(shim, 'gh'), 0o755);
  const env = cleanEnv({ HOME: home, GH_LOG: ghLog, CI_RUN_FIND_SECONDS: '1', PATH: `${shim}${delimiter}${process.env.PATH}` });
  const g = (...args) => git(repo, ...args);
  assert.equal(run('git', ['init', '-q', '--bare', '-b', 'main', origin], { env }).status, 0);
  assert.equal(run('git', ['init', '-q', '-b', 'main', repo], { env }).status, 0);
  write(join(repo, '.github/workflows/validate.yml'), 'name: Validate\non:\n  pull_request:\n  workflow_dispatch:\n    inputs:\n      scope:\n        default: full\n');
  const docs = bash(scriptOf(name, `${name}-path`), ['docs', 'gates.md'], { cwd: repo, env });
  assert.equal(docs.status, 0, docs.stderr);
  const manifest = docs.stdout.trim().replace(/\r/g, '');
  write(manifest, '# Gates\n\n## 1. Tests\nTier: branch\nCommand: `node t.mjs`\nEvidence: exit\nCI: validate.yml scope=slice from={base}\n');
  const plan = early => `# P\n\n**Goal:** Fixture.\n\n**Spec:** \`docs/spec.md\`\n\n**Integration check:** \`node t.mjs\`\n\n**CI:** \`.github/workflows/*.yml\` — platforms: ubuntu-latest — local: \`node k.mjs\` — uncovered: none\n\n${early ? `${CONSENT}\n\n` : ''}### Task 1: One\n\nbody\n`;
  write(join(repo, 'plans/plain.md'), plan(false));
  write(join(repo, 'plans/consented.md'), plan(true));
  write(join(repo, 'docs/spec.md'), '# Spec\n');
  write(join(repo, 't.mjs'), 'process.exit(0);\n');
  write(join(repo, 'a.txt'), 'one\n');
  g('add', '-A');
  g('commit', '-q', '-m', 'one');
  g('remote', 'add', 'origin', origin);
  g('push', '-q', 'origin', 'main');
  const branch = branchName => {
    g('checkout', '-q', '-b', branchName, 'main');
    appendFile(join(repo, 'a.txt'), `${branchName}\n`);
    g('commit', '-q', '-am', branchName);
  };
  const onOrigin = branchName => run('git', ['-C', origin, 'rev-parse', '--verify', '-q', `refs/heads/${branchName}`], { env }).stdout.trim();
  const ghCalls = () => readFileSync(ghLog, 'utf8').split('\n').filter(Boolean);
  const push = (planName, extra = {}) => run('bash', [scriptOf(name, 'ci-run'), 'push', `plans/${planName}.md`], { cwd: repo, env: { ...env, ...extra }, input: '', timeout: 120000 });
  return { dir, home, repo, env, g, branch, onOrigin, ghCalls, push };
}
const appendFile = (file, text) => writeFileSync(file, readFileSync(file, 'utf8') + text);

// The cockpit's echo of a run binding, which dforge's `auto-run start` waits for.
function cockpitEcho(home, name) {
  const dir = join(home, '.claude', name, 'sessions', 'run');
  const seen = new Map();
  const timer = setInterval(() => {
    let names;
    try { names = readdirSync(dir).filter(n => n.endsWith('.json')); } catch { return; }
    for (const n of names) {
      try {
        const text = readFileSync(join(dir, n), 'utf8');
        if (seen.get(n) !== text) { writeFileSync(join(dir, n.replace(/\.json$/, '.seen')), text); seen.set(n, text); }
      } catch { /* removed meanwhile */ }
    }
  }, 40);
  return () => clearInterval(timer);
}

// Start an auto run bound to SESSION in the repository, through auto-run itself.
async function startRun(world, name) {
  write(join(world.home, '.claude', name, 'sessions', 'cockpit', SESSION), `${epoch()}\n`);
  const stop = cockpitEcho(world.home, name);
  try {
    const child = spawn('bash', [scriptOf(name, 'auto-run'), '--session', SESSION, 'start', '--spec', 'docs/spec.md', '--isolation', 'in-place'], {
      cwd: world.repo, env: world.env, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let err = '';
    child.stderr.on('data', d => { err += d; });
    child.stdout.resume();
    const status = await new Promise(resolve => {
      const killer = setTimeout(() => child.kill('SIGKILL'), 60000);
      child.on('close', code => { clearTimeout(killer); resolve(code); });
    });
    assert.equal(status, 0, `auto-run start: ${err}`);
  } finally {
    stop();
  }
  const bound = run('bash', [scriptOf(name, 'auto-run'), 'status'], { cwd: world.repo, env: { ...world.env, CLAUDE_CODE_SESSION_ID: SESSION } });
  assert.equal(bound.status, 0, `the run is bound to the session: ${bound.stderr}`);
}

for (const name of PLUGINS) {
  test(`A1: ${name}: ci-run push in an auto run without the Early CI consent pushes and dispatches nothing`, { skip: POSIX_ONLY, timeout: 180000 }, async t => {
    const w = ciWorld(t, name);
    await startRun(w, name);
    w.branch('auto/a1');
    const r = w.push('plain', { CLAUDE_CODE_SESSION_ID: SESSION });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'ci: none — auto run without Early CI consent\n');
    assert.equal(w.onOrigin('auto/a1'), '', 'nothing was pushed');
    assert.deepEqual(w.ghCalls().filter(line => line.startsWith('workflow run')), [], 'nothing was dispatched');
  });

  test(`A2: ${name}: ci-run push in an auto run with the Early CI consent pushes and dispatches`, { skip: POSIX_ONLY, timeout: 180000 }, async t => {
    const w = ciWorld(t, name);
    await startRun(w, name);
    w.branch('auto/a2');
    const r = w.push('consented', { CLAUDE_CODE_SESSION_ID: SESSION });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.split('\n')[0], `ci: pushed ${sha(w.repo).slice(0, 7)} to origin/auto/a2`);
    assert.equal(w.onOrigin('auto/a2'), sha(w.repo));
    assert.equal(w.ghCalls().filter(line => line.startsWith('workflow run validate.yml')).length, 1, 'the workflow was dispatched once');
  });

  test(`A2: ${name}: ci-run push with no auto run bound to the session pushes and dispatches`, { skip: POSIX_ONLY, timeout: 180000 }, t => {
    const w = ciWorld(t, name);
    w.branch('feat/a2');
    for (const planName of ['plain', 'consented']) {
      const r = w.push(planName, { CLAUDE_CODE_SESSION_ID: 'a-session-with-no-run' });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout.split('\n')[0], `ci: pushed ${sha(w.repo).slice(0, 7)} to origin/feat/a2`, planName);
    }
    assert.equal(w.onOrigin('feat/a2'), sha(w.repo));
    assert.ok(w.ghCalls().some(line => line.startsWith('workflow run validate.yml')), 'the workflow was dispatched');
  });

  test(`A18: ${name}: ci-run push pushes nothing when the bound run's state cannot be read`, { skip: POSIX_ONLY, timeout: 180000 }, async t => {
    const w = ciWorld(t, name);
    await startRun(w, name);
    w.branch('auto/a18');
    // Exit 2 of `auto-run status`: no node on PATH.
    const nodeless = pathWithout(w.dir, 'node');
    assert.ok(!spawnSync('bash', ['-c', 'command -v node'], { env: { ...w.env, PATH: nodeless } }).stdout.length, 'the stand-in PATH has no node');
    const r = w.push('consented', { CLAUDE_CODE_SESSION_ID: SESSION, PATH: `${join(w.dir, 'shim')}${delimiter}${nodeless}` });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, 'ci: none — auto-run state unreadable (exit 2)\n');
    assert.equal(w.onOrigin('auto/a18'), '', 'nothing was pushed');
    assert.deepEqual(w.ghCalls().filter(line => line.startsWith('workflow run')), [], 'nothing was dispatched');
  });

  test(`A18: ${name}: every exit of auto-run status but 0 and 3 reads as an unreadable state`, { skip: POSIX_ONLY, timeout: 180000 }, t => {
    const w = ciWorld(t, name);
    w.branch('auto/a18b');
    for (const status of ['1', '2', '4', '5', '7']) {
      const stub = join(w.dir, `status-${status}`);
      write(stub, `#!/usr/bin/env bash\nexit ${status}\n`);
      const r = w.push('consented', { CI_RUN_AUTO_RUN: stub });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout, `ci: none — auto-run state unreadable (exit ${status})\n`, `status ${status}`);
    }
    assert.equal(w.onOrigin('auto/a18b'), '', 'nothing was pushed');
    assert.deepEqual(w.ghCalls().filter(line => line.startsWith('workflow run')), [], 'nothing was dispatched');
  });
}

// ---------------------------------------------------------------------------
// A3, A4, A25: one lock domain whatever the PATH
// ---------------------------------------------------------------------------

// A process that takes BASE's lock ITERATIONS times through the shell library
// (`dr_locked`) or the Node module (`locked`). In each hold it records
// `enter ID <both>` (both: BASE.lock and BASE.lockd exist), waits HOLD_MS and
// records `leave ID`. It resolves with the exit status and the error output.
function locker(kind, name, { base, log, id, iterations = 1, holdMs = 150, env }) {
  const lib = kind === 'shell' ? join(plugin(name), 'scripts/lib/lock.sh') : pathToFileURL(join(plugin(name), 'scripts/lib/core/lock.mjs')).href;
  const vars = { ...env, HRF_LIB: lib, HRF_BASE: base, HRF_LOG: log, HRF_ID: id, HRF_N: String(iterations), HRF_HOLD: String(holdMs) };
  let child;
  if (kind === 'shell') {
    const body = 'set -u; . "$HRF_LIB"; sec() { b=no; [ -e "$1.lock" ] && [ -d "$1.lockd" ] && b=yes; printf "enter %s %s\\n" "$HRF_ID" "$b" >> "$HRF_LOG"; '
      + 'sleep "$(awk "BEGIN { print $HRF_HOLD / 1000 }")"; printf "leave %s\\n" "$HRF_ID" >> "$HRF_LOG"; }; '
      + 'rc=0; for ((i = 0; i < HRF_N; i++)); do dr_locked "$HRF_BASE" bash -c "$(declare -f sec); sec \\"\\$1\\"" _ "$HRF_BASE" || rc=$?; done; exit $rc';
    child = spawn('bash', ['-c', body], { env: vars, stdio: ['ignore', 'pipe', 'pipe'] });
  } else {
    const code = `
      import fs from 'node:fs';
      const { locked } = await import(process.env.HRF_LIB);
      const wait = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
      const { HRF_BASE: base, HRF_LOG: log, HRF_ID: id } = process.env;
      let rc = 0;
      for (let i = 0; i < Number(process.env.HRF_N); i++) {
        try {
          locked(base, () => {
            const both = fs.existsSync(base + '.lock') && fs.existsSync(base + '.lockd') ? 'yes' : 'no';
            fs.appendFileSync(log, 'enter ' + id + ' ' + both + '\\n');
            wait(Number(process.env.HRF_HOLD));
            fs.appendFileSync(log, 'leave ' + id + '\\n');
          });
        } catch (error) {
          process.stderr.write(error.message + '\\n');
          rc = 1;
        }
      }
      process.exit(rc);`;
    child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: vars, stdio: ['ignore', 'pipe', 'pipe'] });
  }
  let stderr = '';
  child.stdout.resume();
  child.stderr.on('data', d => { stderr += d; });
  const done = new Promise(resolve => {
    const killer = setTimeout(() => child.kill('SIGKILL'), 90000);
    child.on('close', status => { clearTimeout(killer); resolve({ status, stderr }); });
  });
  return { child, done };
}
const entries = log => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []);
// Holds never overlap: each enter is followed by the leave of the same holder.
function assertSerial(lines, message) {
  for (let i = 0; i < lines.length; i += 2) {
    const [enter, who] = lines[i].split(' ');
    assert.equal(enter, 'enter', `${message}: line ${i}: ${lines.join(' | ')}`);
    assert.equal(lines[i + 1], `leave ${who}`, `${message}: ${who} was not alone in its hold: ${lines.join(' | ')}`);
  }
}
const lockWorld = (t, label) => {
  const dir = scratch(t, label);
  const home = join(dir, 'home');
  mkdirSync(home, { recursive: true });
  return { dir, home, base: join(dir, 'state'), log: join(dir, 'log'), withFlock: cleanEnv({ HOME: home }), withoutFlock: cleanEnv({ HOME: home, PATH: pathWithout(dir, 'flock') }) };
};

for (const name of PLUGINS) {
  test(`A3: ${name}: a process with flock on PATH and one without never hold the lock together`, { skip: POSIX_ONLY, timeout: 240000 }, async t => {
    for (const [first, second] of [['shell', 'shell'], ['node', 'node'], ['shell', 'node'], ['node', 'shell']]) {
      for (const [flockSide, bareSide] of [[first, second], [second, first]]) {
        const w = lockWorld(t, `lock-${name}`);
        const answer = spawnSync('bash', ['-c', 'command -v flock'], { env: w.withoutFlock, encoding: 'utf8' }).stdout.trim();
        assert.equal(answer, '', 'the second process has no flock on its PATH');
        const a = locker(flockSide, name, { base: w.base, log: w.log, id: 'A', iterations: 4, env: w.withFlock });
        const b = locker(bareSide, name, { base: w.base, log: w.log, id: 'B', iterations: 4, env: w.withoutFlock });
        const [ra, rb] = await Promise.all([a.done, b.done]);
        const label = `${name}: ${flockSide} with flock, ${bareSide} without`;
        assert.equal(ra.status, 0, `${label}: A: ${ra.stderr}`);
        assert.equal(rb.status, 0, `${label}: B: ${rb.stderr}`);
        const lines = entries(w.log);
        assert.equal(lines.length, 16, `${label}: every hold ran: ${lines.join(' | ')}`);
        assertSerial(lines, label);
      }
    }
  });

  test(`A4: ${name}: a flock-only holder keeps a process of this version out until it releases, which then frees the directory`, { skip: POSIX_ONLY, timeout: 240000 }, async t => {
    for (const kind of ['shell', 'node']) {
      const w = lockWorld(t, `old-${name}`);
      const label = `${name}/${kind}`;
      const holder = (seconds) => {
        const child = spawn('flock', [`${w.base}.lock`, 'bash', '-c', `printf 'old-enter\\n' >> "$1"; sleep ${seconds}; printf 'old-leave\\n' >> "$1"`, '_', w.log], { stdio: 'ignore' });
        return new Promise(resolve => child.on('close', resolve)).then(() => child);
      };
      const heldNow = () => spawnSync('flock', ['-n', `${w.base}.lock`, 'true']).status !== 0;
      const waitHeld = async () => { for (let i = 0; i < 100 && !heldNow(); i++) await sleep(50); assert.ok(heldNow(), `${label}: the old holder holds BASE.lock`); };

      // A short wait: the lock is not had, the directory is not left behind, the command never ran.
      const first = holder(3);
      await waitHeld();
      const busy = await locker(kind, name, { base: w.base, log: w.log, id: 'N1', env: { ...w.withFlock, [TENTHS[name]]: '5' } }).done;
      assert.equal(busy.status, 1, `${label}: ${busy.stderr}`);
      assert.match(busy.stderr, /is locked by another process/, label);
      assert.ok(!existsSync(`${w.base}.lockd`), `${label}: the waiting process released the directory`);
      assert.ok(!entries(w.log).some(line => line.startsWith('enter')), `${label}: the command did not run while the old holder held the lock`);
      await first;

      // A long wait: the process enters only after the old holder left.
      rmSync(w.log, { force: true });
      const second = holder(2);
      await waitHeld();
      const waiting = locker(kind, name, { base: w.base, log: w.log, id: 'N2', env: w.withFlock });
      const result = await waiting.done;
      await second;
      assert.equal(result.status, 0, `${label}: ${result.stderr}`);
      assert.deepEqual(entries(w.log), ['old-enter', 'old-leave', 'enter N2 yes', 'leave N2'], `${label}: this version entered after the old holder left, holding both locks`);
      assert.ok(!existsSync(`${w.base}.lockd`), `${label}: the directory is released at the end`);

      // A later attempt takes both locks.
      rmSync(w.log, { force: true });
      const later = await locker(kind, name, { base: w.base, log: w.log, id: 'N3', env: w.withFlock }).done;
      assert.equal(later.status, 0, `${label}: ${later.stderr}`);
      assert.deepEqual(entries(w.log), ['enter N3 yes', 'leave N3'], label);
    }
  });

  test(`A25: ${name}: nine concurrent shell writers to one base at the default wait all get the lock`, { skip: POSIX_ONLY, timeout: 240000 }, async t => {
    const dir = scratch(t, `nine-${name}`);
    const home = join(dir, 'home');
    mkdirSync(home, { recursive: true });
    const file = join(dir, 'many.md');
    const rows = ['A', 'B', 'C', 'D', 'E', 'F'].map((item, i) => `| ${i + 1} | ${item} | - | - | open | - |`);
    writeFileSync(file, `# W — item register\n\n**Source:** s\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n${rows.join('\n')}\n`);
    assert.equal(run('git', ['init', '-q', dir], { env: cleanEnv({ HOME: home }) }).status, 0);
    const env = cleanEnv({ HOME: home });
    assert.equal(env[TENTHS[name]], undefined, 'the wait is the default');
    const calls = [
      ...[1, 2, 3, 4, 5, 6].map(i => ['set', file, String(i), 'done']),
      ...[1, 2, 3].map(i => ['add', file, `Added ${i}`]),
    ];
    const results = await Promise.all(calls.map(args => new Promise(resolve => {
      const child = spawn('bash', [scriptOf(name, 'register'), ...args], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      child.stdout.resume();
      child.stderr.on('data', d => { stderr += d; });
      const killer = setTimeout(() => child.kill('SIGKILL'), 120000);
      child.on('close', status => { clearTimeout(killer); resolve({ args, status, stderr }); });
    })));
    for (const r of results) {
      assert.equal(r.status, 0, `register ${r.args[0]} ${r.args[2]}: ${r.stderr}`);
      assert.doesNotMatch(r.stderr, /locked by another process/, 'no writer gave up');
    }
    const text = readFileSync(file, 'utf8');
    for (let i = 1; i <= 6; i++) assert.match(text, new RegExp(`^\\| ${i} \\| [A-F] \\|[^\\n]*\\| done \\|`, 'm'), `row ${i} is done`);
    for (const added of ['Added 1', 'Added 2', 'Added 3']) assert.ok(text.includes(added), `${added} was written`);
    assert.ok(!existsSync(`${file}.lockd`) && !readdirSync(dir).some(n => n.endsWith('.lockd')), 'no lock directory is left');
  });
}

// ---------------------------------------------------------------------------
// A5, A6, A19, A20: the `twins` job judges from the last green full run and
// gates the release (scripts/ci-scope.mjs)
// ---------------------------------------------------------------------------

const CI_SCOPE = join(ROOT, 'scripts/ci-scope.mjs');
const CHECK_TWINS = join(ROOT, 'scripts/check-twins.mjs');
const SHELL_TWIN = 'plugins/dforge/scripts/lib/session-live.sh';
const MODULE_TWIN = 'plugins/dforge/scripts/lib/core/session.mjs';
const NEEDS_OK = ['scope', 'validate', 'validate-shards', 'dagents-changes', 'twins', 'validate-dagents', 'validate-dagents-shards', 'windows', 'windows-dagents', 'macos'];

// A scratch repository of commits, and a gh stand-in that answers `run list`.
function ciScopeWorld(t) {
  const dir = scratch(t, 'ci-scope');
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  const env = cleanEnv({ HOME: join(dir, 'home') });
  assert.equal(run('git', ['init', '-q', '-b', 'main', repo], { env }).status, 0);
  const commit = (files, subject) => {
    for (const [file, text] of Object.entries(files)) write(join(repo, file), text);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', subject);
    return sha(repo);
  };
  let n = 0;
  const gh = (runs, failure) => {
    const file = join(dir, `gh-${++n}.cjs`);
    writeFileSync(file, failure
      ? `process.stderr.write(${JSON.stringify(failure)} + '\\n'); process.exit(1);`
      : `process.stdout.write(${JSON.stringify(JSON.stringify(runs))});`);
    return file;
  };
  const plan = extra => {
    const out = join(dir, `out-${++n}`);
    writeFileSync(out, '');
    const r = run(process.execPath, [CI_SCOPE, 'plan'], { cwd: repo, env: { ...env, GITHUB_OUTPUT: out, REPOSITORY: 'o/r', REF: 'refs/heads/main', ...extra } });
    const outputs = Object.fromEntries(readFileSync(out, 'utf8').split('\n').filter(Boolean).map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    return { status: r.status, stderr: r.stderr, outputs };
  };
  const release = (needs, extra) => run(process.execPath, [CI_SCOPE, 'release'], { cwd: repo, env: { ...env, NEEDS: JSON.stringify(needs), REPOSITORY: 'o/r', ...extra } });
  return { dir, repo, env, commit, gh, plan, release };
}
const fullRun = commit => ({ databaseId: 31, displayTitle: 'Validate marketplace (full)', headSha: commit, conclusion: 'success' });
const sliceRun = commit => ({ databaseId: 32, displayTitle: 'Validate marketplace (slice)', headSha: commit, conclusion: 'success' });
const allNeeds = overrides => Object.fromEntries(NEEDS_OK.map(name => [name, { result: 'success', outputs: name === 'dagents-changes' ? { dagents: 'true' } : {} }]).map(([name, need]) => [name, overrides[name] ?? need]));

// The range `plan` emits for the twins check: the sha it starts from, `skip`
// for none, or `fail:<reason>`. The decision rides on `twins` as `judge:<sha>`.
function twinsRange(outputs) {
  const value = outputs.twins_from ?? outputs.twins;
  if (value === undefined) return undefined;
  return value.startsWith('judge:') ? { from: value.slice('judge:'.length) } : value.startsWith('fail:') ? { fail: value.slice('fail:'.length) } : value === 'skip' ? 'skip' : { from: value };
}

test('A5: a push slice of main with twins at failure does not release', t => {
  const w = ciScopeWorld(t);
  w.commit({ 'a.txt': 'a\n' }, 'feat: a');
  const gh = w.gh([]);
  for (const result of ['failure', 'cancelled']) {
    const r = w.release(allNeeds({ twins: { result, outputs: {} } }), { SCOPE: 'slice', REF: 'refs/heads/main', CI_SCOPE_GH: gh });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stdout, `No release: twins is ${result}, not success.\n`);
  }
  const { twins, ...rest } = allNeeds({});
  const missing = w.release(rest, { SCOPE: 'slice', REF: 'refs/heads/main', CI_SCOPE_GH: gh });
  assert.equal(missing.status, 1, missing.stderr);
  assert.match(missing.stdout, /^No release: twins is missing, not success\./);
  const full = w.release(allNeeds({ twins: { result: 'failure', outputs: {} } }), { SCOPE: 'full', REF: 'refs/heads/main', CI_SCOPE_GH: gh });
  assert.equal(full.status, 1, 'a full run of main is blocked too');
  assert.equal(full.stdout, 'No release: twins is failure, not success.\n');
});

test('A6: every run of main judges twins from the last green full run, a dispatch from its from', t => {
  const w = ciScopeWorld(t);
  const anchor = w.commit({ 'a.txt': 'a\n' }, 'feat: a');
  const middle = w.commit({ 'b.txt': 'b\n' }, 'feat: b');
  const head = w.commit({ 'c.txt': 'c\n' }, 'feat: c');
  const runs = [sliceRun(head), sliceRun(middle), fullRun(anchor)];
  const cases = [
    ['a push', { EVENT: 'push', BEFORE: middle }],
    ['a schedule', { EVENT: 'schedule' }],
    ['a full dispatch', { EVENT: 'workflow_dispatch', SCOPE_INPUT: 'full' }],
    ['a slice dispatch', { EVENT: 'workflow_dispatch', SCOPE_INPUT: 'slice' }],
  ];
  for (const [label, env] of cases) {
    const r = w.plan({ SHA: head, CI_SCOPE_GH: w.gh(runs), ...env });
    assert.equal(r.status, 0, `${label}: ${r.stderr}`);
    assert.deepEqual(twinsRange(r.outputs), { from: anchor }, `${label} judges from the last green full run`);
  }
  for (const [label, env] of cases.slice(2)) {
    const r = w.plan({ SHA: head, FROM: middle, CI_SCOPE_GH: w.gh(runs), ...env });
    assert.deepEqual(twinsRange(r.outputs), { from: middle }, `${label} with from judges from it`);
  }
  // No green full run on record: a full run has no range.
  for (const [label, env] of [['a schedule', { EVENT: 'schedule' }], ['a full dispatch', { EVENT: 'workflow_dispatch', SCOPE_INPUT: 'full' }]]) {
    const r = w.plan({ SHA: head, CI_SCOPE_GH: w.gh([sliceRun(head)]), ...env });
    assert.equal(r.status, 0, `${label}: ${r.stderr}`);
    assert.equal(r.outputs.twins, 'skip', `${label} with no green full run emits twins=skip`);
  }
  // A skipped twins does not block a release; a full run and a push slice both release.
  const skipped = allNeeds({ twins: { result: 'skipped', outputs: {} } });
  const full = w.release(skipped, { SCOPE: 'full', REF: 'refs/heads/main', CI_SCOPE_GH: w.gh([]) });
  assert.equal(full.status, 0, full.stdout + full.stderr);
  assert.match(full.stdout, /^Release: /);
  const slice = w.release(skipped, { SCOPE: 'slice', REF: 'refs/heads/main', CI_SCOPE_GH: w.gh([fullRun(anchor)]) });
  assert.equal(slice.status, 0, slice.stdout + slice.stderr);
  assert.match(slice.stdout, /^Release: /);
});

test('A19: a later push that touches neither twin still judges the earlier unpaired change', t => {
  const w = ciScopeWorld(t);
  const files = { [SHELL_TWIN]: 'shell v1\n', [MODULE_TWIN]: 'module v1\n', 'README.md': 'readme v1\n' };
  const green = w.commit(files, 'chore: base, validated by a green full run');
  const unpaired = w.commit({ [SHELL_TWIN]: 'shell v2\n' }, 'fix: a shell change without its module');
  const later = w.commit({ 'README.md': 'readme v2\n' }, 'docs: touches neither twin');
  const twins = (from, to) => run(process.execPath, [CHECK_TWINS, from, to], { cwd: w.repo, env: w.env });

  // The push of the unpaired change is red on its own range.
  assert.equal(twins(green, unpaired).status, 1);
  // The later push, on its own range, would pass: that is the gap.
  assert.equal(twins(unpaired, later).status, 0, 'the later push alone touches no twin');

  const r = w.plan({ EVENT: 'push', BEFORE: unpaired, SHA: later, CI_SCOPE_GH: w.gh([fullRun(green)]) });
  assert.equal(r.status, 0, r.stderr);
  const range = twinsRange(r.outputs);
  assert.ok(range && range.from, `plan emits a range: ${JSON.stringify(r.outputs)}`);
  const judged = twins(range.from, later);
  assert.equal(judged.status, 1, `check-twins over the emitted range ${range.from.slice(0, 7)}..${later.slice(0, 7)} fails: ${judged.stdout}${judged.stderr}`);
  assert.match(judged.stdout, new RegExp(`check-twins: ${SHELL_TWIN.replace(/[.]/g, '\\.')} changed without`));

  // The red twins job blocks the release of that push.
  const blocked = w.release(allNeeds({ twins: { result: 'failure', outputs: {} } }), { SCOPE: 'slice', REF: 'refs/heads/main', CI_SCOPE_GH: w.gh([fullRun(green)]) });
  assert.equal(blocked.status, 1);

  // Once the module is changed too, the same range passes.
  const paired = w.commit({ [MODULE_TWIN]: 'module v2\n' }, 'fix: the module that pairs it');
  const again = w.plan({ EVENT: 'push', BEFORE: later, SHA: paired, CI_SCOPE_GH: w.gh([fullRun(green)]) });
  assert.equal(twins(twinsRange(again.outputs).from, paired).status, 0, 'a paired change passes');
});

// The shell of the `twins` job's last step in the workflow, run as the job runs it.
function twinsJobStep() {
  const lines = readFileSync(join(ROOT, '.github/workflows/validate.yml'), 'utf8').split('\n');
  const start = lines.findIndex(line => line === '  twins:');
  assert.ok(start >= 0, 'validate.yml has a twins job');
  const end = lines.findIndex((line, i) => i > start && /^  \S/.test(line));
  const job = lines.slice(start, end < 0 ? undefined : end);
  const runAt = job.findIndex(line => /^ {8}run: \|$/.test(line));
  assert.ok(runAt >= 0, 'the twins job has a run step');
  return { condition: job.find(line => /^ {4}if:/.test(line)) ?? '', script: job.slice(runAt + 1).map(line => line.slice(10)).join('\n') };
}

test('A20: when the last green full run cannot be looked up, plan emits twins=fail and the twins job fails', t => {
  const w = ciScopeWorld(t);
  const before = w.commit({ 'a.txt': 'a\n' }, 'feat: a');
  const head = w.commit({ 'b.txt': 'b\n' }, 'feat: b');
  const step = twinsJobStep();
  assert.match(step.condition, /needs\.scope\.outputs\.twins != 'skip'/, 'the job skips only on twins=skip');
  for (const [label, env] of [
    ['a push', { EVENT: 'push', BEFORE: before }],
    ['a schedule', { EVENT: 'schedule' }],
    ['a full dispatch', { EVENT: 'workflow_dispatch', SCOPE_INPUT: 'full' }],
    ['a slice dispatch', { EVENT: 'workflow_dispatch', SCOPE_INPUT: 'slice' }],
  ]) {
    const r = w.plan({ SHA: head, CI_SCOPE_GH: w.gh([], 'HTTP 403: Resource not accessible'), ...env });
    assert.equal(r.status, 0, `${label}: ${r.stderr}`);
    assert.match(r.outputs.twins, /^fail:.*HTTP 403/, `${label}: the lookup's reason is carried`);
    assert.notEqual(r.outputs.twins, 'skip', label);
    const job = run('bash', ['-c', step.script], { cwd: w.repo, env: { ...w.env, TWINS: r.outputs.twins, TO: head } });
    assert.equal(job.status, 1, `${label}: the twins job fails: ${job.stdout}${job.stderr}`);
    assert.match(job.stdout + job.stderr, /::error::twins: .*HTTP 403/, label);
  }
});

// ---------------------------------------------------------------------------
// A7, A8: next-step clears only the no-plan finish records its session owns
// ---------------------------------------------------------------------------

const STATE = { dforge: '.dforge', dagents: '.dagents' };
const ME = 'e5000000-0000-4000-8000-000000000001';
const OTHER_LIVE = 'a1000000-0000-4000-8000-000000000002';
const OTHER_GONE = 'a2000000-0000-4000-8000-000000000003';
const BEFORE_CLEAR = 'a3000000-0000-4000-8000-000000000004';
const PLAN_REL = 'docs/plans/2026-01-01-demo.md';

// A primary checkout holding a plan, and a linked worktree of it.
function finishWorld(t, name) {
  const dir = scratch(t, `finish-${name}`);
  const home = join(dir, 'home');
  mkdirSync(home, { recursive: true });
  const env = cleanEnv({ HOME: home });
  const repo = join(dir, 'repo');
  const worktree = join(dir, 'wt');
  assert.equal(run('git', ['init', '-q', '-b', 'main', repo], { env }).status, 0);
  write(join(repo, PLAN_REL), '# Demo\n\n**Goal:** g\n\n**Execution:** inline\n\n### Task 1: One\n\nbody\n');
  write(join(repo, 'docs/specs/2026-01-01-demo-design.md'), '# Spec\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'one');
  git(repo, 'worktree', 'add', '-q', '-b', 'feat', worktree);
  const beat = (session, ageSeconds) => write(join(home, '.claude', name, 'sessions', 'cockpit', session), `${epoch() - ageSeconds}\n`);
  const recordFile = checkout => join(checkout, STATE[name], 'sdd', 'finish.json');
  // The record finish-choice writes for SESSION (none: a caller with no session id).
  const record = (checkout, session) => {
    rmSync(recordFile(checkout), { force: true });
    const r = run('bash', [scriptOf(name, 'finish-choice'), 'set', 'pr'], { cwd: checkout, env: { ...env, CLAUDE_CODE_SESSION_ID: session } });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(recordFile(checkout)), 'finish-choice wrote the no-plan record');
  };
  const modes = [
    ['--complete', ['--complete', PLAN_REL]],
    ['--kept', ['--kept', PLAN_REL]],
    ['--adhoc', ['--adhoc', '--phase', 'build', '--next', 'Ship the fix']],
  ];
  const nextStep = (args, session) => {
    const r = run('bash', [scriptOf(name, 'next-step'), ...args], { cwd: worktree, env: { ...env, CLAUDE_CODE_SESSION_ID: session } });
    assert.equal(r.status, 0, `next-step ${args.join(' ')}: ${r.stderr}${r.stdout}`);
    return r;
  };
  return { repo, worktree, beat, record, recordFile, modes, nextStep };
}

for (const name of PLUGINS) {
  test(`A7: ${name}: next-step in a linked worktree keeps the primary's record of another live session or of none`, { skip: POSIX_ONLY, timeout: 180000 }, t => {
    const w = finishWorld(t, name);
    w.beat(ME, 0);
    w.beat(OTHER_LIVE, 0);
    for (const [mode, args] of w.modes) {
      w.record(w.repo, OTHER_LIVE);
      w.nextStep(args, ME);
      assert.ok(existsSync(w.recordFile(w.repo)), `${mode}: the primary's record of another live session is kept`);
      assert.equal(JSON.parse(readFileSync(w.recordFile(w.repo), 'utf8')).session, OTHER_LIVE, mode);

      w.record(w.repo, '');
      assert.equal(JSON.parse(readFileSync(w.recordFile(w.repo), 'utf8')).session, undefined, `${mode}: the fixture record names no session`);
      w.nextStep(args, ME);
      assert.ok(existsSync(w.recordFile(w.repo)), `${mode}: the primary's record with no session is kept`);
    }
  });

  test(`A8: ${name}: next-step removes a no-plan record of its own or of a gone session, and one with no session in its own checkout`, { skip: POSIX_ONLY, timeout: 240000 }, t => {
    const w = finishWorld(t, name);
    w.beat(ME, 0);
    w.beat(OTHER_LIVE, 0);
    w.beat(BEFORE_CLEAR, 600);
    // OTHER_GONE has no beat and no transcript.
    for (const [mode, args] of w.modes) {
      for (const [who, session] of [['its own session', ME], ['a session read as gone', OTHER_GONE], ['the session before a /clear', BEFORE_CLEAR]]) {
        for (const [where, checkout] of [['the primary', w.repo], ['its own checkout', w.worktree]]) {
          w.record(checkout, session);
          w.nextStep(args, ME);
          assert.ok(!existsSync(w.recordFile(checkout)), `${mode}: the record in ${where} of ${who} is removed`);
        }
      }
      w.record(w.worktree, '');
      w.nextStep(args, ME);
      assert.ok(!existsSync(w.recordFile(w.worktree)), `${mode}: a record with no session in its own checkout is removed`);
    }
  });
}

// ---------------------------------------------------------------------------
// A10: dagents measures against the session's recorded window
// ---------------------------------------------------------------------------

const projectKey = dir => dir.replace(/[^A-Za-z0-9]/g, '-');
// A session whose transcript holds TOKENS of context on MODEL, the way a plugin
// finds it: the session record of the working directory, and the cockpit's
// state file naming WINDOW (none: no state file).
function budgetWorld(t, name, { tokens, model, window }) {
  const dir = scratch(t, `budget-${name}`);
  const home = join(dir, 'home');
  const repo = join(dir, 'repo');
  mkdirSync(home, { recursive: true });
  const env = cleanEnv({ HOME: home });
  assert.equal(run('git', ['init', '-q', '-b', 'main', repo], { env }).status, 0);
  const key = projectKey(repo);
  const transcript = join(home, '.claude', 'projects', key, 's-1.jsonl');
  write(transcript, `${JSON.stringify({ type: 'assistant', isSidechain: false, message: { model, usage: { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: tokens } } })}\n`);
  write(join(home, '.claude', name, 'sessions', `${key}.json`), JSON.stringify({ session_id: 's-1', transcript_path: transcript }));
  if (window !== undefined) write(join(home, '.claude', name, 'sessions', 'state', 's-1.json'), JSON.stringify({ session: 's-1', updated: epoch(), window, model }));
  const budget = (...args) => {
    const r = run('bash', [scriptOf(name, 'context-size'), ...args], { cwd: repo, env });
    return { status: r.status, line: r.stdout.trim().replace(/, window session file$/, '') };
  };
  return budget;
}

test('A10: a dagents budget line in a session whose recorded window is 200,000 measures against it, as dforge does', { skip: POSIX_ONLY, timeout: 120000 }, t => {
  for (const [tokens, line, status] of [
    [50000, 'budget: 50k of 46k (108%) — handoff — source: record', 5],
    [30000, 'budget: 30k of 46k (65%) — ok — source: record', 0],
  ]) {
    const seen = {};
    for (const name of PLUGINS) {
      const budget = budgetWorld(t, name, { tokens, model: 'claude-opus-5-5', window: 200000 });
      seen[name] = budget();
      assert.deepEqual(seen[name], { status, line }, `${name} at ${tokens} tokens`);
      seen[`${name}--final`] = budget('--final');
    }
    assert.deepEqual(seen['dagents--final'], seen['dforge--final'], 'the same final-phase line');
  }
});

// ---------------------------------------------------------------------------
// A11: dagents' spawnFound and the host-blocked hint
// ---------------------------------------------------------------------------

test('A11: dagents spawnFound with neither stdio nor input gives the child an ignored stdin', { skip: POSIX_ONLY }, async () => {
  const { spawnFound } = await import(pathToFileURL(join(plugin('dagents'), 'scripts/lib/core/paths.mjs')).href);
  const probe = ['-c', 'if [ -c /dev/stdin ]; then echo ignored; else echo pipe; fi'];
  const plain = spawnSync('bash', probe, { encoding: 'utf8', env: cleanEnv() });
  assert.equal(plain.stdout.trim(), 'pipe', 'a plain spawnSync gives the child a stdin pipe, so the probe tells the two apart');
  const given = spawnFound('bash', probe, { encoding: 'utf8', env: cleanEnv() });
  assert.equal(given.status, 0, given.stderr);
  assert.equal(given.stdout.trim(), 'ignored', 'no stdio and no input: stdin is ignored');
  const withInput = spawnFound('bash', ['-c', 'cat'], { encoding: 'utf8', input: 'fed', env: cleanEnv() });
  assert.equal(withInput.stdout, 'fed', 'an input is still delivered');
  const withStdio = spawnFound('bash', probe, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], env: cleanEnv() });
  assert.equal(withStdio.stdout.trim(), 'pipe', "a caller's stdio is kept");
});

test('A11: dagents prints the host-blocked hint when a spawn fails with EPERM or EACCES', { skip: POSIX_ONLY, timeout: 60000 }, t => {
  const dir = scratch(t, 'blocked');
  const notExecutable = join(dir, 'not-executable');
  writeFileSync(notExecutable, '#!/bin/sh\nexit 0\n');
  chmodSync(notExecutable, 0o644);
  const runEntry = pathToFileURL(join(plugin('dagents'), 'scripts/lib/core/run.mjs')).href;
  const paths = pathToFileURL(join(plugin('dagents'), 'scripts/lib/core/paths.mjs')).href;
  const probe = body => run(process.execPath, ['--input-type=module', '-e', `
    import { runEntry } from ${JSON.stringify(runEntry)};
    import { spawnFound } from ${JSON.stringify(paths)};
    process.exitCode = runEntry('probe', () => { ${body} }, []);`], { env: cleanEnv() });
  const HINT = 'The host blocked a subprocess or file access.';
  const eacces = probe(`const r = spawnFound(${JSON.stringify(notExecutable)}, []); if (r.error) throw r.error; return 0;`);
  assert.equal(eacces.status, 1, eacces.stderr);
  assert.match(eacces.stderr, /EACCES/, 'the spawn failed with EACCES');
  assert.ok(eacces.stderr.includes(HINT), `EACCES prints the hint: ${eacces.stderr}`);
  const eperm = probe("throw Object.assign(new Error('spawn blocked'), { code: 'EPERM' });");
  assert.equal(eperm.status, 1);
  assert.ok(eperm.stderr.includes(HINT), `EPERM prints the hint: ${eperm.stderr}`);
  const other = probe("throw Object.assign(new Error('gone'), { code: 'ENOENT' });");
  assert.equal(other.status, 1);
  assert.ok(!other.stderr.includes(HINT), 'another error prints no hint');
});

// ---------------------------------------------------------------------------
// A14, A15, A16: the cross-plugin pair check in validate-repository.mjs
// ---------------------------------------------------------------------------

const VALIDATE = join(ROOT, 'scripts/validate-repository.mjs');
const PAIRS_FILE = 'scripts/plugin-pairs.json';

async function renamer() {
  return import(pathToFileURL(join(ROOT, 'scripts/dagents-rename.mjs')).href);
}
function tracked(dir, ...roots) {
  return run('git', ['-C', dir, 'ls-files', '-z', '--', ...roots], { timeout: 60000 }).stdout.split('\0').filter(Boolean);
}
// The dforge script and hook files that have a dagents counterpart, each with
// the dforge text after the rename and the counterpart's text.
async function pairsOf(dir) {
  const { renamePath, renameText } = await renamer();
  return tracked(dir, 'plugins/dforge/scripts', 'plugins/dforge/hooks').flatMap(path => {
    const other = renamePath(path);
    if (other === path || !existsSync(join(dir, other))) return [];
    const renamed = Buffer.from(renameText(readFileSync(join(dir, path), 'utf8')), 'utf8');
    return [{ path, other, renamed, same: renamed.equals(readFileSync(join(dir, other))) }];
  });
}
const listed = dir => JSON.parse(readFileSync(join(dir, PAIRS_FILE), 'utf8'));
const validate = dir => run(process.execPath, [VALIDATE, dir], { timeout: 120000 });

// The committed tree of this checkout, as its own repository.
function cloneOfHead(t) {
  const dir = join(scratch(t, 'pairs'), 'clone');
  // A path with --no-local, not a file:// URL: Git for Windows reads file:///D:/x as /D:/x.
  const r = run('git', ['clone', '-q', '--no-local', '--depth', '1', ROOT, dir], { timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  return dir;
}

test('A14: validate-repository fails, naming the path, when a differing pair is not listed', async t => {
  const dir = cloneOfHead(t);
  const base = validate(dir);
  assert.equal(base.status, 0, `the committed tree validates: ${base.stderr}`);
  const pins = listed(dir);
  const identical = (await pairsOf(dir)).filter(p => p.same && !pins[p.path]);
  for (const prefix of ['plugins/dforge/scripts/', 'plugins/dforge/hooks/']) {
    const pair = identical.find(p => p.path.startsWith(prefix));
    assert.ok(pair, `an identical pair under ${prefix} exists to drift`);
    const original = readFileSync(join(dir, pair.other));
    writeFileSync(join(dir, pair.other), Buffer.concat([original, Buffer.from('\n// drift\n')]));
    const r = validate(dir);
    assert.notEqual(r.status, 0, `${pair.other} drifted: ${r.stdout}`);
    assert.ok(r.stderr.includes(pair.path), `the failure names ${pair.path}: ${r.stderr}`);
    writeFileSync(join(dir, pair.other), original);
    assert.equal(validate(dir).status, 0, 'restored, the tree validates again');
  }
});

test('A15: validate-repository fails when a listed pair changed since its pin, and when it became identical', async t => {
  const dir = cloneOfHead(t);
  const pins = listed(dir);
  const pairs = (await pairsOf(dir)).filter(p => pins[p.path] && !p.same);
  assert.ok(pairs.length > 0, 'the tree lists a differing pair');
  const pair = pairs[0];
  const original = readFileSync(join(dir, pair.other));

  writeFileSync(join(dir, pair.other), Buffer.concat([original, Buffer.from('\n// changed after the pin\n')]));
  const stale = validate(dir);
  assert.notEqual(stale.status, 0, `a listed pair whose content changed fails: ${stale.stdout}`);
  assert.ok(stale.stderr.includes(pair.path), `the failure names ${pair.path}: ${stale.stderr}`);

  writeFileSync(join(dir, pair.other), pair.renamed);
  const same = validate(dir);
  assert.notEqual(same.status, 0, `a listed pair that became identical fails: ${same.stdout}`);
  assert.ok(same.stderr.includes(pair.path), `the failure names ${pair.path}: ${same.stderr}`);

  writeFileSync(join(dir, pair.other), original);
  assert.equal(validate(dir).status, 0, 'restored, the tree validates again');
});

test('A16: validate-repository passes on this tree, and every differing pair is listed with a reason', async () => {
  const r = validate(ROOT);
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  const pins = listed(ROOT);
  const differing = (await pairsOf(ROOT)).filter(p => !p.same);
  assert.ok(differing.length > 0, 'the plugins differ somewhere');
  for (const pair of differing) {
    assert.equal(typeof pins[pair.path]?.reason, 'string', `${pair.path} is listed`);
    assert.ok(pins[pair.path].reason.trim().length > 0, `${pair.path} has a reason`);
  }
  for (const path of Object.keys(pins)) assert.ok(differing.some(p => p.path === path), `${path} is listed and still differs`);
});
