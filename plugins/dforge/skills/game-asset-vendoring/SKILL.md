---
name: game-asset-vendoring
description: Use when a finished asset package has to go into a game project, or to find, verify or migrate packages in the game-dev catalog - checks hashes, licence and validation, dry-runs the copy, and records it in the project's vendor lock. Not for making or repairing an asset.
---

# Game asset vendoring

The package is the border: what goes into a game comes out of a verified
package. Never copy a loose download into the project; package it first
(dforge:game-asset-production).

Commands: [references/commands.md](references/commands.md).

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
  1. **No question** when the task calls for it: what reads or plans, every dry
     run, `catalog admit`, `catalog rebuild`, and a migration into the
     workspace.
  2. **The task or the approved plan has to call for it.** "Put it in the game"
     calls for `vendor admit --confirm`, for that package and that place. Run the
     dry run first and say in a line what will be written or started. It is no
     permission to install an adapter, change engine settings, import through
     the editor or run the game.
  3. **The owner's own word for that one call**, given here or by an approved line
     of the plan's `## Approvals` that has that call whole. An auto run defers what
     has neither ([deferred.md](../handoff/deferred.md)):
     - waiving the gate with `--allow-unknown-license` or `--allow-invalid`;
     - a licence (`--license`, or a package built again with one) that neither
       the owner nor the source of the asset gives;
     - deleting or repairing the workspace's records.

  A command that no level names and that `capabilities` does not call
  `readOnly` is level 3. Credentials are never asked for, read or set in a
  conversation.

## Workflow

1. Find the package in the catalog or by its path, and verify it.
2. Read its licence, provenance, category, version, source hash, and the policy
   and result of its validation.
3. Dry-run `vendor admit` with the project and the place. Show where it would
   go and every blocker.
4. An unknown licence or a failed validation is a blocker. Without a licence, ask
   the owner for the licence and stop, or in an auto run defer it as `only yours`;
   do not guess one, and do not offer the waiver as the easy way. A failed validation goes back to
   dforge:game-asset-production.
5. With no blocker and a task that calls for it, admit. Then verify the copy in
   the project and keep the lock, `.game-dev/vendor-lock.json`, with the
   project's files.

Never overwrite a different package, follow a link out of the project, pass
over a blocker in silence, or claim a layout the engine wants without having
seen it in the project.

## What is proved

That the copied bytes are the package's: not an import by the engine, a picture
on a GPU, behaviour in the game or a person's approval.
