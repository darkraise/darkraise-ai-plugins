#!/usr/bin/env bash
# The Stop hooks and session start on a host without node: auto-run and
# next-step need node unless DFORGE_IMPL=sh, so the Stop hooks pass silently
# instead of holding a turn on commands that cannot run, and session start
# names the requirement on every start. With DFORGE_IMPL=sh they behave as
# they do with node.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
S="$HERE/../../plugins/dforge/scripts"
START="$S/turn-start.sh"
AR="$S/auto-run"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

command -v node >/dev/null 2>&1 || { echo "node-port-turn-end tests: node is required but not on PATH" >&2; exit 2; }
TMP="$(mktemp -d)"
export WORKFLOW_GUARD_CLAUDE_DIR="$TMP/workflow-guard" WORKFLOW_GUARD_MANAGED_DIR="$TMP/workflow-guard" WORKFLOW_GUARD_PROJECT_DIR="$TMP/workflow-guard"
trap 'cd / && rm -rf "$TMP"' EXIT
# The session-state readers log under the checkout of the working directory:
# run from TMP so the hooks never write this repository's .dforge/.
cd "$TMP" || exit 1
export HOME="$TMP/home"; mkdir -p "$HOME"
. "$HERE/fixtures/cockpit-ack.sh"
cockpit_ack_start "$HOME"
export GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset CLAUDE_CONFIG_DIR DFORGE_BUDGET DFORGE_IMPL DFORGE_FLOCK CLAUDE_PROJECT_DIR AR_VERSION_CHECKED AR_RESOLVE
unset CLAUDE_CODE_SESSION_ID AR_SESSION

# A PATH entry takes the POSIX form: Git Bash splits a C:/ path at its colon.
path_entry() { if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
nonode_path() { # PATH with no node: a directory holding it stood in for by links to its other programs
  local d f m out='' IFS=:
  for d in $PATH; do
    if [ -x "$d/node" ] || [ -x "$d/node.exe" ]; then
      m="$TMP/nonode/$(printf '%s' "$d" | tr -c 'A-Za-z0-9' '_')"
      mkdir -p "$m"
      # Git Bash copies what ln -s names, so the directories (npm's) stay out.
      for f in "$d"/*; do
        case ${f##*/} in node | node.exe) continue ;; esac
        [ -d "$f" ] || ln -s "$f" "$m/" 2>/dev/null
      done
      d=$(path_entry "$m")
    fi
    out=${out:+$out:}$d
  done
  printf '%s\n' "$out"
}
NONODE_PATH=$(nonode_path)
check "the node-less PATH has no node and keeps jq and git" \
  "$(PATH="$NONODE_PATH" command -v node || echo none):$(PATH="$NONODE_PATH" command -v jq >/dev/null && PATH="$NONODE_PATH" command -v git >/dev/null && echo tools)" "none:tools"

# hook MODE PATHMODE HOOK — runs HOOK on the payload in $TMP/payload, with
# DFORGE_IMPL unset (MODE none) or set to MODE, under the node-less PATH
# (PATHMODE nonode) or the full one: its stdout in $TMP/out, exit in $TMP/rc.
hook() {
  (
    if [ "$1" = none ]; then unset DFORGE_IMPL; else export DFORGE_IMPL=$1; fi
    [ "$2" != nonode ] || PATH=$NONODE_PATH
    bash "$3" < "$TMP/payload" > "$TMP/out" 2>/dev/null
    printf '%s' "$?" > "$TMP/rc"
  )
}
result() { printf '%s|%s' "$(cat "$TMP/rc")" "$(jq -r '.decision // "none"' < "$TMP/out" 2>/dev/null || echo unparsed)"; }
silent() { printf '%s|%s' "$(cat "$TMP/rc")" "$(wc -c < "$TMP/out" | tr -d ' ')"; }
stop_payload() { # stop_payload <cwd> <session> <last message>
  jq -n --arg cwd "$1" --arg sid "$2" --arg msg "$3" \
    '{hook_event_name:"Stop",session_id:$sid,cwd:$cwd,transcript_path:"",stop_hook_active:false,last_assistant_message:$msg}' > "$TMP/payload"
}
prompt() { # prompt <cwd> <session>
  jq -n --arg sid "$2" --arg cwd "$1" '{hook_event_name:"UserPromptSubmit",session_id:$sid,cwd:$cwd,prompt:"go"}' | bash "$START"
}
write_ledger() { # write_ledger <repo>
  sleep 1 # -newer compares whole seconds on some filesystems
  mkdir -p "$1/.dforge/sdd/2026-10-08-example"
  printf '# SDD ledger — plan: docs/dforge/plans/2026-10-08-example.md\nTask 1: complete (commits a..b, review clean)\n' \
    > "$1/.dforge/sdd/2026-10-08-example/progress.md"
}
beat() { # beat <session>: the heartbeat a live cockpit writes
  mkdir -p "$HOME/.claude/dforge/sessions/cockpit"
  date +%s > "$HOME/.claude/dforge/sessions/cockpit/$1"
}
repo() { git init -q -b main "$1" && git -C "$1" commit -q --allow-empty -m init; }

