import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const entry = fileURLToPath(new URL('../../../plugins/dagents/scripts/lib/core/entry.mjs', import.meta.url));
const fixtures = fileURLToPath(new URL('fixtures', import.meta.url));
const plugin = fileURLToPath(new URL('../../../plugins/dagents', import.meta.url));
const pluginVersion = JSON.parse(readFileSync(join(plugin, '.claude-plugin/plugin.json'), 'utf8')).version;
const modules = fileURLToPath(new URL('fixtures/modules', import.meta.url));

function run(args, env = {}) {
  const base = { ...process.env };
  for (const key of ['DAGENTS_NODE_VERSION_FOR_TEST', 'DAGENTS_CORE_DIR_FOR_TEST', 'DAGENTS_DEBUG']) delete base[key];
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
  assert.equal(result.stderr, `throws ${pluginVersion}: internal error: boom\n`);
  assert.equal(result.stdout, '');
  assert.equal(result.status, 1);
});

test('exit-code', () => {
  const result = run(['five'], { DAGENTS_CORE_DIR_FOR_TEST: fixtures });
  assert.equal(result.stderr, '');
  assert.equal(result.status, 5);
});

test('old-syntax', () => {
  for (const file of [entry, join(dirname(entry), 'run.mjs'), join(dirname(entry), 'reset.mjs')]) {
    const source = readFileSync(file, 'utf8');
    assert.ok(!source.includes('?.'), `${file}: optional chaining`);
    assert.ok(!source.includes('??'), `${file}: nullish coalescing`);
    assert.ok(!/\bawait\b/.test(source), `${file}: await`);
  }
});

test('an internal error names the version', () => {
  const autoRun = run(['auto-run', 'status'], { DAGENTS_CORE_DIR_FOR_TEST: modules });
  assert.equal(autoRun.stderr, `auto-run ${pluginVersion}: internal error: boom\n`);
  assert.equal(autoRun.stdout, '');
  assert.equal(autoRun.status, 1);
  const nextStep = run(['next-step', '--print'], { DAGENTS_CORE_DIR_FOR_TEST: modules });
  assert.equal(nextStep.stderr, `next-step ${pluginVersion}: internal error: boom\n`);
  assert.equal(nextStep.stdout, nextStep.stderr);
  assert.equal(nextStep.status, 1);
});

test('DAGENTS_DEBUG prints the stack', () => {
  const result = run(['auto-run', 'status'], { DAGENTS_CORE_DIR_FOR_TEST: modules, DAGENTS_DEBUG: '1' });
  const [line, ...stack] = result.stderr.split('\n');
  assert.equal(line, `auto-run ${pluginVersion}: internal error: boom`);
  assert.equal(stack[0], 'Error: boom');
  assert.match(stack[1], /^ {4}at .*auto-run\.mjs/);
  assert.equal(result.stdout, '');
  assert.equal(result.status, 1);
});

