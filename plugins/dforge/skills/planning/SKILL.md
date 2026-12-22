---
name: planning
description: Use before building anything more than a small, obvious change - writes one short plan of numbered asks, has a reviewer and a judge read it, and gets one approval.
---

# Planning

Write one short plan with [plan-template.md](plan-template.md) as
`plan.md` in the work's folder, `docs/dforge/work/<date-time>-<short-name>/`:
its design's, or a new one ([work-folder.md](../using-dforge/work-folder.md)). Claude
Code's note on a `plan-for-review.md` is for other plans: none of it holds.

## 1. Read first

If the work has a `design.md`, look first for a `plan.md` in the same folder of the
other worktrees (`git worktree list`). One there: say where and stop. A design with
a `## Roadmap` is planned one part at a time, as [parts.md](parts.md) says. Deferred
items take [deferred.md](../handoff/deferred.md), "Planning the items".

Read the code and docs the work touches. When the work is on a game, read
dforge:game-development-studio before the acceptance lines.

## 2. Write the plan

- **Asked.** The owner's items, numbered, in their words. What is not settled
  yet goes to dforge:brainstorming first; after it, start from its `design.md`,
  and set its `**Status:**`: `planned — plan.md`, or as "The status" there says.
  Nothing that no item asks for.
- **Decisions.** The owner's are scope, money, taste and accounts, each with your
  recommendation.
- **Approvals.** Each step of the build or of Verify that deletes, overwrites for
  good, pays or sends something out is a line of `## Approvals`.
- **Phases.** In build order. Each names the phases it needs, the files it changes,
  its closing check, of a minute at most, and the text it has to read, 1 KB as 2k
  tokens: over 15% of the window (75 KB on 1M, 15 KB on 200k) split it. A phase for
  the owner to try the product takes [try-it.md](../using-dforge/try-it.md).
- **Sessions.** Each ends with a handoff note; Verify often has its own. On Claude
  Code phases are built in order: propose no `in parallel` group; elsewhere `phases
  2-4 in parallel` only where dforge:using-dforge's parallel.md, "When", allows it.
- **Acceptance.** A line per asked item, marked `UI` where it is seen.
- **Gates.** The long checks Verify runs once, each with a time budget: those
  the files the work changes and the project's rules call for. One CI runs on
  the push is `on CI`.

When the work has a UI, run dforge:ui now.

## 3. The panel

Dispatch one reviewer (`dforge:judge-fable`) with the plan's path and
[panel.md](panel.md), naming its lenses: `requirements`, `design`, `feasibility`,
`verification`, plus `risk` when the work touches security, data, money or a
migration, and `ui` when it has a UI. Then one judge (`dforge:judge-opus`), as
panel.md's "The judge" says. With no such agent: [no-agents.md](no-agents.md).

Until each has answered, change no file of the checkout but in `evidence/`,
not through a shell either.

Fix each confirmed finding; a fix of over a few lines goes to the judge once
more. A further round, of one reviewer, is only for the lenses the judge
named or a fix that reshaped the plan. Under the title goes `**Panel:** <lenses>;
judge <seat>; <n> confirmed and fixed, <m> refuted`.

## 4. One approval

Give the owner the plan's path and, in short, the asks, the main decisions and the
fixes, with each line of the Approvals whole. Ask the questions there too, how the
branch lands among them, and end it with the question "Do you approve the plan?" A
plain yes takes every recommendation and approves every line but those they name:
write it on `**Approved:**`, `**Lands by:**` and at the end of each line. A rejected
step changes the plan before the build. Never fill in an answer they did
not give.

## 5. How to build it

Once it is approved, ask in the host's dialog. In a main checkout in Git ask first,
alone, header `Where`, the question `Where should <the plan's path> be built?` and
no other word: `This checkout`, or `New worktree`, recommended when the checkout has
uncommitted changes. When another plan is in the way (work-folder.md), say which and
offer `New worktree` and `Not now` alone, in a linked worktree too. With the
cockpit's line a main checkout's `Where` also offers `Background`, first for a
design's part, with uncommitted changes or another plan in the way; on it take
[background.md](background.md). On `Not now` nothing starts. On `New worktree` take
the steps of [worktree.md](worktree.md), "Make it", and ask nothing more.

On `This checkout`, in a linked worktree and outside Git, ask header `Build`,
the question `How should <the plan's path> be built?` and no other word, and
these options, each with the whole text below as its description:

- `Auto run`: fresh sessions one after another to the verification report,
  with no more questions; then the branch lands as the plan says. Its sessions
  never push or merge, take the recommended option on a choice that is the
  owner's and report it, and defer what only the owner can settle. It waits at
  each prompt the permission mode raises, and under `bypassPermissions` only its
  rules stop a push or a deletion. This conversation is cleared first.
- `This session`: build here, with the owner.
- `New session`: build with the owner in a clean conversation.

Offer `Auto run` with a phase half built too.

Put the recommended one first: `Auto run` for a plan of more than one session,
else `This session`. The text says nothing of the handoff limit.

The cockpit carries out `Auto run` and `New session`, as its line here says. Ask a
dialog it sends back again at once, as its words say. After either answer, say in
one line what its note says, then end the turn. Without the cockpit's line, leave
`Auto run` out, but in Codex: there [codex-run.md](../handoff/codex-run.md) gives
its description and what follows. On `New session` give the owner `Build <the plan's
path> (dforge:using-dforge).` On `This session`, and where nothing can be asked,
build under dforge:using-dforge.
