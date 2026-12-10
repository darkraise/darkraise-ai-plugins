# Native Codex execution

This policy applies only when the active host exposes native Codex agent tools.
Identify the host from callable tool schemas, never from a `codex` executable.
If the host is ambiguous, required dforge skills are missing, or model and
effort capabilities are not advertised, stop with the missing prerequisite.
Shared skill invocation activates this path; no Claude `Skill` hook is needed.

## Scoring and assignment

Read the four raw axis definitions in [ladder.md](ladder.md). Each axis remains
an integer from 0 through 3. Apply Rule S first: files + spec + coupling must be
less than 4, and spec must be less than 3. Then calculate the native routing score:

`files + spec + coupling + 2 × risk`

The maximum is 9: the reducible subtotal contributes at most 3, weighted risk
at most 6. All scores 0–9 are reachable without weakening Rule S. Claude uses
the unweighted total in ladder.md; its assignment and external CLI tables do
not apply to native Codex.

New plans contain `Host: codex` and `Routing policy: codex-v5`. Every task contains
an `Evaluation` line, which preserves all four raw axes and explicitly labels
the weighted routing score, for example:

```text
**Evaluation:** files=1, spec=1, coupling=1, risk=2; weighted routing score=7
```

The session implements every task, so a task carries no `Implementer` or
`Assignment source` line; an older plan's lines are ignored.

The machine policy is [codex-routing.json](codex-routing.json):

| Score/rank | Model | Reasoning effort |
| --- | --- | --- |
| 0 | gpt-6-luna | low |
| 1 | gpt-6-luna | medium |
| 2 | gpt-6-luna | high |
| 3 | gpt-6.2-sol | low |
| 4 | gpt-6.2-sol | medium |
| 5 | gpt-6.2-sol | high |
| 6 | gpt-6.2-sol | xhigh |
| 7 | gpt-6.2-astra | medium |
| 8 | gpt-6.2-astra | high |
| 9 | gpt-6.2-astra | xhigh |

These tiers are policy choices, not benchmark results: no calibration replay
backs ranks 3 to 6 on `gpt-6.2-sol` or ranks 7 to 9 on `gpt-6.2-astra`
(codex-v4 ran them on `gpt-6.1-sol` and `gpt-6-astra`, codex-v3 ranks 3 to 6
on `gpt-6-sol`). On a ChatGPT sign-in, Codex CLI 0.163.0 is refused both
GPT-6.2 models and 0.172.0 serves them; update the client first. Only
currently advertised and user-allowed model/effort pairs can run; API model
availability does not establish access through a native client or the
external CLI.

`scripts/plan-lint` accepts only `codex-v5`. Converting an older plan is
described in the plugin's README.md §Migrating Codex plans to codex-v5.

## Execution modes and session ends

The plan's `**Execution:**` line names the native pair. A Codex-host plan is inline, heavy tasks
included, and its session implements every task.
A Codex plan therefore carries no delegated task, and `scripts/task-brief`
writes it no `**Dispatch:**` or `**Review:**` line. The task loop opens each
task with `scripts/task-brief --open PLAN_FILE N`, as on Claude Code. A task whose `**Evaluation:**` line
reads `risk=3` is reviewed by hand with a native judge at Astra high or above
([delegated-task.md](delegated-task.md) §The session review loop); otherwise
dforge:executing-plans dispatches nothing here but its ruling seat and the
final review.

The Execution pair runs the main session, so it is sized to what that session
does, not to the judge floor. The session implements every task, so the
pair is the execution tier at the plan's highest weighted routing score. `scripts/plan-lint`
warns on any other pair and errors on an inline pair below that score. Design
handoffs from `scripts/next-step` launch `gpt-6.2-sol / high`.

`scripts/review-route` exits 2 for a task, a ruling or the final review on
every `Host: codex` plan by design: seats come from this file, not from the
Claude roster. The task reviewer, the ruling seat and the final-review seat are
all native judges at rank 8 (Astra high) or above, dispatched as Dispatch and
review below describes. An exit 2 is never a reason to fall back to a Claude
agent name. One route answers on a Codex plan, printing the seat as
`primary=native:<model>/<effort>`:

