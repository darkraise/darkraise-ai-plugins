// Acceptance QA for "Self-heal at session start, and a doctor command"
// (docs/dforge/specs/2026-12-04-self-heal-design.md): the `test` statements
// that reach scripts are checked through scripts/auto-run, dforge-config,
// doctor, finish-lock and session-start.sh in throwaway repositories under a
// throwaway HOME. The cockpit statements (A5, A32-A38, A43) are in
// plugins/dforge/tests and plugins/dagents/tests.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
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
  // The long name: Windows hands out TEMP in its 8.3 form, git prints the long one.
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'selfheal-')));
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
  // A runner's /usr/local/bin may hold a node other than the one running
  // these tests, already linked above.
  if (!skip.has('node') && !('node' in stubs)) {
    rmSync(join(bin, 'node'), { force: true });
    symlinkSync(REAL_NODE, join(bin, 'node'));
  }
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
  // Windows keeps no group or other bits for node to read back.
  if (process.platform !== 'win32') assert.equal(statSync(join(w.home, '.dforge', fresh[0])).mode & 0o777, 0o640);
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

// ---------------------------------------------------------------------------
// Section 4: scripts/doctor
// ---------------------------------------------------------------------------

const HOSTNAME = spawnSync('uname', ['-n'], { encoding: 'utf8' }).stdout.trim();
const deadPid = () => spawnSync('sleep', ['0']).pid;
const gitIn = (w, ...args) => spawnSync('git', args, { cwd: w.repo, env: w.env, encoding: 'utf8', timeout: 30000 });
const worktreeList = w => gitIn(w, 'worktree', 'list', '--porcelain').stdout;
// A path as the doctor prints it, from git: forward slashes on Windows too.
const asShown = path => process.platform === 'win32' ? path.replace(/\\/g, '/') : path;
const escRe = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const locksDir = w => join(w.repo, '.git', w.p.name, 'locks');
function lockDir(path, { pid, host = HOSTNAME, start } = {}) {
  mkdirSync(path, { recursive: true });
  if (pid !== undefined) writeFileSync(join(path, 'pid'), `${pid}\n`);
  if (host !== undefined) writeFileSync(join(path, 'host'), `${host}\n`);
  if (start !== undefined) writeFileSync(join(path, 'start'), `${start}\n`);
}
// A missing worktree record: a linked worktree whose directory is gone.
function missingWorktree(w, name, { lock = false } = {}) {
  const dir = join(w.dir, name);
  gitIn(w, 'worktree', 'add', '-q', ...(lock ? ['--lock'] : []), '-b', name, dir);
  rmSync(dir, { recursive: true, force: true });
  return dir;
}
function finishLock(w, state, holder = SID.a, extra = {}) {
  mkdirSync(join(w.repo, w.p.state, 'sdd'), { recursive: true });
  const file = join(w.repo, w.p.state, 'sdd/finish-lock.json');
  writeFileSync(file, JSON.stringify({ state, holder: { kind: 'session', id: holder }, session: holder, plan: null, base: null, baseHead: null, primaryBranch: 'main', checkout: w.repo, checkoutBranch: 'main', at: '2026-12-04T10:00:00Z', ...extra }, null, 2));
  return file;
}
// Every kind of finding at once.
function messyWorld(t, plugin = 'dforge') {
  const w = world(t, plugin);
  w.run('run-dead', SID.a); w.beat(SID.a, 1900);
  w.run('run-180', SID.b); w.beat(SID.b, 181);
  w.run('run-unreadable', SID.c); w.beat(SID.c, 0, { raw: 'garbage\n' });
  w.writeConfig(plugin === 'dforge' ? { codexLane: true, bogus: 1, handoffMode: 'strict' } : { density: 'x', bogus: 1, handoffMode: 'strict' });
  w.missing = asShown(missingWorktree(w, 'wt-missing'));
  w.lockPath = asShown(join(locksDir(w), 'old.lockd'));
  lockDir(w.lockPath, { pid: deadPid() });
  w.flock = finishLock(w, 'held', SID.d);
  w.beat(SID.d, 1900);
  return w;
}
const fixedLines = out => lines(out).filter(l => l.startsWith('fixed:'));
const leftLines = out => lines(out).filter(l => l.startsWith('left:'));

test('A18: doctor runs every check of section 4, ends with the count line and exits 1 while something is left', t => {
  const w = messyWorld(t);
  mkdirSync(join(w.repo, 'docs/superpowers'), { recursive: true });
  const r = w.doctor(['--session', SID.caller]);
  const out = lines(r.stdout);
  const fixed = fixedLines(r.stdout); const left = leftLines(r.stdout);
  assert.ok(fixed.some(l => /run-dead/.test(l)), 'dead run');
  assert.ok(left.some(l => /beat 3m old/.test(l) && /ownerBBB/.test(l)), '180 s run');
  assert.ok(left.some(l => /beat unreadable/.test(l)), 'unreadable beat');
  assert.ok(fixed.some(l => /codexLane/.test(l)), 'settings');
  assert.ok(left.some(l => /older layout/.test(l) && /\/dforge:migrate/.test(l)), 'older layout');
  assert.ok(fixed.some(l => l.includes(w.missing)), 'worktree record');
  assert.ok(fixed.some(l => l.includes(w.lockPath)), 'lock directory');
  assert.ok(fixed.some(l => /finish lock/.test(l)), 'finish lock');
  assert.equal(out.at(-1), `doctor: ${fixed.length} fixed, ${left.length} left`);
  assert.equal(r.status, 1);
  // the order of section 4: runs, settings, layout, worktrees, locks, finish lock
  const at = re => out.findIndex(l => re.test(l));
  const order = [/run-dead/, /beat 3m old/, /codexLane/, /older layout/, new RegExp(escRe(w.missing)), new RegExp(escRe(w.lockPath)), /finish lock/].map(at);
  assert.deepEqual([...order].sort((x, y) => x - y), order, out.join('\n'));
});

