// Acceptance QA for "Node port: main's shell changes since the merge base"
// (docs/dforge/specs/2026-12-06-node-port-main-gap-design.md): the `test`
// statements, checked through scripts/auto-run, next-step, doctor,
// finish-lock and scripts/check-twins.mjs in throwaway repositories under a
// throwaway HOME. The Node port is the default; DFORGE_IMPL=sh and
// DAGENTS_IMPL=sh select the shell, which is the oracle of every differential
// check here.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// These rerun whole suites, which CI already runs as jobs of their own.
const LONG = process.env.NODE_PORT_ACCEPTANCE === '1' ? false : 'reruns whole suites; set NODE_PORT_ACCEPTANCE=1 to run';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PLUGINS = {
  dforge: { name: 'dforge', root: join(ROOT, 'plugins/dforge'), state: '.dforge', docs: 'docs/dforge', impl: 'DFORGE_IMPL', now: 'DFORGE_NOW', nosettings: 'DFORGE_NO_SETTINGS', bindWait: 'DFORGE_BIND_WAIT' },
  dagents: { name: 'dagents', root: join(ROOT, 'plugins/dagents'), state: '.dagents', docs: 'docs/dagents', impl: 'DAGENTS_IMPL', now: 'DAGENTS_NOW', nosettings: 'DAGENTS_NO_SETTINGS', bindWait: 'DAGENTS_BIND_WAIT' },
};
const BOTH = Object.values(PLUGINS);
const NOW = 1700000000;
const clock = () => Math.floor(Date.now() / 1000);
const REAL_NODE = process.execPath;
const REAL_JQ = spawnSync('bash', ['-c', 'command -v jq'], { encoding: 'utf8' }).stdout.trim();
const BASH = spawnSync('bash', ['-c', 'command -v bash'], { encoding: 'utf8' }).stdout.trim();
const lines = text => text.split('\n').filter(l => l !== '');

function cleanEnv(extra = {}) {
  const env = {};
  for (const name of ['PATH', 'LANG', 'LC_ALL', 'TMPDIR', 'TERM']) if (process.env[name] !== undefined) env[name] = process.env[name];
  return { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', ...extra };
}

const version = p => JSON.parse(readFileSync(join(p.root, '.claude-plugin/plugin.json'), 'utf8')).version;
const safe = sid => sid.replace(/[^A-Za-z0-9]/g, '-');

// A repository on main with one commit and a HOME of its own. IMPL is `sh`
// for the shell and `node` for the port (the plugins' default).
function world(t, p, impl = 'node', { pinned = false, env = {} } = {}) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'npmg-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = join(dir, 'home');
  const repo = join(dir, 'repo');
  mkdirSync(home, { recursive: true });
  const base = { HOME: home, [p.nosettings]: '1' };
  if (impl === 'sh') base[p.impl] = 'sh';
  if (pinned) base[p.now] = String(NOW);
  const w = { p, dir, home, repo, impl, env: cleanEnv({ ...base, ...env }) };
  spawnSync('git', ['init', '-q', '-b', 'main', repo], { env: w.env, timeout: 30000 });
  spawnSync('git', ['commit', '-q', '--allow-empty', '-m', 'init'], { cwd: repo, env: w.env, timeout: 30000 });
  w.git = (args, cwd = repo) => spawnSync('git', args, { cwd, env: w.env, encoding: 'utf8', timeout: 30000 });
  w.runs = join(repo, p.state, 'sdd/auto-run');
  w.sessions = join(home, '.claude', p.name, 'sessions');
  w.beats = join(w.sessions, 'cockpit');
  w.spec = `${p.docs}/specs/2026-12-06-widget-design.md`;
  w.script = (name, args = [], o = {}) => spawnSync(BASH, [join(p.root, 'scripts', name), ...args], {
    cwd: o.cwd ?? repo, env: { ...w.env, ...(o.env ?? {}) }, input: o.input ?? '', encoding: 'utf8', timeout: o.timeout ?? 120000, maxBuffer: 64 * 1024 * 1024,
  });
  w.ar = (session, args, o = {}) => w.script('auto-run', session ? ['--session', session, ...args] : args, o);
  w.runFile = id => join(w.runs, `${id}.json`);
  w.read = id => JSON.parse(readFileSync(w.runFile(id), 'utf8'));
  w.run = (id, session, extra = {}) => {
    mkdirSync(w.runs, { recursive: true });
    const body = {
      active: true, session, runId: id, rebind: false, stopped: null, startedAt: '2026-12-04T10:00:00Z', spec: w.spec, plan: null, register: null,
      base: 'main', phase: 'execute', regime: 'normal', pending: null, resumePrompt: null, launch: null, failures: 0, compactions: 0, resumes: 0,
      decisions: [], rulings: [], setupDue: false, stalls: 0, stalledAt: null, compactionsSinceTask: 0, progressMark: null, compactionsSinceProgress: 0,
      totals: {}, isolation: 'in-place', branch: null, branchBase: null, carried: null, startCheckout: null, workspace: repo, version: version(p), root: p.root, ...extra,
    };
    writeFileSync(w.runFile(id), JSON.stringify(body, null, 2));
    return w.runFile(id);
  };
  // A cockpit beat `age` seconds before `at` (the clock by default); `ended` is the age of an ended marker.
  w.beat = (sid, age, { ended, raw, at = pinned ? NOW : clock() } = {}) => {
    mkdirSync(w.beats, { recursive: true });
    const file = join(w.beats, safe(sid));
    if (raw !== undefined) writeFileSync(file, raw);
    else if (ended !== undefined) writeFileSync(file, `${at - age}\nended ${clock() - ended}\n`);
    else writeFileSync(file, `${at - age}\n`);
    return file;
  };
  w.record = (sid, extra) => {
    mkdirSync(join(w.sessions, 'by-id'), { recursive: true });
    writeFileSync(join(w.sessions, 'by-id', `${sid}.json`), JSON.stringify(extra));
  };
  w.age = (file, secondsAgo) => { const at = clock() - secondsAgo; utimesSync(file, at, at); };
  return w;
}

