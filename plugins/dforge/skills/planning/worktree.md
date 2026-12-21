# A plan in a worktree of its own

`<piece>` is the name of the work's folder, its date and time too, or an old
plan's file name without `.md` ([work-folder.md](../using-dforge/work-folder.md)). The plan's files are its
folder; for a plan in `docs/dforge/plans/`, the plan and everything
beside it named `<piece>.*`, with the dot.
The main checkout is the first line of `git worktree list`. A worktree stands
under it.

## Make it

1. In the main checkout, `git worktree add .claude/worktrees/<piece> -b
   dforge/<piece> <commit>`. `<commit>` is the `HEAD` of the checkout you came
   from, but the default branch when that is on another piece's `dforge/…`
   branch, or that branch for a design's part stacked on that piece, with the
   `**Stacked on:**` line ([parts.md](parts.md)). When `<commit>` is on a branch
   another open plan names, say that it carries that plan's commits. When `git check-ignore` knows no rule for
   the folder, write `*` to `.claude/worktrees/.gitignore`: it hides itself too.
2. In the plan where it stands, before any copy, write three lines under
   `**Approved:**`: `**Branch:** dforge/<piece>`,
   `**Worktree:** .claude/worktrees/<piece>`, always relative to the main checkout,
   and `**Landing:** dforge:planning's worktree.md, "Close it"; a bare merge and
   removal lose this folder`. Note in its Log the commit the branch was made
   from. It points at the worktree from now on. Then copy the plan's files to
   the same folder there, the note too, its `.gitignore` as work-folder.md says:
   that copy is the live plan. Rewrite every absolute path into the plan's folder
   in that copy to the worktree's. Write the copied note's `**Where:**` line anew.
3. Run the project's install there, finished before the turn ends, and copy the
   ignored files the plan names (`.env`). Give the worktree its own ports,
   database and data folder where it has them; name what cannot be doubled: only one checkout runs it at a time.
4. Delete the handoff note in the checkout you came from, its
   `.gitignore` as work-folder.md says.
5. With the cockpit none: it moves this session in or starts the
   background one. Else the last line of your message, alone, in backticks:
   on `Background` background.md's; on Claude Code `cd '<the worktree's absolute
   path>'; claude 'Ask how <the plan's path in the worktree> is built
   (dforge:planning §5).'`, in either shell; elsewhere the folder, then `Ask how
   <the plan's path> is built (dforge:planning §5).`

Commit nothing on the owner's branch; their uncommitted changes stay. When step 1 itself fails, remove nothing. When a later step fails, take back the lines, the Log's
too, the folder (`git worktree remove --force <folder>`) and the branch (`git
branch -d dforge/<piece>`, or `-D`). Say what failed and stop.

## Close it

When the owner has accepted the report, they pick: a merge, a pull request, or
leaving the branch. A session in the main checkout closes it, told `Close <the
plan's absolute path in the worktree>: <landing>.`: `merge`; `pull request,
before the push` (step 1, then the `Close …: pull request, merged.` line);
`pull request, merged` (the others, `git pull` in place of the merge); or `leave
the branch` (step 1). Until it is merged the copy left behind keeps its lines.
A session in the worktree never moves itself or merges: with the cockpit the
owner presses Merge, Pull request or Leave, else it gives the line. The
prompt is their word: `**Closed:** <date> — landed on the owner's word`.

1. Ask before a note in the worktree goes: it says what is left. Take the Worktree, Branch and Landing lines out of the live
   plan. When Git ignores its folder they stay until the copy of step 3.
   Else commit all the plan's files there with `git -C <worktree>`.
2. It lands in the default branch in the main checkout, a stacked part's
   too. When that checkout is not on the default branch, has a build in
   hand, or has uncommitted changes in the way, stop and tell the owner which:
   never switch it, and never merge into another branch. A stacked part lands
   after its parent: stop while the parent has no `**Landed:**` line, else drop
   the parent's commits first (parts.md).
3. Move its copies of the plan's files aside, those alone that the branch brings
   (`git diff --name-only HEAD...dforge/<piece>`), then `git merge dforge/<piece>`.
   On success delete the copies. When it does not succeed, `git merge
   --abort` if one is in progress, put the copies back, name what stood in its way
   and stop. The plan's files the branch did not bring,
   all of them when Git ignores the folder, are copied over from the worktree. When the plan came from yet another checkout, its copy there is
   replaced too. Copy each `docs/dforge/work/*/design.md` of the worktree whose
   `**Follows:**` names this plan too, with its folder. Once merged, or pulled,
   write `**Landed:** <date> <the commit on the default branch>, from <the
   branch's last commit>` under `**Approved:**` in the plan here, and commit it
   where Git tracks its folder. When every other part of its design has landed,
   run the plans' Gates once on the default branch here.
4. Name to the owner the other files that only the worktree holds, one by one:
   `git ls-files --others -- ':!<folder>'`, run there, with a `:!` for each
   folder the install made. On their word, which with the
   cockpit is its Remove press that removes both, `git worktree remove <folder>` and `git branch -d dforge/<piece>`. Never force a removal Git refuses
   unless they know what it takes.

After a squash `-d` refuses:
`git branch -D` then, once the merged pull request's last commit is the branch's.

A plan built on `dforge/<piece>` without a worktree closes the same way in its own
checkout: the Branch line out and committed, `git switch` to the branch the Log
says it was made from, or for a stacked part the default branch, the merge, `git branch -d`. A build on the owner's own
branch has nothing to land.
