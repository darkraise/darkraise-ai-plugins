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
  printf '%s\n' "${DAGENTS_NOW:-$(date +%s)}" > "$f"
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
  side sh "${@:2}"
  side node "${@:2}"
  outputs "$1"
}
outputs() { # outputs NAME — the checks differ makes on the two sides' last calls
  local name=$1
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

# --- a reader that closes early: node ends quietly, as bash ends on SIGPIPE ---
(cd "$REPO" && DAGENTS_IMPL=node bash "$AR" --session s-1 status 2> "$TMP/epipe.err" | :)
check "status, a reader that closes early: nothing on stderr" "$(cat "$TMP/epipe.err")" ""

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

# --- the read-only subcommands: the same output, exit and files ---
STOPPED="$TMP/stopped"
repo "$STOPPED"
start_run "$STOPPED" s-3
sh_ar() { # sh_ar DIR ARG… — a fixture step through the shell
  (cd "$1" && DAGENTS_IMPL=sh bash "$AR" "${@:2}" >/dev/null 2>&1)
}
sh_ar "$STOPPED" --session s-3 decision add --id d3 --question 'Keep it?'
sh_ar "$STOPPED" --session s-3 ruling add 'stopped ruling'
sh_ar "$STOPPED" --session s-3 total holds
sh_ar "$STOPPED" --session s-3 stop --reason 'a test stop'
check "fixture: s-3's run is stopped" "$(_rs_field "$(run_state_file "$STOPPED" s-3)" active)" false
sh_ar "$REPO" --session s-1 decision add --id d1 --question 'Which one?' --options 'a | b' --opus-reason "it's close" --task 4
sh_ar "$REPO" --session s-1 decision add --id d2 --question 'Ünïcode — "quoted"'
sh_ar "$REPO" --session s-1 ruling add 'first ruling'
sh_ar "$REPO" --session s-1 ruling add "a ruling with 'quotes' and a	tab"
sh_ar "$REPO" --session s-1 review-skip codex
sh_ar "$REPO" --session s-1 review-skip agy --until 1000
sh_ar "$REPO" --session s-1 total holds
sh_ar "$REPO" --session s-1 total compactionSeconds
sh_ar "$OTHER" --session s-2 ruling add 'other ruling'
# A ruling jq -r prints as JSON, and a pending action.
jq '.rulings += [{"why": ["x", 1]}]' < "$RUN" > "$TMP/run.json" && cp "$TMP/run.json" "$RUN"
RUN2=$(run_state_file "$OTHER" s-2)
jq '.pending = "compact"' < "$RUN2" > "$TMP/run.json" && cp "$TMP/run.json" "$RUN2"

WATCH=("$REPO/.dagents" "$OTHER/.dagents" "$EMPTY/.dagents" "$STOPPED/.dagents" "$TMP/side/.dagents" "$HOME/.claude/dagents")
dir_dump() { # dir_dump DIR — each file under DIR with its checksum, in name order
  [ -d "$1" ] || return 0
  find "$1" -type f -print0 | LC_ALL=C sort -z | xargs -0 cksum
}
# differ_files NAME DIR ARG… — differ, and both sides leave the watched
# directories byte for byte the same: what the shell changed is put back
# before node runs.
differ_files() {
  local i d
  for d in s-1 s-2 s-3 s-4; do beat "$d"; done
  i=0
  for d in "${WATCH[@]}"; do
    dir_dump "$d" > "$TMP/dump.$i.before"
    rm -rf "$TMP/snap.$i"
    [ ! -d "$d" ] || cp -R "$d" "$TMP/snap.$i"
    i=$((i + 1))
  done
  side sh "${@:2}"
  : > "$TMP/files.sh"
  i=0
  for d in "${WATCH[@]}"; do
    dir_dump "$d" > "$TMP/dump.$i"
    cat "$TMP/dump.$i" >> "$TMP/files.sh"
    if ! cmp -s "$TMP/dump.$i" "$TMP/dump.$i.before"; then
      rm -rf "$d"
      [ ! -d "$TMP/snap.$i" ] || cp -R "$TMP/snap.$i" "$d"
    fi
    i=$((i + 1))
  done
  side node "${@:2}"
  : > "$TMP/files.node"
  for d in "${WATCH[@]}"; do dir_dump "$d" >> "$TMP/files.node"; done
  outputs "$1"
  same "$1: files" "$TMP/files.node" "$TMP/files.sh"
}

READ_ONLY=("pending" "counters" "decision list" "ruling list" "list" "review-skipped codex" "review-skipped agy")
read_only() { # read_only SCENARIO DIR SESSION — every read-only subcommand
  local args
  for args in "${READ_ONLY[@]}"; do
    [ -z "${RESET_RUN:-}" ] || cp "$RESET_RUN" "$RUN"
    # shellcheck disable=SC2086 # the words are the arguments
    differ_files "$args, $1" "$2" --session "$3" $args
  done
}
read_only "no run" "$EMPTY" s-none
read_only "bound run" "$REPO" s-1
check "bound run: the shell lists the decisions" "$(side sh "$REPO" --session s-1 decision list; grep -c '"id":"d' "$TMP/out.sh")" 2
check "bound run: codex is skipped, agy is not" "$(side sh "$REPO" --session s-1 review-skipped codex; cat "$TMP/rc.sh")$(side sh "$REPO" --session s-1 review-skipped agy; cat "$TMP/rc.sh")" 01
read_only "run in a linked worktree" "$TMP/side" s-1
read_only "run in another repository" "$REPO" s-2
read_only "stopped run" "$STOPPED" s-3
check "stopped run: counters still read it" "$(side sh "$STOPPED" --session s-3 counters; sed -n 2p "$TMP/out.sh")" "holds: 1"
cp "$RUN" "$TMP/run.ro"
jq '.version = "0.0.1-test"' < "$RUN" > "$TMP/run.json" && cp "$TMP/run.json" "$RUN"
cp "$RUN" "$TMP/run.mismatch"
export DAGENTS_NOW=1700000000
RESET_RUN="$TMP/run.mismatch" read_only "version mismatch" "$REPO" s-1
check "version mismatch: the shell warns" "$(grep -c '^auto run: plugin version mismatch — run 0.0.1-test at ' "$TMP/err.sh")" 1
side sh "$REPO" --session s-1 counters
check "version mismatch: counters name the recorded one" "$(grep -c '^version mismatch: 0.0.1-test at ' "$TMP/out.sh")" 1
unset DAGENTS_NOW
cp "$TMP/run.ro" "$RUN"

# Git Bash with path conversion on, as a user's shell has it: the shell
# prints a POSIX path as given and stores it as jq.exe received it.
unset MSYS_NO_PATHCONV
export AR_NO_BUDGET_LINE=1
POSIX_TMP=$(path_entry "$TMP")
differ_files "path conversion on: attach --plan, a POSIX path" "$REPO" --session s-1 attach --plan "$POSIX_TMP/plan.md"
differ_files "path conversion on: ruling add, a POSIX path" "$REPO" --session s-1 ruling add "$POSIX_TMP/r"
differ_files "path conversion on: decision add, a POSIX path" "$REPO" --session s-1 decision add --id d9 --question "$POSIX_TMP/q"
unset AR_NO_BUDGET_LINE
export MSYS_NO_PATHCONV=1

# The grammar: extra and missing arguments.
USAGE_ARGS=("pending x" "counters x" "decision list x" "ruling list x" "list x" "review-skipped" "review-skipped ''"
  "review-skipped a b")
for args in "${USAGE_ARGS[@]}"; do
  eval "set -- $args"
  differ_files "usage: $args" "$REPO" --session s-1 "$@"
done
differ_files "list, no session" "$REPO" list
NOREPO="$TMP/norepo"
mkdir -p "$NOREPO"
differ_files "list, outside a repository" "$NOREPO" list
differ_files "counters, outside a repository" "$NOREPO" --session s-1 counters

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


# --- the task, phase and budget subcommands: the same output, exit and files ---
export DAGENTS_NOW=1700000000
D="$TMP/d"
repo "$D"
start_run "$D" s-4
setf() { # setf FILTER — a fixture edit of D's run
  local f
  f=$(run_state_file "$D" s-4)
  jq "$1" < "$f" > "$TMP/state.json" && cp "$TMP/state.json" "$f"
}
WATCH+=("$D/.dagents" "$D/docs")
mkdir -p "$HOME/.claude/dagents/sessions/by-id" "$HOME/.claude/projects/p"
transcript() { # transcript <tokens> — s-4's transcript and its by-id record
  local tp="$HOME/.claude/projects/p/s-4.jsonl"
  printf '{"type":"assistant","isSidechain":false,"message":{"model":"claude-opus-5-5","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":%s}}}\n' "$1" > "$tp"
  jq -n --arg s s-4 --arg tp "$tp" '{session_id: $s, transcript_path: $tp}' > "$HOME/.claude/dagents/sessions/by-id/s-4.json"
}
transcript 100000
PLAN=docs/dagents/plans/2026-10-14-widget.md
mkdir -p "$D/docs/dagents/specs" "$D/docs/dagents/plans" "$D/.dagents/sdd/2026-10-14-widget"
printf '# Widget\n' > "$D/$SPEC"
printf '# Widget Plan\n\n**Spec:** `%s`\n**Execution:** inline — `claude --model opus --effort high` — small\n\n### Task 1: One\n\nBody.\n\n### Task 2: Two\n\nBody.\n\n### Task 3: Three\n\nBody.\n' "$SPEC" > "$D/$PLAN"
printf '# SDD ledger — plan: %s\nTask 1: complete (commits abc1234..def5678, unreviewed) — done: one\nTask 2: complete (deferred by the auto run) — x\n' "$PLAN" \
  > "$D/.dagents/sdd/2026-10-14-widget/progress.md"

differ_files "phase spec" "$D" --session s-4 phase spec
differ_files "phase plan" "$D" --session s-4 phase plan
differ_files "phase execute, no branch recorded" "$D" --session s-4 phase execute
check "phase execute, no branch recorded: refused" "$(cat "$TMP/rc.node")" 4
differ_files "phase, no run bound" "$D" --session s-none phase spec
differ_files "ruling add" "$D" --session s-4 ruling add $'a ruling\non two lines'
differ_files "decision add, every field" "$D" --session s-4 decision add --id d1 --question 'Which one?' --options 'a|b' --opus-reason r --task 3
differ_files "decision add, the same id replaced" "$D" --session s-4 decision add --id d1 --question 'Which, then?'
differ_files "decision add, a second id" "$D" --session s-4 decision add --task 2 --id d2 --question 'And this?'
differ_files "decision clear --id" "$D" --session s-4 decision clear --id d1
differ_files "decision clear" "$D" --session s-4 decision clear
differ_files "review-skip" "$D" --session s-4 review-skip agy
differ_files "review-skip, a second quota failure" "$D" --session s-4 review-skip agy
differ_files "review-skip --until" "$D" --session s-4 review-skip codex --until 1700009999
differ_files "total holds" "$D" --session s-4 total holds
differ_files "total, outside a repository" "$NOREPO" --session s-none total holds
setf '.pending = "resume" | .failures = 1'
differ_files "resumed" "$D" --session s-4 resumed
differ_files "carried, none" "$D" --session s-4 carried
differ_files "failure" "$D" --session s-4 failure
differ_files "failure, the cap stops the run" "$D" --session s-4 failure --reason 'the cockpit gave up'
check "failure, the cap stops the run: exit 5" "$(cat "$TMP/rc.node")" 5
start_run "$D" s-4
differ_files "api-error" "$D" --session s-4 api-error
differ_files "api-error --clear" "$D" --session s-4 api-error --clear
setf '.apiErrors = 9'
differ_files "api-error, the tenth stops the run" "$D" --session s-4 api-error
start_run "$D" s-4
setf '.stalls = 2'
differ_files "stalled, the third stops the run" "$D" --session s-4 stalled
check "stalled, the third stops the run: exit 5" "$(cat "$TMP/rc.node")" 5
differ_files "total, a stopped run" "$D" --session s-4 total stalls
start_run "$D" s-4
differ_files "switch, no plan attached" "$D" --session s-4 switch
sh_ar "$D" --session s-4 attach --plan "$PLAN"
(cd "$D" && CLAUDE_CODE_SESSION_ID=s-4 DAGENTS_IMPL=sh timeout 120 bash "$HERE/../../plugins/dagents/scripts/next-step" "$PLAN" >/dev/null 2>&1)
differ_files "switch" "$D" --session s-4 switch
check "switch: pending switch" "$(_rs_field "$(run_state_file "$D" s-4)" pending)" switch
setf '.pending = null | .phase = "final"'
differ_files "compacted, in final" "$D" --session s-4 compacted --seconds 30
check "compacted, in final: recorded" "$(_rs_field "$(run_state_file "$D" s-4)" finalCompacted)" true
setf '.phase = "execute" | .compactionsSinceTask = 1'
differ_files "compacted, in execute" "$D" --session s-4 compacted
differ_files "compacted, the third without a task stops the run" "$D" --session s-4 compacted
check "compacted, the third without a task stops the run: exit 5" "$(cat "$TMP/rc.node")" 5
start_run "$D" s-4
sh_ar "$D" --session s-4 attach --plan "$PLAN"
printf 'scratch\n' > "$D/scratch.txt"
git -C "$D" switch -q -c auto/w
setf '.isolation = "in-place"'
sh_ar "$D" --session s-4 setup-branch auto/w
differ_files "carried" "$D" --session s-4 carried
differ_files "phase execute" "$D" --session s-4 phase execute
setf '.compactionsSinceTask = 2 | .resumes = 2 | .setupDue = true'
differ_files "task-complete, then the budget line" "$D" --session s-4 task-complete
check "task-complete: close markers for tasks 1 and 2" "$(cut -f2 "$D/.dagents/sdd/usage-markers.tsv" | grep -c '^close')" 2
check "task-complete: the budget line last" "$(cut -c1-14 "$TMP/out.node")" "budget (auto):"
differ_files "phase final" "$D" --session s-4 phase final
git -C "$D" add scratch.txt
git -C "$D" commit -q -m scratch
differ_files "phase finish, a carried path committed" "$D" --session s-4 phase finish
setf '.phase = "execute"'
differ_files "task-complete, a carried path committed" "$D" --session s-4 task-complete
check "task-complete, a carried path committed: exit 5" "$(cat "$TMP/rc.node")" 5
start_run "$D" s-4
setf '.phase = "execute" | .base = "auto/w"'
differ_files "task-complete on the run's base" "$D" --session s-4 task-complete
start_run "$D" s-4

# verdict: below, at and above the budget, with and without --wave.
setf '.phase = "execute"'
for t in 464999 465000 900000; do
  differ_files "verdict --tokens $t" "$D" --session s-4 verdict --budget 465000 --window 800000 --tokens "$t"
  setf '.pending = null'
done
for t in 185000 184999; do
  differ_files "verdict --tokens $t --wave 3" "$D" --session s-4 verdict --tokens "$t" --budget 465000 --window 800000 --wave 3
  setf '.pending = null'
done
setf '.pending = "clear"'
differ_files "verdict, a clear in progress" "$D" --session s-4 verdict --tokens 1 --budget 465000 --window 800000
check "verdict, a clear in progress: exit 5" "$(cat "$TMP/rc.node")" 5
setf '.pending = "after-compact"'
differ_files "verdict, a booked compaction settled" "$D" --session s-4 verdict --tokens 700000 --budget 465000 --window 800000
differ_files "verdict, no run bound" "$D" --session s-none verdict --tokens 1 --budget 2 --window 3

# after-compact
setf '.pending = "clear"'
differ_files "after-compact, a clear in progress" "$D" --session s-4 after-compact
setf '.pending = "after-compact" | .setupDue = true'
differ_files "after-compact, settled, setup due" "$D" --session s-4 after-compact
setf '.pending = "after-compact"'
transcript 900000
differ_files "after-compact, a handoff" "$D" --session s-4 after-compact
check "after-compact, a handoff: exit 5" "$(cat "$TMP/rc.node")" 5
setf '.pending = "resume" | .phase = "final"'
differ_files "after-compact, measured only, the session held" "$D" --session s-4 after-compact
setf '.pending = "after-compact"'
mv "$HOME/.claude/dagents/sessions/by-id/s-4.json" "$TMP/s-4.kept"
differ_files "after-compact, no transcript" "$D" --session s-4 after-compact
mv "$TMP/s-4.kept" "$HOME/.claude/dagents/sessions/by-id/s-4.json"
transcript 100000

USAGE_ARGS=("phase" "phase bogus" "ruling add" "ruling add ''" "decision add --id d1" "decision clear x" "review-skip"
  "review-skip agy --until x" "total bogus" "resumed x" "carried x" "stalled x" "switch x" "task-complete x" "failure x"
  "failure --reason" "api-error x" "compacted x" "compacted --seconds x" "after-compact x" "verdict" "verdict --tokens 1"
  "verdict --tokens 1 --budget 2" "verdict --tokens x --budget 2 --window 3" "verdict --tokens 1 --budget 2 --window 3 --wave 0"
  "verdict --tokens 1 --budget 2 --window 3 --bogus 1" "verdict --tokens 1 --budget 2 --window")
for args in "${USAGE_ARGS[@]}"; do
  eval "set -- $args"
  differ_files "usage: $args" "$D" --session s-4 "$@"
done

# --- a shell attach during a Node ruling add paused under the run's lock ---
PAUSE="$TMP/pause"
mkdir -p "$PAUSE"
RUND=$(run_state_file "$D" s-4)
: > "$TMP/node-starts"
(cd "$D" && PATH="$PROBE_PATH" DAGENTS_IMPL=node DAGENTS_PAUSE_AT=ar-update-locked DAGENTS_PAUSE_DIR="$PAUSE" \
  bash "$AR" --session s-4 ruling add 'a paused ruling' > "$TMP/ruling.out" 2>&1; echo $? > "$TMP/ruling.rc") &
rpid=$!
i=0
while [ "$i" -lt 300 ] && [ ! -e "$PAUSE/ar-update-locked.reached" ]; do sleep 0.05; i=$((i + 1)); done
check "concurrent: the Node ruling add reached the pause" "$([ -e "$PAUSE/ar-update-locked.reached" ] && echo yes)" yes
(cd "$D" && DAGENTS_IMPL=sh bash "$AR" --session s-4 attach --plan docs/dagents/plans/q.md > "$TMP/attach.out" 2>&1; echo $? > "$TMP/attach.rc") &
apid=$!
sleep 1
check "concurrent: the shell's attach waits for the lock" "$(_rs_field "$RUND" plan)" ""
: > "$PAUSE/ar-update-locked.go"
wait "$rpid"
wait "$apid"
check "concurrent: ruling add exit" "$(cat "$TMP/ruling.rc")" 0
check "concurrent: attach exit" "$(cat "$TMP/attach.rc")" 0
check "concurrent: the ruling is kept" "$(jq -r '.rulings[-1]' < "$RUND" | tr -d '\r')" "a paused ruling"
check "concurrent: the plan is kept" "$(_rs_field "$RUND" plan)" docs/dagents/plans/q.md
check "concurrent: one node start" "$(grep -c . "$TMP/node-starts")" 1
unset DAGENTS_NOW

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
