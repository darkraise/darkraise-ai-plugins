# Native host execution

These rules apply on both native hosts, Codex and Antigravity. Identify the
host from callable tool schemas, never from an executable on the path. If the
host is ambiguous, required dforge skills are missing, or model and effort
capabilities are not advertised, stop with the missing prerequisite. Shared
skill invocation activates this path; no Claude `Skill` hook is needed.

Each host's profile supplies the values these rules refer to: its routing
table, its judge floor, its dispatch tool and its scripts. The Codex profile is
[native-codex.md](native-codex.md); the Antigravity profile is
[native-antigravity.md](native-antigravity.md).

## Scoring and assignment

Read the four raw axis definitions in [ladder.md](ladder.md). Each axis remains
an integer from 0 through 3. Apply Rule S first: files + spec + coupling must be
less than 4, and spec must be less than 3. Then calculate the native routing score:

`files + spec + coupling + 2 × risk`

The maximum is 9: the reducible subtotal contributes at most 3, weighted risk
at most 6. All scores 0–9 are reachable without weakening Rule S. Claude uses
the unweighted total in ladder.md; its assignment and external CLI tables do
not apply to a native host.

A native plan carries a `Host:` line naming its host and a `Routing policy:`
line naming the host's policy (the profile gives both). Every task contains an
`Evaluation` line, which preserves all four raw axes and explicitly labels the
weighted routing score, for example:

```text
**Evaluation:** files=1, spec=1, coupling=1, risk=2; weighted routing score=7
```

The session implements every task, so a task carries no `Implementer` or
`Assignment source` line; an older plan's lines are ignored. The weighted
score is a rank in the host's routing table, which maps it to a model and a
reasoning effort.

## Execution modes and session ends

The plan's `**Execution:**` line names the native pair. A native plan is
inline, heavy tasks included, and its session implements every task. A native
plan therefore carries no delegated task, and `scripts/task-brief` writes it no
`**Dispatch:**` or `**Review:**` line. The task loop opens each task with
`scripts/task-brief --open PLAN_FILE N`, as on Claude Code. A task whose
`**Evaluation:**` line reads `risk=3` is reviewed by hand with a native judge
at the host's judge floor or above ([delegated-task.md](delegated-task.md)
§The session review loop); otherwise dforge:executing-plans dispatches nothing
here but its ruling seat and the final review.

The Execution pair runs the main session, so it is sized to what that session
does, not to the judge floor. The session implements every task, so the pair
is the execution tier at the plan's highest weighted routing score.
`scripts/plan-lint` warns on any other pair and errors on an inline pair below
that score.

`scripts/review-route` exits 2 for a task, a ruling or the final review on
every native plan by design: seats come from the host's profile, not from the
Claude roster. The task reviewer, the ruling seat and the final-review seat are
all native judges at the host's judge floor or above, dispatched as Dispatch
and review below describes. An exit 2 is never a reason to fall back to a
Claude agent name. One route answers on a native plan, printing the seat as
`primary=native:<seat>`:

- `--plan-round <r>` prints the judge seat and `cap=`, from each task's raw
  total (files+spec+coupling+risk, 0-6) under the bands of `review-route`'s
  `cap_for` (a highest total of 6 gives cap 3, 4 or 5 gives 2, anything lower
  1), never from the weighted routing score.

Sessions end on the count rule rather than on a budget verdict: hand off after
every 3 completed tasks, or after any task that needed 3 or more fix rounds.
The host's session script `checkpoint PLAN N` applies the rule, and
`scripts/task-close` runs it for you. A budget line may carry a measured
number, but its verdict stays `unknown` while no budget is set for the host, so
the count rule, not the number, decides when to hand off. `scripts/next-step`
takes `--host <host>` on its `--draft` and `--adhoc` paths so the resume block
names the host's client; for a plan it reads the `Host:` line from the header
itself.

## Dispatch and review

