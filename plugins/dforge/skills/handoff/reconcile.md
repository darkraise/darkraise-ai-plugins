# Taking up an interrupted build

A crash, a killed process or a handoff can end a session inside a phase. Take
these steps in order, and build nothing before the fifth.

When the plan's `**Branch:**` line does not name this branch, take
dforge:using-dforge's work-folder.md, "Before you build", first: whose build it
is. And a plan whose `**Worktree:**` line names a folder that is not there, or
has no `.git` in it: infer nothing and build nothing. Tell the owner what
`git worktree list` and `git branch --list "dforge/*"` show, and that the live
plan and its Log went with the folder: the copy here is from before the build.
Ask how to go on.

1. **Git.** Here and in each worktree of the plan's phases, look for a merge,
   rebase or cherry-pick in progress (`git status`) and for a lock (the file
   `git rev-parse --git-path index.lock` names). A lock goes only when no git
   process runs. `git merge --abort` for a `dforge-phase/…` branch alone. Any
   other operation in progress is the owner's to settle: say what it is and ask;
   an auto run stops for it.
2. **Work.** The phase's own work is the commits since the commit its
   `(building from …)` mark names, and the uncommitted files less those on the
   Log's `Owner's files` lines. After a handoff inside the phase the note says
   whose each file is, and in an auto run the prompt too. One that neither the
   note nor the prompt gives to this work is the owner's. Read the work against
   the plan. Leave the owner's files, and name them. With the owner there, tell
   them of uncommitted work before you build on it. Throw away or
   redo nothing uncommitted without their word. In an auto run,
   [auto-run.md](auto-run.md) says what is whose. An approved step that had begun
   counts as used ([deferred.md](deferred.md)): never repeat it, and say so in the
   Log, never on its line.
3. **Parallel phases.** `git worktree list` and `git branch --list
   "dforge-phase/<piece>/*"` show what their agents left; `<piece>` is the work's
   name, its folder's or an old plan's file name without `.md`. Uncommitted work
   there is committed on its own branch as it stands. Merge none of them yet. Remove
   nothing that holds work.
4. **Processes.** The dead session may have left some running: a dev server, a
   test run. Name each to the owner with its command line, and stop one only
   on their word: nothing ties a process to the session that started it, and
   it may be another plan's. An auto run stops none. It names them in the Log,
   uses another port, and stops the run when one still blocks the phase.
5. **Check.** Run the phase's check before anything is built on the work. A
   file cut off in the middle shows there.
6. **Log.** Write one line in the plan's Log: what you found and what you kept.

Then finish the phase. Of parallel phases, merge and check each branch as
dforge:using-dforge's parallel.md says, or finish its phase in this checkout. A
mark stays as it is until `(done)` takes its place.
