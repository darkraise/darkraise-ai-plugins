import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ExitError } from '../../../plugins/dforge/scripts/lib/core/plan.mjs';
import * as S from '../../../plugins/dforge/scripts/lib/core/session.mjs';
import { canonical, caseEnv, FIXED_NOW, HOSTS, inProcess, REPO_ROOT, runBatch, shellCall, twins, VERSION, wrapperSleeper } from './core-harness.mjs';

const win32 = process.platform === 'win32';
const slash = (p) => (win32 ? p.replace(/\\/g, '/') : p);
const LIB = slash(fileURLToPath(new URL('../../../plugins/dforge/scripts/lib/', import.meta.url)));
const LAUNCH = slash(fileURLToPath(new URL('./fixtures/node-launch.sh', import.meta.url)));
const MODULE = new URL('../../../plugins/dforge/scripts/lib/core/session.mjs', import.meta.url).href;

// Every lib/auto-run.sh, lib/session-live.sh and lib/session-state.sh function
// the inventory places in session.mjs and an unported script still reaches,
// with the binding write, its echo check and rollback, and the cache.
const FUNCTIONS = `ar_transcript ar_bound ar_get ar_enter_final ar_update ar_log ar_settle_workspace ar_in_primary ar_here
ar_same_checkout ar_dir_locked ar_runs_json ar_path _ar_file_primary _ar_record_workspace ar_blockers _ar_run_id
ar_primary_root ar_run_live _ar_path_find _ar_pick ar_binding_file ar_binding_get ar_state_dir _ar_runs_ledgers ar_run_dir
_ar_log_to ar_write ar_write_ok ar_put ar_state ar_create ar_version_check ar_plugin_version session_transcript
_session_safe session_gone session_dead session_age_text session_beat_file session_beat_age ss_window _ss_read ss_file _ss_stamp
_ss_log _ss_id ss_launches ar_binding_write ar_seen_ok ar_binding_around ar_path_cache ar_refusal ar_run_primary
ar_log_file _ar_checkout_top`.split(/\s+/);

const NOW = FIXED_NOW;
let tmp;
const F = {};
let BASE;
let wrapper;

const write = (file, text, mtime) => {
  fs.mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  fs.writeFileSync(file, text);
  fs.utimesSync(file, mtime ?? NOW, mtime ?? NOW);
};
const json = (v) => `${JSON.stringify(v, null, 2)}\n`;
// The environment's identity outranks -c user.*, so both it and the dates are set here: a recorded commit id holds wherever the suite runs.
const GIT_COMMIT = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_AUTHOR_DATE: `@${FIXED_NOW} +0000`, GIT_COMMITTER_DATE: `@${FIXED_NOW} +0000` };
const git = (cwd, ...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_COMMIT } }).trim();

before(() => {
  tmp = slash(fs.realpathSync(fs.mkdtempSync(`${os.tmpdir()}/session-`)));
  const home = (F.home = `${tmp}/home`);
  const main = (F.main = `${tmp}/main`);
  fs.mkdirSync(main);
  git(main, 'init', '-q');
  write(`${main}/docs/dforge/plans/2026-01-01-p.md`, '# P\n\n### Task 1: one\n\n### Task 2: two\n');
  write(`${main}/docs/dforge/plans/2026-01-01-q.md`, '# Q\n\n### Task 1: one\n\n### Task 2: two\n');
  write(`${main}/docs/dforge/plans/2026-01-01-r.md`, '# R, no tasks\n');
  git(main, 'add', '.');
  git(main, 'commit', '-q', '-m', 'plans');
  F.wt = `${tmp}/wt`;
  F.wt2 = `${tmp}/wt2`;
  git(main, 'worktree', 'add', '-q', F.wt, '-b', 'wt');
  git(main, 'worktree', 'add', '-q', F.wt2, '-b', 'wt2');
  write(`${F.wt}/.dforge/sdd/2026-01-01-p/progress.md`,
    '# SDD ledger — plan: docs/dforge/plans/2026-01-01-p.md\nTask 1: complete (commits a..b)\nTask 2: complete (commits b..c)\n');
  write(`${main}/.dforge/sdd/2026-01-01-q/progress.md`, '# SDD ledger — plan: docs/dforge/plans/2026-01-01-q.md\nTask 1: complete (commits a..b)\n');
  write(`${main}/.dforge/sdd/2026-01-01-r/progress.md`, '# SDD ledger — plan: docs/dforge/plans/2026-01-01-r.md\nTask 1: complete (commits a..b)\n');
  const runs = `${main}/.dforge/sdd/auto-run`;
  F.a = `${runs}/a.json`;
  F.i = `${runs}/i.json`;
  write(F.a, json({ runId: 'a', active: true, session: 's1', phase: 'execute', isolation: 'worktree', startedAt: '2026-01-01T00:00:01Z',
    spec: 'docs/dforge/specs/s.md', plan: 'docs/dforge/plans/2026-01-01-p.md', base: 'main', version: '0.0.1', root: '/old/root',
    rulings: ['r1'], counters: { tasks: 2 } }));
  write(`${runs}/b.json`, json({ runId: 'b', active: false, session: 's1', phase: 'final', startedAt: '2026-01-01T00:00:02Z', stopped: 'done' }));
  write(`${runs}/c.json`, json({ runId: 'c', active: true, session: 's2', phase: 'spec', isolation: 'in-place', startedAt: '2026-01-01T00:00:03Z', spec: 'docs/c.md' }));
  write(`${runs}/d.json`, json({ runId: 'd', active: true, session: 's3', phase: 'execute', workspace: F.wt2 }));
  write(`${runs}/e.json`, json({ runId: 'e', active: true, session: 's4', phase: 'execute', workspace: F.wt, spec: 'docs/e.md' }));
  write(`${runs}/f.json`, json({ runId: 'f', active: true, session: 's5', isolation: 'worktree', startCheckout: main }));
  write(`${runs}/g.json`, json({ active: true, session: 's9', phase: 'plan', runId: 7, startedAt: 5 }));
  write(F.i, json({ runId: 'i', active: true, session: 's15', phase: 'execute', isolation: 'worktree', spec: 'docs/i.md' }));
  write(`${runs}/j.json`, json({ runId: 'j', active: true, session: 's16', phase: 'execute', plan: 'docs/dforge/plans/2026-01-01-q.md', workspace: main }));
  write(`${runs}/k.json`, json({ active: false, session: 's1', startedAt: '2026-01-01T00:00:02Z' }));
  write(`${runs}/l.json`, json({ runId: 'l', active: false, session: 's24', startedAt: '2026-01-01T00:00:09Z' }));
  write(`${runs}/m.json`, json({ runId: 'm', active: false, session: 's24', startedAt: '2026-01-01T00:00:09Z' }));
  write(`${runs}/n.json`, json({ runId: 'n', active: true, session: 's23', phase: 'execute', plan: 'docs/dforge/plans/2026-01-01-r.md', workspace: main }));
  write(`${runs}/bad.json`, '{');
  write(`${runs}/arr.json`, '[1]\n');
  write(`${runs}/null.json`, 'null\n');
  write(`${runs}/.hidden.json`, json({ active: true, session: 's1' }));
  write(`${runs}/a.json.Ab12Cd`, json({ active: true, session: 's1' }));
  fs.mkdirSync(`${runs}/dir.json`);
  F.legacy = `${main}/.dforge/sdd/auto-run.json`;
  write(F.legacy, json({ active: true, session: 's7', phase: 'spec', startedAt: '2026-01-01T00:00:00Z' }));
  F.other = `${tmp}/other`;
  fs.mkdirSync(F.other);
  git(F.other, 'init', '-q');
  write(`${F.other}/.dforge/sdd/auto-run/h.json`, json({ runId: 'h', active: true, session: 's6', phase: 'plan', startedAt: '2026-01-01T00:00:00Z' }));
  F.norun = `${tmp}/norun`;
  fs.mkdirSync(F.norun);
  git(F.norun, 'init', '-q');
  F.outside = `${tmp}/outside`;
  fs.mkdirSync(F.outside);
  try {
    fs.symlinkSync(main, `${tmp}/link`, 'junction');
    F.link = `${tmp}/link`;
  } catch {
    F.link = null;
  }
  // _ar_checkout_top: a linked worktree whose name holds a space and a quote,
  // a symlink to a worktree, and a directory shipped in a clone that poses as
  // a git dir (its top is itself and its common dir the clone's).
  F.wtq = `${tmp}/wt q'x`;
  git(main, 'worktree', 'add', '-q', F.wtq, '-b', 'wtq');
  try {
    fs.symlinkSync(F.wt, `${tmp}/wtlink`, 'junction');
    F.wtlink = `${tmp}/wtlink`;
  } catch {
    F.wtlink = null;
  }
  const gsrc = `${tmp}/gsrc`;
  F.gclone = `${tmp}/gclone`;
  fs.mkdirSync(gsrc);
  git(gsrc, 'init', '-q');
  write(`${gsrc}/g/HEAD`, 'ref: refs/heads/main\n');
  write(`${gsrc}/g/commondir`, '../.git\n');
  write(`${gsrc}/g/config.worktree`, '[core]\n\tworktree = .\n');
  git(gsrc, 'add', 'g');
  git(gsrc, 'commit', '-q', '-m', 'g');
  git(tmp, 'clone', '-q', gsrc, F.gclone);
  git(F.gclone, 'config', 'extensions.worktreeConfig', 'true');

  const sessions = `${home}/.claude/dforge/sessions`;
  const beat = (sid, text) => write(`${sessions}/cockpit/${sid}`, text);
  beat('s1', `${NOW - 10}\n`);
  beat('s2', `${NOW - 100}\n`);
  beat('s4', `${NOW}\n`);
  beat('s7', `${NOW - 4000}\n`);
  beat('s8', 'no digits\n');
  beat('s9', `${NOW + 100}\n`);
  beat('s10', `${NOW + 500}\n`);
  beat('s11', 'beat 0123\n');
  beat('s25', 'beat 0189\n');
  // session_dead: an ended marker past and inside the 300 s grace, by the real
  // clock; beats at and just under 30 min, by the clock seam.
  beat('sd1', `${NOW - 10}\nended ${NOW - 600}\n`);
  beat('sd2', `${NOW - 10}\nended ${NOW}\n`);
  beat('sd3', `${NOW - 1800}\n`);
  beat('sd4', `${NOW - 1799}\n`);
  // octal error lines: a beat and an ended marker bash cannot read.
  beat('so1', '08\n');
  beat('so2', `${NOW - 10}\nended 08\n`);
  write(`${sessions}/by-id/sd5.json`, json({ transcript_path: `${tmp}/t/sd5.jsonl` }));
  write(`${tmp}/t/sd5.jsonl`, '{}\n', NOW - 61 * 60);
  write(`${sessions}/by-id/sd6.json`, json({ transcript_path: `${tmp}/t/sd6.jsonl` }));
  write(`${tmp}/t/sd6.jsonl`, '{}\n', NOW - 45 * 60);
  F.orphanOld = `${tmp}/runfiles/old.json`;
  F.orphanNew = `${tmp}/runfiles/new.json`;
  write(F.orphanOld, '{}\n', NOW - 25 * 3600);
  write(F.orphanNew, '{}\n', NOW - 5 * 60);
  beat('s20', `x${NOW - 181}y\n${NOW}\n`);
  beat('s22', `${NOW - 180}\n`);
  write(`${sessions}/by-id/s12.json`, json({ transcript_path: `${tmp}/t/s12.jsonl` }));
  write(`${tmp}/t/s12.jsonl`, '{}\n', NOW - 30);
  write(`${sessions}/by-id/s13.json`, json({ transcript_path: `${tmp}/t/gone.jsonl` }));
  write(`${home}/.claude/projects/p1/s13.jsonl`, '{}\n', NOW - 7200);
  write(`${home}/.claude/projects/p1/s14.jsonl`, '{}\n', NOW - 7200);
  write(`${home}/.claude/projects/p2/s14.jsonl`, '{}\n', NOW - 60);
  write(`${home}/.claude/projects/.p0/s14.jsonl`, '{}\n', NOW);
  write(`${sessions}/by-id/s.x.json`, '[1]\n');
  write(`${sessions}/run/s1.json`, json({ primary: main, nonce: 'n1', at: 1 }));
  write(`${sessions}/run/s1.seen`, json({ nonce: 'n1', primary: main }));
  write(`${sessions}/run/s6.json`, json({ primary: F.other, nonce: 'n6', at: 2 }));
  write(`${sessions}/run/s6.seen`, json({ primary: F.other, nonce: 'other' }));
  write(`${sessions}/run/s18.json`, json({ primary: 5, nonce: '' }));
  write(`${sessions}/run/s19.json`, '{');
  write(`${sessions}/run/s19.seen`, json({ primary: null }));
  write(`${sessions}/run/s21.json`, json({ nonce: 7, primary: 'p' }));
  write(`${sessions}/run/s21.seen`, json({ nonce: 7, primary: 'p' }));

  const stamp = NOW - 50;
  write(`${sessions}/turns/s1`, '', stamp);
  write(`${sessions}/turns/s7`, '', stamp);
  write(`${sessions}/turns/s9`, '', stamp);
  const state = (sid, v) => write(`${sessions}/state/${sid}.json`, typeof v === 'string' ? v : json(v));
  state('s1', { session: 's1', window: 200000, model: 'opus', partial: false, updated: (stamp + 10) * 1000, launches: [
    { kind: 'agent', id: 'a1', startedAt: 1700000000000, outputFile: '/o', what: 'do\tthings\n\nnow\x1fhere', service: false },
    { kind: 'bash', id: 'b2', startedAt: 'x', outputFile: '', what: { a: 1 }, timer: true },
    { kind: 'svc', id: 3, startedAt: 1700000060000, service: true, what: 'é'.repeat(100) },
    { id: 'n', outputFile: false },
  ] });
  state('s2', { session: 'other', window: 1 });
  state('s4', { session: 's4', window: 0, model: '' });
  state('s5', { session: 's5', window: 1.5, partial: true });
  state('s7', { session: 's7', partial: false, updated: 1 });
  state('s8', '{');
  state('s9', { session: 's9', partial: false, updated: NOW * 1000, launches: 'x' });
  state('s10', '[]\n');
  state('s11', { session: 's11', model: 'm\r', partial: false, updated: 1, launches: { x: { kind: 'k', id: 'i' } } });

  BASE = caseEnv({ HOME: home, DFORGE_NOW: String(NOW), TZ: 'UTC' });
  wrapper = wrapperSleeper();
  if (wrapper) BASE.DFORGE_WRAPPER_PID = wrapper.pid;
});