test('A18: doctor on a clean workspace prints doctor: nothing to fix and exits 0', t => {
  const w = world(t);
  const r = w.doctor(['--session', SID.caller]);
  assert.equal(r.stdout.trim(), 'doctor: nothing to fix');
  assert.equal(r.status, 0);
});

test('A18: doctor prints each finding as it happens, before a later check has finished', async t => {
  const w = world(t);
  w.run('run-dead', SID.a); w.beat(SID.a, 1900);
  missingWorktree(w, 'wt-missing');
  const bin = toolDir(w, { stubs: { git: `case "$*" in *worktree*prune*) sleep 3 ;; esac\nexec '${REAL_GIT}' "$@"` } });
  const child = spawn('bash', [join(w.p.root, 'scripts/doctor'), '--session', SID.caller], { cwd: w.repo, env: { ...w.env, PATH: `${bin}:${process.env.PATH}` }, stdio: ['ignore', 'pipe', 'pipe'] });
  const t0 = Date.now(); let firstFixed = null; let buf = '';
  child.stdout.on('data', d => { buf += d; if (firstFixed === null && /^fixed: /m.test(buf)) firstFixed = Date.now() - t0; });
  const total = await new Promise(resolve => { child.on('close', () => resolve(Date.now() - t0)); setTimeout(() => child.kill('SIGKILL'), 60000); });
  assert.ok(firstFixed !== null, buf);
  assert.ok(total - firstFixed >= 2000, `first fixed line at ${firstFixed} ms, exit at ${total} ms`);
  assert.match(buf, /run-dead/);
});

test('A18: a check that cannot run prints left: <check> could not run: <reason> and the other checks still run', { skip: process.platform === 'win32' && 'POSIX PATH surgery; doctor.test.sh covers a check that cannot run on every host' }, t => {
  // no node: the settings check cannot run
  const w = world(t);
  w.run('run-dead', SID.a); w.beat(SID.a, 1900);
  w.writeConfig({ codexLane: true });
  missingWorktree(w, 'wt-missing');
  lockDir(join(locksDir(w), 'old.lockd'), { pid: deadPid() });
  const bin = toolDir(w, { without: ['node'] });
  const r = w.doctor(['--session', SID.caller], { env: { PATH: bin } });
  assert.match(r.stdout, /^left: .+ could not run: .+$/m, r.stdout + r.stderr);
  if (w.env.DFORGE_IMPL === 'sh') assert.ok(fixedLines(r.stdout).some(l => /run-dead/.test(l)), r.stdout);
  else {
    // The Node implementation needs node to stop a run: the run check says it could not run.
    assert.ok(lines(r.stdout).includes('left: auto runs could not run: auto-run: node is required but not on PATH'), r.stdout);
    assert.equal(w.active('run-dead'), true);
    assert.ok(!fixedLines(r.stdout).some(l => /run-dead/.test(l)), r.stdout);
    assert.equal(lines(r.stdout).at(-1), 'doctor: 2 fixed, 2 left');
  }
  assert.ok(fixedLines(r.stdout).some(l => /wt-missing/.test(l)), r.stdout);
  assert.ok(fixedLines(r.stdout).some(l => /old\.lockd/.test(l)), r.stdout);
  assert.equal(r.status, 1);
  assert.equal(JSON.stringify(w.configJson()), '{"codexLane":true}');
  // git refusing the worktree prune: that check cannot run, the lock sweep still does
  const w2 = world(t);
  w2.run('run-dead', SID.a); w2.beat(SID.a, 1900);
  lockDir(join(locksDir(w2), 'old.lockd'), { pid: deadPid() });
  const refuse = toolDir(w2, { stubs: { git: `case "$*" in *worktree*prune*) echo 'fatal: refused' >&2; exit 128 ;; esac\nexec '${REAL_GIT}' "$@"` } });
  const r2 = w2.doctor(['--session', SID.caller], { env: { PATH: `${refuse}:${process.env.PATH}` } });
  assert.match(r2.stdout, /^left: .+ could not run: .+$/m, r2.stdout + r2.stderr);
  assert.ok(fixedLines(r2.stdout).some(l => /old\.lockd/.test(l)), r2.stdout);
  assert.equal(r2.status, 1);
});

test('A19: the default mode leaves a 181 s run active unless --stop-stale names it, and prints it as a left: line', t => {
  const w = world(t);
  w.run('run-b', SID.b); w.beat(SID.b, 181);
  const r = w.doctor(['--session', SID.caller]);
  assert.equal(w.active('run-b'), true);
  assert.match(r.stdout, new RegExp(`^left: auto run ${escRe(SPEC)} of session ${SID.b.slice(0, 8)}, beat \\S+ old — run /dforge:doctor and confirm, or press ■ Stop stale run$`, 'm'), r.stdout);
  assert.equal(r.status, 1);
  const named = w.doctor(['--stop-stale', 'run-b', '--session', SID.caller]);
  assert.equal(w.active('run-b'), false, named.stdout + named.stderr);
  assert.match(named.stdout, /^fixed: .*run-b/m);
  // a run named that is not the stale one changes nothing
  const w2 = world(t);
  w2.run('run-b', SID.b); w2.beat(SID.b, 181);
  w2.doctor(['--stop-stale', 'run-other', '--session', SID.caller]);
  assert.equal(w2.active('run-b'), true);
});

