// Suites that stand in for one platform run only on it: test-all leaves them
// out elsewhere, and --platform-only runs just them (the macOS CI job). The
// node-processes suites trace with strace, which only Linux has.
export const platformSuites = {
  'tests/dagents/macos-portability.acceptance.test.sh': 'darwin',
  'tests/dagents/node-processes.test.sh': 'linux',
};

// Approximate Windows seconds from recent Actions runs; this file's git history
// names them. A weight for a suite with no Windows run yet is an
// estimate from its Linux time.
// These are scheduling weights, not timeouts. validate-repository.mjs, claude
// plugin test and tsc take the default weight of 10. Every shell suite, and
// every node --test job under its first test file, needs an entry here, with a
// weight of at most 80% of the job's limit; tests/test-shards.test.mjs
// enforces both. A suite test-all runs in parts splits its weight evenly among
// them, unless its entry maps each part to its own weight, as task-step's and
// plan-lint's do: task-step's start and verdict parts together overran one
// shard at an even split, and plan-lint's paths part is a small fraction of it.
export const windowsSeconds = {
  'tests/dforge/skills.test.mjs': 10,
  'tests/dforge/cockpit-agents.test.mjs': 10,
  'tests/dforge/cockpit-deferred.test.mjs': 10,
  'tests/dforge/cockpit-handoff.test.mjs': 10,
  'tests/dforge/cockpit-kept.test.mjs': 10,
  'tests/dforge/cockpit-model.test.mjs': 10,
  'tests/dforge/cockpit-run.test.mjs': 10,
  'tests/dforge/cockpit-settings.test.mjs': 10,
  'tests/dforge/cockpit-status.test.mjs': 10,
  'tests/dforge/cockpit-strip.test.mjs': 10,
  'tests/dforge/cockpit-view.test.mjs': 10,
  'tests/dforge/cockpit-worktrees.test.mjs': 10,
  'tests/dforge/codex-hooks.test.mjs': 10,
  'tests/dforge/constraints.test.mjs': 10,
  'tests/dforge/exports.test.mjs': 10,
  'tests/dforge/heavy.test.mjs': 40,
  'tests/dagents/codex-statusline.test.mjs': 15,
  'tests/workflow-guard.test.mjs': 10,
  'tests/check-twins.test.mjs': 255,
  'tests/guard-isolation.test.mjs': 620,
  // On Windows it skips every test; on Linux, whose shards these weights split too, its lock waits take minutes.
  'tests/harness-review-leftovers.acceptance.test.mjs': process.platform === 'win32' ? 10 : 400,
  'tests/node-hooks.acceptance.test.mjs': 385,
  'tests/dagents/agy-gate.test.sh': 55,
  'tests/dagents/agy-gemini-first.acceptance.test.sh': 110,
  'tests/dagents/antigravity-executor-lane.acceptance.test.sh': 210,
  'tests/dagents/ask.test.sh': 115,
  'tests/dagents/workflow-feedback.acceptance.test.sh': 90,
  'tests/dagents/phase-0-verification.acceptance.test.sh': 65,
  'tests/dagents/auto-default.test.sh': 10,
  'tests/dagents/auto-run-handoff-only.acceptance.test.mjs': 365,
  'tests/dagents/auto-run-handoff-only-qa-budget.acceptance.test.mjs': 625,
  'tests/dagents/auto-run-handoff-only-qa.acceptance.test.mjs': 570,
  'tests/dagents/auto-run-per-workspace.acceptance.test.mjs': 375,
  'tests/dagents/auto-run-runs.test.mjs': 120,
  'tests/dagents/auto-run-skills.test.sh': 10,
  'tests/dagents/auto-run-worktree-setting-qa.acceptance.test.sh': 125,
  'tests/dagents/auto-run-worktree-setting.acceptance.test.sh': 65,
  'tests/dagents/auto-run-part-budget.test.mjs': 60,
  'tests/dagents/auto-run-part-resume.test.mjs': 150,
  'tests/dagents/auto-run-part-start.test.mjs': 65,
  'tests/dagents/budget-line.test.sh': 150,
  'tests/dagents/ci-mirror.test.sh': 35,
  'tests/dagents/ci-run.test.sh': 205,
  'tests/dagents/clean-session-phases.acceptance.test.sh': 20,
  'tests/dagents/codex-client.test.sh': 10,
  'tests/dagents/codex-gate.test.sh': 90,
  'tests/dagents/codex-review.test.sh': 195,
  'tests/dagents/context-size.test.sh': 150,
  'tests/dagents/core/auto-run-hook.test.mjs': 30,
  'tests/dagents/core/context.test.mjs': 75,
  'tests/dagents/core/entry.test.mjs': 10,
  'tests/dagents/core/env-paths.test.mjs': 10,
  'tests/dagents/core/finish-workspace.test.mjs': 100,
  'tests/dagents/core/git.test.mjs': 10,
  'tests/dagents/core/harness.test.mjs': 20,
  'tests/dagents/core/inflight-preflight.test.mjs': 20,
  'tests/dagents/core/lock-interop.test.mjs': 35,
  'tests/dagents/core/lock-name.test.mjs': 15,
  'tests/dagents/core/plan-register.test.mjs': 30,
  'tests/dagents/core/reset.test.mjs': 10,
  'tests/dagents/core/roadmap-route.test.mjs': 20,
  'tests/dagents/core/session.test.mjs': 80,
  'tests/dagents/core/stop-merge.test.mjs': 80,
  'tests/dagents/core/stores.test.mjs': 15,
  'tests/dagents/core/turn-libs.test.mjs': 15,
  'tests/dagents/core/ui-proof.test.mjs': 10,
  'tests/dagents/core/ui-ux-parity.test.mjs': 45,
  'tests/dagents/criteria.test.sh': 10,
  'tests/dagents/home.test.sh': 10,
  'tests/dagents/depth-route.test.sh': 60,
  'tests/dagents/detect.test.sh': 85,
  'tests/dagents/dagents-config.test.sh': 55,
  'tests/dagents/dagents-dir.test.sh': 10,
  'tests/dagents/dagents-migrate.test.sh': 275,
  'tests/dagents/dagents-split.acceptance.test.sh': 115,
  'tests/dagents/dagents-state.test.sh': 10,
  'tests/dagents/doctor.test.sh': 265,
  'tests/dagents/efficiency-measurement.acceptance.test.sh': 265,
  'tests/dagents/executor-recovery.test.sh': 175,
  'tests/dagents/executor-session.test.sh': 70,
  'tests/dagents/executors.test.sh': 15,
  'tests/dagents/faster-plans.acceptance.test.sh': { 'a2 a3 a4 a5 a6 a7': 275, 'a8 a9 a10 a11 a12 a13': 270, 'a17 a18 a19 a20 a21 a22 a23': 290 },
  'tests/dagents/feature-workspace.acceptance.test.sh': 170,
  'tests/dagents/feature-workspace-qa.acceptance.test.sh': { 'A1 A2 A3 A4 A5 A6 A7 A8 A9 A10 A11': 260, 'A12 A13 A14 A15 A16 A17 A18': 240, 'A20 A21 A22 A23': 325, 'A25 A26 A28 A27 A29 A30 A31 A32 A33': 215 },
  'tests/dagents/finish-choice.test.sh': 225,
  'tests/dagents/finish-lock.test.sh': 240,
  'tests/dagents/fleet.test.sh': 10,
  'tests/dagents/gates-lib.test.sh': 10,
  'tests/dagents/gates-manifest.test.sh': 10,
  'tests/dagents/hook-budget.test.sh': 40,
  'tests/dagents/hook-guard.test.sh': 40,
  'tests/dagents/hook-run.test.sh': 10,
  'tests/dagents/hook.test.sh': 370,
  'tests/dagents/impl-stop-gate.test.sh': 70,
  'tests/dagents/in-flight.test.sh': 35,
  'tests/dagents/inline-mode.test.sh': 70,
  'tests/dagents/inline-only-execution.acceptance.test.sh': 155,
  'tests/dagents/inline-only.acceptance.test.sh': 90,
  'tests/dagents/isolation.acceptance.test.sh': 25,
  'tests/dagents/ladder.test.sh': 10,
  'tests/dagents/lane-breaker.test.sh': 20,
  'tests/dagents/lanes.test.sh': 10,
  'tests/dagents/lens-route.test.sh': 180,
  'tests/dagents/lock.test.sh': 10,
  'tests/dagents/macos-smoke.test.sh': 45,
  'tests/dagents/native-routing.test.sh': 10,
  'tests/dagents/next-session-routing.acceptance.test.sh': 190,
  'tests/dagents/next-step-plan.test.mjs': 80,
  'tests/dagents/next-step-registers.test.mjs': 65,
  'tests/dagents/next-step-worktrees.test.mjs': 40,
  'tests/dagents/next-step-finish.test.mjs': 110,
  'tests/dagents/next-step-print.test.sh': 70,
  'tests/dagents/node-processes.test.sh': 1700,
  'tests/dagents/node-missing.test.sh': 90,
  'tests/dagents/per-worktree-handoff.acceptance.test.sh': 205,
  'tests/dagents/plan-amend.test.sh': 225,
  'tests/dagents/plan-lib.test.sh': 25,
  'tests/dagents/plan-lint.test.sh': { one: 785, two: 600 },
  'tests/dagents/plan-worktree.test.sh': 95,
  'tests/dagents/plan-revise.test.sh': 355,
  'tests/dagents/polluter.test.sh': 10,
  'tests/dagents/process-roles.test.sh': 10,
  'tests/dagents/qa-files.test.sh': 10,
  'tests/dagents/register.test.sh': 70,
  'tests/dagents/repo-audit.test.sh': 165,
  'tests/dagents/retained-review-data.acceptance.test.sh': 30,
  'tests/dagents/review-depth-qa.acceptance.test.sh': 190,
  'tests/dagents/review-depth.acceptance.test.sh': 95,
  'tests/dagents/review-record.test.sh': 20,
  'tests/dagents/review-route.test.sh': 270,
  'tests/dagents/roadmap.test.sh': 195,
  'tests/dagents/roots.test.sh': 10,
  'tests/dagents/handoff.test.sh': 30,
  'tests/dagents/parallel-session-handoff.acceptance.test.sh': 55,
  'tests/dagents/parallel-session-handoff-qa.acceptance.test.sh': 250,
  'tests/dagents/finish-and-worktree-fixes.acceptance.test.sh': 200,
  'tests/dagents/seat-floor.test.sh': 20,
  'tests/dagents/session-live.test.sh': 10,
  'tests/dagents/session-state.test.sh': 10,
  'tests/dagents/route.test.sh': 40,
  'tests/dagents/run-file-trust.acceptance.test.sh': 100,
  'tests/dagents/run-agy-task.test.sh': 410,
  'tests/dagents/run-codex-task.test.sh': 10,
  'tests/dagents/sdd-references.test.sh': 10,
  'tests/dagents/seams.test.sh': 10,
  'tests/dagents/seats.test.sh': 10,
  'tests/dagents/settings-skills.test.sh': 10,
  'tests/dagents/skill-size.test.sh': 10,
  'tests/dagents/skill-split-planning.test.sh': 10,
  'tests/dagents/snapshot.test.sh': 20,
  'tests/dagents/speed-and-cost-followups.acceptance.test.sh': { 'A1 A2 A3 A4 A7 A8 A9 A10 A11 A12': 365, 'A13 A14 A15 A16 A20 A23': 115 },
  'tests/dagents/speed-and-cost.acceptance.test.sh': 250,
  'tests/dagents/stand-down.test.sh': 25,
  'tests/dagents/suite-run.test.sh': 170,
  'tests/dagents/task-loop-steps.acceptance.test.sh': 615,
  'tests/dagents/task-state.test.sh': 60,
  'tests/dagents/task-step-base.test.sh': 1015,
  'tests/dagents/task-step-settle.test.sh': 270,
  'tests/dagents/task-step-suite.test.sh': 225,
  'tests/dagents/task-step-text.test.sh': 10,
  'tests/dagents/task-step.test.sh': { start: 615, rereview: 335, group: 255, verdict: 400 },
  'tests/dagents/test-simplifier.test.sh': 10,
  'tests/dagents/test-volume-rules.acceptance.test.sh': 85,
  'tests/dagents/turn-end.test.sh': 410,
  'tests/dagents/typed-seats-and-drafting.acceptance.sh': 20,
  'tests/dagents/ui-hooks.test.sh': 140,
  'tests/dagents/ui-lint.test.sh': 10,
  'tests/dagents/ui-proof.test.sh': 55,
  'tests/dagents/ui-ux-skill.acceptance.test.sh': 310,
  'tests/dagents/ui-ux-skill.test.sh': 10,
  'tests/dagents/usage-marker.test.sh': 70,
  'tests/dagents/usage-report.test.sh': 20,
  'tests/dagents/wave.test.sh': 90,
  'tests/dagents/with-timeout.test.sh': 10,
  'tests/dagents/wording-pin-deletion.acceptance.test.sh': 10,
  'tests/dagents/working-directory.test.sh': 35,
  'tests/dagents/workspace.test.sh': 545,
  'tests/dagents/worktree-instructions.test.sh': 10,
  'tests/dagents/wrapper.test.sh': 30,
};