after(() => {
  wrapper?.stop();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const shapes = {
  line: (v) => ({ stdout: v === null ? '' : `${v}\n`, status: 0 }),
  found: (v) => ({ stdout: v === null ? '' : `${v}\n`, status: v === null ? 1 : 0 }),
  raw: (v) => ({ stdout: v ?? '', status: v === null ? 1 : 0 }),
  lines: (v) => ({ stdout: (v ?? []).map((l) => `${l}\n`).join(''), status: v === null ? 1 : 0 }),
  pair: (v) => ({ stdout: v === null ? '' : `${v.join('\t')}\n`, status: 0 }),
  bool: (v) => ({ stdout: '', status: v ? 0 : 1 }),
  status: (v) => ({ stdout: '', status: v }),
  json: (v) => ({ stdout: v === null ? '' : `${JSON.stringify(v)}\n`, status: v === null ? 1 : 0 }),
  pretty: (v) => ({ stdout: v === null ? '' : S.jqPretty(v), status: v === null ? 1 : 0 }),
  text: (v) => ({ stdout: v, status: 0 }),
  // dr_native_path ends its line only where cygpath prints it.
  top: (v) => ({ stdout: v === null ? '' : win32 ? `${v}\n` : v, status: v === null ? 4 : 0 }),
};

// Every file and directory under DIRS: relative path -> [mode, bytes].
function tree(dirs) {
  const out = {};
  const walk = (root, dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = `${dir}/${entry.name}`;
      const st = fs.lstatSync(full);
      const mode = win32 ? 0 : st.mode & 0o777;
      if (entry.isDirectory()) {
        out[full] = [mode, null];
        walk(root, full);
      } else out[full] = [mode, fs.readFileSync(full, 'latin1')];
    }
  };
  for (const dir of dirs) walk(dir, dir);
  return out;
}

function restore(dirs, saved) {
  const now = tree(dirs);
  for (const file of Object.keys(now).sort().reverse()) if (!(file in saved)) fs.rmSync(file, { recursive: true, force: true });
  for (const [file, [mode, bytes]] of Object.entries(saved)) {
    if (bytes === null) fs.mkdirSync(file, { recursive: true });
    else if (!(file in now) || now[file][1] !== bytes || now[file][0] !== mode) {
      fs.writeFileSync(file, bytes, 'latin1');
      if (!win32) fs.chmodSync(file, mode);
    }
  }
}

// The module's answer as the shell would print it: stdout, status, stderr.
function nodeCall(fn, shape) {
  let stderr = '';
  const write = process.stderr.write;
  process.stderr.write = (chunk) => {
    stderr += chunk;
    return true;
  };
  try {
    return { ...shapes[shape](fn()), stderr };
  } finally {
    process.stderr.write = write;
  }
}

// The values a case's result holds that differ from one run to the next.
const CTX = () => ({ tmp, home: F.home, pids: wrapper ? [wrapper.pid] : [], host: HOSTS, version: VERSION, root: REPO_ROOT });
const T = twins(import.meta.url, ['auto-run', 'session-state'].map((lib) => `${LIB}${lib}.sh`));

const WATCHED = () => [`${F.main}/.dforge`, `${F.wt}/.dforge`, `${F.wt2}/.dforge`, `${F.norun}/.dforge`, `${F.other}/.dforge`, `${F.home}/.claude/dforge/sessions`];

// The shell function in bash and the module's twin in process, from CWD with
// EXTRA in the environment: the same output, status and files afterwards.
function compare([label, script, fn, shape, opts = {}], cwd, extra = {}) {
  const env = { ...BASE, ...extra };
  for (const [key, value] of Object.entries(extra)) if (value === undefined) delete env[key];
  const dirs = WATCHED();
  const saved = tree(dirs);
  // Every script that sources these libraries runs under set -uo pipefail. A
  // test's caller reads only whether it holds, not jq's status.
  const run = shape === 'bool' ? `${script} || exit 1` : script;
  let shell;
  if (T.shell) {
    shell = shellCall(opts.lib ?? 'auto-run', 'eval', [`set -uo pipefail; ${run}`], { cwd, env: { ...env, PWD: cwd } });
    shell.files = tree(dirs);
    restore(dirs, saved);
  }
  const node = inProcess(cwd, env, () => nodeCall(fn, shape));
  node.files = tree(dirs);
  restore(dirs, saved);
  if (opts.normalize) opts.normalize(shell ?? { stdout: '', stderr: '', status: 0, files: {} }, node);
  T.check({ id: canonical(`${label}: ${script} in ${cwd} with ${JSON.stringify(extra)}`, CTX()), fn: label, node: canonical(node, CTX()), shell: shell && canonical(shell, CTX()) });
}

// Read-only CASES from CWD: one bash sources the library once and runs each
// case's script in a subshell of its own.
function compareMany(cases, cwd, extra = {}) {
  const env = { ...BASE, ...extra };
  for (const [key, value] of Object.entries(extra)) if (value === undefined) delete env[key];
  const dir = fs.mkdtempSync(`${tmp}/batch-`);
  const scripts = cases.map(([, script, , shape]) => (shape === 'bool' ? `${script} || exit 1` : script));
  const live = T.shell;
  if (live) runBatch([`${LIB}auto-run.sh`], scripts, { cwd, env: { ...env, PWD: cwd }, dir });
  cases.forEach(([label, script, fn, shape, opts = {}], i) => {
    const shell = live ? { stdout: fs.readFileSync(`${dir}/${i}.out`, 'utf8'), stderr: fs.readFileSync(`${dir}/${i}.err`, 'utf8'), status: Number(fs.readFileSync(`${dir}/${i}.st`, 'utf8')) } : undefined;
    const node = inProcess(cwd, env, () => nodeCall(fn, shape));
    if (opts.normalize) opts.normalize(shell ?? { stdout: '', stderr: '', status: 0 }, node);
    T.check({ id: canonical(`${label}: ${script} in ${cwd} with ${JSON.stringify(extra)}`, CTX()), fn: label, node: canonical(node, CTX()), shell: shell && canonical(shell, CTX()) });
  });
  fs.rmSync(dir, { recursive: true, force: true });
}

// Read-only cases: CHECKOUT ones once per checkout, the others per session.
function readCases(keys = ['phase', 'plan', 'workspace', 'active', 'runId', 'rulings', 'counters', 'missing', 'stopped']) {
  return [...checkoutCases(), ...sessionReadCases(keys)];
}

readCases.defaultKeys = ['phase', 'plan', 'workspace', 'active', 'runId', 'rulings', 'counters', 'missing', 'stopped'];

function checkoutCases() {
  return [
    ['ar_primary_root', 'ar_primary_root', () => S.arPrimaryRoot(), 'found'],
    ['ar_in_primary', 'ar_in_primary', () => S.arInPrimary(), 'bool'],
    // dr_native_path ends its line only where cygpath prints it.
    ['ar_here', 'ar_here', () => S.arHere(), win32 ? 'found' : 'raw'],
    ['ar_state_dir', 'ar_state_dir', () => S.arStateDir(), 'found'],
    ['ar_state_dir', `ar_state_dir ${q(F.other)}`, () => S.arStateDir(F.other), 'found'],
    ['ar_run_dir', 'ar_run_dir', () => S.arRunDir(), 'found'],
    ['ar_runs_json', 'ar_runs_json', () => S.arRunsJson(), 'json'],
    ['ar_runs_json', `ar_runs_json ${q(F.other)}`, () => S.arRunsJson(F.other), 'json'],
    ...[[F.main, F.main], [F.wt, F.main], [F.outside, F.main], [`${F.main}/docs`, F.main], [F.other, F.main], [F.wtq, F.main],
      [`${F.outside}/e\x1b[2Jx`, F.main], [F.wt, F.other], [`${F.gclone}/g`, F.gclone], [F.gclone, F.gclone],
      ...(F.wtlink ? [[F.wtlink, F.main]] : [])].map(([dir, primary]) =>
      ['_ar_checkout_top', `_ar_checkout_top ${q(dir)} ${q(primary)}`, () => S.arCheckoutTop(dir, primary), 'top']),
  ];
}

function sessionReadCases(keys) {
  return [
    ['ar_path', 'ar_path', () => S.arPath(), 'found'],
    ['_ar_path_find', '_ar_path_find "${AR_SESSION:-x}"', () => S.arPathFind(process.env.AR_SESSION || 'x'), 'found'],
    ['ar_run_primary', 'ar_run_primary', () => S.arRunPrimary(), 'found'],
    ['ar_log_file', 'ar_log_file', () => S.arLogFile(), 'found'],
    ['ar_state', 'ar_state || exit 1', () => S.arState(), 'pretty'],
    ['ar_bound', 'ar_bound', () => S.arBound(), 'bool'],
    ...keys.map((key) =>
      ['ar_get', `ar_get ${key} || true`, () => S.arGet(key), 'line']),
    ['_ar_pick', 'ar_runs_json | _ar_pick "${AR_SESSION:-}" || true', () => S.arPick(process.env.AR_SESSION || '', S.arRunsJson()), 'pair'],
    ['ar_path_cache', 'ar_path_cache; printf "%s|%s\\n" "${AR_RUN_FILE-unset}" "${AR_RUN_FILE_SESSION-unset}"',
      () => { S.arPathCache(); return `${process.env.AR_RUN_FILE ?? 'unset'}|${process.env.AR_RUN_FILE_SESSION ?? 'unset'}\n`; }, 'text'],
  ];
}

// bash names the library as it was sourced: LIB in a batch, the native path
// (backslashes on win32) through shellCall. The module names it as the
// wrappers source it, from the plugin's scripts directory.
const LIB_NATIVE = fileURLToPath(new URL('../../../plugins/dforge/scripts/lib/', import.meta.url));
// shellCall sources the library by its native path, so a library sourced from
// it is cited as the native directory, a slash and the file name.
const libSpelling = (shell) => {
  shell.stderr = shell.stderr.split(LIB_NATIVE).join(LIB).split(`${LIB_NATIVE.slice(0, -1)}/`).join(LIB).split(LIB).join(`${S.arPluginRoot()}/scripts/lib/`);
};

// FN as auto-run's main runs it: an ExitError prints its message and gives
// its status, where bash exits.
const exited = (fn) => {
  try {
    return fn();
  } catch (error) {
    if (!(error instanceof ExitError)) throw error;
    process.stderr.write(`${error.message}\n`);
    return error.status;
  }
};
// The binding's nonce names the writing process.
const nonceFree = (side) => {
  for (const file of Object.values(side.files)) {
    if (typeof file[1] === 'string') file[1] = file[1].replace(/"nonce": "[^"]*"/, '"nonce": "N"');
  }
};

const SESSIONS = ['s1', 's2', 's3', 's5', 's6', 's7', 's9', 's15', 's24', 'none', ''];

// The rows the shell judges by the real clock (date +%s, find -mmin) against
// a fixture's time, and what each prints then: a recording would change with
// the day it is replayed, so the module alone answers them, from fixtures
// moved onto the real clock.
const line = (text) => ({ stdout: `${text}\n`, status: 0, stderr: '' });
const REAL_CLOCK = {
  'session_gone s12': line('1|'), 'session_gone s13': line('0|no beat, transcript idle 2h'), 'session_gone s14': line('1|'),
  'ar_run_live s12': { stdout: '', status: 0, stderr: '' }, 'ar_run_live s13': { stdout: '', status: 1, stderr: '' },
  'ar_run_live s14': { stdout: '', status: 0, stderr: '' },
  'session_dead s12': line('1|'), 'session_dead s13': line('0|no beat, transcript idle 2h'), 'session_dead s14': line('1|'),
  'session_dead sd1': line('0|ended'), 'session_dead sd2': line('1|'), 'session_dead sd5': line('0|no beat, transcript idle 1h'),
  'session_dead sd6': line('1|'), 'session_dead sd7 old': line('0|orphan run file'), 'session_dead sd7 new': line('1|'),
};
const clock = (key) => (key in REAL_CLOCK ? { clock: key } : {});

// The REAL_CLOCK rows of CASES, with every fixture they read moved by the
// distance from NOW to the real clock and DFORGE_NOW unset, as a live session
// reads them; the fixtures are put back afterwards.
function byRealClock(cases) {
  const shift = Math.floor(Date.now() / 1000) - NOW;
  const files = [...['sd1', 'sd2'].map((sid) => `${F.home}/.claude/dforge/sessions/cockpit/${sid}`),
    ...['s12', 'sd5', 'sd6'].map((sid) => `${tmp}/t/${sid}.jsonl`),
    ...['p1/s13', 'p1/s14', 'p2/s14', '.p0/s14'].map((name) => `${F.home}/.claude/projects/${name}.jsonl`), F.orphanOld, F.orphanNew];
  const saved = files.map((file) => [file, fs.readFileSync(file, 'latin1'), fs.statSync(file).mtimeMs / 1000]);
  const env = { ...BASE };
  delete env.DFORGE_NOW;
  try {
    for (const [file, text, mtime] of saved) {
      fs.writeFileSync(file, text.replace(/\b[0-9]{10}\b/g, (n) => String(Number(n) + shift)), 'latin1');
      fs.utimesSync(file, mtime + shift, mtime + shift);
    }
    for (const [label, script, fn, shape, opts] of cases) {
      assert.deepEqual(inProcess(F.main, env, () => nodeCall(fn, shape)), REAL_CLOCK[opts.clock], `${label}: ${script} by the real clock`);
    }
  } finally {
    for (const [file, text, mtime] of saved) {
      fs.writeFileSync(file, text, 'latin1');
      fs.utimesSync(file, mtime, mtime);
    }
  }
}

function sessionCases() {
  const cases = [];
  for (const sid of ['s1', 's2', 's3', 's4', 's7', 's8', 's9', 's10', 's11', 's12', 's13', 's14', 's20', 's22', 's25', 's.x', 'é/x', '']) {
    cases.push(
      ['session_gone', `session_gone ${q(sid)}; printf '%s|%s\\n' $? "$SESSION_GONE_REASON"`, () => { const r = S.sessionGone(sid); return `${r === null ? 1 : 0}|${r ?? ''}\n`; }, 'text', { normalize: libSpelling, ...clock(`session_gone ${sid}`) }],
      ['session_dead', `session_dead ${q(sid)}; printf '%s|%s\\n' $? "$SESSION_GONE_REASON"`, () => { const r = S.sessionDead(sid); return `${r.dead ? 0 : 1}|${r.reason}\n`; }, 'text', { normalize: libSpelling, ...clock(`session_dead ${sid}`) }],
      ['ar_run_live', `ar_run_live ${q(sid)}`, () => S.arRunLive(sid), 'bool', { normalize: libSpelling, ...clock(`ar_run_live ${sid}`) }],
      ['session_beat_age', `session_beat_age ${q(sid)}`, () => S.sessionBeatAge(sid), 'found', { normalize: libSpelling }],
      ['ar_beat_age', `ar_beat_age ${q(sid)}`, () => S.arBeatAge(sid), 'found', { normalize: libSpelling }],
      ['session_beat_file', `session_beat_file ${q(sid)}`, () => S.sessionBeatFile(sid), 'line'],
      ['session_transcript', `session_transcript ${q(sid)}`, () => S.sessionTranscript(sid), 'found'],
      ['ar_transcript', `ar_transcript ${q(sid)}`, () => S.arTranscript(sid), 'found'],
      ['_session_safe', `_session_safe ${q(sid)}`, () => S.sessionSafe(sid), 'raw'],
      ['ar_binding_file', `ar_binding_file ${q(sid)}`, () => S.arBindingFile(sid), 'line'],
      ['ar_seen_ok', `ar_seen_ok ${q(sid)}`, () => S.arSeenOk(sid), 'bool'],
      ...['primary', 'nonce', 'at'].map((key) => ['ar_binding_get', `ar_binding_get ${q(sid)} ${key}`, () => S.arBindingGet(sid, key), 'line']),
    );
  }
  for (const sid of ['s18', 's19', 's21', 's6']) {
    cases.push(['ar_seen_ok', `ar_seen_ok ${sid}`, () => S.arSeenOk(sid), 'bool'],
      ['ar_binding_get', `ar_binding_get ${sid} primary`, () => S.arBindingGet(sid, 'primary'), 'line']);
  }
  for (const [sid, runfile = ''] of [['sd1'], ['sd2'], ['sd3'], ['sd4'], ['sd5'], ['sd6'], ['sd7', F.orphanOld], ['sd7', F.orphanNew], ['sd7', ''], ['s8', F.orphanOld], ['', F.orphanOld]]) {
    const name = runfile === F.orphanOld ? ' old' : runfile === F.orphanNew ? ' new' : '';
    cases.push(['session_dead', `session_dead ${q(sid)} ${q(runfile)}; printf '%s|%s\\n' $? "$SESSION_GONE_REASON"`, () => { const r = S.sessionDead(sid, runfile); return `${r.dead ? 0 : 1}|${r.reason}\n`; }, 'text', { normalize: libSpelling, ...clock(`session_dead ${sid}${name}`) }]);
  }
  for (const s of [0, 1, 59, 60, 3599, 3600, 86399, 86400, 200000, -5]) {
    cases.push(['session_age_text', `session_age_text ${s}`, () => S.sessionAgeText(s), 'line']);
  }
  return cases;
}

function pathCases() {
  const runs = `${F.main}/.dforge/sdd/auto-run`;
  const cases = [];
  for (const file of [F.a, `${runs}/g.json`, `${runs}/bad.json`, `${runs}/k.json`, F.legacy, `${runs}/c.json`]) {
    cases.push(['_ar_run_id', `_ar_run_id ${q(file)}`, () => S.arRunId(file), 'line']);
  }
  // A blocker's file has parsed, so jq's own parse error never reaches a caller.
  for (const file of [F.a, `${runs}/g.json`, `${runs}/k.json`, F.legacy, `${runs}/c.json`, `${runs}/null.json`]) {
    for (const rule of ['b', 'c']) cases.push(['ar_refusal', `ar_refusal ${rule} ${q(file)} || exit 1`, () => S.arRefusal(rule, file), 'found']);
  }
  // A file the shell cannot open prints bash's own redirect error.
  for (const file of [`${tmp}/x/auto-run/sub/y.json`, `${tmp}/x/auto-run/.json`, `${tmp}/x/plain.json`]) {
    write(file, '{}\n');
    cases.push(['_ar_run_id', `_ar_run_id ${q(file)}`, () => S.arRunId(file), 'line']);
  }
  for (const file of [F.a, F.legacy, `${runs}/sub/x.json`, 'x.json', 'a/x.json', '/x.json', 'p/.dforge/sdd/auto-run/a.json', '']) {
    cases.push(['_ar_file_primary', `_ar_file_primary ${q(file)}`, () => S.arFilePrimary(file), 'line']);
  }
  const pairs = [[F.main, F.main], [F.main, `${F.main}/`], [F.main, F.wt], [F.main, `${F.wt}/..`], ['', F.main], [F.main, ''], [F.main, `${tmp}/nowhere`], [`${F.main}/./`, F.main]];
  if (F.link) pairs.push([F.main, F.link]);
  for (const [a, b] of pairs) cases.push(['ar_same_checkout', `ar_same_checkout ${q(a)} ${q(b)}`, () => S.arSameCheckout(a, b), 'bool']);
  const raw = [
    { file: 'f1', id: 'x', ledgerLookup: true, plan: 'docs/dforge/plans/2026-01-01-p.md', workspace: null },
    { file: 'f2', ledgerLookup: true, plan: '\tdocs/dforge/plans/2026-01-01-q.md\t', workspace: null },
    { file: 'f3', ledgerLookup: true, plan: 'docs/dforge/plans/none.md', workspace: null },
    { file: 'f4', ledgerLookup: false, plan: 'docs/dforge/plans/2026-01-01-p.md', workspace: null },
  ];
  cases.push(['_ar_runs_ledgers', `_ar_runs_ledgers ${q(F.main)} ${q(JSON.stringify(raw))}`, () => S.arRunsLedgers(F.main, structuredClone(raw)), 'json']);
  cases.push(['ar_plugin_version', 'ar_plugin_version', () => S.arPluginVersion(), 'line']);
  const blockers = [[F.main, 'in-place'], [F.main, 'worktree'], [F.wt, 'worktree'], [F.wt, 'worktree', F.a], [F.wt2, 'worktree'], [F.wt2, 'in-place']];
  for (const [checkout, iso, except = ''] of blockers) {
    cases.push(['ar_blockers', `ar_blockers ${q(checkout)} ${iso} ${q(except)}`, () => S.arBlockers(checkout, iso, except), 'lines']);
  }
  return cases;
}

function stateCases() {
  const cases = [];
  for (const sid of ['s1', 's2', 's4', 's5', 's7', 's8', 's9', 's10', 's11', 'none']) {
    cases.push(
      ['ss_file', `ss_file ${sid}`, () => S.ssFile(sid), 'line', { lib: 'session-state' }],
      ['_ss_id', `_ss_id ${q(`${sid}/é`)}`, () => S.ssId(`${sid}/é`), 'raw', { lib: 'session-state' }],
      ['_ss_stamp', `_ss_stamp ${sid}`, () => S.ssStamp(sid), 'raw', { lib: 'session-state' }],
      ['ss_window', `ss_window ${sid}`, () => S.ssWindow(sid)?.window ?? null, 'found', { lib: 'session-state' }],
      ['ss_launches', `ss_launches ${sid} /t`, () => S.ssLaunches(sid, '/t'), 'lines', { lib: 'session-state' }],
      ...['window', 'model', 'launches'].map((reader) =>
        ['_ss_read', `_ss_read ${sid} ${reader}; _ss_read ${sid} ${reader}`, () => [S.ssRead(sid, reader), S.ssRead(sid, reader)],
          'ssTwice', { lib: 'session-state' }]),
    );
  }
  cases.push(['_ss_log', '_ss_log s1 r why; _ss_log s1 r why; _ss_log s2 r "two words"', () => { S.ssLog('s1', 'r', 'why'); S.ssLog('s1', 'r', 'why'); S.ssLog('s2', 'r', 'two words'); return 0; }, 'status', { lib: 'session-state' }]);
  return cases;
}

shapes.ssTwice = ([a, b]) => {
  const one = (v) => (v === null ? { out: '', status: 1 } : { out: v.map((l) => `${l}\n`).join(''), status: 0 });
  return { stdout: one(a).out + one(b).out, status: one(b).status };
};

// Cases that write: run state, workspace, the log, the binding.
function writeCases() {
  const update = (state) => {
    state.phase = 'final';
    state.n = 1;
    return state;
  };
  const runs = `${F.main}/.dforge/sdd/auto-run`;
  return [
    ['ar_update', `ar_update '.phase = "final" | .n = 1'`, () => S.arUpdate(update), 'status', {}, F.main, { AR_SESSION: 's1' }],
    ['ar_update', `ar_update '.phase = "final" | .n = 1'`, () => S.arUpdate(update), 'status', {}, F.wt, { AR_SESSION: 's6' }],
    ['ar_update', `ar_update '.phase = "final" | .n = 1'`, () => S.arUpdate(update), 'status', {}, F.main, { AR_SESSION: 'none' }],
    ['ar_update', `ar_update '.phase = "final" | .n = 1'`, () => S.arUpdate(update), 'status', {}, F.main, { AR_SESSION: 's1', AR_RUN_FILE: `${runs}/b.json`, AR_RUN_FILE_SESSION: 's1' }],
    ['ar_write', `AR_RUN_SEEN=zz ar_write ${q(F.a)} '.n = 2'`, () => S.arWrite(F.a, (s) => ({ ...s, n: 2 }), 'zz'), 'status', {}, F.main, { AR_SESSION: 's1' }],
    ['ar_write', `AR_RUN_SEEN=a ar_write ${q(F.a)} '.n = 2'`, () => S.arWrite(F.a, (s) => ({ ...s, n: 2 }), 'a'), 'status', {}, F.main, { AR_SESSION: 's1' }],
    ['ar_write', `ar_write ${q(`${runs}/g.json`)} '.n = 2'`, () => S.arWrite(`${runs}/g.json`, (s) => ({ ...s, n: 2 })), 'status', {}, F.main, { AR_SESSION: 's9', AR_RUN_SEEN: 'q' }],
    ['ar_write_ok', `ar_write_ok ${q(F.a)}`, () => S.arWriteOk(F.a), 'status', {}, F.main, { AR_SESSION: 's2' }],
    ['ar_write_ok', `ar_write_ok ${q(`${runs}/bad.json`)}`, () => S.arWriteOk(`${runs}/bad.json`), 'status', {}, F.main, { AR_SESSION: 's1' }],
    ['ar_write_ok', `ar_write_ok ${q(F.legacy)}`, () => S.arWriteOk(F.legacy), 'status', {}, F.main, { AR_SESSION: 's7', AR_RUN_SEEN: 'x' }],
    ['ar_put', `ar_put ${q(F.a)} '.x = $v' --arg v "a\\"b"`, () => S.arPut(F.a, (s) => { s.x = 'a"b'; return s; }), 'status', {}, F.main],
    ['ar_put', `ar_put ${q(`${runs}/bad.json`)} '.x = 1'`, () => S.arPut(`${runs}/bad.json`, (s) => ({ ...s, x: 1 })), 'status', {}, F.main],
    ['ar_create', `ar_create ${q(`${runs}/new.json`)} --arg s "x\u007fy" '{a: 1, s: $s, l: [], o: {}, n: null}'`,
      () => S.arCreate(`${runs}/new.json`, { a: 1, s: 'x\u007fy', l: [], o: {}, n: null }), 'status', {}, F.main],
    ['ar_log', `ar_log note "$(printf 'a\\tb\\nc\\r')"`, () => S.arLog('note', 'a\tb\nc\r'), 'status', {}, F.main, { AR_SESSION: 's1' }],
    ['ar_log', 'ar_log none', () => S.arLog('none'), 'status', {}, F.main, { AR_SESSION: 'nobody' }],
    ['ar_log', 'ar_log bind x', () => S.arLog('bind', 'x'), 'status', {}, F.main, { AR_SESSION: 's6' }],
    ['_ar_log_to', `_ar_log_to ${q(F.legacy)} ev d; _ar_log_to ${q(`${runs}/bad.json`)} ev`,
      () => { S.arLogTo(F.legacy, 'ev', 'd'); return S.arLogTo(`${runs}/bad.json`, 'ev'); }, 'status', {}, F.wt],
    ['ar_dir_locked', 'ar_dir_locked true', () => S.arDirLocked(() => 0), 'status', {}, F.norun],
    ['ar_dir_locked', 'ar_dir_locked false', () => S.arDirLocked(() => 1), 'status', {}, F.main],
    ['ar_dir_locked', 'AR_LOCK_PRIMARY=$1 ar_dir_locked true', () => S.arDirLocked(() => 0, { lockPrimary: F.norun }), 'status', {}, F.outside, {}, [F.norun]],
    ['ar_dir_locked', 'ar_dir_locked true', () => S.arDirLocked(() => 0), 'status', {}, F.outside],
    ['ar_settle_workspace', 'ar_settle_workspace 1', () => S.arSettleWorkspace('1'), 'status', {}, F.wt, { AR_SESSION: 's1' }],
    ['ar_settle_workspace', 'ar_settle_workspace 1', () => S.arSettleWorkspace('1'), 'status', {}, F.main, { AR_SESSION: 's1' }],
    ['ar_settle_workspace', 'ar_settle_workspace 0', () => S.arSettleWorkspace('0'), 'status', {}, F.main, { AR_SESSION: 's1' }],
    ['ar_settle_workspace', 'ar_settle_workspace 1', () => S.arSettleWorkspace('1'), 'status', {}, F.main, { AR_SESSION: 's15' }],
    ['ar_settle_workspace', 'ar_settle_workspace 1', () => S.arSettleWorkspace('1'), 'status', {}, F.wt2, { AR_SESSION: 's15' }],
    ['ar_settle_workspace', 'ar_settle_workspace 1', () => S.arSettleWorkspace('1'), 'status', {}, F.wt, { AR_SESSION: 's15' }],
    ['ar_settle_workspace', 'ar_settle_workspace 1', () => S.arSettleWorkspace('1'), 'status', {}, F.main, { AR_SESSION: 's2' }],
    ['ar_settle_workspace', 'ar_settle_workspace 1', () => S.arSettleWorkspace('1'), 'status', {}, F.outside, { AR_SESSION: 's1' }],
    ['_ar_record_workspace', `AR_LOCK_PRIMARY=${q(F.main)} _ar_record_workspace ${q(F.i)} ${q(F.wt)}`,
      () => S.arRecordWorkspace(F.i, F.wt, { lockPrimary: F.main }), 'status', {}, F.wt2, { AR_SESSION: 's15' }],
    ['_ar_record_workspace', `_ar_record_workspace ${q(F.i)} ${q(F.wt2)}`, () => S.arRecordWorkspace(F.i, F.wt2), 'status', {}, F.wt2, { AR_SESSION: 's15' }],
    ['ar_enter_final', 'ar_enter_final', () => S.arEnterFinal(), 'status', {}, F.wt, { AR_SESSION: 's1' }],
    ['ar_enter_final', 'ar_enter_final', () => S.arEnterFinal(), 'status', {}, F.main, { AR_SESSION: 's1' }],
    ['ar_enter_final', 'ar_enter_final', () => S.arEnterFinal(), 'status', {}, F.main, { AR_SESSION: 's16' }],
    ['ar_enter_final', 'ar_enter_final', () => S.arEnterFinal(), 'status', {}, F.main, { AR_SESSION: 's2' }],
    ['ar_enter_final', 'ar_enter_final', () => S.arEnterFinal(), 'status', {}, F.main, { AR_SESSION: 's23' }],
    ['ar_version_check', 'ar_version_check; ar_version_check', () => { S.arVersionCheck(); S.arVersionCheck(); return 0; }, 'status', {}, F.main, { AR_SESSION: 's1' }],
    ['ar_version_check', 'ar_version_check', () => { S.arVersionCheck(); return 0; }, 'status', {}, F.main, { AR_SESSION: 's1', AR_VERSION_CHECKED: '1' }],
    ['ar_version_check', 'ar_version_check', () => { S.arVersionCheck(); return 0; }, 'status', {}, F.main, { AR_SESSION: 's2' }],
    ['ar_bound', 'ar_bound', () => S.arBound(), 'bool', {}, F.main, { AR_SESSION: 's1', DFORGE_FAIL_AT: 'ar-state-read' }],
    ['ar_bound', 'ar_bound', () => S.arBound(), 'bool', {}, F.main, { AR_SESSION: 's2', AR_RUN_FILE: F.a, AR_RUN_FILE_SESSION: 's2' }],
    ['ar_binding_around', `ar_binding_around s1 ${q(F.main)} true`, () => S.arBindingAround('s1', F.main, () => 0), 'status', {}, F.main, { DFORGE_BIND_WAIT: '0' }],
    ['ar_binding_around', `ar_binding_around s30 ${q(F.main)} true`, () => S.arBindingAround('s30', F.main, () => 0), 'status', {}, F.main, { DFORGE_BIND_WAIT: '00' }],
    ['ar_binding_around', `ar_binding_around s31 ${q(F.main)} true`, () => exited(() => S.arBindingAround('s31', F.main, () => 0)), 'status',
      { normalize: (shell, node) => {
        [shell, node].forEach((side) => { libSpelling(side); nonceFree(side); });
      } }, F.main, { DFORGE_BIND_WAIT: '08' }],
    ...['n1', 'newer'].map((nonce) => ['_ar_binding_rollback', `_ar_binding_rollback "$HOME/.claude/dforge/sessions/run/s1.json" ${nonce} ''`,
      () => S.arBindingRollback(`${F.home}/.claude/dforge/sessions/run/s1.json`, nonce, ''), 'status', {}, F.main]),
  ];
}

test('diff: run paths, state and blockers read as the shell reads them', () => {
  for (const [cwd, sessions] of [[F.main, SESSIONS], [F.wt, ['s1', 's6', 's15']], [F.other, ['s1', 's6']], [F.norun, ['s6', '']], [F.outside, ['s1']]]) {
    compareMany(checkoutCases(), cwd, { AR_SESSION: 's1' });
    for (const sid of sessions) {
      const keys = sid === 's1' || sid === 's9' ? readCases.defaultKeys : ['phase', 'workspace', 'runId'];
      compareMany(sessionReadCases(keys), cwd, { AR_SESSION: sid || undefined });
    }
  }
  const arPath = readCases().filter(([label]) => label === 'ar_path');
  compareMany(arPath, F.main, { AR_SESSION: 's6', AR_RESOLVE: 'local' });
  compareMany(arPath, F.main, { CLAUDE_CODE_SESSION_ID: 's2' });
  const blockers = pathCases().filter(([label]) => label === 'ar_blockers');
  compareMany(pathCases(), F.main, { AR_SESSION: 's15' });
  compareMany(blockers, F.main, { AR_SESSION: 's2' });
  compareMany(blockers, F.outside, { AR_SESSION: 's15' });
  compareMany(blockers, F.outside, { AR_SESSION: 's15', AR_LOCK_PRIMARY: F.main });
});

test('diff: sessions, their beats, transcripts and bindings', () => {
  const cases = sessionCases();
  compareMany(cases.filter(([, , , , opts]) => !opts?.clock), F.main);
  byRealClock(cases.filter(([, , , , opts]) => opts?.clock));
});

test('diff: the session state file', () => {
  for (const tz of ['UTC', 'Asia/Kathmandu']) {
    for (const cwd of [F.main, F.outside]) for (const c of stateCases()) compare(c, cwd, { TZ: tz });
  }
});

test('diff: writes leave the same files', () => {
  for (const [label, script, fn, shape, opts, cwd, extra = {}, args = []] of writeCases()) {
    compare([label, args.length ? `set -- ${args.map(q).join(' ')}; ${script}` : script, fn, shape, opts], cwd, extra);
  }
});

test('diff: a binding write prints the nonce it writes', () => {
  const file = `${F.home}/.claude/dforge/sessions/run/s40.json`;
  // The nonce holds the writer's pid and a counter, which differ by design.
  const written = (printed) => {
    const nonce = printed.trim();
    const text = fs.readFileSync(file, 'utf8');
    const mode = fs.statSync(file).mode & 0o777;
    fs.rmSync(file);
    assert.match(nonce, new RegExp(`^${NOW}-[0-9]+-[0-9]+$`));
    assert.equal(text, json({ primary: F.main, nonce, at: NOW }));
    return { nonce: nonce.replace(/-[0-9]+-[0-9]+$/, '-<PID>-<N>'), file: text.replace(nonce, '<NONCE>'), ...(!win32 && { mode }) };
  };
  const node = written(inProcess(F.main, BASE, () => S.arBindingWrite('s40', F.main)));
  T.check({ id: canonical(`ar_binding_write: ar_binding_write s40 ${F.main}`, CTX()), fn: 'ar_binding_write', node: canonical(node, CTX()) });
  assert.deepEqual(fs.readdirSync(`${F.home}/.claude/dforge/sessions/run`).filter((n) => n.startsWith('s40')), []);
});

test('diff: every listed function has a case', () => {
  const covered = new Set([...readCases(), ...sessionCases(), ...pathCases(), ...stateCases(), ...writeCases()].map(([label]) => label)
    .concat(['ar_binding_write']));
  assert.deepEqual(FUNCTIONS.filter((name) => !covered.has(name)), []);
});

// The library line a shell error text cites, read from the shell file: it must
// still hold the arithmetic the module's octalError names, or the line moved.
function citedLine(stderr) {
  const m = /\/scripts\/lib\/([^/]+\.sh): line ([0-9]+): /.exec(stderr);
  assert.ok(m, `no library line in ${JSON.stringify(stderr)}`);
  return fs.readFileSync(`${LIB_NATIVE}${m[1]}`, 'utf8').split('\n')[Number(m[2]) - 1];
}

test('octal error lines', () => {
  const sites = [
    ['session_beat_age so1', () => S.sessionBeatAge('so1'), 'found', '$(( $(dr_now) - beat ))'],
    [`session_dead so2; printf '%s|%s\\n' $? "$SESSION_GONE_REASON"`, () => exited(() => S.sessionDead('so2')), 'status',
      '$(( $(date +%s) - ended ))'],
  ];
  for (const [script, fn, shape, arithmetic] of sites) {
    let cited = '';
    compare([script.split(' ')[0], script, fn, shape, { normalize: (shell, node) => { libSpelling(shell); cited = node.stderr; } }], F.main);
    assert.ok(citedLine(cited).includes(arithmetic), `${script}: ${cited}`);
  }
});

test('log-impl: the start row the module writes names node as its implementation', () => {
  const log = `${F.main}/.dforge/sdd/auto-run-log.tsv`;
  const saved = tree(WATCHED());
  const spec = 'docs/dforge/specs/s.md';
  const env = { ...BASE, AR_SESSION: 's1' };
  let shell;
  if (T.shell) {
    shellCall('auto-run', 'eval', [`set -uo pipefail; ar_log start "${spec} impl=sh version=$(ar_plugin_version)"`], { cwd: F.main, env: { ...env, PWD: F.main } });
    shell = { row: fs.readFileSync(log, 'utf8').replace(' impl=sh ', ' impl=node ') };
    restore(WATCHED(), saved);
  }
  assert.equal(inProcess(F.main, env, () => S.arLogStart(spec)), 0);
  const nodeRow = fs.readFileSync(log, 'utf8');
  restore(WATCHED(), saved);
  const cols = nodeRow.replace(/\n$/, '').split('\t');
  assert.equal(cols.length, 6);
  assert.equal(cols[1], 'start');
  assert.match(cols[4], /^docs\/dforge\/specs\/s\.md impl=node version=[0-9]+\.[0-9]+\.[0-9]+/);
  T.check({ id: canonical(`log-impl: ar_log start ${spec} in ${F.main}`, CTX()), fn: 'ar_log', node: canonical({ row: nodeRow }, CTX()), shell: shell && canonical(shell, CTX()) });
});

// A child process taking ar_update's lock: the shell sourcing lib/auto-run.sh,
// or node through the bash launcher, as the wrapper starts it.
function child(command, args, env, cwd) {
  return new Promise((resolve) => {
    const proc = spawn(command, args, { cwd, env, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk) => (stderr += chunk));
    proc.on('close', (status) => resolve({ status, stderr }));
  });
}

const waitFor = async (file) => {
  for (let i = 0; i < 600 && !fs.existsSync(file); i++) await new Promise((r) => setTimeout(r, 50));
  return fs.existsSync(file);
};

test('update-race: 50 shell and 50 node updates of one run lose none and leave valid JSON', async () => {
  const repo = `${tmp}/race`;
  fs.mkdirSync(repo);
  git(repo, 'init', '-q');
  const file = `${repo}/.dforge/sdd/auto-run/r.json`;
  write(file, json({ runId: 'r', active: true, session: 'sr', n: 0, by: [] }));
  const env = { ...BASE, AR_SESSION: 'sr' };
  const go = `${tmp}/race.go`;
  const writer = `${tmp}/race-writer.mjs`;
  write(writer, `import fs from 'node:fs';
import { arUpdate } from ${JSON.stringify(MODULE)};
const [go, count, tag] = process.argv.slice(2);
const tick = new Int32Array(new SharedArrayBuffer(4));
while (go && !fs.existsSync(go)) Atomics.wait(tick, 0, 0, 10);
for (let i = 0; i < Number(count); i++) {
  const status = arUpdate((s) => { s.n += 1; s.by.push(tag); return s; });
  if (status !== 0) process.exit(status);
}
`);
  const shellLoop = `set -uo pipefail; . "$1/auto-run.sh"; while [ ! -e "$2" ]; do sleep 0.01; done
for ((i = 0; i < $3; i++)); do ar_update '.n += 1 | .by += ["sh"]' || exit 1; done`;
  const results = await Promise.all([
    child('bash', ['-c', shellLoop, '_', LIB, go, '50'], env, repo),
    child('bash', [LAUNCH, writer, go, '50', 'node'], env, repo),
    (async () => {
      await new Promise((r) => setTimeout(r, 200));
      fs.writeFileSync(go, '');
    })(),
  ]);
  assert.deepEqual(results.slice(0, 2), [{ status: 0, stderr: '' }, { status: 0, stderr: '' }]);
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(state.n, 100);
  assert.deepEqual([state.by.filter((t) => t === 'sh').length, state.by.filter((t) => t === 'node').length], [50, 50]);
  assert.deepEqual(fs.readdirSync(`${repo}/.dforge/sdd/auto-run`).filter((n) => n.startsWith('r.json.') && n !== 'r.json.lock'), []);

  // Either side paused inside its update, under the lock: the other waits for
  // it, so neither write is lost.
  for (const [first, second] of [['sh', 'node'], ['node', 'sh']]) {
    const pause = `${tmp}/pause-${first}`;
    const paused = { ...env, DFORGE_PAUSE_AT: 'ar-update-locked', DFORGE_PAUSE_DIR: pause };
    const start = (side, sideEnv) => (side === 'sh'
      ? child('bash', ['-c', shellLoop, '_', LIB, file, '1'], sideEnv, repo)
      : child('bash', [LAUNCH, writer, '', '1', 'node'], sideEnv, repo));
    const held = start(first, paused);
    assert.ok(await waitFor(`${pause}/ar-update-locked.reached`), `${first} reached ar-update-locked`);
    const before = fs.readFileSync(file, 'utf8');
    const waiting = start(second, env);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(fs.readFileSync(file, 'utf8'), before, `${second} wrote while ${first} held the run's lock`);
    fs.writeFileSync(`${pause}/ar-update-locked.go`, '');
    assert.deepEqual(await Promise.all([held, waiting]), [{ status: 0, stderr: '' }, { status: 0, stderr: '' }]);
  }
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).n, 104);
});

