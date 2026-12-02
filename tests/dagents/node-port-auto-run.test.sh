#!/usr/bin/env bash
# auto-run's bash wrapper and the Node port of its ported subcommands: the
# wrapper sends a ported subcommand to node and every other call to the shell
# body, and the Node side prints what the shell prints, byte for byte.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
AR="$HERE/../../plugins/dagents/scripts/auto-run"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
same() { # same <name> <file> <want file> — byte for byte
  if cmp -s "$2" "$3"; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$(cat "$3")" "$(cat "$2")"; fail=$((fail + 1)); fi
}

command -v node >/dev/null 2>&1 || { echo "node-port-auto-run tests: node is required but not on PATH" >&2; exit 2; }
TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
# A PATH entry takes the POSIX form: Git Bash splits a C:/ path at its colon.
path_entry() { if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1 DAGENTS_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DAGENTS_BUDGET DAGENTS_JQ DAGENTS_FLOCK DAGENTS_IMPL DAGENTS_NODE_VERSION_FOR_TEST DAGENTS_CORE_DIR_FOR_TEST DAGENTS_NOW \
  DR_SUPERPOWERS_BUDGET DR_SUPERPOWERS_JQ CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_PROJECT_DIR
unset CLAUDE_CODE_SESSION_ID AR_SESSION AR_VERSION_CHECKED AR_RUN_FILE AR_RUN_FILE_SESSION AR_RESOLVE

# The Node-start probe: a node on PATH that records each start, then runs node.
REAL_NODE=$(command -v node)
mkdir -p "$TMP/probe"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "$$" >> %q\nexec %q "$@"\n' "$TMP/node-starts" "$REAL_NODE" > "$TMP/probe/node"
chmod +x "$TMP/probe/node"
PROBE_PATH="$(path_entry "$TMP/probe"):$PATH"

nonode_path() { # PATH with no node: a directory holding it stood in for by links to its other programs
  local d f m out='' IFS=:
  for d in $PATH; do
    if [ -x "$d/node" ]; then
      m="$TMP/nonode/$(printf '%s' "$d" | tr -c 'A-Za-z0-9' '_')"
      mkdir -p "$m"
      # Git Bash copies what ln -s names, so the directories (npm's) stay out.
      for f in "$d"/*; do
        case ${f##*/} in node | node.exe) continue ;; esac
        [ -d "$f" ] || ln -s "$f" "$m/" 2>/dev/null
      done
      d=$m
    fi
    out=${out:+$out:}$d
  done
  printf '%s\n' "$out"
}
NONODE_PATH=$(nonode_path)

beat() { # beat <session>: the heartbeat a live cockpit writes
  local f
  f="$HOME/.claude/dagents/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "$(date +%s)" > "$f"
}
repo() { git init -q -b main "$1" && git -C "$1" commit -q --allow-empty -m init; }
SPEC=docs/dagents/specs/2026-10-13-widget-design.md
start_run() { # start_run DIR SESSION — through the shell, which owns start
  beat "$2"
  (cd "$1" && DAGENTS_IMPL=sh bash "$AR" --session "$2" start --spec "$SPEC" >/dev/null 2>&1)
}

# side IMPL DIR ARG… — one call with DAGENTS_IMPL=IMPL under the probe: its
# stdout, stderr and exit in $TMP/{out,err,rc}.IMPL, its node starts in
# starts_IMPL.
side() {
  local impl=$1 dir=$2
  shift 2
  : > "$TMP/node-starts"
  (cd "$dir" && PATH="$PROBE_PATH" DAGENTS_IMPL=$impl bash "$AR" "$@" > "$TMP/out.$impl" 2> "$TMP/err.$impl")
  printf '%s' "$?" > "$TMP/rc.$impl"
  printf -v "starts_$impl" '%s' "$(grep -c . "$TMP/node-starts")"
}
# differ NAME DIR ARG… — the shell and node give the same stdout, stderr and
# exit, and the node side starts node once.
differ() {
  local name=$1
  shift
  side sh "$@"
  side node "$@"
  # The one usage line the port changes (the plan inventory's Changed strings).
  sed "s/1 failed (no handoff file, or jq or mktemp failed);/1 failed (no handoff file, or node failed);/" "$TMP/err.sh" > "$TMP/err.map" \
    && mv "$TMP/err.map" "$TMP/err.sh"
  same "$name: stdout" "$TMP/out.node" "$TMP/out.sh"
  same "$name: stderr" "$TMP/err.node" "$TMP/err.sh"
  same "$name: exit" "$TMP/rc.node" "$TMP/rc.sh"
  check "$name: one node start" "$starts_node" 1
}

REPO="$TMP/repo"
repo "$REPO"
start_run "$REPO" s-1
check "fixture: s-1's run is active" "$(_rs_field "$(run_state_file "$REPO" s-1)" active)" true
git -C "$REPO" worktree add -q -b side "$TMP/side"
OTHER="$TMP/other"
repo "$OTHER"
start_run "$OTHER" s-2
EMPTY="$TMP/empty"
repo "$EMPTY"

