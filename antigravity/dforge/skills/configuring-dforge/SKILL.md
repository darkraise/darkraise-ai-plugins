---
name: configuring-dforge
description: Use when the user wants to configure dforge, inspect settings, change workflow or worktree defaults, or set a native host's (Codex or Antigravity) auto-run model, limits and permissions
---

# Configure dforge

**Native questions:** Before asking on a native host, follow its question policy ([Codex](../using-dforge/references/codex-tools.md#asking-your-human-partner), [Antigravity](../using-dforge/references/antigravity-tools.md#asking-your-human-partner)). Required questions wait for an answer; apply already explicit settings requests without asking again.

On a native host (Codex or Antigravity), resolve this plugin's root from this skill file and run the host's config script ([native-host.md](../../reference/native-host.md#host-scripts) §Host scripts) as `bash <plugin-root>/scripts/<config script> show` in the user's checkout. This inspection does not require starting a workflow or resolving a workflow-plugin conflict. Show relevant settings, their values and sources, and the available choices from `schema`. Do not show the entire schema unless requested.

Apply explicit requests directly with `<config script> set KEY VALUE`. The default scope is this repository, shared across its worktrees. Use `set --scope user KEY VALUE` only when the user asks for defaults across repositories. `unset [--scope repo|user] KEY` removes that override. Re-read `show` and report the effective value; a higher-priority environment override may still win. If the user only asks to configure dforge, ask which settings to change, offering workflow/auto-run, isolation/finish, or model/limits. A settings change does not start a run.

Common choices:

| Setting | Choices |
| --- | --- |
| `autoRun` | `ask` (native default), `on`, `off`; on Antigravity the session stays attended whatever it says |
| `fastMode` | `ask`, `always`, `off` |
| `worktree` | `ask`, `always`, `never` |
| `finishAction` | `ask`, `keep`, `wait`, `merge`, `pr` |
| `model`, `effort` | Model ID or empty to inherit; effort `inherit`, `low`, `medium`, `high`, `xhigh` |
| `maxTurns`, `maxRuntimeMinutes`, `turnTimeoutSeconds`, `stallLimit` | Limits and ranges shown by `show` |
| `sandbox`, `networkAccess` | Codex only: `read-only` or `workspace-write`; network `false` or `true` |

Model IDs must be available to the user's native client: a Codex model on Codex, a Gemini model (`agy models`) on Antigravity. Do not claim that saving a model proves availability. No setting bypasses an approval. Running and resumed controllers retain their captured settings; changed defaults apply to new runs. Conversation-local answers in the host's session script still override startup defaults; update an existing explicit thread answer too when the user's request covers this thread.

Storage and examples: [native-codex.md](../../reference/native-codex.md) for Codex, [native-antigravity.md](../../reference/native-antigravity.md#host-scripts) for Antigravity. On Claude Code, use `scripts/dforge-config` and the cockpit settings interface instead.
