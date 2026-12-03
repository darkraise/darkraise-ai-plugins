import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import * as sched from '../scripts/test-shards.mjs';
import { selectShard } from '../scripts/test-shards.mjs';

const runner = fileURLToPath(new URL('../scripts/test-all.mjs', import.meta.url));
const root = fileURLToPath(new URL('../', import.meta.url));
const bash = process.env.DR_TEST_BASH ?? 'bash';
function list(...args) {
  const result = spawnSync(process.execPath, [runner, '--list', ...args], { encoding: 'utf8', timeout: 10000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim().split('\n');
}
function jobsWithLimits(...args) { return list('--limits', ...args).map(line => { const [seconds, text] = line.split('\t'); return ['', text.split(' '), Number(seconds)]; }); }
const shell = (name, limit, ...part) => ['bash', [`tests/dforge/${name}`, ...part], limit];

test('Windows shards cover every discovered suite exactly once', () => {
  const workflow = readFileSync(new URL('../.github/workflows/validate.yml', import.meta.url), 'utf8');
  const count = Number(/--shard \$\{\{ matrix\.shard \}\}\/(\d+)/.exec(workflow)?.[1]);
  assert.ok(count > 0, 'validate.yml names the shard count');
  const all = list();
  const shards = Array.from({ length: count }, (_, i) => list('--shard', `${i + 1}/${count}`));
  assert.ok(shards.every(shard => shard.length > 0));
  assert.deepEqual(shards.flat().sort(), all.sort());
  assert.equal(new Set(shards.flat()).size, all.length);
  assert.deepEqual(list('--shard', `1/${count}`), shards[0]);
});

test('a job without a weight is scheduled at the default weight and unsharded runs retain their order', () => {
  const jobs = ['plan-lint.test.sh', 'task-state.test.sh', 'new-suite.test.sh'].map(name => ['bash', [name], 600]);
  assert.deepEqual(selectShard(jobs), jobs);
  assert.deepEqual(selectShard(jobs, '1/1'), jobs);
  const selected = [selectShard(jobs, '1/2'), selectShard(jobs, '2/2')].flat();
  assert.equal(selected.length, jobs.length);
  for (const job of jobs) assert.ok(selected.includes(job));
});

test('a suite run in parts splits its weight among them', () => {
  const lint = ['bash', ['tests/dforge/plan-lint.test.sh'], 900];
  const first = ['bash', ['tests/dforge/faster-plans.acceptance.test.sh', 'a1'], 600];
  const second = ['bash', ['tests/dforge/faster-plans.acceptance.test.sh', 'a2'], 600];
  const jobs = [lint, first, second];
  assert.deepEqual(selectShard(jobs, '1/2'), [lint]);
  assert.deepEqual(selectShard(jobs, '2/2'), [first, second]);
});

test('each node --test job is scheduled by the weight of its first test file', () => {
  const heavy = ['node', ['--test', 'tests/heavy.test.mjs', 'tests/more.test.mjs'], 1200];
  const light = ['node', ['--test', 'tests/light.test.mjs'], 120];
  const suite = shell('a.test.sh', 600);
  const weights = { 'tests/heavy.test.mjs': 500, 'tests/light.test.mjs': 10, 'tests/dforge/a.test.sh': 400 };
  assert.deepEqual(selectShard([heavy, light, suite], '1/2', weights), [heavy]);
  assert.deepEqual(selectShard([heavy, light, suite], '2/2', weights), [light, suite]);
});

test('a suite with per-part weights schedules each part by its own weight', () => {
  const part = name => ['bash', ['tests/dforge/a.test.sh', name], 900];
  const jobs = ['start', 'verdict', 'x', 'y'].map(part);
  const weights = { 'tests/dforge/a.test.sh': { start: 700, verdict: 450, x: 100, y: 100 } };
  assert.deepEqual(selectShard(jobs, '1/2', weights), [jobs[0]]);
  assert.deepEqual(selectShard(jobs, '2/2', weights), jobs.slice(1));
});

test('a job is weighed with its suite\'s parts counted over every job', () => {
  const first = ['bash', ['tests/dforge/a.test.sh', 'a1'], 600];
  const second = ['bash', ['tests/dforge/a.test.sh', 'a2'], 600];
  const other = ['bash', ['tests/dforge/b.test.sh'], 600];
  const unweighed = ['bash', ['tests/dforge/new.test.sh'], 600];
  const weight = sched.jobSeconds([first, second, other, unweighed], { 'tests/dforge/a.test.sh': 900, 'tests/dforge/b.test.sh': 300 });
  assert.deepEqual([first, second, other, unweighed].map(job => weight.get(job)), [450, 450, 300, 10]);
});

test('invalid shard arguments fail instead of silently skipping tests', () => {
  const jobs = [['bash', ['a'], 10], ['bash', ['b'], 10]];
  for (const shard of ['', '0/2', '3/2', '1/0', '1/3', '1.5/2', '1', '1/2/3', '1/9007199254740992']) {
    assert.throws(() => selectShard(jobs, shard), /Shard/);
  }
  const result = spawnSync(process.execPath, [runner, '--shard', '0/4'], { encoding: 'utf8', timeout: 10000 });
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.stdout, /Running /);
});

test('a shell suite needs a weight of at most 80% of its limit', () => {
  const rows = [
    { name: 'no weight', jobs: [shell('new.test.sh', 600)], weights: {}, want: [/new\.test\.sh: no weight/] },
    { name: 'exactly 80% passes', jobs: [shell('a.test.sh', 600)], weights: { 'tests/dforge/a.test.sh': 480 }, want: [] },
    { name: 'above 80%', jobs: [shell('a.test.sh', 600)], weights: { 'tests/dforge/a.test.sh': 481 }, want: [/a\.test\.sh: .*raise its suiteSeconds or split it/] },
    { name: 'a larger limit raises the bound', jobs: [shell('a.test.sh', 1200)], weights: { 'tests/dforge/a.test.sh': 900 }, want: [] },
    { name: 'parts split the weight', jobs: [shell('a.test.sh', 600, 'a1'), shell('a.test.sh', 600, 'a2')], weights: { 'tests/dforge/a.test.sh': 960 }, want: [] },
    { name: 'parts do not hide a heavy weight', jobs: [shell('a.test.sh', 600, 'a1'), shell('a.test.sh', 600, 'a2')], weights: { 'tests/dforge/a.test.sh': 962 }, want: [/raise its suiteSeconds or split it/] },
    { name: 'per-part weights within 80% pass', jobs: [shell('a.test.sh', 600, 'a1'), shell('a.test.sh', 600, 'a2')], weights: { 'tests/dforge/a.test.sh': { a1: 480, a2: 100 } }, want: [] },
    {
      name: 'per-part weights name a heavy or missing part',
      jobs: [shell('a.test.sh', 600, 'a1'), shell('a.test.sh', 600, 'a2')],
      weights: { 'tests/dforge/a.test.sh': { a1: 481 } },
      want: [/a\.test\.sh a1: weight 481 s .*raise its suiteSeconds or split it/, /a\.test\.sh a2: no weight for this part/],
    },
    {
      name: 'jobs that are not shell suites keep the default weight',
      jobs: [['node', ['scripts/validate-repository.mjs'], 60], ['claude', ['plugin', 'test', 'plugins/dforge'], 300], ['tsc', ['--noEmit', '-p', 'plugins/dforge'], 300]],
      weights: {},
      want: [],
    },
    {
      name: 'a node --test job needs a weight under its first test file',
      jobs: [['node', ['--test', 'tests/a.test.mjs', 'tests/b.test.mjs'], 120], ['node', ['--test', 'tests/c.test.mjs'], 100]],
      weights: { 'tests/c.test.mjs': 90 },
      want: [/^tests\/a\.test\.mjs: no weight in scripts\/test-shards\.mjs/, /^tests\/c\.test\.mjs: weight 90 s is above 80% of its 100 s limit/],
    },
  ];
  for (const row of rows) {
    const got = sched.checkShellWeights(row.jobs, row.weights);
    assert.equal(got.length, row.want.length, `${row.name}: ${got.join(' | ')}`);
    row.want.forEach((pattern, i) => assert.match(got[i], pattern, row.name));
  }
});

test('every shell suite of the repository has a weight within 80% of its limit', () => {
  assert.deepEqual(sched.checkShellWeights(jobsWithLimits()), []);
});

const splitSuites = ['auto-run.test.sh', 'next-step.test.sh', 'feature-workspace-qa.acceptance.test.sh'];

test('a suite run in parts runs every part its script declares', () => {
  const jobs = [...jobsWithLimits(), ...jobsWithLimits('--plugin', 'dagents')];
  const suites = [
    ...['task-step.test.sh', 'faster-plans.acceptance.test.sh', ...splitSuites].map(name => `tests/dforge/${name}`),
    ...splitSuites.map(name => `tests/dagents/${name}`),
  ];
  for (const path of suites) {
    const script = readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');
    const declared = script.match(/^ALL="([^"]*)"\r?$/m);
    assert.ok(declared, `${path} declares its parts on an ALL="..." line`);
    const parts = jobs.filter(([, args]) => args[0] === path);
    assert.ok(parts.length > 1, `${path} runs in parts`);
    assert.deepEqual(parts.flatMap(([, args]) => args.slice(1)).sort(), declared[1].split(' ').sort(), path);
  }
});

