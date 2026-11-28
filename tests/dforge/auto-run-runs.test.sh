#!/usr/bin/env bash
# Every auto run keeps its own run file under the primary's sdd/auto-run/, so
# several runs share one repository, each in its own execution workspace.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
AR="$HERE/../../plugins/dforge/scripts/auto-run"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
has() { # has <name> <text> <needle>
  case $2 in *"$3"*) check "$1" yes yes ;; *) check "$1" "$2" "contains: $3" ;; esac
}

TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1 DFORGE_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
. "$HERE/fixtures/cockpit-ack.sh"
cockpit_ack_start "$HOME"
unset DFORGE_BIND_WAIT DFORGE_BUDGET DFORGE_JQ DFORGE_FLOCK DR_SUPERPOWERS_BUDGET DR_SUPERPOWERS_JQ CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_CODE_SESSION_ID AR_SESSION CLAUDE_PROJECT_DIR

REPO="$TMP/repo"
git init -q -b main "$REPO"
git -C "$REPO" commit -q --allow-empty -m init
git -C "$REPO" worktree add -q -b wt "$TMP/wt"
SPEC=docs/dforge/specs/2026-11-29-widget-design.md
ar_in() { # ar_in <dir> [--session ID] ARGS…: auto-run in DIR, the session's cockpit live
  local dir=$1; shift
  [ "${1:-}" != --session ] || beat_aged "$2" 0
  (cd "$dir" && bash "$AR" "$@")
}

# --- the run-state fixture ---
check "run-state: no run file resolves to the legacy path" \
  "$(run_state_file "$REPO")|$(run_state_id "$REPO")" "$REPO/.dforge/sdd/auto-run.json|legacy"  # legacy file

mkdir -p "$REPO/.dforge/sdd/auto-run"
printf '%s\n' '{"active":true,"session":"s-fixture-a","runId":"1-1-1"}' > "$REPO/.dforge/sdd/auto-run/1-1-1.json"
touch -t 202001010000 "$REPO/.dforge/sdd/auto-run/1-1-1.json"
printf '%s\n' '{"active":false,"session":"s-fixture-b","runId":"2-2-2"}' > "$REPO/.dforge/sdd/auto-run/2-2-2.json"
check "run-state: the active run file goes before a newer inactive one" \
  "$(run_state_file "$REPO")|$(run_state_file "$REPO" s-fixture-b)|$(run_state_id "$REPO" s-fixture-b)" \
  "$REPO/.dforge/sdd/auto-run/1-1-1.json|$REPO/.dforge/sdd/auto-run/2-2-2.json|2-2-2"
rm -rf "$REPO/.dforge"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
