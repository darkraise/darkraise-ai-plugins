import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { RUN_TITLES } from '../scripts/ci-scope.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const yml = readFileSync(new URL('../.github/workflows/validate.yml', import.meta.url), 'utf8');
const job = name => new RegExp(`\\n  ${name}:\\n((?:    .*\\n|\\n)+)`).exec(yml)?.[1] ?? '';
const needsOf = name => {
  const m = /^ {4}needs: (?:\[([^\]]*)\]|([\w-]+))$/m.exec(job(name));
  return m ? (m[1] ?? m[2]).split(',').map(need => need.trim()).filter(Boolean) : [];
};
const JOBS = ['scope', 'validate', 'validate-shards', 'validate-dforge-mod', 'dagents-changes', 'twins', 'validate-dagents', 'validate-dagents-shards', 'windows', 'windows-dagents', 'macos', 'release'];

test('every job exists and needs scope', () => {
  for (const name of JOBS) assert.ok(job(name), name);
  for (const name of JOBS.filter(name => name !== 'scope')) assert.ok(needsOf(name).includes('scope'), `${name} needs scope`);
  assert.deepEqual([...needsOf('release')].sort(), JOBS.filter(name => name !== 'release').sort(), 'release needs every other job');
});

test('A20: the twins step fails on a fail: decision, a missing range or an anchor outside the clone', () => {
  const body = /\n {8}run: \|\n((?: {10}.*\n)+)/.exec(job('twins'))?.[1].replace(/^ {10}/gm, '');
  assert.ok(body, 'the twins step has a run block');
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  const step = twins => spawnSync('bash', ['-c', body], { cwd: root, encoding: 'utf8', timeout: 90000, env: { ...process.env, TWINS: twins, TO: head } });
  const cases = [
    ['fail:last green full run lookup failed (HTTP 403)', '::error::twins: last green full run lookup failed (HTTP 403)'],
    [`judge:${'0'.repeat(40)}`, `::error::twins: ${'0'.repeat(40)} is not in the clone; dispatch validate.yml with from=<a reachable commit> to re-anchor`],
    ['judge:', "::error::twins: ci-scope.mjs plan gave no range ('judge:')"],
    ['', "::error::twins: ci-scope.mjs plan gave no range ('')"],
  ];
  for (const [twins, line] of cases) {
    const r = step(twins);
    assert.equal(r.status, 1, `${twins}: ${r.stdout}${r.stderr}`);
    assert.ok(r.stdout.split('\n').includes(line), `${twins}: ${r.stdout}`);
  }
  const ok = step(`judge:${head}`);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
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
  for (const output of ['scope', 'run', 'windows', 'linux', 'linux_mod', 'linux_dagents']) assert.match(job('scope'), new RegExp(`${output}: \\$\\{\\{ steps\\.\\w+\\.outputs\\.${output} \\}\\}`));
});

test('every job runs on GitHub\'s runners, and the Linux suites and the tests of the mod run as shard jobs', () => {
  assert.doesNotMatch(yml, /self-hosted|homelab|inputs\.runner/);
  assert.doesNotMatch(yml, /\n {6}runner:\n/, 'no runner input');
  for (const [whole, shards, output, command] of [
    ['validate', 'validate-shards', 'linux', 'node scripts/test-all.mjs'],
    ['validate', 'validate-dforge-mod', 'linux_mod', 'node scripts/test-mod.mjs plugins/dforge'],
    ['validate-dagents', 'validate-dagents-shards', 'linux_dagents', 'node scripts/test-all.mjs --plugin dagents'],
  ]) {
    assert.match(job(whole), /^ {4}runs-on: ubuntu-latest$/m, whole);
    assert.ok(!job(whole).includes(`${command}\n`), `${whole} leaves the suites to ${shards}`);
    const block = job(shards);
    assert.match(block, /^ {4}runs-on: ubuntu-latest$/m, shards);
    assert.ok(block.includes(`shard: \${{ fromJSON(needs.scope.outputs.${output}) }}`), `${shards} takes its shards from the scope job`);
    assert.ok(block.includes(`${command} --shard \${{ matrix.shard }}\n`), `${shards} runs one shard`);
    assert.match(block, /^ {6}fail-fast: false$/m, `${shards} runs each shard, also when another has failed`);
  }
  assert.doesNotMatch(job('validate'), /plugin test/, "validate leaves the mod's tests to its shards");
  const condition = text => /^ {4}if: (?:\$\{\{ )?(.*?)(?: \}\})?$/m.exec(text)?.[1] ?? '';
  for (const shards of ['validate-shards', 'validate-dforge-mod']) assert.equal(condition(job(shards)), condition(job('validate')), `${shards} run when validate does`);
  assert.equal(condition(job('validate-dagents-shards')), condition(job('validate-dagents')), 'the dagents shards run when validate-dagents does');
});