test('a suite split into parts wraps its sections in the parts it declares', () => {
  for (const plugin of ['dforge', 'dagents']) {
    for (const name of ['auto-run.test.sh', 'next-step.test.sh']) {
      const path = `tests/${plugin}/${name}`;
      const script = readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');
      const wrapped = new Set([...script.matchAll(/^if want (\S+); then\r?$/gm)].map(match => match[1]));
      assert.deepEqual([...wrapped].sort(), script.match(/^ALL="([^"]*)"\r?$/m)[1].split(' ').sort(), path);
    }
    const path = `tests/${plugin}/feature-workspace-qa.acceptance.test.sh`;
    const script = readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');
    const held = [...script.matchAll(/^if selected (A\d+); then\r?$/gm)].map(match => match[1]);
    assert.ok(held.length > 1, path);
    assert.deepEqual(script.match(/^ALL="([^"]*)"\r?$/m)[1].split(' '), held, path);
  }
});

test('a suite refuses a part it does not declare before it runs anything', () => {
  const suites = [
    ['tests/dforge/task-step.test.sh', /unknown part no-such-part/],
    ...['dforge', 'dagents'].flatMap(plugin => [
      [`tests/${plugin}/auto-run.test.sh`, /unknown part no-such-part/],
      [`tests/${plugin}/next-step.test.sh`, /unknown part no-such-part/],
      [`tests/${plugin}/feature-workspace-qa.acceptance.test.sh`, /unknown statement no-such-part/],
    ]),
  ];
  for (const [path, refusal] of suites) {
    const result = spawnSync(bash, [path, 'no-such-part'], { cwd: root, encoding: 'utf8', timeout: 15000 });
    assert.ifError(result.error);
    assert.equal(result.status, 2, path);
    assert.match(result.stderr, refusal, path);
    assert.equal(result.stdout, '', path);
  }
});

