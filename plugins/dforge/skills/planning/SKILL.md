---
name: planning
description: Use before building anything that is more than a small, obvious change - reads the code, writes one short decisive plan with numbered asks, design decisions and how each ask will be checked, runs one reviewer through every lens and a judge, and gets one approval.
---

# Planning

One document per piece of work, sized to it. Write it with [plan-template.md](plan-template.md) as
`plan.md` in the work's folder, `docs/dforge/work/<date-time>-<short-name>/`:
its design's, or a new one ([work-folder.md](../using-dforge/work-folder.md)).

## 1. Read first

If the work has a `design.md`, look first for a `plan.md` in the same folder of
the other worktrees (`git worktree list`). One there means it is planned: say
where and stop. A design with a `## Roadmap` is planned one part at a time, as
[parts.md](parts.md) says.

Read the code and docs the work touches: what exists, what is
reusable, what blocks the ask; the plan's first section says it. When
the work is on a game, read dforge:game-development-studio before the acceptance
lines.

## 2. Write the plan

- **Asked.** The owner's items, numbered, in their words. What is not settled
  yet goes to dforge:brainstorming first; after it, start from its `design.md`,
  and set its `**Status:**`: `planned — plan.md`, or as "The status" there says.
  Nothing in the plan that no item asks for; no item without a phase.
- **Design decisions.** Each with your recommendation and its reason. Name what
  the tools or APIs cannot do here, before the build.
- **Decisions for the owner.** Only what is theirs: scope, money, taste,
  external accounts, irreversible choices. Each with your recommendation.
- **Phases.** In build order. Each names the files or areas it changes and its
  closing check, of a minute at most. A phase for the owner to try the
  product takes [try-it.md](../using-dforge/try-it.md).
- **Sessions.** Group the phases into sessions, each small enough to read,
  build and check in a fresh context, ended by a handoff note
  (dforge:handoff); Verify often has its own. On Claude Code phases are
  built in order: propose no `in parallel` group; elsewhere `phases 2-4
  in parallel` only where dforge:using-dforge's parallel.md, "When", allows it.
- **Acceptance.** One line per asked item: how the result will show it is met:
  a test, a command, a flow driven in the running app, or a demo for
  the owner. Mark UI lines `UI`.
- **Gates.** The long checks Verify runs once, each with a time budget: those
  the files the work changes and the project's rules call for, not every suite.
  One CI runs on the push is listed as `on CI`.

When the work has a UI, run dforge:ui now: the mockups belong to
the plan.

## 3. The panel

Dispatch one reviewer
(`dforge:judge-fable`) with the plan's path and [panel.md](panel.md), naming
the lenses it reads in turn: `requirements`,
`design`, `feasibility`, `verification`, plus `risk` when the work touches
security, data, money or a migration, and `ui` when it has a UI.
Where the host has no such agent, read [no-agents.md](no-agents.md).

Then one judge (`dforge:judge-opus`), as panel.md's "The judge" says.

A further round is the exception: one reviewer for the lenses the judge named, or
for a fix that reshaped the plan, with only those.

Fix the plan for each confirmed finding. A fix of more than a few lines goes to
the judge once more. Add one line under the
title: `**Panel:** <lenses>; judge <seat>; <n> confirmed and fixed, <m>
refuted`.

## 4. One approval

Give the owner the plan's path and a short summary: the asks, the main
decisions, the questions, the confirmed findings and fixes. Ask
them in the same message, and end it with the question "Do you approve
the plan?" Approval covers the whole plan; record it as `**Approved:** <date>`.

## 5. How to build it

Once it is approved, ask before building, in the host's dialog.
In a main checkout in Git ask first, alone, header `Where`, the question
`Where should <the plan's path> be built?` and no other word: `This checkout`,
or `New worktree`, recommended when the checkout has uncommitted changes. When
another plan is in the way (work-folder.md), say which and offer `New worktree`
and `Not now` alone, in a linked worktree too. With the cockpit's line a main
checkout's `Where` also offers `Background`, first for a design's part, with
uncommitted changes or another plan in the way; on it take
[background.md](background.md). On `Not now` nothing starts.
On `New worktree` take the steps of [worktree.md](worktree.md), "Make it", and
ask nothing more: the session opened there asks.

On `This checkout`, in a linked worktree and outside Git, ask header `Build`,
the question `How should <the plan's path> be built?` and no other word, and
these options, each with the whole text below as its description:

- `Auto run`: fresh sessions one after another to the verification report,
  with no more questions. Its rules are never to push or merge, and to take
  the recommended option on a choice that is the owner's and report it. It
  waits at each prompt the permission mode raises, and under
  `bypassPermissions` only its rules stop a push or a deletion. This
  conversation is cleared first.
- `This session`: build here, with the owner.
- `New session`: build with the owner in a clean conversation.

Offer `Auto run` with a phase half built too.

Put the recommended one first: `Auto run` for a plan of more than one session,
else `This session`. The text says nothing of the handoff limit.

The cockpit carries out `Auto run` and `New session`, as its line under this
skill says. Ask a dialog it sends back again at once, as its words say.
After either answer, say in one line what its note says, then end the turn.
Without the cockpit's line, leave `Auto run` out, and on `New session` give the
owner `Build <the plan's path> (dforge:using-dforge).` to start it with. On
`This session`, and where nothing can be asked, build under the rules in
dforge:using-dforge.
