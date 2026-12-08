# Session budget

The numbers and rules behind dforge's handoffs.

The goal is a finished plan. The budget only keeps a session clear of
auto-compaction: a session stops for a `handoff` verdict or a hard stop below,
never earlier.

## Numbers

| Item | Value | Source |
|------|-------|--------|
| Handoff budget | The compaction point minus 140,000: min(`autoCompactWindow`, model window) × 93% − 140,000, so 465k at a 650,000 window, and never below a fifth of that window, so 20k at 100,000; `DFORGE_BUDGET` overrides, then the `handoffTokens` setting | Owner ruling, 2026-09-19 |
| Final-phase limit | 85% of min(`autoCompactWindow`, model window): 553k at a 650,000 window, 680k at 800,000; `DFORGE_BUDGET` does not move it. Only relaxed mode measures against it | Owner ruling, 2026-10-02; strict mode revised 2026-10-29 and 2026-11-26 |
| Hard limit | min(task budget × 1.25, compaction point − 40,000), never below the task budget: 375k at a 300,000 budget and an 800,000 window. In strict mode the last 2 tasks, the final phase, the plan after the spec and finishing end there | Owner ruling, 2026-11-26 |
| Relaxed handoff | With the `handoffMode` setting at `relaxed`, a plain task is measured against the final-phase limit and the line reads `budget (relaxed)`; the pinned budget then has no effect. A worst-case fix loop late in such a session may compact, and the compaction snapshot carries it on | Owner ruling, 2026-10-12 |
| Plan after the spec | Strict: measured against the hard limit, `ok` below it and `handoff` at or past it. Relaxed: 150% of the task budget (`DFORGE_BUDGET` included), capped at the final-phase limit: 680k at an 800,000 window with the budget pinned at 465,000 | Owner ruling, 2026-10-10; revised 2026-11-26 |
| Tail | Strict: the last 2 tasks and the final phase are measured against the handoff budget and say `ok` past it only below the hard limit, so the plan finishes in the session past its budget; at or past the hard limit they say `handoff`. Finishing is measured against the hard limit (`context-size --finish`). Relaxed: the tail and the final phase are measured against the final-phase limit, a tail task past it hands off, and finishing never hands off | Owner rulings, 2026-10-10 and 2026-10-29 (strict mode never handed off there); revised 2026-11-26 |
| Model window | The cockpit's session state file first (`~/.claude/dforge/sessions/state/<sid>.json`); else 1,000,000 for any Fable 5, Opus 5 or Sonnet 5 model and 200,000 for Haiku; any other model has no window, never a guessed 1,000,000 | Claude API model table, cached 2026-06-24; Opus 5.5 from its launch notes; Sonnet 5.5 from the model table and a CLI probe, 2026-09-29 |
| `autoCompactWindow` | Claude Code's own setting, read from `settings.json`; unset, the model window applies. One worked example, 800,000 with `DFORGE_BUDGET` pinned at 465,000, is under A larger compaction window below | Claude Code settings |
| Where auto-compaction fires | About 93-96% of the window: 467k, 467k and 479k observed at 500,000 | Inference from three transcripts |
| Hook output cap | 10,000 characters; longer output becomes a file reference | Claude Code hooks reference |
| Skill bodies after compaction | First 5,000 tokens per skill, 25,000 in total, oldest dropped | Claude Code context-window docs |
| Codex | Hand off every 3 tasks, or after a task that needed 3+ fix rounds | The measured line does not override it |

The budget sits below the point where compaction fires by one task's worst
growth — a controller adds about 140k across a long fix loop — so a task that
starts under budget always finishes before compaction.

The tail trades that margin for a session. A fresh session reloads its system
prompt, tools and the durable record before it does anything, which costs more
than finishing one or two tasks and the final phase here. So in strict mode the
last two tasks and the final phase keep the handoff budget as their limit but
hand off only at the hard limit: below it their lines say `ok` past the
budget, and the plan finishes here. In
relaxed mode they measure against the final-phase limit instead. Either way, a
worst-case fix loop late in the plan may compact the session, and the
compaction snapshot below carries it on. `scripts/lib/context.sh`
reads `autoCompactWindow` from the user, then the project, then the local
`settings.json` (the last that sets it wins, as in Claude Code; project files
only when `CLAUDE_PROJECT_DIR` is set) and the model from the transcript, so
the budget follows either when they change. The model's window comes from the
cockpit's session state file (`scripts/lib/session-state.sh` `ss_window`), else
from the table above; a model the table does not list, with no state file,
reads `unknown` (the window is never guessed at 1,000,000). The script's budget
agrees with the cockpit's only while that state file is present.

