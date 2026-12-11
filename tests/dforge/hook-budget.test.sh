#!/usr/bin/env bash
# How many processes the hooks start on the edits and stops most turns make,
# where each start costs tens of milliseconds under Git Bash: an edit of a
# non-UI file, a stop that leaves only a non-UI change, and a stop with a turn
# stamp, no ledger and a message that asks nothing. Each of those ends in the
# hook's silent exit 0, so each must reach it within its budget.
# A hook runs under an inherited xtrace (SHELLOPTS, BASH_XTRACEFD, a PS4 that
# prints $BASHPID), which every bash it starts inherits too. Its count is the
# distinct $BASHPID values plus the traced commands that run a program on PATH;
# a fork that execs a program counts twice, which only scales the count.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPTS="$HERE/../../plugins/dforge/scripts"

pass=0 fail=0
within() { # within <name> <count> <budget>
  if [ "$2" -le "$3" ]; then printf 'ok   - %s (%s of %s)\n' "$1" "$2" "$3"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: at most %s starts\n       got:  %s\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

command -v jq >/dev/null 2>&1 || { echo "hook-budget tests: jq is required" >&2; exit 2; }
command -v node >/dev/null 2>&1 || { echo "hook-budget tests: node is required" >&2; exit 2; }
TMP="$(mktemp -d)"
export WORKFLOW_GUARD_CLAUDE_DIR="$TMP/workflow-guard" WORKFLOW_GUARD_MANAGED_DIR="$TMP/workflow-guard" WORKFLOW_GUARD_PROJECT_DIR="$TMP/workflow-guard"
trap 'cd / && rm -rf "$TMP"' EXIT
cd "$TMP" || exit 1
export HOME="$TMP/home"; mkdir -p "$HOME"
. "$HERE/fixtures/cockpit-ack.sh"
cockpit_ack_start "$HOME"
unset CLAUDE_CONFIG_DIR CLAUDE_CODE_SESSION_ID AR_SESSION DFORGE_BUDGET CLAUDE_PROJECT_DIR CLAUDE_PLUGIN_DATA

REPO="$TMP/repo"
git init -q "$REPO"
git -C "$REPO" config user.email t@example.com && git -C "$REPO" config user.name t && git -C "$REPO" config core.autocrlf false
mkdir -p "$REPO/src"
printf 'export const App = () => <main>Hi</main>;\n' > "$REPO/src/App.tsx"
printf '# readme\n' > "$REPO/README.md"
git -C "$REPO" add . && git -C "$REPO" commit -q -m base

# Programs on PATH, as a shell with none of this file's functions sees them.
programs() { bash --norc --noprofile -c 'for w; do [ "$(type -t -- "$w")" = file ] && printf "%s\n" "$w"; done; :' _ "$@"; }

# starts <hook> — runs the hook on stdin under the trace, its output to
# $TMP/out; prints its process count.
starts() {
  local trace="$TMP/trace" pids words
  env BASH_XTRACEFD=7 SHELLOPTS=xtrace PS4='+@ $BASHPID ' bash "$1" 7>"$trace" >"$TMP/out" 2>/dev/null
  pids=$(sed -n 's/^+*@ \([0-9][0-9]*\) .*/\1/p' "$trace" | sort -u | grep -c .)
  # The first word after leading assignments; a line whose assignment value
  # spans words is skipped, since its words are data.
  words=$(awk '/^\++@ [0-9]+ / {
      sub(/^\++@ [0-9]+ /, ""); n = split($0, w, " ")
      for (i = 1; i <= n; i++) {
        if (w[i] ~ /^[A-Za-z_][A-Za-z0-9_]*(\[[^]]*\])?\+?=/) { if (gsub(/\047/, "&", w[i]) % 2) break; continue }
        g = w[i]; gsub(/\047/, "", g); print g; break
      }
    }' "$trace")
  local -A external=()
  local w ext=0
  while IFS= read -r w; do external[$w]=1; done < <(programs $(sort -u <<<"$words"))
  while IFS= read -r w; do [ -z "${external[$w]+x}" ] || ext=$((ext + 1)); done <<<"$words"
  printf '%s\n' $((pids + ext))
}

# The edit hook is node, which opens native paths: on Windows, cygpath -m's.
nat() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
edit() { # edit <session> <file>
  jq -n --arg sid "$1" --arg cwd "$(nat "$REPO")" --arg f "$(nat "$2")" \
    '{hook_event_name:"PostToolUse",session_id:$sid,cwd:$cwd,transcript_path:"",tool_name:"Edit",tool_input:{file_path:$f}}'
}
prompt() { # prompt <session>
  jq -n --arg sid "$1" --arg cwd "$REPO" '{hook_event_name:"UserPromptSubmit",session_id:$sid,cwd:$cwd,prompt:"go"}' \
    | bash "$SCRIPTS/turn-start.sh" >/dev/null
}
stop() { # stop <session> <last message>
  jq -n --arg sid "$1" --arg cwd "$(nat "$REPO")" --arg msg "$2" \
    '{hook_event_name:"Stop",session_id:$sid,cwd:$cwd,transcript_path:"",stop_hook_active:false,last_assistant_message:$msg}'
}

# --- an edit of a non-UI file ---
printf '. "%s"\nrun_hook edit\n' "$HERE/fixtures/hook-run.sh" > "$TMP/run-edit.sh"
n=$(edit b-1 "$REPO/README.md" | starts "$TMP/run-edit.sh")
check "edit of a non-UI file: silent" "$(cat "$TMP/out")" ""
within "edit of a non-UI file" "$n" 13

# --- a stop that leaves a non-UI change ---
prompt b-2
sleep 1
printf 'more\n' >> "$REPO/README.md"
n=$(stop b-2 'Done.' | starts "$SCRIPTS/ui-turn-end.sh")
check "stop with a non-UI change: ui-turn-end is silent" "$(cat "$TMP/out")" ""
within "stop with a non-UI change: ui-turn-end" "$n" 18
git -C "$REPO" checkout -q -- README.md

# --- a stop with a stamp, no ledger, a message that asks nothing ---
prompt b-3
printf '. "%s"\nrun_hook stop\n' "$HERE/fixtures/hook-run.sh" > "$TMP/run-stop.sh"
n=$(stop b-3 'Done.' | starts "$TMP/run-stop.sh")
check "stop with no ledger: turn-end is silent" "$(cat "$TMP/out")" ""
within "stop with a stamp, no ledger, no question: turn-end" "$n" 19

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
