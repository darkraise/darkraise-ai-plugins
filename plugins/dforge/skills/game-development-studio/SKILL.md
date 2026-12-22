---
name: game-development-studio
description: Use when work on a game (Unity, Godot, Unreal, a custom engine) touches its assets, its pictures or its frame time, and before planning such work - sends to the right game skill and carries the rules for the game-dev CLI, its workspace and what needs the owner's word. Not for websites, apps or servers.
---

# Game development studio

`game-dev` is a local CLI whose packages and sealed runs can be checked later. Four skills use it:

| The work | Skill |
|---|---|
| Make, inspect, repair or package an asset | dforge:game-asset-production |
| Put a package into a game, or look in the catalog | dforge:game-asset-vendoring |
| A picture that is wrong or has changed | dforge:game-visual-debugging |
| Frame time or another measured speed | dforge:game-performance-optimization |

Work that crosses between them, baselines with a history, and the upkeep
of the workspace: [references/routes.md](references/routes.md).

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
  1. **No question** when the task calls for it: what reads or plans, and what
     makes a new file in the workspace or at an output you name. So normalize
     (always with `--output`), package build, textures and collision parts,
     rendered reviews, a free `workflow step`, `catalog admit`,
     `catalog rebuild`, the CLI's sample and its runs.
  2. **The task or the approved plan has to call for it.** Naming the result is
     enough. What writes into the game project (`adapter install`,
     `probe install`, `vendor admit --confirm`, goals), what runs its code
     (`scenario run`, `session run`, `bisect run`, `optimization` from `start`
     to `stop`), `--allow-gpu` and `--allow-performance`, and a file written
     anywhere else (exports, a support report). Run the plan or dry run first
     and say in a line what will be written or started. Never as a side step
     nobody asked for.
  3. **The owner's own word for that one call**, given here or by an approved line
     of the plan's `## Approvals` that has that call whole. An auto run defers what
     has neither ([deferred.md](../handoff/deferred.md)):
     - what bills, by every route: `provider`, a `tool call` whose description
       begins SPENDS, `job resume`, a paid recipe step. The word names the
       spend ceiling;
     - a licence (`--license`) that neither the owner nor the source of the asset
       gives, and waiving the gate with `--allow-unknown-license` or
       `--allow-invalid`;
     - a person's judgement: `workflow review`, `decide_asset_review`,
       `approve_family_sample`, `decide_visual_regression`. You render and
       describe; they decide, under their name. No line approves that: an auto
       run defers it as `your check`;
     - the workspace's records: retention, purge, lock recovery, quarantine,
       `job cancel`, `reconcile_production_step`;
     - the user's settings: `tool configure`, `tool clear`, `skill install`.

  A command that no level names and that `capabilities` does not call
  `readOnly` is level 3. Credentials are never asked for, read or set in a
  conversation.

## Planning work on a game

- Write the acceptance lines as something the CLI can show: a verified
  package, a comparison of two sealed runs, a metric with its statistic, unit
  and target. Whether it looks or plays well is a demo for the owner.
- A game without an adapter cannot be captured: its adapter is the first phase, a
  baseline run the second, before anything changes.
- Name the workspace in the plan, and each step that needs a level 3 word as a line
  of its `## Approvals`: the whole command, a paid one with its ceiling. One with
  arguments only the build knows (a fingerprint) cannot have a line: plan it last,
  for an auto run defers it. A fact, such as an asset's licence, the owner can give
  with the approval.

## What is proved

Report what the receipt proves, no more. An inspection is not Blender,
a GPU, speed or a person's look; a decoded picture is no judgement.
