# Plan Reviewer Prompt Template

Use this template when dforge:writing-plans dispatches the plan review.

**Purpose:** score a finished plan against `criteria/plan-review.md` before it
is saved, so that the session can execute each task from its brief.

**Dispatch after:** the plan is complete, self-reviewed, and `scripts/plan-lint`
reports 0 errors.

```
Subagent ([JUDGE]):
  description: "Review plan document"
  prompt: |
    You are reviewing an implementation plan before it is saved. The session
    implements each task from its brief: the task text plus the header's
    Global Constraints and Contracts.

    **Plan:** [PLAN_FILE]
    **Spec it implements:** [SPEC_FILE]
    **plan-lint output:** [LINT_FILE] - the mechanical checks already ran,
    among them that each Modify and Test path exists and each line range
    fits its file; do not repeat them, but an ERROR line there is a finding.

    Read the spec, then the plan. Read every task as the session will,
    through its brief: the task text plus the header's Global Constraints and
    Contracts, nothing else.

    On a Claude plan a code task gives its interfaces, its test contracts and
    its verify commands, not its implementation: a missing implementation body
    is not a finding, while a missing or vague test contract is. On a
    native (`Host: codex` or `Host: antigravity`) plan every code step carries
    its complete code.

    You cannot run commands or dispatch subagents, and you write only the report file.

    ## Findings

    Report every problem that would make an implementer build the wrong
    thing, get stuck, or make a decision the plan should have made. Grade
    each one:

    - **Critical** - the plan cannot be executed as written, or builds the
      wrong thing
    - **Important** - likely rework: an ambiguity, a missing Contracts entry,
      an assumption without evidence, a test that would pass against a stub
    - **Minor** - wording or structure that does not change what gets built

    Locate each finding by the plan file and line, begin its one-liner with
    `Task N:` or `header:`, and say what is wrong, why it matters for
    execution, and the fix.

    Each finding cites its evidence: the plan or spec line it concerns,
    quoted, or the command that shows the defect. A finding without
    evidence is not reported. The plan is the diff: open code only to check
    a claim a task makes about it.

    ## Output Format

    Write your full report to [REPORT_FILE] and write nothing else: it is
    the only file you may create or change. Then reply in at most 10 lines:
    the scores, the count of findings by severity, and the report path.
    The report, written without the indent:

        ## Verdict
        scores: executability <1-20> / coherence <1-20> / coverage <1-20> / assumptions <1-20>

        ## Findings
        - [Critical|Important|Minor] <file>:<line> — <one-liner>
          Evidence: <"quoted plan or spec line" (location) | command and its result>

        ## Opened
        - <path> — <the question>

    `<file>:<line>` is the plan file and the line the finding is about; the
    one-liner begins `Task N:` or `header:` and carries the issue, why it
    matters for execution, and the fix. Its `Evidence:` line comes first
    among the detail lines indented by two spaces below it. Leave Findings
    empty when there are none. Under `## Opened`, one line per code file
    opened to check a task's claim.

    ## Criteria

    Read the criteria file at [PLUGIN_ROOT]/criteria/plan-review.md and score
    each criterion independently on a 1 to 20 scale, where 1 is a clear
    failure, 10 is genuinely uncertain, and 20 is clearly met. Score against
    those criteria and nothing else. Where a criterion tells you to ignore
    something, ignoring it is part of scoring correctly.
```

**Placeholders:**
- `[JUDGE]` - the seat that `scripts/review-route PLAN_FILE --plan-round 1`
  prints: its `primary` when every reviewer is off, or its `fallback` when the
  panel returned no list (`dforge:judge-opus`); no `model` or `effort` argument. On a native plan, a native judge at the `primary=native:<seat>` it prints, or above.
- `[PLUGIN_ROOT]` - REQUIRED: the resolved dforge plugin directory.
  Expand it before sending.
- `[PLAN_FILE]`, `[SPEC_FILE]` - REQUIRED: absolute paths.
- `[LINT_FILE]` - REQUIRED: `<workspace>/plan-lint.txt`, written with
  `scripts/plan-lint PLAN_FILE > <workspace>/plan-lint.txt` before dispatch.
- `[REPORT_FILE]` - REQUIRED: `<workspace>/plan-review-round-<r>-report.md`, `<r>` being this round's number.

**Reviewer writes** findings graded Critical, Important or Minor, and four
scores, to [REPORT_FILE] **and returns** a reply of at most 10 lines.
Bands: 1-8 fails, 9-13 borderline, 14-20 passes.

**A native judge on Codex** has no Read tool either: running a command is its
only file access. In this template and the Later rounds one, make change 3 of
Round 1 on external reviewers below before dispatching it, or the judge cannot open the
plan.

## Round 1 on external reviewers

When `scripts/review-route` prints `primary=panel:plan`, send the template
above to `scripts/run-review-panel --kind plan` with four changes:

1. Send only the `prompt:` body, unindented: drop the `Subagent ([JUDGE]):` and
   `description:` lines, which mean nothing outside a subagent dispatch.
2. Delete the `## Output Format` section - everything from that heading up to,
   but not including, `## Criteria`. The runner passes
   `criteria/codex-plan-review-schema.json`, and a prompt that orders markdown
   while the schema forbids it gets neither.