// plan-lint runs about 320 checks of a few processes each, which take over
// twenty minutes on a Windows runner and under a minute on Linux. next-step
// takes about 760-800 s on a Windows runner; 1000 s keeps that within 80% of
// its limit. auto-run took 479 s on one runner and over 1000 s on another, and
// once ran past 1600 s at 97% of its checks, so its limit is 2150 s. task-step's
// limit applies to each of its parts. Killed at 600 s or 650 s in one run, with
// a weight estimated from the share of checks they had reached:
// auto-run-worktree-setting-qa (80%), auto-run-cleanup-and-long-runs (67%) and
// dforge's turn-end (75%); dagents' worktree-setting-qa twin took 493 s.
// dforge's efficiency-measurement passed 600 s at about two thirds of its cases
// and once took 1065 s, and dagents' took 409 s on one runner and over 600 s
// on another.
// Both parallel-session-handoff-qa suites took 560 s to over 600 s there, and
// dforge's passed 900 s in run 46102284217, as next-step passed 1000 s and
// auto-run-cleanup-and-long-runs 1200 s; their limits and weights follow.
// Run 46256339524 killed auto-run at 2150 s with 265 of its 291 checks, dforge's
// next-step at 1500 s with 326 of 337 and dagents' at 1200 s with 323 of 345,
// dforge's finish-lock at 600 s with 35 of 40 (dagents' took 512 s), and the
// auto-run-per-workspace suites at 600 s with 46 of 131 and 51 of 112 checks.
// Run 46264213522 killed dagents' auto-run at 1600 s with 199 of its 281
// checks, dforge's auto-run-runs at 600 s with 42 of 47, its
// next-session-routing at 650 s with 262 of 270 and dagents' turn-end at
// 750 s with 185 of 188; their weights are scaled by those shares. Limits of
// the suites that passed above 75% of theirs in that run went up with them.
// auto-run's 3000 s was why both Windows steps ran for 52 minutes; they run
// for 70 now that a shard is larger and runs two suites at a time.
// Run 46350058651 killed dforge's next-step at 1950 s with 348 of 353 checks
// and dagents' next-session-routing at 600 s with 265 of 270; dagents'
// next-step passed in 1489 s.
// Both workspace suites are weighted 870 s from their local time, so their
// limit is 1100 s. The feature-workspace QA suites run 52 s and 49 s here,
// the workspace suite's 16 s scaled the same way, so theirs was 3600 s.
// auto-run, next-step and the feature-workspace QA suites run in parts since
// run 46596101757, where they took 982 s to 1982 s whole: each limit above
// that names one of them was the whole suite's, and the limit below is one
// part's, at about twice the longest part's share of that time.
// Run 48225944243 killed both auto-run-handoff-only QA suites at 1200 s (a
// 600 s limit, two jobs at a time) before one test had reported. Each now runs
// as two files weighed at 22x (dforge) and 26x (dagents) their local time, the
// ratio their sibling suites showed in that run (609 s and 363 s).
export const suiteSeconds = {
  'tests/dagents/workspace.test.sh': 1100,
  'tests/dagents/feature-workspace-qa.acceptance.test.sh': 1500,
  'tests/dagents/efficiency-measurement.acceptance.test.sh': 900,
  'tests/dagents/parallel-session-handoff-qa.acceptance.test.sh': 1100,
  'tests/dagents/next-session-routing.acceptance.test.sh': 950,
  'tests/dagents/turn-end.test.sh': 1100,
  'tests/dagents/per-worktree-handoff.acceptance.test.sh': 1000,
  'tests/dagents/faster-plans.acceptance.test.sh': 1125,
  'tests/dagents/plan-lint.test.sh': 1200,
  'tests/dagents/speed-and-cost-followups.acceptance.test.sh': 1200,
  'tests/dagents/plan-revise.test.sh': 900,
  'tests/dagents/task-loop-steps.acceptance.test.sh': 1350,
  'tests/dagents/task-step-base.test.sh': 1750,
  'tests/dagents/task-step.test.sh': 1100,
  'tests/dagents/auto-run-worktree-setting-qa.acceptance.test.sh': 900,
  'tests/dagents/finish-lock.test.sh': 800,
  'tests/dagents/finish-and-worktree-fixes.acceptance.test.sh': 800,
  'tests/dagents/feature-workspace.acceptance.test.sh': 900,
  'tests/dagents/node-processes.test.sh': 2125,
};
// faster-plans takes about 20 minutes on a Windows runner, more than a shard
// can hold beside anything else, so it runs as three parts of its tests.
// task-step and plan-lint each run as three parts, one per section of the
// suite, whose limit applies to each, and the feature-workspace QA suite as
// four groups of its statements: whole, each took 16 to 33 minutes on a
// Windows runner and no shard could end sooner.
export const suiteParts = {
  'tests/dagents/faster-plans.acceptance.test.sh': [['a2', 'a3', 'a4', 'a5', 'a6', 'a7'], ['a8', 'a9', 'a10', 'a11', 'a12', 'a13'], ['a17', 'a18', 'a19', 'a20', 'a21', 'a22', 'a23']],
  'tests/dagents/plan-lint.test.sh': [['one'], ['two']],
  'tests/dagents/feature-workspace-qa.acceptance.test.sh': [['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11'], ['A12', 'A13', 'A14', 'A15', 'A16', 'A17', 'A18'], ['A20', 'A21', 'A22', 'A23'], ['A25', 'A26', 'A28', 'A27', 'A29', 'A30', 'A31', 'A32', 'A33']],
  'tests/dagents/speed-and-cost-followups.acceptance.test.sh': [['A1', 'A2', 'A3', 'A4', 'A7', 'A8', 'A9', 'A10', 'A11', 'A12'], ['A13', 'A14', 'A15', 'A16', 'A20', 'A23']],
  'tests/dagents/task-step.test.sh': [['start'], ['rereview'], ['group'], ['verdict']],
};

