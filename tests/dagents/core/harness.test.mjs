import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as C from '../../../plugins/dagents/scripts/lib/core/context.mjs';
import * as S from '../../../plugins/dagents/scripts/lib/core/session.mjs';
import { canonical, caseEnv, FIXED_NOW, runBatch, shellCall, twins, wrapperSleeper } from './shell-diff.mjs';

const slash = (p) => p.replace(/\\/g, '/');
let tmp;
before(() => { tmp = slash(fs.mkdtempSync(`${os.tmpdir()}/harness-`)); });
after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

test('many: 400 scripts over 40,000 characters each leave their files', () => {
  const dir = `${tmp}/many`;
  fs.mkdirSync(dir);
  const scripts = Array.from({ length: 400 }, (_, i) => `#pure\n: ${'x'.repeat(100)}; printf '%s' ${i}; printf e >&2; exit ${i % 3}`);
  assert.ok(scripts.join('').length > 40000);
  runBatch([], scripts, { cwd: tmp, dir });
  scripts.forEach((_, i) => {
    assert.equal(fs.readFileSync(`${dir}/${i}.out`, 'utf8'), String(i));
    assert.equal(fs.readFileSync(`${dir}/${i}.err`, 'utf8'), 'e');
    assert.equal(fs.readFileSync(`${dir}/${i}.st`, 'utf8'), `${i % 3}\n`);
  });
});

test('bytes: a fixture with \\r reaches the shell byte for byte', () => {
  const dir = `${tmp}/bytes`;
  fs.mkdirSync(dir);
  const fixtures = { a: Buffer.from('12\r'), b: Buffer.from('\r12') };
  runBatch([], ['#pure\ncp "$d/in/a" "$d/copy-a"', '#pure\ncp "$d/in/b" "$d/copy-b"'], { cwd: tmp, dir, fixtures });
  assert.deepEqual(fs.readFileSync(`${dir}/copy-a`), fixtures.a);
  assert.deepEqual(fs.readFileSync(`${dir}/copy-b`), fixtures.b);
});

test('watched: a writing script leaves a copy and the path is restored', () => {
  const dir = `${tmp}/watched`;
  const w = `${tmp}/w`;
  fs.mkdirSync(dir);
  fs.writeFileSync(w, 'before');
  runBatch([], [`printf after > ${w}`, `#pure\ncat ${w}`], { cwd: tmp, dir, watched: [w] });
  assert.equal(fs.readFileSync(`${dir}/0.f0`, 'utf8'), 'after');
  assert.equal(fs.readFileSync(`${dir}/1.out`, 'utf8'), 'before');
  assert.equal(fs.existsSync(`${dir}/1.f0`), false);
  assert.equal(fs.readFileSync(w, 'utf8'), 'before');
});

test('timeout: the whole tree is ended', () => {
  const dir = `${tmp}/timeout`;
  const marker = `${tmp}/marker`;
  fs.mkdirSync(dir);
  const t0 = Date.now();
  assert.throws(() => runBatch([], [`#pure\nsleep 5; touch ${marker}`], { cwd: tmp, dir, timeoutMs: 2000 }), /timed out/);
  const left = 8000 - (Date.now() - t0);
  if (left > 0) spawnSync(process.execPath, ['-e', `setTimeout(() => {}, ${left})`]);
  assert.equal(fs.existsSync(marker), false);
});

test('wrapper-pid: a live MSYS pid on win32, null elsewhere', async () => {
  const sleeper = wrapperSleeper();
  if (process.platform !== 'win32') {
    assert.equal(sleeper, null);
    return;
  }
  const alive = () => spawnSync('bash', ['-c', 'kill -0 "$1"', '_', sleeper.pid]).status === 0;
  try {
    assert.ok(alive());
    const lock = await import(pathToFileURL(fileURLToPath(new URL('../../../plugins/dagents/scripts/lib/core/lock.mjs', import.meta.url))).href);
    const saved = process.env.DAGENTS_WRAPPER_PID;
    process.env.DAGENTS_WRAPPER_PID = sleeper.pid;
    try {
      assert.equal(lock.locked(lock.lockBase(`${tmp}/locked-file`), () => 'ran'), 'ran');
    } finally {
      if (saved === undefined) delete process.env.DAGENTS_WRAPPER_PID;
      else process.env.DAGENTS_WRAPPER_PID = saved;
    }
  } finally {
    sleeper.stop();
  }
  assert.equal(alive(), false);
});

