#!/usr/bin/env bash
# seat-floor keeps a review seat at or above the session's model: a seat below
# it is skipped for the kinds a session can go without and raised to the
# session's own judge for the rest. An unknown model on either side, and a
# Codex host, leave the seat as given.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
P="$HERE/../../plugins/dforge"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

TMP="$(mktemp -d)"
# MSYS_NO_PATHCONV is exported below so jq --arg values stay opaque, which
# also stops Git Bash converting a POSIX TMP for native git; hand git a
# mixed-form path it understands on every host.
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m "$TMP"); fi
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1
unset DFORGE_JQ CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_CODE_SESSION_ID AR_SESSION CLAUDE_PROJECT_DIR SEAT_FLOOR_HOST

REPO="$TMP/repo"
git init -q "$REPO"
mkdir -p "$REPO/docs"
printf '# Plan\n\n**Host:** codex\n\n### Task 1: First\n\nBody.\n' > "$REPO/docs/codex.md"
printf '# Plan\n\n**Host:** antigravity\n\n### Task 1: First\n\nBody.\n' > "$REPO/docs/antigravity.md"
printf '# Plan\n\n**Goal:** g\n\n### Task 1: First\n\nBody.\n' > "$REPO/docs/claude.md"
cd "$REPO"
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
KEY=$(printf '%s' "$(native "$(pwd)")" | tr -c 'A-Za-z0-9' '-')

no_model() { rm -rf "$HOME/.claude"; }
model_state() { # model_state <model id>
  mkdir -p "$HOME/.claude/dforge/sessions/state"
  jq -n --arg m "$1" --argjson now "$(($(date +%s) * 1000))" \
    '{session:"s-1", updated:$now, window:200000, model:$m, partial:false, launches:[]}' \
    > "$HOME/.claude/dforge/sessions/state/s-1.json"
}
model_transcript() { # model_transcript <model id>
  local t="$HOME/.claude/projects/$KEY/s-1.jsonl"
  mkdir -p "$HOME/.claude/projects/$KEY" "$HOME/.claude/dforge/sessions/by-id"
  printf '{"type":"assistant","isSidechain":false,"message":{"model":"%s","usage":{"input_tokens":1}}}\n' "$1" > "$t"
  jq -n --arg tp "$t" '{session_id:"s-1",transcript_path:$tp}' > "$HOME/.claude/dforge/sessions/by-id/s-1.json"
}
floor() { out=$(CLAUDE_CODE_SESSION_ID=s-1 bash "$P/scripts/seat-floor" "$@" 2>"$TMP/err"); status=$?; }

OPUS=dforge:judge-opus SONNET=dforge:judge-sonnet-high FABLE=dforge:judge-fable

# --- A11: a seat below the session is skipped for a kind that can go without ---
no_model; model_state claude-fable-5-2
floor --kind critic "$OPUS"
check "A11: a critic below a fable session is skipped" "$out" \
  "skip reason=below-session model=fable
Review skipped: critic — $OPUS is below the session's model (fable)"
check "A11: a critic below a fable session is skipped (exit 0)" "$status" "0"

# --- A12: a ruling is raised to the session's judge ---
no_model; model_state claude-opus-5-5
floor --kind ruling "$SONNET"
check "A12: a ruling below an opus session is raised" "$out" "seat=$OPUS raised-from=$SONNET model=opus"
check "A12: a ruling below an opus session is raised (exit 0)" "$status" "0"
no_model; model_state 'Claude-Opus-5-5[1m]'
floor --kind ruling "$SONNET"
check "A12: the family is read from the lowercased id" "$out" "seat=$OPUS raised-from=$SONNET model=opus"

# --- A59: a review somebody asked for is never skipped ---
no_model; model_state claude-fable-5-2
floor --kind requested "$OPUS"
check "A59: a requested review is raised, never skipped" "$out" "seat=$FABLE raised-from=$OPUS model=fable"

# --- each kind's treatment, below a fable session ---
# critic has its own row above (A11), and requested its own (A59).
for kind in plan-round rereview; do
  floor --kind "$kind" "$OPUS"
  check "each kind's treatment: $kind is skipped" "$out" \
    "skip reason=below-session model=fable
Review skipped: $kind — $OPUS is below the session's model (fable)"
done
for kind in task-review ruling ui-proof milestone distillation test-simplifier approach read-only; do
  floor --kind "$kind" "$OPUS"
  check "each kind's treatment: $kind is raised" "$out" "seat=$FABLE raised-from=$OPUS model=fable"
