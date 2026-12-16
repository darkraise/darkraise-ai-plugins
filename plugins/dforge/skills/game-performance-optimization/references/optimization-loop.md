# Measure, compare, and optimize toward a goal

`WORKSPACE` is the folder SKILL.md describes; a run is named by its id in it or
by a path. Take paths from the JSON a command returns.

## Measure

```text
game-dev capture list --output-dir WORKSPACE --json
game-dev capture verify RUN --output-dir WORKSPACE --json
game-dev performance summarize RUN --warmup-frames 30 --output-dir WORKSPACE --json
game-dev performance breakdown RUN --baseline BASELINE --output-dir WORKSPACE --json
game-dev performance compare BASELINE CANDIDATE --stat median --output-dir WORKSPACE --json
```

- Read the `summary` in the answer before the numbers.
- `--warmup-frames N` leaves the first N frames out of a summary. `compare` does
  not: for a fair comparison the scenario itself has to skip them.
- `performance breakdown` gives the own time of each pass, from the probe's
  spans or a Chrome or Perfetto trace in the run, and with a baseline the
  passes that grew. A run without spans has no breakdown.
- `--stat` is `min`, `max`, `mean`, `median`, `p95` or `p99`. Metric name and
  unit must be the same in both runs.
- `separability` says whether a difference is larger than the spread inside the
  runs: `separable`, `within-noise`, or `underpowered`, which is too few
  samples or values that came in already averaged. On `underpowered` report
  no winner: say how many samples there were, and capture more frames.
  `separable` is no significance test.

A run that has to be captured first: `game-dev scenario plan`, then
`scenario run`, as dforge:game-visual-debugging describes.

## A goal: numbers only

A goal keeps the target and counts the tries; you edit the code yourself.

```json
{
  "id": "frame-time",
  "metric": "render.frame_time",
  "statistic": "median",
  "unit": "ms",
  "direction": "lower",
  "target": 8,
  "maximumIterations": 3,
  "allowedPaths": ["src/renderer"]
}
```

`direction` is `lower` or `higher`. `allowedPaths` are existing folders of the
project, no symlinks, and not `.git`, `.game-dev`, dependencies, build output or
the project root. `"requireHardwareMeasurement": true` refuses runs whose
values no hardware timer measured.

```text
game-dev performance goal-create BASELINE --project PROJECT --request goal.json --output-dir WORKSPACE --json
game-dev performance goal-evaluate GOAL_PATH CANDIDATE --output-dir WORKSPACE --json
```

Both are dry runs until `--confirm` is added. A confirmed evaluation records
one candidate, once, and moves the goal to `active`, `met` or `exhausted`.

Accept an iteration only when:

- the functional and regression tests still pass;
- the candidate is sealed and comparable with the baseline, with the metric and
  unit in both;
- correctness and pictures are still within what the task accepts;
- the change stays inside the goal's paths.

## A session: the CLI holds the rules

For work that edits source, a session is stricter: it copies the source into a
checkout of its own, and each evaluation checks the patch against the allowed
paths, builds, tests, captures and compares pictures and metric.

```text
game-dev optimization plan BASELINE --project PROJECT --request spec.json --output-dir WORKSPACE --json
game-dev optimization start BASELINE --project PROJECT --request spec.json --session-root FOLDER --plan-hash HASH --output-dir WORKSPACE --confirm --json
game-dev optimization status SESSION --output-dir WORKSPACE --json
game-dev optimization evaluate SESSION --output-dir WORKSPACE --confirm --json
game-dev optimization recover SESSION --output-dir WORKSPACE --confirm --json
game-dev optimization stop SESSION --output-dir WORKSPACE --confirm --json
game-dev optimization export SESSION --output NEW_FOLDER --output-dir WORKSPACE --confirm --json
```

1. Read `docs/optimization-sessions.md` in the CLI's own package first
   (`@theisegoria/game-development-studio` in the `node_modules` beside the
   `game-dev` launcher): it has the fields of `spec.json`. The spec fixes the
   scenario and its parameters, the metric and target, the paths, the build and
   test commands as absolute paths with literal arguments, the limits for the
   picture, and the number of tries.
2. Read the plan, then pass its hash to `start`. `--session-root` is outside the
   project.
3. Edit only the checkout that `start` returns. Every `evaluate` uses up one
   try and needs `--allow-gpu` or `--allow-performance` again where the
   scenario does.
4. Look into a failed or interrupted try before the next; never just repeat a
   capture. `recover` frees the lock of a process that died and runs nothing.
5. `export` writes the best passing patch, its review and the comparison. Show
   it. Apply it to the project only when the task or the plan says so, after a
   fresh check that the source has not moved.

A session is a set of rules for the work, not a sandbox.