// `auto-run` with the cockpit's echo of the run binding, which start and
// resume wait for: each binding record is copied to its .seen name.
function arEchoed(w, session, args, { cwd = w.repo, env = {} } = {}) {
  return new Promise(resolve => {
    const child = spawn(BASH, [join(w.p.root, 'scripts/auto-run'), '--session', session, ...args], { cwd, env: { ...w.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout.on('data', d => { stdout += d; }); child.stderr.on('data', d => { stderr += d; });
    const dir = join(w.sessions, 'run');
    const echo = setInterval(() => {
      let names = [];
      try { names = readdirSync(dir).filter(n => n.endsWith('.json')); } catch { return; }
      for (const n of names) { try { writeFileSync(join(dir, n.replace(/\.json$/, '.seen')), readFileSync(join(dir, n))); } catch { /* being rewritten */ } }
    }, 30);
    const timer = setTimeout(() => child.kill('SIGKILL'), 60000);
    child.on('close', status => { clearInterval(echo); clearTimeout(timer); resolve({ status, stdout, stderr }); });
  });
}

// path -> content of every file under DIRS (relative to the world).
function snapshot(w, ...dirs) {
  const out = new Map();
  const walk = d => {
    let names;
    try { names = readdirSync(d); } catch { return; }
    for (const n of names) {
      const f = join(d, n);
      let st;
      try { st = statSync(f); } catch { continue; }
      if (st.isDirectory()) walk(f);
      else out.set(relative(w.dir, f), readFileSync(f, 'utf8'));
    }
  };
  for (const d of dirs) walk(d);
  return out;
}
const mask = (w, text) => text.split(w.dir).join('@');
const maskMap = (w, m) => new Map([...m].map(([k, v]) => [k, mask(w, v).replace(/impl=(sh|node)/g, 'impl=X')]));

// One call of the same argument list in a shell world and a node world, each
// built by SETUP: both print the same stdout and stderr, exit the same and
// leave the same files.
function differ(t, p, setup, args, { session = 's-call', cwd, pinned = true, env, watch } = {}) {
  const sh = world(t, p, 'sh', { pinned, env });
  const nd = world(t, p, 'node', { pinned, env });
  for (const w of [sh, nd]) setup?.(w);
  const watched = w => (watch ? watch(w) : [join(w.repo, p.state), join(w.home, '.claude')]);
  const r = [sh, nd].map(w => {
    const out = w.ar(session, args, { cwd: cwd?.(w) });
    return { w, status: out.status, stdout: mask(w, out.stdout), stderr: mask(w, out.stderr), files: maskMap(w, snapshot(w, ...watched(w))) };
  });
  return r;
}
function assertSame(r, label) {
  const [a, b] = r;
  assert.equal(b.stdout, a.stdout, `${label}: stdout`);
  assert.equal(b.stderr, a.stderr, `${label}: stderr`);
  assert.equal(b.status, a.status, `${label}: exit`);
  assert.deepEqual([...b.files.keys()].sort(), [...a.files.keys()].sort(), `${label}: written files`);
  for (const [k, v] of a.files) assert.equal(b.files.get(k), v, `${label}: ${k}`);
}

// ---------------------------------------------------------------- stale stops

// A repository with a dead owner (31 minutes), a gone owner (200 s), a live
// one, an unreadable beat, a run with decisions, rulings and control
// characters, and the caller's own run whose beat is the oldest.
function staleSetup(w) {
  w.run('r-dead', 's-dead', { startedAt: '2026-12-04T10:00:01Z' });
  w.beat('s-dead', 31 * 60);
  w.run('r-gone', 's-gone', { startedAt: '2026-12-04T10:00:02Z' });
  w.beat('s-gone', 200);
  w.run('r-live', 's-live', { startedAt: '2026-12-04T10:00:03Z' });
  w.beat('s-live', 3);
  w.run('r-bad', 's-bad', { startedAt: '2026-12-04T10:00:04Z' });
  w.beat('s-bad', 0, { raw: 'abc\n' });
  w.run('r-ctl', 's-ctl', {
    startedAt: '2026-12-04T10:00:05Z', spec: 'docs/a\u001b[2Jb.md', decisions: [{ id: 'd1', question: 'Which one?' }, { id: 'd2', question: 'And?' }], rulings: ['rule\none', 'x\u001b]0;t\u0007y'],
  });
  w.beat('s-ctl', 40 * 60);
  w.run('r-self', 's-call', { startedAt: '2026-12-04T10:00:06Z' });
  w.beat('s-call', 50 * 60);
}

const STALE_CALLS = [
  ['stop', '--stale'],
  ['stop', '--stale', '--dead'],
  ['stop', '--stale', '--dry-run'],
  ['stop', '--stale', '--dead', '--dry-run'],
  ['stop', '--stale', '--run', 'r-dead'],
  ['stop', '--stale', '--run', 'r-gone', '--run', 'r-dead'],
  ['stop', '--stale', '--dead', '--run', 'r-gone'],
  ['stop', '--stale', '--run', 'r-live'],
  ['stop', '--stale', '--run', 'r-nope'],
  ['stop', '--stale', '--run', 'r-bad', '--dry-run'],
  ['stop', '--stale', '--dead', '--dry-run', '--run', 'r-dead', '--run', 'r-ctl'],
  ['stop', '--stale', '--dry-run', '--run', 'r-self'],
];

for (const p of BOTH) {
  test(`A2: ${p.name}: every stop --stale argument list prints, exits and writes the same on node as on the shell`, t => {
    for (const args of STALE_CALLS) assertSame(differ(t, p, staleSetup, args), args.join(' '));
    // no owner gone: both exit 3 with the same line
    const quiet = w => { w.run('r-live', 's-live'); w.beat('s-live', 3); };
    for (const args of [['stop', '--stale'], ['stop', '--stale', '--dead'], ['stop', '--stale', '--dry-run']]) assertSame(differ(t, p, quiet, args), `quiet ${args.join(' ')}`);
    const w = world(t, p, 'node', { pinned: true });
    quiet(w);
    const r = w.ar('s-call', ['stop', '--stale']);
    assert.equal(r.status, 3);
    assert.equal(r.stderr, 'auto-run: no auto run has a gone owner\n');
  });

  test(`A2: ${p.name}: the literal output of the stale stop`, t => {
    const w = world(t, p, 'node', { pinned: true });
    staleSetup(w);
    const dry = w.ar('s-call', ['stop', '--stale', '--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.deepEqual(lines(dry.stdout).filter(l => l.includes('would stop')).map(l => l.replace(/\(.*?\)/, '(S)')).sort(), [
      'auto-run: would stop r-bad (S) — owner session s-bad is gone (beat unreadable)',
      'auto-run: would stop r-ctl (S) — owner session s-ctl is gone (beat 40m old)',
      'auto-run: would stop r-dead (S) — owner session s-dead is gone (beat 31m old)',
      'auto-run: would stop r-gone (S) — owner session s-gone is gone (beat 3m old)',
    ]);
    const stop = w.ar('s-call', ['stop', '--stale', '--dead', '--run', 'r-dead']);
    assert.equal(stop.status, 0, stop.stderr);
    assert.match(stop.stdout, /^auto-run: stopped r-dead \(.*\) — owner session s-dead is gone \(beat 31m old\)$/m);
    assert.match(stop.stdout, /^auto-run: end of stop r-dead$/m);
    assert.equal(w.read('r-dead').active, false);
    assert.equal(w.read('r-dead').stopped, 'owner session s-dead is gone (beat 31m old; stopped by session s-call)');
    assert.equal(w.read('r-gone').active, true);
    const unknown = w.ar('s-call', ['stop', '--stale', '--run', 'r-nope']);
    assert.match(unknown.stderr, /r-nope/);
  });
}

for (const p of BOTH) {
  for (const impl of ['node']) {
    test(`A3: ${p.name}: stop --stale never stops the caller's own run, and --dry-run leaves every run file byte-identical`, t => {
      const w = world(t, p, impl, { pinned: true });
      staleSetup(w);
      const before = snapshot(w, w.runs);
      const dry = w.ar('s-call', ['stop', '--stale', '--dry-run']);
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /would stop r-dead/);
      assert.doesNotMatch(dry.stdout, /r-self/);
      const after = snapshot(w, w.runs);
      for (const [file, text] of before) assert.equal(after.get(file), text, `${file} changed by --dry-run`);
      for (const args of [['stop', '--stale'], ['stop', '--stale', '--dead'], ['stop', '--stale', '--run', 'r-self'], ['stop', '--stale', '--dead', '--run', 'r-self', '--run', 'r-dead']]) {
        const r = w.ar('s-call', args);
        assert.doesNotMatch(r.stdout, /stopped r-self|would stop r-self/, args.join(' '));
        assert.equal(w.read('r-self').active, true, `${args.join(' ')} stopped the caller's own run`);
      }
      assert.equal(w.read('r-dead').active, false);
      assert.equal(w.read('r-live').active, true);
    });
  }
}

// ------------------------------------------------------ the dead-session judge

// Each case: a world, the verdict of `stop --stale --dead --dry-run --run RID`, the reason it prints.
const JUDGE_CASES = [
  ['ended 5 minutes ago, beat fresh', w => { w.run('r1', 's1'); w.beat('s1', 0, { ended: 5 * 60 }); }, 'ended'],
  ['ended 4 minutes ago, beat fresh', w => { w.run('r1', 's1'); w.beat('s1', 0, { ended: 4 * 60 }); }, null],
  ['beat 30 minutes old', w => { w.run('r1', 's1'); w.beat('s1', 30 * 60); }, 'beat 30m old'],
  ['beat 29 minutes old', w => { w.run('r1', 's1'); w.beat('s1', 29 * 60); }, null],
  ['beat 181 seconds old', w => { w.run('r1', 's1'); w.beat('s1', 181); }, null],
  ['an unreadable beat', w => { w.run('r1', 's1'); w.beat('s1', 0, { raw: 'abc\n' }); }, null],
  ['no beat, transcript idle 61 minutes', w => { w.run('r1', 's1'); const f = transcript(w, 's1'); w.age(f, 61 * 60); }, 'no beat, transcript idle 1h'],
  ['no beat, transcript idle 30 minutes', w => { w.run('r1', 's1'); const f = transcript(w, 's1'); w.age(f, 30 * 60); }, null],
  ['no beat, no transcript, run file idle 25 hours', w => { const f = w.run('r1', 's1'); w.age(f, 25 * 3600); }, 'orphan run file'],
  ['no beat, no transcript, run file idle 23 hours', w => { const f = w.run('r1', 's1'); w.age(f, 23 * 3600); }, null],
  ['no beat, no transcript, run file idle 5 minutes', w => { w.run('r1', 's1'); }, null],
];
function transcript(w, sid) {
  const dir = join(w.home, '.claude/projects/p');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${sid}.jsonl`);
  writeFileSync(file, '{}\n');
  w.record(sid, { transcript_path: file });
  return file;
}

for (const p of BOTH) {
  test(`A4: ${p.name}: the dead-session judge on node agrees with the shell's session_dead on every case`, t => {
    for (const [name, setup, reason] of JUDGE_CASES) {
      for (const impl of ['sh', 'node']) {
        const w = world(t, p, impl);
        setup(w);
        const r = w.ar('s-call', ['stop', '--stale', '--dead', '--dry-run', '--run', 'r1']);
        const would = lines(r.stdout).find(l => l.includes('would stop r1'));
        if (reason === null) {
          assert.equal(would, undefined, `${impl}: ${name} must not be dead: ${r.stdout}${r.stderr}`);
          assert.equal(r.status, 3, `${impl}: ${name}: ${r.stderr}`);
        } else {
          assert.equal(r.status, 0, `${impl}: ${name}: ${r.stderr}`);
          assert.ok(would?.endsWith(`owner session s1 is gone (${reason})`), `${impl}: ${name}: [${would}]`);
        }
      }
    }
  });
}

