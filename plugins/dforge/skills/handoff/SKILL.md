---
name: handoff
description: Use when a prompt says to continue a piece of work ("Continue from <note>", "Continue <plan>", "Auto run <plan>"), before anything is read or changed; when a session ends before the plan is done (the context is filling, the owner stops); or when a build was interrupted in the middle of a phase - writes the plan's handoff note for the next session, resumes from one, or takes up what a dead session left.
---

# Handoff and resume

Read [note.md](note.md) only to write a note, never to resume from one.

## When to hand off

At the end of a phase, when:

- the plan's `## Sessions` line ends this session here;
- the context is past the handoff budget: half the window unless the
  cockpit's note names another, even if the plan put the break later — none
  in a Codex auto run ([codex-run.md](codex-run.md));
- the cockpit says that one more phase like the largest would pass the budget;
- the owner stops, or the work waits on something outside the session.

Commit the phase first, so the note points at a clean head.

A session on no plan does not hand off by itself: it says that one is due.

### Inside a phase

Only when the cockpit says that the context is far past the budget. Commit what
stands on its own, leave the phase's `(building from …)` mark, and name in the
note every other uncommitted file, whose it is and what it lacks.

### When the owner is away

When the cockpit says that the owner has not answered, hand off at once, even in
the middle of a phase and with nothing committed, as [away.md](away.md) says.

## Write the note

Take [note.md](note.md)'s template: without its `**Where:**` and `**Resume:**`
lines the next session may build in the wrong place. Rewrite the whole note each
time: it holds the current state, and the plan's `## Log` the decisions. When the
cockpit says what the note lacks, add that and end with the prompt again.

## End with the prompt

First stop what you left running in the background. What has to run on gets a
line above the prompt, `Stays: <its id> — <why>`.

End your last message with the prompt that starts the next session: the last
line, alone, in backticks, with the note's full path in forward slashes and the
whole first next step, never cut with "…":

`Continue from D:/work/shop/docs/dforge/work/2026-05-02-0930-export/handoff.md: phase 3, write the CSV writer's test.`

Nothing comes after it. Then stop. A later message of the same session ends
with it again.

A session asks or hands off, never both. While a question to the owner is open in
this session, no message carries the prompt: not the one that asks, and not a
later one, however fresh the note is. A question meant for the next session goes
into the note's `## Open questions`, and the message ends with the prompt.

## Resume

To start from a note:

1. Hold its `**Where:**` line against this folder and branch before anything else.
   - Another folder: read no further, change nothing, say where the work is and
     give the line to paste there.
   - This folder on another branch: the plan's `**Branch:**` line wins over the
     note's. When it is not this one either, offer to switch when nothing is
     uncommitted.
   - A folder that is gone or a branch Git does not know: ask, as "Before you
     build" in [work-folder.md](../using-dforge/work-folder.md) says.
   - A note without that line: go by where its text or its plan says the work is.
     When neither does and there is more than one worktree, ask.
2. Read the note, then the plan; read only the files the next phase touches, and
   only search a transcript the note names.
   When the plan's `**Branch:**` line names this branch, leave work-folder.md
   unread. Else take its "Before you build", and "Start a build" when no phase is
   begun: either way the plan has its `**Branch:**` line then.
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