test('A20: the doctor leaves a run active whose owner beat is unreadable even when --stop-stale names it, and --dry-run does not list it as would fix:', t => {
  const w = world(t);
  w.run('run-u', SID.a); w.beat(SID.a, 0, { raw: 'garbage\n' });
  const before = runSnapshot(w);
  const left = new RegExp(`^left: auto run ${escRe(SPEC)} of session ${SID.a.slice(0, 8)}, beat unreadable — run /dforge:doctor again$`, 'm');
  const r = w.doctor(['--stop-stale', 'run-u', '--session', SID.caller]);
  assert.match(r.stdout, left, r.stdout);
  assert.deepEqual(changed(before, runSnapshot(w)), []);
  assert.equal(w.active('run-u'), true);
  const dry = w.doctor(['--dry-run', '--stop-stale', 'run-u', '--session', SID.caller]);
  assert.match(dry.stdout, left);
  assert.doesNotMatch(dry.stdout, /^would fix: .*run-u/m);
  assert.equal(fixedLines(r.stdout).filter(l => /run-u/.test(l)).length, 0);
});

test('A21: doctor --dry-run prints would fix: lines, each 180 s run with a readable beat included, and changes no file, record or lock', t => {
  const w = messyWorld(t);
  const targets = () => new Map([...snapshot(w.runs, join(w.home, '.dforge'), join(w.repo, '.git', 'worktrees'), join(w.repo, '.git', 'dforge'), join(w.repo, w.p.state, 'sdd/finish-lock.json'))].filter(([path]) => !path.endsWith('/.dir.lock')));
  const before = targets(); const listBefore = worktreeList(w);
  const r = w.doctor(['--dry-run', '--session', SID.caller]);
  const would = lines(r.stdout).filter(l => l.startsWith('would fix:'));
  assert.ok(would.some(l => /run-dead/.test(l)), r.stdout);
  assert.ok(would.some(l => /run-180/.test(l)), r.stdout);
  assert.ok(would.some(l => /codexLane/.test(l)), r.stdout);
  assert.ok(would.some(l => l.includes(w.missing)), r.stdout);
  assert.ok(would.some(l => l.includes(w.lockPath)), r.stdout);
  assert.ok(would.some(l => /finish lock/.test(l)), r.stdout);
  assert.equal(fixedLines(r.stdout).length, 0, r.stdout);
  assert.deepEqual(changed(before, targets()), []);
  assert.equal(worktreeList(w), listBefore);
  assert.ok(existsSync(w.lockPath) && existsSync(w.flock));
  assert.deepEqual(w.backups(), []);
});

test('A22: the doctor prunes a worktree record whose directory is missing and names it, and leaves a locked record and one whose directory exists', t => {
  const w = world(t);
  const gone = asShown(missingWorktree(w, 'wt-gone'));
  const locked = asShown(missingWorktree(w, 'wt-locked', { lock: true }));
  const present = asShown(join(w.dir, 'wt-present'));
  gitIn(w, 'worktree', 'add', '-q', '-b', 'wt-present', present);
  const r = w.doctor(['--session', SID.caller]);
  assert.ok(fixedLines(r.stdout).some(l => l.includes(gone)), r.stdout);
  assert.ok(!r.stdout.includes(locked) || !fixedLines(r.stdout).some(l => l.includes(locked)), r.stdout);
  const list = worktreeList(w);
  assert.ok(!list.includes(`worktree ${gone}`), list);
  assert.ok(list.includes(`worktree ${locked}`), list);
  assert.ok(list.includes(`worktree ${present}`), list);
});

test('A23: the doctor removes a lock directory only when its owner is on this host and gone (or another process start), or has no pid and is old; a lock of a live process or another host stays', { skip: process.platform === 'win32' && 'node gives Windows pids and the doctor judges Git Bash ones; doctor.test.sh housekeeping (c) covers the locks on every host' }, t => {
  const w = world(t);
  const live = spawn('sleep', ['300'], { stdio: 'ignore' });
  t.after(() => live.kill('SIGKILL'));
  const lockLib = join(w.p.root, 'scripts/lib/lock.sh');
  const startOf = pid => spawnSync('bash', ['-c', `. '${lockLib}'; dr_proc_start ${pid}`], { encoding: 'utf8' }).stdout.trim();
  const dead = deadPid();
  const sdd = join(w.repo, w.p.state, 'sdd');
  const remove = {
    'git locks, dead pid': join(locksDir(w), 'a.lockd'),
    'dot-named lockd': join(locksDir(w), '.lockd'),
    'deep under sdd': join(sdd, 'deep/er/x.lockd'),
    'dot-named under sdd': join(sdd, '.lockd'),
    'reclaim guard': join(sdd, 'f.lockd.reclaim'),
    'stale reclaim': join(sdd, 'f.lockd.reclaim.stale-123'),
    'handoff dir': join(w.repo, w.p.state, 'handoff', 'h.lockd'),
    'other process start': join(sdd, 'ps.lockd'),
    'no pid, old': join(sdd, 'old-nopid.lockd'),
  };
  const keep = {
    'live process': join(sdd, 'live.lockd'),
    'live, no start record': join(sdd, 'live-nostart.lockd'),
    'other host': join(sdd, 'other-host.lockd'),
    'no pid, young': join(sdd, 'young-nopid.lockd'),
  };
  for (const key of ['git locks, dead pid', 'dot-named lockd', 'deep under sdd', 'dot-named under sdd', 'reclaim guard', 'stale reclaim', 'handoff dir']) lockDir(remove[key], { pid: dead });
  lockDir(remove['other process start'], { pid: live.pid, start: 'not-the-real-start' });
  lockDir(remove['no pid, old'], {});
  const stale = 1000;
  w.agedFile(remove['no pid, old'], stale * 10);
  w.agedFile(join(remove['no pid, old'], 'host'), stale * 10);
  w.agedFile(remove['no pid, old'], stale * 10);
  lockDir(keep['live process'], { pid: live.pid, start: startOf(live.pid) });
  lockDir(keep['live, no start record'], { pid: live.pid });
  lockDir(keep['other host'], { pid: dead, host: 'some-other-machine.example' });
  lockDir(keep['no pid, young'], {});
  const r = w.doctor(['--session', SID.caller], { env: { DR_LOCK_STALE_SECONDS: String(stale) } });
  for (const [name, path] of Object.entries(remove)) {
    assert.equal(existsSync(path), false, `${name} should be removed\n${r.stdout}`);
    assert.ok(fixedLines(r.stdout).some(l => l.includes(path)), `${name} is named: ${r.stdout}`);
  }
  for (const [name, path] of Object.entries(keep)) assert.equal(existsSync(path), true, `${name} should stay\n${r.stdout}`);
  // the dry run reports the same removals and writes nothing
  const w2 = world(t);
  const path = join(locksDir(w2), 'a.lockd');
  lockDir(path, { pid: dead });
  const dry = w2.doctor(['--dry-run', '--session', SID.caller]);
  assert.ok(existsSync(path));
  assert.ok(lines(dry.stdout).some(l => l.startsWith('would fix:') && l.includes(path)), dry.stdout);
});

