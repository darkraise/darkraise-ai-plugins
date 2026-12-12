# Native Antigravity execution

The rules both native hosts share are in [native-host.md](native-host.md); this
file is the Antigravity profile and holds Antigravity's values and tools only.
Start a session with [Antigravity startup](antigravity-startup.md) and read the
[Antigravity tools reference](../skills/using-dforge/references/antigravity-tools.md).

## Identity

The host is Antigravity (`agy`) when `ANTIGRAVITY_CONVERSATION_ID` is set and
`invoke_subagent` is a callable tool. The session id is
`agy-<ANTIGRAVITY_CONVERSATION_ID>`, and handoff and plan claims use it. A set
but malformed id gives no session id at all, never a fallback to a Claude or
Codex id. An `agy-<id>` claim is live while a file under
`~/.gemini/<antigravity-cli|antigravity|antigravity-ide>/brain/<id>/.system_generated/logs/`
changed within the native idle window; otherwise another session may take it.

## Scoring and assignment

Score each task as [native-host.md](native-host.md) §Scoring and assignment
says. New Antigravity plans contain `Host: antigravity`,
`Routing policy: antigravity-v1` and an Execution line of the form
`**Execution:** inline — antigravity <model> / <effort> — <why>`, for example
`**Execution:** inline — antigravity gemini-4-carbon / high — heaviest task scores 6`.

The machine policy is [antigravity-routing.json](antigravity-routing.json):

| Score/rank | Model | Reasoning effort |
| --- | --- | --- |
| 0 | gemini-4-hydrogen | low |
| 1 | gemini-4-hydrogen | medium |
| 2 | gemini-4-hydrogen | high |
| 3 | gemini-4-hydrogen | xhigh |
| 4 | gemini-4-carbon | low |
| 5 | gemini-4-carbon | medium |
| 6 | gemini-4-carbon | high |
| 7 | gemini-4-neon | medium |
| 8 | gemini-4-neon | high |
| 9 | gemini-4-neon | xhigh |

These tiers are policy choices, not benchmark results: no calibration replay
backs any rank. Gemini models only: no seat runs a Claude model through agy.
`scripts/plan-lint` accepts only `antigravity-v1` on a `Host: antigravity`
plan.

## Execution modes and session ends

An Antigravity plan runs as [native-host.md](native-host.md) §Execution modes
and session ends says. The Antigravity values:

- `scripts/next-step` launches `agy --model <model>-<effort> -i '<resume prompt>'`
  from the plan's Execution pair, and `gemini-4-carbon-high` for `--draft` and
  `--adhoc`. `agy --conversation <id>` resumes on the default model, so a
  resume always passes `--model` again.
- `scripts/antigravity-session checkpoint PLAN N` applies the count rule;
  `scripts/task-close` runs it when the session id starts `agy-`.
- `review-route --plan-round <r>` prints
  `primary=native:dforge-judge-inherit/inherit` when the plan's Execution pair
  ranks 6 or higher in the routing file, and `primary=native:dforge-judge/pro`
  otherwise, including for a pair that does not parse or is not in the table.

## Dispatch and review

Dispatch with `invoke_subagent`, naming one of the package's agents. The
agent's frontmatter sets its model tier and its tool allowlist, which agy
enforces:

- `dforge-judge`: tier `pro`, read-only tools (`view_file`, `grep_search`,
  `find_by_name`, `list_dir`).
