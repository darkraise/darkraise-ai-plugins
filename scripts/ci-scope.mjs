#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RUN_TITLES = { full: 'Validate marketplace (full)', slice: 'Validate marketplace (slice)' };

// With the 8 dagents shards in validate.yml, 17 Windows jobs: a full run's
// Windows jobs then all start at once under GitHub's limit of 20 running
// jobs, where 33 smaller shards left the last of them queued for 20 minutes.
const WINDOWS_SHARDS = Array.from({ length: 9 }, (_, i) => i + 1);
// GitHub's Linux runner has four processors, so there each plugin's suites run
// as this many jobs beside validate and validate-dagents. The homelab runner
// takes them in those two jobs themselves.
const LINUX_SHARDS = { linux: 3, linux_dagents: 2 };
const SHARD_JOBS = ['validate-shards', 'validate-dagents-shards'];
const RELEASE_SUBJECT = /^chore\(([^)\s]+)\): release \S+$/;
const RELEASE_GATE = ['scope', 'validate', 'dagents-changes', 'validate-dagents', 'windows', 'windows-dagents', 'macos'];
const USAGE = 'usage: ci-scope.mjs plan|release';

const oneLine = text => String(text).replace(/\s+/g, ' ').trim();

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function lastFullRun(repository) {
  const args = ['run', 'list', '--repo', repository, '--workflow', 'validate.yml', '--branch', 'main', '--status', 'success', '--limit', '50', '--json', 'databaseId,displayTitle,headSha'];
  const [command, argv] = process.env.CI_SCOPE_GH ? [process.execPath, [process.env.CI_SCOPE_GH, ...args]] : ['gh', args];
  const result = spawnSync(command, argv, { encoding: 'utf8', timeout: 30_000 });
  if (result.error) return { error: oneLine(result.error.message) };
  if (result.status !== 0) return { error: oneLine(result.stderr || `gh exited ${result.status}`) };
  let runs;
  try {
    runs = JSON.parse(result.stdout);
  } catch (error) {
    return { error: `unreadable gh output: ${oneLine(error.message)}` };
  }
  return { run: Array.isArray(runs) ? runs.find(run => run.displayTitle === RUN_TITLES.full) : undefined };
}

function onlyReleaseCommits(base, sha) {
  try {
    const subjects = git('log', '--format=%s', `${base}..${sha}`).split('\n').filter(Boolean);
    if (subjects.length === 0) return false;
    const names = new Set();
    for (const subject of subjects) {
      const match = RELEASE_SUBJECT.exec(subject);
      if (!match) return false;
      names.add(match[1]);
    }
    const allowed = new Set([...names].flatMap(name => [`plugins/${name}/.claude-plugin/plugin.json`, `plugins/${name}/.codex-plugin/plugin.json`, `plugins/${name}/scripts/VERSION`]));
    return git('diff', '--name-only', base, sha).split('\n').filter(Boolean).every(file => allowed.has(file));
  } catch {
    return false;
  }
}

function decide({ EVENT: event, SCOPE_INPUT: scopeInput = '', SHA: sha = '', REPOSITORY: repository = '' }) {
  const full = event === 'schedule' || (event === 'workflow_dispatch' && scopeInput !== 'slice');
  if (!full) return { scope: 'slice', run: true, lastFull: '', why: `${event} runs the Windows portability slice` };
  // lastFull is the commit dagents-changes compares against in a full run; an
  // empty one makes it run dagents' Windows shards.
  const { run, error } = lastFullRun(repository);
  const lastFull = run?.headSha ?? '';
  if (event !== 'schedule') return { scope: 'full', run: true, lastFull, why: `${event} asked for the full run` };
  if (error) return { scope: 'full', run: true, lastFull, why: `the last full run could not be looked up (${error}), so this run proceeds` };
  if (!run) return { scope: 'full', run: true, lastFull, why: 'no earlier successful full run, so this run proceeds' };
  if (run.headSha === sha) return { scope: 'full', run: false, lastFull, why: `full run ${run.databaseId} already validated ${sha}, so this run is skipped` };
  if (onlyReleaseCommits(run.headSha, sha)) return { scope: 'full', run: false, lastFull, why: `only release commits follow ${run.headSha}, validated by full run ${run.databaseId}, so this run is skipped` };
  return { scope: 'full', run: true, lastFull, why: `${sha} has changes since ${run.headSha}, validated by full run ${run.databaseId}, so this run proceeds` };
}

function plan(env) {
  if (!env.EVENT || !env.GITHUB_OUTPUT) {
    console.error('ci-scope plan: EVENT and GITHUB_OUTPUT must be set');
    return 2;
  }
  const decision = decide(env);
  const windows = decision.scope === 'full' ? WINDOWS_SHARDS : ['slice'];
  const split = env.HOSTED === 'true';
  const linux = Object.entries(LINUX_SHARDS).map(([name, count]) => {
    const total = split ? count : 1;
    return `${name}=${JSON.stringify(Array.from({ length: total }, (_, i) => `${i + 1}/${total}`))}\n`;
  }).join('');
  appendFileSync(env.GITHUB_OUTPUT, `scope=${decision.scope}\nrun=${decision.run}\nwindows=${JSON.stringify(windows)}\nsplit=${split}\n${linux}last_full=${decision.lastFull}\n`);
  console.log(`::notice::scope ${decision.scope}, run ${decision.run}: ${decision.why}`);
  return 0;
}

function releaseBlocker({ SCOPE: scope, REF: ref }, needs) {
  if (scope !== 'full') return `scope is ${scope || 'unset'}, not full`;
  if (ref !== 'refs/heads/main') return `ref is ${ref || 'unset'}, not refs/heads/main`;
  const homelab = needs.homelab?.result;
  if (homelab !== 'success' && homelab !== 'skipped') return `homelab is ${homelab ?? 'missing'}, not success or skipped`;
  // dagents' Windows shards are skipped when dagents-changes found no change
  // since the last green full run, which ran them.
  const unchanged = name => name === 'windows-dagents' && needs[name]?.result === 'skipped' && needs['dagents-changes']?.outputs?.dagents === 'false';
  const job = RELEASE_GATE.find(name => needs[name]?.result !== 'success' && !unchanged(name));
  if (job) return `${job} is ${needs[job]?.result ?? 'missing'}, not success`;
  // A shard job ran the suites where the run split them, and was skipped
  // where validate and validate-dagents ran them.
  const split = needs.scope?.outputs?.split === 'true';
  const shard = SHARD_JOBS.find(name => needs[name]?.result !== 'success' && (split || (needs[name]?.result ?? 'skipped') !== 'skipped'));
  return shard && `${shard} is ${needs[shard]?.result ?? 'missing'}, not ${split ? 'success' : 'success or skipped'}`;
}

function release(env) {
  let needs;
  try {
    needs = JSON.parse(env.NEEDS ?? '');
  } catch {
    console.error('ci-scope release: NEEDS is not JSON');
    return 2;
  }
  if (needs === null || typeof needs !== 'object' || Array.isArray(needs)) {
    console.error('ci-scope release: NEEDS is not a JSON object');
    return 2;
  }
  const blocker = releaseBlocker(env, needs);
  console.log(blocker ? `No release: ${blocker}.` : 'Release: a full run of main where every job passed.');
  return blocker ? 1 : 0;
}

function main(argv, env) {
  if (argv[0] === 'plan') return plan(env);
  if (argv[0] === 'release') return release(env);
  console.error(USAGE);
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2), process.env);
}