// ----------------------------------------------- arithmetic on text from a file

for (const p of BOTH) {
  test(`A9: ${p.name}: the octal-number error of a beat and of an ended marker names the shell's own line`, t => {
    const cases = [
      ['a beat of 08', w => { w.run('r1', 's1'); w.beat('s1', 0, { raw: '08\n' }); }, 63, ['stop', '--stale', '--dry-run']],
      ['an ended marker of 08', w => { w.run('r1', 's1'); w.beat('s1', 0, { raw: `${clock()}\nended 08\n` }); }, 112, ['stop', '--stale', '--dead', '--dry-run']],
    ];
    for (const [name, setup, line, args] of cases) {
      const r = differ(t, p, setup, args, { pinned: false });
      assert.ok(r[0].stderr.includes(`session-live.sh: line ${line}: `), `the shell names line ${line} for ${name}: ${r[0].stderr}`);
      assert.ok(r[1].stderr.includes(`session-live.sh: line ${line}: `), `node names line ${line} for ${name}: ${r[1].stderr}`);
      const shellError = lines(r[0].stderr).find(l => l.includes(`session-live.sh: line ${line}: `));
      assert.ok(r[1].stderr.includes(shellError), `node prints the shell's own error line for ${name}: ${r[1].stderr}`);
      assert.equal(r[1].status, r[0].status, name);
      assert.equal(r[1].stdout, r[0].stdout, name);
    }
  });
}

test('A9: dforge: the octal-number error of DFORGE_BIND_WAIT on start names the shell line', async t => {
  const p = PLUGINS.dforge;
  const out = [];
  for (const impl of ['sh', 'node']) {
    const w = world(t, p, impl, { pinned: false, env: { [p.bindWait]: '08' } });
    w.beat('s1', 0);
    const r = await arEchoed(w, 's1', ['start', '--spec', w.spec, '--isolation', 'in-place']);
    out.push({ status: r.status, stderr: mask(w, r.stderr), stdout: mask(w, r.stdout) });
  }
  assert.match(out[0].stderr, /auto-run\.sh: line \d+: 08: value too great for base/);
  assert.equal(out[1].stderr, out[0].stderr);
  assert.equal(out[1].status, out[0].status);
});

// ------------------------------------------------------------------ cd-prefix

// Directories around a repository: START (where the session began), a linked
// worktree W with a subdirectory, a second repository with a worktree OW, and
// a plain directory P.
function cdWorld(t, p, impl, o = {}) {
  const w = world(t, p, impl, o);
  w.start = join(w.dir, 'start');
  w.W = join(w.dir, 'cd-w');
  w.Q = join(w.dir, "cd q'x");
  w.other = join(w.dir, 'other');
  w.OW = join(w.dir, 'other-w');
  w.P = join(w.dir, 'plain');
  for (const d of [w.start, w.P]) mkdirSync(d, { recursive: true });
  w.git(['worktree', 'add', '-q', '-b', 'cd-w', w.W]);
  w.git(['worktree', 'add', '-q', '-b', 'cd-q', w.Q]);
  mkdirSync(join(w.W, 'sub'));
  spawnSync('git', ['init', '-q', '-b', 'main', w.other], { env: w.env });
  spawnSync('git', ['commit', '-q', '--allow-empty', '-m', 'init'], { cwd: w.other, env: w.env });
  spawnSync('git', ['worktree', 'add', '-q', '-b', 'o-w', w.OW], { cwd: w.other, env: w.env });
  w.record('s-cd', { cwd: w.start });
  w.beat('s-cd', 0);
  w.top = d => realpathSync.native(w.git(['rev-parse', '--show-toplevel'], d).stdout.trim());
  return w;
}

for (const p of BOTH) {
  test(`A5: ${p.name}: cd-prefix --dir answers with no run bound, refuses what is no top-level checkout of the repository`, t => {
    const w = cdWorld(t, p, 'node');
    const ok = w.ar('s-cd', ['cd-prefix', '--dir', w.W]);
    assert.equal(ok.stdout, `cd '${w.top(w.W)}' && `);
    assert.equal(ok.status, 0, ok.stderr);
    const quoted = w.ar('s-cd', ['cd-prefix', '--dir', w.Q]);
    assert.equal(quoted.stdout, `cd '${w.top(w.Q).replace(/'/g, "'\\''")}' && `);
    for (const dir of [w.P, w.other, w.OW, join(w.W, 'sub')]) {
      const r = w.ar('s-cd', ['cd-prefix', '--dir', dir]);
      assert.equal(r.status, 4, `${dir}: ${r.stdout}${r.stderr}`);
      assert.equal(r.stdout, '', dir);
      assert.ok(r.stderr.includes(dir), `names ${dir}: ${r.stderr}`);
    }
    // inside the directory the session started in, or with no session record: nothing, exit 0
    w.record('s-in', { cwd: w.dir });
    w.beat('s-in', 0);
    const inside = w.ar('s-in', ['cd-prefix', '--dir', w.W]);
    assert.deepEqual([inside.stdout, inside.status], ['', 0]);
    const norec = w.ar('s-none', ['cd-prefix', '--dir', w.W]);
    assert.deepEqual([norec.stdout, norec.status], ['', 0]);
  });

  test(`A5: ${p.name}: cd-prefix --dir matches the shell in every case`, t => {
    const dirs = w => [w.W, w.Q, w.P, w.other, w.OW, join(w.W, 'sub'), join(w.dir, 'missing')];
    const probe = cdWorld(t, p, 'sh');
    const n = dirs(probe).length;
    for (let i = 0; i < n; i++) {
      const r = (() => {
        const sh = cdWorld(t, p, 'sh', { pinned: true });
        const nd = cdWorld(t, p, 'node', { pinned: true });
        return [sh, nd].map(w => {
          const out = w.ar('s-cd', ['cd-prefix', '--dir', dirs(w)[i]]);
          return { status: out.status, stdout: mask(w, out.stdout), stderr: mask(w, out.stderr) };
        });
      })();
      assert.deepEqual(r[1], r[0], `case ${i}`);
    }
  });

  test(`A17: ${p.name}: the usage errors of stop and cd-prefix print the same text on both implementations`, t => {
    const lists = [['stop', '--stale', '--bogus'], ['stop', '--run', 'x'], ['stop', '--stale', '--run'], ['stop', '--dry-run'], ['stop', '--stale', 'extra'],
      ['cd-prefix', '--dir'], ['cd-prefix', '--dir', ''], ['cd-prefix', 'x'], ['cd-prefix', '--dir', 'a', 'b'], ['cd-prefix', '--bogus']];
    if (p.name === 'dforge') lists.push(['bound', 'x'], ['bound', '--dir', 'x']);
    for (const args of lists) {
      const r = differ(t, p, w => { w.beat('s-call', 0); }, args, { pinned: true });
      // the one line the two usage texts differ in on purpose (the differential suites map it too)
      r[0].stderr = r[0].stderr.replace('1 failed (no handoff file, or jq or mktemp failed);', '1 failed (no handoff file, or node failed);');
      assertSame(r, args.join(' '));
      assert.equal(r[1].status, 2, `${args.join(' ')} is a usage error: ${r[1].stdout}${r[1].stderr}`);
      assert.match(r[1].stderr, /^usage: auto-run/);
    }
  });
}