test('canonical maps each volatile value to its own placeholder', () => {
  assert.equal(canonical('pid 041 start 77 041x 1041', { pids: [41], starts: [77] }), 'pid 0<PID1> start <START1> 041x 1041');
  const result = { stdout: '/tmp/a-1/x /tmp/a-1/y pid 41 pid 42', stderr: '', status: 0, files: { '/tmp/a-1/f': [0, 'pid 42'] } };
  assert.deepEqual(canonical(result, { tmp: '/tmp/a-1', pids: [41, 42] }),
    { stdout: '<TMP>/x <TMP>/y pid <PID1> pid <PID2>', stderr: '', status: 0, files: { '<TMP>/f': [0, 'pid <PID2>'] } });
  assert.equal(canonical('mac-1.local mac-1 mac-12', { host: ['mac-1.local', 'mac-1'] }), '<HOST> <HOST> mac-12');
});

function inProcess(cwd, env, fn) {
  const saved = { ...process.env };
  const savedCwd = process.cwd();
  const reset = (to) => {
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, to);
  };
  reset({ ...env, PWD: cwd });
  process.chdir(cwd);
  try {
    return fn();
  } finally {
    process.chdir(savedCwd);
    reset(saved);
  }
}

// A context case and a session case from a root under BASE, each side canonical.
function twinCases(base) {
  const root = slash(fs.realpathSync(fs.mkdtempSync(`${base}/twin-`)));
  const home = `${root}/home`;
  const main = `${root}/main`;
  const key = (p) => Buffer.from(p, 'utf8').toString('latin1').replace(/[^A-Za-z0-9]/g, '-');
  const transcript = `${home}/.claude/projects/${key(main)}/t1.jsonl`;
  fs.mkdirSync(main, { recursive: true });
  fs.mkdirSync(transcript.slice(0, transcript.lastIndexOf('/')), { recursive: true });
  fs.writeFileSync(transcript, '{}\n');
  fs.utimesSync(transcript, FIXED_NOW - 30, FIXED_NOW - 30);
  const env = caseEnv({ HOME: home, TMPDIR: base, DAGENTS_NOW: String(FIXED_NOW), TZ: 'UTC', DAGENTS_NO_SETTINGS: '1' });
  const ctx = { tmp: root, home };
  const out = [];
  for (const [lib, script, fn] of [
    ['context', `ctx_find_transcript; printf '%s|%s|%s\\n' $? "$CTX_TRANSCRIPT" "$CTX_SOURCE"`,
      () => { const found = C.ctxFindTranscript(); return `${found ? 0 : 1}|${process.env.CTX_TRANSCRIPT}|${process.env.CTX_SOURCE}\n`; }],
    ['auto-run', 'session_beat_file s1', () => `${S.sessionBeatFile('s1')}\n`],
  ]) {
    const shell = shellCall(lib, 'eval', [`set -uo pipefail; ${script}`], { cwd: main, env: { ...env, PWD: main } });
    const node = inProcess(main, env, () => ({ stdout: fn(), stderr: '', status: 0 }));
    assert.deepEqual(canonical(node, ctx), canonical(shell, ctx), script);
    out.push(canonical(shell, ctx));
  }
  return out;
}

test('twin cases pass from two temporary roots', () => {
  const [a, b] = ['ta', 'tb'].map((name) => {
    fs.mkdirSync(`${tmp}/${name}`);
    return twinCases(`${tmp}/${name}`);
  });
  // Git Bash prints HOME under its /tmp mount of TEMP, and the modules read it from bash.
  const home = process.platform === 'win32' ? '<HOME:usertemp>' : '<HOME>';
  assert.match(a[0].stdout, new RegExp(`^0\\|${home}/\\.claude/projects/<TMP:key>-main/t1\\.jsonl\\|`));
  assert.equal(a[1].stdout, `${home}/.claude/dagents/sessions/cockpit/s1\n`);
  assert.deepEqual(a, b);
});

// PROCESS.ENV with VARS for the length of FN; an undefined value unsets.
function withEnv(vars, fn) {
  const saved = { ...process.env };
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
}

// A scratch library defining twin_echo, and a recording directory of its own.
function recordScratch(name) {
  const dir = `${tmp}/${name}`;
  fs.mkdirSync(`${dir}/rec`, { recursive: true });
  fs.writeFileSync(`${dir}/lib.sh`, 'twin_echo() { printf "echo %s\\n" "$1"; }\n');
  return { lib: `${dir}/lib.sh`, rec: `${dir}/rec`, empty: fs.mkdtempSync(`${dir}/nobash-`) };
}

