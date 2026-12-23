# Verification: <plan title>

**Plan:** <path> · **Branch:** <branch> · **Head:** <sha7 the gates' results hold for, never words; the report's own commit comes after it> · **Date:** <date>
**Took:** <hours since the time in the folder's name> · <n> sessions · <what they waited for longest>

## Choices made for the owner

<after an auto run only, else leave this section out; "None" when the plan's Log has no `Owner choice` line>

| # | Choice | The question, and why this option | Not taken | What it affected | To change it |
|---|---|---|---|---|---|
| 1 | <the option, as the Log names it> | <question>: <reason> | <the others> | <asked items, phases, files> | <what it takes> |

**Approved steps:** <only for a plan with Approvals: each line, how often it ran and on what, by the Log, or "not run">

## Asked items

| # | Asked | Result | Evidence or what is missing |
|---|---|---|---|
| 1 | <item> | done and checked | test `<name>` passes; `<command>` → <result> |
| 2 | <item> | not verified | item <n>: <why>; owner: <exact steps to try> |
| 3 | <item> | gap | item <n>: <what it does not do>; closing it: <what it takes> |

<`item <n>`: its number in the plan's `deferred.md`, after an auto run only. An ask that a reviewer could not confirm needs evidence that answers it, or it is `not verified`>

## Gates

<one row for each gate of the plan, by its name there: without it the branch does not land. The result is one of the forms below and nothing more. All else stands beside the command, and so does the file in `evidence/` with the output of a gate that did not simply pass>

<`git status` first: what the work needs is committed before a gate runs. A gate passes by its own exit code, never by a pipe's; a run of no tests has failed; one that was cut off is `not run`>

| Gate | Command | Result | Time of budget |
|---|---|---|---|
| <name> | `<command>` | pass (212 tests, 0 fail) / pass on retry: <test> / pass, known failures only / fail (also at base: yes/no) / not run: <why> / on CI, until its run is read / pass (run <id> on <sha7>) | <time> of <budget> |

## UI

| Line | Flow and state | Screenshot | Matches the mockup |
|---|---|---|---|
| A2, UX-1 to UX-3 | <flow, state, size, theme, data> | <path, taken since the last change to what it shows> | yes / no: <difference> / tests only: <why> |

<the last column has the word of the agent that compared the screenshots with the mockups. After a `no` its asked item is a gap until the screen is fixed, or not verified when only the owner's yes is missing; `tests only` stands in the item's evidence too>

**Demo list for the owner:** <exact steps for each flow that could not be driven; one that no test holds either, or that they leave for later, is an item `your check` in the plan's `deferred.md` too>

## Review

**Reviewed:** <sha7 of the last commit that a reviewer or the judge has read> by <seats>; <n> confirmed, <m> refuted
**Confirmed and not fixed:** <each Blocker, High or Medium, or none>
**Not confirmed by the review:** <each ask a reviewer could not confirm, and what has shown it since, or none>

<the branch lands by the first two, so they keep their form: `**Reviewed:** 1a2b3c4 by dforge:judge-opus; 5 confirmed, 1 refuted`. A fix made after the review goes to the judge, and the line then names that fix's commit. Where nobody but you has read it: `**Reviewed:** nobody, <why>`>

<confirmed findings and their fixes; refuted ones in one line each; what the reviewers did not check; any fix that changed a test or a gate>

**Low, listed and not fixed:** <each with its file and line, or none>

## Not in scope, noticed

<problems beside the work, found and left alone, with the Log's `Noticed:` lines; what of the note's Gotchas the next plan here will meet. One that somebody should mend is an item `later` of `deferred.md`, unless `## Next` has it>

## For the project's rules

<what the owner ruled here that every later plan has to keep, as it would stand in `CLAUDE.md`; mostly there is none, and then no such section>

## Next

<at most three steps, the recommended one first: what only the owner can settle to close the plan, a fix worth making before it lands, the next piece; one line when there is none. How the branch lands is no step. No question mark outside backticks. Verify starts none of them; the message ends with this section too>

1. **Recommended:** Try A3's demo, or accept it as not verified — the plan stays open until you settle it · `Continue docs/dforge/work/2026-05-02-0930-export/plan.md`
2. Fix F3 before it lands, the label that is cut — you read that row every day · `Continue docs/dforge/work/2026-05-02-0930-export/plan.md`
3. Plan the import — the design's roadmap has it as part 2 · `Plan docs/dforge/work/2026-05-02-0930-export/design.md part 2 with dforge:planning.`
