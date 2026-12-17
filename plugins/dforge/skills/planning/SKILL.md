---
name: planning
description: Use before building anything that is more than a small, obvious change - reads the code, writes one short decisive plan with numbered asks, design decisions and how each ask will be checked, runs one reviewer through every lens and a judge, and gets one approval.
---

# Planning

One document per piece of work, sized to it: a feature gets a page, a
product a few pages. Write it with [plan-template.md](plan-template.md) as
`plan.md` into the work's folder, `docs/dforge/work/<date-time>-<short-name>/`:
its design's, or a new one ([work-folder.md](../using-dforge/work-folder.md)).

## 1. Read first

If the work has a `design.md`, look first for a `plan.md` in the same folder of
the other worktrees (`git worktree list`). One there means it is planned: say
where and stop.

Read the code and docs the work touches before you write a line: what exists,
what can be reused, what blocks the ask. The plan's first section says it. When
the work is on a game, read dforge:game-development-studio before the acceptance
lines.

## 2. Write the plan

- **Asked.** The owner's items, numbered, in their words. What is not settled
  yet goes to dforge:brainstorming first; after it, start from its `design.md`,
  and set its `**Status:**`: `planned — plan.md`, or as "The status" there says.
  Nothing in the plan that no item asks for; no item without a phase.
- **Design decisions.** Each with your recommendation and its reason. Name the
  honest constraints (what the tools or APIs cannot do) here, not after the
  build.
- **Decisions for the owner.** Only what is theirs: scope, money, taste,
  external accounts, irreversible choices. Each with your recommendation.
- **Phases.** In build order. Each names the files or areas it changes and the
  check that ends it, of a minute at most.
- **Sessions.** Group the phases into sessions, each small enough to read,
  build and check in a fresh context; Verify is often one of its own. A session
  ends with a handoff note (dforge:handoff).
  Propose `phases 2-4 in parallel` only where dforge:using-dforge's
  parallel.md, "When", allows it.
- **Acceptance.** One line per asked item: how the finished result will show it
  is met, as a test, a command, a flow driven in the running app, or a demo for
  the owner. Mark UI lines `UI`.
- **Gates.** The long checks Verify runs once, each with a time budget: those
  that the files the work changes and the project's rules call for, not every
  suite there is. One that CI runs on the push is listed as `on CI`.

When the work has a user interface, run dforge:ui now: the mockups belong to
the plan.

## 3. The panel

Review the plan before the owner sees it. Dispatch one reviewer
(`dforge:judge-fable`) with the plan's path and [panel.md](panel.md), naming
the lenses it reads the plan through, one after another: `requirements`,
`design`, `feasibility`, `verification`, plus `risk` when the work touches
security, data, money or a migration, and `ui` when it has a user interface.
Where the host has no such agent, read [no-agents.md](no-agents.md).

Then one judge (`dforge:judge-opus`) reads every finding against the plan and
the code, merges duplicates, and rules each confirmed or refuted with a
reason. It raises no finding of its own, and names any lens the review left
too thin for what the plan risks.

A further round is the exception: one reviewer for the lenses the judge named, or
for a fix that reshaped the plan, with only those.

Fix the plan for each confirmed finding. When a fix changes more than a few
lines, send the judge the changed lines once more. Add one line under the
title: `**Panel:** <lenses>; judge <seat>; <n> confirmed and fixed, <m>
refuted`.

## 4. One approval

Give the owner the plan's path and a short summary: the asks, the main
decisions, the questions for them, the confirmed findings and their fixes. Ask
the questions in the same message, and end it with the question "Do you approve
the plan?" Approval covers the whole plan; record it as `**Approved:** <date>`.

## 5. How to build it

Once the plan is approved, ask one question before any build work, in the
host's question dialog: header `Build`, the question `How should <the plan's
path> be built?`, and these options, each with the whole text below as its
description, no clause left out:

- `Auto run`: fresh sessions one after another to the verification report,
  with no more questions. Its rules are never to push or merge, and to take
  the recommended option on a choice that is the owner's and report it. It
  waits at each prompt the permission mode raises, and under
  `bypassPermissions` only its rules stop a push or a deletion. This
  conversation is cleared first.
- `This session`: build here, with the owner.
- `New session`: build with the owner in a clean conversation.

Beside it ask, header `Where`, `Where should <the plan's path> be built?`:
`This checkout`, or `New worktree`, recommended when the checkout has
uncommitted changes. Leave it out in a linked worktree and outside Git. When
another plan is in the way (work-folder.md, "Start a build"), say which and offer
`New worktree` and `Not now` alone, in a linked worktree too. On `Not now`
nothing starts. For a worktree take the steps of [worktree.md](worktree.md) first.

Put the recommended one first: `Auto run` for a plan of more than one session,
else `This session`. The text says nothing of the handoff limit: every session
finds it by itself.

The cockpit carries out `Auto run` and `New session`, and says so in a line
under this skill: after either answer, end the turn. Without the cockpit's
line, leave `Auto run` out, and on `New session` give the owner `Build <the
plan's path> (dforge:using-dforge).` to start it with. On `This session`, and
where nothing can be asked, build under the rules in dforge:using-dforge.

## Red flags

- A phase that delivers no asked item, or an asked item no phase delivers.
- An acceptance line that says "works" with no way to see it.