3. Replace the line

       You cannot run commands or dispatch subagents, and you write only the report file.

   with

       You are running read-only. Read the files named above with your own
       tools. Do not modify any file, and do not dispatch subagents. The one
       exception is a report file this prompt names, which you write.

   A Claude judge reads a file with a Read tool, so forbidding commands costs
   it nothing. Codex has no such tool: running a command is its only file
   access, and the runner already confines it with `sandbox: "read-only"`.
   agy reads with its own tools but denies every shell command in plan mode,
   so the prompt names files to read and never a command to run.
   Sent unchanged, the line makes the seat's own approval layer refuse the
   read, and it returns a well-formed review of nothing - every criterion
   scored 10, the schema's "genuinely uncertain" - with a finding saying it
   could not open the files. Observed on two of three seats that ran on
   2026-09-20.
4. End the prompt with this paragraph:

       Return your review as the JSON object the output schema defines: the
       four scores as integers 1-20, and one `findings` entry per problem, with
       `severity`, `where` (`Task N`, `Task N part X`, or `header`), and a
       `summary` carrying the issue, its evidence, why it matters for
       execution, and the fix.

Expand `[PLUGIN_ROOT]`, `[PLAN_FILE]`, `[SPEC_FILE]` and `[LINT_FILE]` exactly as
for a judge.

## Later rounds

Dispatch this template instead of the one above in every round after the
first: when `scripts/review-route` prints `primary=dforge:judge-opus`, as
`dforge:judge-opus`; when it prints `primary=native:<seat>` (every
round of a native plan), as a native judge at that seat or above
([native-host.md](../../../reference/native-host.md)). `[JUDGE]` is the seat
the route printed.

```
Subagent ([JUDGE]):
  description: "Re-review plan document, round [ROUND]"
  prompt: |
    You are reviewing an implementation plan that failed its previous review
    round and has been revised. The session implements each task from its
    brief: the task text plus the header's Global Constraints and Contracts.

    **Plan:** [PLAN_FILE]
    **Spec it implements:** [SPEC_FILE]
    **plan-lint output:** [LINT_FILE] - an ERROR line there is a finding.
    **What changed since the last round:** [DELTA_FILE]
    **The last round's findings:** [PRIOR_FINDINGS_FILE]

    Read the prior findings, then the delta, then whatever part of the plan
    and spec you need. The delta is where to look first, not the limit of
    what you may read: a fix in one task can break a name another task
    consumes. For every name, path, signature, helper or test the delta adds,
    removes or renames, read the tasks that produce and consume it.

    On a Claude plan a code task gives its interfaces, its test contracts and
    its verify commands, not its implementation: a missing implementation body
    is not a finding, while a missing or vague test contract is. On a
    native (`Host: codex` or `Host: antigravity`) plan every code step carries
    its complete code.

    Each finding cites its evidence: the plan or spec line it concerns,
    quoted, or the command that shows the defect. A finding without
    evidence is not reported. The plan is the diff: open code only to check
    a claim a task makes about it.

    You cannot run commands or dispatch subagents, and you write only the report file.

    ## Output Format

    Write your full report to [REPORT_FILE] and write nothing else: it is
    the only file you may create or change. Then reply in at most 10 lines:
    the scores, the count of findings by severity, and the report path.
    The report, written without the indent:

        ## Verdict
        scores: executability <1-20> / coherence <1-20> / coverage <1-20> / assumptions <1-20>
        prior: <a> addressed, <n> not addressed

        ## Prior findings
        - [ADDRESSED|NOT ADDRESSED] <the finding, one line> — <evidence>

        ## Findings
        - [Critical|Important|Minor] <file>:<line> — <one-liner>
          Evidence: <"quoted plan or spec line" (location) | command and its result>

        ## Opened
        - <path> — <the question>

    `<file>:<line>` is the plan file and the line the finding is about; the
    one-liner begins `Task N:` or `header:` and carries the issue, why it
    matters for execution, and the fix. Its `Evidence:` line comes first
    among the detail lines indented by two spaces below it. Leave Findings
    empty when there are none. Under `## Opened`, one line per code file
    opened to check a task's claim.

    Write one Prior findings line for every Critical or Important finding of
    the last round, and repeat each NOT ADDRESSED one under Findings at its
    severity. Score the whole plan, not the delta.

    ## Criteria

    Read the criteria file at [PLUGIN_ROOT]/criteria/plan-review.md and score
    each criterion independently on a 1 to 20 scale, where 1 is a clear
    failure, 10 is genuinely uncertain, and 20 is clearly met. Score against
    those criteria and nothing else. Where a criterion tells you to ignore
    something, ignoring it is part of scoring correctly.
```

**Placeholders:** `[PLUGIN_ROOT]`, `[PLAN_FILE]`, `[SPEC_FILE]` and
`[LINT_FILE]` as above, and `[REPORT_FILE]` as above, plus:
- `[ROUND]` - REQUIRED: this round's number.
- `[DELTA_FILE]` - REQUIRED: `<workspace>/plan-delta-<r>.diff`.
- `[PRIOR_FINDINGS_FILE]` - REQUIRED: the previous round's
  `<workspace>/plan-review-round-<r-1>-report.md`, or, when round 1 ran on
  the panel, every `<workspace>/plan-review-round-1-panel/<id>.json` that
  returned a list, given as a list of paths.

**Reviewer writes** a verdict per prior Critical or Important finding, new
findings graded Critical, Important or Minor, and four scores for the whole
plan, to [REPORT_FILE] **and returns** a reply of at most 10 lines. Bands as
above.
