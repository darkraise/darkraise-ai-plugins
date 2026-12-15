# A plan in a worktree of its own

`<name>` is the plan's file name without `.md`. The plan's files are the plan
and everything beside it named `<name>.*`, with the dot: another plan's name
may start the same. The main checkout is the first line of `git worktree list`.

## Make it

1. `git worktree add .claude/worktrees/<name> -b dforge/<name> HEAD`, from the
   main checkout. When `git check-ignore` knows no rule for the folder, write
   `*` to `.claude/worktrees/.gitignore`: it hides itself too.
2. Write `**Worktree:** .claude/worktrees/<name>` under `**Approved:**` in the
   plan, always relative to the main checkout, and copy the plan's files to the
   same folder in the worktree. That copy is the live plan now; the one left
   behind only points at it.
3. Run the project's install there, finished before the turn ends, and copy the
   ignored files the plan names (`.env`).
4. `EnterWorktree` with the folder's path. A host without it: give the owner
   the folder and the line to start there, `Build <the plan's path>
   (dforge:using-dforge).`

Commit nothing on the owner's branch. Tell them that their uncommitted changes
stay behind. When step 1 itself fails, remove nothing: a folder or branch of
that name may hold work. When a later step fails, take back the Worktree line,
the folder (`git worktree remove --force <folder>`) and the branch (`git branch
-d dforge/<name>`). Say what failed and stop: the plan is not built in the main
checkout instead.

## Close it

When the owner has accepted the report, they pick: a merge, a pull request, or
leaving the branch. Until it is merged the main checkout's copy keeps its line.

1. Take the Worktree line out of the live plan. Unless Git ignores the plans
   folder, commit all the plan's files there, the report and mockups too.
2. `ExitWorktree` with `keep`. The rest is done from the main checkout.
3. Move its copies of the plan's files aside, those alone that the branch brings
   (`git diff --name-only HEAD...dforge/<name>`), then `git merge dforge/<name>`.
   Delete the copies once it has succeeded. When it does not succeed, `git merge
   --abort` if one is in progress, put the copies back, name the files that stood
   in its way to the owner and stop. The plan's files the branch did not bring,
   all of them when Git ignores the plans folder, are copied from the worktree
   over the old ones.
4. Name to the owner the other files that only the worktree holds, one by one:
   `git ls-files --others -- ':!<folder>'`, run there, with a `:!` for each
   folder the install made. They go with it. On their word, `git worktree remove
   <folder>` and `git branch -d dforge/<name>`. Never force a removal Git refuses
   unless they know what it takes.

For a pull request take step 1 before the branch is pushed, and the others once
it is merged, with `git pull` in place of the merge. After a squash `-d` refuses:
`git branch -D` then, once the merged pull request's last commit is the branch's.
