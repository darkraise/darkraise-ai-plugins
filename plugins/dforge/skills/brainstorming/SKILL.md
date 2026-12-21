---
name: brainstorming
description: Use when the owner has an idea, a concern or a question about what to build, before the asks are settled - reads the code first, says plainly what it thinks, asks only for decisions with a recommended answer each, shows the real ways, and ends with the numbered asks, in chat and in one design file, or with "not worth building".
---

# Brainstorming

A talk that turns an idea into asks, or into a good reason to leave it. Keep one
file and call no reviewer: the plan comes after, and has one.

1. **Look first.** See whether the idea has a design already ("The status"
   below). Read the code the idea touches, and look up every fact you
   can: in the repository, in the docs, on the web. Ask only for decisions.
2. **Say what you found and what you think.** Plainly: why the idea matters,
   what happens if nothing is built, what exists already that does part of it.
   Say so when an idea is weak, and why.
3. **Ask in rounds.** Put every question whose answer does not depend on
   another open one, together, numbered, each with your recommended answer.
   Only questions that change what gets built. There is no fixed number of
   rounds; stop when the owner does. Write `design.md`, as below, from the first
   decision on, and bring it up to date after every round, before the next
   questions: a talk can end at any moment, and what is only said is then lost.
4. **Show the real ways.** Two or three, always with the smallest one that
   gives the value, then the one you recommend and why; or say that there is
   one sensible way. When talking cannot settle it, offer a throwaway try and
   say what it would show. A try is not kept as the build.
5. **End in chat.** Bring `design.md` up to date first. The closing message gives
   the asks, numbered, in the owner's words; what was decided and why; what will
   not be done; and the file's path. What the owner then changes is changed in
   the file. Or say "not worth building", with the reason, and write it into the
   file when there is one: `**Status:** dropped — <why>`. A yes to this is not
   permission to build: the next step is dforge:planning, or the build rules in
   dforge:using-dforge for a small, obvious change.

## The design file

`design.md` goes into the folder the work has already, else into a new one, as
[work-folder.md](../using-dforge/work-folder.md) says. An idea found not worth
building before anything was decided gets no file. A talk that is not settled
keeps its file as it is: when the owner is away, dforge:handoff's note points
there.

```markdown
# <the idea, in a few words>
**Status:** not planned

## Asked

1. <item, in the owner's words>

## Ways

- <each way looked at; which one was picked, and why>

## Decided

- <decision> — <why>

## Not doing

- <what> — <why>

## Found

- <what the code, the docs or the web showed, with the place>

## Open

- <what the talk or planning still has to settle, or None>

## Roadmap

<only when it takes several plans: a part is its own plan when it lands and is useful alone, or later parts need what it teaches, not for its size (dforge:planning's parts.md)>

| Part | Asks | Areas it changes | Depends on | Folder |
|---|---|---|---|---|
| 1 | <the asks it takes> | <files, areas> | <parts, or -> | <its folder once it has one> |
```

Before you show it, read it as the planner would, who was not in this talk: ask
now whatever planning would have to guess, or put it under Open.

## The status

The second line of a design says how far it is:

- `not planned`: nobody has planned it yet.
- `planned — plan.md`: the plan is beside it. dforge:planning writes this as soon
  as the plan is written.
- `partly planned — <n> of <m> parts`: the roadmap names the folder of each part
  that has a plan. dforge:planning writes it.
- `built without a plan — <commit>`: by the session that built a small, obvious
  change from it.
- `dropped — <why>`: on the owner's word, or when the talk found the idea not
  worth building.

A status can be an old copy's. Before you plan a design, look in the same folder
of the other worktrees (`git worktree list`) for a `plan.md`; when there is one,
say so and where, and do not plan it again.

## Red flags

- A menu of options before the owner has said what they want.
- A question the code answers.
- Agreeing with everything.
- A file longer than the talk was worth, or one that holds what nobody said.