test('A24: finish-lock settle frees a held lock whose holder is dead and the doctor prints fixed:; a failed lock stays and the doctor prints left: naming finish-lock clear and the recorded checkout', t => {
  const w = world(t);
  const file = finishLock(w, 'held', SID.a);
  w.beat(SID.a, 1900);
  const settle = w.script('finish-lock', ['--session', SID.caller, 'settle']);
  assert.equal(settle.status, 0, settle.stdout + settle.stderr);
  assert.match(settle.stdout, /^fixed: /m);
  assert.equal(existsSync(file), false);
  finishLock(w, 'held', SID.a);
  const r = w.doctor(['--session', SID.caller]);
  assert.match(r.stdout, /^fixed: .*finish lock/m, r.stdout);
  assert.equal(existsSync(file), false);
  // a failed lock stays; the checkout it names is the recorded one
  const other = join(w.dir, 'other-checkout');
  const failed = finishLock(w, 'failed', SID.a, { checkout: other, failedHead: 'abc1234' });
  const before = readFileSync(failed, 'utf8');
  const r2 = w.doctor(['--session', SID.caller]);
  assert.match(r2.stdout, new RegExp(`^left: .*finish-lock clear.*${escRe(other)}`, 'm'), r2.stdout);
  assert.equal(readFileSync(failed, 'utf8'), before);
  assert.equal(r2.status, 1);
  const settled = w.script('finish-lock', ['--session', SID.caller, 'settle']);
  assert.equal(readFileSync(failed, 'utf8'), before, settled.stdout);
});

test('A25: the doctor leaves a finish lock held when its session holder beat 181 s ago and prints the not-settled left: line', t => {
  const w = world(t);
  const file = finishLock(w, 'held', SID.a);
  w.beat(SID.a, 181);
  const before = readFileSync(file, 'utf8');
  const r = w.doctor(['--session', SID.caller]);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.match(r.stdout, /^left: the finish lock is held by .*ownerAA.*, owner session is gone \(beat \S+ old\), not dead — not settled$/m, r.stdout);
  assert.equal(r.status, 1);
  const settle = w.script('finish-lock', ['--session', SID.caller, 'settle']);
  assert.equal(readFileSync(file, 'utf8'), before, settle.stdout);
});

test('A26: doctor --auto changes nothing but the dead-run stop, the retired-key removal, the backup and the report, and prints nothing on a clean workspace', t => {
  const clean = world(t);
  const quiet = clean.doctor(['--auto', '--session', SID.caller]);
  assert.equal(quiet.stdout, '');
  assert.equal(quiet.status, 0);
  const w = messyWorld(t);
  mkdirSync(join(w.repo, 'docs/superpowers'), { recursive: true });
  const report = join(w.dir, 'report.json');
  const watched = [w.home, join(w.repo, w.p.state), join(w.repo, '.git/worktrees'), join(w.repo, '.git/dforge'), w.repo + '/docs'];
  const before = snapshot(...watched); const list = worktreeList(w);
  const r = w.doctor(['--auto', '--session', SID.caller, '--report', report]);
  const moved = changed(before, snapshot(...watched)).filter(p => !p.endsWith('/'));
  const sdd = join(w.repo, w.p.state, 'sdd');
  // the dead run's stop leaves its run file, the file's lock, the run log and the self-ignore beside it
  const allowed = p => p === w.config || /[\\/]\.dforge[\\/]config\.json\.\d+\.bak$/.test(p)
    || [join(sdd, '.gitignore'), join(sdd, 'auto-run-log.tsv'), join(w.runs, '.dir.lock'), w.runFile('run-dead'), `${w.runFile('run-dead')}.lock`].includes(p);
  assert.deepEqual(moved.filter(p => !allowed(p)), [], r.stdout);
  assert.equal(w.active('run-dead'), false);
  assert.equal(w.active('run-180'), true);
  assert.equal(w.active('run-unreadable'), true);
  assert.deepEqual(w.configJson(), { bogus: 1, handoffMode: 'strict' });
  assert.equal(w.backups().length, 1);
  assert.ok(existsSync(report));
  assert.equal(worktreeList(w), list);
  assert.ok(existsSync(w.lockPath) && existsSync(w.flock) && existsSync(join(w.repo, 'docs/superpowers')));
  for (const l of lines(r.stdout)) assert.match(l, /^(fixed:|left:|pending decision:)/);
  assert.doesNotMatch(r.stdout, /worktree|lock|older layout|run-180|doctor:/);
});

