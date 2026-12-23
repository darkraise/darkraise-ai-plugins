---
name: game-visual-debugging
description: Use when a game's picture is wrong or has changed - a visual bug, a renderer regression, flicker or popping, two captures to compare - to capture the game with the game-dev CLI into sealed runs and find where, and since which commit, the picture differs. Not for web pages or apps.
---

# Game visual debugging

`game-dev` turns a capture command that the game owns into a sealed run: the
pictures, timings and logs of one start, with their hashes. Two runs can then
be compared. The game keeps its build, its renderer and its capture code; the
adapter, `.game-dev/adapter.json` in the project, only declares them.

Commands, the kinds of picture, and what a game without an adapter needs:
[references/capture-workflow.md](references/capture-workflow.md).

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
  1. **No question** when the task calls for it: what reads or plans, the CLI's
     sample and its runs, and a new file in the workspace or at an `--output`
     you name (heatmaps, a noise floor).
  2. **The task or the approved plan has to call for it.** "Find out why the
     picture changed" calls for a capture. This is `adapter install`,
     `probe install`, `scenario run`, `session run`, `bisect run`,
     `--allow-gpu` and `--allow-performance`. Run the plan or dry run first and
     say in a line what will be written or started. Never as a side step nobody
     asked for; a run made earlier is no permission for a later task.
  3. **The owner's own word for that one call**, given here or by an approved line
     of the plan's `## Approvals` that has that call whole. An auto run defers what
     has neither ([deferred.md](../handoff/deferred.md)):
     - deleting or repairing the workspace's records;
     - whether a change is expected or a regression (`decide_visual_regression`).
       You describe; they decide. No line approves that: an auto run defers it as
       `your check`.

  A command that no level names and that `capabilities` does not call
  `readOnly` is level 3. Credentials are never asked for, read or set in a
  conversation.

## Workflow

1. Inspect the project's adapter and list its scenarios. With none, see "A game
   without an adapter" in the reference.
2. Plan the smallest scenario that can show the defect. Where the adapter has
   a validation or preflight scenario on the CPU, run it before one that
   needs the GPU.
3. Read the plan's required authorizations. `--confirm` starts the project's
   code; GPU and hardware timing have a flag each.
4. Run it once, verify the sealed run, and keep all of it: output, capture
   manifest, telemetry, profiles, hashes.
5. Look at the color picture and at every other kind the run has. Object
   regions place a change that a score over the whole frame hides.
6. Compare a sealed baseline and a candidate from the same scenario. Set the
   changed regions beside telemetry and profiles, then read the code or
   resource they point at.
7. State your hypotheses and the next capture that tells them apart. A number
   that moved is not yet a diagnosis. Fix the cause with dforge:debugging.

A few aimed shots narrow a bug faster than a large gallery. Once it is found,
keep the smallest deterministic capture that shows it as the game's regression
check.

A picture that the owner asks to see stands in the message itself, not as a path
alone: `![<what it shows>](<its absolute path, / not \>)`, between `<` and `>` when it
holds a space, and under it the path and what it shows in words (dforge:ui, "What the
owner asks to see").

## What a run proves

That the process ended as recorded, the manifest is valid, the pictures were
decoded, and no byte changed since. GPU completion and hardware timings are
what the adapter reported, unless native evidence comes with them. Heatmaps
and object deltas are measurements by a machine: not human visual review,
artistic intent or proof of cause. Say so in the answer.
