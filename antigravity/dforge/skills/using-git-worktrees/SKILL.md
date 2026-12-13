---
name: using-git-worktrees
description: Use when starting feature work that needs isolation from current workspace or before executing implementation plans - ensures an isolated workspace exists via native tools or git worktree fallback
---

**Native entry:** First follow the host's startup ([Codex](../../reference/codex-startup.md), [Antigravity](../../reference/antigravity-startup.md)), reusing its recorded choices.


# Using Git Worktrees

## Overview

Ensure work happens in an isolated workspace. Prefer your platform's native worktree tools. Fall back to manual git worktrees only when no native tool is available.

**Core principle:** Detect existing isolation first. Then use native tools. Then fall back to git. Never fight the harness.

**Announce at start:** "I'm using the using-git-worktrees skill to set up an isolated workspace."

## Step 0: Detect Existing Isolation

**Before creating anything, check if you are already in an isolated workspace.**

**In a feature workspace or lane** (`bash <plugin-root>/scripts/workspace status` exits 0): create no worktree and ask no worktree question, whatever the `worktree` setting, a plan line or a handoff note says; the workspace is the isolation, and an auto run there is `in-place`.
In the workspace, a plan gets its own branch with `bash <plugin-root>/scripts/plan-worktree cut plan/<plan slug> --plan PLAN_FILE` (`auto/<plan slug>` in an auto run, through the auto-run bullets below), the slug being the plan filename without `.md` and its `YYYY-MM-DD-` prefix; in a lane, work on the lane's branch; cut nothing. Then go to Step 2.

**A plan of a workspace's programme, met elsewhere:** when `bash <plugin-root>/scripts/workspace find --plan PLAN_FILE` exits 0 outside that workspace and its lanes, stop and name the workspace it prints: the plan runs there (`task-brief --open`, `handoff claim` and `auto-run start` refuse here). In an auto run, run `scripts/auto-run stop --reason "PLAN_FILE belongs to the feature workspace <top>"` and end as auto-run.md §Stopping says.

Otherwise:

```bash
bash <plugin-root>/scripts/plan-worktree check
```

**Exit 4** (`linked worktree <path> on <branch>`, or `on detached <sha7>`): you are already in a linked worktree. Skip to Step 2 (Project Setup). Do NOT create another worktree: inside a linked worktree no plan line, handoff note or project rule creates another, and a rule that gives each project its own worktree is met by the one the session is in. A run that needs its own branch here runs `bash <plugin-root>/scripts/plan-worktree cut <branch> --plan PLAN_FILE` (no `--plan` for work without a plan) when the worktree is on the base or detached, so finishing returns the worktree to where it was; a worktree that already has a record (`plan-worktree owned` exits 0) uses `git switch -c <branch>`. On another branch, work on that branch, with no record.

Report with branch state:
- On a branch: "Already in isolated workspace at `<path>` on branch `<name>`."
- Detached HEAD: "Already in isolated workspace at `<path>` (detached HEAD, externally managed). Branch creation needed at finish time."

**Exit 0:** you are in a normal repo checkout (a submodule counts as one).

**In an auto run** (`scripts/auto-run status` exits 0, [auto-run.md](../../reference/auto-run.md)), read the auto-run state (`scripts/auto-run status`), not the `worktree` setting, and do it before the linked-worktree check above, in any checkout: the run's `isolation` was settled when it started, and it never commits to its base branch.