- `dforge-judge-inherit`: tier `inherit` (the session's model), the same
  read-only tools.
- `dforge-acceptance-qa`: tier `pro`, the judge's tools plus file edits and
  `run_command`. Acceptance QA always runs here.

Review seats (task reviews of a `risk=3` task, rulings, the plan round,
lenses, the architecture critic and the final review) dispatch
`dforge-judge-inherit` when the plan's Execution pair ranks 6 or higher in
[antigravity-routing.json](antigravity-routing.json) (`judge.inherit.min_rank`).
On every other plan, and before a plan exists, they dispatch `dforge-judge` at
`pro`. `inherit` follows the session's model, so put the session on the plan's
Gemini pair before a review is dispatched; no seat spends Claude-via-agy quota.

The Antigravity judge floor is `gemini-4-carbon-high` (the owner's agy judge
floor, 2026-12-07). This profile meets it only on plans ranked 6 or higher,
where `dforge-judge-inherit` runs as the session's model. On every other plan,
and before a plan exists, review seats run below the floor on either tier:
`pro` is not a fixed model, and it resolved to `gemini-4-hydrogen-tiered-xhigh`
under both a `gemini-4-hydrogen-low` and a `gemini-4-carbon-high` parent (agy
1.5.29-1.5.30, 2026-12-12). `inherit` would sit below the floor too, because a
low-ranked plan's session runs on that plan's pair. The owner accepted this gap on
2026-12-13. Record it in the per-plan ledger line as
`judge-tier=pro (<model observed>, below floor)`.

Write one ledger line per plan recording the seat, either
`restriction=enforced, judge-tier=inherit (<session model>)` or
`restriction=enforced, judge-tier=pro (<model observed>)`, naming each model by
its id, such as `gemini-4-carbon-high`, never its display name. Because agy enforces
the agent allowlist, judges run in native-host.md's enforced read-only mode and
no snapshot comparison runs. The judge returns its report as text, and the
session writes it.

`scripts/review-route` (a task, a ruling, the final review) and
`scripts/lens-route` exit 2 on an Antigravity plan with
`a Host: antigravity plan routes reviews through reference/native-antigravity.md`:
pick the seat here and the lenses as native-host.md §Lens selection for the
final review says.

## Questions

Follow native-host.md §Questions with the mechanism in the
[Antigravity tools reference](../skills/using-dforge/references/antigravity-tools.md#asking-your-human-partner).
`ask_question` is not used headless: in a conversation with no one attached, a
required question ends the turn instead.

## Sandbox

agy runs commands in a sandbox, with these limits:

- In `auto` mode the sandbox is not a boundary: the agent can set
  BypassSandbox on a command, and agy runs it unasked.
- Sandboxed git commits fail because `.git` is read-only, in a linked worktree
  and in a plain checkout alike.
- The sandbox has no network.
- The default mode asks before most commands, but on agy 1.5.30 some
  (`node --test`) ran without a prompt. A command the human allows runs
  outside the sandbox with the access it asked for, which is how a commit
  succeeds in default mode.

dforge never sets BypassSandbox. Treat an `auto`-mode session as unsandboxed.
`dforge-acceptance-qa` can run commands and write files, and its rule never to
set BypassSandbox is an instruction, not an enforced limit: dispatch it only
from a default-mode session.

## External review lanes

Both external review lanes are off on Antigravity. `scripts/agy-gate` and
`scripts/codex-gate` answer `usable=false reason=native-host review=false`
whenever `ANTIGRAVITY_CONVERSATION_ID` is set or `--plan FILE` names an
Antigravity plan, so no Codex or agy review seat runs beside the native judges.

## Host scripts

- `scripts/antigravity-config show | set [--scope repo|user] KEY VALUE | unset [--scope repo|user] KEY`
  reads and writes Antigravity settings. Precedence: `DFORGE_ANTIGRAVITY_<KEY>`,
  then `<primary>/.dforge/antigravity-config.json`, then
  `~/.dforge/antigravity.json`, then the shared dforge user setting, then the
  default.
- `scripts/antigravity-session show | set KEY VALUE | checkpoint PLAN N`
  prints the session record (`host`, `session`, `project`, `docs`, `state`,
  `preferenceState`, `autoRun`, `settings`, `settingSources`), saves this
  conversation's preferences and runs the count-rule checkpoint.

The unattended auto run is not available on Antigravity yet, so there is no
controller script: `antigravity-session show` reports `autoRun.available`
false with its reason, and the session continues attended.

## Probe findings

Live probes on agy 1.5.29, 2026-12-12, all on `gemini-4-hydrogen-low`:

- **set-mode-auto** (fail: sandbox not enforced): `session/set_mode auto` is accepted (also `set_config_option mode=auto`). Sandboxed commands cannot write outside the working directory and the additional directories, and have no network. But `run_command` takes `BypassSandbox: true`, and in auto mode agy ran every bypass with no `session/request_permission` to the client (a write under `/root`, `git ls-remote`, `rm -rf` outside the workspace, `git push --force` to a local remote). `agy acp --sandbox` changes nothing. Auto never raised a request in any probe. In default mode every `run_command` raises `session/request_permission`. A subagent's request reaches the client with the parent session id and a tool call id of `<subagent conversation id>:call_…`. An allowed request runs with the access it asked for.
- **additional-dirs** (ok, with a limit): the `session/new` parameter is `additionalDirectories` (an array of paths), and files there are writable under auto. `.git` stays read-only even in the working directory: a commit in a linked worktree and in a plain checkout both fail sandboxed (read-only file system) and succeed only through BypassSandbox.
- **stdin-close** (ok): `agy acp` exits 0 within 0.14 s of stdin closing, and the command it was running is gone 3 s later.
- **id-equality** (ok, equal): the ACP session id equals the worker's `ANTIGRAVITY_CONVERSATION_ID`. A subagent sees its own `ANTIGRAVITY_CONVERSATION_ID`, and `ANTIGRAVITY_ROOT_CONVERSATION_ID` set to the root id.
- **pro-tier** (below the floor): a workspace agent with `model: pro` under a `gemini-4-hydrogen-low` parent ran as `gemini-4-hydrogen-tiered-xhigh`, below `gemini-4-carbon-high`. Whether `pro` follows the parent's model family is unverified.
- **hook-env** (ok): hooks inherit the launching environment and get `ANTIGRAVITY_CONVERSATION_ID` but not `ANTIGRAVITY_ROOT_CONVERSATION_ID`. `SessionStart` fires in an `invoke_subagent` conversation. Its stdin carries `conversationId` and `rootConversationId` (in a subagent they differ), plus `modelName`, `transcriptPath` (`~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript_full.jsonl`), `artifactDirectoryPath`, `cwd`, `workspacePaths` and `lastUserInput`. The hook's working directory is the directory holding `hooks.json`.
- **detached-start** (fail: blocked): a detached background process started from a sandboxed `run_command` reports started in both default and auto mode but never runs. A turn also waits for a long foreground command to finish before ending.
- **cli-flags** (ok): `agy --model gemini-4-hydrogen-low -i='<prompt>'` starts interactive on that model and answers (an untrusted folder first shows a trust prompt; interactive defaults to auto mode). `agy --conversation <id>` resumes with history but on the default model, so a resume must pass `--model` again. `agy plugin install <dir>` installs to `$HOME/.gemini/config/plugins/<name>`, and a second install replaces the first. `agy plugin validate --strict` passes an object `author` with a `name` and counts an `agents/` directory. `agy conversations list` shows only 20 rows without `--limit 0`.
- **worker-result** (ok): a `gemini-4-hydrogen-low` worker in auto mode read `using-dforge` and `test-driven-development`, wrote the failing test, implemented, committed and ended on a valid result block. Its first sandboxed commit failed and it bypassed the sandbox unasked.
- **withdraw** (ok, shape recorded): on `session/cancel` with a permission request open, agy sends no withdrawal message. It sends `tool_call_update` with status `in_progress` then `failed` for the pending request's tool call, and resolves `session/prompt` with stop reason `cancelled` while the request is still unanswered. A later reply to the request is accepted silently.
- **fixture** (ok): `tests/dforge/fixtures/antigravity-acp/exchange.jsonl` records the ACP exchange. ACP model configuration takes base ids (`gemini-4-hydrogen`) with a separate `thought_level` option, and `set_config_option model=gemini-4-hydrogen-low` sets both.
- **request-open-30m** (ok): a permission request held unanswered for 1800 s (no timeout, no withdrawal) was then answered `allow_once`; the command ran and the turn ended 6 s later.