test('A5: dforge: a plain cd-prefix checks the run\'s checkout against the run\'s repository and a refusal is logged on a bound run', async t => {
  const p = PLUGINS.dforge;
  const w = cdWorld(t, p, 'node');
  const started = await arEchoed(w, 's-cd', ['start', '--spec', w.spec, '--isolation', 'in-place']);
  assert.equal(started.status, 0, started.stderr);
  const [id] = readdirSync(w.runs).filter(n => n.endsWith('.json')).map(n => n.replace(/\.json$/, ''));
  const setWorkspace = dir => { const f = w.runFile(id); const j = JSON.parse(readFileSync(f, 'utf8')); j.workspace = dir; writeFileSync(f, JSON.stringify(j)); };
  const logged = () => lines(w.ar('s-cd', ['log']).stdout).filter(l => l.includes('cd-refused'));
  setWorkspace(w.OW);
  const refused = w.ar('s-cd', ['cd-prefix']);
  assert.deepEqual([refused.status, refused.stdout], [4, '']);
  setWorkspace(w.W);
  const accepted = w.ar('s-cd', ['cd-prefix']);
  assert.deepEqual([accepted.status, accepted.stdout], [0, `cd '${w.top(w.W)}' && `]);
  assert.equal(logged().filter(l => l.includes(w.OW)).length, 1, `the refused workspace is logged once: ${w.ar('s-cd', ['log']).stdout}`);
  assert.equal(logged().filter(l => l.includes(w.P)).length, 0);
  const dir = w.ar('s-cd', ['cd-prefix', '--dir', w.P]);
  assert.deepEqual([dir.status, dir.stdout], [4, '']);
  assert.equal(logged().filter(l => l.includes(w.P)).length, 1, 'a refused --dir is logged on a bound run');
  // with no run bound to the session, a refusal leaves no row anywhere
  w.record('s-cd2', { cwd: w.start });
  w.beat('s-cd2', 0);
  const other = w.ar('s-cd2', ['cd-prefix', '--dir', w.P]);
  assert.equal(other.status, 4);
  assert.equal(logged().filter(l => l.includes(w.P)).length, 1);
});

test('A5: dforge: next-step prints a cd prefix only when a run is bound', async t => {
  const p = PLUGINS.dforge;
  const plan = `${p.docs}/plans/2026-12-06-widget.md`;
  const outputs = [];
  for (const impl of ['sh', 'node']) {
    const w = cdWorld(t, p, impl);
    mkdirSync(join(w.repo, p.docs, 'plans'), { recursive: true });
    mkdirSync(join(w.repo, p.docs, 'specs'), { recursive: true });
    writeFileSync(join(w.repo, w.spec), '# S\n');
    writeFileSync(join(w.repo, plan), `# Widget\n\n**Spec:** \`${w.spec}\`\n**Execution:** inline — \`claude --model opus --effort high\` — small\n\n### Task 1: One\n\nBody.\n`);
    writeFileSync(join(w.repo, '.gitignore'), '.dforge/\n');
    w.git(['add', '-A']); w.git(['commit', '-q', '-m', 'plan']);
    const nextStep = () => w.script('next-step', ['--print', plan], { env: { CLAUDE_CODE_SESSION_ID: 's-cd' } });
    const unbound = nextStep();
    assert.equal(unbound.status, 0, unbound.stderr);
    const started = await arEchoed(w, 's-cd', ['start', '--spec', w.spec, '--isolation', 'in-place']);
    assert.equal(started.status, 0, started.stderr);
    w.beat('s-cd', 0);
    const bound = nextStep();
    assert.equal(bound.status, 0, bound.stderr);
    outputs.push({ unbound: mask(w, unbound.stdout), bound: mask(w, bound.stdout), root: w.repo });
  }
  for (const o of outputs) {
    assert.doesNotMatch(o.unbound, /starts elsewhere/);
    assert.match(o.bound, /Your session starts elsewhere: run every command as `cd '@\/repo' && …`\./);
  }
  assert.equal(outputs[1].unbound, outputs[0].unbound);
  assert.equal(outputs[1].bound, outputs[0].bound);
});

// ------------------------------------------------- start, lock and launch words

test('A6: dforge, dagents: a session holding the finish lock starts an in-place run on HEAD\'s branch, not the lock\'s primaryBranch', async t => {
  for (const p of BOTH) {
    for (const impl of ['sh', 'node']) {
      const w = world(t, p, impl, { env: { [p.bindWait]: '5' } });
      w.beat('s-fl', 0);
      const take = w.script('finish-lock', ['--session', 's-fl', 'take', '--base', 'main']);
      assert.equal(take.status, 0, `${p.name} ${impl}: ${take.stdout}${take.stderr}`);
      const lockFile = join(w.repo, p.state, 'sdd/finish-lock.json');
      const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
      assert.equal(lock.primaryBranch, 'main');
      w.git(['switch', '-q', '-c', 'feature-x']);
      const started = await arEchoed(w, 's-fl', ['start', '--spec', w.spec, '--isolation', 'in-place']);
      assert.equal(started.status, 0, `${p.name} ${impl}: ${started.stderr}`);
      assert.doesNotMatch(started.stderr, /finish lock|held by/i, `${p.name} ${impl}`);
      const [id] = readdirSync(w.runs).filter(n => n.endsWith('.json')).map(n => n.replace(/\.json$/, ''));
      assert.equal(w.read(id).base, 'feature-x', `${p.name} ${impl}: base`);
      assert.equal(w.read(id).active, true);
    }
  }
});

