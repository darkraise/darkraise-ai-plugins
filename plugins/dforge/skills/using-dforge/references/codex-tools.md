## First: one workflow plugin at a time

Before anything else in a Codex session, run
`node <plugin-root>/scripts/workflow-guard.mjs --host codex --self dforge` (the
plugin root is the parent of the `skills/` directory). Exit 3 means another
workflow plugin (dagents; dflow runs only on Claude Code) is enabled beside dforge: show the user its output
as it is, then stop, and use no dforge skill, command or agent until only one
of them is enabled. Any other exit: carry on.

## Subagent dispatch requires multi-agent support

Add to your Codex config (`~/.codex/config.toml`):

```toml
[features]
multi_agent = true
```

This enables the multi-agent tools that the review seats use.
Which tools you get depends on the multi-agent version your model
preset selects (current presets run V2; older ones run V1). Trust your
actual tool list over any table — including this one — when they
disagree.

- **Spawning:** give children a clean context with
  `spawn_agent {fork_turns: "none"}`; the default `"all"` copies your
  entire transcript into the child. On Codex 0.145+, role files under
  `~/.codex/agents/` attach to isolated forks via `agent_type`.
  Never assume a full-history fork accepts `model` and
  `reasoning_effort` overrides: whether it does is the active spawn
  schema's call, and it may inherit yours instead. Every routed dispatch
  sets both, so use an isolated fork for it
  ([native-codex.md](../../../reference/native-codex.md)).
- **Lifecycle:** V2 has no `close_agent`. Finished children are
  evicted automatically when slots are needed; leaving them unclosed
  costs nothing. Only V1 sessions have `close_agent` — there, close
  each reviewer when its review returns.
- **Model names:** never copy a model name from a skill, table, or old
  session into `spawn_agent` without checking it against your current
  spawn allowlist — V2 accepts only V2-capable presets and hard-errors
  on the rest.

## Older layout check

Codex runs no session-start hook, so nothing reports a repository or home that
still uses an older layout. Run `scripts/repo-audit` once at the start of a
session; if it prints an `older layout` line, use the `dforge:migrate` skill
before any other work.

## Waiting on children

`wait_agent` is an event subscription, not a poll: a long wait wakes
the moment a child produces mailbox activity, with the same latency as
a short one. Short-timeout polling buys nothing and costs a tool call —
and a context rebill — per poll. In measured sessions, roughly
two-thirds of all wait calls were short polls that timed out.

- While you still have local work, do not wait at all. A completed
  child's final answer is pushed into your mailbox and arrives with
  your next turn.
- When you are genuinely idle with children outstanding, wait in
  bounded stretches: `wait_agent` with `timeout_ms` 300000-600000
  (5-10 minutes). After each stretch — wake or timeout — post one
  status line, run `list_agents`, and chase any child that finished
  without reporting. Never stack polls shorter than five minutes; the
  event subscription wakes a bounded stretch just as fast as a short
  one.
- Completion mail cannot wake an idle controller (it is delivered
  without triggering a turn); covering that idle window is
  `wait_agent`'s only job. A stretch that times out with no activity
  is your cue to reconcile, not to shorten the next stretch.

## Model routing on spawns

Every `spawn_agent` you issue — including when you are yourself a
spawned child running a fan-out — sets `model` AND `reasoning_effort`
explicitly, from the rank table in
[native-codex.md](../../../reference/native-codex.md) §Scoring and
assignment and the rank the dispatching step names. Setting `model` alone is a trap: the child's effort
silently resets to that model's default, not to yours.

Ask your human partner to add a machine-level backstop to
`~/.codex/config.toml` so any spawn that slips through still routes to
a deliberate tier instead of silently inheriting the session's most
expensive model:

```toml
[agents]
default_subagent_model = "<a mid-tier model from your spawn allowlist>"
default_subagent_reasoning_effort = "medium"
```

## Environment Detection

Skills that create worktrees or finish branches should detect their
environment with read-only git commands before proceeding:

```bash
GIT_DIR=$(cd "$(git rev-parse --git-dir)" 2>/dev/null && pwd -P)
GIT_COMMON=$(cd "$(git rev-parse --git-common-dir)" 2>/dev/null && pwd -P)
BRANCH=$(git branch --show-current)
```

- `GIT_DIR != GIT_COMMON` → already in a linked worktree (skip creation)
- `BRANCH` empty → detached HEAD (cannot branch/push/PR from sandbox)

See `using-git-worktrees` Step 0 and `finishing-a-development-branch`
Step 1 for how each skill uses these signals.

## Ending on the next-step block

Codex has no Stop hook, so nothing holds a turn that ends without the next
step. Run `scripts/next-step` at every step a skill says to end on its block,
not only on an early stop: a plan finishing, a milestone audit's stop or
close, a handoff. Add `--host codex` to a `--project`, `--draft` or `--adhoc`
call, and end the message with the block it prints, verbatim.