# --- status: the shell and node print the same ---
differ "status, no session" "$EMPTY" status
differ "status, no run here" "$EMPTY" --session s-none status
differ "status, no run bound" "$REPO" --session s-none status
differ "status, bound run" "$REPO" --session s-1 status
check "status, bound run: one line" "$(grep -c . "$TMP/out.sh")" 1
differ "status, bound run from a linked worktree" "$TMP/side" --session s-1 status
check "status, bound run from a linked worktree: answered" "$(cat "$TMP/rc.sh")" 0
differ "status, run in another repository" "$REPO" --session s-2 status
check "status, run in another repository: not bound here" "$(cat "$TMP/rc.sh")" 3
differ "status, extra argument" "$REPO" --session s-1 status x
differ "status, --session without an id" "$REPO" --session '' status

# --- a version mismatch: the same warning and the same record ---
RUN=$(run_state_file "$REPO" s-1)
cp "$RUN" "$TMP/run.orig"
jq '.version = "0.0.1-test"' < "$RUN" > "$TMP/run.json" && cp "$TMP/run.json" "$RUN"
cp "$RUN" "$TMP/run.before"
export DAGENTS_NOW=1700000000
side sh "$REPO" --session s-1 status
cp "$RUN" "$TMP/run.sh"
cp "$TMP/run.before" "$RUN"
side node "$REPO" --session s-1 status
cp "$RUN" "$TMP/run.node"
unset DAGENTS_NOW
same "version mismatch: stdout" "$TMP/out.node" "$TMP/out.sh"
same "version mismatch: stderr" "$TMP/err.node" "$TMP/err.sh"
same "version mismatch: exit" "$TMP/rc.node" "$TMP/rc.sh"
check "version mismatch: one node start" "$starts_node" 1
check "version mismatch: the shell warns" "$(grep -c '^auto run: plugin version mismatch — run 0.0.1-test at ' "$TMP/err.sh")" 1
same "version mismatch: the run state" "$TMP/run.node" "$TMP/run.sh"
check "version mismatch: recorded" "$(jq -r '.mismatch.run + " " + .mismatch.at' < "$TMP/run.node" | tr -d '\r')" "0.0.1-test 2023-11-14T22:13:20Z"
(export AR_VERSION_CHECKED=1; side sh "$REPO" --session s-1 status; side node "$REPO" --session s-1 status)
same "version mismatch, already checked: stderr" "$TMP/err.node" "$TMP/err.sh"
check "version mismatch, already checked: no warning" "$(cat "$TMP/err.node")" ""
cp "$TMP/run.orig" "$RUN"

# --- no node, an old node ---
err=$(cd "$REPO" && PATH="$NONODE_PATH" DAGENTS_IMPL=node bash "$AR" --session s-1 status 2>&1 >/dev/null); rc=$?
check "no node: the requirement on stderr" "$err" "auto-run: node is required but not on PATH"
check "no node: exit 2" "$rc" 2
out=$(cd "$REPO" && unset DAGENTS_IMPL && PATH="$NONODE_PATH" bash "$AR" status 2>/dev/null); rc=$?
check "no node, DAGENTS_IMPL unset: nothing on stdout, exit 2" "$out:$rc" ":2"
side sh "$REPO" --session s-1 status
(cd "$REPO" && PATH="$NONODE_PATH" DAGENTS_IMPL=sh bash "$AR" --session s-1 status > "$TMP/out.nonode" 2> "$TMP/err.nonode")
printf '%s' "$?" > "$TMP/rc.nonode"
same "no node, DAGENTS_IMPL=sh: the shell's stdout" "$TMP/out.nonode" "$TMP/out.sh"
same "no node, DAGENTS_IMPL=sh: the shell's stderr" "$TMP/err.nonode" "$TMP/err.sh"
same "no node, DAGENTS_IMPL=sh: the shell's exit" "$TMP/rc.nonode" "$TMP/rc.sh"
(export DAGENTS_NODE_VERSION_FOR_TEST=20.11.0; side node "$REPO" --session s-1 status)
check "node 20: the floor on stderr" "$(cat "$TMP/err.node")" "auto-run: node 22 or newer is required (found 20.11.0)"
check "node 20: nothing on stdout" "$(cat "$TMP/out.node")" ""
check "node 20: exit 2" "$(cat "$TMP/rc.node")" 2
check "node 20: one node start" "$starts_node" 1

# --- a subcommand outside the wrapper's list runs the shell ---
mkdir -p "$TMP/node99"
printf '#!/usr/bin/env bash\n: > %q\nexit 99\n' "$TMP/node99-ran" > "$TMP/node99/node"
chmod +x "$TMP/node99/node"
(cd "$REPO" && DAGENTS_IMPL=sh bash "$AR" no-such-subcommand 2> "$TMP/err.sh")
for args in "no-such-subcommand" "--session s-1 no-such-subcommand"; do
  # shellcheck disable=SC2086 # the words are the arguments
  (cd "$REPO" && PATH="$(path_entry "$TMP/node99"):$PATH" DAGENTS_IMPL=node bash "$AR" $args 2> "$TMP/err.node"); rc=$?
  check "outside the list ($args): exit 2" "$rc" 2
  same "outside the list ($args): the shell's usage" "$TMP/err.node" "$TMP/err.sh"
  check "outside the list ($args): node is never started" "$([ -e "$TMP/node99-ran" ] && echo started || echo no)" no
done

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
