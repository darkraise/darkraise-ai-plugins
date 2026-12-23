# A plan in a worktree of its own

`<piece>` is the name of the work's folder, its date and time too, or an old plan's
file name without `.md` ([work-folder.md](../using-dforge/work-folder.md)). The
plan's files are its folder; for a plan in `docs/dforge/plans/`, the plan and
all beside it named `<piece>.*`, with the dot. The main checkout is the first
line of `git worktree list`.

## Make it

1. In the main checkout, `git worktree add .claude/worktrees/<piece> -b
   dforge/<piece> <commit>`. `<commit>` is the `HEAD` of the checkout you came from,
   but the default branch when that is on another piece's `dforge/…` branch, or that
   branch for a design's part stacked on that piece, with the `**Stacked on:**` line
   ([parts.md](parts.md)). When `<commit>` is on a branch another open plan names,
   say that it carries that plan's commits. When `git check-ignore` knows no rule
   for the folder, write `*` to `.claude/worktrees/.gitignore`.
2. In the plan where it stands, before any copy, write four lines under
   `**Approved:**`: `**Branch:** dforge/<piece>`, `**From:** <branch> at <sha7>`,
   step 1's `<commit>`, `**Worktree:** .claude/worktrees/<piece>`, always relative
   to the main checkout, and `**Landing:** dforge:planning's worktree.md, "Close
   it"; a bare merge and removal lose this folder`. It points at the worktree from
   now on. Then copy the plan's files to the same folder there, the note too, its
   `.gitignore` as work-folder.md says: that copy is the live plan. Rewrite every
   absolute path into the plan's folder in that copy to the worktree's. Write the
   copied note's `**Where:**` line anew.
3. Run the project's install there, finished before the turn ends, and copy the
   ignored files the plan names. Give the worktree its own ports, database and data
   folder; name what cannot be doubled: one checkout at a time.
4. Delete the handoff note in the checkout you came from, its
   `.gitignore` as work-folder.md says.
5. With the cockpit none: it moves this session in or starts the
   background one. Else the last line of your message, alone, in backticks:
   on `Background` background.md's; on Claude Code `cd '<the worktree's absolute
   path>'; claude 'Ask how <the plan's path in the worktree> is built
   (dforge:planning §5).'`, in either shell; elsewhere the folder, then `Ask how
   <the plan's path> is built (dforge:planning §5).`

Commit nothing on the owner's branch. When step 1 itself fails, remove nothing. When
a later step fails, take back the lines, the folder (`git worktree remove --force
<folder>`) and the branch (`git branch -d dforge/<piece>`).

## Close it

The owner picks how. A session in the main checkout closes it, told `Close <the plan's
absolute path in the worktree>: <landing>.`: `merge`; `pull request, before the
push` (step 1, then `git push -u origin dforge/<piece>` and the `Close …: pull
request, merged.` line); `pull request, merged` (the others, `git pull` for the
merge, if `gh pr view` says MERGED); or `leave the branch` (step 1). Until the merge
the copy here keeps its lines. A session in the worktree never moves itself or
merges: with the cockpit the owner presses Merge, Pull request or Leave, else it
gives the line. The prompt is their word: `**Closed:** <date> — landed on the owner's
word`.

1. Ask before a note in the worktree goes. Take the Worktree, Branch and Landing
   lines out of the live plan. When Git ignores its folder the Landing line stays
   until the copy of step 3; else commit all the plan's files there with `git -C
   <worktree>`.
2. It lands in the default branch in the main checkout, a stacked part's
   too. When that checkout is not on the default branch, has a build in
   hand, or has uncommitted changes in the way, stop and tell the owner which:
   never switch it, and never merge into another branch. A stacked part lands
   after its parent: stop while the parent has no `**Landed:**` line, else drop
   the parent's commits first (parts.md).
3. In order:
   - `git diff --no-index --name-status` the plan's folder here with the worktree's:
     what changed here beside the plan stays, as `<name>.main.md`. Name it.
   - Move the plan's files here to `<folder>.aside`, those alone that the branch brings
     (`git diff --name-only HEAD...dforge/<piece>`), then `git merge dforge/<piece>`.
     On success delete them. When it does not succeed, `git merge --abort` if one is
     in progress, put the copies back, name what stood in its way and stop.
   - Copy over the plan's files that the branch did not bring: all when Git ignores
     them. If the plan came from yet another checkout, its copy there too. Copy each
     `docs/dforge/work/*/design.md` of the worktree whose `**Follows:**` names this
     plan too, with its folder.
   - Write `**Landed:** <date> <the commit on the default branch>, from <the branch's
     last commit>` under `**Approved:**` in the plan here, committed where Git tracks
     it. Another plan with a report that names this branch gets it too.
   - A plan with a `**Design:**` line: now do parts.md's "The last part to land".
4. Name to the owner the other files only the worktree holds, one by one: `git
   ls-files --others -- ':!<folder>'`, run there, with a `:!` for each folder the
   install made. On their word, with the cockpit its Remove press, `git worktree
   remove <folder>` and `git branch -d dforge/<piece>`.
   Never force a removal unless they know what it takes.

After a squash `-d` refuses and Remove keeps it: `git branch -D` then, once the
merged pull request's last commit is the branch's.

A plan built on `dforge/<piece>` without a worktree closes the same way in its
checkout on its branch, its files committed, its lines kept till it landed. A
pull request: the push. Else `git switch` to the branch its `**From:**` line names,
in an older plan its Log, or for a stacked part the default branch; the merge, or
`git pull`; the `**Landed:**` line for the Branch line; `git branch -d`.
