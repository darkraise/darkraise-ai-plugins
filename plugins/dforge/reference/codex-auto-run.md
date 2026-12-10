# Codex auto-run and configuration

dforge's native controller runs the full workflow through Codex App Server over a private stdio connection. It continues across turns and creates a fresh thread at a handoff. It uses the normal specs, plans, task ledgers, reviews and gates; it does not depend on Claude's cockpit or attach to an existing App conversation.

Requires Node, Git and an authenticated `codex` executable with App Server support. The hosting machine must stay running and allow the controller process and its storage. Availability of `codex app-server --help` is a preliminary check; start reports authentication, configuration and protocol errors. The controller requests `workspace-write` by default, with network disabled and explicit user approval routing. There is no bypass mode.

## Configure

Ask Codex to use `dforge:configuring-dforge`, for example “configure dforge to use worktrees and keep branches when finished”. Or use:

```bash
bash <plugin-root>/scripts/codex-config show
bash <plugin-root>/scripts/codex-config set autoRun ask
bash <plugin-root>/scripts/codex-config set worktree always
bash <plugin-root>/scripts/codex-config set finishAction keep
bash <plugin-root>/scripts/codex-config set maxTurns 40
bash <plugin-root>/scripts/codex-config set --scope user effort high
bash <plugin-root>/scripts/codex-config unset worktree
```

Precedence: valid environment override, repository override, Codex user override, shared dforge user setting, default. Codex's auto-run default is `ask`. Settings and allowed values come from `show`; each value reports its source. Repository overrides live in the primary checkout's `.dforge/codex-config.json`; Codex user overrides in `~/.dforge/codex.json`. Neither changes Claude settings. Environment names are `DFORGE_CODEX_` plus the uppercase underscored key, such as `DFORGE_CODEX_MAX_TURNS` or `DFORGE_CODEX_AUTO_RUN`. Invalid environment values are ignored. Settings are captured when a run starts; resume keeps that snapshot and grants a fresh bounded run budget. Start a new run to use changed settings.

`autoRun=on` selects the runner after execution is authorized and isolation/finish choices are resolved. `ask` offers unattended or attended full workflow. `off` suppresses the offer; an explicit `codex-auto start` is still an instruction to run. Fast mode does not start the full-workflow controller.

## Start and control

```bash
bash <plugin-root>/scripts/codex-auto start --plan docs/dforge/plans/PLAN.md --isolation current --finish keep
bash <plugin-root>/scripts/codex-auto status
bash <plugin-root>/scripts/codex-auto status RUN_ID
bash <plugin-root>/scripts/codex-auto pause RUN_ID
bash <plugin-root>/scripts/codex-auto resume RUN_ID --message 'The requested decision is ...'
bash <plugin-root>/scripts/codex-auto stop RUN_ID
```

Use `--spec FILE` to start before the plan is written. The artifact must be inside the checkout or its configured docs root. For isolation, create and enter the worktree first, then pass `--isolation separate`. Resolved `worktree` and `finishAction` settings can supply the flags. `--foreground` keeps the controller in the terminal; the default starts a background process. Status reports its PID, thread, last result, limits, pending request and next action. One runner can own a checkout at a time. Pause interrupts safely; stop is terminal; explicit resume preserves the thread and binds further work to the recorded checkout and branch.

Authoritative controller state lives under `~/.dforge/codex-runs/<repository-key>/<run-id>/`, outside the worker's writable roots. It contains `state.json`, `handoff.json` and `controller.log`. Native workflow artifacts retain their existing locations. Read status through the CLI; do not edit controller records by hand. A crashed controller can be resumed after its process is gone. Resume reads the previous turn from the saved thread before dispatching more work. It adopts a completed result and pauses for inspection if the previous outcome is unknown. A nonterminal turn must stay on the originally selected branch. A terminal merge or pull request can finish its authorized integration and cleanup. If cleanup changed or removed that checkout before the result arrived, run resume from another checkout of the same repository. The controller reads the stored thread history from there. A turn whose result was observed on an unauthorized branch remains rejected and available for inspection even after the branch is restored. For workspace-write runs, the controller grants the worker its own `DFORGE_CODEX_REVIEW_SCRATCH` directory under `~/.dforge/codex-review/<repository-key>/<run-id>/`. Reviewers can store comparison snapshots there, outside the checkout, ledger and controller records. Controller storage overlapping the checkout or configured docs root is refused. Limits pause the run, never silently mark it complete.

When status is `waiting`, inspect `pending`. Commands and file changes need an explicit decision for that request. For example, after the user approves:

```json
{"decision":"accept"}
```

Save that as a response file, then run the `nextAction` command from status. `decline` and `cancel` are also supported; session-wide acceptance is deliberately not offered. Input replies use `{"answers":{"question-id":{"answers":["text"]}}}` with a nonblank answer for every question. The fresh token binds the reply to one live request. When a live request expires, status retains its questions in `openQuestions`. Use the displayed `resume RUN_ID --message 'ANSWER'` action to answer them. The same action answers a structured `blocked` result. An unanswered question can coincide with a reported finish. In that case the controller records the answer and pauses for you to verify the saved result in the thread. Unsupported server requests stop with a diagnostic instead of being auto-approved. Do not run `respond` from the worker or infer consent from an auto-run preference.

## Worker contract

`DFORGE_CODEX_RUN_ID` identifies an active controller to `codex-session show`. In that case, honor its captured workflow, isolation and finish choices; do not offer or launch another run. Read the settings in that output instead of the Claude-only settings line. Implement only the authorized artifact. For a spec, write and review the native plan, then return `handoff` with the exact path in the planning result’s `planFile` field. Use `null` during planning turns before the plan is ready. Implementation starts in a fresh thread. When a planning handoff omits a usable path or Execution line, status shows `resume RUN_ID --plan FILE` so the user can select the reviewed plan. For an existing plan, resume its ledger. Follow risk-based task review, gates and the final independent review. If native reviewers are unavailable, pause with the missing prerequisite.

At plan selection, the controller captures the inline Codex model and effort from the plan’s Execution header. Configured model and effort each override their corresponding plan value. Status shows the effective pair and its sources under `execution`. A previously approved plan without an Execution header uses the captured configuration and host defaults.

Each turn returns the supplied structured result: `status`, `summary`, `next`, `verification`. This envelope replaces the usual final chat block; preserve the printed next-step in the handoff file and `next` field. Use `continue` for ordinary progress, `handoff` after writing the normal handoff/next-step notes and releasing the claim, `blocked` for an unresolved user decision, and `complete` only after verification, review and the authorized finish action. A handoff creates a new thread with the artifact and durable continuation summary. Do not claim completion merely because a turn ended. `finish=wait` requires a user answer at finishing, never silently becomes keep. Before changing integration branches, finish the workflow in that turn or return blocked; continuation remains bound to the selected checkout.

For required questions, follow [the Codex question policy](../skills/using-dforge/references/codex-tools.md#asking-your-human-partner): use a blocking question tool if available; otherwise return `blocked` with the question in `next`. An asynchronous question does not suspend the worker. Silence, a selected default or elapsed time cannot authorize continuation.

The protocol is documented at [Codex App Server](https://learn.chatgpt.com/docs/app-server). Tests use a deterministic local protocol fixture; live model execution depends on the user's authentication, available models and host permissions.