# --- turn-end.sh: a turn that wrote a ledger ---
END="$S/turn-end.sh"
RL="$TMP/ledger-repo"; repo "$RL"
prompt "$RL" s-l
write_ledger "$RL"
stop_payload "$RL" s-l 'Task 1 is done.'
hook none full "$END"
check "turn-end, a ledger turn, node on PATH: holds" "$(result)" "0|block"
hook none nonode "$END"
check "turn-end, a ledger turn, no node: exit 0 and no output" "$(silent)" "0|0"
hook sh nonode "$END"
check "turn-end, a ledger turn, no node, DFORGE_IMPL=sh: holds as with node" "$(result)" "0|block"
check "turn-end, DFORGE_IMPL=sh: the hold names next-step" "$(jq -r .reason < "$TMP/out" | grep -c 'scripts/next-step')" "1"

# --- turn-end.sh: a session bound to an auto run ---
RA="$TMP/run-repo"; repo "$RA"
beat s-a
(cd "$RA" && DFORGE_IMPL=sh bash "$AR" --session s-a start --spec docs/s.md --register docs/r.md >/dev/null 2>&1)
check "the auto run is bound to s-a" "$(jq -r .session "$(run_state_file "$RA")" | tr -d '\r')" "s-a"
prompt "$RA" s-a
write_ledger "$RA"
stop_payload "$RA" s-a 'Task 2 is done.'
hook none full "$END"
check "turn-end, a bound run, node on PATH: holds for the sentinel" \
  "$(result):$(jq -r .reason < "$TMP/out" | grep -c 'Auto run: compacting')" "0|block:1"
hook none nonode "$END"
check "turn-end, a bound run, no node: exit 0 and no output" "$(silent)" "0|0"
hook sh nonode "$END"
check "turn-end, a bound run, no node, DFORGE_IMPL=sh: holds for the sentinel" \
  "$(result):$(jq -r .reason < "$TMP/out" | grep -c 'Auto run: compacting')" "0|block:1"

# --- ui-turn-end.sh: a UI change without proof, and a bound run ---
UIEND="$S/ui-turn-end.sh"
RU="$TMP/ui-repo"; repo "$RU"
mkdir -p "$RU/src" "$RU/docs/dforge/ui-ux"
printf 'export const App = () => <main>Hi</main>;\n' > "$RU/src/App.tsx"
printf '# UI profile\n\n**Platform:** web\n' > "$RU/docs/dforge/ui-ux/profile.md"
git -C "$RU" add . && git -C "$RU" commit -q -m base
prompt "$RU" s-u
printf '// change\n' >> "$RU/src/App.tsx"
git -C "$RU" commit -q -am 'ui change'
stop_payload "$RU" s-u 'Done.'
hook none full "$UIEND"
check "ui-turn-end, a UI change without proof, node on PATH: holds" "$(result)" "0|block"
hook none nonode "$UIEND"
check "ui-turn-end, a UI change without proof, no node: exit 0 and no output" "$(silent)" "0|0"
hook sh nonode "$UIEND"
check "ui-turn-end, a UI change without proof, no node, DFORGE_IMPL=sh: holds" "$(result)" "0|block"
beat s-u
(cd "$RU" && DFORGE_IMPL=sh bash "$AR" --session s-u start --spec docs/s.md --register docs/r.md >/dev/null 2>&1)
hook none full "$UIEND"
check "ui-turn-end, a bound run, node on PATH: stands down" "$(silent)" "0|0"
hook none nonode "$UIEND"
check "ui-turn-end, a bound run, no node: exit 0 and no output" "$(silent)" "0|0"
hook sh nonode "$UIEND"
check "ui-turn-end, a bound run, no node, DFORGE_IMPL=sh: stands down" "$(silent)" "0|0"

