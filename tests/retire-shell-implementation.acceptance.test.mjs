// Acceptance QA for "Retire the shell implementation of auto-run and next-step"
// (docs/dforge/specs/2026-12-06-retire-shell-implementation-design.md): the
// `test` statements, checked through the wrappers, hooks, lib/lock.sh,
// scripts/check-twins.mjs, scripts/ci-scope.mjs, scripts/release.mjs and the
// core harness, in throwaway repositories under a throwaway HOME.
//
// Statements that need the Windows runner or macOS run only there (guarded by
// platform); the whole-suite reruns (A8, A9, A10, A11) run when
// RETIRE_SHELL_ACCEPTANCE=1.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname as pathDirname, join as pathJoin, relative as pathRelative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

// Git Bash reads a path with forward slashes: with backslashes a script cannot find its own directory.
const slash = p => (process.platform === 'win32' ? p.replace(/\\/g, '/') : p);
const join = (...parts) => slash(pathJoin(...parts));
const dirname = p => slash(pathDirname(p));
const relative = (from, to) => slash(pathRelative(from, to));

const HEAVY = process.env.RETIRE_SHELL_ACCEPTANCE === '1' ? false : 'reruns whole suites; set RETIRE_SHELL_ACCEPTANCE=1 to run';
const ROOT = slash(fileURLToPath(new URL('../', import.meta.url))).replace(/\/$/, '');
const BASE = 'ee17f002ea7d5dfd478752b239d63a831f41dfe7';
const PLUGINS = [
  { name: 'dforge', P: 'DFORGE', state: '.dforge', docs: 'docs/dforge', root: join(ROOT, 'plugins/dforge') },
  { name: 'dagents', P: 'DAGENTS', state: '.dagents', docs: 'docs/dagents', root: join(ROOT, 'plugins/dagents') },
];
const NOW = 1796000000;
// Node on Windows starts a program by its Windows path, not by the /usr/bin spelling Git Bash prints.
const BASH = spawnSync('bash', ['-c', process.platform === 'win32' ? 'cygpath -m "$(command -v bash)"' : 'command -v bash'], { encoding: 'utf8' }).stdout.trim();
const CHECKOUT_ONLY = process.platform === 'win32' ? 'win32' : process.platform;

const read = path => readFileSync(join(ROOT, path), 'utf8');
const gitRoot = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', timeout: 60000, maxBuffer: 256 * 1024 * 1024 });
const show = (path, rev = BASE) => { const r = gitRoot('show', `${rev}:${path}`); return r.status === 0 ? r.stdout : null; };
const listTree = (dir, rev = BASE) => gitRoot('ls-tree', '-r', '--name-only', rev, '--', dir).stdout.split('\n').filter(Boolean);
const version = p => JSON.parse(read(`plugins/${p.name}/.claude-plugin/plugin.json`)).version;
// CI's suite shards check out one commit, and a squash merge drops BASE from main's history.
const NO_BASE = gitRoot('cat-file', '-e', `${BASE}^{commit}`).status === 0 ? false : `${BASE.slice(0, 8)} is not in this clone (a shallow checkout)`;
// A12 and A20 judge this change's own diff: once a version has moved past the base commit's, a check a later commit deletes is that commit's.
const RELEASED = !NO_BASE && PLUGINS.some(p => version(p) !== JSON.parse(show(`plugins/${p.name}/.claude-plugin/plugin.json`)).version) && 'the change is released: a plugin version has moved since the base commit';

