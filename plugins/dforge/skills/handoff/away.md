# When the owner is away

The cockpit said that the owner has not answered for about 50 minutes. The
prompt cache still holds this conversation for a few minutes: a handoff made now
costs little, and their late answer would pay for the whole context again. So a
fresh session asks them instead.

When nothing waits for their answer (the work is finished, and the last message
only offered more), write nothing, say so in one line and stop.

Otherwise hand off now. This one handoff may come in the middle of a phase.

## What to leave as it is

- Commit nothing, start nothing, stop nothing, and change no file but the note
  and its `.gitignore` (work-folder.md).
- Decide nothing for the owner: the question stays theirs.
- A phase's `(building from …)` mark stays.

## Which note

The work's own, `handoff.md` in its folder; work with none gets one. But a note
already there is another session's when this conversation neither wrote it last
nor started from it, or when it has changed since. Leave that one alone, and
write `questions.handoff.md` beside it instead (`<plan>-questions.handoff.md` in
`docs/dforge/plans/`).

## What it says

Everything a note says. "Where things are" also names each uncommitted file and
what it holds, and whatever still runs, with its command line. Before `## Next`
comes one more part:

```markdown
## Open questions

1. <the question, as it was asked>
   - <an option> (recommended: <why>)
   - <another option>
```

Every question that stands open goes there, with all its options. The first
step under `## Next` is `Answer the open questions.`

## How to end

One or two lines: the session handed off, what it asked, what is uncommitted,
and a line `Stays: <its id> — <why>` for each command that still runs: the
cockpit stops one that no line names.
Then the prompt, as every handoff ends:

`Continue from <path to the note>: answer the open questions.`, the path whole.

When work that still ran ends after the handoff, its end starts a turn here: say
in one line what it brought, add that to the note unless the note is gone or has
changed since, build nothing on it, and end with the prompt. A fresh session may
already be at work.

When the owner comes back to this session after all and answers here, the note
is out of date: delete it, then go on.

## After it

A session that started from a `questions.handoff.md` writes the work's own note next whenever that one is gone or no longer another
session's, with everything of the questions note that still holds, then deletes
the questions note. Only while the own note is still another session's does it
rewrite the questions note in place. When the work is finished it deletes the
questions note.
