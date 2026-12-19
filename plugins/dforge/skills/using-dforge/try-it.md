# Try it: a plan stops for the owner to use the product

## When

A `Try it` phase is worth it only where later phases depend on what the owner
finds when they use the product. Otherwise Verify's demo list does it.

## Its form

A phase of its own, its steps in this order:

```
### Phase <n>: Try it — <what>
Delivers: asked <n> · Changes: what the owner's findings need, none when there are none
- Stop: Try <what>, findings in <feedback.md's absolute path in the live plan's folder>: <what you do, where>; it works when <what you see>.
- After: read feedback.md (none, or empty: nothing is wrong, and the phase is done); fix in this phase what fails an asked item of this plan; write anything else into a new folder's `design.md` with `**Follows:** <this plan's path>`, `**Status:** not planned` and the owner's words under `## Asked` (dforge:using-dforge's try-it.md); the files the trial wrote are the owner's.
```

The `- Stop:` is one sentence under 200 characters, the path in its first part, so
that the cockpit's card shows it whole. The path is absolute, written with the
plan; dforge:planning's worktree.md, "Make it", rewrites it in the worktree's copy,
so the owner writes where the live plan is.

## The stop

The `- Stop:` is the phase's first step, taken with the phase unmarked once the
earlier phases are committed and the handoff note written. The stop line is the
plan's `- Stop:` word for word (in an auto run, after `Auto run stopped: `).

`feedback.md` beside the plan holds the findings: the owner types it, or the
session writes it from what they say, before the run goes on. Go on means "no
issue beyond what is in the file". A `Try it` stop goes on from the plan's
`- After:` step, here or in a fresh session.

## After it

The session after the owner's Go on marks the phase, takes the `- After:` step,
commits and marks it done.

- The files the trial wrote are the owner's: list them in the plan's Log as
  `Owner's files: <paths>` and leave them.
- A defect against an asked item of this plan is fixed in this phase.
- Anything else becomes a new folder's `design.md` ([work-folder.md](work-folder.md))
  with `**Follows:** <this plan's path>`, `**Status:** not planned` and the owner's
  words under `## Asked`; the design lookup finds it. This plan builds none of it.
