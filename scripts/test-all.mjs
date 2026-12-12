import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StringDecoder } from 'node:string_decoder';
import { parseArgs } from 'node:util';
import { driftWarning, guardIsolation, jobSeconds, platformSuites, pluginNodeSuites, selectShard, suiteName, suitePart, suiteParts, suiteSeconds, windowsSeconds, windowsSlice } from './test-shards.mjs';

const { values: options } = parseArgs({ options: { shard: { type: 'string' }, list: { type: 'boolean' }, limits: { type: 'boolean' }, jobs: { type: 'string' }, plugin: { type: 'string' }, slice: { type: 'boolean' }, junit: { type: 'string' }, 'platform-only': { type: 'boolean' } } });
const platformOnly = options['platform-only'] ?? false;
if (options.slice && (options.shard !== undefined || options.plugin !== undefined)) {
  console.error('test-all: --slice runs alone');
  process.exit(2);
}
if (platformOnly && (options.slice || options.shard !== undefined)) {
  console.error('test-all: --platform-only takes no --slice or --shard');
  process.exit(2);
}
if (options.limits && !options.list) {
  console.error('test-all: --limits only changes what --list prints');
  process.exit(2);
}
if (options.plugin !== undefined && options.plugin !== 'dagents') {
  console.error('test-all: --plugin takes dagents');
  process.exit(2);
}
if (options.jobs !== undefined && !/^[1-9]\d*$/.test(options.jobs)) {
  console.error('test-all: --jobs takes a whole number of at least 1');
  process.exit(2);
}
// A hosted Windows runner has two cores and a suite keeps one busy, so two
// suites run at a time there. At four, each ran 1.6 to 2.6 times as long and
// checks that time a wait failed (run 46578678646).
const WINDOWS_JOBS = 2;
const parallelJobs = options.jobs !== undefined ? Number(options.jobs) : process.platform === 'win32' ? Math.min(WINDOWS_JOBS, availableParallelism()) : availableParallelism();

const root = fileURLToPath(new URL('../', import.meta.url));
// A job's command line as listed and logged: the variables it adds, then its arguments.
const jobLabel = (args, env = {}) => [...Object.entries(env).map(([name, value]) => `${name}=${value}`), ...args].join(' ');
const bash = process.env.DR_TEST_BASH ?? 'bash';
const running = new Set();
const guardDir = options.list ? null : mkdtempSync(join(tmpdir(), 'workflow-guard-'));
if (guardDir) process.on('exit', () => rmSync(guardDir, { recursive: true, force: true }));
let interrupted = false;
function terminate(job, force = false) {
  if (!job.child?.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/F', '/T', '/PID', String(job.child.pid)], { timeout: 10000, stdio: 'ignore', windowsHide: true });
  else { try { process.kill(-job.child.pid, force ? 'SIGKILL' : 'SIGTERM'); } catch {} }
}
function stop(job) {
  terminate(job);
  job.forceTimer ??= setTimeout(() => terminate(job, true), 5000);
}
const junitDir = options.junit === undefined || options.list ? null : resolve(options.junit);
if (junitDir) mkdirSync(junitDir, { recursive: true });
const xmlEscape = text => String(text).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
// A case runs from the previous ok/FAIL line, the first from the job's first
// output line, so a suite's setup before any output is left as overhead.
function writeJunit(args, lines, elapsed, failure, spawned) {
  const name = suiteName(args);
  const title = `${suitePart(args) ? `${name} ${suitePart(args)}` : name}${spawned ? ' spawned' : ''}`;
  const cases = [];
  let previous = lines[0]?.at;
  for (const { at, text } of lines) {
    const match = /^(ok|FAIL) +- (.*)$/.exec(text);
    if (!match) continue;
    cases.push({ name: match[2], seconds: (at - previous) / 1000, failure: match[1] === 'FAIL' ? match[2] : undefined });
    previous = at;
  }
  if (cases.length === 0) cases.push({ name, seconds: elapsed, failure });
  else if (failure !== undefined && !cases.some(c => c.failure !== undefined)) cases.push({ name: `${name}: ${failure}`, seconds: 0, failure });
  const suite = xmlEscape(name);
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<testsuites>',
    `<testsuite name="${xmlEscape(title)}" tests="${cases.length}" failures="${cases.filter(c => c.failure !== undefined).length}" time="${elapsed.toFixed(3)}">`,
    ...cases.map(c => {
      const open = `<testcase name="${xmlEscape(c.name)}" classname="${suite}" file="${suite}" time="${c.seconds.toFixed(3)}"`;
      return c.failure === undefined ? `${open}/>` : `${open}>\n<failure message="${xmlEscape(c.failure)}"/>\n</testcase>`;
    }),
    '</testsuite>',
    '</testsuites>',
    '',
  ].join('\n');
  writeFileSync(join(junitDir, `${title.replace(/[^A-Za-z0-9._-]+/g, '-')}.xml`), xml);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { interrupted = true; for (const job of running) stop(job); process.exitCode = 1; });