## The budget line

```
budget: 312k of 465k (67%) — ok — source: record
budget: 470k of 465k (101%) — handoff — source: record
budget: unknown — unknown — no transcript found
budget: 300k measured — unknown — the model's window is unknown
budget: 300k of 232k (129%) — handoff — source: record, window session file
budget (last task): 512k of 465k (110%) — ok — source: record
budget (finishing): 352k of 375k (93%) — ok — source: record
budget (relaxed): 512k of 680k (75%) — ok — source: record
```

On a Codex host the line reports a measured number and no verdict:

```
budget: 187k measured — unknown — source: rollout
budget: unknown — unknown — no usage entry in <path>
```

`source: rollout` is the session's own Codex rollout, found under
`${CODEX_HOME:-~/.codex}/sessions` by its recorded working directory. Only an
interactive rollout counts: a Codex review run started by a Claude controller
records that controller's directory, so selecting it would replace a live Claude
session's verdict. Where a Claude transcript and a rollout both match, the more
recently written one is the live session.

The verdict stays `unknown` because no Codex budget has been set yet, so the
count rule below still decides when a Codex session hands off.
`DFORGE_BUDGET` does not apply to a rollout measurement.

Each measurement, on a Codex or a Claude host, appends a row to
`<primary checkout>/<state>/sdd/budget-log.tsv`, and
`scripts/context-size --observations` prints it back as the growth between
consecutive task briefs within each session, followed by one `span` line per
session (`<session>  span  40k -> 31k`) — the data a later phase needs to set the
budget. A negative delta is a compaction, reported as `compacted` rather than a
number.