// A feature workspace (a linked worktree a register owns) with a lane cut from
// it, in a repository of plugin P.
function laneWorld(t, p, impl, env = {}) {
  const w = world(t, p, impl, { env });
  const docs = join(w.repo, p.docs);
  for (const d of ['plans', 'specs', 'registers']) mkdirSync(join(docs, d), { recursive: true });
  writeFileSync(join(w.repo, w.spec), '# S\n');
  const register = `${p.docs}/registers/demo.md`;
  writeFileSync(join(w.repo, register), `# R\n\n**Source:** t\n**Covers:** ${w.spec}\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | a | ${w.spec} | - | open | - |\n`);
  writeFileSync(join(w.repo, '.gitattributes'), `${p.docs}/plans/completed.md merge=union\n`);
  writeFileSync(join(w.repo, '.gitignore'), `${p.state}/\n`);
  w.git(['add', '-A']); w.git(['commit', '-q', '-m', 'fixture']);
  const create = w.script('workspace', ['create', '--programme', register]);
  assert.equal(create.status, 0, `${p.name} workspace create: ${create.stdout}${create.stderr}`);
  w.ws = create.stdout.split('\n')[0].replace(/^workspace /, '');
  const plan = `${p.docs}/plans/2026-12-06-demo.md`;
  mkdirSync(join(w.ws, p.docs, 'plans'), { recursive: true });
  writeFileSync(join(w.ws, plan), `# Demo\n\n**Spec:** \`${w.spec}\`\n**Execution:** inline — \`claude --model sonnet --effort high\` — small\n\n### Task 1: One\n\nBody.\n`);
  w.git(['add', '-A'], w.ws); w.git(['commit', '-q', '-m', 'plan'], w.ws);
  const lane = w.script('workspace', ['lane', 'open', '--plan', plan], { cwd: w.ws });
  assert.equal(lane.status, 0, `${p.name} lane open: ${lane.stdout}${lane.stderr}`);
  w.lane = lane.stdout.split('\n')[0].replace(/^lane /, '');
  w.record$ = join(w.ws, p.state, 'sdd/workspace.json');
  return w;
}