- When the status names `branch <name>`, switch to that branch if HEAD is elsewhere (`git switch <name>`), then go to Step 2.
- With no branch recorded, when HEAD is the run's base (the status's `base`) or detached, and the run is `isolation in-place` or this is a linked worktree under either isolation: run `git switch -c auto/<plan slug>`, the slug being the plan filename without `.md` and its `YYYY-MM-DD-` prefix, suffixed `-2`, `-3`, … until `git show-ref --verify --quiet refs/heads/<name>` fails. In a linked worktree with no record, that call is `bash <plugin-root>/scripts/plan-worktree cut <name> --plan PLAN_FILE`, and each rollback below that runs `git checkout -` and `git branch -d <name>` runs `bash <plugin-root>/scripts/plan-worktree close . --branch <name> --base <the status's base> --discard` in their place, which also drops the record. Unstaged and untracked changes come along. Then run `scripts/auto-run setup-branch <name>`, which records the branch and every uncommitted path as carried: the run never commits those. When it refuses with `staged changes in this checkout: <paths>`, run `git checkout -` and `git branch -d <name>`, so HEAD is back where it was, then `scripts/auto-run stop --reason "staged changes in this checkout: <paths>"` and end as auto-run.md §Stopping says. Exit 4 `the run's branch is already recorded: <b>`: go to the first bullet (switch to `<b>`), then run `git branch -d <name>`. Exit 4 `<name> is the run's base branch`: run `git checkout -` and `git branch -d <name>`, then `scripts/auto-run stop --reason "<the refusal text>"` and end as auto-run.md §Stopping says. Exit 4 `HEAD is not on <name>` means the switch did not happen, so HEAD has not moved: run `scripts/auto-run stop --reason "<the refusal text>"` alone and end as auto-run.md §Stopping says. Exit 7: run it again with the `cd '<path>' && …` prefix it printed (exit 7 never stops the run). Then go to Step 2.
- With no branch recorded and HEAD on a branch other than the run's base: under `isolation worktree` in a linked worktree, that branch is the run's own (Step 1 created it, and the run's branch guard accepts it), so go to Step 2. Otherwise run `scripts/auto-run stop --reason "HEAD is on <branch>, not the run's base, and the run has no branch"` and end as auto-run.md §Stopping says.
- Under `isolation worktree` in the primary checkout, create the worktree without asking (Step 1).

Outside an auto run:

On a native host (Codex or Antigravity), the host's session script `show` ([native-host.md](../../reference/native-host.md#host-scripts) §Host scripts) also supplies this conversation’s recorded `choices.worktree`; `separate` means create, `current` means work in place.

Has the user already indicated their worktree preference in your instructions? If not, the `worktree` setting decides (read it from the session-start line `dforge settings in force (…)`, or run `scripts/dforge-config workflow` when no such line is in context): `worktree=always` creates the worktree without asking, `worktree=never` works in place and skips to Step 2, and `ask`, the default and the value when the line does not name the key, asks for consent before creating a worktree:

On a native host ask with its name ("Codex" or "Antigravity"): "Should <host> set up an isolated worktree? It protects your current branch from changes." On Claude Code:

> "Should Claude set up an isolated worktree? It protects your current branch from changes."

Honor any existing declared preference without asking. If the user declines consent, work in place and skip to Step 2.

## Step 1: Create Isolated Workspace

**You have two mechanisms. Try them in this order.** A declared worktree directory outside `.claude/worktrees/`, or a base the native tool would not start from, takes Step 1b although a native tool exists; once git has created the worktree, enter it with that tool's `path`, so the session's folder is the worktree.

**Right after a worktree is created**, by the native tool or by git, run `bash <plugin-root>/scripts/plan-worktree mark --plan PLAN_FILE` inside it (`mark` alone for work without a plan): finishing removes only a worktree with that record.

### 1a. Native Worktree Tools (preferred)

The user has asked for an isolated workspace (Step 0 consent). Do you already have a way to create a worktree? It might be a tool with a name like `EnterWorktree`, `WorktreeCreate`, a `/worktree` command, or a `--worktree` flag. If you do, use it, run `mark` as above, and skip to Step 2.

Native tools handle directory placement, branch creation, and cleanup automatically. Using `git worktree add` when you have a native tool creates phantom state your harness can't see or manage.

For a worktree run started in the primary (an auto run under `isolation worktree`), create it under the finish lock: `bash <plugin-root>/scripts/finish-lock take --wait 540` in a Bash call whose `timeout` is 600000, then the native tool, then `bash <plugin-root>/scripts/finish-lock release`, whether the tool succeeded or not. The wait and its bound are the commit's in [git-worktree-fallback.md](references/git-worktree-fallback.md): on exit 4 repeat the take until `DFORGE_FINISH_WAIT` seconds (default 3600) have passed since the first, then stop the run with `--reason "the primary is on <branch>, held by <holder>"`.

Only proceed to Step 1b if you have no native worktree tool available.

### 1b. Git Worktree Fallback

Read [git-worktree-fallback.md](references/git-worktree-fallback.md) when you have no native worktree tool.

## Step 2: Project Setup

A plan's `**Worktree setup:**` command, or the setup the repository's README,
`CLAUDE.md` or `AGENTS.md` names, wins over detection. A `**Worktree setup:**`
command that runs `git worktree add` is not run: report it as a failed setup
naming the line. Otherwise detect from
the lockfile, which names the tool the project actually uses; a manifest alone
does not:

- Node: `packageManager` in `package.json` (such as `pnpm@9.12.0`) names the
  tool and its version, and wins over the lockfile. Use the declared npm,
  pnpm, Yarn or Bun at that version, and never create a second lockfile. A
  pinned pnpm or Yarn is supplied by Corepack, so run `corepack enable` first
  (`npm install -g corepack` when the Node install lacks it).

```bash
# Node.js
pm=$(sed -n 's/.*"packageManager"[[:space:]]*:[[:space:]]*"\([a-z]*\)@.*/\1/p' package.json 2>/dev/null)
ver=$(sed -n 's/.*"packageManager"[[:space:]]*:[[:space:]]*"[a-z]*@\([^+"]*\).*/\1/p' package.json 2>/dev/null)
if [ -n "$pm" ]; then
  case "$pm" in
    pnpm|yarn) corepack enable; "$pm" install ;;
    *) if [ "$("$pm" --version 2>/dev/null)" = "$ver" ]; then "$pm" install
       elif command -v npx >/dev/null 2>&1; then npx --yes "$pm@$ver" install
       else echo "no npx to run $pm@$ver; using the installed $pm" >&2; "$pm" install; fi ;;
  esac
elif [ -f pnpm-lock.yaml ]; then pnpm install
elif [ -f yarn.lock ]; then yarn install
elif [ -f bun.lock ] || [ -f bun.lockb ]; then bun install
elif [ -f package.json ]; then npm install; fi

# Rust
if [ -f Cargo.toml ]; then cargo build; fi

# Python
if [ -f poetry.lock ]; then poetry install
elif [ -f uv.lock ]; then uv sync
elif [ -f requirements.txt ]; then pip install -r requirements.txt; fi

# Go
if [ -f go.mod ]; then go mod download; fi
```

A `pyproject.toml` with none of those files names no tool: read its
`[build-system]` and the README rather than guessing.

## Step 3: Verify Clean Baseline

Run the project's test command (`npm test`, `cargo test`, `pytest`,
`go test ./...`) in the heavy-run slot, so it waits its turn with other
checkouts' full suites and can reuse a clean pass the primary checkout
recorded at the same tree:

