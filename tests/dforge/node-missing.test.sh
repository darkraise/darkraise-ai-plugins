#!/usr/bin/env bash
# Without node on PATH, each command that calls a ported
# wrapper (the plan inventory's Callers of kind command) stops on the
# wrapper's own line, exit 2: none reads the failed call as "no run bound" or
# adds a message of its own. Fixtures are built with node; only the command
# under test runs without it. The Stop hooks pass silently without node or
# with one below the floor, and session start names the requirement.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
P="$HERE/../../plugins/dforge"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

command -v node >/dev/null 2>&1 || { echo "node-missing tests: node is required but not on PATH" >&2; exit 2; }
command -v jq >/dev/null 2>&1 || { echo "node-missing tests: jq is required" >&2; exit 2; }
TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
path_entry() { if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export DFORGE_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DFORGE_IMPL DFORGE_FLOCK DFORGE_NOW DFORGE_PAUSE_AT DFORGE_PAUSE_DIR DFORGE_FAIL_AT CLAUDE_CONFIG_DIR CODEX_HOME \
  CLAUDE_PROJECT_DIR DFORGE_NEXT_STEP_HANDOFF DFORGE_NODE_VERSION_FOR_TEST
unset CLAUDE_CODE_SESSION_ID
unset AR_SESSION AR_VERSION_CHECKED AR_RUN_FILE AR_RUN_FILE_SESSION AR_RESOLVE AR_LOCK_PRIMARY
. "$HERE/fixtures/cockpit-ack.sh"
. "$HERE/fixtures/workspace.sh"

nonode_path() { # PATH with no node: a directory holding it stood in for by links to its other programs
  local d f m out='' IFS=:
  for d in $PATH; do
    if [ -x "$d/node" ] || [ -x "$d/node.exe" ]; then
      m="$TMP/nonode/$(printf '%s' "$d" | tr -c 'A-Za-z0-9' '_')"
      mkdir -p "$m"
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
check "the PATH without node finds none" "$(PATH="$NONODE_PATH" command -v node || echo none)" none

# nonode NAME WANT DIR ARG… — ARG… run in DIR without node: exit 2, and its
# stderr is exactly the wrapper's line WANT.
nonode() {
  local name=$1 want=$2 dir=$3 rc
  shift 3
  (cd "$dir" && PATH="$NONODE_PATH" "$@" > "$TMP/out" 2> "$TMP/err")
  rc=$?
  check "$name: exits 2" "$rc" 2
  check "$name: stderr is the wrapper's line only" "$(cat "$TMP/err")" "$want"
}
AR_LINE="auto-run: node is required but not on PATH"
NS_LINE="next-step: node is required but not on PATH"

# oldnode NAME DIR ARG… — as nonode, with a node below the floor on PATH: exit
# 2, and stderr is exactly the wrapper's floor line.
oldnode() {
  local name=$1 dir=$2 rc
  shift 2
  (cd "$dir" && DFORGE_NODE_VERSION_FOR_TEST=20.11.0 "$@" > "$TMP/out" 2> "$TMP/err")
  rc=$?
  check "$name, node 20: exits 2" "$rc" 2
  check "$name, node 20: stderr is the wrapper's line only" "$(cat "$TMP/err")" "auto-run: node 22 or newer is required (found 20.11.0)"
}

# --- a repository with a plan and a run bound to session s-nm ---
SID=s-nm
REPO="$TMP/repo"
git init -q -b main "$REPO"
mkdir -p "$REPO/docs"
printf '# Spec\n' > "$REPO/docs/spec.md"
printf '%s\n' '# Plan' '' '**Execution:** inline — `claude --model sonnet --effort high` — one' '' '### Task 1: One' '' 'Body.' \
  > "$REPO/docs/plan.md"
printf '.dforge/\n' > "$REPO/.gitignore"
git -C "$REPO" add -A && git -C "$REPO" commit -qm init
cockpit_ack_start "$HOME"
mkdir -p "$HOME/.claude/dforge/sessions/cockpit"
for s in "$SID" s-other; do date +%s > "$HOME/.claude/dforge/sessions/cockpit/$s"; done
(cd "$REPO" && bash "$P/scripts/auto-run" --session "$SID" start --spec docs/spec.md --isolation in-place >/dev/null 2>&1)
check "fixture: a run is bound" "$(cd "$REPO" && CLAUDE_CODE_SESSION_ID=$SID bash "$P/scripts/auto-run" status >/dev/null 2>&1; echo $?)" 0
(cd "$REPO" && bash "$P/scripts/task-brief" --open docs/plan.md 1 >/dev/null 2>&1)
LEDGER="$REPO/.dforge/sdd/plan/progress.md"
check "fixture: task 1 is open" "$(grep -c '^Task 1: implementer inline' "$LEDGER")" 1

# --- auto-run bound: the wrapper's line, not the shell's answer ---
nonode "bound without node" "$AR_LINE" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID bash "$P/scripts/auto-run" bound

# --- task-close: no complete line is written ---
nonode "task-close in a bound run" "$AR_LINE" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID \
  bash "$P/scripts/task-close" docs/plan.md 1 'done: x; verified: x; remaining: none; discovered: none; assumptions: none'
check "task-close: the ledger has no complete line" "$(grep -c '^Task 1: complete' "$LEDGER")" 0
oldnode "task-close in a bound run" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID \
  bash "$P/scripts/task-close" docs/plan.md 1 'done: x; verified: x; remaining: none; discovered: none; assumptions: none'
check "task-close, node 20: the ledger has no complete line" "$(grep -c '^Task 1: complete' "$LEDGER")" 0

# --- handoff claim of a key another live session holds ---
mkdir -p "$REPO/.dforge/handoff/claims"
printf '# Handoff\n\n## Next session\n\n**Next:** x\n<!-- next-step: kind=plan key=plan session=s-other done=0 closed=0 subject=docs/plan.md at=%s -->\n' \
  "$(date +%s)" > "$REPO/.dforge/handoff/plan.md"
printf 'session=s-other\nat=%s\n' "$(date +%s)" > "$REPO/.dforge/handoff/claims/plan"
nonode "handoff claim of a held key" "$AR_LINE" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID \
  bash "$P/scripts/handoff" claim "$REPO/.dforge/handoff/plan.md"
oldnode "handoff claim of a held key" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID \
  bash "$P/scripts/handoff" claim "$REPO/.dforge/handoff/plan.md"

# --- qa-files clean: the run's carried paths cannot be read ---
mkdir -p "$TMP/qa"
(cd "$REPO" && CLAUDE_CODE_SESSION_ID=$SID bash "$P/scripts/qa-files" begin "$TMP/qa" >/dev/null 2>&1)
nonode "qa-files clean" "$AR_LINE" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID bash "$P/scripts/qa-files" clean "$TMP/qa"

# --- run-review-panel: the first skip read stops it before any family ---
printf '#!/usr/bin/env bash\nprintf "%%s\\n" ran >> %q\n' "$TMP/family-ran" > "$TMP/family"
chmod +x "$TMP/family"
printf '# r\n' > "$TMP/prompt.md"
nonode "run-review-panel" "$AR_LINE" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID PANEL_CODEX_GATE="$TMP/family" \
  PANEL_AGY_GATE="$TMP/family" PANEL_CODEX_RUNNER="$TMP/family" PANEL_AGY_RUNNER="$TMP/family" \
  bash "$P/scripts/run-review-panel" --kind task --tier heavy --cwd "$REPO" --out-dir "$TMP/panel" --prompt "$TMP/prompt.md"
check "run-review-panel: no gate or family ran" "$([ -e "$TMP/family-ran" ] && echo ran || echo none)" none

# --- repo-audit: a handoff cannot be recomputed ---
nonode "repo-audit" "$NS_LINE" "$REPO" bash "$P/scripts/repo-audit"

# --- dforge-path handoff passes next-step's line through ---
nonode "dforge-path handoff" "$NS_LINE" "$REPO" bash "$P/scripts/dforge-path" handoff docs/plan.md

# --- workspace lane open: next-step writes the lane's handoff ---
DATA=docs/dforge/registers/2026-11-28-data-programme.md
LQ=docs/dforge/plans/2026-11-29-q.md
LP="$TMP/lp"
ws_repo "$LP"
mkdir -p "$LP/docs/dforge/plans"
printf '%s\n' '# Q' '' '**Spec:** docs/dforge/specs/data-gates-design.md' '' \
  '**Execution:** inline — `claude --model opus --effort high` — one task' '' '### Task 1: q' '' 'Body.' > "$LP/$LQ"
git -C "$LP" add -A && git -C "$LP" commit -q -m plan
ws_beat s-l-00000001 0
stub_tmux "$TMP/lt"
(cd "$LP" && bash "$P/scripts/workspace" --session s-l-00000001 create --programme "$DATA" >/dev/null 2>&1)
LW=$(ws_native "$(git -C "$LP-data-programme" rev-parse --show-toplevel | tr -d '\r')")
check "fixture: the workspace exists" "$([ -d "$LW" ] && echo yes)" yes
NONODE_PATH="$(path_entry "$TMP/lt/bin"):$NONODE_PATH" \
  nonode "workspace lane open" "$NS_LINE" "$LW" bash "$P/scripts/workspace" --session s-l-00000001 lane open --plan "$LQ"

# --- Stop hooks pass silently without node, and session start names node:
# the Stop hooks do not hold a turn on commands that cannot run, and session
# start names the requirement on every start. On their own HOME, from a
# directory outside this repository so the hooks never write its .dforge/ ---
printf '%s %s\n' "$pass" "$((fail + 1))" > "$TMP/te.counts"
(
  TE="$(path_entry "$TMP")/te"
  mkdir -p "$TE/home"
  cd "$TE" || exit 1
  export HOME="$TE/home"
  cockpit_ack_start "$HOME"
  export WORKFLOW_GUARD_CLAUDE_DIR="$TE/workflow-guard" WORKFLOW_GUARD_MANAGED_DIR="$TE/workflow-guard" \
    WORKFLOW_GUARD_PROJECT_DIR="$TE/workflow-guard"
  unset DFORGE_NO_SETTINGS DFORGE_BUDGET
  S="$P/scripts"
  START="$S/turn-start.sh"
  AR="$S/auto-run"
  . "$HERE/fixtures/run-state.sh"
  check "the node-less PATH has no node and keeps jq and git" \
    "$(PATH="$NONODE_PATH" command -v node || echo none):$(PATH="$NONODE_PATH" command -v jq >/dev/null && PATH="$NONODE_PATH" command -v git >/dev/null && echo tools)" "none:tools"

  # hook PATHMODE HOOK — runs HOOK on the payload in $TE/payload under the
  # node-less PATH (PATHMODE nonode) or the full one: its stdout in $TE/out,
  # exit in $TE/rc.
  hook() {
    (
      [ "$1" != nonode ] || PATH=$NONODE_PATH
      if [ "$2" = hook-stop ]; then hook_input_native < "$TE/payload" | run_hook stop > "$TE/out" 2>/dev/null
      elif [ "$2" = hook-edit ]; then run_hook edit < "$TE/payload" > "$TE/out" 2>/dev/null
      else bash "$2" < "$TE/payload" > "$TE/out" 2>/dev/null; fi
      printf '%s' "$?" > "$TE/rc"
    )
  }
  result() { printf '%s|%s' "$(cat "$TE/rc")" "$(jq -r '.decision // "none"' < "$TE/out" 2>/dev/null || echo unparsed)"; }
  silent() { printf '%s|%s' "$(cat "$TE/rc")" "$(wc -c < "$TE/out" | tr -d ' ')"; }
  stop_payload() { # stop_payload <cwd> <session> <last message>
    jq -n --arg cwd "$1" --arg sid "$2" --arg msg "$3" \
      '{hook_event_name:"Stop",session_id:$sid,cwd:$cwd,transcript_path:"",stop_hook_active:false,last_assistant_message:$msg}' > "$TE/payload"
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

  # hook stop: a turn that wrote a ledger
  . "$HERE/fixtures/hook-run.sh"
  END=hook-stop
  RL="$TE/ledger-repo"; repo "$RL"
  prompt "$RL" s-l
  write_ledger "$RL"
  stop_payload "$RL" s-l 'Task 1 is done.'
  hook full "$END"
  check "turn-end, a ledger turn, node on PATH: holds" "$(result)" "0|block"
  hook nonode "$END"
  check "turn-end, a ledger turn, no node: exit 0 and no output" "$(silent)" "0|0"
  DFORGE_IMPL=sh hook nonode "$END"
  check "Stop hooks pass silently without node with DFORGE_IMPL=sh: turn-end, a ledger turn" "$(silent)" "0|0"
  err=$(cd "$RL" && DFORGE_IMPL=sh PATH="$NONODE_PATH" bash "$AR" --session s-l status 2>&1 >/dev/null); rc=$?
  check "Stop hooks pass silently without node with DFORGE_IMPL=sh: auto-run status names node" "$rc:$err" \
    "2:auto-run: node is required but not on PATH"

  # hook stop: a session bound to an auto run
  RA="$TE/run-repo"; repo "$RA"
  beat s-a
  (cd "$RA" && bash "$AR" --session s-a start --spec docs/s.md --register docs/r.md >/dev/null 2>&1)
  check "the auto run is bound to s-a" "$(jq -r .session "$(run_state_file "$RA")" | tr -d '\r')" "s-a"
  prompt "$RA" s-a
  write_ledger "$RA"
  stop_payload "$RA" s-a 'Task 2 is done.'
  hook full "$END"
  check "turn-end, a bound run, node on PATH: holds for the sentinel" \
    "$(result):$(jq -r .reason < "$TE/out" | grep -c 'Auto run: clearing')" "0|block:1"
  hook nonode "$END"
  check "turn-end, a bound run, no node: exit 0 and no output" "$(silent)" "0|0"

  # hook stop's UI check: a UI change without proof, and a bound run
  UIEND=hook-stop
  RU="$TE/ui-repo"; repo "$RU"
  mkdir -p "$RU/src" "$RU/docs/dforge/ui-ux"
  printf 'export const App = () => <main>Hi</main>;\n' > "$RU/src/App.tsx"
  printf '# UI profile\n\n**Platform:** web\n' > "$RU/docs/dforge/ui-ux/profile.md"
  git -C "$RU" add . && git -C "$RU" commit -q -m base
  prompt "$RU" s-u
  printf '// change\n' >> "$RU/src/App.tsx"
  git -C "$RU" commit -q -am 'ui change'
  stop_payload "$RU" s-u 'Done.'
  hook full "$UIEND"
  check "hook stop, a UI change without proof, node on PATH: holds" "$(result)" "0|block"
  hook nonode "$UIEND"
  check "hook stop, a UI change without proof, no node: exit 0 and no output" "$(silent)" "0|0"
  DFORGE_IMPL=sh hook nonode "$UIEND"
  check "Stop hooks pass silently without node with DFORGE_IMPL=sh: hook stop, a UI change without proof" "$(silent)" "0|0"
  beat s-u
  (cd "$RU" && bash "$AR" --session s-u start --spec docs/s.md --register docs/r.md >/dev/null 2>&1)
  DFORGE_STOP_ONLY_FOR_TEST=ui hook full "$UIEND"
  check "hook stop's UI check, a bound run, node on PATH: stands down" "$(silent)" "0|0"
  hook full "$UIEND"
  check "hook stop, a bound run and a UI change: turn-end's sentinel hold alone" \
    "$(result):$(jq -r .reason < "$TE/out" | grep -c 'Auto run: clearing'):$(jq -r .reason < "$TE/out" | grep -c 'Prove phase')" "0|block:1:0"
  hook nonode "$UIEND"
  check "hook stop, a bound run, no node: exit 0 and no output" "$(silent)" "0|0"

  # session-start.sh: the requirement line
  SS="$S/session-start.sh"
  LINE='dforge: auto-run and next-step need node 22 or newer on PATH'
  start_payload() { # start_payload <cwd> <session> <source>
    jq -n --arg cwd "$1" --arg sid "$2" --arg src "$3" \
      '{hook_event_name:"SessionStart",session_id:$sid,transcript_path:"",cwd:$cwd,source:$src}' > "$TE/payload"
  }
  ctx() { jq -r '.hookSpecificOutput.additionalContext // ""' < "$TE/out" 2>/dev/null; }
  lines() { ctx | grep -cxF "$LINE"; }
  start_payload "$RL" s-s startup
  hook nonode "$SS"
  check "session-start, no node: exit 0, one requirement line" "$(cat "$TE/rc"):$(lines)" "0:1"
  start_payload "$RL" s-s resume
  hook nonode "$SS"
  check "session-start, no node, a later start of the session: the line again" "$(lines)" "1"
  hook full "$SS"
  check "session-start, node on PATH: no requirement line" "$(cat "$TE/rc"):$(lines)" "0:0"
  NOTICE='dforge: DFORGE_IMPL is no longer read; auto-run and next-step run on node'
  start_payload "$RL" s-n startup
  DFORGE_IMPL=sh hook full "$SS"
  check "session start notes DFORGE_IMPL is no longer read: one notice line" "$(cat "$TE/rc"):$(ctx | grep -cxF "$NOTICE")" "0:1"
  check "session start notes DFORGE_IMPL is no longer read: no other line names it" "$(ctx | grep -c 'DFORGE_IMPL')" 1
  hook full "$SS"
  check "session start notes DFORGE_IMPL is no longer read: absent without it" "$(cat "$TE/rc"):$(ctx | grep -c 'DFORGE_IMPL')" "0:0"
  DFORGE_IMPL=sh hook nonode "$SS"
  check "session start notes DFORGE_IMPL is no longer read: no node, the requirement line too" \
    "$(ctx | grep -cxF "$NOTICE"):$(lines)" "1:1"

  # A node below the floor: every start names the version and leaves a marker
  # beside the turn stamp, on which the Stop hooks stand down as without node.
  OLD="$HOME/.claude/dforge/sessions/turns/s-l.oldnode"
  start_payload "$RL" s-l resume
  DFORGE_NODE_VERSION_FOR_TEST=20.11.0 hook full "$SS"
  check "session-start, node 20: exit 0, the requirement line with the version" \
    "$(cat "$TE/rc"):$(ctx | grep -cxF "$LINE (found 20.11.0)"):$(lines)" "0:1:0"
  check "session-start, node 20: the marker" "$([ -e "$OLD" ] && echo yes || echo no)" yes
  # The marker's readers went with the bash hook: the entry's floor check
  # stands in for it, and the marker alone no longer stands a stop down.
  stop_payload "$RL" s-l 'Task 1 is done.'
  DFORGE_NODE_VERSION_FOR_TEST=20.0.0 hook full "$END"
  check "hook stop, a ledger turn, node 20: exit 0 and no output" "$(silent)" "0|0"
  hook full "$END"
  check "hook stop, a ledger turn, the marker and a node at the floor: holds" "$(result)" "0|block"
  prompt "$RU" s-v
  printf '// another change\n' >> "$RU/src/App.tsx"
  stop_payload "$RU" s-v 'Done.'
  hook full "$UIEND"
  check "hook stop, a UI change without proof, node 22 or newer: holds" "$(result)" "0|block"
  DFORGE_NODE_VERSION_FOR_TEST=20.0.0 hook full "$UIEND"
  check "hook stop, a UI change without proof, node 20: exit 0 and no output" "$(silent)" "0|0"
  # An edit of a UI file with a lint finding: the entry's floor check stands
  # the edit hook down too.
  printf '<img src="a.png">\n' > "$RU/src/Bad.tsx"
  nat() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
  jq -n --arg cwd "$(nat "$RU")" --arg f "$(nat "$RU/src/Bad.tsx")" \
    '{hook_event_name:"PostToolUse",session_id:"s-e",cwd:$cwd,transcript_path:"",tool_name:"Edit",tool_input:{file_path:$f}}' > "$TE/payload"
  hook full hook-edit
  check "hook edit, a UI file with a finding, node 22 or newer: the finding" \
    "$(cat "$TE/rc"):$(jq -r '.hookSpecificOutput.additionalContext // empty' < "$TE/out" 2>/dev/null | grep -c 'src/Bad.tsx:1: img-alt')" "0:1"
  DFORGE_NODE_VERSION_FOR_TEST=20.0.0 hook full hook-edit
  check "hook edit, a UI file with a finding, node 20: exit 0 and no output" "$(silent)" "0|0"
  rm -f "$RU/src/Bad.tsx"
  start_payload "$RL" s-l resume
  hook full "$SS"
  check "session-start, node 22 or newer again: no requirement line, the marker removed" \
    "$(lines):$([ -e "$OLD" ] && echo yes || echo no)" "0:no"
  stop_payload "$RL" s-l 'Task 1 is done.'
  hook full "$END"
  check "turn-end, a ledger turn, node 22 or newer again: holds" "$(result)" "0|block"

  # With darkmem stores applied, the darkmem no-node line comes once per
  # session and the requirement line on every start.
  . "$HERE/fixtures/darkmem-stores.sh"
  RD="$TE/darkmem-repo"; repo "$RD"
  HOME_D="$TE/home-darkmem"; mkdir -p "$HOME_D"
  stores_home "$HOME_D" "$RD" proj local darkmem >/dev/null
  start_payload "$RD" s-d startup
  HOME="$HOME_D" hook nonode "$SS"
  check "session-start, no node, darkmem applied: the darkmem line and one requirement line" \
    "$(ctx | grep -c 'node is required while darkmem stores are applied'):$(lines)" "1:1"
  start_payload "$RD" s-d resume
  HOME="$HOME_D" hook nonode "$SS"
  check "session-start, no node, darkmem applied, a later start: no darkmem line, one requirement line" \
    "$(ctx | grep -c 'node is required while darkmem stores are applied'):$(lines)" "0:1"
  printf '%s %s\n' "$pass" "$fail" > "$TMP/te.counts"
)
read -r pass fail < "$TMP/te.counts"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
