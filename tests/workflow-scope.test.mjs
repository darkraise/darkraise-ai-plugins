import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { RUN_TITLES } from '../scripts/ci-scope.mjs';

const yml = readFileSync(new URL('../.github/workflows/validate.yml', import.meta.url), 'utf8');
const job = name => new RegExp(`\\n  ${name}:\\n((?:    .*\\n|\\n)+)`).exec(yml)?.[1] ?? '';
const needsOf = name => {
  const m = /^ {4}needs: (?:\[([^\]]*)\]|([\w-]+))$/m.exec(job(name));
  return m ? (m[1] ?? m[2]).split(',').map(need => need.trim()).filter(Boolean) : [];
};
const JOBS = ['scope', 'homelab', 'validate', 'validate-shards', 'dagents-changes', 'validate-dagents', 'validate-dagents-shards', 'windows', 'windows-dagents', 'macos', 'release'];

test('every job exists and needs scope', () => {
  for (const name of JOBS) assert.ok(job(name), name);
  for (const name of JOBS.filter(name => name !== 'scope')) assert.ok(needsOf(name).includes('scope'), `${name} needs scope`);
  assert.deepEqual([...needsOf('release')].sort(), JOBS.filter(name => name !== 'release').sort(), 'release needs every other job');
});

test('the run title carries the scope literal ci-scope looks up', () => {
  const runName = /^run-name: (.*)$/m.exec(yml)?.[1] ?? '';
  for (const title of Object.values(RUN_TITLES)) {
    const [prefix, scope] = /^(.*) \((\w+)\)$/.exec(title).slice(1);
    assert.ok(runName.startsWith(`${prefix} (`), 'prefix');
    assert.ok(runName.includes(`'${scope}'`), scope);
  }
});

test('a nightly schedule and a scope input', () => {
  assert.match(yml, /schedule:\n\s+- cron: '17 19 \* \* \*'/);
  assert.match(yml, /\n {6}scope:\n(?: {8}.*\n)*? {8}options: \[slice, full\]\n(?: {8}.*\n)*? {8}default: full/);
});

test('the scope job decides with actions read', () => {
  assert.match(job('scope'), /actions: read/);
  assert.match(job('scope'), /node scripts\/ci-scope\.mjs plan/);
  for (const output of ['scope', 'run', 'windows', 'split', 'linux', 'linux_dagents']) assert.match(job('scope'), new RegExp(`${output}: \\$\\{\\{ steps\\.\\w+\\.outputs\\.${output} \\}\\}`));
});

test('a run on GitHub\'s runners splits the Linux suites over shard jobs', () => {
  const hosted = /^ +HOSTED: \$\{\{ (.*) \}\}$/m.exec(job('scope'))?.[1] ?? '';
  assert.ok(hosted.includes("inputs.runner == 'hosted'"), 'a hosted dispatch');
  assert.ok(hosted.includes('github.event.pull_request.head.repo.full_name != github.repository'), 'a fork\'s pull request');
  for (const [whole, shards, output, command] of [
    ['validate', 'validate-shards', 'linux', 'node scripts/test-all.mjs'],
    ['validate-dagents', 'validate-dagents-shards', 'linux_dagents', 'node scripts/test-all.mjs --plugin dagents'],
  ]) {
    const suites = job(whole).split(/\n {6}- /).find(step => step.includes(`${command}\n`));
    assert.ok(suites, `${whole} runs every suite`);
    assert.match(suites, /^ {8}if: needs\.scope\.outputs\.split != 'true'$/m, `${whole} leaves the suites to ${shards} in a split run`);
    const block = job(shards);
    assert.match(block, /^ {4}runs-on: ubuntu-latest$/m, shards);
    assert.match(block, /^ {4}if: .*needs\.scope\.outputs\.split == 'true'/m, shards);
    assert.ok(block.includes(`shard: \${{ fromJSON(needs.scope.outputs.${output}) }}`), `${shards} takes its shards from the scope job`);
    assert.ok(block.includes(`${command} --shard \${{ matrix.shard }}\n`), `${shards} runs one shard`);
  }
  const condition = text => /^ {4}if: \$\{\{ (.*) \}\}$/m.exec(text)?.[1] ?? '';
  assert.equal(condition(job('validate-dagents-shards')), condition(job('validate-dagents')).replace("needs.scope.outputs.run == 'true'", "needs.scope.outputs.run == 'true' && needs.scope.outputs.split == 'true'"), 'the dagents shards run when validate-dagents does');
});

test('the fallback re-dispatch keeps the scope and the base', () => {
  assert.match(job('homelab'), /gh workflow run validate\.yml[^\n]*-f scope=/);
  assert.match(job('homelab'), /gh workflow run validate\.yml[^\n]*-f from=/);
});

test('the Windows jobs wait for homelab and follow the scope', () => {
  for (const name of ['windows', 'windows-dagents']) {
    assert.match(job(name), /needs:[^\n]*homelab/, name);
    assert.match(job(name), /contains\(fromJSON\('\["success","skipped"\]'\), needs\.homelab\.result\)/, name);
  }
  assert.match(job('windows'), /matrix:\n\s+shard: \$\{\{ fromJSON\(needs\.scope\.outputs\.windows\) \}\}/);
  assert.match(job('windows'), /--slice/);
  assert.match(job('windows-dagents'), /needs\.scope\.outputs\.scope == 'full'/);
});

test('full-scope Windows jobs upload their timing per shard unless cancelled', () => {
  for (const name of ['windows', 'windows-dagents']) {
    const block = job(name);
    assert.match(block, /--junit/, name);
    assert.match(block, /actions\/upload-artifact@v4/, name);
    assert.match(block, /name: junit-[\w-]*\$\{\{ matrix\.shard \}\}/, name);
    assert.match(block, /if: \$\{\{ !cancelled\(\) && needs\.scope\.outputs\.scope == 'full' \}\}/, name);
    assert.match(block, /retention-days: 14/, name);
  }
});

test('the macos job runs both smoke suites under bash 3.2 and BSD sed', () => {
  const block = job('macos');
  assert.match(block, /^ {4}runs-on: macos-15$/m);
  assert.match(block, /^ {4}if: needs\.scope\.outputs\.run == 'true'$/m);
  const steps = block.split(/\n {6}- /).slice(1);
  const assertStep = steps.findIndex(step => /version 3\\?\.2/.test(step) && /sed --version/.test(step));
  assert.ok(assertStep >= 0, 'one step asserts bash 3.2 and BSD sed');
  for (const suite of ['tests/dforge/macos-smoke.test.sh', 'tests/dagents/macos-smoke.test.sh']) {
    const at = steps.findIndex(step => step.includes(`run: bash ${suite}`));
    assert.ok(at > assertStep, `${suite} runs after the assertion`);
  }
  assert.doesNotMatch(block, /continue-on-error/);
});

test('the release job needs every job and dispatches through ci-scope', () => {
  const block = job('release');
  assert.match(block, /if: \$\{\{ !cancelled\(\) \}\}/);
  assert.match(block, /actions: write/);
  assert.match(block, /node scripts\/ci-scope\.mjs release/);
  assert.match(block, /NEEDS: \$\{\{ toJSON\(needs\) \}\}/);
  assert.match(block, /gh workflow run release\.yml --repo "\$GITHUB_REPOSITORY" --ref main -f validated="?\$GITHUB_SHA"?/);
});