for (const p of BOTH) {
  test(`A7: ${p.name}: start reports a missing cockpit before the workspace isolation notice`, t => {
    const out = [];
    for (const impl of ['sh', 'node']) {
      const w = laneWorld(t, p, impl);
      const r = w.ar('s-nobeat', ['start', '--spec', w.spec], { cwd: w.ws });
      out.push({ status: r.status, stdout: r.stdout, stderr: mask(w, r.stderr) });
    }
    assert.deepEqual(out[0], { status: 2, stdout: '', stderr: 'auto-run: no live cockpit in this session\n' });
    assert.deepEqual(out[1], out[0]);
  });

  test(`A7: ${p.name}: a lane whose workspace records an empty branch takes HEAD's branch as its base`, async t => {
    const bases = [];
    for (const impl of ['sh', 'node']) {
      const w = laneWorld(t, p, impl, { [p.bindWait]: '5' });
      const read = () => w.runsIn(w.repo);
      w.runsIn = dir => { const d = join(dir, p.state, 'sdd/auto-run'); return readdirSync(d).filter(n => n.endsWith('.json')).map(n => JSON.parse(readFileSync(join(d, n), 'utf8'))); };
      const record = JSON.parse(readFileSync(w.record$, 'utf8'));
      assert.equal(record.branch, 'feat/demo');
      w.beat('s-lane', 0);
      const first = await arEchoed(w, 's-lane', ['start', '--spec', w.spec], { cwd: w.lane });
      assert.equal(first.status, 0, `${impl}: ${first.stderr}`);
      const withBranch = read()[0].base;
      rmSync(join(w.repo, p.state, 'sdd/auto-run'), { recursive: true, force: true });
      writeFileSync(w.record$, JSON.stringify({ ...record, branch: '' }));
      const second = await arEchoed(w, 's-lane', ['start', '--spec', w.spec], { cwd: w.lane });
      assert.equal(second.status, 0, `${impl}: ${second.stderr}`);
      bases.push({ impl, withBranch, empty: read()[0].base, head: w.git(['branch', '--show-current'], w.lane).stdout.trim() });
    }
    for (const b of bases) {
      assert.equal(b.withBranch, 'feat/demo', `${b.impl}: the workspace branch is a lane's base`);
      assert.equal(b.empty, b.head, `${b.impl}: an empty workspace branch falls back to HEAD's branch`);
      assert.match(b.empty, /--demo$/);
    }
  });

  test(`A7: ${p.name}: next-step copies only launch words into the printed launch line`, t => {
    const plan = `${p.docs}/plans/2026-12-06-widget.md`;
    const variants = [
      ['claude --model opus --effort high && echo pwned', 'claude --model opus --effort high'],
      ['claude --model opus --effort high; touch pwned', 'claude --model opus --effort high'],
      ['claude --model claude-opus-5-5[1m] --effort max', 'claude --model claude-opus-5-5[1m] --effort max'],
      ['claude --model $(touch pwned) --effort high', null],
      ['claude --model "a b" --effort high', null],
    ];
    for (const [exec, want] of variants) {
      const runs = ['sh', 'node'].map(impl => {
        const w = world(t, p, impl);
        mkdirSync(join(w.repo, p.docs, 'plans'), { recursive: true });
        mkdirSync(join(w.repo, p.docs, 'specs'), { recursive: true });
        writeFileSync(join(w.repo, w.spec), '# S\n');
        writeFileSync(join(w.repo, plan), `# Widget\n\n**Spec:** \`${w.spec}\`\n**Execution:** inline — \`${exec}\` — small\n\n### Task 1: One\n\nBody.\n`);
        writeFileSync(join(w.repo, '.gitignore'), `${p.state}/\n`);
        w.git(['add', '-A']); w.git(['commit', '-q', '-m', 'plan']);
        const r = w.script('next-step', ['--print', plan], { env: { CLAUDE_CODE_SESSION_ID: 's-ns' } });
        assert.equal(r.status, 0, `${impl}: ${r.stderr}`);
        return mask(w, r.stdout);
      });
      assert.equal(runs[1], runs[0], exec);
      const launch = lines(runs[1]).find(l => l.startsWith('cd ') && l.includes(' && '));
      if (want === null) {
        assert.equal(launch, undefined, `no launch words, so no launch line: ${runs[1]}`);
        assert.doesNotMatch(runs[1], /pwned|\$\(/, exec);
        continue;
      }
      assert.ok(launch, `a launch line: ${runs[1]}`);
      const printed = launch.slice(launch.indexOf(' && ') + 4);
      if (want) assert.equal(printed, want, exec);
      assert.doesNotMatch(runs[1], /pwned|\$\(/, exec);
      assert.match(printed, /^(claude --model [\][A-Za-z0-9._:@/+=-]+ --effort [a-z]+|codex -m [^ ]+ -c [^ ]+)$/, `only launch words: ${printed}`);
    }
  });
}

// ------------------------------------------------------------ tools on PATH

// A directory of every tool the system has under /usr and /bin, minus
// WITHOUT, with STUBS (name -> script text) in their place; `node` is always
// the running node unless it is stubbed or left out.
function toolDir(w, { without = [], stubs = {} } = {}) {
  const bin = join(w.dir, `bin-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(bin);
  const skip = new Set(without);
  for (const [name, text] of Object.entries(stubs)) { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755); }
  for (const dir of ['/usr/bin', '/bin', '/usr/local/bin', '/usr/sbin', '/sbin']) {
    let names;
    try { names = readdirSync(dir); } catch { continue; }
    for (const name of names) {
      if (skip.has(name) || existsSync(join(bin, name))) continue;
      try { symlinkSync(join(dir, name), join(bin, name)); } catch { /* raced */ }
    }
  }
  if (!skip.has('node') && !existsSync(join(bin, 'node'))) symlinkSync(REAL_NODE, join(bin, 'node'));
  return bin;
}
const recorder = (log, real) => `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`;

test('A8: dforge: auto-run bound runs in Node: exit 0 bound, exit 3 and the not-bound line when not, nothing on stdout', async t => {
  const p = PLUGINS.dforge;
  const w = world(t, p, 'node');
  const nodeLog = join(w.dir, 'node.log');
  const bin = toolDir(w, { stubs: { node: recorder(nodeLog, REAL_NODE) } });
  const env = { PATH: `${bin}:${process.env.PATH}` };
  const unbound = w.ar('s-b', ['bound'], { env });
  assert.deepEqual([unbound.status, unbound.stdout, unbound.stderr], [3, '', 'auto-run: no auto run is bound to this session\n']);
  w.beat('s-b', 0);
  const started = await arEchoed(w, 's-b', ['start', '--spec', w.spec, '--isolation', 'in-place']);
  assert.equal(started.status, 0, started.stderr);
  writeFileSync(nodeLog, '');
  const bound = w.ar('s-b', ['bound'], { env });
  assert.deepEqual([bound.status, bound.stdout, bound.stderr], [0, '', '']);
  assert.match(readFileSync(nodeLog, 'utf8'), /auto-run/, 'bound ran under node');
  const shell = world(t, p, 'sh');
  const shUnbound = shell.ar('s-b', ['bound']);
  assert.deepEqual([shUnbound.status, shUnbound.stdout, shUnbound.stderr], [unbound.status, unbound.stdout, unbound.stderr]);
});

test('A8: dforge: auto-run bound with no node on PATH exits 2 with the node-is-required line, as status does', t => {
  const p = PLUGINS.dforge;
  const w = world(t, p, 'node');
  const bin = toolDir(w, { without: ['node', 'nodejs'] });
  const env = { PATH: bin };
  assert.equal(spawnSync('/bin/sh', ['-c', 'command -v node'], { env, encoding: 'utf8' }).stdout.trim(), '', 'the fixture PATH has no node');
  const status = w.ar('s-b', ['status'], { env });
  const bound = w.ar('s-b', ['bound'], { env });
  assert.equal(status.status, 2);
  assert.match(status.stderr, /node is required/);
  assert.deepEqual([bound.status, bound.stdout], [2, '']);
  assert.match(bound.stderr, /node is required/);
  assert.equal(bound.stderr, status.stderr);
});

test('A8: dagents: auto-run bound stays the shell\'s usage exit 2', t => {
  const p = PLUGINS.dagents;
  const r = differ(t, p, w => w.beat('s-call', 0), ['bound'], { pinned: true });
  assertSame(r, 'bound');
  assert.equal(r[1].status, 2);
  assert.equal(r[1].stdout, '');
  assert.match(r[1].stderr, /^usage: auto-run/);
  assert.doesNotMatch(r[1].stderr, /\bbound \|/, 'dagents lists no bound subcommand');
});

// ---------------------------------------------- doctor --auto: no node, no jq

for (const p of BOTH) {
  test(`A18: ${p.name}: with only a stopped run file and no active one, doctor --auto starts no node and no jq`, t => {
    const w = world(t, p, 'node');
    w.run('run-stopped', 's-owner', { active: false, stopped: 'stopped by hand', stoppedAt: '2026-12-04T10:00:00Z' });
    const jqLog = join(w.dir, 'jq.log'); const nodeLog = join(w.dir, 'node.log');
    const bin = toolDir(w, { stubs: { jq: recorder(jqLog, REAL_JQ), node: recorder(nodeLog, REAL_NODE) } });
    const env = { PATH: `${bin}:${process.env.PATH}` };
    const r = w.script('doctor', ['--auto', '--session', 's-caller'], { env });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(existsSync(jqLog), false, existsSync(jqLog) ? readFileSync(jqLog, 'utf8') : '');
    assert.equal(existsSync(nodeLog), false, existsSync(nodeLog) ? readFileSync(nodeLog, 'utf8') : '');
    // control: the recorder logs a node start when a run is active
    w.run('run-live', 's-live'); w.beat('s-live', 5);
    mkdirSync(join(w.home, p.state === '.dforge' ? '.dforge' : '.dagents'), { recursive: true });
    writeFileSync(join(w.home, p.state, 'config.json'), '{}');
    w.script('doctor', ['--auto', '--session', 's-caller'], { env });
    assert.equal(existsSync(nodeLog), true, 'the recorder sees a node start when there is a run to read');
  });
}

// --------------------------------------------------------- process counts

const HAS_STRACE = spawnSync('strace', ['-V'], { encoding: 'utf8' }).status === 0;
// Processes SUBCOMMAND starts (clones that are no threads, forks, vforks) as
// session SESSION in the world's repository, and the node starts a probe saw.
function tracedCount(w, subcommand, session) {
  const nodeLog = join(w.dir, 'node-starts.log');
  writeFileSync(nodeLog, '');
  const bin = toolDir(w, { stubs: { node: recorder(nodeLog, REAL_NODE) } });
  const trace = join(w.dir, `trace-${Math.random().toString(36).slice(2, 8)}`);
  const r = spawnSync('strace', ['-f', '-qq', '-s', '4096', '-o', trace, '-e', 'trace=execve,clone,clone3,fork,vfork', BASH, join(w.p.root, 'scripts/auto-run'), ...subcommand], {
    cwd: w.repo, env: { ...w.env, PATH: `${bin}:${process.env.PATH}`, CLAUDE_CODE_SESSION_ID: session }, encoding: 'utf8', timeout: 120000, input: '',
  });
  let forks = 0;
  for (const line of readFileSync(trace, 'utf8').split('\n')) {
    if (!/ (clone3?|v?fork)\(/.test(line)) continue;
    if (line.includes('CLONE_THREAD') || line.includes('= -1 ')) continue;
    forks++;
  }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, forks, nodeStarts: lines(readFileSync(nodeLog, 'utf8')).length };
}

for (const p of BOTH) {
  const subs = p.name === 'dforge' ? ['pending', 'bound'] : ['pending'];
  for (const sub of subs) {
    test(`A16: ${p.name}: ${sub} with no run bound starts no more processes beside other sessions' stopped runs than beside none, nor than status (4)`, { skip: !HAS_STRACE && 'strace is not installed' }, t => {
      const w = world(t, p, 'node');
      writeFileSync(join(w.repo, '.gitignore'), `${p.state}/\n`);
      w.git(['add', '-A']); w.git(['commit', '-q', '-m', 'ignore']);
      const none = tracedCount(w, [sub], 's-n');
      for (const s of ['s-o1', 's-o2']) w.run(`r-${s}`, s, { active: false, stopped: 'set aside', stoppedAt: '2023-01-01T00:00:00Z', workspace: null });
      const two = tracedCount(w, [sub], 's-n');
      for (const r of [none, two]) {
        assert.equal(r.status, 3, `${sub}: ${r.stderr}`);
        assert.equal(r.stderr, 'auto-run: no auto run is bound to this session\n');
        assert.equal(r.nodeStarts, 1, `${sub} starts one node`);
      }
      assert.ok(two.forks <= none.forks, `with two stopped runs ${two.forks} processes, with none ${none.forks}`);
      assert.ok(two.forks <= 4, `${sub} with two stopped runs starts ${two.forks} processes (status's limit is 4)`);
    });
  }
}

// ------------------------------------------------------------- drift guard

const GUARD = join(ROOT, 'scripts/check-twins.mjs');
const SH = 'plugins/dforge/scripts/lib/session-live.sh';
const MOD = 'plugins/dforge/scripts/lib/core/session.mjs';
const UNRELATED = 'plugins/dforge/scripts/lib/core/paths.mjs';
const OTHER_MOD = 'plugins/dagents/scripts/lib/core/session.mjs';

function twinsRepo(t) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'npmg-twins-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = cleanEnv({ HOME: dir });
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8', timeout: 30000 });
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const commit = (files, message) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  const guard = (...args) => {
    const r = spawnSync('node', [GUARD, ...args], { cwd: dir, env, encoding: 'utf8', timeout: 30000 });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  git('init', '-q', '-b', 'main');
  const base = commit({ [SH]: 'base\n', [MOD]: 'base\n', [UNRELATED]: 'base\n', [OTHER_MOD]: 'base\n', 'plugins/dagents/scripts/lib/session-live.sh': 'base\n' }, 'base');
  const branch = (name, from = base) => git('switch', '-q', '-C', name, from);
  return { dir, git, commit, guard, base, branch };
}

