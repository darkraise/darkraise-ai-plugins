---
name: codex-auto-run
description: Use on Codex when the user wants unattended dforge execution, or to start, inspect, pause, resume, stop or answer a native auto-run
---

# Codex auto-run

Read [the native runner contract](../../reference/codex-auto-run.md). Resolve the plugin root from this file; run scripts in the selected project checkout. This is a local controller using a separate Codex thread. It does not keep this App conversation awake or run while its host is shut down.

For status or control, run `scripts/codex-auto status` first, select the user's run, and show status, progress and next action. Never start a duplicate implementation in a checkout with an active runner. `pause ID` interrupts and preserves progress; `resume ID [--message TEXT]` continues the recorded thread; `stop ID` is terminal. Confirm the resulting status, including `workerAlive`, before reporting a pause or stop as finished. A dead worker is recovered by explicit resume, which verifies checkout identity. A changed branch must be restored before resuming.

For a new run:

1. Read the approved spec or plan. Resolve unresolved design choices before launch; the user must have authorized execution. Use [native startup](../../reference/codex-startup.md) for preferences. An explicit request to run settles auto-run consent.
2. Apply the selected worktree using using-git-worktrees, then enter it. `--isolation separate` requires an existing linked worktree. Reuse explicit choices from this conversation and saved preferences; do not ask again. Resolve the finish action and base using [finish-preference.md](../../reference/finish-preference.md); preserve existing records. Unresolved finish choice needs an answer; `wait` pauses at finishing.
3. Run `scripts/codex-auto start --plan PATH --isolation current|separate --finish keep|wait|merge|pr` (use `--spec PATH` before planning). Start only one implementation owner. When launch succeeds, stop implementing the same work in this conversation.
4. Inspect `status ID` to confirm startup. Report the run ID and commands to check, pause and stop it. A failed or dead worker is not a successful unattended launch. If the host prohibits background processes or writing controller storage, show the exact error and the local command to run; never bypass sandbox restrictions.

Pending approvals: display the exact command, reason, requested access, or proposed file changes from `pending`, then obtain the user's explicit decision. Never approve yourself because the run was authorized. Write `{"decision":"accept"}` or `decline`/`cancel` to a response file and call `respond ID --request TOKEN --response-file FILE` using the current pending token. For user-input questions use `{"answers":{"question-id":{"answers":["user's answer"]}}}`. A stale request needs a fresh status check and a new user decision. Do not fabricate answers. Remove the response file after delivery.

On `paused`, report the reason and the resume command. On `complete`, report the recorded verification and finish result; do not claim a push or merge without evidence. On `failed`, preserve the reason and progress; diagnose before resuming.
