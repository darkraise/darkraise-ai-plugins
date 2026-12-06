// A Windows push runs only these suites: each has had a portability fault on
// Windows while Linux passed (see CONTRIBUTING.md).
export const windowsSlice = [
  'tests/dforge/darkmem-sync.test.sh',
  'tests/dforge/dforge-migrate.test.sh',
  'tests/dforge/dforge-state.test.sh',
  'tests/dforge/plan-amend.test.sh',
  'tests/dforge/register.test.sh',
  'tests/dforge/roadmap.test.sh',
  'tests/dforge/working-directory.test.sh',
];

// Suites that stand in for one platform run only on it: test-all leaves them
// out elsewhere, and --platform-only runs just them (the macOS CI job). The
// node-port-processes and node-processes suites trace with strace, which only
// Linux has.
export const platformSuites = {
  'tests/dforge/macos-portability.acceptance.test.sh': 'darwin',
  'tests/dagents/macos-portability.acceptance.test.sh': 'darwin',
  'tests/dforge/node-port-processes.test.sh': 'linux',
  'tests/dagents/node-port-processes.test.sh': 'linux',
  'tests/dforge/node-processes.test.sh': 'linux',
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
  'tests/check-twins.test.mjs': 130,
  'tests/guard-isolation.test.mjs': 470,
  'tests/dflow/board.test.mjs': 315,
  'tests/dforge/agy-gate.test.sh': 55,
  'tests/dforge/agy-review.test.sh': 160,
  'tests/dforge/api-decisions-keep-warm-hydrogen.acceptance.test.sh': { 'A1 A2 A3 A4 A5 A6 A7': 350, 'A8 A9 A10 A11 A12 A13 A14 A15 A16 A17 A18 A25 A27 A28 A31': 450 },
  'tests/dforge/api-judge.test.sh': 295,
  'tests/dforge/api-spend.test.sh': 45,
  'tests/dforge/ask.test.sh': 125,
  'tests/dforge/phase-0-verification.acceptance.test.sh': 190,
  'tests/dforge/auto-default.test.sh': 10,
  'tests/dforge/auto-run-binding.test.sh': 205,
  'tests/dforge/auto-run-budget.test.sh': 245,
  'tests/dforge/auto-run-cleanup-and-long-runs.acceptance.test.sh': 1100,
  'tests/dforge/auto-run-per-workspace.acceptance.test.sh': 1020,
  'tests/dforge/auto-run-preflight.test.sh': 60,
  'tests/dforge/auto-run-runs.test.sh': 610,
  'tests/dforge/auto-run-skills.test.sh': 10,
  'tests/dforge/auto-run-worktree-setting-qa.acceptance.test.sh': 520,
  'tests/dforge/auto-run-worktree-setting.acceptance.test.sh': 275,
  'tests/dforge/auto-run.test.sh': { start: 605, budget: 260, resume: 675 },
  'tests/dforge/bash32.test.sh': 10,
  'tests/dforge/budget-line.test.sh': 285,
  'tests/dforge/ci-mirror.test.sh': 65,
  'tests/dforge/clean-session-phases.acceptance.test.sh': 125,
  'tests/dforge/codex-client.test.sh': 10,
  'tests/dforge/codex-gate.test.sh': 105,
  'tests/dforge/codex-review.test.sh': 175,
  'tests/dforge/context-size.test.sh': 260,
  'tests/dforge/core/context.test.mjs': 886,
  'tests/dforge/core/entry.test.mjs': 30,
  'tests/dforge/core/env-paths.test.mjs': 30,
  'tests/dforge/core/finish-workspace.test.mjs': 1180,
  'tests/dforge/core/git.test.mjs': 30,
  'tests/dforge/core/harness.test.mjs': 30,
  'tests/dforge/core/inflight-preflight.test.mjs': 110,
  'tests/dforge/core/lock-interop.test.mjs': 35,
  'tests/dforge/core/lock-name.test.mjs': 30,
  'tests/dforge/core/plan-register.test.mjs': 176,
  'tests/dforge/core/roadmap-route.test.mjs': 1088,
  'tests/dforge/core/session.test.mjs': 825,
  'tests/dforge/criteria.test.sh': 10,
  'tests/dforge/darkmem-sync.test.sh': 225,
  'tests/dforge/decide.test.sh': 110,
  'tests/dforge/depth-route.test.sh': 55,
  'tests/dforge/dforge-config.test.sh': 50,
  'tests/dforge/dforge-dir.test.sh': 10,
  'tests/dforge/dforge-migrate.test.sh': 160,
  'tests/dforge/dforge-state.test.sh': 15,
  'tests/dforge/doctor.test.sh': 175,
  'tests/dforge/efficiency-measurement.acceptance.test.sh': 685,
  'tests/dforge/executor-session.test.sh': 65,
  'tests/dforge/executors.test.sh': 15,
  'tests/dforge/faster-plans.acceptance.test.sh': { 'a2 a3 a5': 30, 'a11 a12': 50, 'a17 a19 a20 a21 a22 a23': 235 },
  'tests/dforge/finish-choice.test.sh': 275,
  'tests/dforge/finish-lock.test.sh': 480,
  'tests/dforge/fleet.test.sh': 10,
  'tests/dforge/gates-manifest.test.sh': 10,
  'tests/dforge/hook.test.sh': 105,
  'tests/dforge/impl-stop-gate.test.sh': 50,
  'tests/dforge/in-flight.test.sh': 80,
  'tests/dforge/inline-mode.test.sh': 15,
  'tests/dforge/inline-only.acceptance.test.sh': 75,
  'tests/dforge/inline-only-execution.acceptance.test.sh': 105,
  'tests/dforge/ladder.test.sh': 10,
  'tests/dforge/lanes.test.sh': 10,
  'tests/dforge/lens-route.test.sh': 200,
  'tests/dforge/lock.test.sh': 10,
  'tests/dforge/macos-smoke.test.sh': 25,
  'tests/dforge/measured-proposals.acceptance.test.sh': 525,
  'tests/dforge/next-session-routing.acceptance.test.sh': 575,
  'tests/dforge/next-step.test.sh': { plan: 350, registers: 235, worktrees: 335, finish: 335 },
  'tests/dforge/next-step-print.test.sh': 350,
  'tests/dforge/node-port-auto-run.test.sh': 315,
  'tests/dforge/node-port-auto-run-binding.test.sh': 385,
  'tests/dforge/node-port-auto-run-budget.test.sh': 765,
  'tests/dforge/node-port-diff.test.sh': 2450,
  'tests/dforge/node-port-next-step-print.test.sh': 630,
  'tests/dforge/node-port-next-step.test.sh': 375,
  'tests/dforge/node-port-processes.test.sh': 1700,
  'tests/dforge/node-processes.test.sh': 1700,
  'tests/dforge/node-missing.test.sh': 65,
  'tests/dforge/node-port-turn-end.test.sh': 30,
  'tests/dforge/per-worktree-handoff.acceptance.test.sh': 710,
  'tests/dforge/plan-amend.test.sh': 185,
  'tests/dforge/plan-lib.test.sh': 25,
  'tests/dforge/plan-lint.test.sh': { one: 400, two: 220, paths: 60 },
  'tests/dforge/plan-worktree.test.sh': 100,
  'tests/dforge/plugin-review-fixes.acceptance.test.sh': 400,
  'tests/dforge/polluter.test.sh': 10,
  'tests/dforge/process-roles.test.sh': 10,
  'tests/dforge/qa-files.test.sh': 20,
  'tests/dforge/register.test.sh': 50,
  'tests/dforge/repo-audit.test.sh': 265,
  'tests/dforge/retained-review-data.acceptance.test.sh': 45,
  'tests/dforge/review-3c81c7d6-fixes.acceptance.test.sh': 55,
  'tests/dforge/review-depth-qa.acceptance.test.sh': 205,
  'tests/dforge/review-depth.acceptance.test.sh': 80,
  'tests/dforge/review-panel.test.sh': 220,
  'tests/dforge/review-record.test.sh': 25,
  'tests/dforge/review-route.test.sh': 205,
  'tests/dforge/reviewer-only-externals.acceptance.test.sh': 75,
  'tests/dforge/roadmap.test.sh': 215,
  'tests/dforge/roots.test.sh': 75,
  'tests/dforge/handoff.test.sh': 65,
  'tests/dforge/parallel-session-handoff.acceptance.test.sh': 245,
  'tests/dforge/parallel-session-handoff-qa.acceptance.test.sh': 580,
  'tests/dforge/finish-and-worktree-fixes.acceptance.test.sh': 345,
  'tests/dforge/session-live.test.sh': 10,
  'tests/dforge/route.test.sh': 275,
  'tests/dforge/run-file-trust.acceptance.test.sh': 150,
  'tests/dforge/seams.test.sh': 26,
  'tests/dforge/seats.test.sh': 10,
  'tests/dforge/session-state.test.sh': 10,
  'tests/dforge/settings-skills.test.sh': 10,
  'tests/dforge/skill-size.test.sh': 10,
  'tests/dforge/skill-split-planning.test.sh': 10,
  'tests/dforge/snapshot.test.sh': 20,
  'tests/dforge/speed-and-cost-followups.acceptance.test.sh': { 'A1 A2 A3 A4 A7 A8 A11': 205, 'A13 A14 A15': 10 },
  'tests/dforge/speed-and-cost.acceptance.test.sh': 260,
  'tests/dforge/suite-run.test.sh': 60,
  'tests/dforge/task-loop-steps.acceptance.test.sh': 360,
  'tests/dforge/task-open-close.test.sh': 270,
  'tests/dforge/task-step-base.test.sh': 560,
  'tests/dforge/task-step-settle.test.sh': 205,
  'tests/dforge/task-step-suite.test.sh': 220,
  'tests/dforge/task-step-text.test.sh': 10,
  'tests/dforge/task-step.test.sh': { start: 305, verdict: 185, rereview: 145 },
  'tests/dforge/test-simplifier.test.sh': 10,
  'tests/dforge/test-volume-rules.acceptance.test.sh': 80,
  'tests/dforge/turn-end.test.sh': 855,
  'tests/dforge/typed-seats-and-drafting.acceptance.sh': 15,
  'tests/dforge/ui-hooks.test.sh': 205,
  'tests/dforge/ui-lint.test.sh': 10,
  'tests/dforge/ui-proof.test.sh': 170,
  'tests/dforge/ui-ux-skill.acceptance.test.sh': 205,
  'tests/dforge/ui-ux-skill.test.sh': 10,
  'tests/dforge/usage-marker.test.sh': 130,
  'tests/dforge/usage-report.test.sh': 30,
  'tests/dforge/with-timeout.test.sh': 10,
  'tests/dforge/working-directory.test.sh': 70,
  'tests/dforge/worktree-instructions.test.sh': 10,
  'tests/dforge/wording-pin-deletion.acceptance.test.sh': 10,
  'tests/dforge/workflow-ab.test.sh': 10,
  'tests/dforge/worktree-snapshot.test.sh': 20,
  'tests/dforge/workspace.test.sh': 605,
  'tests/dforge/wrapper.test.sh': 60,
  'tests/dforge/feature-workspace.acceptance.test.sh': 195,
  'tests/dforge/feature-workspace-qa.acceptance.test.sh': { 'A1 A2 A3 A4 A5 A6 A7 A8 A9 A10 A11': 485, 'A12 A13 A14 A15 A16 A17 A18': 270, 'A20 A21 A22 A23': 430, 'A25 A26 A28 A27 A29 A30 A31 A32 A33': 420 },
  'tests/dagents/agy-gate.test.sh': 35,
  'tests/dagents/agy-gemini-first.acceptance.test.sh': 125,
  'tests/dagents/antigravity-executor-lane.acceptance.test.sh': 200,
  'tests/dagents/ask.test.sh': 115,
  'tests/dagents/phase-0-verification.acceptance.test.sh': 125,
  'tests/dagents/auto-default.test.sh': 10,
  'tests/dagents/auto-run-per-workspace.acceptance.test.sh': 975,
  'tests/dagents/auto-run-runs.test.sh': 275,
  'tests/dagents/auto-run-skills.test.sh': 10,
  'tests/dagents/auto-run-worktree-setting-qa.acceptance.test.sh': 340,
  'tests/dagents/auto-run-worktree-setting.acceptance.test.sh': 185,
  'tests/dagents/auto-run.test.sh': { start: 315, budget: 215, resume: 470 },
  'tests/dagents/budget-line.test.sh': 115,
  'tests/dagents/ci-mirror.test.sh': 55,
  'tests/dagents/clean-session-phases.acceptance.test.sh': 100,
  'tests/dagents/codex-client.test.sh': 10,
  'tests/dagents/codex-gate.test.sh': 95,
  'tests/dagents/codex-review.test.sh': 230,
  'tests/dagents/context-size.test.sh': 250,
  'tests/dagents/core/context.test.mjs': 580,
  'tests/dagents/core/entry.test.mjs': 30,
  'tests/dagents/core/env-paths.test.mjs': 30,
  'tests/dagents/core/finish-workspace.test.mjs': 1022,
  'tests/dagents/core/git.test.mjs': 30,
  'tests/dagents/core/harness.test.mjs': 30,
  'tests/dagents/core/inflight-preflight.test.mjs': 30,
  'tests/dagents/core/lock-interop.test.mjs': 30,
  'tests/dagents/core/lock-name.test.mjs': 30,
  'tests/dagents/core/plan-register.test.mjs': 85,
  'tests/dagents/core/roadmap-route.test.mjs': 692,
  'tests/dagents/core/session.test.mjs': 793,
  'tests/dagents/criteria.test.sh': 10,
  'tests/dagents/home.test.sh': 10,
  'tests/dagents/depth-route.test.sh': 35,
  'tests/dagents/detect.test.sh': 65,
  'tests/dagents/dagents-config.test.sh': 30,
  'tests/dagents/dagents-dir.test.sh': 10,
  'tests/dagents/dagents-migrate.test.sh': 275,
  'tests/dagents/dagents-split.acceptance.test.sh': 95,
  'tests/dagents/dagents-state.test.sh': 10,
  'tests/dagents/doctor.test.sh': 150,
  'tests/dagents/efficiency-measurement.acceptance.test.sh': 325,
  'tests/dagents/executor-recovery.test.sh': 180,
  'tests/dagents/executor-session.test.sh': 55,
  'tests/dagents/executors.test.sh': 20,
  'tests/dagents/faster-plans.acceptance.test.sh': { 'a2 a3 a4 a5 a6 a7': 305, 'a8 a9 a10 a11 a12 a13': 280, 'a17 a18 a19 a20 a21 a22 a23': 220 },
  'tests/dagents/feature-workspace.acceptance.test.sh': 145,
  'tests/dagents/feature-workspace-qa.acceptance.test.sh': { 'A1 A2 A3 A4 A5 A6 A7 A8 A9 A10 A11': 435, 'A12 A13 A14 A15 A16 A17 A18': 290, 'A20 A21 A22 A23': 365, 'A25 A26 A28 A27 A29 A30 A31 A32 A33': 245 },
  'tests/dagents/finish-choice.test.sh': 280,
  'tests/dagents/finish-lock.test.sh': 375,
  'tests/dagents/fleet.test.sh': 10,
  'tests/dagents/gates-manifest.test.sh': 10,
  'tests/dagents/hook.test.sh': 65,
  'tests/dagents/impl-stop-gate.test.sh': 75,
  'tests/dagents/in-flight.test.sh': 45,
  'tests/dagents/inline-mode.test.sh': 70,
  'tests/dagents/inline-only-execution.acceptance.test.sh': 165,
  'tests/dagents/inline-only.acceptance.test.sh': 60,
  'tests/dagents/isolation.acceptance.test.sh': 45,
  'tests/dagents/ladder.test.sh': 10,
  'tests/dagents/lane-breaker.test.sh': 20,
  'tests/dagents/lanes.test.sh': 10,
  'tests/dagents/lens-route.test.sh': 100,
  'tests/dagents/lock.test.sh': 10,
  'tests/dagents/macos-smoke.test.sh': 60,
  'tests/dagents/native-routing.test.sh': 10,
  'tests/dagents/next-session-routing.acceptance.test.sh': 335,
  'tests/dagents/next-step.test.sh': { plan: 475, registers: 255, worktrees: 235, finish: 165 },
  'tests/dagents/next-step-print.test.sh': 230,
  'tests/dagents/node-port-auto-run.test.sh': 505,
  'tests/dagents/node-port-auto-run-runs.test.sh': 265,
  'tests/dagents/node-port-diff.test.sh': 840,
  'tests/dagents/node-port-next-step-print.test.sh': 990,
  'tests/dagents/node-port-next-step.test.sh': 375,
  'tests/dagents/node-port-processes.test.sh': 650,
  'tests/dagents/node-processes.test.sh': 1700,
  'tests/dagents/node-missing.test.sh': 40,
  'tests/dagents/node-port-turn-end.test.sh': 15,
  'tests/dagents/per-worktree-handoff.acceptance.test.sh': 510,
  'tests/dagents/plan-amend.test.sh': 355,
  'tests/dagents/plan-lib.test.sh': 35,
  'tests/dagents/plan-lint.test.sh': { one: 785, two: 600 },
  'tests/dagents/plan-worktree.test.sh': 100,
  'tests/dagents/plan-revise.test.sh': 430,
  'tests/dagents/polluter.test.sh': 10,
  'tests/dagents/process-roles.test.sh': 10,
  'tests/dagents/qa-files.test.sh': 20,
  'tests/dagents/register.test.sh': 45,
  'tests/dagents/repo-audit.test.sh': 290,
  'tests/dagents/retained-review-data.acceptance.test.sh': 25,
  'tests/dagents/review-depth-qa.acceptance.test.sh': 115,
  'tests/dagents/review-depth.acceptance.test.sh': 120,
  'tests/dagents/review-record.test.sh': 25,
  'tests/dagents/review-route.test.sh': 225,
  'tests/dagents/roadmap.test.sh': 205,
  'tests/dagents/roots.test.sh': 10,
  'tests/dagents/handoff.test.sh': 20,
  'tests/dagents/parallel-session-handoff.acceptance.test.sh': 190,
  'tests/dagents/parallel-session-handoff-qa.acceptance.test.sh': 710,
  'tests/dagents/finish-and-worktree-fixes.acceptance.test.sh': 440,
  'tests/dagents/session-live.test.sh': 10,
  'tests/dagents/route.test.sh': 205,
  'tests/dagents/run-file-trust.acceptance.test.sh': 140,
  'tests/dagents/run-agy-task.test.sh': 470,
  'tests/dagents/run-codex-task.test.sh': 10,
  'tests/dagents/sdd-references.test.sh': 10,
  'tests/dagents/seams.test.sh': 15,
  'tests/dagents/seats.test.sh': 10,
  'tests/dagents/settings-skills.test.sh': 10,
  'tests/dagents/skill-size.test.sh': 10,
  'tests/dagents/skill-split-planning.test.sh': 10,
  'tests/dagents/snapshot.test.sh': 30,
  'tests/dagents/speed-and-cost-followups.acceptance.test.sh': { 'A1 A2 A3 A4 A7 A8 A9 A10 A11 A12': 360, 'A13 A14 A15 A16 A20 A23': 100 },
  'tests/dagents/speed-and-cost.acceptance.test.sh': 220,
  'tests/dagents/stand-down.test.sh': 20,
  'tests/dforge/stand-down.test.sh': 30,
  'tests/dagents/suite-run.test.sh': 70,
  'tests/dagents/task-loop-steps.acceptance.test.sh': 700,
  'tests/dagents/task-state.test.sh': 60,
  'tests/dagents/task-step-base.test.sh': 635,
  'tests/dagents/task-step-settle.test.sh': 160,
  'tests/dagents/task-step-suite.test.sh': 165,
  'tests/dagents/task-step-text.test.sh': 10,
  'tests/dagents/task-step.test.sh': { start: 615, rereview: 335, group: 255, verdict: 400 },
  'tests/dagents/test-simplifier.test.sh': 10,
  'tests/dagents/test-volume-rules.acceptance.test.sh': 105,
  'tests/dagents/turn-end.test.sh': 450,
  'tests/dagents/typed-seats-and-drafting.acceptance.sh': 15,
  'tests/dagents/ui-hooks.test.sh': 90,
  'tests/dagents/ui-lint.test.sh': 10,
  'tests/dagents/ui-proof.test.sh': 150,
  'tests/dagents/ui-ux-skill.acceptance.test.sh': 205,
  'tests/dagents/ui-ux-skill.test.sh': 10,
  'tests/dagents/usage-marker.test.sh': 100,
  'tests/dagents/usage-report.test.sh': 10,
  'tests/dagents/wave.test.sh': 85,
  'tests/dagents/with-timeout.test.sh': 10,
  'tests/dagents/wording-pin-deletion.acceptance.test.sh': 10,
  'tests/dagents/working-directory.test.sh': 45,
  'tests/dagents/workspace.test.sh': 365,
  'tests/dagents/worktree-instructions.test.sh': 10,
  'tests/dagents/wrapper.test.sh': 45,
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
export const suiteSeconds = {
  'tests/dforge/workspace.test.sh': 1100,
  'tests/dagents/workspace.test.sh': 1100,
  'tests/dforge/feature-workspace-qa.acceptance.test.sh': 1500,
  'tests/dagents/feature-workspace-qa.acceptance.test.sh': 1500,
  'tests/dforge/efficiency-measurement.acceptance.test.sh': 1400,
  'tests/dagents/efficiency-measurement.acceptance.test.sh': 900,
  'tests/dforge/parallel-session-handoff-qa.acceptance.test.sh': 1500,
  'tests/dagents/parallel-session-handoff-qa.acceptance.test.sh': 1100,
  'tests/dforge/plan-lint.test.sh': 1200,
  'tests/dforge/speed-and-cost-followups.acceptance.test.sh': 1200,
  'tests/dforge/task-loop-steps.acceptance.test.sh': 1200,
  'tests/dforge/task-step-base.test.sh': 1200,
  'tests/dforge/task-step.test.sh': 900,
  'tests/dforge/next-step.test.sh': 1250,
  'tests/dforge/auto-run.test.sh': 1500,
  'tests/dforge/measured-proposals.acceptance.test.sh': 900,
  'tests/dforge/next-session-routing.acceptance.test.sh': 950,
  'tests/dagents/next-session-routing.acceptance.test.sh': 950,
  'tests/dforge/turn-end.test.sh': 1200,
  'tests/dagents/turn-end.test.sh': 1100,
  'tests/dforge/per-worktree-handoff.acceptance.test.sh': 1000,
  'tests/dagents/per-worktree-handoff.acceptance.test.sh': 1000,
  'tests/dagents/auto-run.test.sh': 1500,
  'tests/dagents/faster-plans.acceptance.test.sh': 1125,
  'tests/dagents/next-step.test.sh': 1000,
  'tests/dagents/plan-lint.test.sh': 1200,
  'tests/dagents/speed-and-cost-followups.acceptance.test.sh': 1200,
  'tests/dagents/plan-revise.test.sh': 900,
  'tests/dagents/task-loop-steps.acceptance.test.sh': 1350,
  'tests/dagents/task-step-base.test.sh': 1750,
  'tests/dagents/task-step.test.sh': 1100,
  'tests/dforge/budget-line.test.sh': 800,
  'tests/dforge/plugin-review-fixes.acceptance.test.sh': 800,
  'tests/dagents/auto-run-worktree-setting-qa.acceptance.test.sh': 900,
  'tests/dforge/auto-run-worktree-setting-qa.acceptance.test.sh': 1000,
  'tests/dforge/auto-run-cleanup-and-long-runs.acceptance.test.sh': 1600,
  'tests/dforge/finish-lock.test.sh': 900,
  'tests/dagents/finish-lock.test.sh': 800,
  'tests/dforge/auto-run-per-workspace.acceptance.test.sh': 2500,
  'tests/dagents/auto-run-per-workspace.acceptance.test.sh': 1900,
  'tests/dforge/auto-run-runs.test.sh': 950,
  'tests/dagents/auto-run-runs.test.sh': 800,
  'tests/dforge/context-size.test.sh': 800,
  'tests/dagents/finish-and-worktree-fixes.acceptance.test.sh': 800,
  'tests/dforge/api-decisions-keep-warm-hydrogen.acceptance.test.sh': 700,
  'tests/dforge/feature-workspace.acceptance.test.sh': 900,
  'tests/dagents/feature-workspace.acceptance.test.sh': 900,
  'tests/dforge/node-port-auto-run-budget.test.sh': 1000,
  'tests/dagents/node-port-auto-run.test.sh': 900,
  'tests/dforge/node-port-next-step-print.test.sh': 1350,
  'tests/dagents/node-port-next-step-print.test.sh': 1750,
  'tests/dforge/node-port-diff.test.sh': 900,
  'tests/dforge/node-port-processes.test.sh': 2125,
  'tests/dagents/node-port-processes.test.sh': 825,
  'tests/dforge/node-processes.test.sh': 2125,
  'tests/dagents/node-processes.test.sh': 2125,
};
// faster-plans takes about 20 minutes on a Windows runner, more than a shard
// can hold beside anything else, so it runs as three parts of its tests.
// task-step and plan-lint each run as three parts, one per section of the
// suite, whose limit applies to each. auto-run and next-step run as the parts
// their scripts declare, each the sections that share a fixture, and the
// feature-workspace QA suite as four groups of its statements: whole, each
// took 16 to 33 minutes on a Windows runner and no shard could end sooner.
// The node-port-diff suites run every Nth row of their tables as part K/N.
export const suiteParts = {
  'tests/dforge/faster-plans.acceptance.test.sh': [['a2', 'a3', 'a5'], ['a11', 'a12'], ['a17', 'a19', 'a20', 'a21', 'a22', 'a23']],
  'tests/dforge/task-step.test.sh': [['start'], ['rereview'], ['verdict']],
  'tests/dforge/plan-lint.test.sh': [['one'], ['two'], ['paths']],
  'tests/dforge/auto-run.test.sh': [['start'], ['budget'], ['resume']],
  'tests/dforge/next-step.test.sh': [['plan'], ['registers'], ['worktrees'], ['finish']],
  'tests/dforge/node-port-diff.test.sh': [['1/5'], ['2/5'], ['3/5'], ['4/5'], ['5/5']],
  'tests/dforge/feature-workspace-qa.acceptance.test.sh': [['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11'], ['A12', 'A13', 'A14', 'A15', 'A16', 'A17', 'A18'], ['A20', 'A21', 'A22', 'A23'], ['A25', 'A26', 'A28', 'A27', 'A29', 'A30', 'A31', 'A32', 'A33']],
  'tests/dforge/speed-and-cost-followups.acceptance.test.sh': [['A1', 'A2', 'A3', 'A4', 'A7', 'A8', 'A11'], ['A13', 'A14', 'A15']],
  'tests/dforge/api-decisions-keep-warm-hydrogen.acceptance.test.sh': [['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'], ['A8', 'A9', 'A10', 'A11', 'A12', 'A13', 'A14', 'A15', 'A16', 'A17', 'A18', 'A25', 'A27', 'A28', 'A31']],
  'tests/dagents/faster-plans.acceptance.test.sh': [['a2', 'a3', 'a4', 'a5', 'a6', 'a7'], ['a8', 'a9', 'a10', 'a11', 'a12', 'a13'], ['a17', 'a18', 'a19', 'a20', 'a21', 'a22', 'a23']],
  'tests/dagents/plan-lint.test.sh': [['one'], ['two']],
  'tests/dagents/auto-run.test.sh': [['start'], ['budget'], ['resume']],
  'tests/dagents/next-step.test.sh': [['plan'], ['registers'], ['worktrees'], ['finish']],
  'tests/dagents/node-port-diff.test.sh': [['1/2'], ['2/2']],
  'tests/dagents/feature-workspace-qa.acceptance.test.sh': [['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11'], ['A12', 'A13', 'A14', 'A15', 'A16', 'A17', 'A18'], ['A20', 'A21', 'A22', 'A23'], ['A25', 'A26', 'A28', 'A27', 'A29', 'A30', 'A31', 'A32', 'A33']],
  'tests/dagents/speed-and-cost-followups.acceptance.test.sh': [['A1', 'A2', 'A3', 'A4', 'A7', 'A8', 'A9', 'A10', 'A11', 'A12'], ['A13', 'A14', 'A15', 'A16', 'A20', 'A23']],
  'tests/dagents/task-step.test.sh': [['start'], ['rereview'], ['group'], ['verdict']],
};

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
// the jobs are weighed before a shard is taken from them.
export function jobSeconds(jobs, weights = windowsSeconds) {
  const name = job => suiteName(job[1]);
  const parts = new Map();
  for (const job of jobs) parts.set(name(job), (parts.get(name(job)) ?? 0) + 1);
  return new Map(jobs.map(job => [job, partWeight(weights[name(job)], suitePart(job[1]), parts.get(name(job)))]));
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
  for (const name of ['WORKFLOW_GUARD_CLAUDE_DIR', 'WORKFLOW_GUARD_MANAGED_DIR', 'WORKFLOW_GUARD_PROJECT_DIR']) {
    if (isolated[name] === undefined) isolated[name] = dir;
  }
  return isolated;
}

export function driftWarning(args, seconds, limit) {
  if (!(seconds > 0.75 * limit)) return undefined;
  return `::warning::${args.join(' ').slice(0, 120)} took ${Math.round(seconds)}s of its ${limit}s limit`;
}
