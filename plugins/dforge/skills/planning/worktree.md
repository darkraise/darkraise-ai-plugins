# A plan in a worktree of its own

`<piece>` is the name of the work's folder, its date and time too, or an old
plan's file name without `.md` ([work-folder.md](../using-dforge/work-folder.md)). The plan's files are its
folder; for a plan in `docs/dforge/plans/`, the plan and everything
beside it named `<piece>.*`, with the dot: another plan's name may start the same.
The main checkout is the first line of `git worktree list`. A worktree stands
under it, also one made from another worktree.

## Make it

1. In the main checkout, `git worktree add .claude/worktrees/<piece> -b
   dforge/<piece> <commit>`. `<commit>` is the `HEAD` of the checkout you came
   from, but the default branch when that is on another piece's `dforge/…`
   branch, or that branch for a design's part stacked on that piece, with the
   `**Stacked on:**` line ([parts.md](parts.md)). When `<commit>` is on a branch
   another open plan names, say that the new one carries that plan's commits. When `git check-ignore` knows no rule for
   the folder, write `*` to `.claude/worktrees/.gitignore`: it hides itself too.
2. In the plan where it stands, before any copy, write three lines under
   `**Approved:**`, nothing more on each: `**Branch:** dforge/<piece>`,
   `**Worktree:** .claude/worktrees/<piece>`, always relative to the main checkout,
   and `**Landing:** dforge:planning's worktree.md, "Close it"; a bare merge and
   removal lose this folder`. Note in its Log the commit the branch was made
   from. It points at the worktree from now on. Then copy the plan's files to
   the same folder there, the note and its `.gitignore` too: that copy is the live
   plan. Rewrite every absolute path into the plan's folder in that copy to the
   worktree's. Write the copied note's `**Where:**` line anew.
3. Run the project's install there, finished before the turn ends, and copy the
   ignored files the plan names (`.env`). Where the project has them, give the
   worktree its own ports, database and data folder. Name what
   cannot be doubled: only one checkout runs it at a time.
4. Delete the handoff note in the checkout you came from, and its `.gitignore` when no
   other note is there.
5. The last line of your message, alone, in backticks: on `Background`
   background.md's; on Claude Code `cd '<the worktree's absolute path>'; claude
   'Ask how <the plan's path in the worktree> is built (dforge:planning §5).'`,
   the same in PowerShell and bash; elsewhere the folder, then `Ask how <the
   plan's path> is built (dforge:planning §5).`

Commit nothing on the owner's branch. Tell them their uncommitted changes stay
behind. When step 1 itself fails, remove nothing: a folder or branch of
that name may hold work. When a later step fails, take back the lines, the Log's
too, the folder (`git worktree remove --force <folder>`) and the branch (`git
branch -d dforge/<piece>`, or `-D`: it has no commit yet). Say what failed and
stop: it is not built in the main checkout instead.

## Close it

When the owner has accepted the report, they pick: a merge, a pull request, or
leaving the branch. A session in the main checkout closes it, told `Close <the
plan's absolute path in the worktree>: <landing>.`: `merge`; `pull request,
before the push` (step 1, then the `Close …: pull request, merged.` line);
`pull request, merged` (the others, `git pull` in place of the merge); or `leave
the branch` (step 1). Until it is merged the copy left behind keeps its lines.

1. A note in the worktree says what is left to do: ask before it goes. Take the Worktree, Branch and Landing lines out of the live
   plan. When Git ignores its folder they stay until the copy of step 3.
   Unless Git ignores its folder, commit all the plan's files there, the report
   and mockups too, with `git -C <worktree>`.
2. It lands in the default branch in the main checkout, a stacked part's
   too. When that checkout is not on the default branch, has a build in
   hand, or has uncommitted changes in the way, stop and tell the owner which:
   never switch it, and never merge into another branch. A stacked part lands
   after its parent: stop while the parent has no `**Landed:**` line, else drop
   the parent's commits first (parts.md).
3. Move its copies of the plan's files aside, those alone that the branch brings
   (`git diff --name-only HEAD...dforge/<piece>`), then `git merge dforge/<piece>`.
   Delete the copies once it succeeds. When it does not succeed, `git merge
   --abort` if one is in progress, put the copies back, name the files that stood
   in its way and stop. The plan's files the branch did not bring,
   all of them when Git ignores the folder, are copied from the worktree over the
   old ones. When the plan came from yet another checkout, its copy there is
   replaced too. Copy each `docs/dforge/work/*/design.md` of the worktree whose
   `**Follows:**` names this plan too, with its folder. Once merged, or pulled,
   write `**Landed:** <date> <the commit on the default branch>, from <the
   branch's last commit>` under `**Approved:**` in the plan here, and commit it
   where Git tracks its folder. When every other part of its design has landed,
   run the plans' Gates once on the default branch here.
4. Name to the owner the other files that only the worktree holds, one by one:
   `git ls-files --others -- ':!<folder>'`, run there, with a `:!` for each
   folder the install made. They go with it. On their word, `git worktree remove
   <folder>` and `git branch -d dforge/<piece>`. Never force a removal Git refuses
   unless they know what it takes.

After a squash `-d` refuses:
`git branch -D` then, once the merged pull request's last commit is the branch's.

A plan built on `dforge/<piece>` without a worktree closes the same way in its own
checkout: the Branch line out and committed, `git switch` to the branch the Log
says it was made from, or for a stacked part the default branch, the merge, `git branch -d`. A build on the owner's own
branch has nothing to land.
