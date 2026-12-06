#!/usr/bin/env bash
# The test seams both implementations honour: a fixed clock (DFORGE_NOW), a
# pause at a named point (DFORGE_PAUSE_AT, DFORGE_PAUSE_DIR) and a failure at
# a named read (DFORGE_FAIL_AT); and the implementation the run log records.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
AR="$HERE/../../plugins/dforge/scripts/auto-run"
LIB="$HERE/../../plugins/dforge/scripts/lib"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
. "$HERE/fixtures/cockpit-ack.sh"
cockpit_ack_start "$HOME"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1 DFORGE_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset CLAUDE_CODE_SESSION_ID AR_SESSION CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_PROJECT_DIR DFORGE_BUDGET DFORGE_JQ DFORGE_FLOCK \
  DFORGE_NOW DFORGE_PAUSE_AT DFORGE_PAUSE_DIR DFORGE_FAIL_AT DFORGE_IMPL

REPO="$TMP/repo"
git init -q -b main "$REPO"
git -C "$REPO" commit -q --allow-empty -m init
SPEC=docs/dforge/specs/2026-10-13-widget-design.md
beat() { # beat <session> [epoch]: the heartbeat a live cockpit writes, now unless given
  local f
  f="$HOME/.claude/dforge/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "${2:-$(date +%s)}" > "$f"
}
ar() { (cd "$REPO" && bash "$AR" "$@"); }
field() { jq -r --arg f "$1" '.[$f] | tostring' "$(run_state_file "$REPO")" | tr -d '\r'; }
# wait_for FILE — up to ten seconds for FILE to exist.
wait_for() { local i; for i in $(seq 100); do [ -e "$1" ] && return 0; sleep 0.1; done; return 1; }

# --- clock: every timestamp the start writes comes from DFORGE_NOW ---
beat s-1 1700000000
DFORGE_NOW=1700000000 ar --session s-1 start --spec "$SPEC" --register docs/r.md >/dev/null 2>&1
check "clock: DFORGE_NOW gives the run's startedAt" "$(field startedAt)" "2023-11-14T22:13:20Z"

# --- pause: ar-update-locked holds a run-state update under its lock ---
beat s-1
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null 2>&1
P="$TMP/p"; mkdir -p "$P"
(cd "$REPO" && DFORGE_PAUSE_AT=ar-update-locked DFORGE_PAUSE_DIR="$P" bash "$AR" --session s-1 ruling add seam-ruling >/dev/null 2>&1) &
pid=$!
wait_for "$P/ar-update-locked.reached"
sleep 1
running=$(kill -0 "$pid" 2>/dev/null && echo running || echo exited)
: > "$P/ar-update-locked.go"
wait "$pid"; status=$?
check "pause: ar-update-locked waits for its go file, then the ruling lands" \
  "$([ -e "$P/ar-update-locked.reached" ] && echo reached):$running:$status:$(ar --session s-1 ruling list 2>/dev/null | grep -c seam-ruling)" \
  "reached:running:0:1"

# --- lock-held: the pause sits inside dr_locked, with the lock taken ---
L="$TMP/l"; mkdir -p "$L"
( DFORGE_FLOCK=no-such-flock DFORGE_PAUSE_AT=lock-held DFORGE_PAUSE_DIR="$L"
  . "$LIB/lock.sh"
  dr_locked "$TMP/base" true ) &
pid=$!
wait_for "$L/lock-held.reached"
held=$([ -d "$TMP/base.lockd" ] && echo held || echo free)
: > "$L/lock-held.go"
wait "$pid"; status=$?
check "lock-held: the point is reached while BASE.lockd exists" \
  "$([ -e "$L/lock-held.reached" ] && echo reached):$held:$status:$([ -e "$TMP/base.lockd" ] && echo left || echo gone)" \
  "reached:held:0:gone"

# --- fail: ar-state-read fails the bound check as a failed jq read did ---
# The literals are what DFORGE_JQ=false auto-run status printed before the seam.
err=$(cd "$REPO" && DFORGE_FAIL_AT=ar-state-read bash "$AR" --session s-1 status 2>&1 >/dev/null); status=$?
check "fail: ar-state-read gives the failed read's message and exit" "$status:$err" \
  "3:auto-run: no auto run is bound to this session"
check "fail: without the seam the run is bound" "$(ar --session s-1 status >/dev/null 2>&1; echo $?)" "0"

# --- impl-sh: the shell's start row records its implementation ---
DFORGE_IMPL=sh ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null 2>&1
version=$(jq -r .version < "$HERE/../../plugins/dforge/.claude-plugin/plugin.json" | tr -d '\r')
row=$(awk -F '\t' '$2 == "start" { d = $5 } END { print d }' "$REPO/.dforge/sdd/auto-run-log.tsv" 2>/dev/null)
check "impl-sh: the start row's detail carries impl=sh" "$row" "$SPEC impl=sh version=$version"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