test('a run-state write that cannot make or move its temporary file says why, as mktemp and mv do', (t) => {
  const dir = slash(fs.mkdtempSync(`${os.tmpdir()}/core-write-`));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = `${dir}/run.json`;
  const errors = [];
  t.mock.method(process.stderr, 'write', (text) => {
    errors.push(String(text));
    return true;
  });
  const open = t.mock.method(fs, 'openSync', () => {
    throw Object.assign(new Error('read-only'), { code: 'EROFS' });
  });
  assert.equal(S.arCreate(file, { a: 1 }), 1);
  open.mock.restore();
  fs.writeFileSync(file, '{"a":1}\n');
  const rename = t.mock.method(fs, 'renameSync', () => {
    throw Object.assign(new Error('full'), { code: 'ENOSPC' });
  });
  assert.equal(S.arPut(file, (s) => s), 1);
  rename.mock.restore();
  t.mock.restoreAll();
  const tmp = /^mv: cannot move '([^']*)' to /.exec(errors[1] ?? '')?.[1] ?? '';
  assert.match(tmp, /\/run\.json\.[A-Za-z0-9]{6}$/);
  assert.deepEqual(errors, [
    `mktemp: failed to create file via template '${file}.XXXXXX': Read-only file system\n`,
    `mv: cannot move '${tmp}' to '${file}': No space left on device\n`,
  ]);
  assert.deepEqual(fs.readdirSync(dir), ['run.json'], 'the temporary file is gone');
  assert.equal(fs.readFileSync(file, 'utf8'), '{"a":1}\n');
});

