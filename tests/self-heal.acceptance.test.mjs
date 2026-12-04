// Acceptance QA for "Self-heal at session start, and a doctor command"
// (docs/dforge/specs/2026-12-04-self-heal-design.md): the `test` statements
// that reach scripts are checked through scripts/auto-run, dforge-config,
// doctor, finish-lock and session-start.sh in throwaway repositories under a
// throwaway HOME. The cockpit statements (A5, A32-A38, A43) are in
// plugins/dforge/tests and plugins/dagents/tests.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PLUGINS = {
  dforge: { name: 'dforge', root: join(ROOT, 'plugins/dforge'), state: '.dforge', docs: 'docs/dforge', home: '.dforge', cfg: 'dforge-config' },
  dagents: { name: 'dagents', root: join(ROOT, 'plugins/dagents'), state: '.dagents', docs: 'docs/dagents', home: '.dagents', cfg: 'dagents-config' },
};
const version = p => JSON.parse(readFileSync(join(p.root, '.claude-plugin/plugin.json'), 'utf8')).version;
const SPEC = 'docs/dforge/specs/2026-12-01-widget-design.md';
const SID = { a: 'ownerAAAA-1111', b: 'ownerBBBB-2222', c: 'ownerCCCC-3333', d: 'ownerDDDD-4444', caller: 'callerCCCC-9999' };
const now = () => Math.floor(Date.now() / 1000);
const REAL_GIT = spawnSync('bash', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
const REAL_NODE = process.execPath;
const REAL_JQ = spawnSync('bash', ['-c', 'command -v jq'], { encoding: 'utf8' }).stdout.trim();

function cleanEnv(extra = {}) {
  const env = {};
  for (const name of ['PATH', 'LANG', 'LC_ALL', 'TMPDIR', 'TERM']) if (process.env[name] !== undefined) env[name] = process.env[name];
  return { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', ...extra };
}

// A repository on main with one commit, a HOME of its own and a git identity.
function world(t, plugin = 'dforge') {
  const p = PLUGINS[plugin];
  const dir = mkdtempSync(join(tmpdir(), 'selfheal-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = join(dir, 'home');
  const repo = join(dir, 'repo');
  for (const d of ['gc', 'gm', 'gp']) mkdirSync(join(dir, d));
  mkdirSync(home, { recursive: true });
  const base = { HOME: home, WORKFLOW_GUARD_CLAUDE_DIR: join(dir, 'gc'), WORKFLOW_GUARD_MANAGED_DIR: join(dir, 'gm'), WORKFLOW_GUARD_PROJECT_DIR: join(dir, 'gp') };
  const w = { p, dir, home, repo, env: cleanEnv(base), base };
  spawnSync('git', ['init', '-q', '-b', 'main', repo], { env: w.env, timeout: 30000 });
  spawnSync('git', ['commit', '-q', '--allow-empty', '-m', 'init'], { cwd: repo, env: w.env, timeout: 30000 });
  w.runs = join(repo, p.state, 'sdd/auto-run');
  w.beats = join(home, '.claude', p.name, 'sessions/cockpit');
  w.config = join(home, p.home, 'config.json');
  w.spec = p.name === 'dforge' ? SPEC : 'docs/dagents/specs/2026-12-01-widget-design.md';
  w.script = (name, args = [], o = {}) => spawnSync('bash', [join(p.root, 'scripts', name), ...args], { cwd: o.cwd ?? repo, env: { ...w.env, ...(o.env ?? {}) }, input: o.input ?? '', encoding: 'utf8', timeout: o.timeout ?? 120000, maxBuffer: 64 * 1024 * 1024 });
  w.ar = (session, ...args) => w.script('auto-run', session ? ['--session', session, ...args] : args);
  w.doctor = (args = [], o = {}) => w.script('doctor', args, o);
  w.cfgRun = (args = [], o = {}) => w.script(p.cfg, args, o);
  w.runFile = id => join(w.runs, `${id}.json`);
  w.read = id => JSON.parse(readFileSync(w.runFile(id), 'utf8'));
  w.active = id => w.read(id).active;
  w.run = (id, session, extra = {}) => {
    mkdirSync(w.runs, { recursive: true });
    const body = {
      active: true, session, runId: id, rebind: false, stopped: null, startedAt: '2026-12-04T10:00:00Z', spec: w.spec, plan: null, register: null,
      base: 'main', phase: 'execute', regime: 'normal', pending: null, resumePrompt: null, launch: null, failures: 0, compactions: 0, resumes: 0,
      decisions: [{ id: 'd1', question: 'Which one?', options: 'a|b', opusReason: '', task: '3' }], rulings: ['rule one'], setupDue: false, stalls: 0, stalledAt: null,
      compactionsSinceTask: 0, progressMark: null, compactionsSinceProgress: 0, totals: {}, isolation: 'in-place', branch: null, branchBase: null, carried: null,
      startCheckout: null, workspace: repo, version: version(p), root: p.root, ...extra,
    };
    writeFileSync(w.runFile(id), JSON.stringify(body, null, 2));
  };
  const safe = sid => sid.replace(/[^A-Za-z0-9]/g, '-');
  // A cockpit beat `age` seconds old; `ended` is the age of the ended marker.
  w.beat = (sid, age, { ended, raw } = {}) => {
    mkdirSync(w.beats, { recursive: true });
    const file = join(w.beats, safe(sid));
    if (raw !== undefined) writeFileSync(file, raw);
    else if (ended !== undefined) writeFileSync(file, `${now() - age}\nended ${now() - ended}\n`);
    else writeFileSync(file, `${now() - age}\n`);
    return file;
  };
  w.agedFile = (file, secondsAgo) => { const at = now() - secondsAgo; utimesSync(file, at, at); };
  w.writeConfig = value => {
    mkdirSync(join(home, p.home), { recursive: true });
    writeFileSync(w.config, typeof value === 'string' ? value : JSON.stringify(value));
  };
  w.configJson = () => JSON.parse(readFileSync(w.config, 'utf8'));
  // `auto-run resume` waits for the cockpit's echo of the run binding: this
  // stands in for the cockpit by copying each binding record to its .seen name.
  w.resumeAs = (session, id) => new Promise(resolve => {
    const child = spawn('bash', [join(p.root, 'scripts/auto-run'), '--session', session, 'resume', '--run', id], { cwd: repo, env: w.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', d => { stdout += d; }); child.stderr.on('data', d => { stderr += d; });
    const dir = join(home, '.claude', p.name, 'sessions/run');
    const echo = setInterval(() => {
      let names = [];
      try { names = readdirSync(dir).filter(n => n.endsWith('.json')); } catch { return; }
      for (const n of names) { try { writeFileSync(join(dir, n.replace(/\.json$/, '.seen')), readFileSync(join(dir, n))); } catch { /* being rewritten */ } }
    }, 40);
    const timer = setTimeout(() => child.kill('SIGKILL'), 60000);
    child.on('close', status => { clearInterval(echo); clearTimeout(timer); resolve({ status, stdout, stderr }); });
  });
  w.backups = () => readdirSync(join(home, p.home)).filter(n => /^config\.json\.\d+\.bak$/.test(n)).sort();
  return w;
}

const lines = text => text.split('\n').filter(l => l !== '');
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex');
// path -> content hash and mtime of every file under the given directories.
function snapshot(...dirs) {
  const out = new Map();
  const walk = dir => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    out.set(`${dir}/`, 'dir');
    for (const e of entries) {
      const path = join(dir, e.name);
      if (e.isDirectory()) walk(path);
      else if (e.isFile()) out.set(path, `${sha(path)}:${statSync(path).mtimeMs}`);
    }
  };
  for (const dir of dirs) walk(dir);
  return out;
}
function changed(before, after) {
  const paths = new Set([...before.keys(), ...after.keys()]);
  return [...paths].filter(path => before.get(path) !== after.get(path)).sort();
}
const runSnapshot = w => new Map([...snapshot(w.runs)].filter(([path]) => path.endsWith('.json')));

// A directory of every command on PATH except the named ones, so that a tool
// is missing without hiding the rest. `stubs` maps a name to its script.
function toolDir(w, { without = [], stubs = {} } = {}) {
  const bin = join(w.dir, `bin-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(bin);
  const skip = new Set(without);
  for (const dir of ['/usr/bin', '/bin', '/usr/local/bin', '/usr/sbin', '/sbin']) {
    let names;
    try { names = readdirSync(dir); } catch { continue; }
    for (const name of names) {
      if (skip.has(name) || name in stubs || existsSync(join(bin, name))) continue;
      try { symlinkSync(join(dir, name), join(bin, name)); } catch { /* raced */ }
    }
  }
  if (!skip.has('node') && !('node' in stubs)) symlinkSync(REAL_NODE, join(bin, 'node'));
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  return bin;
}
// A stub that appends one line to LOG on each start, then runs the real tool.
const recorder = (log, real, extra = '') => `echo "$0 $*" >> '${log}'\n${extra}\nexec '${real}' "$@"`;

// ---------------------------------------------------------------------------
// Section 1: auto-run stop --stale --dead, --run, --dry-run
// ---------------------------------------------------------------------------

test('A1: stop --stale --dead stops another session\'s run whose owner beat 30 minutes ago, prints the stop --stale lines and exits 0', t => {
  const w = world(t);
  w.run('run-a', SID.a); w.beat(SID.a, 1800);
  w.run('run-live', SID.b); w.beat(SID.b, 5);
  const r = w.ar(SID.caller, 'stop', '--stale', '--dead');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`^auto-run: stopped run-a \\(${SPEC.replace(/[.]/g, '\\.')}\\) — owner session ${SID.a} is gone`, 'm'));
  assert.ok(r.stdout.includes('pending decision: {"id":"d1","question":"Which one?","options":"a|b","opusReason":"","task":"3"}'), r.stdout);
  assert.match(r.stdout, /ruling.*rule one/);
  assert.equal(w.active('run-a'), false);
  assert.equal(w.active('run-live'), true);
});

test('A2: --dead leaves a run active whose owner beat 181 s or 29 minutes ago or whose beat is unreadable, and exits 3; plain stop --stale still stops the 181 s one', t => {
  const w = world(t);
  w.run('run-181', SID.a); w.beat(SID.a, 181);
  w.run('run-29m', SID.b); w.beat(SID.b, 29 * 60);
  w.run('run-unreadable', SID.c); w.beat(SID.c, 0, { raw: 'not a number\n' });
  const before = runSnapshot(w);
  const dead = w.ar(SID.caller, 'stop', '--stale', '--dead');
  assert.equal(dead.status, 3, dead.stdout + dead.stderr);
  assert.deepEqual(changed(before, runSnapshot(w)), [], 'no run file changed');
  for (const id of ['run-181', 'run-29m', 'run-unreadable']) assert.equal(w.active(id), true, id);
  const plain = w.ar(SID.caller, 'stop', '--stale');
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(w.active('run-181'), false);
});

test('A3: --dead stops a run whose beat file carries an ended marker 5 minutes old or more and leaves it while the marker is younger', t => {
  const w = world(t);
  w.run('run-old-marker', SID.a); w.beat(SID.a, 366, { ended: 360 });
  w.run('run-young-marker', SID.b); w.beat(SID.b, 245, { ended: 240 });
  const r = w.ar(SID.caller, 'stop', '--stale', '--dead');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(w.active('run-old-marker'), false);
  assert.equal(w.active('run-young-marker'), true);
  assert.match(w.read('run-old-marker').stopped, /ended/);
});

test('A4: no stale stop, plain, --dead or --run, stops a run owned by the calling session', t => {
  const w = world(t);
  w.run('run-mine', SID.caller);
  w.beat(SID.caller, 3600);
  w.run('run-other', SID.a); w.beat(SID.a, 3600);
  const mine = runSnapshot(w);
  for (const args of [['stop', '--stale'], ['stop', '--stale', '--dead'], ['stop', '--stale', '--run', 'run-mine'], ['stop', '--stale', '--dead', '--run', 'run-mine']]) {
    w.run('run-other', SID.a);
    const r = w.ar(SID.caller, ...args);
    assert.equal(w.active('run-mine'), true, `${args.join(' ')}\n${r.stdout}${r.stderr}`);
  }
  assert.equal(JSON.stringify(w.read('run-mine')).includes('stoppedBy'), false);
  assert.equal(w.read('run-mine').stopped, null);
  void mine;
  // the guard is the calling session, not a general refusal: another owner's run stops
  const r = w.ar(SID.caller, 'stop', '--stale', '--dead');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(w.active('run-other'), false);
  assert.equal(w.active('run-mine'), true);
  // the same owner's beat missing and its transcript missing: still not stopped by itself
  const w2 = world(t);
  w2.run('run-mine', SID.caller, { startedAt: '2026-12-04T10:00:00Z' });
  w2.agedFile(w2.runFile('run-mine'), 48 * 3600);
  w2.ar(SID.caller, 'stop', '--stale', '--dead');
  assert.equal(w2.active('run-mine'), true);
});

test('A6: a stale stop records the reason and stoppedBy, the run log carries the reason, resume clears stoppedBy and --run stops only the named run', async t => {
  const w = world(t);
  spawnSync('git', ['checkout', '-q', '-b', 'feature'], { cwd: w.repo, env: w.env });
  w.run('run-a', SID.a, { branch: 'feature' }); w.beat(SID.a, 1900);
  w.run('run-b', SID.b); w.beat(SID.b, 1900);
  const r = w.ar(SID.caller, 'stop', '--stale', '--run', 'run-a');
  assert.equal(r.status, 0, r.stderr);
  const reason = new RegExp(`^owner session ${SID.a} is gone \\(.+; stopped by session ${SID.caller.slice(0, 8)}\\)$`);
  assert.match(w.read('run-a').stopped, reason);
  assert.equal(w.read('run-a').stoppedBy, SID.caller);
  assert.equal(w.active('run-a'), false);
  assert.equal(w.active('run-b'), true, 'only the named run stops');
  const log = w.ar(SID.caller, 'log');
  assert.equal(log.status, 0, log.stderr);
  const stopRow = lines(log.stdout).find(l => l.split('\t').includes('stop') && l.includes('run-a'));
  assert.ok(stopRow, log.stdout);
  assert.match(stopRow.split('\t').find(cell => cell.startsWith('owner session')), reason);
  // resume as a session with a live cockpit
  w.beat(SID.a, 0);
  const resume = await w.resumeAs(SID.a, 'run-a');
  assert.equal(resume.status, 0, resume.stdout + resume.stderr);
  assert.equal(w.active('run-a'), true);
  assert.equal(w.read('run-a').stoppedBy ?? null, null);
  assert.equal(w.read('run-a').stoppedAt ?? null, null);
});

test('A6: with no calling session id the reason ends with the why alone and no stoppedBy is written', t => {
  const w = world(t);
  w.run('run-a', SID.a); w.beat(SID.a, 1900);
  const r = w.ar(null, 'stop', '--stale', '--run', 'run-a');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(w.read('run-a').stopped, new RegExp(`^owner session ${SID.a} is gone \\([^;]+\\)$`));
  assert.equal(w.read('run-a').stoppedBy ?? null, null);
});

test('A7: --dead leaves a run active whose owner has neither beat nor transcript and whose file is 5 minutes old, and stops one whose file is 25 hours old', t => {
  const w = world(t);
  w.run('run-young', SID.a); w.agedFile(w.runFile('run-young'), 5 * 60);
  w.run('run-old', SID.b); w.agedFile(w.runFile('run-old'), 25 * 3600);
  const r = w.ar(SID.caller, 'stop', '--stale', '--dead');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(w.active('run-young'), true);
  assert.equal(w.active('run-old'), false);
  assert.match(w.read('run-old').stopped, /orphan run file/);
});

test('A8: stop --stale --run leaves a named run active whose owner beat is unreadable', t => {
  const w = world(t);
  w.run('run-unreadable', SID.a); w.beat(SID.a, 0, { raw: 'garbage\n' });
  w.run('run-gone', SID.b); w.beat(SID.b, 1900);
  const before = snapshot(w.runFile('run-unreadable'));
  const r = w.ar(SID.caller, 'stop', '--stale', '--run', 'run-unreadable');
  assert.equal(w.active('run-unreadable'), true, r.stdout + r.stderr);
  assert.deepEqual(changed(before, snapshot(w.runFile('run-unreadable'))), []);
  assert.doesNotMatch(r.stdout, /stopped run-unreadable/);
  // named together with a gone run, only the readable one stops
  const both = w.ar(SID.caller, 'stop', '--stale', '--run', 'run-unreadable', '--run', 'run-gone');
  assert.equal(both.status, 0, both.stderr);
  assert.equal(w.active('run-unreadable'), true);
  assert.equal(w.active('run-gone'), false);
});

test('A9: stop --stale --dry-run prints would stop and gone, not dead lines and leaves every run file unchanged', t => {
  const w = world(t);
  w.run('run-dead', SID.a); w.beat(SID.a, 1900);
  w.run('run-gone', SID.b); w.beat(SID.b, 181);
  w.run('run-live', SID.c); w.beat(SID.c, 5);
  const before = runSnapshot(w);
  const esc = SPEC.replace(/[.]/g, '\\.');
  const dead = w.ar(SID.caller, 'stop', '--stale', '--dead', '--dry-run');
  assert.match(dead.stdout, new RegExp(`^auto-run: would stop run-dead \\(${esc}\\) — owner session ${SID.a} is gone \\(.+\\)$`, 'm'));
  assert.match(dead.stdout, new RegExp(`^auto-run: gone, not dead: run-gone \\(${esc}\\) — owner session ${SID.b}, .+$`, 'm'));
  assert.doesNotMatch(dead.stdout, /run-live/);
  const plain = w.ar(SID.caller, 'stop', '--stale', '--dry-run');
  assert.match(plain.stdout, /^auto-run: would stop run-dead /m);
  assert.match(plain.stdout, /^auto-run: would stop run-gone /m);
  assert.deepEqual(changed(before, runSnapshot(w)), []);
});

// ---------------------------------------------------------------------------
// Section 3: dforge-config repair
// ---------------------------------------------------------------------------

const schemaOf = async p => import(pathToFileURL(join(p.root, 'config/schema.mjs')).href);
const BAK = /backup ~\/\.dforge\/config\.json\.\d+\.bak$/;

test('A10: repair --auto removes the retired keys present with a fixed: line each naming the backup, and prints every other problem as left: … — run /dforge:doctor without changing it', async t => {
  const w = world(t);
  const { RETIRED } = await schemaOf(w.p);
  const other = RETIRED.find(k => k !== 'codexLane');
  w.writeConfig({ codexLane: true, [other]: 'x', bogus: 1, layout: 'wide', sections: 'context,nope', handoffMode: 'strict' });
  const r = w.cfgRun(['repair', '--auto']);
  const out = lines(r.stdout);
  const fixed = out.filter(l => l.startsWith('fixed:'));
  assert.equal(fixed.length, 2, r.stdout);
  for (const line of fixed) assert.match(line, BAK);
  assert.ok(fixed.some(l => l.includes('codexLane')) && fixed.some(l => l.includes(other)), r.stdout);
  const left = out.filter(l => l.startsWith('left:'));
  assert.equal(left.length, 3, r.stdout);
  for (const line of left) assert.match(line, / — run \/dforge:doctor$/);
  for (const key of ['bogus', 'layout', 'sections']) assert.ok(left.some(l => l.includes(key)), `${key}: ${r.stdout}`);
  assert.equal(r.status, 1);
  assert.deepEqual(w.configJson(), { bogus: 1, layout: 'wide', sections: 'context,nope', handoffMode: 'strict' });
  assert.equal(w.backups().length, 1);
});

test('A11: repair --auto leaves an unknown key that is not retired, an unknown list name and an invalid value in place, and starts no node without config.json', t => {
  const w = world(t);
  const original = '{"bogus":1,"sections":"context,nope","layout":"wide","breakdownRows":99}';
  w.writeConfig(original);
  const r = w.cfgRun(['repair', '--auto']);
  assert.equal(readFileSync(w.config, 'utf8'), original);
  assert.deepEqual(w.backups(), []);
  assert.equal(lines(r.stdout).filter(l => l.startsWith('left:')).length, 4, r.stdout);
  assert.equal(lines(r.stdout).filter(l => l.startsWith('fixed:')).length, 0);
  // no config.json: no node starts
  const w2 = world(t);
  const log = join(w2.dir, 'node-starts.log');
  const bin = toolDir(w2, { stubs: { node: recorder(log, REAL_NODE) } });
  const none = w2.cfgRun(['repair', '--auto'], { env: { PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(none.status, 0, none.stdout + none.stderr);
  assert.equal(none.stdout, '');
  assert.equal(existsSync(log), false, 'a node started');
  // the same stub does record a start when the file exists
  w2.writeConfig({});
  w2.cfgRun(['repair', '--auto'], { env: { PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(existsSync(log), true, 'the recorder sees a start');
});

test('A12: repair removes unknown keys but darkmem, keeps the known names of a list, rewrites another invalid value to the value it is read as and deletes a key whose value is the default', t => {
  const w = world(t);
  w.writeConfig({ bogus: 1, zzNew: 'x', darkmem: { url: 'http://127.0.0.1:9' }, sections: 'context,nope,repo', layout: 'wide', notifyOn: 'off', breakdownRows: 99, handoffMode: 'strict', codexLane: true });
  const r = w.cfgRun(['repair']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(w.configJson(), { darkmem: { url: 'http://127.0.0.1:9' }, sections: 'context,repo', notifyOn: 'none', handoffMode: 'strict' });
  for (const line of lines(r.stdout)) assert.match(line, /^fixed: /);
  assert.equal(lines(r.stdout).length, 7, r.stdout);
});

test('A13: after a repair resolve gives the same values, resolveStores the same reason and families, and an invalid darkmemEnabled is deleted, never written as false', async t => {
  const w = world(t);
  const cfg = await import(pathToFileURL(join(w.p.root, 'scripts/lib/dforge-config.mjs')).href);
  const dm = await import(pathToFileURL(join(w.p.root, 'scripts/lib/darkmem-config.mjs')).href);
  const env = { HOME: w.home, PATH: process.env.PATH };
  const seeds = [
    { codexLane: false, handoffMode: 'strict' },
    { bogus: 1, sections: 'context,nope', layout: 'wide', notifyOn: 'off', breakdownRows: 99, handoffTokens: 'x', guardAttribution: 'no' },
  ];
  for (const mode of [[], ['--auto']]) {
    for (const seed of seeds) {
      w.writeConfig(seed);
      const before = JSON.stringify(cfg.resolve(env, () => {}));
      const r = w.cfgRun(['repair', ...mode]);
      assert.ok(r.status === 0 || r.status === 1, r.stderr);
      assert.equal(JSON.stringify(cfg.resolve(env, () => {})), before, `${JSON.stringify(seed)} ${mode}`);
    }
  }
  // a mapped repository with a family in the mirror
  const repoRoot = dm.resolveStores({ cwd: w.repo, env }).repoRoot;
  const mapping = { darkmemEnabled: 'yes', darkmem: { url: 'http://127.0.0.1:9', repos: { [repoRoot]: { project: 'p' } } } };
  w.writeConfig(mapping);
  writeFileSync(join(w.home, '.dforge/stores.json'), JSON.stringify({ [repoRoot]: { documents: 'darkmem', progress: 'darkmem', project: 'p', mirror: join(w.home, '.dforge/mirror/p') } }));
  const pick = r => JSON.stringify([r.reason, r.documents.configured, r.documents.applied, r.progress.configured, r.progress.applied]);
  const before = pick(dm.resolveStores({ cwd: w.repo, env }));
  const r = w.cfgRun(['repair']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(pick(dm.resolveStores({ cwd: w.repo, env })), before);
  assert.equal('darkmemEnabled' in w.configJson(), false, 'deleted, not written as false');
  assert.equal(w.backups().length >= 1, true);
});

test('A14: a repair that changes the file first writes config.json.<epoch>.bak with the file\'s mode, and only the five newest backups remain', t => {
  const w = world(t);
  const original = '{"codexLane":true,"handoffMode":"strict"}';
  w.writeConfig(original);
  chmodSync(w.config, 0o640);
  for (let i = 1; i <= 7; i += 1) {
    const file = join(w.home, '.dforge', `config.json.${1000000000 + i * 1000}.bak`);
    writeFileSync(file, `{"n":${i}}`);
    utimesSync(file, 1000000000 + i * 1000, 1000000000 + i * 1000);
  }
  const t0 = now();
  const r = w.cfgRun(['repair', '--auto']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const names = w.backups();
  assert.equal(names.length, 5, names.join(' '));
  const fresh = names.filter(n => Number(/\.(\d+)\.bak$/.exec(n)[1]) >= t0 - 2);
  assert.equal(fresh.length, 1);
  assert.equal(readFileSync(join(w.home, '.dforge', fresh[0]), 'utf8'), original);
  assert.equal(statSync(join(w.home, '.dforge', fresh[0])).mode & 0o777, 0o640);
  assert.deepEqual(names.filter(n => n !== fresh[0]), [4, 5, 6, 7].map(i => `config.json.${1000000000 + i * 1000}.bak`));
});

test('A15: repair leaves a file with no problem byte-identical and writes no backup; it never changes a file that is not a JSON object or the environment, and the default mode prints left: with the fix', t => {
  const w = world(t);
  const fine = '{"handoffMode":"strict",  "sections":"context,repo", "darkmem":{"x":1}}\n';
  w.writeConfig(fine);
  const stamp = statSync(w.config).mtimeMs;
  for (const mode of [[], ['--auto'], ['--dry-run']]) {
    const r = w.cfgRun(['repair', ...mode]);
    assert.equal(r.status, 0, `${mode}: ${r.stdout}${r.stderr}`);
    assert.equal(r.stdout, '', mode.join(' '));
    assert.equal(readFileSync(w.config, 'utf8'), fine);
  }
  assert.equal(statSync(w.config).mtimeMs, stamp);
  assert.deepEqual(w.backups(), []);
  for (const text of ['{"a":', '[1,2]', '"x"', 'null']) {
    w.writeConfig(text);
    const r = w.cfgRun(['repair']);
    assert.equal(readFileSync(w.config, 'utf8'), text);
    assert.deepEqual(w.backups(), [], text);
    assert.match(r.stdout, /^left: .*~\/\.dforge\/config\.json.*fix or move aside ~\/\.dforge\/config\.json/m, `${text}: ${r.stdout}`);
    assert.equal(r.status, 1, text);
  }
  // an invalid variable is named, never edited, with or without a settings file
  for (const withFile of [true, false]) {
    const w2 = world(t);
    if (withFile) w2.writeConfig('{"handoffMode":"strict"}');
    const r = w2.cfgRun(['repair'], { env: { DFORGE_BUDGET: 'abc' } });
    assert.match(r.stdout, /^left: DFORGE_BUDGET=abc is not valid — unset it in your shell profile$/m, r.stdout + r.stderr);
    assert.equal(r.status, 1);
    assert.deepEqual(existsSync(join(w2.home, '.dforge')) ? w2.backups() : [], []);
  }
});

test('A16: no name in RETIRED is a key of the schema', async () => {
  const { RETIRED, default: schema } = await schemaOf(PLUGINS.dforge);
  assert.ok(Array.isArray(RETIRED) && RETIRED.length > 0);
  assert.ok(RETIRED.includes('codexLane'));
  for (const name of RETIRED) assert.equal(Object.hasOwn(schema, name), false, name);
});

test('A17: repair --auto waiting 2 s on a held ~/.dforge/.lock prints the busy left: line and changes nothing', async t => {
  const w = world(t);
  const mirror = await import(pathToFileURL(join(w.p.root, 'scripts/lib/darkmem-mirror.mjs')).href);
  const original = '{"codexLane":true}';
  w.writeConfig(original);
  const release = mirror.acquireLock(join(w.home, '.dforge', '.lock'));
  let r; let elapsed;
  try {
    const t0 = Date.now();
    r = w.cfgRun(['repair', '--auto']);
    elapsed = Date.now() - t0;
  } finally {
    release();
  }
  assert.match(r.stdout, /^left: ~\/\.dforge\/config\.json is busy — run \/dforge:doctor$/m, r.stdout + r.stderr);
  assert.equal(r.status, 1);
  assert.ok(elapsed >= 1800 && elapsed < 9000, `waited ${elapsed} ms`);
  assert.equal(readFileSync(w.config, 'utf8'), original);
  assert.deepEqual(w.backups(), []);
});
