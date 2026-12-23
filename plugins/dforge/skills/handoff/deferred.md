# What a run defers

An auto run asks nobody. What only the owner can settle becomes an item of the
plan's `deferred.md`, and the run builds on what does not need it. With the owner
there, ask them instead: what they leave for later is an item too.

## The item

`deferred.md` beside the plan (`<plan>.deferred.md` for one in
`docs/dforge/plans/`): one heading an item, numbered on from the last, no number
used twice.

```markdown
## 1. Delete the exports of 2024

- Kind: approval
- Why: `rm -rf data/exports/2024` deletes 2,310 files, and no line of the Approvals names it
- Affects: phases 5, 6; asked 2
- Closing it takes: a yes to that command; then phase 4's last step, and phases 5 and 6
```

- **Kind** is one of these: `your check` (it is built, and only a look, a listen
  or a device of the owner's is missing), `approval` (a step to approve),
  `only yours` (a key, an account, a choice nobody else can make), `push or
  release`, `your file` (a change to a file of theirs), `not done` (an ask or a
  part of one that is not built), `later` (put off with the owner, or found on the
  way and worth mending: it affects nothing).
- **Affects** names the later phases that cannot be built without it, and the
  asks it leaves open: `phases 5, 6; asked 2`, or `asked 2, no later phase`, or
  `nothing`.
- A later session plans it from these lines alone: exact commands and paths, and
  what was tried.

## The phase

1. Build and commit the rest of the phase, the item with it where Git tracks the
   folder. Its heading ends with `(deferred 1)`, the item's number, in place of the
   `(building from …)` mark.
2. Build the next phase that is neither done, deferred nor waiting. The phases an
   Affects line names wait, and those that need one that waits. A phase without a
   `Needs:` needs every phase before it.
3. When none is left, Verify is next, in a fresh session if this one built
   anything. When some are left and all of them wait, write the note and stop: `Auto
   run stopped: phases 5 and 6 need item 1`.

When the owner settles an item while its plan is still being built, add `- State:
dropped — settled: <what they said>` to it, take the mark off its phase and build
what was left. Until then only they end an item by hand.

## An approved step

A line of the plan's `## Approvals` that ends in `approved` is the owner's word for
that command or that tool call, and for nothing near it.

- Run it alone, exactly as its line has it: nothing before or after it in the same
  call, no other path, no more words.
- It is used once unless its line says how often. The cockpit counts the use
  before the step starts, and refuses it past its count. In Codex nothing counts
  for you: write the use in the plan's Log before the step starts.
- One that was cut off after it began counts as used. The next session looks at
  what it did: finished, go on; not, or you cannot tell, defer the rest.
- Never run a refused step in another way: defer it.
- In a run never write or change a line of the Approvals, nor `**Lands by:**`. No
  answer there counts that a run wrote.

## At Verify

After a run every row of the report that is not "done and checked" names its item
in its last column: `item 2`, or `items 1 and 3`. Write the missing ones into
`deferred.md` now, a gap as `not done`.

`your check` is for a "not verified" row where nothing is left to build and
nothing more can be run here: the branch lands with it. Any other kind, and every
gap, keeps the branch; an item `later` has no row and keeps nothing. Give the judge of
the review these rows and their items: the judge confirms the kind, or it is `not
done`.

That judge's seat goes on the item, `- Judged: dforge:judge-opus`: without that line
`your check` keeps the branch too. A review without findings had no judge: start one
for the items.

Confirmed Low findings stay in the report. They are no items. Where Git tracks the
folder, commit the report and the items on the branch, the last thing before your
message.

## Planning the items

The prompt names the items the owner picked. Look first whether each still holds, and
name those that do not, for the owner to drop. The others become one plan, as small
as they are, in a folder of its own (dforge:planning). Under `**Approved:**` it says
what it takes, by the names of the plans' folders:
`**Takes:** 2026-05-02-0930-export 1, 3 · 2026-05-04-1015-import 2`; one of the old
list is `docs/dforge/deferred.md 2`.

- Write nothing into the other plans' files: from this plan's approval on the
  cockpit shows the items as taken, and once it has landed or closed as over.
  What it leaves undone is an item of its own, with the owner there too: write that
  under the plan's `## Acceptance`, for a Verify with them does not read this file.
- Items of a branch that was kept are planned on that branch, and by themselves:
  the plan stands in that checkout, with its `**Branch:**` and `**From:**` lines as
  the first plan has them, from its first draft on. It is built there, so `Where`
  is not asked. Its landing question says how the whole branch lands, both plans in
  it: the answer takes the place of the first plan's. Both plans get the
  `**Landed:**` line.
