---
name: configuring-dforge
description: Use when the user wants to configure dforge, inspect settings, change workflow or worktree defaults, or set Codex auto-run model, limits and permissions
---

# Configure dforge

**Codex questions:** Before asking, follow [the Codex question policy](../using-dforge/references/codex-tools.md#asking-your-human-partner). Required questions wait for an answer; apply already explicit settings requests without asking again.

On Codex, resolve this plugin's root from this skill file and run `bash <plugin-root>/scripts/codex-config show` in the user's checkout. This inspection does not require starting a workflow or resolving a workflow-plugin conflict. Show relevant settings, their values and sources, and the available choices from `schema`. Do not show the entire schema unless requested.

Apply explicit requests directly with `codex-config set KEY VALUE`. The default scope is this repository, shared across its worktrees. Use `set --scope user KEY VALUE` only when the user asks for defaults across repositories. `unset [--scope repo|user] KEY` removes that override. Re-read `show` and report the effective value; a higher-priority environment override may still win. If the user only asks to configure dforge, ask which settings to change, offering workflow/auto-run, isolation/finish, or model/limits. A settings change does not start a run.

Common choices:

| Setting | Choices |
| --- | --- |
| `autoRun` | `ask` (Codex default), `on`, `off` |
| `fastMode` | `ask`, `always`, `off` |
| `worktree` | `ask`, `always`, `never` |
| `finishAction` | `ask`, `keep`, `wait`, `merge`, `pr` |
| `model`, `effort` | Model ID or empty to inherit; effort `inherit`, `low`, `medium`, `high`, `xhigh` |
| `maxTurns`, `maxRuntimeMinutes`, `turnTimeoutSeconds`, `stallLimit` | Limits and ranges shown by `show` |
| `sandbox`, `networkAccess` | `read-only` or `workspace-write`; network `false` or `true` |

Model IDs must be available to the user's Codex installation. Do not claim that saving a model proves availability. No setting bypasses an approval. Running and resumed controllers retain their captured settings; changed defaults apply to new runs. Thread-local answers in `codex-session` still override startup defaults; update an existing explicit thread answer too when the user's request covers this thread.

Storage and examples: [Codex auto-run and configuration](../../reference/codex-auto-run.md). On Claude Code, use `scripts/dforge-config` and the cockpit settings interface instead.