test('the plugin root is spelled as the wrapper passed it, when its native half names this root', () => {
  const root = LIB.replace(/\/scripts\/lib\/$/, '');
  const spelled = (value) => execFileSync(process.execPath, ['--input-type=module', '-e',
    `import { arPluginRoot } from ${JSON.stringify(MODULE)}; process.stdout.write(arPluginRoot());`],
  { env: { ...process.env, DFORGE_ROOT_SPELLED: value }, encoding: 'utf8', timeout: 30_000 });
  assert.equal(spelled(`/tmp/tmp.x/dforge\n${root}`), '/tmp/tmp.x/dforge');
  assert.equal(spelled(`/tmp/tmp.x/dforge\n${root}-other`), S.arPluginRoot());
  assert.equal(spelled(''), S.arPluginRoot());
});

// Node-only checks moved from the shell suites when ar_beat_age and
// ar_binding_around went with the shell body of auto-run. Each runs in a
// child node with its own HOME, as the shell checks ran in a subshell.
function sessionChild(body, env) {
  const base = { ...process.env };
  for (const key of ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_SESSION_ID', 'AR_SESSION', 'DFORGE_NOW', 'DFORGE_BIND_WAIT']) delete base[key];
  return execFileSync(process.execPath, ['--input-type=module', '-e', `import fs from 'node:fs';\nimport * as S from ${JSON.stringify(MODULE)};\n${body}`], {
    env: { ...base, ...env },
    encoding: 'utf8',
    timeout: 60000,
  });
}

test('auto-run.test.sh: heartbeat ages (Node)', async (t) => {
  const home = fs.mkdtempSync(`${os.tmpdir()}/beat-age-`);
  const now = 1796000000;
  const ageOf = (ago) => {
    fs.mkdirSync(`${home}/.claude/dforge/sessions/cockpit`, { recursive: true });
    fs.writeFileSync(`${home}/.claude/dforge/sessions/cockpit/s-4`, `${now - ago}\n`);
    return sessionChild("process.stdout.write(String(S.arBeatAge('s-4') ?? 'fails'));", { HOME: home, DFORGE_NOW: String(now) });
  };
  for (const [name, ago, want] of [
    ['a heartbeat 180 seconds old: age 180', 180, '180'],
    ['a heartbeat 5 seconds ahead (clock skew): age 0', -5, '0'],
    ['a heartbeat 180 seconds ahead: age 0', -180, '0'],
    ['a heartbeat 181 seconds ahead: no age', -181, 'fails'],
  ]) {
    await t.test(name, () => assert.equal(ageOf(ago), want));
  }
  fs.rmSync(home, { recursive: true, force: true });
});

test('binding: a failed call keeps a newer binding', async () => {
  const home = fs.mkdtempSync(`${os.tmpdir()}/binding-around-`);
  const primary = fs.mkdtempSync(`${os.tmpdir()}/binding-primary-`);
  const run = `${home}/.claude/dforge/sessions/run`;
  const env = { ...process.env, HOME: home };
  for (const key of ['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_SESSION_ID', 'AR_SESSION', 'DFORGE_NOW', 'DFORGE_BIND_WAIT']) delete env[key];
  // The command rewrites the binding, as a newer write of the same session's
  // does, and fails: the rollback leaves the newer one.
  const body = `import fs from 'node:fs';
import * as S from ${JSON.stringify(MODULE)};
const rc = S.arBindingAround('s-b9', ${JSON.stringify(primary)}, () => {
  fs.writeFileSync(${JSON.stringify(`${run}/s-b9.json`)}, JSON.stringify({ primary: ${JSON.stringify(primary)}, nonce: 'newer', at: 0 }) + '\\n');
  return 1;
});
process.stdout.write(String(rc));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', body], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  // The cockpit's echo of the binding it sees.
  const echo = setInterval(() => {
    try {
      const b = JSON.parse(fs.readFileSync(`${run}/s-b9.json`, 'utf8'));
      if (b.nonce !== 'newer') fs.writeFileSync(`${run}/s-b9.seen`, JSON.stringify({ primary: b.primary, nonce: b.nonce }));
    } catch {}
  }, 20);
  await new Promise((resolve) => child.on('close', resolve));
  clearInterval(echo);
  assert.equal(`${out}|${JSON.parse(fs.readFileSync(`${run}/s-b9.json`, 'utf8')).nonce}`, '1|newer');
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(primary, { recursive: true, force: true });
});

// V5: a Codex session never beats, so its rollout's last write is its only
// liveness signal, read against max(240, ceil((heavyRunWait + 3720) / 60))
// minutes. Each row runs in a child node with its own HOME.
const CODEX_ID = '01a26311-86ea-7981-be5e-5a68b06793e1';
const CONFIG = slash(fileURLToPath(new URL('../../../plugins/dforge/scripts/dforge-config', import.meta.url)));
function codexHome() {
  return slash(fs.realpathSync(fs.mkdtempSync(`${os.tmpdir()}/codex-live-`)));
}
function rollout(root, day, minutesAgo, id = CODEX_ID) {
  const file = `${root}/sessions/${day}/rollout-${day.replace(/\//g, '-')}T00-00-00-${id}.jsonl`;
  const at = Date.now() / 1000 - minutesAgo * 60;
  fs.mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  fs.writeFileSync(file, '{}\n');
  fs.utimesSync(file, at, at);
}
function codexLiveness(home, { runfile = '', codexHome = '' } = {}) {
  const sid = `codex-${CODEX_ID}`;
  return JSON.parse(sessionChild(`process.stdout.write(JSON.stringify([S.sessionGone(${JSON.stringify(sid)}), S.sessionDead(${JSON.stringify(sid)}, ${JSON.stringify(runfile)})]));`,
    { HOME: home, CODEX_HOME: codexHome }));
}
function agedFile(file, hoursAgo) {
  const at = Date.now() / 1000 - hoursAgo * 3600;
  fs.writeFileSync(file, '{}\n');
  fs.utimesSync(file, at, at);
  return file;
}

test('A1: an idle Codex rollout reads gone', () => {
  const home = codexHome();
  try {
    rollout(`${home}/.codex`, '2026/12/10', 241);
    assert.deepEqual(codexLiveness(home), ['no beat, rollout idle 4h', { dead: true, reason: 'no beat, rollout idle 4h' }]);
    rollout(`${home}/elsewhere`, '2026/12/10', 241);
    fs.rmSync(`${home}/.codex`, { recursive: true, force: true });
    assert.deepEqual(codexLiveness(home, { codexHome: `${home}/elsewhere` }), ['no beat, rollout idle 4h', { dead: true, reason: 'no beat, rollout idle 4h' }], 'CODEX_HOME names the sessions tree');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('A2: a 90-minute rollout and a missing one read live', () => {
  const home = codexHome();
  try {
    rollout(`${home}/.codex`, '2026/12/10', 90);
    assert.deepEqual(codexLiveness(home), [null, { dead: false, reason: '' }], 'a rollout written 90 minutes ago');
    rollout(`${home}/.codex`, '2026/12/09', 600);
    assert.deepEqual(codexLiveness(home), [null, { dead: false, reason: '' }], 'the newest day directory decides');
    fs.rmSync(`${home}/.codex`, { recursive: true, force: true });
    rollout(`${home}/.codex`, '2026/12/11', 600, '01a26311-0000-0000-0000-000000000000');
    const runfile = agedFile(`${home}/run.json`, 25);
    assert.deepEqual(codexLiveness(home, { runfile }), [null, { dead: true, reason: 'orphan run file' }], 'no rollout: live to sessionGone, the orphan rule for sessionDead');
    assert.deepEqual(codexLiveness(home, { runfile: agedFile(runfile, 1) }), [null, { dead: false, reason: '' }], 'no rollout and a fresh run file');
    for (let d = 1; d <= 31; d++) fs.mkdirSync(`${home}/.codex/sessions/2027/01/${String(d).padStart(2, '0')}`, { recursive: true });
    rollout(`${home}/.codex`, '2026/12/10', 600);
    assert.deepEqual(codexLiveness(home), [null, { dead: false, reason: '' }], 'a rollout past the newest 31 day directories is not found');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('A3: the bound follows heavyRunWait', () => {
  const home = codexHome();
  try {
    const env = { ...process.env, HOME: home };
    delete env.CLAUDE_CONFIG_DIR;
    execFileSync('bash', [CONFIG, 'set', 'heavyRunWait', '14400'], { env, encoding: 'utf8', timeout: 60000 });
    rollout(`${home}/.codex`, '2026/12/10', 300);
    assert.deepEqual(codexLiveness(home), [null, { dead: false, reason: '' }], 'idle 300 minutes, bound 302');
    rollout(`${home}/.codex`, '2026/12/10', 303);
    assert.deepEqual(codexLiveness(home), ['no beat, rollout idle 5h', { dead: true, reason: 'no beat, rollout idle 5h' }], 'idle 303 minutes, bound 302');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('A4: a non-terminal native run keeps its thread live', () => {
  const home = codexHome();
  try {
    rollout(`${home}/.codex`, '2026/12/10', 600);
    const state = `${home}/.dforge/codex-runs/k/r1/state.json`;
    fs.mkdirSync(state.slice(0, state.lastIndexOf('/')), { recursive: true });
    fs.writeFileSync(state, `${JSON.stringify({ threadId: CODEX_ID, status: 'waiting' })}\n`);
    assert.deepEqual(codexLiveness(home), [null, { dead: false, reason: '' }], 'status waiting');
    fs.writeFileSync(state, `${JSON.stringify({ threadId: CODEX_ID, status: 'complete' })}\n`);
    assert.deepEqual(codexLiveness(home), ['no beat, rollout idle 10h', { dead: true, reason: 'no beat, rollout idle 10h' }], 'status complete');
    fs.writeFileSync(state, `${JSON.stringify({ threadId: CODEX_ID, status: 'stopped' })}\n`);
    assert.equal(codexLiveness(home)[0], 'no beat, rollout idle 10h', 'status stopped');
    fs.writeFileSync(state, `${JSON.stringify({ threadId: 'another-thread', status: 'waiting' })}\n`);
    assert.equal(codexLiveness(home)[0], 'no beat, rollout idle 10h', 'a run of another thread');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('claude-only id: an Antigravity conversation never reads as a Claude session', () => {
  assert.equal(S.claudeSessionId({ ANTIGRAVITY_CONVERSATION_ID: 'a', CLAUDE_CODE_SESSION_ID: 'c1' }), '');
  assert.equal(S.claudeSessionId({ CODEX_THREAD_ID: 't1', CLAUDE_CODE_SESSION_ID: 'c1' }), 'c1');
  assert.equal(S.claudeSessionId({ CODEX_THREAD_ID: 't1' }), '');
});

test('native id rule: Antigravity, then Claude, then Codex', () => {
  assert.equal(S.nativeSessionId({ ANTIGRAVITY_CONVERSATION_ID: 'abc-1', CLAUDE_CODE_SESSION_ID: 'c1', CODEX_THREAD_ID: 't1' }), 'agy-abc-1');
  assert.equal(S.nativeSessionId({ ANTIGRAVITY_CONVERSATION_ID: 'a b', CLAUDE_CODE_SESSION_ID: 'c1' }), '', 'a malformed id never falls back');
  assert.equal(S.nativeSessionId({ CLAUDE_CODE_SESSION_ID: 'c1' }), 'c1');
  assert.equal(S.nativeSessionId({ CODEX_THREAD_ID: 't1' }), 'codex-t1');
  assert.equal(sessionChild('process.stdout.write(S.currentSessionId());', { ANTIGRAVITY_CONVERSATION_ID: 'abc-1', CLAUDE_CODE_SESSION_ID: 'c1' }), 'agy-abc-1');
  assert.equal(S.sessionHost('agy-abc'), 'antigravity');
  assert.equal(S.sessionHost('codex-t1'), 'codex');
  assert.equal(S.sessionHost('c1'), 'claude');
});

test('agy liveness: a run record that is not stopped, or a recent conversation log', () => {
  const home = codexHome();
  const gone = () => JSON.parse(sessionChild('process.stdout.write(JSON.stringify(S.sessionGone("agy-abc")));', { HOME: home }));
  const log = (product, hoursAgo = 0) => {
    const file = `${home}/.gemini/${product}/brain/abc/.system_generated/logs/transcript_full.jsonl`;
    fs.mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
    agedFile(file, hoursAgo);
  };
  try {
    log('antigravity-cli');
    assert.equal(gone(), null, 'a fresh CLI log');
    fs.rmSync(`${home}/.gemini`, { recursive: true, force: true });
    log('antigravity-ide');
    assert.equal(gone(), null, 'a fresh IDE log');
    fs.rmSync(`${home}/.gemini`, { recursive: true, force: true });
    log('antigravity', 10);
    assert.equal(gone(), 'no beat, transcript idle 10h', 'a log idle past the bound');
    fs.rmSync(`${home}/.gemini`, { recursive: true, force: true });
    assert.equal(gone(), 'no beat, no transcript', 'no log');
    const state = `${home}/.dforge/antigravity-runs/k/r/state.json`;
    fs.mkdirSync(state.slice(0, state.lastIndexOf('/')), { recursive: true });
    fs.writeFileSync(state, `${JSON.stringify({ status: 'paused', sessionId: 'abc' })}\n`);
    assert.equal(gone(), null, 'a paused run record');
    fs.writeFileSync(state, `${JSON.stringify({ status: 'stopped', sessionId: 'abc' })}\n`);
    assert.equal(gone(), 'no beat, no transcript', 'a stopped run record');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// Row 17: a window recorded under another model is not trusted. Each row
// writes session s1's state file in a fresh HOME and reads it from a fresh
// checkout, through the shell reader and the Node one.
function windowFixture() {
  const root = slash(fs.realpathSync(fs.mkdtempSync(`${os.tmpdir()}/window-`)));
  fs.mkdirSync(`${root}/repo`);
  git(`${root}/repo`, 'init', '-q');
  return { root, home: `${root}/home`, repo: `${root}/repo`, log: `${root}/repo/.dforge/session-state.log` };
}
function windowState(fx, model, window = 1000000) {
  const v = { session: 's1', updated: Date.now(), window, ...(model === undefined ? {} : { model }), partial: false };
  write(`${fx.home}/.claude/dforge/sessions/state/s1.json`, `${JSON.stringify(v)}\n`);
}
function windowRead(fx, ...model) {
  const env = caseEnv({ HOME: fx.home, TZ: 'UTC' });
  const shell = shellCall('session-state', 'ss_window', ['s1', ...model], { cwd: fx.repo, env: { ...env, PWD: fx.repo } });
  const node = inProcess(fx.repo, env, () => S.ssWindow('s1', ...model));
  return { shell: `${shell.status}:${shell.stdout}`, node };
}
function windowLogged(fx, line) {
  const logged = () => fs.existsSync(fx.log) && fs.readFileSync(fx.log, 'utf8').split('\n').some((l) => l.endsWith(line));
  const env = caseEnv({ HOME: fx.home, TZ: 'UTC' });
  fs.rmSync(fx.log, { force: true });
  shellCall('session-state', 'ss_window', ['s1', 'claude-haiku-5-5'], { cwd: fx.repo, env: { ...env, PWD: fx.repo } });
  const shell = logged();
  fs.rmSync(fx.log, { force: true });
  inProcess(fx.repo, env, () => S.ssWindow('s1', 'claude-haiku-5-5'));
  return { shell, node: logged() };
}

test('A5: a disagreeing model drops the window', () => {
  const fx = windowFixture();
  try {
    for (const m of ['claude-opus-5-5', 'opus']) {
      windowState(fx, m);
      assert.deepEqual(windowRead(fx, 'claude-haiku-5-5'), { shell: `2:${m}\n`, node: { dropped: m } }, `file model ${m}`);
      assert.deepEqual(windowLogged(fx, `model mismatch ${m} claude-haiku-5-5`), { shell: true, node: true }, `file model ${m} is logged`);
    }
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});

test('A6: agreeing models keep the window', () => {
  const fx = windowFixture();
  const kept = (window = '1000000') => ({ shell: `0:${window}\n`, node: { window } });
  try {
    for (const m of ['claude-opus-5-5', 'opus', 'claude-opus-5-5[1m]', 'default', 'claude-opus-5-5-20261101', undefined]) {
      windowState(fx, m);
      assert.deepEqual(windowRead(fx, 'claude-opus-5-5'), kept(), `file model ${m ?? 'none'}`);
    }
    windowState(fx, 'claude-haiku-5-5');
    assert.deepEqual(windowRead(fx, ''), kept(), 'MODEL empty');
    assert.deepEqual(windowRead(fx), kept(), 'no MODEL never drops');
    windowState(fx, 'claude-opus-5-5');
    assert.deepEqual(windowRead(fx, 'claude-opus-5-5-20261101'), kept(), 'MODEL with a date suffix');
    windowState(fx, 'opusplan');
    assert.deepEqual(windowRead(fx, 'claude-sonnet-5-5'), kept(), 'a file model naming no family');
    windowState(fx, 'claude-next', 400000);
    assert.deepEqual(windowRead(fx, 'claude-opus-5-5'), kept('400000'), 'claude-next');
  } finally {
    fs.rmSync(fx.root, { recursive: true, force: true });
  }
});