test('a suite past 75% of its limit is named in a GitHub warning that test-all prints', () => {
  const args = ['tests/dforge/slow.test.sh', 'a1'];
  assert.equal(sched.driftWarning(args, 449, 600), undefined);
  assert.equal(sched.driftWarning(args, 450, 600), undefined);
  const warning = sched.driftWarning(args, 450.5, 600);
  assert.match(warning, /^::warning::/);
  assert.ok(warning.includes('tests/dforge/slow.test.sh a1'), warning);
  assert.match(warning, /600/);
  const source = readFileSync(runner, 'utf8');
  assert.match(source, /import \{[^}]*driftWarning[^}]*\} from '\.\/test-shards\.mjs'/);
  assert.match(source, /driftWarning\(args, /);
});

test('weights, limits and parts are keyed by repository path', () => {
  for (const table of [sched.windowsSeconds, sched.suiteSeconds, sched.suiteParts, sched.platformSuites]) {
    for (const key of Object.keys(table)) assert.match(key, /^tests\/([a-z0-9-]+\/){0,2}[^/]+$/, key);
  }
});

test('weights, limits and parts name only suites that exist', () => {
  for (const table of [sched.windowsSeconds, sched.suiteSeconds, sched.suiteParts, sched.platformSuites]) {
    assert.deepEqual(Object.keys(table).filter(key => !existsSync(join(root, key))), []);
  }
});

test('a suite tied to a platform is listed only there, and --platform-only lists just those suites', () => {
  const tied = Object.entries(sched.platformSuites);
  assert.ok(tied.length > 0);
  const listed = [...list(), ...list('--plugin', 'dagents')];
  for (const [path, platform] of tied) assert.equal(listed.includes(path), platform === process.platform, path);
  const only = [...list('--platform-only'), ...list('--plugin', 'dagents', '--platform-only')].filter(Boolean);
  assert.deepEqual(only.sort(), tied.filter(([, platform]) => platform === process.platform).map(([path]) => path).sort());
});

