---
name: using-dforge
description: Use when starting, building, accepting, closing or merging any piece of work in a project that uses dforge, and before asking how an approved plan is built - routes it through the four steps (plan, UI mockup, build, verify) and carries the rules for the build.
---

# Using dforge

## The four steps

| Step | When | Skill |
|---|---|---|
| First, talk it through | what to build is not settled yet | dforge:brainstorming |
| Plan | anything that is more than a small, obvious change | dforge:planning |
| UI mockup | the work has a user interface | dforge:ui |
| Build | the plan is approved | dforge:planning §5 asks how, then the rules below |
| Verify | every phase is built | dforge:verifying |

Also: dforge:debugging for a bug, a failing test or a surprise;
dforge:game-development-studio for work on a game that touches its assets,
pictures or frame time; dforge:handoff to end a session before the work is done,
to start from a note, or to take up a phase left half built.

Before you plan or talk an idea through, look for its design: a
`docs/dforge/work/*/design.md` with a `**Status:**` of not or partly planned.

A small, obvious change (no open decision, no risk) needs no plan: build it under
the rules, run the project's tests, and set its design's status if it has one
(dforge:brainstorming).

## Rules for the build

- **Build a plan where it lives.** Its `**Branch:**` line says where. When it
  names this branch, build. Else, before the first change, take
  [work-folder.md](work-folder.md), "Before you build".
- **Read a big file in the parts you need**, and not again what is already in the
  conversation.
- **Mark the phase you start**, before you read for it: end its heading with
  `(building from <sha7>)`, the commit its work starts from. The mark is not
  committed by itself. Uncommitted changes at that moment are the owner's:
  log them as `Owner's files: <paths>`.
- **Phases in parallel.** On Claude Code a group `in parallel` is built in
  order, phase by phase, and the plan's Log says so; elsewhere as
  [parallel.md](parallel.md) says.
- **Test first where a test is cheap.** See it fail for the reason you expect,
  then make it pass.
- **The general behaviour.** Never hard-code a value or branch on a test's input.
- **The simplest code that passes.** No speculative abstraction.
- **Only what the phase needs.** Report, not fix, adjacent problems.
- **The project's rules:** its `CLAUDE.md`, `AGENTS.md` and what the plan names.
- **Short checks, each once.** Each phase ends with the plan's check. It takes at
  most about a minute and runs only what the change can reach. A longer one belongs
  to the plan's Gates, which Verify runs once. The next phase starts once the check
  has passed and the phase is committed. A passed check is not run again until
  something it covers changes. After a fix, run the failing test first, then the
  check once.
- **Delete, overwrite for good, pay or send out only what is approved.** A line of
  the plan's `## Approvals` that ends in `approved` allows exactly that step, once
  unless it says how often. For any other ask the owner; in an auto run defer it
  (dforge:handoff's deferred.md).
- **Nobody waits for a long command.** One that can pass a minute (a gate, an
  install, a CI run) starts in the background, and you go on with work that does not
  touch the files it reads. Give it a description of a few words: the cockpit shows
  that. Never poll or sleep: the host wakes you when it ends. Where not, and in a
  subagent, which nothing wakes, run it in the foreground with a time limit. And in
  every session, not only in a build, a command in the background has an end. One
  that can hang carries a limit of 45 minutes itself: `timeout 45m gh run watch …`,
  in PowerShell a job and `Wait-Job -Timeout 2700`, and on macOS, which has perl and
  no `timeout`, [work-folder.md](work-folder.md)'s `perl` line. When it runs out,
  look, and start it again twice at most, then tell the owner what hangs. A long job
  that a limit would throw away gets none, and neither does a server. The reason: on
  Claude Code an hour's silence costs the session its prompt cache.
- **Decide what the plan left open.** Each decision is a line of the plan's
  `## Log`, with its reason. A change to an asked item, an acceptance line or
  a design decision is the owner's: stop and ask (in an auto run, as
  dforge:handoff's auto-run.md says).
- **`Try it` phases** stop as [try-it.md](try-it.md) says.
- **Commit each phase**, and in the same commit put `(done)` in place of the
  mark on the phase's heading, or `(deferred <n>)` when a step is left to an item.
- **Hand off instead of filling the context.** At the end of a phase, when the
  plan's sessions break there or the context is past the handoff budget: half
  the window unless the cockpit's note names another, run dforge:handoff and
  stop — none in a Codex auto run (dforge:handoff's codex-run.md). Inside a phase
  only when the cockpit says that the context is far past it. Never lean on
  compaction.

## Closing a plan

When the owner accepts the report or gives the plan up, write
`**Closed:** <date> — <why>` under `**Approved:**` in the plan and delete its
handoff note if there is one. Only the owner closes a plan. One whose report is
clean is closed without the line; with a `**From:**` line and a merge or a pull
request in `**Lands by:**`, once it has its `**Landed:**` line. To land its branch,
read dforge:planning's worktree.md and take the steps of "Close it" yourself: a
bare `git merge` and `git worktree remove` lose the plan's ignored files. A
worktree's plan is closed by a session in the main checkout, told `Close <the
plan's absolute path in the worktree>: <landing>.` One in the worktree never moves
or merges: the owner presses Merge, Pull request or Leave.

## Questions

Ask the owner only what is theirs, all at once, each with your recommendation
first. Decide and note the rest.
