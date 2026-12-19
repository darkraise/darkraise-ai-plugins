# Phases built in parallel

Not on Claude Code: there phases are built in order.

A session on the plan's Sessions line may read `phases 2-4 in parallel`: the
session has an agent build each phase and merges the results.

## When

Two or three phases that share no file, need nothing from each other, have
their shared interface in an earlier phase, and are each big enough to outweigh
a merge. Migrations, lockfiles, generated files and files that list the others
(an index, a registry) belong to a phase of their own. The owner approves the
group with the plan, and with it that the phases are worth a merge: the session
that builds does not weigh their size again.

Building the same phases in order is always right, but for an approved group it
is the way out, not a choice of taste. Take it when the host has no such agents,
the checkout has uncommitted changes in the group's files, or there is any doubt
that the phases are independent, and say which in the Log.

## Build it

`<piece>` is the work's name, as [work-folder.md](work-folder.md) gives it.

1. When `git check-ignore .claude/worktrees/x` knows no rule, write `*` to
   `.claude/worktrees/.gitignore`, which hides itself too: the agents' worktrees
   go there. Mark each phase building and commit the marks when Git tracks the
   plan. `HEAD` is then `<sha>`.
2. Dispatch one `general-purpose` agent a phase, in one message, in the
   background, with `isolation: "worktree"`; name no model unless the plan
   does. Each prompt says:
   - the plan's absolute path, its phase, and the rules in dforge:using-dforge;
   - first `git switch -c dforge-phase/<piece>/p<n> <sha>`, and prove that
     `HEAD` is that commit: the worktree may start from another;
   - then the project's install and the ignored files the plan names;
   - its own ports and data;
   - commands run in the foreground, with a time limit;
   - no edit to the plan, no push, everything worth keeping committed;
   - end with the branch, the check's result and the decisions made.
3. As each reports, merge its branch with `--no-ff` and run its phase's check on
   the merged code. Then put `(done)` on its heading and its decisions in the
   Log, in a commit after the merge when Git tracks the plan. Then `git worktree
   remove` its folder, and `git branch -d` its branch and the `worktree-agent-…`
   one the host made with the folder.
4. A phase that fails its check goes back to its agent once; after that build it
   yourself. On a conflict, `git merge --abort`, then do that merge by hand.
5. After the last merge run the project's build and every check of the group
   once: phases that share no file can still break each other. Hand off only
   after the whole group.
