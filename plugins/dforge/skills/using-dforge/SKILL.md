---
name: using-dforge
description: Use when starting, building, accepting, closing or merging any piece of work in a project that uses dforge, when asked what is left, and before asking how an approved plan is built - the four steps (plan, UI mockup, build, verify) and the rules for the build.
---

# Using dforge

## The four steps

| Step | When | Skill |
|---|---|---|
| First, talk it through | what to build is not settled yet | dforge:brainstorming |
| Plan | anything more than a small, obvious change | dforge:planning |
| UI mockup | the work has a user interface | dforge:ui |
| Build | the plan is approved | dforge:planning §5 asks how, then the rules below |
| Verify | every phase is built | dforge:verifying |

Also: dforge:debugging for a bug, dforge:game-development-studio for work on a game.

What is left: each `docs/dforge/work/*/design.md` whose `**Status:**` is not or partly
planned or `done but for` an ask, each plan there with no `verify.md`, and each
`deferred.md`. Look in the folder itself: a search from the root skips what Git ignores.

A small, obvious change (no open decision, no risk) needs no plan: build it under
the rules, run the project's tests, say the command and its result with the word
done, and set its design's status if it has one ([contract.md](contract.md)). One that
turns out bigger stops and gets a plan.

## Rules for the build

- **Build a plan where it lives.** Its `**Branch:**` line says where. When it
  names this branch, build. Else, before the first change, take
  [work-folder.md](work-folder.md), "Before you build" and "Start a build".
- **Read a big file in the parts you need**, and not again what is already in the
  conversation.
- **Mark the phase you start**, before you read for it: end its heading with
  `(building from <sha7>)`, the commit its work starts from. The mark is not
  committed by itself. Uncommitted changes at that moment are the owner's: log them
  as `Owner's files: <paths>`, ask before a phase changes one, and never stash, reset
  or clean them away.
- **Phases in parallel** are built in order on Claude Code, and the plan's Log says
  so; elsewhere as [parallel.md](parallel.md) says.
- **Test first where a test is cheap.** See it fail for the reason you expect, then
  make it pass. One for each way the work can break: look first for one to extend.
- **What a test or a script starts ends by itself:** a fixed number of programs, each
  with an end inside it, for its starter may hang. One without took a machine down.
- **The simplest code that passes, for every input.** No speculative abstraction, no
  value or branch made for a test.
- **Only what the phase needs.** Log adjacent problems (`Noticed: …`), fix none.
- **The project's rules:** its `CLAUDE.md`, `AGENTS.md` and what the plan names.
- **Short checks, each once.** The check that ends a phase takes at most about a
  minute and runs only what the change can reach. A longer one belongs to the plan's
  Gates, which Verify runs once. Both pass by their own exit code, read before the
  phase is marked: `| tail` hides it without `set -o pipefail`, and one that was cut
  off has not passed. The next phase starts once the check has passed, but for what
  was red before, and the phase is committed. A passed check is not run again until
  something it covers changes. After a fix, run the failing test first, then the
  check once.
- **Delete, overwrite for good, pay or send out only what is approved.** A line of
  the plan's `## Approvals` that ends in `approved` allows exactly that step, once
  unless it says how often. For any other ask the owner; in an auto run defer it.
- **Nobody waits for a long command.** One that can pass a minute (a gate, an
  install, a CI run) starts in the background, and you go on with work that does not
  touch the files it reads. Never poll or sleep: the host wakes you when it ends.
  Where not, and in a subagent, which nothing wakes, run it in the foreground with a
  time limit. In every session one in the background has an end: what can hang carries
  a limit itself, `timeout -k 10 45m gh run watch …` ([commands.md](commands.md):
  PowerShell, macOS, what gets none, what waits its turn, what to do when it runs out).
- **Decide what the plan left open**, and ask the owner only what is theirs, all at
  once, each with your recommendation first. A decision is a line of the plan's
  `## Log`, with its reason, and so is each rule the owner gives meanwhile, in their
  words. A change to an asked item, an acceptance line or a design decision is
  theirs: stop and ask (in an auto run, as dforge:handoff's auto-run.md says).
- **`Try it` phases** stop as [try-it.md](try-it.md) says.
- **Commit each phase**, and in the same commit put `(done)` in place of the
  mark on the phase's heading, or `(deferred <n>)` for a step left to an item. Its
  files alone, by name: `git add -- <files> && git commit -- <files>`. The subject has
  72 characters at most, the body the why in 3 lines.
- **Hand off instead of filling the context.** At the end of a phase, when the
  plan's sessions break there or the context is past the handoff budget: half
  the window unless the cockpit's note names another, run dforge:handoff and
  stop — none in a Codex auto run. Inside a phase only when the cockpit says that
  the context is far past it.

## Closing a plan

When the owner accepts the report or gives the plan up, write
`**Closed:** <date> — <why>` under `**Approved:**` in the plan and delete its
handoff note if there is one. Only the owner closes a plan. One whose report is
clean is closed without the line; with a `**From:**` line and a merge or a pull
request in `**Lands by:**`, once it has its `**Landed:**` line. To land its branch,
read dforge:planning's worktree.md and take the steps of "Close it" yourself: a
bare `git merge` and `git worktree remove` lose the plan's ignored files. In a
worktree never move or merge: the owner presses Merge, Pull request or Leave.
