# A review without the reviewers

`dforge:judge-fable`, `dforge:judge-opus` and `dforge:judge-sonnet-high` are agents of
the Claude Code plugin. When one is refused there, or its model is at its limit,
`dforge:judge-opus` reads in its place at once, and for Opus an agent as in 1: no
review waits for a limit or is left out.

Codex and other hosts load the skills, and Codex dforge's run hooks. The plan and the
diff are reviewed there all the same:

1. **The host can start an agent.** Dispatch a fresh general agent on the
   strongest model there is, with the instructions that the skill gives the
   reviewer: [panel.md](panel.md) and the lenses for a plan,
   [reviewer.md](../verifying/reviewer.md) for a diff and for screens. Tell it that it
   only reads: it edits nothing, never commits, stashes or switches the branch, and
   answers with its findings. It searches only in the checkout and the folders you
   name, ends a command that runs over a minute and starts nothing in the background.
   Until it has answered, change no file of the checkout but in `evidence/`, not
   through a shell either. The judge is a second fresh agent under the same rules,
   never the first one again and never you.
2. **The host has no agents at all.** Do the pass yourself, as a pass of its own
   after the writing is done: read the plan or the diff again from the top,
   through one lens after another, and write each finding down before you fix
   any. Then go through the findings as the judge, with a reason for each that
   you refute.

Say who reviewed. The plan's `**Panel:**` line, or the report's Review part, names
each seat that read, or the model in its place. In the second case it says
`self-reviewed`: the owner then knows that no second reader has seen it.
