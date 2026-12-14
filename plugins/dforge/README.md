# dforge

Plan, mock up, build and verify. dforge puts the effort at the two ends of a
piece of work: a good plan going in, a verified result coming out. The build
between them is the session's, under a short set of rules. No scripts, no
ledgers, no hooks: the skills are plain Markdown and work in any agent that
reads skills.

## The four steps

| Step | Skill | What happens |
|---|---|---|
| Plan | `dforge:planning` | Read the code; write one short plan: the owner's asks, numbered; design decisions with recommendations; questions for the owner; phases, each with a short check; acceptance per ask; the long gates. A panel of lens reviewers (requirements, design, feasibility, verification, plus risk and UI when they apply) and one judge review it; the owner approves once. |
| UI mockup | `dforge:ui` | When there is a user interface: mockups of each screen in each state, with the interactions written beside them, approved with the plan, and a way to drive the finished app without a person. |
| Build | rules in `dforge:using-dforge` | Phase by phase: test first where cheap, the general behaviour, the simplest code, only what the phase needs, short checks during the build, decisions noted in the plan's log. |
| Verify | `dforge:verifying` | Independent review of the diff against the plan and a judge; the full suite and other gates once; every UI flow driven in the running app and compared with its mockup; a report that gives every asked item a row: done and checked, not verified, or a gap. |

Also `dforge:debugging` (root cause before a fix) and `dforge:handoff`: a long
build runs as a chain of fresh sessions, each ending at a phase boundary with
a handoff note next to the plan, and the next resuming from it, rather than
one session filling its context.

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

For a lighter workflow with a CLI and a HUD, see dflow in this marketplace.