- `--plan-round <r>` prints the judge floor's pair and `cap=`, from each
  task's raw total (files+spec+coupling+risk, 0-6) under the bands of
  `review-route`'s `cap_for` (a highest total of 6 gives cap 3, 4 or 5 gives
  2, anything lower 1), never from the weighted routing score.

Sessions end on the count rule rather than on a budget verdict: hand off after
every 3 completed tasks, or after any task that needed 3 or more fix rounds. The
budget line does measure this session —
`budget: 187k measured — unknown — source: rollout`, read from the Codex
rollout — but its verdict stays `unknown` because no Codex budget has been set
yet, so the count rule, not the number, decides when to hand off.
`scripts/next-step` takes `--host codex` on its `--draft` and `--adhoc` paths so
the resume block names the Codex client; for a plan it reads `Host: codex` from
the header itself.

This plugin declares no native session-start hook. Follow [native startup](codex-startup.md), which reads scoped Codex settings and captured run choices. `scripts/dforge-config workflow --host codex` also reads those values. `autoRun=on` selects [the native controller](codex-auto-run.md) after execution is authorized; `ask` is the native default. An active worker never launches another controller.

## Dispatch and review

Use the active native dispatch schema with an isolated context and explicit
model and reasoning effort. Never assume full-history forks accept overrides.
Include all of the following directly in each child's task message:

- Its implementer or judge role and the applicable role instructions.
- Task brief, approved files, repository instructions, and relevant criteria.
- The verification-before-completion instructions and required evidence.
- Its exact model/effort and the expected report format.
- For judges: no further delegation. Select the report contract from the restriction mode below and replace any conflicting file-write or short-reply instructions in the role template before dispatch. With an enforced report-file exception, the judge writes that file and returns its path; with read-only access or instruction-only restrictions, it writes nothing and returns the full report as text.

Claude agent frontmatter does not supply native restrictions or skill context.
Use enforced read-only restrictions when available. Allow only the designated
report file if the host can scope that write; otherwise the judge returns the
report as text and the controller writes it after verification.

When the host cannot enforce read-only access, disclose that restrictions are
instruction-only. The judge writes **no files**, including its report: it returns
the full report in its reply. Allow read-only file inspection commands, not tests
or other commands that can write. Ensure no concurrent writers (Acceptance QA
waits for review), and capture the checkout and protected workflow state before
dispatch:

```bash
source <plugin-root>/scripts/lib/worktree-snapshot.sh
dr_review_snapshot <worktree> <snapshot-outside-protected-roots> <state-root> <docs-root> <progress-root> <handoff-root> <preference-state>/native
# Dispatch the read-only judge and receive its report as text.
dr_task_assert_snapshot <snapshot-outside-protected-roots>
# Only after a successful comparison, save the returned report.
```

Use a writable scratch directory outside the checkout and all protected roots.
In an automated run, use `$DFORGE_CODEX_REVIEW_SCRATCH`, which the controller
provides separately from its records. The snapshot helper creates comparison files
beside the baseline, so a checkout-local `TMPDIR` does not affect the check.
If no suitable scratch directory is writable, use enforced read-only review or
report the missing capability before dispatch.

Resolve the protected directories from `dforge-path` and the active plan's
configured stores. Also include `preferenceState/native` from `codex-session show`:
thread preferences and checkpoints live in the primary checkout even when review
runs in a linked worktree. Include external mirrored documents/progress/handoffs as well
as local ignored state; keep the snapshot outside all those roots. Missing roots
may be supplied so their creation is detected. A configured root may resolve through a symlink; changes to that resolution are
detected. Nested symlinks within protected state are refused: use enforced
read-only review for those layouts. Every file in the supplied roots
is protected, including other reports and ledgers; there are no report-output
exceptions. The ordinary `dr_snapshot` is for task recovery and omits ignored
files: it is insufficient for this review fallback.