// The mod's tests outgrew this step's limit twice in four days, and no green run before had said how near they were.
test('the step that tests the mod says how long it took, and warns past three quarters of its limit, while there is still room', () => {
  const step = job('validate-dforge-mod').split(/\n {6}- /).find(text => text.startsWith("name: Test dforge's mod\n")) ?? '';
  const body = (/\n {8}run: \|\n((?: {10}.*(?:\n|$))+)/.exec(step)?.[1].replace(/^ {10}/gm, '') ?? '').replaceAll('${{ matrix.shard }}', '2/3');
  const limit = Number(/^timeout --kill-after=\d+s (\d+)s node scripts\/test-mod\.mjs plugins\/dforge --shard 2\/3$/m.exec(body)?.[1]);
  assert.equal(limit, 360, `a shard has 360 s, and no limit is raised: tests that outgrow it are made cheaper, or spread over more jobs\n${body}`);
  assert.match(readFileSync(new URL('../scripts/test-mod.mjs', import.meta.url), 'utf8'), /limit: \{ type: 'string', default: '360' \}/, "the script's own limit is the step's");
  // Its own lines, as GitHub runs them, with a `timeout` that starts nothing and moves bash's clock on: by a minute for what comes before the tests.
  const run = (seconds, status = 0) => spawnSync('bash', ['-ec', `timeout() { case "$*" in *test-mod*) SECONDS=$((SECONDS + ${seconds})); return ${status} ;; *) SECONDS=$((SECONDS + 60)) ;; esac; }\n${body}`], { encoding: 'utf8', timeout: 20_000 });
  const said = seconds => {
    const r = run(seconds);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.trim();
  };
  const words = `claude plugin test plugins/dforge, shard 2/3, took \\d+s of its ${limit}s limit`;
  assert.match(said(0.75 * limit - 5), new RegExp(`^${words}$`));
  assert.match(said(0.75 * limit + 5), new RegExp(`^::warning::${words}$`));
  assert.equal(run(5, 3).status, 3, 'tests that fail turn the job red');
});

test('the Windows jobs follow the scope', () => {
  assert.deepEqual(needsOf('windows'), ['scope']);
  assert.deepEqual(needsOf('windows-dagents'), ['scope', 'dagents-changes']);
  assert.match(job('windows'), /matrix:\n\s+shard: \$\{\{ fromJSON\(needs\.scope\.outputs\.windows\) \}\}/);
  assert.match(job('windows'), /--slice/);
  assert.match(job('windows-dagents'), /needs\.scope\.outputs\.scope == 'full'/);
});