```bash
bash <plugin-root>/scripts/suite-run --tier heavy --from <primary checkout> -- bash -c '<command>'
```

Start it in the background, in a Bash call whose `timeout` is
(`heavyRunWait` + 3600 + 120) × 1000 ms (`scripts/dforge-config get heavyRunWait`).

**If it exits 75, 124 or 130, or 2 with a `suite-run:` line on stderr,** the
baseline did not run (75: no heavy-run slot came free within `heavyRunWait`;
124: timed out; 130: interrupted; 2: no GNU `timeout` on PATH, or not a
checkout). These are not red tests: report `baseline not run — <reason>` and
continue. In an auto run, run `scripts/auto-run ruling add "Setup: baseline not run — <reason>"`.

**If tests fail:** Report failures, ask whether to proceed or investigate. In an auto run, ask nothing: run `scripts/auto-run ruling add "Setup: baseline tests red — <failing summary>"` and continue; the final review and finishing's first step run the suite again.

**If tests pass:** Report ready.

### Report

```
Worktree ready at <full-path>
Baseline: <suite-run's summary line, e.g. "suite: pass (exit 0)"> | baseline not run — <reason>
Ready to implement <feature-name>
```

To run more than one plan of a programme at once, see
[workspaces.md](../../reference/workspaces.md) (feature workspaces and lanes).

### Work without a plan

When no plan drives this work (it goes straight from the chat to
dforge:finishing-a-development-branch), ask the finish preference now,
before the first change: what finishing should do once the work is done. See
[finish-preference.md](../../reference/finish-preference.md).
A plan's execution skill asks it itself.