done

# --- at or above, unknown and Codex print the seat unchanged ---
no_model; model_state claude-sonnet-5-5
floor --kind ruling "$OPUS"
check "unchanged: a seat above a sonnet session" "$out" "seat=$OPUS"
no_model; model_state claude-opus-5-5
floor --kind critic "$OPUS"
check "unchanged: a seat at an opus session" "$out" "seat=$OPUS"
no_model; model_state claude-haiku-5-5
floor --kind ruling "$SONNET"
check "unchanged: a haiku session never raises" "$out" "seat=$SONNET"
no_model
floor --kind critic "$OPUS"
check "unchanged: no state file and no transcript" "$out" "seat=$OPUS"
check "unchanged: no state file and no transcript (exit 0)" "$status" "0"
model_state gpt-x
floor --kind critic "$OPUS"
check "unchanged: a model id of no family" "$out" "seat=$OPUS"
no_model; model_state claude-fable-5-2
floor --kind ruling dforge:nobody
check "unchanged: a seat with no agent file" "$out" "seat=dforge:nobody"
floor --kind ruling other:judge-opus
check "unchanged: a seat of another plugin" "$out" "seat=other:judge-opus"
floor --kind ruling Explore
check "unchanged: a built-in seat" "$out" "seat=Explore"
out=$(CLAUDE_CODE_SESSION_ID=s-1 SEAT_FLOOR_HOST=codex bash "$P/scripts/seat-floor" --kind critic "$OPUS" 2>/dev/null)
check "unchanged: SEAT_FLOOR_HOST=codex" "$out" "seat=$OPUS"
floor --kind critic --plan docs/codex.md "$OPUS"
check "unchanged: a Host: codex plan" "$out" "seat=$OPUS"
floor --kind critic --plan docs/antigravity.md "$OPUS"
check "unchanged: a Host: antigravity plan" "$out" "seat=$OPUS"
floor --kind ruling --plan docs/claude.md "$OPUS"
check "a Claude plan keeps the floor" "$out" "seat=$FABLE raised-from=$OPUS model=fable"

# --- usage ---
floor --kind nope "$OPUS"
check "A11: an unknown kind is a usage error" "$status" "2"
check "A11: an unknown kind is a usage error (stdout empty)" "$out" ""
check "A11: an unknown kind is a usage error (usage on stderr)" "$(grep -c 'usage:' "$TMP/err")" "1"
floor "$OPUS"
check "A11: no --kind is a usage error" "$status" "2"
check "A11: no --kind is a usage error (stdout empty)" "$out" ""
floor --kind critic
check "A11: no seat is a usage error" "$status" "2"
floor --kind critic "$OPUS" "$SONNET"
check "A11: two seats are a usage error" "$status" "2"
floor --kind critic --plan docs/none.md "$OPUS"
check "A11: a plan that is no file is a usage error" "$status" "2"
check "A11: a plan that is no file is a usage error (stdout empty)" "$out" ""

# --- the session's model: the state file first, then the transcript ---
no_model; model_state claude-fable-5-2; model_transcript claude-sonnet-5-5
floor --kind critic "$OPUS"
check "the state file outranks the transcript" "$(sed -n 1p <<<"$out")" "skip reason=below-session model=fable"
no_model; model_transcript claude-fable-5-2
floor --kind critic "$OPUS"
check "with no state file the transcript names the model" "$(sed -n 1p <<<"$out")" "skip reason=below-session model=fable"

# --- A12: a skill that dispatches a judge by name runs seat-floor first ---
# Wording a model follows: the table pins that each dispatch names the command
# and its kind, which no script-level check can reach.
while read -r file kind; do
  check "A12: each direct judge dispatch runs seat-floor first ($file)" \
    "$(grep -qF -- "seat-floor --kind $kind" "$P/$file" 2>/dev/null && echo named || echo missing)" "named"
done <<'TABLE'
skills/test-simplifier/SKILL.md test-simplifier
skills/closing-a-milestone/SKILL.md milestone
skills/distilling-docs/SKILL.md distillation
skills/selecting-approaches/SKILL.md approach
skills/using-dforge/SKILL.md read-only
skills/ui-ux/references/walkthrough.md ui-proof
skills/requesting-code-review/SKILL.md requested
skills/brainstorming/references/architecture-critic.md critic
TABLE

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
