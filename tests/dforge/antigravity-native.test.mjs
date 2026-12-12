import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const plugin = fileURLToPath(new URL('../../plugins/dforge/', import.meta.url));

function world(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'agy-native-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bin = path.join(root, 'bin');
  const work = path.join(root, 'work');
  fs.mkdirSync(bin);
  fs.mkdirSync(work);
  const stub = (body) => { fs.writeFileSync(path.join(bin, 'agy'), `#!/bin/sh\n${body}\n`, { mode: 0o755 }); };
  stub('echo 1.5.29');
  const env = { ...process.env, HOME: root, PATH: `${bin}${path.delimiter}${process.env.PATH}`, ANTIGRAVITY_CONVERSATION_ID: 'abc', DFORGE_NO_SETTINGS: '1' };
  for (const key of ['CLAUDE_CODE_SESSION_ID', 'CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'CLAUDE_CONFIG_DIR', 'AR_SESSION', 'DFORGE_STORES_SHARED', 'DFORGE_ANTIGRAVITY_RUN_ID']) delete env[key];
  const run = (command, args, extra = {}) =>
    spawnSync(command, args, { cwd: work, env: { ...env, ...extra }, encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] });
  const git = (...args) => { const r = run('git', args); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  git('init', '-q');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'fixture');
  const script = (name, args, extra) => run('bash', [path.join(plugin, 'scripts', name), ...args], extra);
  return { root, work, script, git, stub };
}

const show = (w) => {
  const r = w.script('antigravity-session', ['show']);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test('show reports the host and availability', t => {
  const w = world(t);
  const state = show(w);
  assert.equal(state.host, 'antigravity');
  assert.equal(state.session, 'agy-abc');
  assert.equal(state.autoRun.available, false);
  assert.equal(state.autoRun.reason, 'antigravity-auto is not shipped');
  assert.equal(fs.readdirSync(path.join(w.root, '.dforge/antigravity-runs')).length, 0);

  w.stub('exit 127');
  assert.equal(show(w).autoRun.reason, 'agy is not executable here');

  w.stub('echo 1.5.29');
  // A regular file where the run directory goes: creation fails for root and on Windows alike.
  fs.rmSync(path.join(w.root, '.dforge/antigravity-runs'), { recursive: true, force: true });
  fs.writeFileSync(path.join(w.root, '.dforge/antigravity-runs'), 'not a directory\n');
  const blocked = show(w);
  assert.equal(blocked.autoRun.available, false);
  assert.match(blocked.autoRun.reason, /^run storage is not writable: /);
});

test('set and checkpoint', t => {
  const w = world(t);
  assert.equal(w.script('antigravity-session', ['set', 'worktree', 'current']).status, 0);
  const records = fs.readdirSync(path.join(w.work, '.dforge/native')).filter(name => name.endsWith('.json'));
  assert.equal(records.length, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.work, '.dforge/native', records[0]), 'utf8')), { worktree: 'current' });

  const outputs = ['1', '2', '3'].map(n => w.script('antigravity-session', ['checkpoint', 'plan.md', n]).stdout);
  assert.match(outputs[0], /^Antigravity checkpoint: continue/);
  assert.match(outputs[1], /^Antigravity checkpoint: continue/);
  assert.match(outputs[2], /^Antigravity checkpoint: handoff — run dforge:handoff before opening another task \(3 completed tasks this conversation\)/);

  const ledger = path.join(w.work, '.dforge/sdd/fixes');
  fs.mkdirSync(ledger, { recursive: true });
  fs.writeFileSync(path.join(ledger, 'progress.md'), '# SDD ledger — plan: fixes.md\nTask 1: fix round 3/5 (still failing)\n');
  assert.match(w.script('antigravity-session', ['checkpoint', 'fixes.md', '1'], { ANTIGRAVITY_CONVERSATION_ID: 'other' }).stdout,
    /^Antigravity checkpoint: handoff/);
});

test('task-close runs the Antigravity checkpoint', t => {
  const w = world(t);
  const plan = 'close.md';
  fs.writeFileSync(path.join(w.work, plan), '# Close\n\n**Host:** antigravity\n\n### Task 1: change\n');
  const ledger = path.join(w.work, '.dforge/sdd/close');
  fs.mkdirSync(ledger, { recursive: true });
  fs.writeFileSync(path.join(ledger, 'progress.md'), `# SDD ledger — plan: ${plan}\nTask 1: implementer inline (assigned; base ${w.git('rev-parse', '--short', 'HEAD')})\n`);
  const r = w.script('task-close', [plan, '1', 'done: change; verified: check; remaining: none; discovered: none; assumptions: none']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Antigravity checkpoint: continue/);
});