function cleanEnv(extra = {}) {
  const env = {};
  // The last four are what a Windows program needs to start and to find its temporary directory.
  for (const name of ['PATH', 'LANG', 'LC_ALL', 'TMPDIR', 'TERM', ...(process.platform === 'win32' ? ['SYSTEMROOT', 'PATHEXT', 'TEMP', 'TMP'] : [])]) if (process.env[name] !== undefined) env[name] = process.env[name];
  return { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', ...extra };
}

function scratch(t, prefix = 'rsi-') {
  const dir = slash(realpathSync.native(mkdtempSync(join(tmpdir(), prefix))));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A repository on main with one commit and a HOME of its own.
// A Stop hook of W: `hook <name>` through its registration, else the script.
const run = (w, hook, o) => (hook.startsWith('hook ') ? w.hook(hook.slice(5), o) : w.script(hook, [], o));

function world(t, p, { env = {} } = {}) {
  const dir = scratch(t);
  const home = join(dir, 'home');
  const repo = join(dir, 'repo');
  mkdirSync(home, { recursive: true });
  const w = { p, dir, home, repo, env: cleanEnv({ HOME: home, [`${p.P}_NO_SETTINGS`]: '1', [`${p.P}_NOW`]: String(NOW), ...env }) };
  spawnSync('git', ['init', '-q', '-b', 'main', repo], { env: w.env, timeout: 30000 });
  spawnSync('git', ['commit', '-q', '--allow-empty', '-m', 'init'], { cwd: repo, env: w.env, timeout: 30000 });
  w.runs = join(repo, p.state, 'sdd/auto-run');
  w.beats = join(home, '.claude', p.name, 'sessions', 'cockpit');
  w.spec = `${p.docs}/specs/2026-12-06-widget-design.md`;
  w.script = (name, args = [], o = {}) => spawnSync(BASH, [join(p.root, 'scripts', name), ...args], {
    cwd: o.cwd ?? repo, env: { ...w.env, ...(o.env ?? {}) }, input: o.input ?? '', encoding: 'utf8', timeout: o.timeout ?? 120000, maxBuffer: 64 * 1024 * 1024,
  });
  // A hook registered as `hook <name>`, run as Claude Code runs its command.
  w.hook = (name, o = {}) => spawnSync(BASH, ['-c', Object.values(JSON.parse(readFileSync(join(p.root, 'hooks', 'hooks.json'), 'utf8')).hooks).flat().flatMap(e => e.hooks).map(h => h.command).find(c => c.endsWith(` hook ${name}`))], {
    cwd: o.cwd ?? repo, env: { ...w.env, ...(o.env ?? {}), CLAUDE_PLUGIN_ROOT: p.root }, input: o.input ?? '', encoding: 'utf8', timeout: o.timeout ?? 120000, maxBuffer: 64 * 1024 * 1024,
  });
  w.run = (id, session, extra = {}) => {
    mkdirSync(w.runs, { recursive: true });
    const body = {
      active: true, session, runId: id, rebind: false, stopped: null, startedAt: '2026-12-04T10:00:00Z', spec: w.spec, plan: null, register: null,
      base: 'main', phase: 'execute', regime: 'normal', pending: null, resumePrompt: null, launch: null, failures: 0, compactions: 0, resumes: 0,
      decisions: [], rulings: [], setupDue: false, stalls: 0, stalledAt: null, compactionsSinceTask: 0, progressMark: null, compactionsSinceProgress: 0,
      totals: {}, isolation: 'in-place', branch: null, branchBase: null, carried: null, startCheckout: null, workspace: repo, version: version(p), root: p.root, ...extra,
    };
    writeFileSync(join(w.runs, `${id}.json`), JSON.stringify(body, null, 2));
  };
  w.beat = sid => {
    mkdirSync(w.beats, { recursive: true });
    writeFileSync(join(w.beats, sid.replace(/[^A-Za-z0-9]/g, '-')), `${NOW - 2}\n`);
  };
  return w;
}

// path -> content of every file under DIRS, keyed relative to BASEDIR.
function snapshot(baseDir, ...dirs) {
  const out = new Map();
  const walk = d => {
    let names;
    try { names = readdirSync(d); } catch { return; }
    for (const n of names) {
      if (n === '.git') continue;
      const f = join(d, n);
      let st;
      try { st = statSync(f); } catch { continue; }
      if (st.isDirectory()) walk(f);
      else out.set(relative(baseDir, f), readFileSync(f, 'utf8'));
    }
  };
  for (const d of dirs) walk(d);
  return out;
}

// A PATH without node: each directory holding it stands in as a directory of
// links to its other programs.
function nonodePath(dir) {
  const out = [];
  for (const d of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    if (existsSync(join(d, 'node')) || existsSync(join(d, 'node.exe'))) {
      const m = join(dir, 'nonode', d.replace(/[^A-Za-z0-9]/g, '_'));
      mkdirSync(m, { recursive: true });
      for (const n of readdirSync(d)) {
        if (n === 'node' || n === 'node.exe') continue;
        try { symlinkSync(join(d, n), join(m, n)); } catch { /* a duplicate */ }
      }
      out.push(m);
    } else out.push(d);
  }
  return out.join(delimiter);
}

const stdinFor = (sid, cwd) => JSON.stringify({ session_id: sid, cwd, transcript_path: '' });

// ------------------------------------------------------------------------ A1

test('A1: the wrappers hold only the wrapper, with no shell implementation', () => {
  for (const p of PLUGINS) {
    for (const name of ['auto-run', 'next-step']) {
      const path = `plugins/${p.name}/scripts/${name}`;
      const code = read(path).split('\n').filter(l => l.trim() !== '' && !/^\s*#/.test(l));
      const text = code.join('\n');
      assert.ok(code.length <= 35, `${path}: ${code.length} code lines`);
      assert.match(code.at(-1), new RegExp(`^exec node "\\$_w_entry" ${name} "\\$@"$`), `${path}: last line is the exec of node`);
      assert.match(text, /command -v node/, `${path}: checks for node`);
      assert.match(text, /node is required but not on PATH/, `${path}: names the missing node`);
      assert.match(text, /DFORGE_ROOT_SPELLED|DAGENTS_ROOT_SPELLED/, `${path}: MSYS spelling`);
      assert.match(text, /_PATHCONV_WAS/, `${path}: path conversion`);
      assert.match(text, /_WRAPPER_PID=\$\$/, `${path}: wrapper pid`);
      assert.doesNotMatch(text, /\bjq\b|\bawk\b|\bsed\b|auto-run\.sh|^\s*[a-z_]+\(\)\s*\{|\bsource\b/m, `${path}: no shell implementation`);
      assert.doesNotMatch(text, /\bcase\b[^\n]*\bin\b[^\n]*\n[^\n]*(start|status|resume)\)/, `${path}: no subcommand case list`);
      const sourced = [...text.matchAll(/^\s*\.\s+(\S+)/gm)].map(m => m[1]);
      assert.deepEqual(sourced.filter(s => !/native-path\.sh/.test(s)), [], `${path}: sources only the path helper`);
    }
  }
});

test('A1: every auto-run subcommand and next-step mode starts node on the entry', t => {
  for (const p of PLUGINS) {
    const w = world(t, p);
    const log = join(w.dir, 'node.log');
    const shim = join(w.dir, 'shim');
    mkdirSync(shim);
    const real = slash(process.execPath);
    writeFileSync(join(shim, 'node'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`);
    chmodSync(join(shim, 'node'), 0o755);
    w.env.PATH = `${shim}${delimiter}${w.env.PATH}`;
    const usage = w.script('auto-run', []).stderr;
    const subs = new Set();
    for (const line of usage.split('\n')) {
      const m = /^(?:usage:|\s+) *auto-run (?:\[--session ID\] )?(.*)$/.exec(line);
      if (!m) continue;
      for (const part of m[1].split(' | ')) { const word = /^([a-z][a-z-]*)/.exec(part.trim()); if (word) subs.add(word[1]); }
    }
    for (const must of ['start', 'resume', 'list', 'status', 'pending', 'stop', 'cd-prefix', 'decision', 'ruling', 'counters']) assert.ok(subs.has(must), `${p.name}: usage names ${must}: ${[...subs]}`);
    const calls = [...subs].map(sub => ['auto-run', [sub]]);
    calls.push(['next-step', ['--print', '--adhoc', '--phase', 'build', '--next', 'x']], ['next-step', ['--project', '--print']], ['next-step', ['--target', '--project']],
      ['next-step', ['--print', '--handoff', 'nope.md']], ['next-step', ['--print', 'nope.md']], ['next-step', ['--print', '--draft', 'nope.md', '--next', 'x']], ['next-step', []]);
    for (const [name, args] of calls) {
      writeFileSync(log, '');
      w.script(name, args, { env: { CLAUDE_CODE_SESSION_ID: 's-a1', [`${p.P}_ROOT_SPELLED`]: '' } });
      const entries = readFileSync(log, 'utf8').split('\n').filter(l => /entry\.mjs/.test(l));
      assert.ok(entries.some(l => l.endsWith(`entry.mjs ${name} ${args.join(' ')}`.trim()) || l.includes(`entry.mjs ${name}`)), `${p.name} ${name} ${args.join(' ')}: node ran entry.mjs`);
    }
  }
});

// ------------------------------------------------------------------------ A2

function transcript(w, calls) {
  const out = [];
  for (const [name, args, env] of calls) {
    const r = w.script(name, args, { env });
    const norm = s => s.split(w.dir).join('<TMP>');
    out.push({ call: `${name} ${args.join(' ')}`, status: r.status, stdout: norm(r.stdout), stderr: norm(r.stderr) });
  }
  return out;
}

test('A2: DFORGE_IMPL=sh / DAGENTS_IMPL=sh changes nothing in auto-run and next-step', t => {
  for (const p of PLUGINS) {
    const results = [];
    for (const impl of [undefined, 'sh']) {
      const w = world(t, p, { env: impl ? { [`${p.P}_IMPL`]: impl } : {} });
      w.run('r-one', 's-one', { phase: 'plan' });
      w.beat('s-one');
      mkdirSync(join(w.repo, p.docs, 'specs'), { recursive: true });
      writeFileSync(join(w.repo, w.spec), '# Spec\n');
      const sid = { CLAUDE_CODE_SESSION_ID: 's-one' };
      const calls = [
        ['auto-run', ['--session', 's-one', 'status']], ['auto-run', ['--session', 's-one', 'bound']], ['auto-run', ['list']],
        ['auto-run', ['--session', 's-one', 'phase', 'execute']], ['auto-run', ['--session', 's-one', 'ruling', 'add', 'a ruling']],
        ['auto-run', ['--session', 's-one', 'counters']], ['auto-run', ['--session', 's-one', 'pending']], ['auto-run', ['--session', 's-one', 'log']],
        ['auto-run', ['--session', 's-one', 'total', 'holds']], ['auto-run', ['--session', 's-one', 'stop', '--reason', 'done']],
        ['auto-run', ['bogus']], ['auto-run', []], ['auto-run', ['--session']],
        ['next-step', ['--print', '--adhoc', '--phase', 'build', '--next', 'do the thing'], sid], ['next-step', ['--print', '--project'], sid],
        ['next-step', ['--target', '--project'], sid], ['next-step', ['--print', 'missing-plan.md']], ['next-step', []],
      ];
      const t1 = transcript(w, calls);
      const files = [...snapshot(w.dir, w.repo, w.home)].map(([k, v]) => [k.split(w.dir).join('<TMP>'), v.split(w.dir).join('<TMP>')]);
      results.push({ t1, files: Object.fromEntries(files) });
    }
    assert.deepEqual(results[1].t1, results[0].t1, `${p.name}: the transcripts of the two runs are equal`);
    assert.deepEqual(results[1].files, results[0].files, `${p.name}: the files the two runs leave are equal`);
    for (const r of results) {
      for (const c of r.t1) assert.doesNotMatch(c.stdout + c.stderr, /_IMPL/, `${p.name} ${c.call}: names no switch`);
    }
  }
});

test('A2: only session start names the variable, in one notice line', t => {
  for (const p of PLUGINS) {
    const w = world(t, p);
    const start = impl => w.script('session-start.sh', [], { input: stdinFor('s-notice', w.repo), env: impl ? { [`${p.P}_IMPL`]: impl } : {} });
    const without = start(undefined);
    assert.equal(without.status, 0);
    assert.doesNotMatch(without.stdout + without.stderr, /_IMPL/, `${p.name}: unset, nothing names the variable`);
    const withIt = start('sh');
    assert.equal(withIt.status, 0);
    const context = JSON.parse(withIt.stdout).hookSpecificOutput.additionalContext;
    const named = context.split('\n').filter(l => /_IMPL/.test(l));
    assert.deepEqual(named, [`${p.name}: ${p.P}_IMPL is no longer read; auto-run and next-step run on node`]);
    assert.doesNotMatch(withIt.stderr, /_IMPL/);
    // The Stop hooks and the other entry points stay silent about it.
    for (const hook of ['hook stop', 'ui-turn-end.sh']) {
      const r = run(w, hook, { input: stdinFor('s-notice', w.repo), env: { [`${p.P}_IMPL`]: 'sh' } });
      assert.doesNotMatch(r.stdout + r.stderr, /_IMPL/, `${p.name} ${hook}`);
    }
  }
});

// ------------------------------------------------------------------------ A3

test('A3: without node, or with node below 22, the entry points and hooks stop quietly', t => {
  for (const p of PLUGINS) {
    const w = world(t, p);
    const nonode = nonodePath(w.dir);
    for (const impl of [undefined, 'sh']) {
      const extra = impl ? { [`${p.P}_IMPL`]: impl } : {};
      const env = { PATH: nonode, ...extra };
      assert.equal(spawnSync(BASH, ['-c', 'command -v node'], { env: { ...w.env, ...env }, encoding: 'utf8' }).status, 1, 'the PATH has no node');
      const ar = w.script('auto-run', ['status'], { env });
      assert.equal(ar.status, 2, `${p.name} auto-run IMPL=${impl}`);
      assert.equal(ar.stderr, 'auto-run: node is required but not on PATH\n');
      assert.equal(ar.stdout, '');
      const ns = w.script('next-step', ['--print', '--project'], { env });
      assert.equal(ns.status, 2, `${p.name} next-step IMPL=${impl}`);
      assert.equal(ns.stderr, 'next-step: node is required but not on PATH\n');
      assert.equal(ns.stdout, 'next-step: node is required but not on PATH\n', 'next-step names it on both streams');
      for (const hook of ['hook stop', 'ui-turn-end.sh']) {
        const r = run(w, hook, { input: stdinFor('s-nn', w.repo), env });
        assert.equal(r.status, 0, `${p.name} ${hook} IMPL=${impl}`);
        assert.equal(r.stdout + r.stderr, '', `${p.name} ${hook} prints nothing`);
      }
    }
    const ss = w.script('session-start.sh', [], { input: stdinFor('s-nn', w.repo), env: { PATH: nonode } });
    assert.equal(ss.status, 0);
    assert.match(JSON.parse(ss.stdout).hookSpecificOutput.additionalContext, new RegExp(`${p.name}: auto-run and next-step need node 22 or newer on PATH`));
  }
});

test('A3: a node below 22 behaves the same with the version named', t => {
  for (const p of PLUGINS) {
    const w = world(t, p);
    for (const impl of [undefined, 'sh']) {
      const extra = { [`${p.P}_NODE_VERSION_FOR_TEST`]: '20.11.0', ...(impl ? { [`${p.P}_IMPL`]: impl } : {}) };
      const ar = w.script('auto-run', ['status'], { env: extra });
      assert.equal(ar.status, 2);
      assert.equal(ar.stderr, 'auto-run: node 22 or newer is required (found 20.11.0)\n');
      const ns = w.script('next-step', ['--print', '--project'], { env: extra });
      assert.equal(ns.status, 2);
      assert.equal(ns.stderr, 'next-step: node 22 or newer is required (found 20.11.0)\n');
      assert.equal(ns.stdout, 'next-step: node 22 or newer is required (found 20.11.0)\n');
      const ss = w.script('session-start.sh', [], { input: stdinFor('s-old', w.repo), env: extra });
      assert.match(JSON.parse(ss.stdout).hookSpecificOutput.additionalContext, new RegExp(`${p.name}: auto-run and next-step need node 22 or newer on PATH \\(found 20\\.11\\.0\\)`));
      for (const hook of ['hook stop', 'ui-turn-end.sh']) {
        const r = run(w, hook, { input: stdinFor('s-old', w.repo), env: extra });
        assert.equal(r.status, 0, `${p.name} ${hook}`);
        assert.equal(r.stdout + r.stderr, '', `${p.name} ${hook} prints nothing`);
      }
    }
  }
});

// ------------------------------------------------------------------------ A4

test('A4: auto-run with no, an unknown or an incomplete subcommand prints the usage and leaves no file', t => {
  for (const p of PLUGINS) {
    const w = world(t, p);
    const usage = w.script('auto-run', []).stderr;
    assert.match(usage, /^usage: auto-run /, 'the usage text starts the stderr');
    assert.match(usage, /start --spec/);
    for (const args of [[], ['bogus'], ['--session'], ['--session', 's-x', 'bogus']]) {
      const before = snapshot(w.dir, w.repo, w.home);
      const r = w.script('auto-run', args);
      assert.equal(r.status, 2, `${p.name} auto-run ${args.join(' ')}`);
      assert.equal(r.stdout, '', 'nothing on stdout');
      assert.equal(r.stderr.split('\n')[0], usage.split('\n')[0]);
      assert.ok(r.stderr.startsWith('usage: auto-run '), 'the usage text is on stderr');
      assert.deepEqual(snapshot(w.dir, w.repo, w.home), before, `${p.name} auto-run ${args.join(' ')}: no file written`);
    }
  }
});

// ------------------------------------------------------------------------ A5

function lockWorld(t, p, { flockProgram } = {}) {
  const dir = scratch(t);
  const base = join(dir, 'state', 'run.json');
  mkdirSync(dirname(base), { recursive: true });
  const stub = join(dir, 'stub-flock');
  writeFileSync(stub, `#!/bin/sh\nprintf 'ran\\n' >> '${join(dir, 'flock.calls')}'\nexec ${flockProgram ?? 'flock'} "$@"\n`);
  chmodSync(stub, 0o755);
  const run = (env = {}) => spawnSync(BASH, ['-c', `. '${join(p.root, 'scripts/lib/lock.sh')}'; dr_locked '${base}' sh -c 'ls -A "$(dirname '"'${base}'"')" > '"'${join(dir, 'listing')}'"'; exit 7'`], {
    env: cleanEnv({ HOME: dir, ...env }), encoding: 'utf8', timeout: 60000,
  });
  const listing = () => readFileSync(join(dir, 'listing'), 'utf8').split('\n').filter(Boolean);
  return { dir, base, stub, run, listing, calls: () => (existsSync(join(dir, 'flock.calls')) ? readFileSync(join(dir, 'flock.calls'), 'utf8') : '') };
}
const bashOstype = () => spawnSync(BASH, ['-c', 'printf %s "$OSTYPE"'], { encoding: 'utf8' }).stdout;
const flockOnPath = () => spawnSync(BASH, ['-c', 'command -v flock'], { encoding: 'utf8' }).status === 0;

test('A5: on Linux and macOS dr_locked takes flock exactly when it did before', { skip: /^(msys|cygwin)/.test(bashOstype()) }, t => {
  for (const p of PLUGINS) {
    const flockPath = spawnSync(BASH, ['-c', 'command -v flock'], { encoding: 'utf8' }).stdout.trim();
    if (!flockPath) continue;
    // flock is runnable: the lock directory is taken, then flock on BASE.lock inside it.
    let l = lockWorld(t, p);
    let r = l.run();
    assert.equal(r.status, 7, `${p.name}: the command's status comes back`);
    assert.deepEqual(l.listing().sort(), ['run.json.lock', 'run.json.lockd'], `${p.name}: BASE.lockd with BASE.lock inside it`);
    assert.equal(existsSync(`${l.base}.lockd`), false, 'released after the command');
    // A stand-in named by the override is the program run, and its lock is the file.
    l = lockWorld(t, p, { flockProgram: flockPath });
    r = l.run({ [`${p.P}_FLOCK`]: l.stub });
    assert.equal(r.status, 7);
    assert.equal(l.calls(), 'ran\n', `${p.name}: the named program ran once`);
    assert.deepEqual(l.listing().sort(), ['run.json.lock', 'run.json.lockd']);
    assert.equal(existsSync(`${l.base}.lockd`), false, 'released after the command');
    // A name that is no program: the lock directory is taken, no BASE.lock.
    l = lockWorld(t, p);
    r = l.run({ [`${p.P}_FLOCK`]: join(l.dir, 'no-such-flock') });
    assert.equal(r.status, 7);
    assert.deepEqual(l.listing().sort(), ['run.json.lockd'], `${p.name}: BASE.lockd only`);
    assert.equal(existsSync(`${l.base}.lock`), false);
    assert.equal(existsSync(`${l.base}.lockd`), false, 'released after the command');
  }
});

test('A5: under MSYS and Cygwin dr_locked takes BASE.lockd and creates no BASE.lock', { skip: !/^(msys|cygwin)/.test(bashOstype()) && 'needs the Windows runner (Git Bash)' }, t => {
  for (const p of PLUGINS) {
    for (const named of [false, true]) {
      const l = lockWorld(t, p, { flockProgram: 'true' });
      writeFileSync(l.stub, `#!/bin/sh\nprintf 'ran\\n' >> '${join(l.dir, 'flock.calls')}'\nexit 0\n`);
      chmodSync(l.stub, 0o755);
      if (!named) copyFileSync(l.stub, join(l.dir, 'flock'));
      const r = l.run(named ? { [`${p.P}_FLOCK`]: l.stub } : { PATH: `${l.dir}${delimiter}${process.env.PATH}` });
      assert.equal(r.status, 7);
      assert.equal(l.calls(), '', `${p.name}: the stand-in is never run`);
      assert.deepEqual(l.listing().sort(), ['run.json.lockd'], `${p.name}: BASE.lockd only`);
      assert.equal(existsSync(`${l.base}.lock`), false, 'no BASE.lock');
    }
  }
});

// ------------------------------------------------------------------------ A6

test('A6: a shell dr_locked holder and a Node auto-run writer of one run file never overlap', { skip: process.platform !== 'win32' && 'needs the Windows runner' }, async t => {
  for (const p of PLUGINS) {
    const w = world(t, p);
    w.run('r-lock', 's-lock');
    w.beat('s-lock');
    const bin = join(w.dir, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'flock'), '#!/bin/sh\nexit 0\n');
    chmodSync(join(bin, 'flock'), 0o755);
    const file = join(w.runs, 'r-lock.json');
    const held = join(w.dir, 'held');
    const holder = `. '${join(p.root, 'scripts/lib/lock.sh')}'; dr_locked '${file}' sh -c ": > '${held}'; sleep 3; rm -f '${held}'"`;
    const { spawn } = await import('node:child_process');
    const child = spawn(BASH, ['-c', holder], { env: { ...w.env, PATH: `${bin}${delimiter}${w.env.PATH}` }, stdio: 'ignore' });
    const start = Date.now();
    while (!existsSync(held) && Date.now() - start < 20000) await new Promise(r => setTimeout(r, 50));
    assert.ok(existsSync(held), 'the holder holds the lock');
    const r = w.script('auto-run', ['--session', 's-lock', 'total', 'holds'], { env: { PATH: `${bin}${delimiter}${w.env.PATH}`, DR_LOCK_TENTHS: '100' } });
    assert.equal(existsSync(held), false, `${p.name}: the writer finished only after the holder released (status ${r.status}, ${r.stderr})`);
    await new Promise(res => child.on('close', res));
  }
});

// ------------------------------------------------------------------------ A7

function definedFunctions(text) {
  return [...text.matchAll(/^[ \t]*([A-Za-z_][\w-]*)[ \t]*\(\)[ \t]*\{/gm)].map(m => m[1]);
}
function shellFilesAt(rev, p) {
  const files = listTree(`plugins/${p.name}/scripts`, rev).filter(f => !f.endsWith('.mjs') && !f.endsWith('.json') && !f.endsWith('.awk') && !f.includes('/lib/core/'));
  return files;
}
const callPattern = name => new RegExp(`(^|[\\s;&|({!\`]|\\$\\()${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[\\s;&|)}"'\`]|$)`);
const codeLines = text => text.split('\n').filter(l => !/^\s*#/.test(l));

test('A7: every function deleted from lib/*.sh had no remaining caller', { skip: NO_BASE }, () => {
  for (const p of PLUGINS) {
    const libs = listTree(`plugins/${p.name}/scripts/lib`).filter(f => f.endsWith('.sh'));
    const atHead = new Map(listTree(`plugins/${p.name}/scripts/lib`, 'HEAD').filter(f => f.endsWith('.sh')).map(f => [f, definedFunctions(read(f))]));
    const stillDefined = new Set([...atHead.values()].flat());
    const deleted = [];
    for (const lib of libs) {
      const before = definedFunctions(show(lib));
      for (const fn of before) if (!stillDefined.has(fn)) deleted.push({ lib, fn });
    }
    assert.ok(deleted.length > 0, `${p.name}: something was deleted from the libraries`);
    const callers = [...shellFilesAt('HEAD', p).map(f => f), ...listTree('tests', 'HEAD').filter(f => /\.(sh|mjs)$/.test(f) && !f.includes('/fixtures/recorded/'))]
      .filter(f => f.startsWith('tests/') || f.startsWith(`plugins/${p.name}/`));
    const sources = new Map(callers.map(f => [f, codeLines(read(f)).join('\n')]));
    const offenders = [];
    for (const { lib, fn } of deleted) {
      const re = callPattern(fn);
      for (const [file, text] of sources) {
        if (file.endsWith('.mjs')) {
          // A twin case names the shell function it was recorded from: the case replays its recording and is no caller, provided the recording exists.
          const named = text.split('\n').filter(l => callPattern(fn).test(l) && !/covered\.add|^\s*[\w ]+`?(\.split\(.*)?$/.test(l));
          if (!/twins\(/.test(text) || named.length === 0) continue;
          const recorded = listTree(`tests/${file.split('/')[1]}/core/fixtures/recorded`, 'HEAD').filter(f => f.endsWith('.json')).some(f => Object.keys(JSON.parse(read(f))).some(id => id.startsWith(`${fn}:`) || id.startsWith(`${fn} `)));
          if (!recorded) offenders.push(`${fn} (deleted from ${lib}) is called in ${file} and has no recording`);
        } else if (re.test(text)) offenders.push(`${fn} (deleted from ${lib}) is called in ${file}`);
      }
    }
    assert.deepEqual(offenders, [], `${p.name}: a deleted function still has a caller`);
  }
});

test('A7: no remaining script, hook or test sources a file that no longer exists', () => {
  const offenders = [];
  let scanned = 0;
  for (const p of PLUGINS) {
    const exists = new Set(listTree(`plugins/${p.name}/scripts`, 'HEAD'));
    const files = [...shellFilesAt('HEAD', p), ...listTree('tests', 'HEAD').filter(f => f.endsWith('.sh') && f.startsWith(`tests/${p.name}/`))];
    for (const f of files) {
      const text = codeLines(read(f)).join('\n');
      for (const m of text.matchAll(/(?:^|[\s;&|(])(?:\.|source)\s+["']?[^\s"']*\/lib\/([\w.-]+\.sh)/gm)) {
        scanned++;
        if (!exists.has(`plugins/${p.name}/scripts/lib/${m[1]}`)) offenders.push(`${f} sources lib/${m[1]}`);
      }
    }
  }
  assert.ok(scanned > 100, `the scan saw ${scanned} sourcing lines`);
  assert.deepEqual([...new Set(offenders)], []);
});

// ------------------------------------------------------------------------ A8

test('A8: every core twin file has a recording for each platform, keyed by case', () => {
  for (const p of PLUGINS) {
    const recorded = listTree(`tests/${p.name}/core/fixtures/recorded`, 'HEAD').filter(f => f.endsWith('.json'));
    const byFile = new Map();
    for (const f of recorded) {
      const m = /([\w-]+)\.(linux|darwin|win32)\.json$/.exec(f);
      assert.ok(m, `${f}: named <file>.<platform>.json`);
      if (!byFile.has(m[1])) byFile.set(m[1], new Map());
      byFile.get(m[1]).set(m[2], Object.keys(JSON.parse(read(f))));
    }
    assert.ok(byFile.size >= 7, `${p.name}: recordings of the twin files`);
    for (const [file, platforms] of byFile) {
      assert.deepEqual([...platforms.keys()].sort(), ['darwin', 'linux', 'win32'], `${p.name} ${file}: all three platforms recorded`);
      const [linux, darwin, win32] = ['linux', 'darwin', 'win32'].map(k => platforms.get(k));
      assert.ok(linux.length > 0, `${p.name} ${file}: cases recorded`);
      assert.deepEqual([...darwin].sort(), [...linux].sort(), `${p.name} ${file}: macOS records the cases Linux does`);
      const fns = ids => new Set(ids.map(id => id.split(/[: ]/, 1)[0]));
      assert.deepEqual([...fns(win32)].sort(), [...fns(linux)].sort(), `${p.name} ${file}: Windows records a case of every function`);
      assert.ok(win32.length >= linux.length, `${p.name} ${file}: Windows records at least as many cases`);
    }
  }
});

test('A8: no recording holds a per-run temporary root, a home or a clock value', () => {
  for (const p of PLUGINS) {
    for (const f of listTree(`tests/${p.name}/core/fixtures/recorded`, 'HEAD').filter(f => f.endsWith('.json'))) {
      const text = read(f);
      assert.doesNotMatch(text, /\/tmp\/|\/var\/folders\/|\/var\/tmp|Temp\\\\|\/root\/|\/home\/|\/Users\//, `${f}: no machine path`);
    }
  }
});

test('A8: outside the live files no core test file starts bash for a twin case', () => {
  const offenders = [];
  const exempt = [];
  for (const p of PLUGINS) {
    const live = new Set(['lock-interop.test.mjs', 'lock-name.test.mjs', 'harness.test.mjs']);
    for (const f of listTree(`tests/${p.name}/core`, 'HEAD').filter(f => f.endsWith('.test.mjs'))) {
      if (live.has(basename(f))) continue;
      const text = codeLines(read(f)).join('\n');
      // A bash that runs a tier-2 or twin script, or sources a library, beside a module: a twin case started live on every platform.
      for (const m of text.matchAll(/(?:spawnSync|execFileSync|spawn)\(\s*['"`]bash['"`]\s*,\s*(\[[^\n]*)/g)) {
        if (!/scripts\/in-flight|SCRIPTS\}(context-size|in-flight)|scripts\/(register|roadmap|workspace|task-step|context-size)/.test(m[1])) continue;
        // Register row 6: a tier-2 script run as a program beside its module is not a twin case of a sourced shell function, and stays live.
        const live = (basename(f) === 'inflight-preflight.test.mjs' && m[1].startsWith('[`${plugin}/scripts/in-flight`'))
          || (basename(f) === 'context.test.mjs' && m[1].startsWith('[`${SCRIPTS}context-size`'));
        (live ? exempt : offenders).push(`${f}: ${m[0].slice(0, 110)}`);
      }
      if (/\bshellCall\(|\brunBatch\(/.test(text) && !/twins\(/.test(text)) offenders.push(`${f}: shellCall/runBatch with no recording`);
    }
  }
  assert.deepEqual(offenders, [], 'a core file starts bash for a twin case on every platform');
  assert.equal(exempt.length, 4, `register row 6 keeps one live script comparison in inflight-preflight and one in context, per plugin: ${exempt.join('; ')}`);
});

test('A8: a missing recording fails naming the case', { skip: HEAVY }, t => {
  for (const p of PLUGINS) {
    const dir = scratch(t);
    const copy = join(dir, 'repo');
    mkdirSync(copy);
    for (const top of ['plugins', 'tests', 'scripts']) assert.equal(spawnSync('cp', ['-a', join(ROOT, top), copy], { timeout: 120000 }).status, 0);
    writeFileSync(join(copy, 'package.json'), existsSync(join(ROOT, 'package.json')) ? read('package.json') : '{}');
    const rec = join(copy, `tests/${p.name}/core/fixtures/recorded/git.linux.json`);
    const data = JSON.parse(readFileSync(rec, 'utf8'));
    const [dropped] = Object.keys(data);
    delete data[dropped];
    writeFileSync(rec, JSON.stringify(data, null, 2));
    // On Linux the missing entry fails as it does where only the recording is replayed.
    const r = spawnSync(process.execPath, ['--test', `tests/${p.name}/core/git.test.mjs`], { cwd: copy, env: cleanEnv({ HOME: dir }), encoding: 'utf8', timeout: 240000 });
    assert.notEqual(r.status, 0, 'the file fails');
    assert.ok((r.stdout + r.stderr).includes(dropped), `the failure names ${dropped}`);
  }
});

// ------------------------------------------------------------------------ A9

const sameEnv = () => JSON.stringify(Object.entries(process.env).sort());

test('A9: an in-process call and a spawned call give the same transcript, and the call restores the process', async t => {
  for (const p of PLUGINS) {
    const H = await import(pathToFileURL(join(ROOT, `tests/${p.name}/core/core-harness.mjs`)).href);
    const w = world(t, p);
    w.run('r-nine', 's-nine', { phase: 'plan' });
    w.beat('s-nine');
    const env = { ...w.env, CLAUDE_CODE_SESSION_ID: 's-nine' };
    const calls = [
      ['auto-run', ['--session', 's-nine', 'status']], ['auto-run', ['--session', 's-nine', 'bound']], ['auto-run', ['list']], ['auto-run', ['bogus']], ['auto-run', []],
      ['auto-run', ['--session', 's-nine', 'ruling', 'add', 'one']], ['auto-run', ['--session', 's-nine', 'counters']], ['next-step', ['--print', '--project']],
      ['next-step', ['--target', '--project']], ['next-step', ['--print', 'missing.md']],
    ];
    const norm = r => ({ ...r, stdout: r.stdout.split(w.dir).join('<TMP>'), stderr: r.stderr.split(w.dir).join('<TMP>') });
    const transcripts = {};
    for (const mode of ['inproc', 'spawned']) {
      transcripts[mode] = [];
      for (const [name, argv] of calls) {
        const before = { env: sameEnv(), cwd: process.cwd(), exitCode: process.exitCode, out: process.stdout.write, err: process.stderr.write };
        if (mode === 'spawned') process.env.DR_RUN_SPAWNED = '1';
        let r;
        try { r = await H.runMain(p.name, name, argv, { cwd: w.repo, env }); } finally { delete process.env.DR_RUN_SPAWNED; }
        const after = { env: sameEnv(), cwd: process.cwd(), exitCode: process.exitCode, out: process.stdout.write, err: process.stderr.write };
        assert.deepEqual(after, before, `${p.name} ${mode} ${name} ${argv.join(' ')}: the process is as it was`);
        transcripts[mode].push({ argv: [name, ...argv], ...norm(r) });
      }
    }
    assert.deepEqual(transcripts.inproc, transcripts.spawned, `${p.name}: the two back ends give one transcript`);
    assert.ok(transcripts.inproc.some(c => c.status === 2 && c.stderr.startsWith('usage: auto-run')), 'the transcript has a usage call');
  }
});

test('A9: a value a module assigns to process.env reads back as a string; a throwing module gives status 1 and the line', async t => {
  for (const p of PLUGINS) {
    const H = await import(pathToFileURL(join(ROOT, `tests/${p.name}/core/core-harness.mjs`)).href);
    const w = world(t, p);
    const mods = join(w.dir, 'mods');
    mkdirSync(mods);
    writeFileSync(join(mods, 'auto-run.mjs'), "export function main() { process.env.QA_X = 1; process.stdout.write(`${typeof process.env.QA_X} ${process.env.QA_X}\\n`); return 0; }\n");
    writeFileSync(join(mods, 'next-step.mjs'), "export function main() { throw new Error('boom'); }\n");
    for (const spawned of [false, true]) {
      if (spawned) process.env.DR_RUN_SPAWNED = '1';
      try {
        const env = { ...w.env, [`${p.P}_CORE_DIR_FOR_TEST`]: mods };
        const a = await H.runMain(p.name, 'auto-run', ['status'], { cwd: w.repo, env });
        assert.deepEqual({ stdout: a.stdout, status: a.status }, { stdout: 'string 1\n', status: 0 }, `${p.name} spawned=${spawned}`);
        assert.equal(process.env.QA_X, undefined, 'the assignment does not leak out of the call');
        const n = await H.runMain(p.name, 'next-step', ['--print', '--project'], { cwd: w.repo, env });
        assert.equal(n.status, 1);
        assert.equal(n.stderr, `next-step ${version(p)}: internal error: boom\n`);
        assert.equal(n.stdout, `next-step ${version(p)}: internal error: boom\n`);
      } finally { delete process.env.DR_RUN_SPAWNED; }
    }
  }
});

test('A9: each converted file passes in both back ends', { skip: HEAVY }, () => {
  for (const p of PLUGINS.filter(q => !process.env.RETIRE_SHELL_ONLY || q.name === process.env.RETIRE_SHELL_ONLY)) {
    const shards = read('scripts/test-shards.mjs');
    const files = listTree(`tests/${p.name}`, 'HEAD').filter(f => /^tests\/\w+\/[^/]+\.test\.mjs$/.test(f) && shards.includes(basename(f).replace(/\.test\.mjs$/, '')));
    assert.ok(files.length >= 5, `${p.name}: converted files listed in the shards`);
    for (const file of files) {
      for (const spawned of [false, true]) {
        const env = cleanEnv({ HOME: tmpdir(), ...(spawned ? { DR_RUN_SPAWNED: '1' } : {}) });
        const r = spawnSync(process.execPath, ['--test', file], { cwd: ROOT, env, encoding: 'utf8', timeout: 290000 });
        assert.equal(r.status, 0, `${file} spawned=${spawned}: ${(r.stdout + r.stderr).slice(-600)}`);
      }
    }
  }
});

// ------------------------------------------------------------------------ A12 / A20

const CHECK = /^\s*(?:check|has|hasnt|ok|pass|lacks|check_[a-z]+)\s+(["'])((?:(?!\1)[^$`\\\n])+)\1/gm;
function checkNames(src) {
  const lines = src.split('\n');
  const out = [];
  lines.forEach((line, i) => {
    CHECK.lastIndex = 0;
    const m = CHECK.exec(line);
    if (m) out.push({ name: m[2], context: lines.slice(Math.max(0, i - 6), i + 1).join('\n') });
  });
  return out;
}
function deletedFunctions() {
  const out = new Set();
  for (const p of PLUGINS) {
    const at = rev => new Set(listTree(`plugins/${p.name}/scripts/lib`, rev).filter(f => f.endsWith('.sh')).flatMap(f => definedFunctions(rev === 'HEAD' ? read(f) : show(f))));
    const head = at('HEAD');
    for (const fn of at(BASE)) if (!head.has(fn)) out.add(fn);
  }
  return out;
}
// A check that exercises code the change retires: a deleted function (directly or through a helper of its own file), the switch, or the text of the shell body.
function retiredHelpers(src, deleted) {
  const helpers = new Set();
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    const m = /^([A-Za-z_][\w-]*)\(\)\s*\{/.exec(line);
    if (!m) return;
    const body = lines.slice(i, i + 8).join('\n');
    if ([...deleted].some(fn => callPattern(fn).test(body)) || /_IMPL|IMPL=sh/.test(body)) helpers.add(m[1]);
  });
  return helpers;
}
function retiredSubject(context, deleted, helpers = new Set()) {
  if (/_IMPL|IMPL=sh|impl-sh/.test(context)) return 'the switch';
  if ([...deleted].some(fn => callPattern(fn).test(context))) return 'a deleted function';
  if ([...helpers].some(h => callPattern(h).test(context))) return 'a helper of a deleted function';
  if (/grep[^\n]*(\$S\b|\$\{?S\}?\/(next-step|auto-run)|scripts\/(next-step|auto-run))/.test(context)) return 'the text of the retired shell body';
  return null;
}
const headText = (() => { let cache; return () => (cache ??= spawnSync('git', ['grep', '-h', '', '--', 'tests'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 29 }).stdout); })();
const present = name => headText().includes(name) || headText().includes(name.replace(/'/g, "\\'"));

test('A12: no check of a staying suite is deleted unless it exercises retired code', { skip: NO_BASE || RELEASED }, () => {
  const deleted = deletedFunctions();
  const changed = gitRoot('diff', '--name-only', '--diff-filter=M', BASE, 'HEAD', '--', 'tests').stdout.split('\n').filter(f => /^tests\/(dforge|dagents)\/[^/]+\.test\.sh$/.test(f));
  assert.ok(changed.length > 5);
  const offenders = [];
  for (const f of changed) {
    const now = read(f);
    const helpers = retiredHelpers(show(f), deleted);
    for (const { name, context } of checkNames(show(f))) {
      if (now.includes(name) || retiredSubject(context, deleted, helpers)) continue;
      offenders.push(`${f}: "${name}"`);
    }
  }
  assert.deepEqual(offenders, [], 'checks removed from a suite that stays, which exercise no deleted function or switch (the plan may list them by name)');
});

test('A12: a converted suite keeps every check name of its shell original unless it exercised retired code', { skip: NO_BASE || RELEASED }, () => {
  const deleted = deletedFunctions();
  const gone = gitRoot('diff', '--name-only', '--diff-filter=D', BASE, 'HEAD', '--', 'tests').stdout.split('\n').filter(f => /^tests\/(dforge|dagents)\/[^/]+\.test\.sh$/.test(f) && !/node-port/.test(f));
  const offenders = [];
  let converted = 0;
  for (const f of gone) {
    const m = /^tests\/(\w+)\/(.+)\.test\.sh$/.exec(f);
    const files = readdirSync(join(ROOT, `tests/${m[1]}`)).filter(n => n.startsWith(m[2]) && n.endsWith('.mjs'));
    if (files.length === 0) { offenders.push(`${f}: deleted with no converted file`); continue; }
    converted++;
    const text = files.map(n => read(`tests/${m[1]}/${n}`)).join('\n');
    const helpers = retiredHelpers(show(f), deleted);
    for (const { name, context } of checkNames(show(f))) {
      if (text.includes(name) || text.includes(name.replace(/'/g, "\\'")) || retiredSubject(context, deleted, helpers)) continue;
      if (/jq processes|loads the libraries/.test(name)) continue;
      offenders.push(`${f}: "${name}"`);
    }
  }
  assert.ok(converted >= 8, 'converted suites found');
  assert.deepEqual(offenders, []);
});

test('A20: a deleted node-port check that asserts something other than shell-equals-Node has a home', { skip: NO_BASE || RELEASED }, () => {
  const deleted = deletedFunctions();
  const offenders = [];
  for (const p of PLUGINS) {
    for (const f of listTree(`tests/${p.name}`).filter(n => /node-port-.*\.test\.sh$/.test(n))) {
      for (const { name, context } of checkNames(show(f))) {
        if (present(name) || /^fixture:/.test(name)) continue;
        if (/\b(same|equal|equals|match|matches|parity|shell)\b/i.test(name) || /\bside sh\b|IMPL=sh|_IMPL/.test(context)) continue;
        if (/one node start/.test(name) && /one node start/.test(read(`tests/${p.name}/wrapper.test.sh`))) continue;
        if (/no node, \w+_IMPL unset/.test(name) && /node is required but not on PATH/.test(read(`tests/${p.name}/wrapper.test.sh`) + read(`tests/${p.name}/node-missing.test.sh`))) continue;
        offenders.push(`${f}: "${name}"`);
      }
    }
  }
  assert.deepEqual(offenders, [], 'node-port checks with no check of that name left and no comparison in them');
});

function okCount(cwd, file, extra) {
  const env = { ...process.env, ...extra };
  for (const name of Object.keys(env)) if (/^(CLAUDE_CONFIG_DIR|GIT_(AUTHOR|COMMITTER)_.*|NODE_TEST_CONTEXT)$/.test(name)) delete env[name];
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', file], { cwd, env, encoding: 'utf8', timeout: 280000, maxBuffer: 256 * 1024 * 1024 });
  const m = /^# pass (\d+)$/m.exec(r.stdout);
  const failed = /^# fail (\d+)$/m.exec(r.stdout);
  // Subtests too: the pass count holds them.
  const oks = [...r.stdout.matchAll(/^( *)ok \d+ - (.*)$/gm)].map(x => ({ indent: x[1].length, name: x[2] }));
  return { oks, names: oks.map(o => o.name), pass: m ? Number(m[1]) : NaN, fail: failed ? Number(failed[1]) : NaN, status: r.status, tail: (r.stdout + r.stderr).slice(-400) };
}

// node's TAP prints a test's subtests before its own ok line, four spaces deeper.
function countVerdict(before, head, isBaseShellName) {
  const removed = before.names.filter(n => !head.names.includes(n));
  const children = i => {
    const out = [];
    for (let j = i - 1; j >= 0 && head.oks[j].indent > head.oks[i].indent; j--) if (head.oks[j].indent === head.oks[i].indent + 4) out.push(head.oks[j]);
    return out;
  };
  const added = head.oks.map((o, i) => ({ ...o, i })).filter(o => !before.names.includes(o.name));
  const admitted = o => isBaseShellName(o.name) || (children(o.i).length > 0 && children(o.i).every(c => isBaseShellName(c.name)));
  return { removed, unmoved: added.filter(o => !admitted(o)).map(o => o.name), expected: before.pass + added.length };
}

test('A8: the ok-count rule refuses a lost check and an untraced added ok', () => {
  const run = (...oks) => ({ oks: oks.map(([indent, name]) => ({ indent, name })), names: oks.map(([, name]) => name), pass: oks.length });
  const base = run([0, 'a'], [0, 'b']);
  const shell = n => ['one', 'two'].includes(n);
  assert.deepEqual(countVerdict(base, run([0, 'a']), shell).removed, ['b']);
  assert.deepEqual(countVerdict(base, run([0, 'a'], [0, 'b'], [0, 'x.test.sh: new']), shell).unmoved, ['x.test.sh: new']);
  const gathered = countVerdict(base, run([0, 'a'], [0, 'b'], [4, 'one'], [4, 'two'], [0, 'x.test.sh: gathered']), shell);
  assert.deepEqual([gathered.removed, gathered.unmoved, gathered.expected], [[], [], base.pass + 3]);
  assert.deepEqual(countVerdict(base, run([0, 'a'], [0, 'b'], [4, 'one'], [4, 'three'], [0, 'x.test.sh: gathered']), shell).unmoved, ['three', 'x.test.sh: gathered']);
});

test('A8: each core file passes with the ok count it had at the base commit, from two temporary roots', { skip: HEAVY || NO_BASE }, t => {
  const baseTree = scratch(t, 'rsi-base-');
  const archive = spawnSync('bash', ['-c', `git archive ${BASE} plugins tests scripts | tar -x -C '${baseTree}'`], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(archive.status, 0, archive.stderr);
  const only = process.env.RETIRE_SHELL_ONLY;
  for (const p of PLUGINS.filter(q => !only || q.name === only)) {
    const files = listTree(`tests/${p.name}/core`).filter(f => f.endsWith('.test.mjs') && !/lock-interop|lock-name|harness\.test/.test(f));
    for (const file of files) {
      if (!listTree(`tests/${p.name}/core`, 'HEAD').includes(file)) continue;
      if (!read(`tests/${p.name}/core/${basename(file)}`).includes('twins(')) continue;
      const before = okCount(baseTree, file, {});
      const rootA = scratch(t, 'rsi-a-');
      const rootB = scratch(t, 'rsi-b-');
      const a = okCount(ROOT, file, { TMPDIR: rootA });
      const b = okCount(ROOT, file, { TMPDIR: rootB });
      assert.equal(a.fail, 0, `${file}: replay from the first root passes: ${a.tail}`);
      assert.equal(b.fail, 0, `${file}: replay from the second root passes: ${b.tail}`);
      // A check moved in from a deleted function's shell suite adds an ok: its name must be one a shell suite had at the base
      // commit, or it is a test whose direct subtests all are.
      const stem = n => n.replace(/^(A\d+: )+/, '').split("'")[0];
      const v = countVerdict(before, a, n => gitRoot('grep', '-F', '-q', '--', stem(n), BASE, '--', 'tests').status === 0);
      assert.deepEqual(v.removed, [], `${file}: oks of the base commit missing at HEAD`);
      assert.deepEqual(v.unmoved, [], `${file}: oks the base commit had no check of`);
      assert.equal(a.pass, v.expected, `${file}: ok count ${a.pass} at HEAD, ${before.pass} at the base commit, ${v.expected - before.pass} added`);
      assert.equal(b.pass, a.pass);
    }
  }
});

// ------------------------------------------------------------------------ A10

test('A10: node-processes.test.sh keeps its counts, formats and forbidden-programs parts', { skip: NO_BASE }, () => {
  for (const p of PLUGINS) {
    assert.equal(existsSync(join(ROOT, `tests/${p.name}/node-port-processes.test.sh`)), false, 'the old name is gone');
    const text = read(`tests/${p.name}/node-processes.test.sh`);
    for (const prog of ['jq', 'tr', 'awk', 'sed', 'grep', 'dirname', 'basename', 'date', 'mktemp', 'stat']) assert.match(text, new RegExp(`\\b${prog}\\b`), `${p.name}: forbids ${prog}`);
    assert.match(text, /\b4\b/, 'auto-run status bound');
    assert.match(text, /\b12\b/, 'next-step PLAN bound');
    assert.doesNotMatch(text, /_IMPL/, 'no switch');
    const old = show(`tests/${p.name}/node-port-processes.test.sh`);
    assert.ok(old, 'the original exists at the base');
    const checkNames = src => new Set([...src.matchAll(/^\s*(?:check|ok|pass)\s+"([^"]+)"/gm)].map(m => m[1]));
    const before = checkNames(old);
    const after = checkNames(text);
    assert.ok(after.size > 0, `${p.name}: has named checks`);
    // The counts part is kept whole.
    for (const name of before) if (/at most|processes/i.test(name) && !/sh\b|shell/i.test(name)) assert.ok(after.has(name) || [...after].some(a => a.replace(/ +/g, ' ') === name.replace(/ +/g, ' ')), `${p.name}: counts check kept: ${name}`);
  }
});

test('A10: the forbidden-programs table runs on Linux and holds one row per subcommand and mode', { skip: HEAVY }, () => {
  for (const p of PLUGINS) {
    const r = spawnSync(BASH, [join(ROOT, `tests/${p.name}/node-processes.test.sh`)], { cwd: ROOT, env: cleanEnv({ HOME: tmpdir() }), encoding: 'utf8', timeout: 280000 });
    const out = r.stdout + r.stderr;
    assert.equal(r.status, 0, `${p.name}: node-processes passes\n${out.slice(-1500)}`);
    assert.doesNotMatch(out, /^FAIL/m);
    const keys = [...out.matchAll(/^ok   - forbidden: auto-run from repo, session \w+: (\S+)(?: (\S+))?/gm)].map(m => (['decision', 'ruling', 'stop'].includes(m[1]) ? `${m[1]} ${m[2]}` : m[1]));
    assert.ok(keys.length >= 30, `${p.name}: the table covers the subcommands (${keys.length} rows)`);
    assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), [], `${p.name}: one row per auto-run subcommand`);
    assert.match(out, /ok   - counts: auto-run status starts \d+ processes \(at most 4\)/);
    assert.match(out, /ok   - counts: next-step PLAN starts \d+ processes \(at most 12\)/);
    assert.match(out, /ok   - formats \(node\): run id /);
  }
});

// ------------------------------------------------------------------------ A11

test('A11: lock-interop and lock-name run the shell lock functions beside the Node module', () => {
  for (const p of PLUGINS) {
    for (const f of ['lock-interop.test.mjs', 'lock-name.test.mjs']) {
      const text = read(`tests/${p.name}/core/${f}`);
      assert.match(text, /lock\.sh|shellCall\(\s*'lock'/, `${p.name} ${f}: runs the shell lock functions`);
      assert.match(text, /lock\.mjs/, `${p.name} ${f}: loads lock.mjs`);
      assert.match(text, /bash/, `${p.name} ${f}: starts bash`);
      assert.doesNotMatch(text, /recorded/, `${p.name} ${f}: is not replayed from recordings`);
    }
  }
});

test('A11: lock-interop and lock-name pass on this platform', { skip: HEAVY }, () => {
  for (const p of PLUGINS) {
    const r = spawnSync(process.execPath, ['--test', `tests/${p.name}/core/lock-interop.test.mjs`, `tests/${p.name}/core/lock-name.test.mjs`], { cwd: ROOT, env: cleanEnv({ HOME: tmpdir() }), encoding: 'utf8', timeout: 280000 });
    assert.equal(r.status, 0, `${p.name}: ${(r.stdout + r.stderr).slice(-1500)}`);
  }
});

// ------------------------------------------------------------------------ A13

test('A13: the change releases dforge and dagents as a minor version whose notes name the removals', { skip: NO_BASE }, t => {
  const r = spawnSync(process.execPath, ['scripts/release.mjs', '--dry-run'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  // The statement is about this change's own release: it is cut once a version has moved past the base commit's, and what is
  // pending then belongs to later commits.
  if (PLUGINS.some(p => version(p) !== JSON.parse(show(`plugins/${p.name}/.claude-plugin/plugin.json`)).version)) return t.skip('the change is released: a plugin version has moved since the base commit');
  for (const p of PLUGINS) {
    const m = new RegExp(`release ${p.name} (\\d+)\\.(\\d+)\\.(\\d+) -> (\\d+)\\.(\\d+)\\.(\\d+)\\n((?:- .*\\n?)+)`).exec(r.stdout);
    assert.ok(m, `${p.name}: a release is pending:\n${r.stdout}`);
    assert.equal(m[4], m[1], 'major unchanged');
    assert.equal(Number(m[5]), Number(m[2]) + 1, 'minor bumped');
    assert.equal(m[6], '0', 'patch reset');
    const notes = m[7];
    assert.match(notes, new RegExp(`^- feat\\(${p.name}\\): .*${p.P}_IMPL`, 'm'), `${p.name}: a feat note names ${p.P}_IMPL`);
    assert.match(notes, new RegExp(`^- feat\\(${p.name}\\): .*(shell|node only)`, 'mi'), `${p.name}: the feat note names the shell implementation's removal`);
  }
});

// ------------------------------------------------------------------------ A14

test('A14: no workflow step, option or file names the retired switch outside the notice line', () => {
  const workflow = read('.github/workflows/validate.yml');
  assert.doesNotMatch(workflow, /DFORGE_IMPL|DAGENTS_IMPL|--impl/);
  const testAll = read('scripts/test-all.mjs');
  assert.doesNotMatch(testAll, /--impl|\bimpl\b.*option|DFORGE_IMPL|DAGENTS_IMPL/);
  const r = spawnSync(process.execPath, ['scripts/test-all.mjs', '--impl', 'sh', '--list'], { cwd: ROOT, encoding: 'utf8', timeout: 60000, env: cleanEnv({ HOME: tmpdir() }) });
  assert.notEqual(r.status, 0, 'test-all.mjs refuses --impl');
  const offenders = [];
  const grepFiles = ['README.md', ...PLUGINS.map(p => `plugins/${p.name}/README.md`), ...PLUGINS.flatMap(p => listTree(`plugins/${p.name}/scripts`, 'HEAD'))];
  for (const f of grepFiles) {
    if (!existsSync(join(ROOT, f))) continue;
    read(f).split('\n').forEach((line, i) => {
      if (!/DFORGE_IMPL|DAGENTS_IMPL/.test(line)) return;
      const notice = /\/session-start\.sh$/.test(f) && /is no longer read; auto-run and next-step run on node/.test(line) || (/\/session-start\.sh$/.test(f) && /^\[ -z "\$\{(DFORGE|DAGENTS)_IMPL:-\}" \]/.test(line));
      if (!notice) offenders.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(offenders, []);
  for (const p of PLUGINS) {
    const lines = read(`plugins/${p.name}/scripts/session-start.sh`).split('\n').filter(l => new RegExp(`${p.P}_IMPL`).test(l));
    assert.equal(lines.length, 1, `${p.name}: session start names the variable on one line`);
  }
});

// ------------------------------------------------------------------------ A17

test('A17: check-twins has no row keyed by the entry scripts', async () => {
  const { MAP } = await import(pathToFileURL(join(ROOT, 'scripts/check-twins.mjs')).href);
  const keys = Object.keys(MAP);
  assert.ok(keys.length > 10, 'the map has the library rows');
  assert.deepEqual(keys.filter(k => /\/scripts\/(auto-run|next-step)$/.test(k)), []);
  assert.ok(keys.some(k => /lib\/plan\.sh$/.test(k)), 'the plan library row stays');
  for (const k of keys) if (/lib\/(plan|register|roadmap|context|usage-marker|workspace|session-live)\.sh$/.test(k)) assert.ok(MAP[k].some(f => f.includes('fixtures/recorded/')), `${k}: names its recording files`);
});

test('A17: a change to a recorded shell function fails check-twins unless its module changed or the range is exempt', async t => {
  const { MAP } = await import(pathToFileURL(join(ROOT, 'scripts/check-twins.mjs')).href);
  const key = Object.keys(MAP).find(k => /plugins\/dforge\/scripts\/lib\/plan\.sh$/.test(k));
  assert.ok(key, 'a mapped plan.sh');
  const module = MAP[key].find(f => f.endsWith('.mjs'));
  assert.ok(module && MAP[key].some(f => f.includes('recorded')), 'the row has a module and recordings');
  const dir = scratch(t);
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  const g = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: repo, encoding: 'utf8' });
  g('init', '-q', '-b', 'main');
  const put = (f, content) => { mkdirSync(dirname(join(repo, f)), { recursive: true }); writeFileSync(join(repo, f), content); };
  put('scripts/check-twins.mjs', read('scripts/check-twins.mjs'));
  for (const f of MAP[key]) if (f.includes('recorded')) put(f, read(f)); else put(f, read(f));
  put(key, read(key));
  g('add', '-A'); g('commit', '-q', '-m', 'base');
  const first = g('rev-parse', 'HEAD').stdout.trim();
  const check = to => spawnSync(process.execPath, ['scripts/check-twins.mjs', first, to], { cwd: repo, encoding: 'utf8', timeout: 60000 });
  assert.equal(check('HEAD').status, 0, 'an empty range passes');
  put(key, `${read(key)}\n# changed\nplan_new_function_for_test() { :; }\n`);
  g('add', '-A'); g('commit', '-q', '-m', 'refactor: change the shell');
  const shellOnly = check('HEAD');
  assert.notEqual(shellOnly.status, 0, `the shell-only range fails: ${shellOnly.stdout}${shellOnly.stderr}`);
  assert.match(shellOnly.stdout + shellOnly.stderr, /plan\.sh/);
  put(module, `${read(module)}\n// changed\n`);
  g('add', '-A'); g('commit', '-q', '-m', 'refactor: change the module too');
  assert.equal(check('HEAD').status, 0, `a range that also changes the module passes: ${check('HEAD').stdout}`);
  // An exemption line lets a shell-only range through.
  g('reset', '-q', '--hard', first);
  put(key, `${read(key)}\n# changed again\n`);
  g('add', '-A'); g('commit', '-q', '-m', `refactor: shell only\n\nTwin-exempt: ${key} — re-recorded by the record run`);
  assert.equal(check('HEAD').status, 0, `an exempt range passes: ${check('HEAD').stdout}${check('HEAD').stderr}`);
});

test('A17: on Linux a twin case runs the shell live and fails when the shell or the recording disagrees', { skip: process.platform !== 'linux' && 'live twin cases run on Linux' }, t => {
  const dir = scratch(t);
  const copyTree = name => {
    const to = join(dir, name);
    mkdirSync(to);
    for (const top of ['plugins', 'tests', 'scripts']) assert.equal(spawnSync('cp', ['-a', join(ROOT, top), to], { timeout: 120000 }).status, 0);
    return to;
  };
  const run = tree => spawnSync(process.execPath, ['--test', 'tests/dforge/core/git.test.mjs'], { cwd: tree, env: cleanEnv({ HOME: dir }), encoding: 'utf8', timeout: 240000 });
  const clean = copyTree('clean');
  assert.equal(run(clean).status, 0, 'unchanged, the file passes');
  // The shell side changed, module and recording as they were.
  const shellSide = copyTree('shell');
  const lib = join(shellSide, 'plugins/dforge/scripts/lib/dforge-dir.sh');
  writeFileSync(lib, `${readFileSync(lib, 'utf8')}\ndforge_dir() { printf 'mutated\\n'; }\n`);
  const a = run(shellSide);
  assert.notEqual(a.status, 0, 'a shell that disagrees with its recording fails');
  assert.match(a.stdout + a.stderr, /shell differs from its recording|dforge_dir/);
  // The recording changed, shell and module as they were: both disagree with it.
  const recSide = copyTree('recording');
  const rec = join(recSide, 'tests/dforge/core/fixtures/recorded/git.linux.json');
  const data = JSON.parse(readFileSync(rec, 'utf8'));
  const key = Object.keys(data).find(k => k.startsWith('dforge_dir'));
  data[key] = { ...data[key], stdout: 'something else\n' };
  writeFileSync(rec, JSON.stringify(data, null, 2));
  const b = run(recSide);
  assert.notEqual(b.status, 0, 'a recording that disagrees with shell and module fails');
  assert.ok((b.stdout + b.stderr).includes(key), 'the failure names the case');
});

// ------------------------------------------------------------------------ A18

function poisonedWorld(t, p, debug) {
  const w = world(t, p);
  const poison = join(w.dir, 'poison.cjs');
  writeFileSync(poison, `const real = process.stdout.write.bind(process.stdout);\nprocess.stdout.write = function () { process.stdout.write = real; throw new Error('boom'); };\n`);
  return { w, env: { NODE_OPTIONS: `--require ${poison}`, ...(debug ? { [`${p.P}_DEBUG`]: '1' } : {}) } };
}

test('A18: an internal error prints the versioned line, exits 1 and keeps the stack for the debug switch', t => {
  for (const p of PLUGINS) {
    const line = `auto-run ${version(p)}: internal error: boom`;
    const { w, env } = poisonedWorld(t, p, false);
    w.run('r-ie', 's-ie');
    w.beat('s-ie');
    const r = w.script('auto-run', ['--session', 's-ie', 'counters'], { env });
    assert.equal(r.status, 1);
    assert.equal(r.stderr, `${line}\n`, `${p.name}: only the line, no stack`);
    if (p.name === 'dforge') {
      const log = w.script('auto-run', ['--session', 's-ie', 'log']);
      assert.match(log.stdout, /\tinternal-error\t/, `${p.name}: the run log keeps an internal-error row`);
      assert.match(log.stdout, /counters: boom/);
    }
    const dbg = poisonedWorld(t, p, true);
    dbg.w.run('r-ie', 's-ie');
    dbg.w.beat('s-ie');
    const d = dbg.w.script('auto-run', ['--session', 's-ie', 'counters'], { env: dbg.env });
    assert.equal(d.status, 1);
    const [first, ...rest] = d.stderr.split('\n');
    assert.equal(first, line, `${p.name}: the line comes first`);
    assert.match(rest.join('\n'), /Error: boom\n\s+at /, `${p.name}: the stack follows with ${p.P}_DEBUG=1`);
  }
});

test('A18: next-step prints the internal error on both streams, target included', t => {
  for (const p of PLUGINS) {
    for (const args of [['--print', '--project'], ['--target', '--project']]) {
      for (const debug of [false, true]) {
        const { w, env } = poisonedWorld(t, p, debug);
        const r = w.script('next-step', args, { env: { ...env, CLAUDE_CODE_SESSION_ID: 's-ns' } });
        const line = `next-step ${version(p)}: internal error: boom`;
        assert.equal(r.status, 1, `${p.name} next-step ${args.join(' ')}`);
        assert.equal(r.stdout, `${line}\n`, 'stdout carries the line');
        assert.equal(r.stderr.split('\n')[0], line, 'stderr carries the line first');
        if (debug) assert.match(r.stderr, /Error: boom\n\s+at /); else assert.equal(r.stderr, `${line}\n`);
      }
    }
  }
});

// ------------------------------------------------------------------------ A19

test('A19: every suite that sets the flock seam passes on the Windows runner', { skip: process.platform !== 'win32' ? 'needs the Windows runner' : HEAVY }, async () => {
  const { platformSuites } = await import(pathToFileURL(join(ROOT, 'scripts/test-shards.mjs')).href);
  const runsHere = f => !platformSuites[f] || platformSuites[f] === process.platform;
  for (const p of PLUGINS) {
    const suites = listTree(`tests/${p.name}`, 'HEAD').filter(f => /\.test\.sh$/.test(f) && !f.includes('/core/') && new RegExp(`${p.P}_FLOCK`).test(read(f)) && runsHere(f));
    assert.ok(suites.length > 0);
    for (const s of suites) {
      const r = spawnSync(BASH, [join(ROOT, s)], { cwd: ROOT, encoding: 'utf8', timeout: 280000, env: process.env });
      assert.equal(r.status, 0, `${s}: ${(r.stdout + r.stderr).slice(-800)}`);
    }
  }
});

// ------------------------------------------------------------------------ A21

test('A21: a record run is never the last full run and dispatches no release', t => {
  const dir = scratch(t);
  const repo = join(dir, 'repo');
  mkdirSync(repo);
  const g = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: repo, encoding: 'utf8' });
  g('init', '-q', '-b', 'main');
  const shas = [];
  for (const n of ['a', 'b', 'c']) { writeFileSync(join(repo, `${n}.txt`), n); g('add', '-A'); g('commit', '-q', '-m', `feat: ${n}`); shas.push(g('rev-parse', 'HEAD').stdout.trim()); }
  const [A, B, C] = shas;
  const runs = [
    { databaseId: 3, displayTitle: 'Validate marketplace (record)', headSha: C, conclusion: 'success' },
    { databaseId: 2, displayTitle: 'Validate marketplace (full)', headSha: A, conclusion: 'success' },
    { databaseId: 1, displayTitle: 'Validate marketplace (slice)', headSha: B, conclusion: 'success' },
  ];
  const gh = join(dir, 'gh.cjs');
  writeFileSync(gh, `process.stdout.write(${JSON.stringify(JSON.stringify(runs))});`);
  const plan = env => {
    const out = join(dir, `out-${Math.random().toString(36).slice(2)}`);
    writeFileSync(out, '');
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts/ci-scope.mjs'), 'plan'], { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT ?? '', GITHUB_OUTPUT: out, REPOSITORY: 'o/r', REF: 'refs/heads/main', CI_SCOPE_GH: gh, ...env } });
    const outputs = Object.fromEntries(readFileSync(out, 'utf8').split('\n').filter(Boolean).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    return { status: r.status, outputs, stdout: r.stdout };
  };
  // The nightly at C: the record run at C is not a full run that validated C.
  const nightly = plan({ EVENT: 'schedule', SHA: C });
  assert.equal(nightly.status, 0);
  assert.equal(nightly.outputs.run, 'true', 'the nightly runs: a record run validated nothing');
  assert.equal(nightly.outputs.last_full, A, 'the last full run is the (full) one');
  assert.match(nightly.stdout, /changes since/);
  // A dispatch reads the same last full run.
  assert.equal(plan({ EVENT: 'workflow_dispatch', SHA: C }).outputs.last_full, A);
  // A record scope never releases, whatever the jobs say.
  const needs = Object.fromEntries(['scope', 'validate', 'validate-shards', 'dagents-changes', 'validate-dagents', 'validate-dagents-shards', 'windows', 'windows-dagents', 'macos'].map(n => [n, { result: 'success', outputs: { dagents: 'true' } }]));
  for (const SCOPE of ['record', '']) {
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts/ci-scope.mjs'), 'release'], { cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH, SCOPE, REF: 'refs/heads/main', REPOSITORY: 'o/r', NEEDS: JSON.stringify(needs), CI_SCOPE_GH: gh } });
    assert.equal(r.status, 1, `scope "${SCOPE}" releases nothing`);
    assert.match(r.stdout, /^No release/);
  }
  // The workflow: a record dispatch titles itself so and skips the release job and every job that needs scope.
  const workflow = read('.github/workflows/validate.yml');
  assert.match(workflow, /run-name:.*inputs\.record && 'record'/);
  const body = workflow.split(/^jobs:\n/m)[1];
  const starts = [...body.matchAll(/^  ([a-z][\w-]*):[ \t]*\n/gm)];
  const jobs = starts.map((m, i) => body.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : undefined));
  const release = jobs.find(j => j.trim().startsWith('release:'));
  assert.match(release, /if:.*!inputs\.record/, 'the release job is skipped for a record dispatch');
  for (const job of jobs) {
    const id = job.trim().split(':', 1)[0];
    if (['record', 'record-compare', 'scope', 'release'].includes(id)) continue;
    assert.ok(/needs:.*\bscope\b|needs:\s*\n(\s+- .*\n)*\s+- scope|needs:.*\b(validate|windows|macos|dagents-changes|validate-shards)\b|!inputs\.record/.test(job), `${id}: skipped in a record dispatch (needs scope or tests inputs.record)`);
  }
});
