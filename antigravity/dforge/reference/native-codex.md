# Native Codex execution

The rules both native hosts share are in [native-host.md](native-host.md); this
file is the Codex profile and holds Codex's values and tools only.

This policy applies only when the active host exposes native Codex agent tools.
Identify the host from callable tool schemas, never from a `codex` executable.

## Scoring and assignment

Score each task as [native-host.md](native-host.md) §Scoring and assignment
says. New Codex plans contain `Host: codex` and `Routing policy: codex-v5`.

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

A Codex plan runs as [native-host.md](native-host.md) §Execution modes and
session ends says. The Codex values:

- The judge floor is rank 8 (`gpt-6.2-astra / high`, Astra high): the task
  reviewer of a `risk=3` task, the ruling seat and the final-review seat are
  native judges at Astra high or above.
- `review-route --plan-round <r>` prints the judge floor's pair as
  `primary=native:<model>/<effort>`.
- Design handoffs from `scripts/next-step` launch `gpt-6.2-sol / high`.
- The budget line reads `budget: 187k measured — unknown — source: rollout`,
  measured from the Codex rollout; no Codex budget is set, so the count rule
  decides.
- `scripts/codex-session checkpoint PLAN N` applies the count rule.

This plugin declares no native session-start hook. Follow [native startup](codex-startup.md), which reads scoped Codex settings and captured run choices. `scripts/dforge-config workflow --host codex` also reads those values, and `scripts/codex-config` sets them. `autoRun=on` selects [the native controller](codex-auto-run.md), `scripts/codex-auto`, which drives Codex App Server, after execution is authorized; `ask` is the native default. An active worker never launches another controller.

## Dispatch and review

Dispatch with `spawn_agent` in an isolated context, with an explicit model and
reasoning effort and no `subagent_type`, following the judge protocol in
[native-host.md](native-host.md) §Dispatch and review. The Codex values:

- Judges, the architecture critic and every review lens run at rank 8 (Astra
  high) or above.
- Acceptance QA is a native implementer at `gpt-6.2-sol / high` (the
  `impl-sonnet-high` row).
- Use enforced read-only restrictions when the client advertises them. For
  the snapshot fallback, `preferenceState/native` comes from
  `scripts/codex-session show`.
- In an automated run, the review scratch directory is
  `$DFORGE_CODEX_REVIEW_SCRATCH`.
- For native final branch review, do not invoke a Codex CLI round.

## Other native review entry points

Standalone code review, milestone audits, documentation distillation and test
simplification follow [native-host.md](native-host.md) §Other native review
entry points. On Codex, do not run `seat-floor` to obtain a Claude role or pass
`subagent_type`: choose an advertised native judge at rank 8 or above and
dispatch it with `spawn_agent`.

## Claude plans

Claude plans carry no Host or Routing policy line: `scripts/plan-lint` reads a
plan without `Host: codex` as a Claude plan. Native-to-Claude conversion uses the
preview and approval process of the plugin's README.md §Migrating Codex plans
to codex-v5: preserve raw axes and previous assignments, and explicitly
recalculate Claude's unweighted total for its own policy.

## Host scripts

The Codex session script is `scripts/codex-session`, its config script
`scripts/codex-config`, and its controller `scripts/codex-auto`
([native-host.md §Host scripts](native-host.md#host-scripts) lists the other
hosts).
