# Verification: <plan title>

**Plan:** <path> · **Branch:** <branch> · **Head:** <sha> · **Date:** <date>

## Choices made for the owner

<after an auto run only, else leave this section out; "None" when the plan's Log has no `Owner choice` line>

| # | Choice | The question, and why this option | Not taken | What it affected | To change it |
|---|---|---|---|---|---|
| 1 | <the option, as the Log names it> | <question>: <reason> | <the others> | <asked items, phases, files> | <what it takes> |

## Asked items

| # | Asked | Result | Evidence or what is missing |
|---|---|---|---|
| 1 | <item> | done and checked | test `<name>` passes; `<command>` → <result> |
| 2 | <item> | not verified | <why>; owner: <exact steps to try> |
| 3 | <item> | gap | <what it does not do>; closing it: <what it takes> |

## Gates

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

1. **Recommended:** Try A3's demo, or accept it as not verified — the plan stays open until you settle it · `Accept A3 of docs/dforge/work/2026-05-02-0930-export/plan.md as not verified.`
2. Land the branch — the plan is built on `dforge/2026-05-02-0930-export` · `Land docs/dforge/work/2026-05-02-0930-export/plan.md (dforge:using-dforge, "Closing a plan").`
3. Plan the import — the design's roadmap has it as part 2 · `Plan docs/dforge/work/2026-05-02-0930-export/design.md with dforge:planning.`