test('two plugins may hold suites with one basename', () => {
  const jobs = [
    ['bash', ['tests/dforge/plan-lint.test.sh', 'one'], 1200],
    ['bash', ['tests/dagents/plan-lint.test.sh'], 600],
  ];
  const weights = { 'tests/dforge/plan-lint.test.sh': { one: 300 }, 'tests/dagents/plan-lint.test.sh': 100 };
  assert.deepEqual(sched.checkShellWeights(jobs, weights), []);
  assert.deepEqual(sched.checkShellWeights(jobs, { 'tests/dforge/plan-lint.test.sh': { one: 300 } }),
    ['tests/dagents/plan-lint.test.sh: no weight in scripts/test-shards.mjs; add it to windowsSeconds']);
});

test('the default run leaves dagents to its own run, and --plugin dagents runs only dagents', () => {
  assert.ok(list().every(line => !/(plugins|tests)\/dagents(\/|$| )/.test(line)));
  const dagents = list('--plugin', 'dagents');
  assert.ok(dagents.length > 0);
  assert.ok(dagents.every(line => /(plugins|tests)\/dagents(\/|$| )/.test(line)), dagents.join('\n'));
  const bad = spawnSync(process.execPath, [runner, '--list', '--plugin', 'nope'], { encoding: 'utf8', timeout: 10000 });
  assert.equal(bad.status, 2);
});

test('a dagents suite sharing a dforge basename keeps its own limit and parts', () => {
  const path = 'tests/dagents/plan-lint.test.sh';
  const lines = list('--limits', '--plugin', 'dagents').map(line => line.split('\t')).filter(([, text]) => text.startsWith(path));
  const expected = (sched.suiteParts[path] ?? [[]]).map(part => [path, ...part].join(' '));
  assert.deepEqual(lines.map(([, text]) => text), expected);
  for (const [seconds] of lines) assert.equal(Number(seconds), sched.suiteSeconds[path] ?? 600);
});

test('every dagents shell suite has a weight within 80% of its limit', () => {
  assert.deepEqual(sched.checkShellWeights(jobsWithLimits('--plugin', 'dagents')), []);
});

test('dagents Windows shards cover every dagents suite exactly once', () => {
  const workflow = readFileSync(new URL('../.github/workflows/validate.yml', import.meta.url), 'utf8');
  const count = Number(/--plugin dagents --shard \$\{\{ matrix\.shard \}\}\/(\d+)/.exec(workflow)?.[1]);
  assert.ok(count > 0, 'validate.yml names the dagents shard count');
  const all = list('--plugin', 'dagents');
  const shards = Array.from({ length: count }, (_, i) => list('--plugin', 'dagents', '--shard', `${i + 1}/${count}`));
  assert.ok(shards.every(shard => shard.length > 0));
  assert.deepEqual(shards.flat().sort(), all.sort());
});

test('dagents jobs run only when a change can reach them', () => {
  const workflow = readFileSync(new URL('../.github/workflows/validate.yml', import.meta.url), 'utf8');
  assert.match(workflow, /^ {2}dagents-changes:$/m);
  assert.ok(workflow.includes('^(plugins/dagents/|tests/dagents/|tests/fixtures/|scripts/(test-all|test-shards|validate-repository|lint-portability|dagents-rename)\\.mjs$|\\.github/workflows/validate\\.yml$)'), 'the path filter');
  const dagentsJob = workflow.slice(workflow.indexOf('  validate-dagents:')).slice(0, 600);
  assert.match(dagentsJob, /needs\.dagents-changes\.outputs\.dagents == 'true'/, 'validate-dagents');
  const windowsDagents = workflow.slice(workflow.indexOf('  windows-dagents:')).slice(0, 900);
  assert.match(windowsDagents, /needs\.scope\.outputs\.scope == 'full'/, 'windows-dagents');
  assert.match(windowsDagents, /needs\.dagents-changes\.outputs\.dagents == 'true'/, 'windows-dagents follows dagents-changes');
  assert.match(workflow, /\.name == "validate-dagents"/, 'the homelab wait job watches validate-dagents');
});

test('jobs run with the guard isolated from the host', () => {
  const env = sched.guardIsolation({ CLAUDE_CONFIG_DIR: '/host', KEEP: 'x' }, '/empty');
  assert.deepEqual([env.WORKFLOW_GUARD_CLAUDE_DIR, env.WORKFLOW_GUARD_MANAGED_DIR, env.WORKFLOW_GUARD_PROJECT_DIR, env.KEEP], ['/empty', '/empty', '/empty', 'x']);
  assert.equal(sched.guardIsolation({ WORKFLOW_GUARD_CLAUDE_DIR: '/set' }, '/empty').WORKFLOW_GUARD_CLAUDE_DIR, '/set');
});