// One twin case of FN from LIB with argument a: bash runs only when twins()
// asks for the shell side. Returns what it printed on stderr.
function twinCase(lib, fn, node, vars) {
  return withEnv({ DR_SHELL_RECORD: undefined, ...vars }, () => {
    const t = twins('scratch.test.mjs', [lib]);
    let shell;
    if (t.shell) {
      const r = spawnSync('bash', ['-c', '. "$1"; shift; "$@"', '_', lib, fn, 'a'], { encoding: 'utf8', timeout: 30000 });
      if (r.error) throw r.error;
      shell = { stdout: r.stdout, stderr: r.stderr, status: r.status };
    }
    let err = '';
    const write = process.stderr.write;
    process.stderr.write = (chunk) => { err += chunk; return true; };
    try {
      t.check({ id: `${fn}: a`, fn, node, shell });
    } finally {
      process.stderr.write = write;
    }
    return err;
  });
}

const ECHO = { stdout: 'echo a\n', stderr: '', status: 0 };

test('record writes then replay reads', () => {
  const { lib, rec, empty } = recordScratch('record');
  twinCase(lib, 'twin_echo', ECHO, { DR_RECORD_DIR: rec, DR_RECORD_PLATFORM: 'linux', DR_SHELL_RECORD: '1' });
  const text = fs.readFileSync(`${rec}/scratch.linux.json`, 'utf8');
  assert.deepEqual(JSON.parse(text), { 'twin_echo: a': { status: 0, stderr: '', stdout: 'echo a\n' } });
  twinCase(lib, 'twin_echo', ECHO, { DR_RECORD_DIR: rec, DR_RECORD_PLATFORM: 'linux' });
  assert.throws(() => twinCase(lib, 'twin_echo', { ...ECHO, stdout: 'echo b\n' }, { DR_RECORD_DIR: rec, DR_RECORD_PLATFORM: 'linux' }), /twin_echo: a/);
  // No bash on PATH: replaying a win32 recording must not need one.
  fs.writeFileSync(`${rec}/scratch.win32.json`, text);
  twinCase(lib, 'twin_echo', ECHO, { DR_RECORD_DIR: rec, DR_RECORD_PLATFORM: 'win32', PATH: empty });
});

test('a missing recording fails naming the case', () => {
  const { lib, rec, empty } = recordScratch('missing');
  fs.writeFileSync(`${rec}/scratch.win32.json`, '{ "twin_echo: b": { "status": 0, "stderr": "", "stdout": "echo b\\n" } }\n');
  assert.throws(() => twinCase(lib, 'twin_echo', ECHO, { DR_RECORD_DIR: rec, DR_RECORD_PLATFORM: 'win32', PATH: empty }), /^AssertionError.*no recording for twin_echo: a$/m);
});

test('record keeps the entry of an undefined shell function', () => {
  const { lib, rec } = recordScratch('kept');
  const stored = { 'twin_gone: a': { status: 0, stderr: '', stdout: 'gone a\n' } };
  fs.writeFileSync(`${rec}/scratch.linux.json`, `${JSON.stringify(stored, null, 2)}\n`);
  const err = twinCase(lib, 'twin_gone', { stdout: 'gone a\n', stderr: '', status: 0 }, { DR_RECORD_DIR: rec, DR_RECORD_PLATFORM: 'linux', DR_SHELL_RECORD: '1' });
  assert.equal(err, 'kept recording: twin_gone: a (shell function gone)\n');
  const after = fs.readFileSync(`${rec}/scratch.linux.json`, 'utf8');
  assert.deepEqual(JSON.parse(after), stored);
  assert.doesNotMatch(after, /command not found/);
});

test('Linux live twin fails when shell and recording disagree', { skip: process.platform !== 'linux' && 'the shell runs live on Linux only' }, () => {
  const { lib, rec } = recordScratch('live');
  twinCase(lib, 'twin_echo', ECHO, { DR_RECORD_DIR: rec, DR_RECORD_PLATFORM: 'linux', DR_SHELL_RECORD: '1' });
  const edited = fs.readFileSync(`${rec}/scratch.linux.json`, 'utf8').replace('echo a', 'echo A');
  fs.writeFileSync(`${rec}/scratch.linux.json`, edited);
  fs.writeFileSync(`${rec}/scratch.win32.json`, edited);
  // The module agrees with the edited recording: only the shell differs.
  const node = { ...ECHO, stdout: 'echo A\n' };
  twinCase(lib, 'twin_echo', node, { DR_RECORD_DIR: rec, DR_RECORD_PLATFORM: 'win32' });
  assert.throws(() => twinCase(lib, 'twin_echo', node, { DR_RECORD_DIR: rec, DR_RECORD_PLATFORM: 'linux' }), /the shell differs from its recording/);
});
