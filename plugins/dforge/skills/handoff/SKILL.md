---
name: handoff
description: Use when a prompt says to continue a piece of work ("Continue from <note>", "Continue <plan>"), before anything is read or changed; when a session ends before the plan is done (its sessions are planned, the context is filling, the owner stops); or when a build was interrupted in the middle of a phase - writes the plan's handoff note for the next fresh session, resumes from one, or takes up what a dead session left.
---

# Handoff and resume

Long work runs as a chain of fresh sessions, each handing off to the next. A
session that fills its context is compacted, and loses what a note keeps.

Read [work-folder.md](../using-dforge/work-folder.md) first, to write a note and
to resume from one: it has the folder, the branch and the `.gitignore`.

## When to hand off

At the end of a phase, never in the middle of one, when:

- the plan's `## Sessions` line ends this session here;
- the context is past the handoff budget: half the window unless the
  cockpit's note names another, even if the plan put the break later;
- the owner stops, or the work waits on something outside the session.

Commit the phase first, so the note points at a clean head.

### When the owner is away

When the cockpit says that the owner has not answered, hand off at once, even in
the middle of a phase and with nothing committed, as [away.md](away.md) says.

## Write the note

At most one note per plan, so several can be in flight:
`handoff.md` in the work's folder, or `<plan>.handoff.md` beside a plan in
`docs/dforge/plans/`. Work with no plan gets a folder for it, also when it
started from a note at the repository's root. In a Git repository a `.gitignore`
goes beside it: `*handoff.md` and `.gitignore`, a line each. Rewrite the whole
note each time: it holds the current state, not a history; the plan's `## Log` keeps the
decisions.

```markdown
# <plan title> handoff <n> — <date>
**Where:** <this checkout's folder> · <its branch, or detached> · <sha7>
**Resume:** with dforge:handoff. In any other folder or branch, change nothing anywhere: say where this is, and stop.

<the owner's standing rules for this work, one line each>

## Where things are

- What is pushed, what is uncommitted.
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

1. <what the next session does first: one sentence, with nothing of what was done>
```

Keep it true: an item goes under "Done and checked" only with its check. Outside
Git the Where line is the folder alone.

## End with the prompt

A session that wrote a note ends its last message with the prompt that starts
the next one: the last line, alone, in backticks, with the note's full path in
forward slashes and the whole first next step, never cut with "…":

`Continue from D:/work/shop/docs/dforge/work/2026-05-02-0930-export/handoff.md: phase 3, write the CSV writer's test.`

Nothing comes after it: the owner copies that line. Then stop. A later message of
the same session, when a background task ends for instance, ends with it again.

A session asks or hands off, never both. While a question to the owner is open in
this session, no message carries the prompt: not the one that asks, and not a
later one, however fresh the note is. A question meant for the next session goes
into the note's `## Open questions`, and the message ends with the prompt.

## Resume

A session that starts from a note:

1. Hold its `**Where:**` line against this folder and branch before anything else.
   - Another folder: read no further, change nothing, say where the work is and
     give the line to paste there.
   - This folder on another branch: the plan's `**Branch:**` line wins over the
     note's. When it is not this one either, offer to switch when nothing is
     uncommitted.
   - A folder that is gone or a branch Git does not know: ask, as work-folder.md's
     "Before you build" says.
   - A note without that line: go by where its text or its plan says the work is.
     When neither does and there is more than one worktree, ask.
2. Read the note, then the plan; read only the files the next phase touches.
   Before a phase, take work-folder.md's "Before you build", and write the plan's
   `**Branch:**` line, an old plan's too.
3. Check the note against the repository: `git status`, and `git log` from the
   note's head. A commit the note does not know of, or uncommitted work (the note
   itself aside), is told to the owner before you build on it: take it up as
   [reconcile.md](reconcile.md) says. Then run the note's quickest check.
4. When the note has `## Open questions`, ask the owner all of them in one
   message, each with its options, before you change anything. A phase marked
   `(building from …)` first gets steps 1 and 2 of reconcile.md, which only read;
   ask what they raise in the same message.
5. Build from the note's `## Next` under the rules in dforge:using-dforge, and
   hand off at the next break.

A session that started from a `questions.handoff.md` also takes [away.md](away.md),
"After it". When work with no plan is finished, delete its note.

A plan with a phase marked `(building from …)` that this session did not start
was interrupted, whatever the note says: follow reconcile.md first.

In an auto run follow [auto-run.md](auto-run.md), both ways.

After the last phase, this session or a fresh one from its note runs Verify:
dforge:verifying deletes the note once the report is written. Closing a plan
deletes any note still there.
