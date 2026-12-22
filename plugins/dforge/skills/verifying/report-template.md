# Verification: <plan title>

**Plan:** <path> · **Branch:** <branch> · **Head:** <sha7 the gates' results hold for, never words; the report's own commit comes after it> · **Date:** <date>

## Choices made for the owner

<after an auto run only, else leave this section out; "None" when the plan's Log has no `Owner choice` line>

| # | Choice | The question, and why this option | Not taken | What it affected | To change it |
|---|---|---|---|---|---|
| 1 | <the option, as the Log names it> | <question>: <reason> | <the others> | <asked items, phases, files> | <what it takes> |

## Asked items

| # | Asked | Result | Evidence or what is missing |
|---|---|---|---|
| 1 | <item> | done and checked | test `<name>` passes; `<command>` → <result> |
| 2 | <item> | not verified | item <n>: <why>; owner: <exact steps to try> |
| 3 | <item> | gap | item <n>: <what it does not do>; closing it: <what it takes> |

<`item <n>`: its number in the plan's `deferred.md`, after an auto run only>

## Gates

<one row for each gate of the plan, by its name there: a gate without a row keeps the branch from landing, and so does a pass with more behind it than its counts, `pass (12 tests, 0 fail)`: the rest stands beside the command>

| Gate | Command | Result | Time |
|---|---|---|---|
| <name> | `<command>` | pass / pass, known failures only / fail (also at base: yes/no) / on CI | <s> |

## UI

| Line | Flow and state | Screenshot | Matches the mockup |
|---|---|---|---|
| A2 | <flow, state, data> | <path> | yes / no: <difference> |

**Demo list for the owner:** <steps for each flow that could not be driven>

## Review

<reviewers and judge; confirmed findings and their fixes; refuted findings in one line each>

**Low, listed and not fixed:** <each with its file and line, or none>

## Not in scope, noticed

<adjacent problems found and left alone>

## Next

<at most three steps, the recommended one first: what only the owner can settle to close the plan, a fix worth making before it lands, the next piece; one line when there is none. No question mark outside backticks. Verify starts none of them; the message ends with this section too>

1. **Recommended:** Try A3's demo, or accept it as not verified — the plan stays open until you settle it · `Continue docs/dforge/work/2026-05-02-0930-export/plan.md`
2. Push the branch for a pull request — the plan is built on `dforge/2026-05-02-0930-export` · `git push -u origin dforge/2026-05-02-0930-export`
3. Plan the import — the design's roadmap has it as part 2 · `Plan docs/dforge/work/2026-05-02-0930-export/design.md part 2 with dforge:planning.`