// The jq recorder logs a start: the shell's stop --stale runs jq, Node's reads
// run files without it, so under Node the recorder is shown to log one itself.
// IMPL is the world's DFORGE_IMPL or DAGENTS_IMPL: cleanEnv passes neither
// through from this process, so the doctor runs what the world names.
function recorderControl(jqLog, bin, impl) {
  if (impl === 'sh') {
    assert.equal(existsSync(jqLog), true);
    return;
  }
  assert.equal(existsSync(jqLog), false, existsSync(jqLog) ? readFileSync(jqLog, 'utf8') : '');
  // Through bash, as the doctor starts it: on Windows node cannot run the
  // recorder script or read a colon-separated PATH.
  spawnSync('bash', ['-c', 'jq -n 1'], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(existsSync(jqLog), true);
}

test('A27: with a stopped run file and no active one, and no config.json, doctor --auto starts no jq and no node', t => {
  const w = world(t);
  w.run('run-stopped', SID.a, { active: false, stopped: 'stopped by hand', stoppedAt: '2026-12-04T10:00:00Z' });
  const jqLog = join(w.dir, 'jq.log'); const nodeLog = join(w.dir, 'node.log');
  const bin = toolDir(w, { stubs: { jq: recorder(jqLog, REAL_JQ), node: recorder(nodeLog, REAL_NODE) } });
  const r = w.doctor(['--auto', '--session', SID.caller], { env: { PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(jqLog), false, existsSync(jqLog) ? readFileSync(jqLog, 'utf8') : '');
  assert.equal(existsSync(nodeLog), false);
  // the recorders do see a start when there is something to read
  w.run('run-live', SID.b); w.beat(SID.b, 5);
  w.writeConfig({});
  w.doctor(['--auto', '--session', SID.caller], { env: { PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(existsSync(nodeLog), true);
  recorderControl(jqLog, bin, w.env.DFORGE_IMPL);
});

test('A27: dagents doctor --auto, with a stopped run file and no active one and no config.json, starts no jq and no node', t => {
  const w = world(t, 'dagents');
  w.run('run-stopped', SID.a, { active: false, stopped: 'stopped by hand', stoppedAt: '2026-12-04T10:00:00Z' });
  const jqLog = join(w.dir, 'jq.log'); const nodeLog = join(w.dir, 'node.log');
  const bin = toolDir(w, { stubs: { jq: recorder(jqLog, REAL_JQ), node: recorder(nodeLog, REAL_NODE) } });
  const r = w.doctor(['--auto', '--session', SID.caller], { env: { PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(existsSync(jqLog), false, existsSync(jqLog) ? readFileSync(jqLog, 'utf8') : '');
  assert.equal(existsSync(nodeLog), false);
  // the recorders do see a start when there is something to read
  w.run('run-live', SID.b); w.beat(SID.b, 5);
  w.writeConfig({});
  w.doctor(['--auto', '--session', SID.caller], { env: { PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(existsSync(nodeLog), true);
  recorderControl(jqLog, bin, w.env.DAGENTS_IMPL);
});

test('A28: the report is {at, count, backup, keys} after a repair, an earlier report is removed when nothing is repaired, and the doctor directory is pruned after 30 days', t => {
  const w = world(t);
  w.writeConfig({ codexLane: true, agyLane: 1, handoffMode: 'strict' });
  const report = join(w.dir, 'r', 'report.json');
  mkdirSync(join(w.dir, 'r'));
  writeFileSync(report, '{"earlier":true}');
  const r = w.doctor(['--auto', '--session', SID.caller, '--report', report]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const data = JSON.parse(readFileSync(report, 'utf8'));
  assert.deepEqual(Object.keys(data).sort(), ['at', 'backup', 'count', 'keys']);
  assert.equal(data.count, 2);
  assert.deepEqual([...data.keys].sort(), ['agyLane', 'codexLane']);
  assert.equal(typeof data.at, 'number');
  assert.ok(Math.abs(data.at - now()) < 60);
  assert.ok(existsSync(data.backup.replace(/^~/, w.home)), data.backup);
  assert.ok(/config\.json\.\d+\.bak$/.test(data.backup));
  // nothing repaired: the earlier report is gone and none is written
  const again = w.doctor(['--auto', '--session', SID.caller, '--report', report]);
  assert.equal(again.stdout, '');
  assert.equal(existsSync(report), false);
  // session start prunes the doctor directory after 30 days
  const dir = join(w.home, '.claude/dforge/sessions/doctor');
  mkdirSync(dir, { recursive: true });
  const old = join(dir, 'old-session.json'); const recent = join(dir, 'recent-session.json');
  writeFileSync(old, '{}'); writeFileSync(recent, '{}');
  w.agedFile(old, 31 * 86400); w.agedFile(recent, 29 * 86400);
  const hook = w.script('session-start.sh', [], { input: JSON.stringify({ session_id: 'sess-0001', source: 'startup', cwd: w.repo, transcript_path: join(w.dir, 't.jsonl') }) });
  assert.equal(hook.status, 0, hook.stderr);
  assert.equal(existsSync(old), false);
  assert.equal(existsSync(recent), true);
});

// ---------------------------------------------------------------------------
// Section 5: session-start.sh runs doctor --auto
// ---------------------------------------------------------------------------

function sessionStart(w, source, sid = 'new-session-0001', o = {}) {
  const r = w.script('session-start.sh', [], { input: JSON.stringify({ session_id: sid, source, cwd: w.repo, transcript_path: join(w.dir, 't.jsonl') }), ...o });
  let context = '';
  try { context = JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch { /* reported by the caller */ }
  const prefix = `${w.p.name} doctor: `;
  return { ...r, context, doctor: lines(context).filter(l => l.startsWith(prefix)).map(l => l.slice(prefix.length)) };
}
const stoppedRun = w => w.run('run-dead', SID.a, { branch: null });

test('A29: on startup, resume, clear and fork session-start runs doctor --auto and adds each line as dforge doctor: <line>, the resume hint as information and a count of its pending decisions, never their text', t => {
  for (const source of ['startup', 'resume', 'clear', 'fork']) {
    const w = world(t);
    stoppedRun(w); w.beat(SID.a, 1900);
    w.writeConfig({ codexLane: true });
    const r = sessionStart(w, source, 'new-session-0001');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(w.active('run-dead'), false, source);
    assert.equal(w.read('run-dead').stoppedBy, 'new-session-0001');
    const d = r.doctor;
    assert.ok(d.some(l => l.startsWith('fixed: stopped auto run run-dead')), `${source}: ${d.join('\n')}`);
    assert.ok(d.includes('the owner can resume it: ↻ Resume run in the pane, or scripts/auto-run resume --run run-dead; do not resume it unasked'), d.join('\n'));
    assert.ok(d.includes('fixed: stopped auto run run-dead — its owner session is gone; 1 pending decision'), d.join('\n'));
    assert.ok(!d.some(l => l.startsWith('pending decision:')), d.join('\n'));
    assert.ok(d.some(l => /^fixed: removed codexLane/.test(l)), d.join('\n'));
    assert.ok(existsSync(join(w.home, '.claude/dforge/sessions/doctor/new-session-0001.json')), 'the report is written for the session');
  }
  // compact does not run it
  const w = world(t);
  stoppedRun(w); w.beat(SID.a, 1900);
  w.writeConfig({ codexLane: true });
  const compact = sessionStart(w, 'compact');
  assert.equal(compact.status, 0);
  assert.equal(w.active('run-dead'), true);
  assert.equal(compact.doctor.length, 0);
  assert.equal(JSON.stringify(w.configJson()), '{"codexLane":true}');
  // a clean workspace adds no line
  const clean = world(t);
  const quiet = sessionStart(clean, 'startup');
  assert.equal(quiet.doctor.length, 0, quiet.context);
  assert.doesNotMatch(quiet.context, /doctor: /);
  // without jq the source is unread and the doctor does not run
  const nojq = world(t);
  stoppedRun(nojq); nojq.beat(SID.a, 1900);
  const bin = toolDir(nojq, { without: ['jq'] });
  const r2 = sessionStart(nojq, 'startup', 'new-session-0002', { env: { PATH: bin } });
  assert.equal(r2.doctor.length, 0);
  assert.equal(nojq.active('run-dead'), true);
});

test('A30: a doctor that stops a run and then prints a left: line (exit 1) leaves both lines in the context', t => {
  const w = world(t);
  stoppedRun(w); w.beat(SID.a, 1900);
  w.writeConfig({ bogus: 1 });
  const alone = world(t);
  stoppedRun(alone); alone.beat(SID.a, 1900);
  alone.writeConfig({ bogus: 1 });
  const direct = alone.doctor(['--auto', '--session', 'new-session-0001']);
  assert.equal(direct.status, 1, direct.stdout);
  const r = sessionStart(w, 'startup');
  assert.ok(r.doctor.some(l => l.startsWith('fixed: stopped auto run run-dead')), r.doctor.join('\n'));
  assert.ok(r.doctor.some(l => /^left: bogus .* — run \/dforge:doctor$/.test(l)), r.doctor.join('\n'));
});

test('A30: a doctor killed by the 10 s bound after stopping a run leaves the stop line and a timed-out line in the context', t => {
  const w = world(t);
  stoppedRun(w); w.beat(SID.a, 1900);
  w.writeConfig({ codexLane: true });
  const pidFile = join(w.dir, 'sleeper.pid');
  const bin = toolDir(w, { stubs: { node: `case "$*" in *dforge-config.mjs*repair*) echo $$ > '${pidFile}'; exec sleep 30 ;; esac\nexec '${REAL_NODE}' "$@"` } });
  const t0 = Date.now();
  const r = sessionStart(w, 'startup', 'new-session-0001', { env: { PATH: `${bin}:${process.env.PATH}` }, timeout: 90000 });
  const elapsed = Date.now() - t0;
  t.after(() => { try { const pid = Number(readFileSync(pidFile, 'utf8')); if (pid && /sleep/.test(readFileSync(`/proc/${pid}/cmdline`, 'utf8'))) process.kill(pid, 'SIGKILL'); } catch { /* gone */ } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(w.active('run-dead'), false);
  assert.ok(r.doctor.some(l => l.startsWith('fixed: stopped auto run run-dead')), r.doctor.join('\n'));
  assert.ok(r.doctor.includes('timed out after 10 s; run /dforge:doctor'), r.doctor.join('\n'));
  assert.ok(elapsed >= 9000 && elapsed < 20000, `session start took ${elapsed} ms: the bound did not release it`);
});

// Five runs with 64-character ids overflow the 1,500 characters as eight short
// ones did: each stop costs about a second on a Windows runner, and eight came
// within reach of the doctor's 10 s bound.
test('A31: with five stopped runs the doctor context stays within 1,500 characters, ends with the more lines line, and the output stays under 10,000', t => {
  const w = world(t);
  const ids = Array.from({ length: 5 }, (_, i) => `run-${i + 1}-`.padEnd(64, 'x'));
  for (const id of ids) { w.run(id, `owner-${id}`); w.beat(`owner-${id}`, 1900); }
  const r = sessionStart(w, 'startup');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(ids.some(id => w.active(id)), false);
  const all = lines(r.context).filter(l => l.startsWith('dforge doctor: '));
  assert.ok(all.length > 3, r.context);
  assert.ok(all.join('\n').length <= 1500, `${all.join('\n').length} characters`);
  for (const l of all) assert.ok(l.length <= 240, l.length);
  assert.match(all.at(-1), /^dforge doctor: \d+ more lines; run \/dforge:doctor$/);
  assert.ok(r.stdout.length < 10000, `${r.stdout.length} characters`);
});

// ---------------------------------------------------------------------------
// The routing table
// ---------------------------------------------------------------------------

test('A41: the using-dforge routing table names dforge:doctor', () => {
  const text = readFileSync(join(PLUGINS.dforge.root, 'skills/using-dforge/SKILL.md'), 'utf8');
  const row = text.split('\n').find(l => l.startsWith('|') && l.includes('dforge:doctor'));
  assert.ok(row, 'a table row names dforge:doctor');
  assert.ok(existsSync(join(PLUGINS.dforge.root, 'skills/doctor/SKILL.md')));
});

// ---------------------------------------------------------------------------
// Section 8: dagents
// ---------------------------------------------------------------------------

test('A42: dagents auto-run stop --stale has --dead, --run, --dry-run, the reason and stoppedBy', t => {
  const w = world(t, 'dagents');
  w.run('run-dead', SID.a); w.beat(SID.a, 1900);
  w.run('run-181', SID.b); w.beat(SID.b, 181);
  w.run('run-unreadable', SID.c); w.beat(SID.c, 0, { raw: 'garbage\n' });
  w.run('run-live', SID.d); w.beat(SID.d, 5);
  const before = runSnapshot(w);
  const esc = escRe(w.spec);
  const dry = w.ar(SID.caller, 'stop', '--stale', '--dead', '--dry-run');
  assert.match(dry.stdout, new RegExp(`^auto-run: would stop run-dead \\(${esc}\\) — owner session ${SID.a} is gone`, 'm'), dry.stdout + dry.stderr);
  assert.match(dry.stdout, new RegExp(`^auto-run: gone, not dead: run-181 \\(${esc}\\) — owner session ${SID.b}, `, 'm'));
  assert.deepEqual(changed(before, runSnapshot(w)), []);
  const named = w.ar(SID.caller, 'stop', '--stale', '--run', 'run-unreadable');
  assert.equal(w.active('run-unreadable'), true, named.stdout);
  const dead = w.ar(SID.caller, 'stop', '--stale', '--dead');
  assert.equal(dead.status, 0, dead.stdout + dead.stderr);
  assert.equal(w.active('run-dead'), false);
  for (const id of ['run-181', 'run-unreadable', 'run-live']) assert.equal(w.active(id), true, id);
  assert.match(w.read('run-dead').stopped, new RegExp(`^owner session ${SID.a} is gone \\(.+; stopped by session ${SID.caller.slice(0, 8)}\\)$`));
  assert.equal(w.read('run-dead').stoppedBy, SID.caller);
  const one = w.ar(SID.caller, 'stop', '--stale', '--run', 'run-181');
  assert.equal(one.status, 0, one.stderr);
  assert.equal(w.active('run-181'), false);
  assert.equal(w.active('run-live'), true);
  const none = w.ar(SID.caller, 'stop', '--stale', '--dead');
  assert.equal(none.status, 3);
  w.run('run-mine', SID.caller); w.beat(SID.caller, 3600);
  w.ar(SID.caller, 'stop', '--stale', '--dead');
  assert.equal(w.active('run-mine'), true);
});

test('A44: dagents-config repair follows section 3 with dagents\' own RETIRED, and no dagents RETIRED name is a dagents schema key', async t => {
  const w = world(t, 'dagents');
  const { RETIRED, default: schema } = await schemaOf(PLUGINS.dagents);
  assert.ok(RETIRED.length > 0);
  for (const name of RETIRED) assert.equal(Object.hasOwn(schema, name), false, name);
  assert.equal(RETIRED.includes('codexLane') || RETIRED.includes('executionStrategy'), false, 'live dagents settings are not retired');
  const retired = Object.fromEntries(RETIRED.map(name => [name, 'x']));
  w.writeConfig({ ...retired, codexLane: false, executionStrategy: 'parallel', bogus: 1, layout: 'wide' });
  const auto = w.cfgRun(['repair', '--auto']);
  const fixed = fixedLines(auto.stdout);
  assert.equal(fixed.length, RETIRED.length, auto.stdout);
  for (const line of fixed) assert.match(line, /backup ~\/\.dagents\/config\.json\.\d+\.bak$/);
  for (const name of RETIRED) assert.ok(fixed.some(l => l.includes(name)), name);
  assert.equal(auto.status, 1);
  assert.ok(leftLines(auto.stdout).every(l => / — run \/dagents:doctor$/.test(l)), auto.stdout);
  assert.deepEqual(w.configJson(), { codexLane: false, executionStrategy: 'parallel', bogus: 1, layout: 'wide' });
  const full = w.cfgRun(['repair']);
  assert.equal(full.status, 0, full.stdout + full.stderr);
  assert.deepEqual(w.configJson(), { codexLane: false, executionStrategy: 'parallel' });
  const clean = readFileSync(w.config, 'utf8');
  const again = w.cfgRun(['repair']);
  assert.equal(again.stdout, '');
  assert.equal(readFileSync(w.config, 'utf8'), clean);
  assert.equal(w.backups().length, 2);
});

test('A45: dagents doctor follows section 4 without the darkmem checks and reports the dforge 4.x layout as a left: line', t => {
  const w = messyWorld(t, 'dagents');
  mkdirSync(join(w.repo, '.dforge'), { recursive: true });
  const r = w.doctor(['--session', SID.caller]);
  const fixed = fixedLines(r.stdout); const left = leftLines(r.stdout);
  assert.ok(fixed.some(l => /run-dead/.test(l)), r.stdout);
  assert.ok(left.some(l => /beat 3m old/.test(l) && /run \/dagents:doctor and confirm/.test(l)), r.stdout);
  assert.ok(left.some(l => /beat unreadable/.test(l)), r.stdout);
  assert.ok(fixed.some(l => /density/.test(l) && /~\/\.dagents\/config\.json\.\d+\.bak/.test(l)), r.stdout);
  assert.ok(fixed.some(l => l.includes(w.missing)), r.stdout);
  assert.ok(fixed.some(l => l.includes(w.lockPath)), r.stdout);
  assert.ok(fixed.some(l => /finish lock/.test(l)), r.stdout);
  assert.ok(left.some(l => /dforge 4\.x layout found/.test(l) && /\/dagents:migrate/.test(l)), r.stdout);
  assert.equal(r.stdout.trim().split('\n').at(-1), `doctor: ${fixed.length} fixed, ${left.length} left`);
  assert.equal(r.status, 1);
  // POSIX PATH surgery: doctor.test.sh covers the node-missing doctor on every host.
  if (process.platform === 'win32') return;
  // no darkmem check: no node with stores applied still raises nothing about darkmem
  const w2 = world(t, 'dagents');
  const repoReal = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: w2.repo, encoding: 'utf8' }).stdout.trim();
  mkdirSync(join(w2.home, '.dforge'), { recursive: true });
  writeFileSync(join(w2.home, '.dforge/stores.json'), JSON.stringify({ [repoReal]: { documents: 'darkmem', progress: 'darkmem', project: 'p', mirror: join(w2.home, '.dforge/mirror/p') } }));
  const bin = toolDir(w2, { without: ['node'] });
  const r2 = w2.doctor(['--session', SID.caller], { env: { PATH: bin } });
  assert.doesNotMatch(r2.stdout, /darkmem|stores/i, r2.stdout);
});

test('A46: dagents session start runs its doctor as section 5 says, bounded where GNU timeout is missing', t => {
  const w = world(t, 'dagents');
  stoppedRun(w); w.beat(SID.a, 1900);
  const ok = sessionStart(w, 'startup');
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(w.active('run-dead'), false);
  assert.equal(w.read('run-dead').stoppedBy, 'new-session-0001');
  assert.ok(ok.doctor.some(l => l.startsWith('fixed: stopped auto run run-dead')), ok.context.slice(-800));
  assert.ok(ok.doctor.includes('fixed: stopped auto run run-dead — its owner session is gone; 1 pending decision'), ok.doctor.join('\n'));
  assert.ok(!ok.doctor.some(l => l.startsWith('pending decision:')), ok.doctor.join('\n'));
  const w1 = world(t, 'dagents');
  stoppedRun(w1); w1.beat(SID.a, 1900);
  assert.equal(sessionStart(w1, 'compact').doctor.length, 0);
  assert.equal(w1.active('run-dead'), true);
  // POSIX PATH surgery: stand-down.test.sh bounds the doctor without GNU timeout on every host.
  if (process.platform === 'win32') return;
  // GNU timeout under neither name: the doctor is still bounded to 10 s
  const w2 = world(t, 'dagents');
  stoppedRun(w2); w2.beat(SID.a, 1900);
  w2.writeConfig({ density: 'x' });
  const pidFile = join(w2.dir, 'sleeper.pid');
  const bin = toolDir(w2, { without: ['timeout', 'gtimeout'], stubs: { node: `case "$*" in *dagents-config.mjs*repair*) echo $$ > '${pidFile}'; exec sleep 30 ;; esac\nexec '${REAL_NODE}' "$@"` } });
  t.after(() => { try { const pid = Number(readFileSync(pidFile, 'utf8')); if (pid && /sleep/.test(readFileSync(`/proc/${pid}/cmdline`, 'utf8'))) process.kill(pid, 'SIGKILL'); } catch { /* gone */ } });
  const t0 = Date.now();
  const r = sessionStart(w2, 'startup', 'new-session-0001', { env: { PATH: bin }, timeout: 90000 });
  const elapsed = Date.now() - t0;
  assert.equal(r.status, 0, r.stderr);
  assert.equal(w2.active('run-dead'), false);
  assert.ok(r.doctor.some(l => l.startsWith('fixed: stopped auto run run-dead')), r.doctor.join('\n'));
  assert.ok(r.doctor.includes('timed out after 10 s; run /dagents:doctor'), r.doctor.join('\n'));
  assert.ok(elapsed >= 9000 && elapsed < 20000, `session start took ${elapsed} ms: the bound did not release it`);
});

test('A47: dagents\' migration takes a key it defines from the newest ~/.dforge/config.json.*.bak when the live file lacks it, and the live value when both hold it', t => {
  const migrate = live => {
    const w = world(t, 'dagents');
    mkdirSync(join(w.repo, 'docs/dforge/plans'), { recursive: true });
    writeFileSync(join(w.repo, 'docs/dforge/plans/p.md'), '# P\n\n### Task 1: one\n\n**Implementer:** dforge:impl-sonnet-low\n');
    gitIn(w, 'add', 'docs'); gitIn(w, 'commit', '-q', '-m', 'docs');
    mkdirSync(join(w.home, '.dforge'), { recursive: true });
    writeFileSync(join(w.home, '.dforge/config.json'), JSON.stringify(live));
    writeFileSync(join(w.home, '.dforge/config.json.100.bak'), '{"codexLane":true,"executionStrategy":"ask"}');
    writeFileSync(join(w.home, '.dforge/config.json.200.bak'), '{"codexLane":false,"executionStrategy":"parallel"}');
    writeFileSync(join(w.home, '.dforge/config.json.30.bak'), '{"codexLane":true,"executionStrategy":"ask"}');
    const r = w.script('dagents-migrate', []);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return JSON.parse(readFileSync(join(w.home, '.dagents/config.json'), 'utf8'));
  };
  const fromBackup = migrate({});
  assert.equal(fromBackup.codexLane, false);
  assert.equal(fromBackup.executionStrategy, 'parallel');
  const both = migrate({ codexLane: true });
  assert.equal(both.codexLane, true);
  assert.equal(both.executionStrategy, 'parallel');
});
