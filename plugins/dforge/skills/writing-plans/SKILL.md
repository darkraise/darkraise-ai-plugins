---
name: writing-plans
description: Use when you have a spec or requirements for a multi-step task, before touching code
---

**Native entry:** First follow the host's startup ([Codex](../../reference/codex-startup.md), [Antigravity](../../reference/antigravity-startup.md)), reusing its recorded choices.


# Writing Plans

## Overview

Write comprehensive implementation plans assuming the engineer has zero context
for our codebase and questionable taste. Document everything they need to know:
which files to touch for each task, the interfaces it produces and consumes,
the tests that pin it, docs they might need to check, how to verify it. Give
them the whole plan as feature-slice tasks. DRY. YAGNI. TDD. Frequent commits.

Assume they are a skilled developer, but know almost nothing about our toolset
or problem domain. Assume they don't know good test design very well. The
session implements every task, reading each through its brief: the task text
with its amendments plus the header's Global Constraints and Contracts.

**Keep it minimal and checkable:** no speculative abstractions; each task is the
minimum that meets the spec; each task ends with a check that proves it.

**Announce at start:** "I'm using the writing-plans skill to create the
implementation plan."

**Context:** If working in an isolated worktree, it should have been created via
the `dforge:using-git-worktrees` skill at execution time.

**Save plans to:** `<docs>/plans/YYYY-MM-DD-<feature-name>.md`
- (User preferences for plan location override this default)

## Auto run

Read [auto-run-plan.md](references/auto-run-plan.md) before you write this plan when `scripts/auto-run status` exits 0.

## Scope Check

If the spec covers multiple independent subsystems, it should have been broken
into sub-project specs during brainstorming. If it wasn't, suggest breaking this
into separate plans — one per subsystem. Each plan should produce working,
testable software on its own.
Under `autoRun=on` the spec covers the whole request by design: write one plan for it, never suggest a split,
and take a later change of scope through the ruling seat's AMEND path. On Codex, follow the native controller ([native-codex.md](../../reference/native-codex.md)); on Antigravity the unattended auto run is not available yet ([native-antigravity.md](../../reference/native-antigravity.md)).

## File Structure

Before defining tasks, map out which files will be created or modified and what
each one is responsible for. This is where decomposition decisions get locked
in.

- Design units with clear boundaries and well-defined interfaces. Each file
  should have one clear responsibility.
- You reason best about code you can hold in context at once, and your edits are
  more reliable when files are focused. Prefer smaller, focused files over large
  ones that do too much.
- Files that change together should live together. Split by responsibility, not
  by technical layer.
- In existing codebases, follow established patterns. If the codebase uses large
  files, don't unilaterally restructure - but if a file you're modifying has
  grown unwieldy, including a split in the plan is reasonable.

This structure informs the task decomposition. Each task should produce
self-contained changes that make sense independently.

**Walking skeleton:** for a greenfield system, Task 1 builds the thinnest
end-to-end path through every layer, with its test, before any layer is fleshed
out.

## Task Right-Sizing

A task is the smallest unit that carries its own test cycle and is worth a
fresh reviewer's gate. When drawing task boundaries: fold setup,
configuration, scaffolding, and documentation steps into the task whose
deliverable needs them; split only where a reviewer could meaningfully
reject one task while approving its neighbor. Each task ends with an
independently testable deliverable. Every task pays a fixed cost whatever
its size: the session's own implementation turns, its verification, and
its share of the review. So merge a small task, one or two files with one test cycle,
into the neighbour that shares its files or its deliverable, whenever the
merged task still passes Rule S (Score every task, step 2). A task is
a feature slice: on a Claude plan its code task carries no implementation
code and is scored with spec 2 (Score every task, step 1).

## Plan Document Header

**Every plan MUST start with this header.** Everything before the first
`### Task` heading is the header. The executing session reads only the header
and one task's brief at a time. A brief points at the header file
(`plan-header.md`) for the Global Constraints and Contracts; a brief for a
risk-3 task, or on a native (`Host: codex` or `Host: antigravity`) plan, carries them.