# --- session-start.sh: the requirement line ---
SS="$S/session-start.sh"
LINE='dforge: auto-run and next-step need node 22 or newer on PATH'
start_payload() { # start_payload <cwd> <session> <source>
  jq -n --arg cwd "$1" --arg sid "$2" --arg src "$3" \
    '{hook_event_name:"SessionStart",session_id:$sid,transcript_path:"",cwd:$cwd,source:$src}' > "$TMP/payload"
}
ctx() { jq -r '.hookSpecificOutput.additionalContext // ""' < "$TMP/out" 2>/dev/null; }
lines() { ctx | grep -cxF "$LINE"; }
start_payload "$RL" s-s startup
hook none nonode "$SS"
check "session-start, no node: exit 0, one requirement line" "$(cat "$TMP/rc"):$(lines)" "0:1"
start_payload "$RL" s-s resume
hook none nonode "$SS"
check "session-start, no node, a later start of the session: the line again" "$(lines)" "1"
hook sh nonode "$SS"
check "session-start, no node, DFORGE_IMPL=sh: no requirement line" "$(cat "$TMP/rc"):$(lines)" "0:0"
hook none full "$SS"
check "session-start, node on PATH: no requirement line" "$(cat "$TMP/rc"):$(lines)" "0:0"

# A node below the floor: every start names the version and leaves a marker
# beside the turn stamp, on which the Stop hooks stand down as without node.
OLD="$HOME/.claude/dforge/sessions/turns/s-l.oldnode"
start_payload "$RL" s-l resume
DFORGE_NODE_VERSION_FOR_TEST=20.11.0 hook none full "$SS"
check "session-start, node 20: exit 0, the requirement line with the version" \
  "$(cat "$TMP/rc"):$(ctx | grep -cxF "$LINE (found 20.11.0)"):$(lines)" "0:1:0"
check "session-start, node 20: the marker" "$([ -e "$OLD" ] && echo yes || echo no)" yes
stop_payload "$RL" s-l 'Task 1 is done.'
hook none full "$END"
check "turn-end, a ledger turn, node 20: exit 0 and no output" "$(silent)" "0|0"
hook sh full "$END"
check "turn-end, a ledger turn, node 20, DFORGE_IMPL=sh: holds" "$(result)" "0|block"
prompt "$RU" s-v
printf '// another change\n' >> "$RU/src/App.tsx"
stop_payload "$RU" s-v 'Done.'
hook none full "$UIEND"
check "ui-turn-end, a UI change without proof, node 22 or newer: holds" "$(result)" "0|block"
start_payload "$RU" s-v startup
DFORGE_NODE_VERSION_FOR_TEST=20.11.0 hook none full "$SS"
stop_payload "$RU" s-v 'Done.'
hook none full "$UIEND"
check "ui-turn-end, a UI change without proof, node 20: exit 0 and no output" "$(silent)" "0|0"
hook sh full "$UIEND"
check "ui-turn-end, a UI change without proof, node 20, DFORGE_IMPL=sh: holds" "$(result)" "0|block"
start_payload "$RL" s-l resume
hook none full "$SS"
check "session-start, node 22 or newer again: no requirement line, the marker removed" \
  "$(lines):$([ -e "$OLD" ] && echo yes || echo no)" "0:no"
stop_payload "$RL" s-l 'Task 1 is done.'
hook none full "$END"
check "turn-end, a ledger turn, node 22 or newer again: holds" "$(result)" "0|block"

# With darkmem stores applied, the darkmem no-node line comes once per session
# and the requirement line on every start.
. "$HERE/fixtures/darkmem-stores.sh"
RD="$TMP/darkmem-repo"; repo "$RD"
HOME_D="$TMP/home-darkmem"; mkdir -p "$HOME_D"
stores_home "$HOME_D" "$RD" proj local darkmem >/dev/null
start_payload "$RD" s-d startup
HOME="$HOME_D" hook none nonode "$SS"
check "session-start, no node, darkmem applied: the darkmem line and one requirement line" \
  "$(ctx | grep -c 'node is required while darkmem stores are applied'):$(lines)" "1:1"
start_payload "$RD" s-d resume
HOME="$HOME_D" hook none nonode "$SS"
check "session-start, no node, darkmem applied, a later start: no darkmem line, one requirement line" \
  "$(ctx | grep -c 'node is required while darkmem stores are applied'):$(lines)" "0:1"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
