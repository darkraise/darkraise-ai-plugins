import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const entry = fileURLToPath(new URL('../../../plugins/dagents/scripts/lib/core/entry.mjs', import.meta.url));
const fixtures = fileURLToPath(new URL('fixtures', import.meta.url));

function run(args, env = {}) {
  const base = { ...process.env };
  for (const key of ['DAGENTS_IMPL', 'DAGENTS_NODE_VERSION_FOR_TEST', 'DAGENTS_CORE_DIR_FOR_TEST']) delete base[key];
  const result = spawnSync(process.execPath, [entry, ...args], { env: { ...base, ...env }, encoding: 'utf8', timeout: 15000 });
  assert.ifError(result.error);
  return result;
}

test('floor', () => {
  const old = run(['x'], { DAGENTS_NODE_VERSION_FOR_TEST: '20.11.0' });
  assert.equal(old.stderr, 'x: node 22 or newer is required (found 20.11.0)\n');
  assert.equal(old.stdout, '');
  assert.equal(old.status, 2);
  const nextStep = run(['next-step'], { DAGENTS_NODE_VERSION_FOR_TEST: '20.11.0' });
  assert.equal(nextStep.stdout, 'next-step: node 22 or newer is required (found 20.11.0)\n');
  assert.equal(nextStep.stderr, nextStep.stdout);
  assert.equal(nextStep.status, 2);
});

test('internal-error', () => {
  const result = run(['throws', 'a'], { DAGENTS_CORE_DIR_FOR_TEST: fixtures });
  assert.equal(result.stderr, 'throws: internal error: boom (DAGENTS_IMPL=sh runs the shell implementation)\n');
  assert.equal(result.stdout, '');
  assert.equal(result.status, 1);
});

test('exit-code', () => {
  const result = run(['five'], { DAGENTS_CORE_DIR_FOR_TEST: fixtures });
  assert.equal(result.stderr, '');
  assert.equal(result.status, 5);
});

test('old-syntax', () => {
  const source = readFileSync(entry, 'utf8');
  assert.ok(!source.includes('?.'), 'optional chaining');
  assert.ok(!source.includes('??'), 'nullish coalescing');
  assert.ok(!/\bawait\b/.test(source), 'await');
});