Any HEAD, index, tracked-file, nonignored untracked-file, or protected-state
change invalidates the review. Preserve changes for inspection. Unrelated ignored
build/cache directories are not covered. These checks detect drift, not authorship.
If user/task policy requires enforced isolation, stop when the client cannot
provide it; instruction-only review is unavailable.

Judges start at rank 8 (Astra high) or above.
For rubric routing, evaluate the bounded review brief itself. An
implementer task with spec=3 must first receive approach work; do not submit its
unresolved implementation axes as a judge assignment or invent passing axes.
Every review uses a separate agent context with the full review package, never the implementer's
conversation. Preserve existing criteria scoring, advisor approach
selection, one native judge per risk-3 task review, and the five-round
review cap. Raw risk stays 0–3; its doubled score contribution is not a new risk
category. Ten execution tiers do not grant ten review rounds.
For native final branch review use independent native reviewer contexts; do not
invoke a Codex CLI round. Independence here does not guarantee cross-provider
review. Record the restriction mode and this limitation in the ledger.

The process roles take native seats too. The architecture critic and every review lens are native judges at rank 8 (Astra high) or above, with no
file writes beyond their report files. Acceptance QA is a native implementer at `gpt-6.2-sol / high`
(the `impl-sonnet-high` row), dispatched with
[acceptance-qa.md](acceptance-qa.md). `scripts/lens-route` exits 2 on a
`Host: codex` plan, as `review-route` does, so pick the lenses by hand. For
a risk-3 task review they are the ids on the task's `**Lenses:**` line,
uncapped. For the final review, read each `criteria/lenses/*.md` `Applies:`
line against the branch diff and take the matching lenses in priority order
(security, ui-ux, silent-failures, test-quality, code-quality), gated as
`scripts/lens-route` gates them by the ledger's `Review depth:` line: at
`light` run only security; at `standard` run at most 2 lenses besides
test-quality and code-quality, which run whenever they apply; at `full` run
every match. Never run more than `lensCap` in all
(`scripts/dforge-config get lensCap`; `0` runs none), and name the rest as
skipped in the report. Ledger each lens you skip as
`final review lens-skipped <id> reason=depth` (a light-depth skip) or
`final review lens-skipped <id> reason=cap`; with `lensCap` 0, write
`final review lenses off` instead of skipped lines. When the plan has fewer
tasks than the `lensMinorFrom` setting
(`scripts/dforge-config get lensMinorFrom`, default 20) and any lens runs, add
the `lens-floor important` sentence of
[final-review.md](final-review.md) to every lens prompt. code-quality has no lens
file of its own: pick its parts (the `lang-*` lenses, `type-design`,
`docs-comments`) by reading each part file's `Applies:` line against the
branch diff, and run the matching parts as one lens seat, which counts as one
lens toward `lensCap`. Then write the lines
final-review.md's Retained lines names. An `Applies: ui-paths` clause
matches a changed file that `scripts/ui-proof paths` lists, and only when the project has a UI
profile (`<docs>/ui-ux/profile.md`) or the plan's spec has a
`## UI/UX contract`.

## Other native review entry points

Standalone code review, milestone audits, documentation distillation and test
simplification use this same native judge protocol. On Codex, do not run
`seat-floor` to obtain a Claude role or pass `subagent_type`. Choose an advertised
native judge at rank 8 or above, supply an isolated context and explicit model
and effort, and include that skill's criteria and role brief in the task message.
Read-only file commands replace Claude-specific Read/Grep tools and no-shell
wording; test execution remains the controller's responsibility. Apply the
restriction and report-handling rules above to every such judge.

## Claude plans

Claude plans carry no Host or Routing policy line: `scripts/plan-lint` reads a
plan without `Host: codex` as a Claude plan. Native-to-Claude conversion uses the
preview and approval process of the plugin's README.md §Migrating Codex plans
to codex-v5: preserve raw axes and previous assignments, and explicitly
recalculate Claude's unweighted total for its own policy.
