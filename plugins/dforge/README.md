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
| Verify | `dforge:verifying` | Independent review of the diff against the plan and a judge, fixing what is Medium or worse and listing the rest; the full suite and other gates once; every UI flow driven in the running app and compared with its mockup; a report that gives every asked item a row: done and checked, not verified, or a gap. |

Also `dforge:debugging` (root cause before a fix) and `dforge:handoff`: a long
build runs as a chain of fresh sessions, each ending at a phase boundary with
a handoff note next to the plan, and the next resuming from it, rather than
one session filling its context.

## Cockpit

On Claude Code, dforge has a read-only pane over the work in hand.
`/dforge:cockpit` opens or closes it, and `/dforge:cockpit settings` opens its
settings. By default it opens at every session start; below 144 columns it
waits until the terminal is wide enough or you open it.

It reads the plans in `docs/dforge/plans` under the repository root, the folder
the planning and handoff skills write to, and draws four cards in this order:

| Card | What it shows |
|---|---|
| Account | The account's plan and email, the model and effort, Remote Control, the config folder, and the usage limits with their reset times. |
| Context | The context window as a bar, with the handoff budget (┃) and, while auto-compaction is on, its point (◆); past the budget with a plan in flight, the phase to hand off at; the session's tokens in, the share the prompt cache served, and out, subagents included. |
| Plans | The plan in hand: its title, path, asks, panel and approval; under a rule, its phases as a bar, from the `(done)` the build adds to a finished phase's heading, and the session that holds the current one; under another rule, its handoff note; and once it is verified, the report `<plan>.verify.md`: the asked items checked as a bar, what is not verified or missing, and the gates. |
| Repo | The repository's name, branch, unpublished commits and changes by state, read by the session itself, in a trusted workspace only. |

Each kind of row has its own icon and colour, dark or light by the session's
theme; a usage bar warms from green to red, a progress bar goes from blue to
green, and every state also has its own glyph or word. The pane never holds the
session: it reads after a turn has ended and beside the model's requests.

With several plans, `[` and `]` step through them, plans with a handoff note
first. A card's title folds it; `s` opens the settings, `r` reads again. The
settings choose the cards shown, the usage limits, the handoff budget and when
the pane opens at start (Always, With a plan, Never), and show the plans
folder, which is fixed. Plans left in `docs/plans`, dforge 6.0's default, are
counted but not shown: `git mv` them to `docs/dforge/plans`.

The handoff budget is the share of the context window past which a session
hands off at its next phase end: half by default, 20% to 90% in steps of 5%
(`-` and `+` in the settings), held one step under the compaction point. The
cockpit tells the model, with the pane open or closed: a note when the budget
is not half, and one reminder when the context passes it while a plan is in
flight (approved, no report, and a phase done or a handoff note). What it told
lasts with the conversation, so a resume does not repeat it.

The pane lists and reads files and asks the session for its usage and the
repository's status: it writes no file and runs no process. Codex loads the
skills alone.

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
