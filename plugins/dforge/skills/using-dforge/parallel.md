# Phases built in parallel

Not on Claude Code: there phases are built in order.

Where the plan's Sessions line reads `phases 2-4 in parallel`, the session has an
agent build each phase and merges the results.

## When

Two or three phases that share no file, need nothing from each other, have
their shared interface in an earlier phase, and are each big enough to outweigh
a merge. Migrations, lockfiles, generated files and files that list the others
belong to a phase of their own. The owner approves the group with the plan: the
session that builds does not weigh their size again. That approval is also the
owner's explicit ask for one sub-agent a phase, on a host that starts them only
when asked.

Building the same phases in order is always right, but an approved group is built so
only when the host has no such agents, the checkout has uncommitted changes in the
group's files, or there is any doubt that the phases are independent: say which in
the Log.

## Build it

`<piece>` is the work's name, as [work-folder.md](work-folder.md) gives it.

1. When `git check-ignore .claude/worktrees/x` knows no rule, write `*` to
   `.claude/worktrees/.gitignore`, which hides itself too. Mark each phase building
   and commit the marks when Git tracks the plan. `HEAD` is then `<sha>`. Make each
   phase's worktree yourself, since a host's sub-agent may get no folder of its own:
   `git worktree add .claude/worktrees/<piece>-p<n> -b dforge-phase/<piece>/p<n> <sha>`.
2. Start one sub-agent a phase, in one message, given none of this
   conversation; name no model unless the plan does. Each brief says:
   - the plan's absolute path, its phase, and the rules in dforge:using-dforge;
   - its worktree's absolute path, the only place it works and runs commands,
     on `dforge-phase/<piece>/p<n>`; first prove that its `HEAD` is `<sha>`;
   - then the project's install and the ignored files the plan names;
   - its own ports and data;
   - commands run in the foreground, with a time limit;
   - no edit to the plan, no push, everything worth keeping committed;
   - end with the branch, the check's result and the decisions made, or with a
     question where the plan has two readings.

   Then wait for them.
3. As each reports, read what it changed outside its `Changes:` (`git diff
   --name-only <sha> <branch>`). Merge its branch with `--no-ff` and run its phase's
   check on the merged code. Then put `(done)` on its heading and its decisions in
   the Log, in a commit after the merge when Git tracks the plan. Then `git worktree
   remove` its folder and `git branch -d` its branch.
4. A phase that fails its check goes back to its agent once; after that build it
   yourself. One whose agent ended without its report: dforge:handoff's reconcile.md,
   step 3, first. On a conflict, `git merge --abort`, then do that merge by hand.
5. After the last merge run the project's build and every check of the group once.
   Hand off only after the whole group.
