---
name: handoff
description: Use when a session ends before the plan is done (its sessions are planned, the context is filling, the owner stops) when starting from a handoff note, or when a build was interrupted in the middle of a phase - writes the plan's handoff note for the next fresh session, resumes from one, or takes up what a dead session left.
---

# Handoff and resume

A long piece of work runs as a chain of fresh sessions, each one handing off
to the next, rather than one session filling its context until the host
compacts it. A compacted summary loses what a note keeps.

## When to hand off

At the end of a phase, never in the middle of one, when:

- the plan's `## Sessions` line ends this session here;
- the context is past the handoff budget: half the window unless the
  cockpit's note names another (many files read, long outputs, fix rounds),
  even if the plan put the break later;
- the owner stops, or the work waits on something outside the session.

Commit the phase first, so the note points at a clean head.

### When the owner is away

When the cockpit says that the owner has not answered, hand off at once, even in
the middle of a phase and with nothing committed, as [away.md](away.md) says.

## Write the note

At most one note per plan, so several pieces of work can be in flight: next to the
plan, named after it (`docs/dforge/plans/2026-05-02-export.md` hands off in
`docs/dforge/plans/2026-05-02-export.handoff.md`). Work with no plan uses
`HANDOFF.md` at the project root. Rewrite the whole note each time: it holds
the current state, not a history; the plan's `## Log` keeps the decisions.

```markdown
# <plan title> handoff <n> — <date>

<the owner's standing rules for this work, one line each>

## Where things are

- Repository, branch, head commit, what is pushed.
- The plan: <path>; phases done; the next phase and its first step.
- Other checkouts, sample data, keys and caps the work uses (where, not the secrets).

## Commands

<build, run, test and drive-the-UI commands, exactly as they are typed>

## Done and checked

<each item with how it was checked>

## Not verified

<each item, why, and how to check it>

## Gaps against the ask

<each asked item the result does not fully meet, and what closing it takes>

## Gotchas

<what cost this session time and will cost the next one: tool quirks, failures that predate the work>

## Next

1. <the first thing the next session does>
```

Keep it true: an item goes under "Done and checked" only with its check.

## End with the prompt

A session that wrote a note ends its last message with the prompt that starts
the next one: the last line, alone, in backticks, with the note's path from the
repository root and the first next step in at most 15 words:

`Continue from docs/dforge/plans/2026-05-02-export.handoff.md: phase 3, write the CSV writer's test.`

Nothing comes after it. A later message of the same session, when a background
task ends for instance, ends with it again. The owner copies that line; a
summary, or the path alone, leaves them without it. Then stop.

## Resume

A session that starts from a note:

1. Read the note, then the plan; read only the files the next phase touches.
   When the plan's `**Worktree:**` line names another checkout than this one, it
   resumes there: say so and stop. When that folder is gone,
   [reconcile.md](reconcile.md) says what to do.
2. Check the note against the repository: `git status`, and `git log` from
   the note's head. A commit the note does not know of, or uncommitted work
   (the note itself aside), is told to the owner before you build on it:
   take it up as [reconcile.md](reconcile.md) says.
3. Run the note's quickest check (a build, a targeted test) to see the head
   is as described.
4. When the note has `## Open questions`, ask the owner all of them in one
   message, each with its options, before you change anything. A phase marked
   `(building from …)` first gets steps 1 and 2 of
   [reconcile.md](reconcile.md), which only read; ask what they raise in the
   same message.
5. Build from the note's `## Next` under the rules in dforge:using-dforge,
   and hand off again at the next break.

A session that started from a `…-questions.handoff.md` note ([away.md](away.md))
writes the plan's own note next whenever that one is gone or no longer another
session's, with everything of the questions note that still holds, then deletes
the questions note. Only while the plan's note is still another session's does
it rewrite the questions note in place. When the work is finished it deletes the
questions note.

With no note, or whatever the note says, a plan with a phase marked
`(building from …)` that this session did not start was interrupted: follow
[reconcile.md](reconcile.md) first.

A session whose prompt says it is an auto run also follows
[auto-run.md](auto-run.md), both ways.

When the last phase is built, the session that built it, or a fresh one from
its note, runs dforge:verifying. The report says everything the note did, so
dforge:verifying deletes the note once the report is written; if the report
leaves work for another session, that session's handoff writes a new one.
Closing a plan deletes any note still there.
