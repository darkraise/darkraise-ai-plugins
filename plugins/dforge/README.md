# dforge

Plan, mock up, build and verify. dforge puts the effort at the two ends of a
piece of work: a good plan going in, a verified result coming out. The build
between them is the session's, under a short set of rules. No scripts and no
ledgers: the skills are plain Markdown and work in any agent that reads skills.
On Claude Code a read-only [cockpit](#cockpit) shows the plan in hand.

## The four steps

| Step | Skill | What happens |
|---|---|---|
| Plan | `dforge:planning` | Read the code; write one short plan: the owner's asks, numbered; design decisions with recommendations; questions for the owner; phases, each with a short check; acceptance per ask; the long gates. One reviewer reads it through every lens (requirements, design, feasibility, verification, plus risk and UI when they apply), one judge rules on the findings, and a further round goes only to a lens the judge names; the owner approves once. |
| UI mockup | `dforge:ui` | When there is a user interface: mockups of each screen in each state, with the interactions written beside them, approved with the plan, and a way to drive the finished app without a person. |
| Build | rules in `dforge:using-dforge` | Phase by phase: test first where cheap, the general behaviour, the simplest code, only what the phase needs, short checks during the build, decisions noted in the plan's log. |
| Verify | `dforge:verifying` | Independent review of the diff against the plan and a judge; the full suite and other gates once; every UI flow driven in the running app and compared with its mockup; a report that gives every asked item a row: done and checked, not verified, or a gap. |

Also `dforge:debugging` (root cause before a fix) and `dforge:handoff`: a long
build runs as a chain of fresh sessions, each ending at a phase boundary with
a handoff note next to the plan, and the next resuming from it, rather than
one session filling its context.

## Cockpit

On Claude Code, dforge has a read-only pane over the plan in hand.
`/dforge:cockpit` opens or closes it, and `/dforge:cockpit settings` opens its
settings. By default it opens at every session start; below 144 columns it
waits until the terminal is wide enough or you open it.

It reads the plans folder under the repository root (`docs/plans`,
`docs/dforge/plans` or `plans`, or the folder you set) and draws six cards:

| Card | What it shows |
|---|---|
| Plan | The title, the path, the asks, the panel's result and the approval date. |
| Phases | Each phase as done ✓, current ▸ or to come ·, from the `(done)` the build adds to a finished phase's heading, and the session that holds the current one. |
| Handoff | The plan's handoff note: its next step and its counts. Past the handoff line, the phase to hand off at. |
| Verify | The report `<plan>.verify.md`: the asked items by result, and the gates. |
| Log | The plan's last three decisions. |
| Context | The context against the handoff line at half the window, the compaction point, and the usage limits. |

With several plans, `[` and `]` step through them, plans with a handoff note
first. A card's title folds it; `s` opens the settings, `r` reads again. The
settings choose the cards shown, the usage limits, when it opens at start
(Always, With a plan, Never) and the plans folder. The pane lists and reads
files and asks the session for its usage: it writes no file and runs no
process. Codex loads the skills alone.

## Install

```
/plugin marketplace add darkraise/darkraise-ai-plugins
/plugin install dforge@darkraise
```

## Upgrading from 5.x

dforge 6 keeps the plan, the UI work and the verification and drops the
machinery around the build. Removed: every script (`task-brief`, `task-close`,
`task-step`, `review-route`, `plan-lint`, `next-step`, gates, suite runs and
the rest), the SDD ledger, per-task reviews, scored tasks and depth routing,
auto runs, the cockpit pane and its notifications, the darkmem sync, roadmaps,
registers, feature workspaces and worktree management, settings, `doctor`,
`migrate`, the Codex and Antigravity session tooling, and 21 skills. A 5.x
`.dforge/` folder is left alone and ignored; delete it when you like. Old plans
still read as plans: give their asks and acceptance to `dforge:verifying`.
dforge 6.1 adds a new, read-only [cockpit](#cockpit), with none of 5.x's
machinery behind it.

For a lighter workflow with a CLI and a HUD, see dflow in this marketplace.
