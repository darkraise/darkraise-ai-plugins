# <Title>

**Asked:** 1. <item, in the owner's words> 2. <item> …
**Panel:** -
**Approved:** -
**Closed:** -

## What reading the code found

- <the design this comes from: `design.md` beside it, or the folder that holds it>
- <what exists and can be reused>
- <what blocks or limits the ask>

## Design decisions

- D1: <decision> — <why; the alternative and why not>
- Interfaces: <the signatures, data shapes or file formats other parts depend on>
- Out of scope: <what this plan will not do>
- Rules: <the project's rule files the build follows>

## Decisions for the owner

1. <question> — recommended: <answer>, because <reason>.

## Phases

<the build ends a phase's heading with `(building from …)`, the head commit, when its work starts, and with `(done)` instead in the commit that finishes it. The KB are the size of the files, or the parts of them, that the phase reads and changes: 1 KB costs a session about 1k tokens>

### Phase 1: <name>
Delivers: asked <n>, … · Changes: <files or areas> · about <n> KB to read
- <step>
- Check: `<the short command or screenshot that ends the phase>`
- Stop: <what the owner does, when the phase needs them; its last step>, once the phase is committed and the handoff note written

### Phase 2: Try it — <what>
Delivers: asked <n> · Changes: what the owner's findings need, none when there are none
- Stop: Try <what>, findings in <feedback.md's absolute path in the live plan's folder>: <what you do, where>; it works when <what you see>.
- After: read feedback.md (none, or empty: nothing is wrong, and the phase is done); fix in this phase what fails an asked item of this plan; write anything else into a new folder's `design.md` with `**Follows:** <this plan's path>`, `**Status:** not planned` and the owner's words under `## Asked` (dforge:using-dforge's try-it.md); the files the trial wrote are the owner's.

<a `Try it` phase only where later phases depend on what the owner finds (dforge:using-dforge's try-it.md)>

### Phase 3: <name>
…

## Sessions

Session 1: phases 1-2 · Session 2: phase 3 · Session 3: Verify — each ends with a handoff note

<the cockpit reads this line or a `| Session | Phases |` table, one session a row; any other form counts one session a phase. A plan has no `## Auto run` section: how a run goes is the cockpit's and dforge:handoff's>

## Acceptance

- A1 (asked 1): <how the finished result shows it> — `<command>` | test `<name>` | flow <name> in the running app | demo
- A2 UI (asked 2): <flow and screen state, as in the mockup> — driven in the app

## Gates

- <name>: `<command>` — budget <seconds> s
- On CI: <what the push runs, which is not run here as well>
- Known: <the failures known before the work, by name, or where the project's rules list them>

## UI

<links to the approved mockups, when the work has a user interface>

## Log

<one line per decision made during the build: date, phase, decision, reason>