```markdown
# [Feature Name] Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: dforge:executing-plans. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** [One sentence describing what this builds]

**Architecture:** [2-3 sentences about approach]

**Tech Stack:** [Key technologies/libraries]

**Spec:** [repository-relative path to the spec/design doc this plan implements]

**Execution:** inline — `claude --model <model> --effort <effort>` — [why]

**Parallelism:** sequential — [why]

**Task check:** [selected — gates.md task gates by path, or `<fast command>` — <why>, or none — the task's own tests]

**Integration check:** [`<command>`: the full suite, on every plan]

**CI:** [none, or the line ci-line.md builds from the CI configuration]

**Worktree setup:** [what a fresh worktree runs before its tests, or `none`; never a command that creates a worktree]

**Program:** [only when the spec is one sub-project of a program design:
`<program spec path>` — sub-project <k> of <n> — next: <title of sub-project
k+1, copied from the program's decomposition>. On the final sub-project,
end with `— last` instead of `— next: …`. Omit the line otherwise, and
always when the spec is an epic on the roadmap `scripts/roadmap status`
reads: the roadmap computes what comes next.]

## Global Constraints

[The spec's project-wide requirements — version floors, dependency limits,
naming and copy rules, platform requirements — one line each, with exact
values copied verbatim from the spec. Every task's requirements implicitly
include this section.]

## Contracts

[Every name, signature, file path, format or exit code that one task
produces and another consumes, stated once. Task Interfaces blocks cite this
section rather than restate it. Write `None` when no task consumes another's
output.]

## Assumptions (evidence)

[One bullet per assumption the plan relies on, each with its evidence: a
command and the date it ran, a `file:line`, or a documentation URL. An
assumption you could not verify reads `unverified — Task N verifies it`, and
Task N contains the verifying step. When the spec's riskiest assumption reads
`unverified — the plan's first task verifies it`, Task 1 is that verifying step.]

## Task index

1. [Task 1 title, identical to its heading]
2. [...]

---
```

Read [task-check-line.md](references/task-check-line.md) before you write the header's Task check and Integration check lines.

Native plans also carry a `Host:` and a `Routing policy:` line, and their
Execution line names the native pair: on Codex `Host: codex`,
`Routing policy: codex-v5` and
`**Execution:** inline — codex <model> / <effort> — <why>`
([native-codex.md](../../reference/native-codex.md)); on Antigravity
`Host: antigravity`, `Routing policy: antigravity-v1` and
`**Execution:** inline — antigravity <model> / <effort> — <why>`
([native-antigravity.md](../../reference/native-antigravity.md)).
That pair runs the main session for the whole plan, and names the execution
tier at its highest weighted routing score. `scripts/plan-lint` warns on any other pair,
and errors on an inline pair below that score.

**Choose the Execution line.**

Read [execution-line.md](references/execution-line.md) before you write the header's Execution line.

Read [ci-line.md](references/ci-line.md) before you write the header's CI line and its Early CI line.

## Parallelism

Write `**Parallelism:** sequential — inline execution`; `plan-lint` warns on
an older plan's waves line.

## Drafting the tasks

Draft every task in the session, at any plan size. You have already read the
code the plan changes; a drafter would read it again from nothing.

## Task Structure

````markdown
### Task N: [Component Name]

**Files:**
- Create: `exact/path/to/file.py`
- Modify: `exact/path/to/existing.py:123-145`
- Test: `tests/exact/path/to/test.py`

**Interfaces:**
- Consumes: [what this task uses from earlier tasks — cite the Contracts entry]
- Produces: [what later tasks rely on — cite the Contracts entry. The brief
  carries only this task plus Global Constraints and Contracts; this block
  is how the session learns which names the task touches.]

**Items:** [only when a register covers this plan's spec: the register row
identifiers this task discharges, comma-separated, for example `4, 16`. When
more than one register covers it, name each row's register by its file's
basename, for example `core#4, review#16`. Omit the line otherwise.]

**UI/UX:** [only when the spec has a `## UI/UX contract` and the task's Files
match `scripts/ui-proof paths`: the contract IDs this task delivers, for
example `UI-2, UX-4`. Every `UI-` and `UX-` ID must reach some task; `OP-` IDs
are proven, not built. `plan-lint` checks both, and `task-brief` appends the
cited items to the brief (dforge:ui-ux).]

**Depends on:** [optional: `none`, or the tasks whose output this one
consumes, for example `Task 1, Task 3`. An auto run defers the tasks it names
along with a deferred task; without the line it reads Contracts instead.]

- [ ] **Step 1: Write the failing test**

- `tests/path/test.py::test_specific_behavior` (unit): given `function(input)`,
  asserts it returns `expected`; fails today because `function` is not defined.

- [ ] **Step 2: Run test to verify it fails**

