---
name: status
description: Use when asked where the work stands, what to do next, whether a plan is done, or for a checkpoint - reports the active plan, the board, gates, review and exactly one next step. Writes nothing.
---

# Status

State now (run `dflow status` if nothing follows):

!`node "${CLAUDE_PLUGIN_ROOT}/bin/dflow" status`

Report it to the owner: the outcome first, then the one step on the `Next` line. Add a `Check`, `Blocked` or `Carried` line only if one is printed: a carried plan shipped unreviewed, and a later plan of its milestone, or the final, reviews it. Do not start the next step unless asked.

For more, on request:

- `dflow plans --conflicts`: open plans in every worktree, and whether two of them touch the same files.
- `dflow ship --check`: each condition of the definition of done that is unmet.
- `dflow doctor`: doc budgets, dead path references, the board and open plans, and a board Note that disagrees with its plan's header.
- `dflow cost`: the plan's token use by phase and model.
