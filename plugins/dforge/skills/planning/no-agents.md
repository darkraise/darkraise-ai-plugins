# A host without the reviewers

`dforge:judge-fable` and `dforge:judge-opus` are agents of the Claude Code
plugin. Codex and other hosts load the skills, and Codex dforge's run hooks.
The plan and the diff are reviewed there all the same:

1. **The host can start an agent.** Dispatch a fresh general agent on the
   strongest model there is, with the instructions that the skill gives the
   reviewer: [panel.md](panel.md) and the lenses for a plan,
   [reviewer.md](../verifying/reviewer.md) for a diff. Tell it that it only
   reads: it edits nothing, commits nothing and answers with its findings. It
   searches only in the checkout and the folders you name, ends a command that
   runs over a minute and starts nothing in the background. Until it has
   answered, change no file of the checkout but in `evidence/`, not through a
   shell either. The judge is a second fresh agent under the same rules, never the first one again
   and never you.
2. **The host has no agents at all.** Do the pass yourself, as a pass of its own
   after the writing is done: read the plan or the diff again from the top,
   through one lens after another, and write each finding down before you fix
   any. Then go through the findings as the judge, with a reason for each that
   you refute.

Say who reviewed. The plan's `**Panel:**` line, or the report's Review part,
names the model in the place of the seat in the first case. In the second it says
`self-reviewed`: the owner then knows that no second reader has seen it.
