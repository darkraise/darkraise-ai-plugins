#!/usr/bin/env bash
# One finish at a time in the primary checkout: scripts/finish-lock serialises
# local merges, spec and plan commits there, and the creation of a run's
# worktree.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AR="$HERE/../../plugins/dforge/scripts/auto-run"
FL="$HERE/../../plugins/dforge/scripts/finish-lock"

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
. "$HERE/fixtures/run-state.sh"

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
fl_in() { # fl_in <dir> [--session ID] ARGS…: finish-lock in DIR, the session's cockpit live
  local dir=$1; shift
  [ "${1:-}" != --session ] || beat_aged "$2" 0
  (cd "$dir" && bash "$FL" "$@")
}

# --- the beat fixture ---
beat_aged s-fixture-a 200
( . "$HERE/../../plugins/dforge/scripts/lib/session-live.sh"; session_gone s-fixture-a ); gone=$?
beat_aged s-fixture-a 0
( . "$HERE/../../plugins/dforge/scripts/lib/session-live.sh"; session_gone s-fixture-a ); live=$?
check "beat_aged: a 200-second-old beat reads as gone" "$gone|$live" "0|1"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