test('the Windows slice names the seven suites with a portability fault, and each exists', async () => {
  const { windowsSlice } = await import(new URL('../scripts/test-shards.mjs', import.meta.url).href);
  assert.deepEqual([...windowsSlice].sort(), [
    'tests/dforge/darkmem-sync.test.sh', 'tests/dforge/dforge-migrate.test.sh', 'tests/dforge/dforge-state.test.sh',
    'tests/dforge/plan-amend.test.sh', 'tests/dforge/register.test.sh', 'tests/dforge/roadmap.test.sh',
    'tests/dforge/working-directory.test.sh',
  ]);
  for (const suite of windowsSlice) assert.ok(existsSync(new URL(`../${suite}`, import.meta.url)), `${suite} exists`);
});

test('--impl sh lists the auto-run and next-step suites, no node-port suite, and shards that list', () => {
  for (const plugin of [[], ['--plugin', 'dagents']]) {
    const all = list(...plugin).filter(line => line.startsWith('tests/') && !line.includes('/core/'));
    const want = all.filter(line => /^tests\/[a-z]+\/(auto-run|next-step)/.test(line));
    assert.ok(want.length >= 3, plugin.join(' '));
    assert.deepEqual(list(...plugin, '--impl', 'sh'), want, plugin.join(' '));
    const shards = [1, 2, 3].map(i => list(...plugin, '--impl', 'sh', '--shard', `${i}/3`));
    assert.deepEqual(shards.flat().sort(), [...want].sort(), plugin.join(' '));
  }
  for (const other of [['--slice'], ['--platform-only'], ['--impl', 'node']]) {
    const r = spawnSync(process.execPath, ['scripts/test-all.mjs', '--impl', 'sh', ...other, '--list'], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 2, other.join(' '));
  }
});

// A scratch checkout holding test-all and its tables, and the files of FILES.
function scratch(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'test-all-scratch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'scripts'));
  for (const file of ['test-all.mjs', 'test-shards.mjs']) cpSync(join(root, 'scripts', file), join(dir, 'scripts', file));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return dir;
}
const scratchEnv = () => {
  const env = { ...process.env };
  delete env.DFORGE_IMPL;
  delete env.DAGENTS_IMPL;
  return env;
};

test('--impl sh runs its jobs with DFORGE_IMPL=sh and DAGENTS_IMPL=sh', t => {
  const dir = scratch(t, { 'tests/dforge/auto-run-impl.test.sh': 'printf \'ok   - impl %s %s\\n\' "${DFORGE_IMPL:-unset}" "${DAGENTS_IMPL:-unset}"\n' });
  const r = spawnSync(process.execPath, ['scripts/test-all.mjs', '--impl', 'sh', '--jobs', '1'], { cwd: dir, encoding: 'utf8', env: scratchEnv(), timeout: 60000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok {3}- impl sh sh$/m);
});

test('a checkout with core modules and no core suite fails, naming the directory', t => {
  const dir = scratch(t, { 'tests/dagents/a.test.sh': 'echo ok\n' });
  const listing = () => spawnSync(process.execPath, ['scripts/test-all.mjs', '--plugin', 'dagents', '--list'], { cwd: dir, encoding: 'utf8', env: scratchEnv(), timeout: 60000 });
  const scratchTree = listing();
  assert.equal(scratchTree.status, 0, `a tree without the core modules lists: ${scratchTree.stderr}`);
  mkdirSync(join(dir, 'plugins/dagents/scripts/lib/core'), { recursive: true });
  const missing = listing();
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /tests\/dagents\/core/);
  mkdirSync(join(dir, 'tests/dagents/core'));
  assert.equal(listing().status, 1, 'an empty tests/dagents/core fails too');
});

test('--slice lists exactly the slice, and runs alone', async () => {
  const { windowsSlice } = await import(new URL('../scripts/test-shards.mjs', import.meta.url).href);
  const listed = list('--slice');
  assert.deepEqual(listed.map(line => line.split(' ')[0]).sort(), [...windowsSlice].sort());
  for (const other of [['--shard', '1/16'], ['--plugin', 'dagents']]) {
    const r = spawnSync(process.execPath, ['scripts/test-all.mjs', '--slice', ...other, '--list'], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 2, other.join(' '));
    assert.match(r.stderr, /--slice runs alone/);
  }
});
