# One design, several plans

Each part of a design is a plan in a folder of its own
([work-folder.md](../using-dforge/work-folder.md)).

## The roadmap

In `design.md`, under `## Roadmap`, one row a part, all before the first is planned:

`| Part | Asks | Areas it changes | Depends on | Folder |`

No state column: planned, built and landed are read from each part's `plan.md`,
`verify.md` and `**Landed:**` line; `**Closed:**` is no sign that it landed. Parts
whose areas overlap, or that need the same editor, port or build, get a `Depends on`.

## Planning a part

**Send the design through the panel before you plan its first part**, once: SKILL.md §3
with the design's path, for `requirements`, `design` and `risk`, and for what falls
between two parts. Its `**Panel:**` line goes under the design's status.

A part is planned only in the main checkout, never in a worktree: planning there
writes the roadmap, the part's Folder and the design's status, `partly planned — 1 of
2 parts`. Read the plans and reports of the parts it depends on: what they decided
otherwise is changed in the design. A part whose plan takes fewer asks than its row
has first gives the rest a row of their own. A part's plan opens with `**Design:** <the
design's path relative to the main checkout> · part <n> of <m>; the last to land takes
dforge:planning's parts.md`. No session in a worktree writes to the main checkout.

A part that needs what an earlier one teaches is planned once that one is built. A
part starts only once every part it `Depends on` has its report, whatever the
dependency is for. Its report is its `verify.md` in its live folder: the worktree
its main-checkout copy names in `**Worktree:**` while it has one, else the main
checkout.

## Stacked parts

Whether a part is stacked is decided when its branch is made, never at planning.
work-folder.md's "Its branch" and worktree.md's "Make it" step 1 make it from its
parent's `dforge/…` branch when the parent has a report and no `**Landed:**` line,
and write `**Stacked on:** dforge/<piece>; lands after it, into the default branch;
its Verify takes dforge:planning's parts.md first` under `**Approved:**` then; from
the default branch, with no such line, when the parent has landed.

While its parent has not landed, a stacked part merges the parent's branch, never
the default branch. Once the parent has landed, the part's first step, before
Verify and any merge of the default branch, drops the parent's commits:
`git -C <worktree> rebase --onto <default> <the commit the parent's **Landed:**
line names after "from">`. Then write its `**From:**` line anew: the default branch
and its commit. Never after a merge of the default branch. In a worktree too,
whether the parent has landed is read in the main checkout's copy of its plan (the
first line of `git worktree list`): a worktree's copy has no `**Landed:**` line.

## Before its Verify

A stacked part whose parent has landed drops its commits first ("Stacked parts").
Then it merges the default branch in: `git fetch` and `origin/<default>` where
a remote exists, else the local one. On a conflict, `git merge --abort`, then stop
and name the files. The review diffs against the default branch (`git diff
<default>...HEAD`), or against the parent's branch while that has not landed. When the
default branch moves after Verify, the part merges it and runs its Gates again,
not the review. In a worktree the report gives the next part as `cd '<the main
checkout>'; claude 'Plan <the design's path> part <n> with dforge:planning.'`, on
another host the folder and the prompt.

## The last part to land

Once every other part has landed, the "Close it" of the last one runs
the plans' Gates once on the default branch in the main checkout, then opens the
`verify.md` of every part and looks up each ask of the design there. The status is
`done — <date>` only when each has a row "done and checked", else `done but for asks
5, 8`: name those to the owner, with what closes them.
