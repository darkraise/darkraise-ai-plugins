# agy ACP exchange fixture

`exchange.jsonl` is one raw ACP v1 session with `agy acp`, recorded on
2026-12-12 with agy 1.5.29 and the model `gemini-4-hydrogen-low`. Each line
is one JSON-RPC message as sent or received, with two added fields: `dir`
(`out` from the client, `in` from agy) and `t` (epoch milliseconds).

## How it was recorded

A scratch Node client spawned `timeout 900 agy acp` in a fresh `git init`
repository, with an environment stripped of `CLAUDE_*`, `CODEX_*` and
`ANTIGRAVITY_*`, and logged every line of stdin and stdout. The client
answered any client request other than `session/request_permission` with a
JSON-RPC error. The paths in the messages are that scratch repository.

## What it covers, in order

1. `initialize` with `clientCapabilities: {}`.
2. `session/new` with `cwd`, `mcpServers: []` and `additionalDirectories`.
3. `session/set_config_option` `{configId: "model", value: "gemini-4-hydrogen-low"}`:
   agy splits it into `model = gemini-4-hydrogen` and `thought_level = low`.
4. `session/set_mode` `auto`, then a tool-free prompt answered with
   `agent_message_chunk` updates and `stopReason: end_turn`.
5. `session/set_mode` `default`, then a prompt whose `run_command` raises
   `session/request_permission` (options `allow`/`allow_once` and
   `deny`/`reject_once`), answered `allow_once`.
6. A third prompt whose permission request is held open; the client sends
   `session/cancel`. agy then sends `tool_call_update` `in_progress` and
   `failed` for the pending tool call and resolves the prompt with
   `stopReason: cancelled` before the request is answered. The client then
   answers the request with `{outcome: {outcome: "cancelled"}}`.
7. `session/load` of the same session on the same connection, which replays
   the history as `user_message_chunk`, `agent_message_chunk` and
   `tool_call` updates.