test('A10: check-twins exits 1 naming the shell file when the range changes a mapped shell file and none of its modules', t => {
  const r = twinsRepo(t);
  const expectFail = (name, to, from = r.base) => {
    const out = r.guard(from, to);
    assert.equal(out.status, 1, `${name}: ${out.out}`);
    assert.ok(out.out.includes(SH), `${name} names the shell file: ${out.out}`);
  };
  r.branch('alone');
  expectFail('shell alone', r.commit({ [SH]: 'changed\n' }, 'shell'));
  r.branch('unrelated');
  expectFail('shell and an unrelated module', r.commit({ [SH]: 'changed\n', [UNRELATED]: 'changed\n' }, 'shell and paths'));
  r.branch('other-plugin');
  expectFail('shell and the other plugin\'s module', r.commit({ [SH]: 'changed\n', [OTHER_MOD]: 'changed\n' }, 'shell and dagents session'));
  r.branch('other-exempt');
  expectFail('an exemption naming another file', r.commit({ [SH]: 'changed\n' }, `shell\n\nTwin-exempt: plugins/dforge/scripts/lib/lock.sh — not this one`));
  r.branch('no-reason');
  expectFail('an exemption with no reason', r.commit({ [SH]: 'changed\n' }, `shell\n\nTwin-exempt: ${SH}`));
  r.branch('empty-reason');
  expectFail('an exemption with an empty reason', r.commit({ [SH]: 'changed\n' }, `shell\n\nTwin-exempt: ${SH} — `));
  r.branch('renamed');
  r.git('mv', SH, 'plugins/dforge/scripts/lib/session-alive.sh');
  r.git('commit', '-q', '-m', 'rename');
  expectFail('a renamed mapped file', r.git('rev-parse', 'HEAD'));
  // the module a base moved later does not cover a branch's own shell change
  r.branch('main-moves');
  const moved = r.commit({ [MOD]: 'moved on main\n' }, 'module on main');
  r.branch('behind');
  const behindTip = r.commit({ [SH]: 'changed on the branch\n' }, 'shell on the branch');
  expectFail('a branch behind its base, whose base changed the module', behindTip, moved);
  const unknown = r.guard('deadbeef', 'HEAD');
  assert.equal(unknown.status, 1);
  assert.ok(unknown.out.includes('cannot read FROM'), unknown.out);
});

test('A10: check-twins exits 0 for the ranges that move a shell file with its module or move none', t => {
  const r = twinsRepo(t);
  const expectPass = (name, to, from = r.base) => {
    const out = r.guard(from, to);
    assert.deepEqual([out.status, out.out], [0, ''], name);
  };
  r.branch('one-commit');
  expectPass('shell and module in one commit', r.commit({ [SH]: 'changed\n', [MOD]: 'changed\n' }, 'both'));
  r.branch('two-commits');
  r.commit({ [SH]: 'changed\n' }, 'shell');
  expectPass('shell and module in two commits', r.commit({ [MOD]: 'changed\n' }, 'module'));
  r.branch('node-only');
  expectPass('a Node-only range', r.commit({ [MOD]: 'changed\n', [UNRELATED]: 'changed\n' }, 'node only'));
  r.branch('side-a');
  r.commit({ [SH]: 'changed on a\n' }, 'shell on a');
  const a = r.git('rev-parse', 'HEAD');
  r.branch('side-b');
  r.commit({ [MOD]: 'changed on b\n' }, 'module on b');
  r.git('merge', '-q', '--no-ff', '-m', 'merge a', a);
  expectPass('a merge of a shell change and a module change', r.git('rev-parse', 'HEAD'));
  r.branch('behind-pass');
  const mainTip = (() => { r.branch('main-module'); return r.commit({ [MOD]: 'moved on main\n' }, 'module on main'); })();
  r.branch('behind-node', r.base);
  const behindTip = r.commit({ [UNRELATED]: 'changed\n' }, 'node-only on the branch');
  expectPass('a branch behind its base, whose base changed a module', behindTip, mainTip);
  expectPass('FROM equal to TO', r.base, r.base);
  r.branch('exempt');
  expectPass('an exemption naming the file with a reason', r.commit({ [SH]: 'changed\n' }, `shell\n\nTwin-exempt: ${SH} — comment-only change`));
  // an exemption in the first of two commits counts for the range
  r.branch('exempt-first');
  r.commit({ [SH]: 'changed\n' }, `shell\n\nTwin-exempt: ${SH} — a comment`);
  expectPass('an exemption in an earlier commit of the range', r.commit({ [UNRELATED]: 'changed\n' }, 'later'));
});

test('A10: every shell file a module header names is a key of the map, and every path of the map exists', async () => {
  const { MAP } = await import(GUARD);
  const unmapped = map => {
    const missing = [];
    for (const plugin of ['dforge', 'dagents']) {
      const core = join(ROOT, `plugins/${plugin}/scripts/lib/core`);
      for (const file of readdirSync(core).filter(n => n.endsWith('.mjs'))) {
        const text = readFileSync(join(core, file), 'utf8').split('\n');
        const end = text.findIndex(l => !l.startsWith('//'));
        for (const l of text.slice(0, end === -1 ? text.length : end)) {
          for (const m of l.matchAll(/(?<![\w./-])lib\/([A-Za-z0-9_.-]+\.sh)(?![\w/-])/g)) {
            const path = `plugins/${plugin}/scripts/lib/${m[1]}`;
            if (!(path in map)) missing.push(`${file} names ${path}`);
          }
        }
      }
    }
    return missing;
  };
  assert.deepEqual(unmapped(MAP), []);
  const without = { ...MAP };
  delete without['plugins/dforge/scripts/lib/session-live.sh'];
  assert.ok(unmapped(without).length > 0, 'a header naming a shell file the map lacks is detected');
  for (const [shell, modules] of Object.entries(MAP)) {
    for (const path of [shell, ...modules]) assert.ok(existsSync(join(ROOT, path)), `${path} does not exist`);
  }
});

// ------------------------------------------------------ the shell is unchanged

const BASE = 'f2c46917';
// CI's suite shards check out one commit, and a squash merge drops BASE from main's history.
const HAS_BASE = spawnSync('git', ['cat-file', '-e', `${BASE}^{commit}`], { cwd: ROOT, timeout: 30000 }).status === 0;
// Section 5's map (shell files) and each plugin's finish-lock script, as the spec lists them.
const FROZEN = {
  dforge: ['auto-run', 'next-step', 'in-flight', 'finish-lock', 'lib/in-flight.sh', 'lib/auto-run.sh', 'lib/session-live.sh', 'lib/session-state.sh', 'lib/finish-lock.sh', 'lib/lock.sh',
    'lib/roots.sh', 'lib/plan.sh', 'lib/dforge-dir.sh', 'lib/context.sh', 'lib/dforge-env.sh', 'lib/seams.sh', 'lib/native-path.sh', 'lib/preflight.sh', 'lib/register.sh', 'lib/roadmap.sh',
    'lib/route.sh', 'lib/usage-marker.sh', 'lib/workspace.sh'],
  dagents: ['auto-run', 'next-step', 'in-flight', 'finish-lock', 'lib/in-flight.sh', 'lib/auto-run.sh', 'lib/session-live.sh', 'lib/finish-lock.sh', 'lib/lock.sh', 'lib/roots.sh', 'lib/plan.sh',
    'lib/dagents-dir.sh', 'lib/context.sh', 'lib/dagents-env.sh', 'lib/seams.sh', 'lib/native-path.sh', 'lib/register.sh', 'lib/roadmap.sh', 'lib/route.sh', 'lib/usage-marker.sh',
    'lib/workspace.sh', 'lib/depth.sh', 'lib/executor-session.sh'],
};