// The node:test suites directly under tests/<plugin>/ (suites converted from
// shell), path → the job's limit in seconds; each is weighed by its
// windowsSeconds entry like any other job. test-all runs each as its own job
// on every platform, and refuses to list or run when a file on disk is not
// listed here, a listed file is missing, or a listed file has no weight.
export const pluginNodeSuites = {
  'tests/dforge/skills.test.mjs': 60,
  'tests/dforge/cockpit-agents.test.mjs': 60,
  'tests/dforge/cockpit-deferred.test.mjs': 60,
  'tests/dforge/cockpit-handoff.test.mjs': 60,
  'tests/dforge/cockpit-kept.test.mjs': 60,
  'tests/dforge/cockpit-model.test.mjs': 60,
  'tests/dforge/cockpit-run.test.mjs': 60,
  'tests/dforge/cockpit-settings.test.mjs': 60,
  'tests/dforge/cockpit-status.test.mjs': 60,
  'tests/dforge/cockpit-strip.test.mjs': 60,
  'tests/dforge/cockpit-view.test.mjs': 60,
  'tests/dforge/cockpit-worktrees.test.mjs': 60,
  'tests/dforge/codex-hooks.test.mjs': 60,
  'tests/dforge/constraints.test.mjs': 60,
  'tests/dforge/exports.test.mjs': 60,
  'tests/dforge/heavy.test.mjs': 120,
  'tests/dagents/codex-statusline.test.mjs': 60,
  'tests/dagents/auto-run-handoff-only.acceptance.test.mjs': 600,
  'tests/dagents/auto-run-handoff-only-qa-budget.acceptance.test.mjs': 900,
  'tests/dagents/auto-run-handoff-only-qa.acceptance.test.mjs': 800,
  'tests/dagents/auto-run-part-budget.test.mjs': 270,
  'tests/dagents/auto-run-part-resume.test.mjs': 590,
  'tests/dagents/auto-run-part-start.test.mjs': 395,
  'tests/dagents/auto-run-per-workspace.acceptance.test.mjs': 1220,
  'tests/dagents/auto-run-runs.test.mjs': 345,
  'tests/dagents/next-step-finish.test.mjs': 205,
  'tests/dagents/next-step-plan.test.mjs': 595,
  'tests/dagents/next-step-registers.test.mjs': 320,
  'tests/dagents/next-step-worktrees.test.mjs': 295,
};

