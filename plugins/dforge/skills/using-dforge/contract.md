# What a talk and its plan share

dforge:brainstorming writes `design.md`, dforge:planning `plan.md`, both into the
work's one folder ([work-folder.md](work-folder.md)), and mostly in two sessions: the
second knows what the file says, and no more. Both go by this page.

## Look first

Run this at the root of the main checkout, and of the worktree you stand in, with the
idea's words and the files it touches; a plain search skips what Git ignores:

`git grep --no-index -nE '<them>' -- 'docs/dforge/work/*/design.md' 'docs/dforge/work/*/verify.md' 'docs/dforge/work/*/deferred.md'`

When the idea has a design that is not planned, or only in part, or `done but for` an
ask, go on with that one. What an earlier design refused stays refused until there is
a new reason. What a `deferred.md` there, or a report's Low findings, leave open about
these files you offer to the owner.

## The asks

In both files they stand under `## Asked`, a numbered list in the owner's words. The
roadmap, the phases, the report and the cockpit go by the numbers, so one that was
given is never given again. A new ask goes at the end. A dropped one is struck out
with its number, `~~2. Import them.~~ — dropped: <why>`, or the report would owe it
a row. A plan has the asks it takes under the numbers of its design, gaps and all.

## From the design to the plan

- What stands under Decided is settled: ask none of it again. What is marked as the
  owner's only they change; anything else that proves wrong planning changes, and the
  design with it.
- Each line under Open gets settled: by looking, by a decision of the plan, or by a
  question to the owner.
- Each ask of the design ends in a phase, in the plan's "Out of scope" with the
  reason, or in another part.
- A design gets parts, each a plan of its own, only when one lands and is useful
  alone, or when later ones need what it teaches; size alone is no reason. They
  stand in its `## Roadmap` ([parts.md](../planning/parts.md)).

Beside that planning writes into a design only the roadmap, the status and what the
panel found.

## The status

The second line of a design, `**Status:**` and one of these:

- `not planned`
- `planned — plan.md`, as soon as the plan beside it is written.
- `partly planned — <n> of <m> parts`: the roadmap names the folder of each part that
  has a plan.
- `done — <date>`, once every part has landed and every ask is met, else
  `done but for asks 5, 8`.
- `built without a plan — <commit>`, by the session that built a small, obvious change
  from it.
- `dropped — <why>`, on the owner's word or when it was found not worth building.

## Where the talk ends

The last line of its last message starts planning in a fresh session. It stands
alone, in backticks: `Plan <the design's path> with dforge:planning.`, or with a
roadmap `Plan <the design's path> part 1 with dforge:planning.` When the asks are
settled from the start, planning needs neither a talk nor a design.