test('what comes from outside turns no job red at the first failure: a package source is a warning, and Claude Code is installed in three tries', () => {
  const updates = yml.match(/^.*apt-get update.*$/gm).filter(line => !/^\s*#/.test(line));
  assert.ok(updates.length > 0);
  for (const line of updates) assert.match(line, /^ *timeout \d+s sudo apt-get update \|\| echo "::warning::apt-get update reported a failing package source"$/);
  const installs = yml.match(/^ *for attempt in 1 2 3; do\n.* npm install .*@anthropic-ai\/claude-code@.* && break\n *\[ "\$attempt" -lt 3 \] \|\| exit 1\n *done$/gm) ?? [];
  assert.equal(installs.length, yml.match(/npm install [^\n]*claude-code/g).length, 'each install of Claude Code is tried three times');
});

test('each job that installs Claude Code takes one version, the oldest that the README of dforge names for the cockpit', () => {
  const oldest = /Claude Code (\d+\.\d+\.\d+) or newer/.exec(readFileSync(new URL('../plugins/dforge/README.md', import.meta.url), 'utf8'))?.[1];
  // The whole step, as each of the jobs has it.
  const installs = JOBS.map(name => job(name).split(/\n {6}- /).find(text => text.startsWith('name: Install Claude Code\n'))?.replace(/\n+(?: *#.*\n?)*$/, '')).filter(Boolean);
  assert.equal(installs.length, yml.match(/npm install [^\n]*claude-code/g).length);
  assert.ok(oldest && installs.length > 0);
  assert.equal(new Set(installs).size, 1, installs.join('\n---\n'));
  assert.match(installs[0], / npm install [^\n]*@anthropic-ai\/claude-code@\$CLAUDE_VERSION /);
  assert.deepEqual([/^env:\n {2}CLAUDE_VERSION: (\S+)$/m.exec(yml)?.[1], yml.match(/CLAUDE_VERSION:/g)?.length], [oldest, 1]);
  for (const name of JOBS.filter(name => /\$CLAUDE"|test-mod/.test(job(name)))) assert.match(job(name), /\n {6}- name: Install Claude Code\n/, name);
});

// The slice's suites call neither jq nor rg, and a push must not hang on Chocolatey.
test('the Windows slice installs no shell tool', () => {
  const steps = job('windows').split(/\n {6}- /).slice(1).filter(step => /choco/i.test(step));
  assert.equal(steps.length, 2, 'the install, and the PATH entry of what it installs');
  for (const step of steps) assert.match(step, /^ {8}if: needs\.scope\.outputs\.scope == 'full'$/m);
});

test('full-scope Windows jobs upload their timing per shard unless cancelled', () => {
  for (const name of ['windows', 'windows-dagents']) {
    const block = job(name);
    assert.match(block, /--junit/, name);
    assert.match(block, /actions\/upload-artifact@v\d+/, name);
    assert.match(block, /name: junit-[\w-]*\$\{\{ matrix\.shard \}\}/, name);
    assert.match(block, /if: \$\{\{ !cancelled\(\) && needs\.scope\.outputs\.scope == 'full' \}\}/, name);
    assert.match(block, /retention-days: 14/, name);
  }
});

test('the macos job runs the dagents smoke suite under bash 3.2 and BSD sed', () => {
  const block = job('macos');
  assert.match(block, /^ {4}runs-on: macos-15-intel$/m);
  assert.match(block, /^ {4}if: needs\.scope\.outputs\.run == 'true'$/m);
  const steps = block.split(/\n {6}- /).slice(1);
  const assertStep = steps.findIndex(step => /version 3\\?\.2/.test(step) && /sed --version/.test(step));
  assert.ok(assertStep >= 0, 'one step asserts bash 3.2 and BSD sed');
  for (const suite of ['tests/dagents/macos-smoke.test.sh']) {
    const at = steps.findIndex(step => step.includes(`run: bash ${suite}`));
    assert.ok(at > assertStep, `${suite} runs after the assertion`);
  }
  assert.doesNotMatch(block, /continue-on-error/);
});

test('the macos job runs every node suite of dforge on a push too, so that what only a Mac shows does not go out first', () => {
  const step = job('macos').split(/\n {6}- /).find(text => text.startsWith('name: dforge node tests\n')) ?? '';
  assert.match(step, /^ {8}if: \$\{\{ !cancelled\(\) \}\}$/m);
  // Its line, as the shell hands it to node.
  const { stdout } = spawnSync('bash', ['-ec', `node() { printf '%s\\n' "$@"; }\n${/^ {8}run: (.*)$/m.exec(step)?.[1]}`], { cwd: root, encoding: 'utf8', timeout: 20_000 });
  const suites = readdirSync(new URL('./dforge/', import.meta.url)).filter(name => name.endsWith('.test.mjs')).map(name => `tests/dforge/${name}`);
  assert.deepEqual(stdout.trim().split('\n').sort(), ['--test', ...suites].sort());
});

test('the macos job runs the core node tests, and the flock they need, only in a full run', () => {
  const steps = job('macos').split(/\n {6}- /).slice(1);
  for (const name of ['Install flock', 'Core node tests']) {
    const step = steps.find(text => text.startsWith(`name: ${name}\n`)) ?? '';
    assert.ok(step, `${name} exists`);
    assert.match(step, /^ {8}if: \$\{\{ !cancelled\(\) && needs\.scope\.outputs\.scope == 'full' \}\}$/m, name);
  }
});

test('the release job needs every job and dispatches through ci-scope', () => {
  const block = job('release');
  assert.match(block, /REPOSITORY: \$\{\{ github\.repository \}\}/);
  // A failed job still reaches release, which decides; a record dispatch skips it.
  assert.match(block, /if: \$\{\{ !cancelled\(\) && !inputs\.record \}\}/);
  // With continue-on-error, on itself or on a step, a failed job tells release that it passed.
  for (const name of needsOf('release')) assert.doesNotMatch(job(name), /continue-on-error/, name);
  assert.match(block, /actions: write/);
  assert.match(block, /node scripts\/ci-scope\.mjs release/);
  assert.match(block, /NEEDS: \$\{\{ toJSON\(needs\) \}\}/);
  assert.match(block, /gh workflow run release\.yml --repo "\$GITHUB_REPOSITORY" --ref main -f validated="?\$GITHUB_SHA"?/);
});
