#!/usr/bin/env bash
# Without node on PATH and DAGENTS_IMPL unset, each command that calls a ported
# wrapper (the plan inventory's Callers of kind command) stops on the
# wrapper's own line, exit 2: none reads the failed call as "no run bound" or
# adds a message of its own. Fixtures are built with node; only the command
# under test runs without it.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
P="$HERE/../../plugins/dagents"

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
export DAGENTS_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DAGENTS_IMPL DAGENTS_FLOCK DAGENTS_NOW DAGENTS_PAUSE_AT DAGENTS_PAUSE_DIR DAGENTS_FAIL_AT CLAUDE_CONFIG_DIR CODEX_HOME \
  CLAUDE_PROJECT_DIR DAGENTS_NEXT_STEP_HANDOFF DAGENTS_NODE_VERSION_FOR_TEST
unset CLAUDE_CODE_SESSION_ID
unset AR_SESSION AR_VERSION_CHECKED AR_RUN_FILE AR_RUN_FILE_SESSION AR_RESOLVE AR_LOCK_PRIMARY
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
  (cd "$dir" && DAGENTS_NODE_VERSION_FOR_TEST=20.11.0 "$@" > "$TMP/out" 2> "$TMP/err")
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
printf '.dagents/\n' > "$REPO/.gitignore"
git -C "$REPO" add -A && git -C "$REPO" commit -qm init
mkdir -p "$HOME/.claude/dagents/sessions/cockpit"
for s in "$SID" s-other; do date +%s > "$HOME/.claude/dagents/sessions/cockpit/$s"; done
(cd "$REPO" && bash "$P/scripts/auto-run" --session "$SID" start --spec docs/spec.md --isolation in-place >/dev/null 2>&1)
check "fixture: a run is bound" "$(cd "$REPO" && CLAUDE_CODE_SESSION_ID=$SID bash "$P/scripts/auto-run" status >/dev/null 2>&1; echo $?)" 0
# --- handoff claim of a key another live session holds ---
mkdir -p "$REPO/.dagents/handoff/claims"
printf '# Handoff\n\n## Next session\n\n**Next:** x\n<!-- next-step: kind=plan key=plan session=s-other done=0 closed=0 subject=docs/plan.md at=%s -->\n' \
  "$(date +%s)" > "$REPO/.dagents/handoff/plan.md"
printf 'session=s-other\nat=%s\n' "$(date +%s)" > "$REPO/.dagents/handoff/claims/plan"
nonode "handoff claim of a held key" "$AR_LINE" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID \
  bash "$P/scripts/handoff" claim "$REPO/.dagents/handoff/plan.md"
oldnode "handoff claim of a held key" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID \
  bash "$P/scripts/handoff" claim "$REPO/.dagents/handoff/plan.md"

# --- qa-files clean: the run's carried paths cannot be read ---
mkdir -p "$TMP/qa"
(cd "$REPO" && CLAUDE_CODE_SESSION_ID=$SID bash "$P/scripts/qa-files" begin "$TMP/qa" >/dev/null 2>&1)
nonode "qa-files clean" "$AR_LINE" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID bash "$P/scripts/qa-files" clean "$TMP/qa"
oldnode "qa-files clean" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID bash "$P/scripts/qa-files" clean "$TMP/qa"

# --- run-codex-review.sh: the first skip read stops it before codex ---
printf '#!/usr/bin/env bash\nprintf "%%s\\n" ran >> %q\n' "$TMP/gate-ran" > "$TMP/gate"
chmod +x "$TMP/gate"
printf '# r\n' > "$TMP/prompt.md"
nonode "run-codex-review.sh" "$AR_LINE" "$REPO" env CLAUDE_CODE_SESSION_ID=$SID CODEX_REVIEW_GATE="$TMP/gate" \
  bash "$P/scripts/run-codex-review.sh" --kind task --cwd "$REPO" --out "$TMP/codex.json" --prompt "$TMP/prompt.md"
check "run-codex-review.sh: the gate never ran" "$([ -e "$TMP/gate-ran" ] && echo ran || echo none)" none

# --- repo-audit: a handoff cannot be recomputed ---
nonode "repo-audit" "$NS_LINE" "$REPO" bash "$P/scripts/repo-audit"

# --- dagents-path handoff passes next-step's line through ---
nonode "dagents-path handoff" "$NS_LINE" "$REPO" bash "$P/scripts/dagents-path" handoff docs/plan.md

# --- workspace lane open: next-step writes the lane's handoff ---
DATA=docs/dagents/registers/2026-11-28-data-programme.md
LQ=docs/dagents/plans/2026-11-29-q.md
LP="$TMP/lp"
ws_repo "$LP"
mkdir -p "$LP/docs/dagents/plans"
printf '%s\n' '# Q' '' '**Spec:** docs/dagents/specs/data-gates-design.md' '' \
  '**Execution:** inline — `claude --model opus --effort high` — one task' '' '### Task 1: q' '' 'Body.' > "$LP/$LQ"
git -C "$LP" add -A && git -C "$LP" commit -q -m plan
ws_beat s-l-00000001 0
stub_tmux "$TMP/lt"
(cd "$LP" && bash "$P/scripts/workspace" --session s-l-00000001 create --programme "$DATA" >/dev/null 2>&1)
LW=$(ws_native "$(git -C "$LP-data-programme" rev-parse --show-toplevel | tr -d '\r')")
check "fixture: the workspace exists" "$([ -d "$LW" ] && echo yes)" yes
NONODE_PATH="$(path_entry "$TMP/lt/bin"):$NONODE_PATH" \
  nonode "workspace lane open" "$NS_LINE" "$LW" bash "$P/scripts/workspace" --session s-l-00000001 lane open --plan "$LQ"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