Run: `pytest tests/path/test.py::test_name -v`
Expected: FAIL with "function not defined"

- [ ] **Step 3: Implement**

1. [The function or section to change, named by its signature, a heading or
   a quoted anchor line, never by a line number alone.]
2. [Its inputs and outputs, the exact strings and exit codes Contracts names,
   the edge cases, and what must not change.]

A task carries its files, its interfaces, its test contracts, the decisions it
embodies, and the commands that verify it. On a Claude plan Step 1 gives one
test contract per test, not the test's code:

    - `<test file>::<test name>` (<unit|integration|e2e>): given <input or state>, asserts <exact observable result>; fails today because <fault>.

The asserted result is exact: the strings, exit codes and values come from
Contracts or are written inline, so two readers write tests that catch the
same fault. Step 3 describes the implementation; it carries no implementation
code. Implementation code appears only where no test can pin the behaviour: a
configuration value, a generated-file or migration command, or a fixed
constant the spec names. A contract whose test would still pass with
`return <constant>` or with the implementation deleted is a plan failure:
`plan-review.md` scores it LOW.

On a native host (Codex or Antigravity), tasks keep the code-given shape: Step 1 carries the complete
test code, and Step 3 is **Write the implementation** and carries every line
of it, because [native-host.md](../../reference/native-host.md) keeps Rule S
at `reducible >= 4`.

Step 1's test sits at the lowest layer that can fail for the task's change. Plan
an end-to-end test only for a new user journey, never for an edge case a unit or
integration test reaches, and add a variant of an existing test as a row in its
table, not as a new test. Suites grown one task at a time otherwise end up
dforge:test-simplifier's job.

Plan tests per behaviour: one test per acceptance statement or behaviour, at
the lowest layer that can fail for it, rather than one per task. A sentence in
a skill, reference or prompt gets a test only when a script reads it
([writing-good-tests.md](../test-driven-development/references/writing-good-tests.md),
"Behavior, not text"); wording a script parses, such as the Step 1 forms and a
template's placeholders, is the exception.

- [ ] **Step 4: Run test to verify it passes**

Run: `pytest tests/path/test.py::test_name -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add tests/path/test.py src/path/file.py
git commit -m "feat: add specific feature"
```
````

Read [test-step-forms.md](references/test-step-forms.md) before you write a task's Step 1.

## Score every task

Read [assignment-procedure.md](references/assignment-procedure.md) before you score the tasks or write their evaluation lines.

The scores still set the Execution line's floor and mark the risk-3 tasks a
judge reviews. The session implements every task.

## Assign the register rows

Read [register-rows.md](references/register-rows.md) before you tie register rows to the plan's tasks.

## No Placeholders

Every step must contain the actual content an engineer needs. These are
**plan failures** — never write them:
- "TBD", "TODO", "implement later", "fill in details"
- "Add appropriate error handling" / "add validation" / "handle edge cases"
- "Write tests for the above" (without a test contract for each test)
- "Similar to Task N" (repeat the test contract or the description — the
  engineer may be reading tasks out of order)
- A test contract that names no exact asserted result (on a native
  plan, a test step without its complete test code)
- References to types, functions, or methods not defined in any task

## Self-Review

After writing the complete plan, look at the spec with fresh eyes and check the
plan against it. This round is required, and it is yours: run the checklist
once, never through a subagent. The plan review under Lint and Review comes
after it and does not replace it.

**1. Spec coverage:** Skim each section/requirement in the spec. Can you point
to a task that implements it? List any gaps.

**2. Placeholder scan:** Search your plan for red flags — any of the patterns
from the "No Placeholders" section above. Fix them.

**3. Contracts:** Every cross-task name appears in Contracts, and every task
uses it exactly as stated there. A function called `clearLayers()` in Task 3 but
`clearFullLayers()` in Task 7 is a bug.

**4. Lint:** Run the checker under Lint and Review.

If you find issues, fix them inline. If you find a spec requirement with no
task, add the task. Once `plan-lint` reports `0 errors`, post
`Self-review (round 1 of 1):` with one line per item (clean, or what you fixed)
before the first plan-review round. Do not re-review after fixing, and fixes a
plan-review round asks for do not start another round.
A revision your human partner asks for gets one new round.

## Lint and Review

Read [lint-and-review.md](references/lint-and-review.md) before you lint the plan or dispatch a plan review round.

## Execution Handoff

Read [execution-handoff.md](references/execution-handoff.md) before you end the planning session.
