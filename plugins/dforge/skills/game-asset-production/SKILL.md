---
name: game-asset-production
description: Use when a game needs an asset made, checked or prepared - a 3D model (GLB), texture, PBR set, reference picture, sound effect, collision parts - to generate, inspect, normalize, validate and package it with the game-dev CLI, Blender, Tripo or Leonardo. Not for putting a finished package into a game project.
---

# Game asset production

- [references/commands.md](references/commands.md): providers and jobs,
  inspect, normalize, package.
- [references/prepare.md](references/prepare.md): texture compression,
  collision parts, reviews, recipes, families, guided workflows.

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
  1. **No question** when the task calls for it: what reads or plans, and a new
     file in the workspace or at an output you name. So normalize (always with
     `--output`: without it the file lands beside the source), package build,
     textures, collision parts, rendered reviews, a free `workflow step`.
  2. **The task or the approved plan has to call for it.** A file written
     anywhere else, such as a support report. Run the plan or dry run first and
     say in a line what will be written or started. Never as a side step.
  3. **The owner's own word for that one call**, given here or by an approved line
     of the plan's `## Approvals` that has that call whole. An auto run defers what
     has neither ([deferred.md](../handoff/deferred.md)):
     - what bills, by every route: `provider`, a `tool call` whose description
       begins SPENDS, `job resume`, a paid recipe step. The word names the
       spend ceiling;
     - a licence (`--license`, or `license` in a request) that neither the
       owner nor the source of the asset gives;
     - a person's judgement: `workflow review`, `decide_asset_review`,
       `approve_family_sample`. You render and describe; they decide, under
       their name. No line approves that: an auto run defers it as `your check`;
     - the workspace's records: `job cancel`, `workflow recover`,
       `reconcile_production_step`, quarantine;
     - the user's settings: `tool configure`, `tool clear`.

  A command that no level names and that `capabilities` does not call
  `readOnly` is level 3. Credentials are never asked for, read or set in a
  conversation.

## Workflow

1. Run `doctor`. Look in the catalog and at the files first: it may exist.
2. Settle the asset: use in the engine, size, triangle and texture budgets,
   licence, a stable name. Without a known licence build the package with none.
3. A paid job: write the request file first, keep the exact prompt and negative
   prompt, and ask for the word and the ceiling.
4. Follow the job to its end; note id and receipt.
5. Download to a new folder, inspect the file and validate it against the game's
   policy. Trust no extension, provider status or receipt of Blender in place
   of the file.
6. Normalize only for a fault or an export need that the inspection found.
   Never change the source in place. Inspect and validate the output again.
7. What is used again or goes into a game becomes a package with its provenance,
   verified before you call it ready; dforge:game-asset-vendoring puts it there.

A picture from the host's image tool can be a concept or a texture, when the task
asks; keep its prompt and provenance. One the owner asks to see stands in the
message: `![<what it shows>](<its absolute path, / not \>)`, the path under it.

## Stop

Stop and report, or in an auto run defer the step, when one is missing: a
credential, the provider, Blender, a source file, or the owner's word for a spend. Do not ask for the
credential, buy credits, accept a licence, weaken the validation or
switch to another provider unasked.

## What is proved

These are separate claims, each with a receipt or a check of your own: accepted by
the provider, downloaded, inspected, normalized, validated, packaged, imported by
the engine, looked at by a person. A model is not ready for the game until the
policy passes.
