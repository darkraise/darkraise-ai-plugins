# The Ruling Seat

Judgment about the plan, the spec or a finding belongs to the ruling seat, not
to you, whatever model you run on. It reads the whole plan, the spec,
`amendments.md` and the ledger; you read the header and one brief at a time. It
and risk-3 task reviews are all this mode dispatches before the final review.

**Rulings, not stalls.** Decide the mechanical problems yourself - a missing
directory, a tool failure, a plan that is silent where you need
an answer - and record each in the ledger as `Ruling: <what you decided> —
<why> — <what it costs if wrong>`, said aloud. Everything that needs judgment
about the plan, the spec or a finding goes to the ruling seat, which reads the
whole plan and the spec you never read. A wrong ruling costs rework your human
partner can see and undo; a session parked on a question costs their whole day
and buys nothing.

**When.** These points arise in this mode:

| Kind | Decision point |
|---|---|
| `preflight` | Once, before Task 1, when `plan-header.md` ends with a `**Heavy:**` line (Setup) |
| `blocked-plan` | The plan is wrong and no path forward is a mechanical choice |
| `plan-conflict` | A final-review finding, or a risk-3 task's review finding, that conflicts with what the plan's text requires, or is labelled plan-mandated |
| `cannot-verify` | A risk-3 task's `cannot-verify:` digest line |
| `breaker` | A task's findings or verifications still open at its cap: a reviewed task's after round 2/2, your own task's after `fix round 3/3` |
| `final-residual` | Findings still open after the final review's one fix wave |

`preflight` arises only for a plan with a heavy task.

**How.** Write `<workspace>/rulings-<point>-<task>.md` - `<task>` is the task
number the items concern, or `plan` for a plan-level point, so a recurring
point never overwrites an earlier file - listing each item: an id, its kind,
its task, and the paths it needs, with the findings copied verbatim. Run
`scripts/review-route PLAN_FILE --ruling <kind> [<task> ...]` and dispatch the
`primary` it prints with
[ruling-prompt.md](../../../reference/prompts/ruling-prompt.md),
expanding its placeholders. Its `[REPORT_FILE]` is
`<workspace>/rulings-<point>-<task>-report.md`. The seat writes its report
there and replies in at most 10 lines;
read only its `## Verdict` section
(`awk '/^## / { on = ($0 == "## Verdict") } on' <report>`), never the rest.
Items of several kinds at one point share one
dispatch, and `<kind>` is then one comma-separated list; the route prints
`dforge:judge-sonnet-high` when every kind is `cannot-verify` and no task it
names is risk 3, and `dforge:judge-opus` otherwise. A reviewed task's
cannot-verify item that a `check identity:` or
`check attribution:` line of `scripts/task-step review` answers `clean` goes to
no seat: log
`Task <N>: Ruling: cannot-verify — settled by task-step check <name> — none`.
On any exit 2, dispatch
the seat `scripts/seat-floor --kind ruling dforge:judge-opus` names and say why,
quoting its message - except on a
native host, where `review-route --ruling` exits 2 on every native plan and the
seat is the native judge named in Select the host first.

**In an auto run on Claude Code,** a ruling the route gives to
`dforge:judge-opus` goes to an API-billed judge first, as
[auto-run.md](../../../reference/auto-run.md) §Rulings rung 2 says: write
the seat's prompt to a file and run, as a background Bash call with
`timeout` 2520000,

    scripts/run-api-judge --prompt <file> --report <the report file> --cwd <the worktree> [--add-dir <dir>]...

with one `--add-dir` for each directory outside the worktree the prompt
points at. End the turn, and change nothing in the worktree until it ends.
Exit 0: the report is the seat's verdict. Exit 3, or any other exit:
dispatch the seat as below. When `scripts/auto-run status` prints
`api rungs: off`, dispatch the seat at once. A ruling whose route prints a
raised seat, a `preflight` ruling, the fresh
dispatch after `plan-amend` rejects an AMEND, and a Header amendment's
confirmation skip it and go to the seat directly.

**Carry out each verdict**, and copy its `Ruling:` line into the ledger
verbatim:

- **CONFIRMED-GAP** - the finding is real. For a task you implement, make
  the smallest fix the ruling names. A CONFIRMED-GAP whose fix you attempt and fail counts toward the task's fix cap, and at the cap the task goes to the breaker. A risk-3 task's gap enters that
  task's session review loop; at the breaker it is logged
  `Task <N>: Ruling: <finding> — <ruling>` and carried into the next dependent
  task (with none, the next task in plan order; after the last task, the
  final review), as [delegated-task.md](../../../reference/delegated-task.md)
  §5 completes it.
- **PARK** - log `Task <N>: parked — <finding> — Ruling: <why>`; the code
  stands.
- **AMEND** - run
  `scripts/plan-amend PLAN_FILE --report <workspace>/rulings-<point>-<task>-report.md --id A<k>`,
  `A<k>` being the item's `Amendment:` line; never copy the entry by hand. On `amended: A<k> …`, write the amendment ledger line; your next
  `task-brief` carries the amendment. On `rejected: …`, make one fresh seat
  dispatch carrying the report path, the entry's id and the rejection output;
  a second rejection is BLOCKED. A Header amendment is confirmed by a second, independent dispatch of the seat
  `scripts/seat-floor --kind ruling dforge:judge-opus` names,
  before `plan-amend` runs; log it as the `Ruling: amendment A<k> (Header)`
  ledger line.
- **BLOCKED** - log `Task <N>: BLOCKED — ruling seat — <decision>`, name it in
  your final message, and stop.

Never soften, merge or second-guess a verdict. If you think the seat is wrong,
carry the verdict out anyway: the ledger line is where your human partner sees
it.

**When no subagent facility exists at all**, the seat is unreachable. Rule
yourself, write `Task <N>: Ruling: (unseated) <item> — <decision> — <cost if
wrong>`, and say it aloud; list every unseated ruling for the final reviewer. A
visible ruling your human partner can rework beats a session parked on a
question. On Claude Code and on a native host this never fires - if it does, check
whether you are in the mode and on the host you think you are.