`next-step` now uses `CODEX_THREAD_ID` (or `CODEX_SESSION_ID`) to infer the native host and a stable per-thread ad hoc key. Explicit `--host codex` and a resumed handoff's `--key` still win. If neither native nor Claude identity exists, run with `--target`, retain the key it prints, and pass that same `--key` on the write and subsequent calls. Never mint a new key for each turn.

Follow [native startup and preferences](../../../reference/codex-startup.md) when entering a skill directly. It surfaces the supported workflow, worktree and finish questions instead of assuming Claude startup hooks ran.

## Invoking a skill

Where a skill says to call the Skill tool with `dforge:<name>`, open
`<plugin-root>/skills/<name>/SKILL.md` and follow it in the same turn. Naming
the skill in a message is still not invoking it.

## Asking your human partner

Apply this policy whenever a skill asks for clarification, a preference or a
decision, including during execution. Honor answers and authorization already
given; ask only when something remains unresolved.

**A required question stays pending until the user answers.** Showing a question
does not itself pause Codex. Before asking, decide whether the answer is required
to choose scope, approach or the next action. If it is, ask and wait; do not
continue workflow execution while it is pending. Treat a question as optional
only when the work can proceed within existing authorization without its answer.
Identify optional questions as optional; independent work may continue while
waiting for that feedback, following the host's timing rules.

Choose by the active tool schema and current mode, not the tool's name alone:

| Available mechanism | Required question |
| --- | --- |
| Blocking question tool, such as `request_user_input` in Plan mode | Call it and wait for the user's answer. |
| Only an asynchronous tool, such as `request_user_input_async` | Ask once, leave the question pending, and yield control until the answer arrives. If the host requires a final message, say which answer is awaited and end the turn. |
| No usable question tool | Ask in the final chat message and end the turn on the question. |

Do not call a Plan-only tool outside Plan mode or switch modes merely to force
a blocking dialog. A tool returning successfully, an empty or cancelled response,
a preselected option, silence, or elapsed time is not an answer. Resume only when
the user supplies the required decision or explicitly changes the request so it
is no longer needed. Do not send duplicate questions or run sleep/poll loops to
simulate a blocking tool. Use the host's approval mechanism for permission
requests when its tool schema requires it.

For an active [Codex auto-run worker](../../../reference/codex-auto-run.md), use a
blocking question tool if available. Otherwise return the worker result with
`status: "blocked"` and the question in `next`; do not return `continue` or issue
an async question and then advance. The controller records a paused run. On
resume, check that the user supplied the decision; a resume command alone is
not an answer. If the decision is still missing, return `blocked` again.

`scripts/ask` records a question and releases a Claude Code Stop hook; it does
not wait for an answer. Without a plan or `CLAUDE_CODE_SESSION_ID` it exits 2.
On Codex use the policy above instead. This covers finishing-a-development-branch's
`scripts/ask "<question>"` and closing-a-milestone step 6. These instructions govern
agent behavior; they do not add a blocking dialog to the host UI.

## Codex App Finishing

When the sandbox blocks branch/push operations (detached HEAD in an
externally managed worktree), the agent commits all work and informs
the user to use the App's native controls:

- **"Create branch"** — names the branch, then commit/push/PR via App UI
- **"Hand off to local"** — transfers work to the user's local checkout

The agent can still run tests, stage files, and output suggested branch
names, commit messages, and PR descriptions for the user to copy.

## Finish preference

Ask the finish preference before a run and record it. Finishing carries out a
recorded choice at once, so it needs no scheduler
([finish-preference.md](../../../reference/finish-preference.md)).

## darkmem at session start

Codex runs no hooks. In a repository that syncs with darkmem
(`bash <plugin-root>/scripts/dforge-path project` prints its project), or one
with a family still in the mirror (`bash <plugin-root>/scripts/dforge-path store`
names `darkmem`), start each session with
`bash <plugin-root>/scripts/darkmem-sync reconcile`, then `bash <plugin-root>/scripts/darkmem-sync pull`,
and read what they print: a `darkmem-sync reconcile:` line names a family
that moved or stayed and why. At the stop points
[project-state.md](../../../reference/project-state.md) §darkmem sync points
names, run `bash <plugin-root>/scripts/darkmem-sync push`;
nothing pushes for you at the end of a turn.

## Native cockpit

Use [dforge:codex-cockpit](../../codex-cockpit/SKILL.md) for the native MCP statusline. It shows workflow progress and question counts alongside supplied Codex metrics, refreshing automatically. Select it through `/statusline`; bind the displayed plan with `scripts/codex-statusline --select-plan FILE`. There is no Markdown/sidebar fallback.
