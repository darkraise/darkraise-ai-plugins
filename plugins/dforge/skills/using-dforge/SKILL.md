---
name: using-dforge
description: Use when starting any piece of work in a project that uses dforge - routes it through the four steps (plan, UI mockup, build, verify) and carries the rules for the build.
---

# Using dforge

dforge puts the effort where it pays: a good plan going in, a verified result
coming out. The build between them is yours, under a short set of rules.

## The four steps

| Step | When | Skill |
|---|---|---|
| Plan | anything that is more than a small, obvious change | dforge:planning |
| UI mockup | the work has a user interface | dforge:ui |
| Build | the plan is approved | the rules below |
| Verify | every phase is built | dforge:verifying |

Also: dforge:debugging for a bug, a failing test or a surprise;
dforge:handoff when a session ends before the work is done, and when a
session starts from a handoff note.

A small, obvious change (a couple of files, no open decision, no risk) needs no
plan: build it under the rules, then run the project's tests and check the
result yourself.

## Rules for the build

Nothing checks these while you build; the Verify step does.

- **Test first where a test is cheap.** Write it, see it fail for the reason you
  expect, then make it pass.
- **The general behaviour.** Never hard-code a value or branch on a test's input
  to pass it.
- **The simplest code that passes.** No speculative abstraction.
- **Only what the phase needs.** Report adjacent problems; do not fix them on
  the way.
- **The project's rules.** Follow its `CLAUDE.md`, `AGENTS.md` and the docs the
  plan names.
- **Short checks during the build.** Each phase ends with the check the plan
  gives it: a build, a targeted test, a screenshot of the screen it changed.
  Run the long suites once, in Verify, unless the plan asks for more.
- **Decide what the plan left open.** Note each decision in the plan's `## Log`
  in one line with its reason. A change to an asked item, an acceptance line or
  a design decision is the owner's: stop and ask (in an auto run, as
  dforge:handoff's auto-run.md says).
- **Commit each phase** with a normal commit message, and in the same commit
  end the phase's heading in the plan with `(done)`.
- **Hand off instead of filling the context.** At the end of a phase, when the
  plan's sessions break there or the context is past the handoff budget: half
  the window unless the cockpit's note names another, run dforge:handoff and
  stop. The next fresh session resumes from the note; do not lean on the
  host's compaction to carry a long build.

## Questions

Ask the owner only what is theirs to decide, all at once, each with your
recommendation first. Everything else, decide and note.