Use the host's native dispatch tool with an isolated context and explicit
model and reasoning effort (or the profile's agent and tier). Never assume
full-history forks accept overrides. Include all of the following directly in
each child's task message:

- Its implementer or judge role and the applicable role instructions.
- Task brief, approved files, repository instructions, and relevant criteria.
- The verification-before-completion instructions and required evidence.
- Its exact model/effort and the expected report format.
- For judges: no further delegation. Select the report contract from the restriction mode below and replace any conflicting file-write or short-reply instructions in the role template before dispatch. With an enforced report-file exception, the judge writes that file and returns its path; with read-only access or instruction-only restrictions, it writes nothing and returns the full report as text.

Claude agent frontmatter does not supply native restrictions or skill context.
The three restriction modes, strongest first:

- **Enforced read-only.** Use it when the host provides it. The judge writes
  nothing and returns the full report as text; the controller writes it after
  verification.
- **Enforced with a report-file exception.** When the host can scope a write to
  the designated report file only, the judge writes that one file and returns
  its path.
- **Instruction-only.** When the host cannot enforce read-only access, disclose
  that restrictions are instruction-only, and run the snapshot fallback below.

Record the restriction mode in the ledger.

### Snapshot fallback for instruction-only judges

An instruction-only judge writes **no files**, including its report: it
returns the full report in its reply. Allow read-only file inspection commands,
not tests or other commands that can write. Ensure no concurrent writers
(Acceptance QA waits for review), and capture the checkout and protected
workflow state before dispatch:

```bash
source <plugin-root>/scripts/lib/worktree-snapshot.sh
dr_review_snapshot <worktree> <snapshot-outside-protected-roots> <state-root> <docs-root> <progress-root> <handoff-root> <preference-state>/native
# Dispatch the read-only judge and receive its report as text.
dr_task_assert_snapshot <snapshot-outside-protected-roots>
# Only after a successful comparison, save the returned report.
```

Use a writable scratch directory outside the checkout and all protected roots.
In an automated run, use the review scratch directory the controller provides
separately from its records (the host's profile names its variable). The
snapshot helper creates comparison files beside the baseline, so a
checkout-local `TMPDIR` does not affect the check. If no suitable scratch
directory is writable, use enforced read-only review or report the missing
capability before dispatch.

Resolve the protected directories from `dforge-path` and the active plan's
configured stores. Also include `preferenceState/native` from the host's
session script `show` (§Host scripts): thread preferences and checkpoints live
in the primary checkout even when review runs in a linked worktree. Include
external mirrored documents/progress/handoffs as well as local ignored state;
keep the snapshot outside all those roots. Missing roots may be supplied so
their creation is detected. A configured root may resolve through a symlink;
changes to that resolution are detected. Nested symlinks within protected
state are refused: use enforced read-only review for those layouts. Every file
in the supplied roots is protected, including other reports and ledgers; there
are no report-output exceptions. The ordinary `dr_snapshot` is for task
recovery and omits ignored files: it is insufficient for this review fallback.

Any HEAD, index, tracked-file, nonignored untracked-file, or protected-state
change invalidates the review. Preserve changes for inspection. Unrelated ignored
build/cache directories are not covered. These checks detect drift, not authorship.
If user/task policy requires enforced isolation, stop when the client cannot
provide it; instruction-only review is unavailable.

### Judges and process roles

Judges start at the host's judge floor or above. A host profile that cannot
reach its floor for some seats names those seats and the model they run as.
The session then records the shortfall in the ledger rather than substituting
a model from another provider. For rubric routing, evaluate
the bounded review brief itself. An implementer task with spec=3 must first
receive approach work; do not submit its unresolved implementation axes as a
judge assignment or invent passing axes. Every review uses a separate agent
context with the full review package, never the implementer's conversation.
Preserve existing criteria scoring, advisor approach selection, one native
judge per risk-3 task review, and the five-round review cap. Raw risk stays
0–3; its doubled score contribution is not a new risk category. Ten execution
tiers do not grant ten review rounds. For native final branch review use
independent native reviewer contexts; do not invoke an external CLI round.
Independence here does not guarantee cross-provider review. Record the
restriction mode and this limitation in the ledger.

The process roles take native seats too. The architecture critic and every
review lens are native judges at the host's judge floor or above, with no file
writes beyond their report files. Acceptance QA is a native implementer at the
seat the host's profile names, dispatched with
[acceptance-qa.md](acceptance-qa.md).

### Lens selection for the final review

`scripts/lens-route` exits 2 on a native plan, as `review-route` does, so pick
the lenses by hand. For a risk-3 task review they are the ids on the task's
`**Lenses:**` line, uncapped. For the final review, read each
`criteria/lenses/*.md` `Applies:` line against the branch diff and take the
matching lenses in priority order (security, ui-ux, silent-failures,
test-quality, code-quality), gated as `scripts/lens-route` gates them by the
ledger's `Review depth:` line: at `light` run only security; at `standard` run
at most 2 lenses besides test-quality and code-quality, which run whenever they
apply; at `full` run every match. Never run more than `lensCap` in all
(`scripts/dforge-config get lensCap`; `0` runs none), and name the rest as
skipped in the report. Ledger each lens you skip as
`final review lens-skipped <id> reason=depth` (a light-depth skip) or
`final review lens-skipped <id> reason=cap`; with `lensCap` 0, write
`final review lenses off` instead of skipped lines. When the plan has fewer
tasks than the `lensMinorFrom` setting
(`scripts/dforge-config get lensMinorFrom`, default 20) and any lens runs, add
the `lens-floor important` sentence of [final-review.md](final-review.md) to
every lens prompt. code-quality has no lens file of its own: pick its parts
(the `lang-*` lenses, `type-design`, `docs-comments`) by reading each part
file's `Applies:` line against the branch diff, and run the matching parts as
one lens seat, which counts as one lens toward `lensCap`. Then write the lines
final-review.md's Retained lines names. An `Applies: ui-paths` clause matches a
changed file that `scripts/ui-proof paths` lists, and only when the project has
a UI profile (`<docs>/ui-ux/profile.md`) or the plan's spec has a
`## UI/UX contract`.

## Other native review entry points

Standalone code review, milestone audits, documentation distillation and test
simplification use this same native judge protocol. On a native host, do not
run `seat-floor` to obtain a Claude role or pass `subagent_type`. Choose a
native judge at the host's judge floor or above, supply an isolated context
and explicit model and effort (or the profile's agent and tier), and include
that skill's criteria and role brief in the task message. Read-only file
commands replace Claude-specific Read/Grep tools and no-shell wording; test
execution remains the controller's responsibility. Apply the restriction and
report-handling rules above to every such judge.

## Questions

A required question pauses the work until your human partner answers it.
Showing a question does not pause a native host by itself: decide whether the
answer is needed to choose scope, approach or the next action, and if it is,
ask and do not continue while it is pending. A tool returning, an empty or
cancelled response, a preselected option, silence or elapsed time is not an
answer. `scripts/ask` is a Claude Code mechanism and does not apply here. Each
host's tools reference gives the mechanism: [codex-tools.md](../skills/using-dforge/references/codex-tools.md#asking-your-human-partner)
for Codex, [antigravity-tools.md](../skills/using-dforge/references/antigravity-tools.md#asking-your-human-partner) for Antigravity.

## Host scripts

| Host | Session script | Config script | Controller |
| --- | --- | --- | --- |
| Codex | [native-codex.md §Host scripts](native-codex.md#host-scripts) | [native-codex.md §Host scripts](native-codex.md#host-scripts) | [native-codex.md §Host scripts](native-codex.md#host-scripts) |
| Antigravity | `scripts/antigravity-session` | `scripts/antigravity-config` | none: the unattended auto run is not available on Antigravity yet |
