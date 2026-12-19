---
name: using-dforge
description: Use when starting, building, accepting, closing or merging any piece of work in a project that uses dforge, and before asking how an approved plan is built - routes it through the four steps (plan, UI mockup, build, verify) and carries the rules for the build.
---

# Using dforge

dforge puts the effort where it pays: a good plan going in, a verified result
coming out. The build between them is yours, under a short set of rules.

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
pictures or frame time; dforge:handoff when a session ends before the work is done, when one starts
from a handoff note, and when one takes up a phase that another left half
built.

Before you plan or talk an idea through, look for its design: the `**Status:**`
lines of `docs/dforge/work/*/design.md`, not or partly planned.

A small, obvious change (a couple of files, no open decision, no risk) needs no
plan: build it under the rules, then run the project's tests and check the
result yourself. If it had a design, set its status (dforge:brainstorming).

## Rules for the build

Nothing checks these while you build; the Verify step does.

- **Build a plan where it lives.** Before the first change take
  [work-folder.md](work-folder.md), "Before you build": the plan's `**Branch:**`
  line says where it is built, and a checkout takes one build at a time.
- **Mark the phase you start.** End its heading in the plan with
  `(building from <sha7>)`, the commit its work starts from. The mark is not
  committed by itself. Uncommitted changes in the checkout at that moment are
  the owner's: name them in the plan's Log as `Owner's files: <paths>`.
- **Phases in parallel.** On Claude Code a group `in parallel` is built in
  order, phase by phase, and the plan's Log says so; elsewhere as
  [parallel.md](parallel.md) says: an agent a phase, each in its own worktree,
  merged here. Read it before the first one.
- **Test first where a test is cheap.** Write it, see it fail for the reason you
  expect, then make it pass.
- **The general behaviour.** Never hard-code a value or branch on a test's input
  to pass it.
- **The simplest code that passes.** No speculative abstraction.
- **Only what the phase needs.** Report adjacent problems; do not fix them.
- **The project's rules.** Follow its `CLAUDE.md`, `AGENTS.md` and the docs the
  plan names.
- **Short checks, each once.** Each phase ends with the check the plan gives
  it: a build, a targeted test, a screenshot of the screen it changed. It takes
  at most about a minute and runs only what the change can reach. A longer one
  belongs to the plan's Gates, which Verify runs once. The next phase starts
  once the check has passed and the phase is committed. A check that passed is
  not run again until something it covers changes. After a fix, run the failing
  test first, then the check once.
- **Nobody waits for a long command.** One that can pass a minute (a gate, an
  install, a CI run) starts in the background, and you go on with work that
  does not touch the files it reads. Never poll or sleep: the host wakes you
  when it ends. Where the host does not, and in a subagent, which nothing
  wakes, run it in the foreground with a time limit. And in every session, not
  only in a build, a command in the background has an end. One that can hang (a
  CI watch, a deploy, anything that waits for something else) carries a limit of
  45 minutes in the command itself, since the tool's own does not hold there:
  `timeout 45m gh run watch …`, in PowerShell a job and
  `Wait-Job -Timeout 2700`, and on macOS, which has perl and no `timeout`,
  [work-folder.md](work-folder.md)'s `perl` line. When it runs out, look, and
  start it again twice at most, then tell the owner what hangs. A long job that a limit would throw away
  gets none, and neither does a server. The reason: on Claude Code an hour's
  silence costs the session its prompt cache.
- **Decide what the plan left open.** Note each decision in the plan's `## Log`
  in one line with its reason. A change to an asked item, an acceptance line or
  a design decision is the owner's: stop and ask (in an auto run, as
  dforge:handoff's auto-run.md says).
- **`Try it` phases** stop as [try-it.md](try-it.md) says.
- **Commit each phase** with a normal commit message, and in the same commit
  put `(done)` in place of the mark on the phase's heading.
- **Hand off instead of filling the context.** At the end of a phase, when the
  plan's sessions break there or the context is past the handoff budget: half
  the window unless the cockpit's note names another, run dforge:handoff and
  stop. The next fresh session resumes from the note; do not lean on the
  host's compaction to carry a long build.

## Closing a plan

When the owner accepts the report or gives the plan up, write
`**Closed:** <date> — <why>` under `**Approved:**` in the plan and delete its
handoff note if there is one. Only the owner closes a plan; one whose report is
clean is closed without the line. To land its branch, read dforge:planning's
worktree.md and take the steps of "Close it" yourself: a bare `git merge` and
`git worktree remove` lose the plan's ignored files. A worktree's plan is closed
by a session in the main checkout, told `Close <the plan's absolute path in the
worktree>: <landing>.`

## Questions

Ask the owner only what is theirs to decide, all at once, each with your
recommendation first. Everything else, decide and note.
