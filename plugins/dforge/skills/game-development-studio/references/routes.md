# From one workflow to the next, and upkeep

`WORKSPACE` is the folder SKILL.md describes. Use one workspace for all of a
game's work: packages, runs, baselines and the spend record live in it.

## From an asset to the game

1. dforge:game-asset-production makes or finds the file, inspects and validates
   it, and normalizes it only when the policy asks for that.
2. It builds and verifies a package with provenance and licence.
3. dforge:game-asset-vendoring takes the package id, dry-runs the admission,
   settles the blockers, admits it and verifies the copy.
4. With an adapter, capture before and after, and compare: the import by the
   engine is a step of its own that no package proves.

A job sent, a file downloaded, normalized, packaged and admitted are five
receipts. Report them apart, not as one success.

## From a wrong picture to a speed goal

1. dforge:game-visual-debugging captures a baseline and verifies it.
2. Set the changed regions beside telemetry and profiles, and form one bounded
   hypothesis. That two things moved together guides where to read; it is no
   proof of cause.
3. When the problem is a number, hand the sealed baseline and the exact metric to
   dforge:game-performance-optimization, for a goal with few paths and a fixed
   number of tries.

A picture stays part of a speed goal: compare it at every iteration.

## Baselines with a history

```text
game-dev tool call name_visual_baseline --request baseline.json --confirm --output-dir WORKSPACE --json
game-dev tool call compare_visual_matrix --request matrix.json --confirm --output-dir WORKSPACE --json
game-dev tool call visual_regression_dashboard --confirm --output-dir WORKSPACE --json
```

- `name_visual_baseline` (`name`, `scenario`, `runPath`) names a sealed run as a
  version of a baseline and replaces none before it.
- `compare_visual_matrix` compares several pairs at once and keeps the numbers;
  the dashboard is an HTML page over all of them.
- `decide_visual_regression` records whether a change was expected: the owner's
  decision, level 3. It changes neither the numbers nor the baseline. The
  reviewer's name on a decision is no proof of who decided.

## Upkeep of the workspace

Reading is free:

```text
game-dev tool call inspect_workspace_storage --output-dir WORKSPACE --json
game-dev tool call list_workspace_retention --output-dir WORKSPACE --json
game-dev tool call diagnose_durable_jobs --output-dir WORKSPACE --json
```

Copying files out is level 2: `export_workspace_files` copies a planned set into a
folder the owner chose and keeps the sources.

Everything that changes the records is level 3, and each call has its own plan
to show first:

- **Make room.** `plan_workspace_retention` (`action`, `paths`), then
  `execute_workspace_retention` moves the files into a quarantine, which frees
  no space and can be undone with `restore_workspace_retention`. Originals and
  files that something refers to are refused.
- **Delete.** `plan_workspace_purge` for one quarantine, then
  `purge_workspace_retention`. A purge cannot be undone. Everything else that
  writes to the workspace has to be stopped first, and a purge that broke off
  needs a new plan and a new word. A word for the quarantine is none for the
  purge. The receipt counts the bytes it unlinked; how much disk space came back
  is not known.
- These writes, and an export, also need `GAME_DEV_MCP_ALLOW_PROJECT_WRITE=1` in
  the environment of the call. Set it for that one call, after the owner's word
  (for an export, once the task calls for it), never for the session.
- **Locks and broken jobs.** `recover_storage_lock` and `recover_production_lock`
  free a lock whose process is gone; `recover_durable_job` closes a stale job;
  `quarantine_corrupt_job` sets a damaged record aside. None of them proves what
  the provider did, so none is a reason to send a paid request again.

Never try any of this out on the owner's files.

## A new version of the CLI

`plan_release_change` checks downloaded release files against their checksums and
plans the upgrade and the way back. It installs nothing; installing is the
owner's. These skills are written for 1.5.1, so after an upgrade compare
`game-dev --help` with what they say.
