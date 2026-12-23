# The folder and the branch of a piece of work

One piece of work has one folder, one plan, one branch and one handoff note.

## The folder

`docs/dforge/work/<YYYY-MM-DD-HHMM>-<short-name>/` under the repository root. Its
name is `<piece>` everywhere, its date and time too, and a branch or a worktree
takes it whole: the date and time, read from the clock by a command (`date
+%Y-%m-%d-%H%M`), then two to four words of the request in `a-z0-9-`. Make it with
its first file: `mkdir -p docs/dforge/work`, then the folder itself without `-p`.
When that fails on a taken name add `-2`: two sessions never share a folder. Its
files, each only when it is needed:

- `design.md` (dforge:brainstorming) and `plan.md` (dforge:planning), both by
  [contract.md](contract.md), `mockups/` (dforge:ui), `handoff.md` (dforge:handoff),
  `deferred.md` (what is left open, dforge:handoff's deferred.md), `verify.md`
  (dforge:verifying);
- `evidence/`: the findings of panel and review as they come, the gates' output,
  drive scripts, screenshots.

Work that has a folder keeps it: what comes later goes in beside what is there. A
design that gives several plans keeps its own folder, and each part gets one, named
in the design's roadmap ([parts.md](../planning/parts.md)); a part's worktree gets a
copy of that `design.md` to read.

**The old layout.** A plan in `docs/dforge/plans/` is read, built, handed off
(`<plan>.handoff.md`) and verified (`<plan>.verify.md`) there until it is closed;
`<piece>` is its file name without `.md`. Move nothing. New work goes into
`work/`. `HANDOFF.md` at the root is written no more: a session that starts from
one, in the place it belongs to, writes its next note into a folder and deletes
the old file only then; one that Git tracks goes with the branch's next commit.

**A note is never committed.** In a Git repository write a `.gitignore` beside it
with two lines, `*handoff.md` and `.gitignore`, unless `git check-ignore` knows
the note already. One that was there before keeps its lines and gets only
`*handoff.md`. With the last note there goes what dforge wrote, and no more: the
file when nothing but those two lines is in it, else its `*handoff.md` line, and
the folder when it is then empty. When work with no plan is finished,
delete its note.

## The branch

`**Branch:** <name>` under `**Approved:**` in the plan says where it is built. A
plan without the line is free. A `**Worktree:**` line beside it names the folder
of a worktree dforge made, under the main checkout, the first line of `git
worktree list`; alone, as dforge 6.7 wrote it, it means that folder. Outside Git
there is no line, and what follows does not apply.

A line to paste that starts `claude` sets this session's profile where it has one of
its own, or another account answers: `CLAUDE_CONFIG_DIR='<it>' command claude '…'`,
in PowerShell `$env:CLAUDE_CONFIG_DIR='<it>'; claude.exe '…'`, with no
quote of any kind in `…`.

## Before you build

An agent that builds one phase of a parallel group goes by its dispatch. Anyone
else looks at the plan's line first. An auto run stops wherever this says to ask
or to stop.

1. **It names this branch.** Go on, and look no further.
2. **It names another branch or folder.** Stop, build nothing, say which, and in
   which folder `git worktree list` has it. One that `git branch --list` does not
   know was renamed, landed or deleted: change nothing, say so and ask which; on
   the answer write the new name, or take the line out. Follow
   dforge:handoff's reconcile.md when that folder is gone.
3. **There is none.** Look at the same work in the other folders of `git worktree
   list`, and for a branch `dforge/<piece>`:
   - A copy whose line names a branch that exists: the build is that branch's,
     whatever its folder is on now. Say so and stop; when it is this branch,
     write the line and go on.
   - No such copy, but the branch is there: it is this work's own build, gone from
     sight when the checkout was switched. Say so and ask; never take another name.
   - Phases marked or done and no line anywhere: an old build. When only this
     checkout has the marks go on, else ask which checkout builds it. Then write
     the line.
   - Any other copy is only a copy.

## Start a build

A plan with no line and no phase marked or done starts.

**One build in a checkout.** Do not start while another open plan without a
report names this branch in its line, marked or not. Say which one, and the ways
out: a worktree (dforge:planning's worktree.md), finishing that one, or closing
it. A build in hand always goes on, beside another one too, and a plan without a
line stands in nobody's way. Phases in parallel are one build.

**Its branch.** Build on the branch you are on, but make `dforge/<piece>` and
switch to it on the default branch, on a detached head, on another piece's
`dforge/…` branch (its plan open or closed), and on one that another open plan
names. Make it from the present commit, but on another piece's `dforge/…` branch
from the default branch, so that it has none of that piece's commits (a design's
part stacked on that piece is made from its branch, as
[parts.md](../planning/parts.md) says); bring this
work's folder along if it was committed there. On an owner's branch that another
open plan names, say that the new one carries that plan's commits. The owner's
uncommitted changes come along as they are; where Git refuses the switch for
them, name the files and ask. Stash and commit nothing of theirs.

Then write the line, and under it `**From:** <branch> at <sha7>`, what you made the
branch from: only a branch made from the default branch lands by itself. A build on
a branch of the owner's gets no such line: nothing of it lands. Its plan's Log gets
`Built from <sha7>` instead, for Verify's diff begins there. Write the `**Where:**`
line of a note that is there anew. A build in hand is never moved: it stays on the
branch it is on, `main` too, and its line names that one.
