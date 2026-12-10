import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { pairFailures, pinPair } from '../scripts/check-plugin-pairs.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CLI = fileURLToPath(new URL('../scripts/check-plugin-pairs.mjs', import.meta.url));
const D = 'plugins/dforge/scripts/x';
const A = 'plugins/dagents/scripts/x';

function repo(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'plugin-pairs-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  for (const [path, text] of Object.entries({ 'scripts/plugin-pairs.json': '{}\n', ...files })) write(path, text);
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0);
  assert.equal(spawnSync('git', ['add', '-A'], { cwd: root }).status, 0);
  return { root, write, pins: () => JSON.parse(readFileSync(join(root, 'scripts/plugin-pairs.json'), 'utf8')) };
}

test('A14: an unlisted differing pair fails', t => {
  const { root } = repo(t, { [D]: 'dforge', [A]: 'dagents-other' });
  assert.deepEqual(pairFailures(root), [
    `plugin-pairs: ${D} differs from ${A} and is not listed; review it, then run: node scripts/check-plugin-pairs.mjs --pin ${D} --reason "<why>"`,
  ]);
});

test('A15: a stale pin and a now-identical entry fail', t => {
  const { root, write } = repo(t, { [D]: 'dforge', [A]: 'dagents-other' });
  pinPair(root, D, 'why');
  assert.deepEqual(pairFailures(root), [], 'a pinned unchanged pair passes');
  write(A, 'dagents-changed');
  assert.deepEqual(pairFailures(root), [
    `plugin-pairs: ${D} changed since its pin; sync the pair, or review it and run: node scripts/check-plugin-pairs.mjs --pin ${D} --reason "<why>"`,
  ]);
  write(A, 'dagents');
  assert.deepEqual(pairFailures(root), [`plugin-pairs: ${D} is now identical to ${A}; remove its entry from scripts/plugin-pairs.json`]);
});

test('A15: the pin is length-prefixed', t => {
  const one = repo(t, { [D]: 'ab', [A]: 'c' });
  const two = repo(t, { [D]: 'a', [A]: 'bc' });
  pinPair(one.root, D, 'why');
  pinPair(two.root, D, 'why');
  assert.match(one.pins()[D].pin, /^[0-9a-f]{64}$/);
  assert.equal(one.pins()[D].reason, 'why');
  assert.notEqual(one.pins()[D].pin, two.pins()[D].pin);
});

test('A14: the CLI exits 1 on a failure, 0 once pinned, 2 without a reason', t => {
  const { root } = repo(t, { [D]: 'dforge', [A]: 'dagents-other' });
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8', timeout: 60000 });
  let r = run();
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /is not listed/);
  assert.equal(run('--pin', D).status, 2, 'no --reason');
  assert.equal(run('--pin', 'plugins/dforge/scripts/none', '--reason', 'why').status, 2, 'no counterpart');
  r = run('--pin', D, '--reason', 'why');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /dagents-other/, 'prints the diff');
  assert.equal(run().status, 0);
});

test('a tree outside git has no tracked pairs', t => {
  const root = mkdtempSync(join(tmpdir(), 'plugin-pairs-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'plugins/dforge/scripts'), { recursive: true });
  mkdirSync(join(root, 'plugins/dagents/scripts'), { recursive: true });
  writeFileSync(join(root, D), 'dforge');
  writeFileSync(join(root, A), 'dagents-other');
  assert.deepEqual(pairFailures(root), []);
});

test('A16: the repository passes', () => {
  assert.deepEqual(pairFailures(ROOT), []);
});
