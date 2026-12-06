import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as C from '../../../plugins/dagents/scripts/lib/core/context.mjs';
import * as S from '../../../plugins/dagents/scripts/lib/core/session.mjs';
import { canonical, caseEnv, FIXED_NOW, runBatch, shellCall, wrapperSleeper } from './shell-diff.mjs';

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
  const result = { stdout: '/tmp/a-1/x /tmp/a-1/y pid 41 pid 42', stderr: '', status: 0, files: { '/tmp/a-1/f': [0, 'pid 42'] } };
  assert.deepEqual(canonical(result, { tmp: '/tmp/a-1', pids: [41, 42] }),
    { stdout: '<TMP>/x <TMP>/y pid <PID1> pid <PID2>', stderr: '', status: 0, files: { '<TMP>/f': [0, 'pid <PID2>'] } });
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
  assert.match(a[0].stdout, /^0\|<HOME>\/\.claude\/projects\/<TMP:key>-main\/t1\.jsonl\|/);
  assert.equal(a[1].stdout, '<HOME>/.claude/dagents/sessions/cockpit/s1\n');
  assert.deepEqual(a, b);
});
