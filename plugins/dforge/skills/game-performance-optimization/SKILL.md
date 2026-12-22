---
name: game-performance-optimization
description: Use when a game's frame time, load or other measured speed is in question - is this build slower than the baseline, which pass grew, make it reach a target - to summarize and compare sealed game-dev runs and to optimize toward one bounded goal. Not for web servers or APIs, and not for a wrong picture with no metric.
---

# Game performance optimization

A sealed `game-dev` run is the unit of measurement. Begin once a scenario that
can be repeated reports the metric with a fixed unit; until then the capture is
the first piece of work (dforge:game-visual-debugging).

Commands, the goal file and the sessions that edit code:
[references/optimization-loop.md](references/optimization-loop.md).

## Rules that hold everywhere

- **The project's own rules win** over this text.
- **The CLI.** Where `game-dev --version` does not answer, say which part of
  the work is blocked, link the
  [install guide](https://github.com/theisegoria/game-development-studio/blob/main/docs/install.md)
  and do not install it yourself, nor use a remote service in its place unasked.
  This text is written for 1.5.1.
  `game-dev capabilities --output-dir WORKSPACE --json` names the arguments of
  each operation, not the fields inside them; `WORKSPACE` is the folder of the
  next rule.
- **The workspace.** Pass `--output-dir` with every command: without it even a
  reading one makes `assets/generated` in the current folder. Use the workspace
  the project has, the folder that holds `.jobs`, `.game-dev/runs` or
  `.game-dev/packages`. A new one goes outside the engine's asset folder and
  ignored by git. In a dforge worktree use the main checkout's: an ignored
  folder goes when the worktree closes.
- **What needs a word:**
  1. **No question** when the task calls for it: what reads or plans, so every
     summary, breakdown, comparison and dry run.
  2. **The task or the approved plan has to call for it.** "Make this scene
     reach 8 ms" calls for captures and a goal. This is `scenario run`,
     `goal-create` and `goal-evaluate` with `--confirm`, `optimization` from
     `start` to `stop` and its `export`, `--allow-gpu` and
     `--allow-performance`. Run the plan or dry run first and say in a line what
     will be written or started. Never as a side step nobody asked for.
  3. **The owner's own word for that one call**, given here or by an approved line
     of the plan's `## Approvals` that has that call whole. An auto run defers what
     has neither ([deferred.md](../handoff/deferred.md)):
     a wider path list, another target or more iterations than the goal has,
     and deleting or repairing the workspace's records.

  A command that no level names and that `capabilities` does not call
  `readOnly` is level 3. Credentials are never asked for, read or set in a
  conversation.

## Workflow

1. Verify the baseline run, summarize it, and choose one metric, statistic,
   unit, direction and target. When the metric only stands in for what the
   owner wants, say why it does.
2. Check that the runs are comparable: scene, seed, workload, build mode,
   renderer path, hardware, power state and instrumentation. Hardware timings
   need `--allow-performance`; arithmetic on values the run did not admit as
   hardware evidence proves nothing about the hardware.
3. Dry-run a goal with a narrow list of source paths and a fixed number of
   iterations. Leave out `.git`, dependencies, build output, runs and whole
   project roots.
4. Make one bounded change, run the tests that cover it, capture one
   candidate, verify it and evaluate it once.
5. Compare the target metric, then correctness, pictures, errors and the other
   metrics. A better number does not say which change made it better.
6. Stop when the target is met, the iteration budget is used up, the
   measurement is no longer comparable, correctness regresses, or going on
   needs more authority.

Never count a candidate run twice, widen the allowed paths, change the target
in the middle of a goal or turn a bounded goal into an open loop.

## What the numbers prove

Exact arithmetic on what the sealed run holds. It does not prove timer quality,
GPU synchronization, comparable hardware, statistical significance or cause.
Say apart what the adapter claims and what the run admitted as evidence, and
say when there are too few samples to judge.
