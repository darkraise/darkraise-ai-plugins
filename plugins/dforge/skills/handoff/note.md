# The handoff note

For the session that writes one; a session that resumes reads the note alone.

At most one note per plan: `handoff.md` in the work's folder, or
`<plan>.handoff.md` beside a plan in `docs/dforge/plans/`. Work with no plan
gets a folder for it, also when it started from a note at the repository's root:
[work-folder.md](../using-dforge/work-folder.md), "The folder". In a Git
repository a `.gitignore` goes beside it: `*handoff.md` and `.gitignore`, a line
each, unless Git ignores the note already; one that is there stays
(work-folder.md).

```markdown
# <title> handoff <n> — <date>
**Where:** <this checkout's folder> · <its branch, or detached> · <sha7>
**Resume:** with dforge:handoff. In any other folder, or on a branch that neither this nor the plan names, change nothing anywhere: say where this is, and stop.

<the owner's standing rules for this work, in their words, one line each: those of the note before this one too>

## Asked

1. <what the owner asked for, in their words>

## Decided

- <decision> — <why>

## Where things are

- The plan: <path>; phases done; the next phase.
- What is pushed. Each uncommitted file, whose it is, and what it holds.
- What still runs: its id or its log, what it is, and what its end means.
- The files the next step reads, each with the part that matters.
- The old conversation's transcript: <the path the cockpit gives>.
- Other checkouts, sample data, keys and caps the work uses (where, not the secrets).

## Commands

<build, run, test and drive-the-UI commands, exactly as typed>

## Done and checked

<each item with how it was checked>

## Not verified

<each item, why, and how to check it>

## Gaps against the ask

<each asked item the result does not fully meet, and what closing it takes>

## Gotchas

<what will cost the next session time: tool quirks, known failures>

## Open questions

1. <a question that stands open, as it was asked>
   - <an option> (recommended: <why>)
   - <another option>

## Next

1. <what the next session does first: one sentence, nothing of what was done>
```

- A part with nothing to say goes, but never `**Where:**`, `**Resume:**` or
  `## Next`. Outside Git the Where line is the folder alone.
- With a plan or a `design.md` the note points there by path and repeats nothing:
  `## Asked` goes, and `## Decided` holds only what neither has yet. With
  neither, those two carry the talk.
- Name every uncommitted file, by its path or a folder it is in, the owner's too;
  one that only a command names does not count.
- In Verify name the gates and the findings that are done, those that still run, and
  those that are left.
- The next session can open the transcript for what the note left out: to
  search it, never to read it whole. With no path from the cockpit the line goes.
- `## Open questions` has every question to the owner that stands open, with all
  its options.
- "Done and checked" holds only what has its check.