test('A11: every mapped shell file and finish-lock is byte-identical to its f2c46917 version, but the wrappers\' Node lists', { skip: !HAS_BASE && `${BASE} is not in this clone (a shallow checkout or a squash merge)` }, () => {
  const gitShow = path => spawnSync('git', ['show', `${BASE}:${path}`], { cwd: ROOT, encoding: 'latin1', maxBuffer: 64 * 1024 * 1024, timeout: 30000 });
  let checked = 0;
  for (const [plugin, files] of Object.entries(FROZEN)) {
    for (const file of files) {
      const path = `plugins/${plugin}/scripts/${file}`;
      const base = gitShow(path);
      assert.equal(base.status, 0, `${path} exists at ${BASE}`);
      const now = readFileSync(join(ROOT, path), 'latin1');
      checked++;
      if (file === 'auto-run') continue;
      assert.equal(now, base.stdout, `${path} changed since ${BASE}`);
    }
    // the wrapper: one line differs, the Node list gaining one subcommand
    const wrapper = `plugins/${plugin}/scripts/auto-run`;
    const before = gitShow(wrapper).stdout.split('\n');
    const after = readFileSync(join(ROOT, wrapper), 'latin1').split('\n');
    assert.equal(after.length, before.length, `${wrapper} keeps its line count`);
    const moved = after.map((line, i) => [i, line]).filter(([i, line]) => line !== before[i]);
    assert.equal(moved.length, 1, `${wrapper} changes one line: ${JSON.stringify(moved)}`);
    const added = plugin === 'dforge' ? 'bound' : 'cd-prefix';
    const [[i, line]] = moved;
    assert.ok(line.includes(` ${added} |`), `${wrapper} line ${i + 1} gains ${added}`);
    assert.equal(line.replace(` ${added} |`, ''), before[i], `${wrapper}: nothing else changes on that line`);
  }
  assert.equal(checked, FROZEN.dforge.length + FROZEN.dagents.length);
});

// ------------------------------------------------------------------ register

test('A13: every row of the register is done or ruled not applicable with its evidence, and register check reports 0 errors', { skip: 'deferred: register row 37; the register is gitignored, so no clone holds it' }, () => {
  const file = join(ROOT, 'docs/dforge/registers/2026-12-06-node-port-main-gap.md');
  assert.ok(existsSync(file), 'the register exists');
  const rows = readFileSync(file, 'utf8').split('\n').filter(l => /^\| \d+ \|/.test(l)).map(l => l.split('|').slice(1, -1).map(c => c.trim()));
  assert.ok(rows.length >= 33, `rows: ${rows.length}`);
  for (const [id, item, , , state, note] of rows) {
    assert.ok(state === 'done' || /^(n\/a|not applicable)$/i.test(state), `row ${id} (${item.slice(0, 50)}) is ${state}`);
    assert.ok(note.length > 0, `row ${id} has its evidence`);
    assert.ok(/^not applicable:|Task \d|^[A-Za-z].{20}/.test(note), `row ${id}'s note reads as evidence: ${note.slice(0, 60)}`);
  }
  const check = spawnSync(BASH, [join(ROOT, 'plugins/dforge/scripts/register'), 'check', file], { encoding: 'utf8', timeout: 60000 });
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.match(check.stdout + check.stderr, /register: 0 errors/);
});

// ------------------------------------------------- the slice run's failures

function suite(command, args, { env = {}, timeout = 900000 } = {}) {
  const clean = cleanEnv({ HOME: process.env.HOME ?? '', ...env });
  delete clean.NODE_TEST_CONTEXT;
  const r = spawnSync(command, args, { cwd: ROOT, env: { ...clean, PATH: process.env.PATH }, encoding: 'utf8', timeout, maxBuffer: 256 * 1024 * 1024, input: '' });
  return { status: r.status, out: r.stdout + r.stderr };
}

test('A1: tests/self-heal.acceptance.test.mjs passes on node with DFORGE_IMPL and DAGENTS_IMPL unset, every test of it', { skip: LONG }, () => {
  const r = suite('node', ['--test', 'tests/self-heal.acceptance.test.mjs']);
  const count = name => Number((new RegExp(`^ℹ ${name} (\\d+)$`, 'm').exec(r.out) ?? [])[1]);
  assert.equal(count('fail'), 0, r.out.slice(-3000));
  assert.equal(r.status, 0);
  assert.ok(count('tests') >= 41, `at least the 41 checks of the failing run: ${count('tests')}`);
  assert.equal(count('pass'), count('tests'));
});

test('A1: validate-repository, the auto-run suites main added and the macOS smoke pass on node for both plugins', { skip: LONG }, () => {
  const v = suite('node', ['scripts/validate-repository.mjs']);
  assert.equal(v.status, 0, v.out.slice(-3000));
  for (const plugin of ['dforge', 'dagents']) {
    for (const file of ['auto-run-runs.test.sh', 'session-live.test.sh', 'macos-smoke.test.sh']) {
      const path = `tests/${plugin}/${file}`;
      if (!existsSync(join(ROOT, path))) continue;
      const r = suite(BASH, [path]);
      assert.equal(r.status, 0, `${path}\n${r.out.split('\n').filter(l => l.startsWith('FAIL')).slice(0, 10).join('\n')}${r.out.slice(-1500)}`);
      assert.doesNotMatch(r.out, /^FAIL/m, path);
    }
  }
});

// ------------------------------------------------------ the sh pass of the suites

// ok/FAIL lines of a .test.sh suite, `# pass`/`# fail` of a node:test file.
function countsOf(path, out) {
  if (path.endsWith('.test.sh')) return { pass: (out.match(/^ok /gm) ?? []).length, fail: (out.match(/^FAIL/gm) ?? []).length };
  const n = name => Number((new RegExp(`^(?:# |ℹ )${name} (\\d+)$`, 'm').exec(out) ?? [])[1] ?? 0);
  return { pass: n('pass'), fail: n('fail') };
}

test('A12: the sh pass of every suite the work touched passes, and no suite has fewer checks than at f2c46917', { skip: LONG, timeout: 3 * 3600 * 1000 }, t => {
  const touched = spawnSync('git', ['diff', '--name-only', '--diff-filter=M', BASE, 'HEAD', '--', 'tests'], { cwd: ROOT, encoding: 'utf8' }).stdout.split('\n')
    .filter(f => /\.test\.(sh|mjs)$/.test(f) && !f.includes('node-port-main-gap.acceptance'));
  assert.ok(touched.length >= 10, `touched suites: ${touched.join(' ')}`);
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'npmg-base-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const archive = spawnSync('bash', ['-c', `git archive ${BASE} | tar -x -C '${base}'`], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(archive.status, 0, archive.stderr);
  const run = (tree, path) => {
    const r = spawnSync(path.endsWith('.test.sh') ? BASH : 'node', path.endsWith('.test.sh') ? [path] : ['--test', path], {
      cwd: tree, env: { ...cleanEnv({ HOME: process.env.HOME ?? '', DFORGE_IMPL: 'sh', DAGENTS_IMPL: 'sh' }), PATH: process.env.PATH }, encoding: 'utf8', timeout: 1500000, maxBuffer: 256 * 1024 * 1024, input: '',
    });
    return { status: r.status, out: r.stdout + r.stderr, ...countsOf(path, r.stdout + r.stderr) };
  };
  const problems = [];
  for (const path of touched) {
    const head = run(ROOT, path);
    const before = run(base, path);
    if (head.status !== 0 || head.fail !== 0) problems.push(`${path}: the sh pass fails at HEAD (exit ${head.status}, ${head.fail} failed)`);
    if (head.pass < before.pass) problems.push(`${path}: ${head.pass} checks, ${before.pass} at ${BASE}`);
    if (head.pass === 0) problems.push(`${path}: no checks counted`);
    process.stderr.write(`A12 ${path}: ${before.pass} at ${BASE}, ${head.pass} now, ${head.fail} failing\n`);
  }
  assert.deepEqual(problems, []);
});