// A parallel job's output is held and printed as one block when it ends, so
// the log reads suite by suite.
async function run(executable, args, seconds, buffered, env = {}) {
  const chunks = [];
  const say = (text, log = console.log) => { if (buffered) chunks.push(Buffer.from(`${text}\n`)); else log(text); };
  const label = jobLabel(args, env);
  say(`\nRunning ${label}`);
  const started = Date.now();
  let timedOut = false;
  const lines = junitDir ? [] : null;
  const piped = buffered || lines !== null;
  const job = {};
  running.add(job);
  const ok = await new Promise((resolveRun, reject) => {
    job.child = spawn(executable, args, { cwd: root, stdio: piped ? ['inherit', 'pipe', 'pipe'] : 'inherit', windowsHide: true, detached: process.platform !== 'win32', env: guardIsolation({ ...process.env, ...env, DR_TEST_BASH: bash, DR_TEST_ALL: '1' }, guardDir) });
    const closed = piped ? Promise.all([[job.child.stdout, process.stdout], [job.child.stderr, process.stderr]].map(([stream, relay]) => new Promise(done => {
      const decoder = new StringDecoder('utf8');
      let partial = '';
      stream.on('data', chunk => {
        if (buffered) chunks.push(chunk); else relay.write(chunk);
        if (!lines) return;
        const at = Date.now();
        const split = (partial + decoder.write(chunk)).split('\n');
        partial = split.pop();
        for (const text of split) lines.push({ at, text: text.replace(/\r$/, '') });
      });
      stream.on('close', () => {
        const tail = partial + decoder.end();
        if (lines && tail !== '') lines.push({ at: Date.now(), text: tail.replace(/\r$/, '') });
        done();
      });
    }))) : Promise.resolve();
    job.timer = setTimeout(() => { timedOut = true; say(`Timeout after ${seconds}s`, console.error); stop(job); }, seconds * 1000);
    job.child.on('error', error => { clearTimeout(job.timer); clearTimeout(job.forceTimer); running.delete(job); reject(error); });
    job.child.on('exit', async (code, signal) => {
      const elapsed = (Date.now() - started) / 1000;
      clearTimeout(job.timer); clearTimeout(job.forceTimer);
      if (process.platform !== 'win32') terminate(job, true);
      // A process the suite left behind may hold the pipes open past the kill.
      let grace;
      await Promise.race([closed, new Promise(done => { grace = setTimeout(done, 5000); })]);
      clearTimeout(grace);
      if (piped) { job.child.stdout.destroy(); job.child.stderr.destroy(); }
      say(`Finished ${label} in ${elapsed.toFixed(1)}s (exit ${code ?? signal})`);
      if (lines) writeJunit(args, lines, elapsed, code === 0 && !signal ? undefined : `exit ${code ?? signal}`, env.DR_RUN_SPAWNED === '1');
      // A timed-out or killed job has already failed; a warning would repeat it.
      const warning = timedOut || signal || interrupted ? undefined : driftWarning(args, elapsed, seconds);
      if (warning !== undefined) say(warning);
      running.delete(job);
      resolveRun(code === 0 && !signal);
    });
  });
  if (buffered) process.stdout.write(Buffer.concat(chunks));
  return ok;
}
// The cockpit's tests need the claude CLI; CI runs them in their own pinned-CLI step.
const hasClaude = !options.list && !platformOnly && process.platform !== 'win32' && spawnSync('claude', ['--version'], { stdio: 'ignore', timeout: 5000 }).status === 0;
if (!options.list && !platformOnly && !hasClaude) console.log(`Skipped claude plugin test: ${process.platform === 'win32' ? 'not run on Windows' : 'claude not found'}`);
// npm installs tsc on Windows as tsc.cmd, which Node spawns only through a
// shell (EINVAL without one since the April 2024 security releases), so there
// both the probe and the job run it through cmd.exe.
const [tscExecutable, tscPrefix] = process.platform === 'win32' ? [process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', 'tsc']] : ['tsc', []];
let tscFound;
// The mod's type check needs tsc on PATH and the declarations Claude Code lays
// beside a mod it loads from a folder, which are gitignored: a fresh clone has none.
// Detected under --list too, so a listing shows the job that a run would start.
function tscJobs(plugin) {
  const typesGenerated = [`plugins/${plugin}/tsconfig.json`, `plugins/${plugin}/.claude-plugin/types/tsconfig.json`].every(path => existsSync(resolve(root, path)));
  if (typesGenerated) tscFound ??= spawnSync(tscExecutable, [...tscPrefix, '--version'], { stdio: 'ignore', timeout: 10000, windowsHide: true }).status === 0;
  if (typesGenerated && tscFound) return [[tscExecutable, [...tscPrefix, '--noEmit', '-p', `plugins/${plugin}`], 300]];
  if (!options.list) console.log(`Skipped tsc --noEmit -p plugins/${plugin}: ${typesGenerated ? 'tsc not found' : `the generated types are missing (Claude Code writes them when it loads plugins/${plugin} from the folder)`}`);
  return [];
}
// A checkout without the plugin's core modules (the scratch trees the
// test-all suites build) has no core job; one with them fails when their
// suites are gone. Each file is its own job: one plugin's core files together
// outlast a Windows shard.
function coreJobs(plugin, limits) {
  const dir = resolve(root, `tests/${plugin}/core`);
  const files = existsSync(dir) ? readdirSync(dir).filter(name => name.endsWith('.test.mjs')).sort() : [];
  if (files.length === 0 && existsSync(resolve(root, `plugins/${plugin}/scripts/lib/core`))) {
    console.error(`test-all: tests/${plugin}/core has no .test.mjs suite, but plugins/${plugin}/scripts/lib/core exists`);
    process.exit(1);
  }
  return files.map(name => `tests/${plugin}/core/${name}`).map(path => [process.execPath, ['--test', path], limits[path] ?? 600]);
}
// A converted suite runs once in process; with DR_SPAWNED_PASS=1 (the Linux
// shards of a full run) it runs again with DR_RUN_SPAWNED=1, its calls then
// spawning the real wrappers.
function pluginNodeJobs(plugin) {
  const dir = resolve(root, `tests/${plugin}`);
  const onDisk = existsSync(dir) ? readdirSync(dir).filter(name => name.endsWith('.test.mjs')).map(name => `tests/${plugin}/${name}`) : [];
  const listed = Object.keys(pluginNodeSuites).filter(path => path.startsWith(`tests/${plugin}/`)).sort();
  const problems = [
    ...onDisk.filter(path => !Object.hasOwn(pluginNodeSuites, path)).map(path => `${path}: not listed in pluginNodeSuites in scripts/test-shards.mjs`),
    ...listed.filter(path => !existsSync(resolve(root, path))).map(path => `${path}: listed in pluginNodeSuites in scripts/test-shards.mjs but missing`),
    ...listed.filter(path => !Object.hasOwn(windowsSeconds, path)).map(path => `${path}: no weight in scripts/test-shards.mjs; add it to windowsSeconds`),
  ];
  if (problems.length > 0) {
    for (const problem of problems) console.error(`test-all: ${problem}`);
    process.exit(1);
  }
  const spawnedPass = process.env.DR_SPAWNED_PASS === '1';
  return listed.flatMap(path => [
    [process.execPath, ['--test', path], pluginNodeSuites[path]],
    ...(spawnedPass ? [[process.execPath, ['--test', path], pluginNodeSuites[path], { DR_RUN_SPAWNED: '1' }]] : []),
  ]);
}
// DR_TEST_ALL tells a suite that every other suite runs as its own job, so
// the acceptance checks that re-run whole suites skip those re-runs.
function shellJobs(plugin) {
  return readdirSync(resolve(root, `tests/${plugin}`)).filter(name => name.endsWith('.test.sh') || name.endsWith('.acceptance.sh')).sort().flatMap(name => {
    const path = `tests/${plugin}/${name}`;
    const platform = platformSuites[path];
    if (platformOnly ? platform !== process.platform : platform !== undefined && platform !== process.platform) {
      if (!options.list && !platformOnly) console.log(`Skipped ${path}: runs on ${platform} only`);
      return [];
    }
    return (suiteParts[path] ?? [[]]).map(part => [bash, [path, ...part], suiteSeconds[path] ?? 600]);
  });
}
const jobs = platformOnly ? shellJobs(options.plugin ?? 'dforge') : options.plugin === 'dagents' ? [
  ...shellJobs('dagents'),
  ...pluginNodeJobs('dagents'),
  ...coreJobs('dagents', {
      'tests/dagents/core/context.test.mjs': 730,
      'tests/dagents/core/entry.test.mjs': 40,
      'tests/dagents/core/env-paths.test.mjs': 40,
      'tests/dagents/core/finish-workspace.test.mjs': 1280,
      'tests/dagents/core/git.test.mjs': 40,
      'tests/dagents/core/harness.test.mjs': 170,
      'tests/dagents/core/inflight-preflight.test.mjs': 50,
      'tests/dagents/core/lock-interop.test.mjs': 120,
      'tests/dagents/core/lock-name.test.mjs': 50,
      'tests/dagents/core/plan-register.test.mjs': 110,
      'tests/dagents/core/roadmap-route.test.mjs': 980,
      'tests/dagents/core/session.test.mjs': 1000,
    }),
  ...(hasClaude ? [['claude', ['plugin', 'test', 'plugins/dagents'], 300]] : []),
  ...tscJobs('dagents'),
] : [
  [process.execPath, ['scripts/validate-repository.mjs'], 60],
  [process.execPath, ['--test', ...readdirSync(resolve(root, 'tests')).filter(name => name.endsWith('.test.mjs') && name !== 'guard-isolation.test.mjs' && name !== 'dagents-split.acceptance.test.mjs' && name !== 'node-port-main-gap.acceptance.test.mjs' && name !== 'harness-review-leftovers.acceptance.test.mjs' && name !== 'node-hooks.acceptance.test.mjs').sort().map(name => `tests/${name}`)], 320],
  // The node-port acceptance file reads Linux process counts; under Git Bash
  // it outran this job's bound without a result.
  [process.execPath, ['--test', 'tests/guard-isolation.test.mjs', 'tests/dagents-split.acceptance.test.mjs', ...(process.platform === 'win32' ? [] : ['tests/node-port-main-gap.acceptance.test.mjs'])], 1200],
  // Its lock waits are real time: about 400 s alone, past the root group's bound.
  [process.execPath, ['--test', 'tests/harness-review-leftovers.acceptance.test.mjs'], 900],
  // Its A7 suite reruns and A10's 60 s overruns outlast the root group's bound.
  [process.execPath, ['--test', 'tests/node-hooks.acceptance.test.mjs'], 1800],
  [process.execPath, ['--test', ...readdirSync(resolve(root, 'tests/dflow')).filter(name => name.endsWith('.test.mjs')).sort().map(name => `tests/dflow/${name}`)], 600],
  ...coreJobs('dforge', {
      'tests/dforge/core/context.test.mjs': 1120,
      'tests/dforge/core/entry.test.mjs': 40,
      'tests/dforge/core/env-paths.test.mjs': 40,
      'tests/dforge/core/finish-workspace.test.mjs': 1910,
      'tests/dforge/core/git.test.mjs': 40,
      'tests/dforge/core/harness.test.mjs': 170,
      'tests/dforge/core/inflight-preflight.test.mjs': 140,
      'tests/dforge/core/lock-interop.test.mjs': 130,
      'tests/dforge/core/lock-name.test.mjs': 40,
      'tests/dforge/core/plan-register.test.mjs': 290,
      'tests/dforge/core/roadmap-route.test.mjs': 1630,
      'tests/dforge/core/session.test.mjs': 1730,
    }),
  ...shellJobs('dforge'),
  ...pluginNodeJobs('dforge'),
  ...(hasClaude ? [['claude', ['plugin', 'test', 'plugins/dforge'], 300], ['claude', ['plugin', 'test', 'plugins/dflow'], 120]] : []),
  ...tscJobs('dforge'),
];
const selected = options.slice ? jobs.filter(([, args]) => windowsSlice.includes(suiteName(args))) : selectShard(jobs, options.shard);
if (options.list) {
  for (const [, args, seconds, env] of selected) console.log(options.limits ? `${seconds}\t${jobLabel(args, env)}` : jobLabel(args, env));
} else {
  const workers = Math.min(parallelJobs, selected.length);
  if (workers > 1) console.log(`Running ${selected.length} jobs, ${workers} at a time (--jobs 1 runs them in order)`);
  // A parallel run starts its heaviest jobs first: the longest one then bounds
  // the run instead of starting behind the short ones.
  const weights = jobSeconds(jobs);
  const queue = workers > 1 ? [...selected].sort((a, b) => weights.get(b) - weights.get(a)) : selected;
  // The Windows limits were measured one suite at a time, and suites that
  // share the runner's cores slow each other down.
  const load = process.platform === 'win32' ? workers : 1;
  let next = 0;
  let success = true;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < queue.length && !interrupted) {
      const [executable, args, seconds, env] = queue[next++];
      if (!await run(executable, args, seconds * load, workers > 1, env)) success = false;
    }
  }));
  process.exitCode = success && !interrupted ? 0 : 1;
}
