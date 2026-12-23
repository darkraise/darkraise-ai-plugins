# <Title>

**Panel:** -
**Approved:** -
**Closed:** -
**Lands by:** -

## Asked

1. <item, in the owner's words, under the number its design gives it>
2. <item>

## What reading the code found

- <its `design.md`, when there is one>
- Left from before: <what the contract's search printed on these files: a Low finding, a way refused, an open item>
- <what exists and can be reused, with its place>
- <what blocks or limits the ask>
- Not tried: <what the plan rests on and no reading can show>: phase <n> tries it, before what rests on it
- Taken out or replaced: <each thing it did that somebody relied on>: lives on in <place>, or dropped, which is a question to the owner

## Design decisions

- D1: <decision> — <why; the alternative and why not>
- Interfaces: <the signatures, data shapes or file formats other parts depend on>
- Out of scope: <what this plan will not do; what only waits is in `deferred.md`>
- Rules: <the project's rule files the build follows>

## Decisions for the owner

1. How does the branch land after the report? — recommended: <answer>, because <reason>.
   - `merge`: merged into the default branch on this machine, then deleted with `git branch -d`, which refuses when anything is unmerged; nothing is pushed. Not offered when a gate runs on CI
   - `pull request`: pushed, and a pull request opened (without `gh` you get its link) that you merge; recommended when a gate runs on CI. Not offered without a remote
   - `keep`: nothing is merged or pushed
2. <question, also one on a public name or a stored format: once out, nobody takes it back> — recommended: <answer>, because <reason>.
3. Needed from you before the build, if anything is: <a key, a login, a device, an install>, for phase <n>; tried with `<a command that only reads>`

<the first is asked of every plan in Git. After an auto run the cockpit lands the branch by it, with no further word, once every ask is done and every gate passed. The answer stands on `**Lands by:**` as that word alone, and `**Approved:**` begins with the date: `2026-05-02, as recommended`>

## Approvals

<every step of the build or of Verify that deletes, overwrites for good, pays or sends something out, one a line, in one of the two forms below; "None." when there is none. The owner's answer ends the line, ` — approved` or ` — rejected`; nobody else writes it. A step without its line does not run in an auto run. It runs once unless how often stands before its colon, `twice`, `3 times` or `as often as needed`: `` `npm run purge`, twice: ``>

1. `<the exact command, as it will run, a key as its variable: $NAME>`: <what it touches>; at most <files, rows or money it may cost or delete>
2. the tool `<its full name, as mcp__server__tool>` with `<words its input holds, an amount by its field: count: 1>`, 3 times: <what it touches>; at most <money>

## Phases

<the build ends a phase's heading with `(building from …)`, the head commit, when its work starts, and with `(done)` instead in the commit that finishes it. The KB are the size of the files, or the parts of them, that the phase reads and changes: 1 KB costs a session about 2k tokens. What a phase needs is `Needs: phases 1, 3` or `Needs: none`: when a run leaves a step out, only the phases that need it wait; one that says nothing needs all before it>

### Phase 1: <name>
Delivers: asked <n>, … · Needs: <phases, or none> · Changes: <files or areas> · about <n> KB to read
- Commit this folder as it was approved, where Git tracks it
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

<a line that is your reading of an ask, where the owner's words leave two, is a question under Decisions for the owner>

## Gates

<the report has a row for each by this name: without one the branch does not land. Each line names a gate before its colon; a note stands under its gate, with spaces before it. A gate is one command with all it needs, its build and its variables, and it ends by itself. With no CI: `- On CI: none`>

- <name>: `<command>` — budget <seconds> s<, `heavy` (dforge:using-dforge's commands.md) when it fills the machine or measures time>
- On CI: <what the push runs, which is not run here as well, and where its systems, versions or speed are not this machine's>
- Known: <the failures known before the work, by name, or where the project's rules list them>

## UI

<links to the approved mockups, when the work has a user interface>

## Log

<one line per decision made during the build: date, phase, decision, reason>