`source` is `record` (the SessionStart hook's session record, this session's
own when `CLAUDE_CODE_SESSION_ID` is set, else the directory's), `record?` (the
directory's record, and a newer transcript exists in the same directory or the
record names another session: two sessions may share it) or
`guessed` (no record; the newest transcript for the directory) or, on a Codex
host, `rollout` (the session's own rollout file). `, window session file`
follows it when the cockpit's state file gave the window. A line whose budget
cannot be computed (the window is unknown and no pinned task budget applies)
names no budget: `unknown — unknown — <reason>` when the size is unknown too,
`<t>k measured — unknown — the model's window is unknown` when it is not.
`unknown` is never a reason to stop, in an auto run either: carry on, as
dforge:executing-plans and auto-run.md §The budget line say. The session still ends at §Stops and, on Codex, on the
count rule.

`scripts/task-brief` and `scripts/review-package` print it as their last line,
so checking before every task and every review costs no extra request.
`scripts/context-size` prints it on demand (exit 0 ok, 5 handoff, 3 unknown);
`scripts/repo-audit` includes it. Only the verdict matters: a high percentage
under `ok` is not a reason to stop.

## Checkpoints

- **executing-plans:** the budget line on every `task-brief`; then
  `context-size --final` after the last `Task N: complete` line.
- **The tail:** every budget line printed for the plan's last two tasks
  (counted from the ledger's complete lines) — the brief, `review-package` and
  the `task-step` digests — reads `budget (last 2 tasks)` or
  `budget (last task)` (`context-size --tail R`). Once every task is complete
  they read `budget (final)`. In strict mode both hand off only at the hard
  limit.
- **Finishing:** `context-size --finish` at entry, outside an auto run. Strict
  mode measures against the hard limit and says `handoff` at or past it;
  relaxed mode never hands off. Below it, once the final review is clean,
  finishing runs in the same session. In an auto run it runs in a session of
  its own ([auto-run.md](auto-run.md) §Finishing).
- **Acting on `handoff`:** finish the task in flight through its
  `Task N: complete` line, then hand off. Start no new task.
- **brainstorming:** `context-size --plan` once, after the spec is committed.
  Below its limit the plan is written in the same session. In an auto run it
  does not run: `scripts/auto-run phase plan` prints that line.
- **Anywhere:** `context-size` when in doubt.

## Stops

- **Hard:** the plan is saved. It launches the execution model the Execution
  line names. writing-plans runs
  dforge:handoff once the plan is reviewed. A light plan of 1-3 tasks is no
  stop when `scripts/context-size` says `ok` after handoff steps 0-4: it
  continues in this session, as dforge:handoff says. A light plan of 4 or more
  tasks, or one whose budget is not `ok`, stops. In an auto run the plan saved
  is no stop: the cockpit clears the session and starts execution
  ([auto-run.md](auto-run.md) §The switch).
- **No stop below the hard limit:** the last task completing. The final
  review and finishing follow in the same session while
  `context-size --final` says `ok`, and a task budget line saying `handoff`
  inside the final phase does not stop it. In strict mode `--final` and
  `--finish` say `handoff` at the hard limit: finish the step in hand, then
  hand off, and the next session resumes the final phase from the ledger.
  Relaxed mode never hands off there: when the context fills,
  Claude Code's own compaction is the backstop, and the execution skill's
  After compaction steps resume the final phase from the ledger.
  In an auto run finishing clears the session first.
- **Budget:** a `handoff` verdict at any checkpoint.
- **Red suite at finishing:** dforge:finishing-a-development-branch Step 1
  hands off with the repair as the next action.
- **Codex:** the count rule above.

Every stop runs dforge:handoff.

## A larger compaction window with the same task budget

To give the final phase more room without lengthening task sessions, raise
`autoCompactWindow` and pin the task budget, in the active `settings.json`:

```json
{
  "autoCompactWindow": 800000,
  "env": { "DFORGE_BUDGET": "465000" }
}
```

Tasks then still hand off at 465k, the last tasks and the final phase run on
past it up to the hard limit (581k), and compaction fires at about 744k.

## Auto run

While an auto run is bound to the session ([auto-run.md](auto-run.md)), every
budget line is the attended one above: the same label, limit, verdict and
exit status for the same kind, in strict and in relaxed mode. A run never
compacts on its own account; on `handoff` it finishes the step in hand and
hands off, in every phase. Two things are the run's own:

- **The early boundary.** In `execute`, the plain task line `task-close` and
  `task-brief` print says `handoff` from its limit minus 20% of the task
  budget (240k at a 300k budget), so the handoff falls between two tasks.
  A `--tail R`, `--final`, `--plan` or `--finish` line has none.
- **The cockpit performs the clear and the resume.** After dforge:handoff,
  the session runs `scripts/auto-run clear` and ends on `Auto run: clearing`;
  the cockpit clears it and submits the handoff's first prompt
  (auto-run.md §Clears). The third such clear in a row without a completed
  task, or outside `execute` without progress, stops the run.

`auto-run phase plan`, `phase execute`, `phase final`, `task-complete` and
`ruling add` print the budget line last, with the kind of the run's phase. A
compaction is counted and changes nothing else (auto-run.md §After a
compaction). Finishing runs in a session of its own.

## Idle

After more than an hour idle the one-hour prompt cache is cold: the next
request re-writes the whole context at twice the input price. Start a fresh
session from its handoff rather than continuing (Claude Code also offers
"Resume from summary" in that case), and hand off before a planned break.

While the session waits on background work outside an auto run, the cockpit
keeps the cache warm: after `keepWarm` minutes (default 50, 0 off) with no
main turn, it submits a one-line prompt that the session answers with
`Still waiting.`, at most six in a row. A turn of any other origin starts the
count again. Set `keepWarm` to 4 on the five-minute cache. A wait inside a
live turn cannot be kept warm, and in an auto run the reconcile prompt
already gives the session a turn every 20 minutes. No prompt goes while the
prompt box holds a draft.

## After compaction

The SessionStart hook appends a compaction snapshot (`scripts/lib/snapshot.sh`):
the handoff's next step, ledger tails and rulings, the files the session
edited, the owner's last three prompts and background agent and command ids.
Trust it, the ledger and `git log` over the summary. The long execution skills
open with an "After compaction" block because only their first 5,000 tokens
come back.

## Compact Instructions for CLAUDE.md

Claude Code re-reads the project-root CLAUDE.md after compaction and uses a
"Compact Instructions" section to shape the summary. Paste this into it:

```markdown
# Compact instructions

Preserve verbatim: the worktree path; the plan, ledger and handoff paths; the
current HEAD; every owner constraint and prohibition; every open question; and
`Ruling:` lines, keeping rulings only for the task in flight and plan-wide
rulings. Give one line per finished task, or point to the ledger. Name the
task in progress and its fix round. Keep the summary to at most 1,500 words.
```

`scripts/repo-audit` reports whether the section is present.
