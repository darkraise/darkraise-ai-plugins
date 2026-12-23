#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// A record run (validate.yml's record input) is never a full run: lastFullRun
// matches the full title exactly.
export const RUN_TITLES = { full: 'Validate marketplace (full)', slice: 'Validate marketplace (slice)', record: 'Validate marketplace (record)' };

// With the 8 dagents shards in validate.yml, 11 Windows jobs. A full run
// comes to 22 jobs side by side, two more than GitHub runs at once, so two of
// dagents' start some minutes later, once the first short jobs have ended.
// The main suite has three long jobs on Windows, so three shards give each a
// runner of its own.
const WINDOWS_SHARDS = Array.from({ length: 3 }, (_, i) => i + 1);
// GitHub's Linux runner has four processors, so each plugin's suites, and the
// tests of dforge's mod, run as this many jobs beside validate and
// validate-dagents.
const LINUX_SHARDS = { linux: 3, linux_mod: 3, linux_dagents: 2 };
// How a full run ends that says something of the code. One that somebody
// cancelled says nothing, so the release gate looks past it.
const FULL_ENDS = { success: 'passed', failure: 'failed', timed_out: 'timed out', startup_failure: 'did not start' };
const RELEASE_SUBJECT = /^chore\(([^)\s]+)\): release \S+$/;
const RELEASE_GATE = ['scope', 'validate', 'validate-shards', 'validate-dforge-mod', 'dagents-changes', 'twins', 'validate-dagents', 'validate-dagents-shards', 'windows', 'windows-dagents', 'macos'];
const USAGE = 'usage: ci-scope.mjs plan|release';

const oneLine = text => String(text).replace(/\s+/g, ' ').trim();

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

// The newest full run of main with STATUS: success for the commit the nightly
// compares against, completed (any end of FULL_ENDS) for the release gate.
function lastFullRun(repository, status = 'success') {
  const args = ['run', 'list', '--repo', repository, '--workflow', 'validate.yml', '--branch', 'main', '--status', status, '--limit', '50', '--json', 'databaseId,displayTitle,headSha,conclusion'];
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
  return { run: Array.isArray(runs) ? runs.find(run => run.displayTitle === RUN_TITLES.full && (status === 'success' || run.conclusion in FULL_ENDS)) : undefined };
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

// Every run of main judges twins from the last green full run, so a later push
// re-judges an unpaired change until it is paired; a dispatch's from re-anchors.
function twinsDecision({ EVENT: event, REF: ref = '', BEFORE: before = '', FROM: from = '', BASE_SHA: baseSha = '' }, lookup) {
  if (event === 'pull_request') return `judge:${baseSha}`;
  if (event === 'workflow_dispatch' && from) return `judge:${from}`;
  if (ref !== 'refs/heads/main') return 'skip';
  const { run, error } = lookup();
  if (error) return `fail:last green full run lookup failed (${error})`;
  if (run) return `judge:${run.headSha}`;
  return event === 'push' ? `judge:${before}` : 'skip';
}

function decide(env) {
  const { EVENT: event, SCOPE_INPUT: scopeInput = '', SHA: sha = '', REPOSITORY: repository = '' } = env;
  let found;
  const lookup = () => (found ??= lastFullRun(repository));
  const twins = twinsDecision(env, lookup);
  const full = event === 'schedule' || (event === 'workflow_dispatch' && scopeInput !== 'slice');
  // A slice of main names the last green full run too: a push compares from
  // it, so a dagents change an earlier push skipped is judged until a full run
  // has validated it.
  if (!full) return { scope: 'slice', run: true, lastFull: env.REF === 'refs/heads/main' ? lookup().run?.headSha ?? '' : '', twins, why: `${event} runs the Windows portability slice` };
  // lastFull is the commit dagents-changes compares against in a full run; an
  // empty one makes it run dagents' Windows shards.
  const { run, error } = lookup();
  const lastFull = run?.headSha ?? '';
  if (event !== 'schedule') return { scope: 'full', run: true, lastFull, twins, why: `${event} asked for the full run` };
  if (error) return { scope: 'full', run: true, lastFull, twins, why: `the last full run could not be looked up (${error}), so this run proceeds` };
  if (!run) return { scope: 'full', run: true, lastFull, twins, why: 'no earlier successful full run, so this run proceeds' };
  if (run.headSha === sha) return { scope: 'full', run: false, lastFull, twins, why: `full run ${run.databaseId} already validated ${sha}, so this run is skipped` };
  if (onlyReleaseCommits(run.headSha, sha)) return { scope: 'full', run: false, lastFull, twins, why: `only release commits follow ${run.headSha}, validated by full run ${run.databaseId}, so this run is skipped` };
  return { scope: 'full', run: true, lastFull, twins, why: `${sha} has changes since ${run.headSha}, validated by full run ${run.databaseId}, so this run proceeds` };
}

function plan(env) {
  if (!env.EVENT || !env.GITHUB_OUTPUT) {
    console.error('ci-scope plan: EVENT and GITHUB_OUTPUT must be set');
    return 2;
  }
  const decision = decide(env);
  const windows = decision.scope === 'full' ? WINDOWS_SHARDS : ['slice'];
  const linux = Object.entries(LINUX_SHARDS)
    .map(([name, count]) => `${name}=${JSON.stringify(Array.from({ length: count }, (_, i) => `${i + 1}/${count}`))}\n`).join('');
  appendFileSync(env.GITHUB_OUTPUT, `scope=${decision.scope}\nrun=${decision.run}\nwindows=${JSON.stringify(windows)}\n${linux}last_full=${decision.lastFull}\ntwins=${decision.twins}\n`);
  console.log(`::notice::scope ${decision.scope}, run ${decision.run}: ${decision.why}`);
  return 0;
}

// A full run releases when every job passed. A slice of main releases on the
// same jobs, less the ones a slice never runs, while the last full run of main
// is green: the full Windows matrix runs only there.
function releaseBlocker({ SCOPE: scope, REF: ref, REPOSITORY: repository = '' }, needs) {
  if (scope !== 'full' && scope !== 'slice') return `scope is ${scope || 'unset'}, not full or slice`;
  if (ref !== 'refs/heads/main') return `ref is ${ref || 'unset'}, not refs/heads/main`;
  const dagentsUnchanged = needs['dagents-changes']?.outputs?.dagents === 'false';
  // dagents' Windows shards are skipped when dagents-changes found no change
  // since the last green full run, which ran them; a slice never runs them,
  // and runs dagents' Linux jobs only when dagents changed. twins is skipped
  // only where plan found no range to judge.
  const skippable = name => needs[name]?.result === 'skipped' && (name === 'twins' || (name === 'windows-dagents'
    ? scope === 'slice' || dagentsUnchanged
    : scope === 'slice' && dagentsUnchanged && (name === 'validate-dagents' || name === 'validate-dagents-shards')));
  const job = RELEASE_GATE.find(name => needs[name]?.result !== 'success' && !skippable(name));
  if (job) return `${job} is ${needs[job]?.result ?? 'missing'}, not success`;
  if (scope === 'full') return undefined;
  const { run, error } = lastFullRun(repository, 'completed');
  if (error) return `the last full run could not be looked up (${error})`;
  if (run?.conclusion === 'success') return undefined;
  const why = run ? `full run ${run.databaseId} on ${String(run.headSha).slice(0, 7)} ${FULL_ENDS[run.conclusion]}` : 'no full run among the last 50 runs of main passed or failed';
  return `${why}; the next green full run releases`;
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
  console.log(blocker ? `No release: ${blocker}.` : `Release: a ${env.SCOPE} run of main where every job it runs passed.`);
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