// What a push runs on Windows, a minute at most in all: dforge's node suites,
// of which heavy.test.mjs and skills.test.mjs start real shells, and the workflow
// guard's. A green push of main releases, so a fault that only Windows shows must
// turn up here; dagents' own suites run there in a full run.
export const windowsSlice = ['tests/workflow-guard.test.mjs', ...Object.keys(pluginNodeSuites).filter(path => path.startsWith('tests/dforge/'))];

// A node --test job's first argument is the --test flag every such job shares,
// so the job is named by its first test file instead.
const nodeTest = args => args[0] === '--test';
export const suiteName = args => nodeTest(args) ? args[1] : args[0];
export const suitePart = args => nodeTest(args) ? '' : args.slice(1).join(' ');

function partWeight(entry, part, parts) {
  if (entry === undefined) return 10 / parts;
  if (typeof entry !== 'object') return entry / parts;
  if (!part) return Object.values(entry).reduce((sum, w) => sum + w, 0);
  return entry[part] ?? 10;
}

// Each job's weight. A suite's parts are counted over every job given, so
// the jobs are weighed before a shard is taken from them. A node --test file
// listed twice is run twice in full (its spawned pass), never in parts.
export function jobSeconds(jobs, weights = windowsSeconds) {
  const name = job => suiteName(job[1]);
  const parts = new Map();
  for (const job of jobs) parts.set(name(job), (parts.get(name(job)) ?? 0) + 1);
  return new Map(jobs.map(job => [job, partWeight(weights[name(job)], suitePart(job[1]), nodeTest(job[1]) ? 1 : parts.get(name(job)))]));
}

export function selectShard(jobs, shard, weights = windowsSeconds) {
  if (shard === undefined) return jobs;
  if (!/^[1-9]\d*\/[1-9]\d*$/.test(shard)) throw new Error('Shard must be INDEX/TOTAL (for example 1/4)');
  const [index, total] = shard.split('/').map(Number);
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(total) || index > total || total > jobs.length) {
    throw new Error('Shard requires 1 <= INDEX <= TOTAL <= number of suites');
  }
  const buckets = Array.from({ length: total }, () => ({ seconds: 0, positions: [] }));
  const weight = jobSeconds(jobs, weights);
  const weighted = jobs.map((job, position) => ({ position, seconds: weight.get(job) }))
    .sort((a, b) => b.seconds - a.seconds || a.position - b.position);
  for (const { position, seconds } of weighted) {
    const bucket = buckets.reduce((best, current) => current.seconds < best.seconds ? current : best);
    bucket.positions.push(position);
    bucket.seconds += seconds;
  }
  const selected = new Set(buckets[index - 1].positions);
  return jobs.filter((_, position) => selected.has(position));
}

export function checkShellWeights(jobs, weights = windowsSeconds) {
  const suites = new Map();
  for (const [, args, limit] of jobs) {
    if (!nodeTest(args) && !/^tests\/[a-z0-9-]+\/[^/]+\.(test|acceptance)\.sh$/.test(args[0])) continue;
    const name = suiteName(args);
    const suite = suites.get(name) ?? { parts: [], limit };
    suite.parts.push(suitePart(args));
    suites.set(name, suite);
  }
  const problems = [];
  for (const [name, { parts, limit }] of suites) {
    if (!Object.hasOwn(weights, name)) {
      problems.push(`${name}: no weight in scripts/test-shards.mjs; add it to windowsSeconds`);
      continue;
    }
    for (const part of typeof weights[name] === 'object' ? parts : parts.slice(0, 1)) {
      const label = typeof weights[name] === 'object' ? `${name} ${part}` : name;
      if (typeof weights[name] === 'object' && !Object.hasOwn(weights[name], part)) {
        problems.push(`${label}: no weight for this part in scripts/test-shards.mjs; add it to windowsSeconds`);
        continue;
      }
      const each = partWeight(weights[name], part, parts.length);
      if (each > 0.8 * limit) problems.push(`${label}: weight ${each} s is above 80% of its ${limit} s limit: raise its suiteSeconds or split it`);
    }
  }
  return problems;
}

// The workflow guard reads the host's own Claude settings by default, so a
// job runs it against an empty directory unless its environment names one.
export function guardIsolation(env, dir) {
  const isolated = { ...env };
  // Fixtures opt into native identity explicitly; never inherit the test runner thread.
  delete isolated.CODEX_THREAD_ID;
  delete isolated.CODEX_SESSION_ID;
  for (const name of ['WORKFLOW_GUARD_CLAUDE_DIR', 'WORKFLOW_GUARD_MANAGED_DIR', 'WORKFLOW_GUARD_PROJECT_DIR']) {
    if (isolated[name] === undefined) isolated[name] = dir;
  }
  return isolated;
}

export function driftWarning(args, seconds, limit) {
  if (!(seconds > 0.75 * limit)) return undefined;
  return `::warning::${args.join(' ').slice(0, 120)} took ${Math.round(seconds)}s of its ${limit}s limit`;
}
