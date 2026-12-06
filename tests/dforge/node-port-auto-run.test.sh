#!/usr/bin/env bash
# auto-run's bash wrapper and the Node port of its ported subcommands: the
# wrapper sends a ported subcommand to node and every other call to the shell
# body, and the Node side prints what the shell prints, byte for byte.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
AR="$HERE/../../plugins/dforge/scripts/auto-run"
CORE="$HERE/../../plugins/dforge/scripts/lib/core"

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
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
. "$HERE/fixtures/cockpit-ack.sh"
cockpit_ack_start "$HOME"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1 DFORGE_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DFORGE_BUDGET DFORGE_JQ DFORGE_FLOCK DFORGE_IMPL DFORGE_NODE_VERSION_FOR_TEST DFORGE_CORE_DIR_FOR_TEST DFORGE_NOW \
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
  f="$HOME/.claude/dforge/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "$(date +%s)" > "$f"
}
repo() { git init -q -b main "$1" && git -C "$1" commit -q --allow-empty -m init; }
SPEC=docs/dforge/specs/2026-10-13-widget-design.md
start_run() { # start_run DIR SESSION — through the shell, which owns start
  beat "$2"
  (cd "$1" && DFORGE_IMPL=sh bash "$AR" --session "$2" start --spec "$SPEC" >/dev/null 2>&1)
}

# side IMPL DIR ARG… — one call with DFORGE_IMPL=IMPL under the probe: its
# stdout, stderr and exit in $TMP/{out,err,rc}.IMPL, its node starts in
# starts_IMPL.
side() {
  local impl=$1 dir=$2
  shift 2
  : > "$TMP/node-starts"
  (cd "$dir" && PATH="$PROBE_PATH" DFORGE_IMPL=$impl bash "$AR" "$@" > "$TMP/out.$impl" 2> "$TMP/err.$impl")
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
check "status, bound run: the shell's lines" "$(sed -n '1s/ — .*//p;3p' "$TMP/out.sh")" "auto run: spec
api rungs: off"
differ "status, bound run from a linked worktree" "$TMP/side" --session s-1 status
differ "status, run in another checkout" "$REPO" --session s-2 status
check "status, run in another checkout: answered" "$(cat "$TMP/rc.sh")" 0
differ "status, extra argument" "$REPO" --session s-1 status x
differ "status, --session without an id" "$REPO" --session '' status

# api rungs read the settings: a cap above 0 leaves the line out.
mkdir -p "$HOME/.dforge"
printf '{"apiBudgetOpenai": 5}\n' > "$HOME/.dforge/config.json"
(unset DFORGE_NO_SETTINGS; differ "status, settings with an API cap" "$REPO" --session s-1 status; echo "$pass $fail" > "$TMP/counts")
read -r pass fail < "$TMP/counts"
check "status, settings with an API cap: no api rungs line" "$(grep -c 'api rungs' "$TMP/out.node")" 0
printf '{}\n' > "$HOME/.dforge/config.json"
(unset DFORGE_NO_SETTINGS; differ "status, default settings" "$REPO" --session s-1 status; echo "$pass $fail" > "$TMP/counts")
read -r pass fail < "$TMP/counts"
check "status, default settings: api rungs off" "$(tail -n 1 "$TMP/out.node")" "api rungs: off"
rm -f "$HOME/.dforge/config.json"

# --- a reader that closes early: node ends quietly, as bash ends on SIGPIPE ---
(cd "$REPO" && DFORGE_IMPL=node bash "$AR" --session s-1 status 2> "$TMP/epipe.err" | :)
check "status, a reader that closes early: nothing on stderr" "$(cat "$TMP/epipe.err")" ""

# --- a version mismatch: the same warning and the same record ---
RUN=$(run_state_file "$REPO" s-1)
cp "$RUN" "$TMP/run.orig"
jq '.version = "0.0.1-test"' < "$RUN" > "$TMP/run.json" && cp "$TMP/run.json" "$RUN"
cp "$RUN" "$TMP/run.before"
export DFORGE_NOW=1700000000
side sh "$REPO" --session s-1 status
cp "$RUN" "$TMP/run.sh"
cp "$TMP/run.before" "$RUN"
side node "$REPO" --session s-1 status
cp "$RUN" "$TMP/run.node"
unset DFORGE_NOW
same "version mismatch: stdout" "$TMP/out.node" "$TMP/out.sh"
same "version mismatch: stderr" "$TMP/err.node" "$TMP/err.sh"
same "version mismatch: exit" "$TMP/rc.node" "$TMP/rc.sh"
check "version mismatch: one node start" "$starts_node" 1
check "version mismatch: the shell warns" "$(grep -c '^auto run: plugin version mismatch — run 0.0.1-test at ' "$TMP/err.sh")" 1
same "version mismatch: the run state" "$TMP/run.node" "$TMP/run.sh"
check "version mismatch: recorded" "$(jq -r '.mismatch.run + " " + .mismatch.at' < "$TMP/run.node" | tr -d '\r')" "0.0.1-test 2023-11-14T22:13:20Z"
# AR_VERSION_CHECKED keeps a child call silent.
(export AR_VERSION_CHECKED=1; side sh "$REPO" --session s-1 status; side node "$REPO" --session s-1 status)
same "version mismatch, already checked: stderr" "$TMP/err.node" "$TMP/err.sh"
check "version mismatch, already checked: no warning" "$(cat "$TMP/err.node")" ""
cp "$TMP/run.orig" "$RUN"

# --- the read-only subcommands: the same output, exit and files ---
STOPPED="$TMP/stopped"
repo "$STOPPED"
start_run "$STOPPED" s-3
sh_ar() { # sh_ar DIR ARG… — a fixture step through the shell
  (cd "$1" && DFORGE_IMPL=sh AR_NO_BUDGET_LINE=1 bash "$AR" "${@:2}" >/dev/null 2>&1)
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
# Where each session started: s-1 outside every checkout, s-2 in REPO.
mkdir -p "$HOME/.claude/dforge/sessions/by-id" "$TMP/elsewhere"
printf '{"cwd": "%s"}\n' "$(native "$TMP/elsewhere")" > "$HOME/.claude/dforge/sessions/by-id/s-1.json"
printf '{"cwd": "%s"}\n' "$(native "$REPO")" > "$HOME/.claude/dforge/sessions/by-id/s-2.json"

WATCH=("$REPO/.dforge" "$OTHER/.dforge" "$EMPTY/.dforge" "$STOPPED/.dforge" "$TMP/side/.dforge" "$HOME/.claude/dforge")
dir_dump() { # dir_dump DIR — each file under DIR with its checksum, in name order
  [ -d "$1" ] || return 0
  find "$1" -type f -print0 | LC_ALL=C sort -z | xargs -0 cksum
}
# differ_files NAME DIR ARG… — differ, and both sides leave the watched
# directories byte for byte the same: what the shell changed is put back
# before node runs.
differ_files() {
  local i d
  for d in s-1 s-2 s-3; do beat "$d"; done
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

READ_ONLY=("pending" "counters" "decision list" "ruling list" "cd-prefix" "cd-prefix --dir $TMP/it's here" "list" "log"
  "review-skipped codex" "review-skipped agy")
read_only() { # read_only SCENARIO DIR SESSION — every read-only subcommand
  local args
  for args in "${READ_ONLY[@]}"; do
    [ -z "${RESET_RUN:-}" ] || cp "$RESET_RUN" "$RUN"
    case $args in
      # A refused directory in a bound run logs a timestamped cd-refused row.
      "cd-prefix --dir"*) DFORGE_NOW=1700000000 differ_files "$args, $1" "$2" --session "$3" cd-prefix --dir "$TMP/it's here" ;;
      # shellcheck disable=SC2086 # the words are the arguments
      *) differ_files "$args, $1" "$2" --session "$3" $args ;;
    esac
  done
}
read_only "no run" "$EMPTY" s-none
read_only "bound run" "$REPO" s-1
check "bound run: the shell lists the decisions" "$(side sh "$REPO" --session s-1 decision list; grep -c '"id":"d' "$TMP/out.sh")" 2
check "bound run: codex is skipped, agy is not" "$(side sh "$REPO" --session s-1 review-skipped codex; cat "$TMP/rc.sh")$(side sh "$REPO" --session s-1 review-skipped agy; cat "$TMP/rc.sh")" 01
read_only "run in another checkout" "$REPO" s-2
# git may spell the checkout another way (macOS: /private/var for /var).
check "run in another checkout: cd-prefix names it" "$(side sh "$REPO" --session s-2 cd-prefix; grep -c "^cd '.*/other' && \$" "$TMP/out.sh")" 1
read_only "stopped run" "$STOPPED" s-3
check "stopped run: counters still read it" "$(side sh "$STOPPED" --session s-3 counters; sed -n 2p "$TMP/out.sh")" "holds: 1"
cp "$RUN" "$TMP/run.ro"
jq '.version = "0.0.1-test"' < "$RUN" > "$TMP/run.json" && cp "$TMP/run.json" "$RUN"
cp "$RUN" "$TMP/run.mismatch"
export DFORGE_NOW=1700000000
RESET_RUN="$TMP/run.mismatch" read_only "version mismatch" "$REPO" s-1
check "version mismatch: the shell warns" "$(grep -c '^auto run: plugin version mismatch — run 0.0.1-test at ' "$TMP/err.sh")" 1
side sh "$REPO" --session s-1 counters
check "version mismatch: counters name the recorded one" "$(grep -c '^version mismatch: 0.0.1-test at ' "$TMP/out.sh")" 1
unset DFORGE_NOW
cp "$TMP/run.ro" "$RUN"

# A refused directory in a bound run logs a timestamped cd-refused row.
export DFORGE_NOW=1700000000
# cd-prefix: inside the start directory, and the same directory spelled through a link.
printf '{"cwd": "%s"}\n' "$(native "$REPO")" > "$HOME/.claude/dforge/sessions/by-id/s-1.json"
differ_files "cd-prefix, started in the checkout" "$REPO" --session s-1 cd-prefix
check "cd-prefix, started in the checkout: nothing" "$(cat "$TMP/out.sh")" ""
if ln -s "$REPO" "$TMP/link" 2>/dev/null && [ -L "$TMP/link" ]; then
  printf '{"cwd": "%s"}\n' "$TMP/link" > "$HOME/.claude/dforge/sessions/by-id/s-1.json"
  differ_files "cd-prefix, started in a link to the checkout" "$REPO" --session s-1 cd-prefix
  check "cd-prefix, started in a link to the checkout: nothing" "$(cat "$TMP/out.sh")" ""
fi
printf '{"cwd": 5}\n' > "$HOME/.claude/dforge/sessions/by-id/s-1.json"
differ_files "cd-prefix, a cwd that is no string" "$REPO" --session s-1 cd-prefix
printf 'not json\n' > "$HOME/.claude/dforge/sessions/by-id/s-1.json"
differ_files "cd-prefix, an unreadable record" "$REPO" --session s-1 cd-prefix
rm -f "$HOME/.claude/dforge/sessions/by-id/s-1.json"
differ_files "cd-prefix, no record" "$REPO" --session s-1 cd-prefix

# Git Bash with path conversion on, as a user's shell has it: the shell
# prints a POSIX path as given and stores it as jq.exe received it.
unset MSYS_NO_PATHCONV
export AR_NO_BUDGET_LINE=1
POSIX_TMP=$(path_entry "$TMP")
printf '{"cwd": "%s"}\n' "$(native "$TMP/elsewhere")" > "$HOME/.claude/dforge/sessions/by-id/s-1.json"
differ_files "path conversion on: cd-prefix --dir, a POSIX path" "$REPO" --session s-1 cd-prefix --dir "$POSIX_TMP/x"
unset DFORGE_NOW
rm -f "$HOME/.claude/dforge/sessions/by-id/s-1.json"
differ_files "path conversion on: attach --plan, a POSIX path" "$REPO" --session s-1 attach --plan "$POSIX_TMP/plan.md"
differ_files "path conversion on: ruling add, a POSIX path" "$REPO" --session s-1 ruling add "$POSIX_TMP/r"
differ_files "path conversion on: decision add, a POSIX path" "$REPO" --session s-1 decision add --id d9 --question "$POSIX_TMP/q"
unset AR_NO_BUDGET_LINE
export MSYS_NO_PATHCONV=1

# The grammar: extra and missing arguments.
USAGE_ARGS=("pending x" "counters x" "decision list x" "ruling list x" "cd-prefix --dir" "cd-prefix --dir ''" "cd-prefix x y"
  "list x" "log x" "review-skipped" "review-skipped ''" "review-skipped a b")
for args in "${USAGE_ARGS[@]}"; do
  eval "set -- $args"
  differ_files "usage: $args" "$REPO" --session s-1 "$@"
done
differ_files "list, no session" "$REPO" list
differ_files "log, no session" "$REPO" log
NOREPO="$TMP/norepo"
mkdir -p "$NOREPO"
differ_files "list, outside a repository" "$NOREPO" list
differ_files "log, outside a repository" "$NOREPO" --session s-1 log

# --- no node, an old node ---
err=$(cd "$REPO" && PATH="$NONODE_PATH" DFORGE_IMPL=node bash "$AR" --session s-1 status 2>&1 >/dev/null); rc=$?
check "no node: the requirement on stderr" "$err" "auto-run: node is required but not on PATH"
check "no node: exit 2" "$rc" 2
out=$(cd "$REPO" && unset DFORGE_IMPL && PATH="$NONODE_PATH" bash "$AR" status 2>/dev/null); rc=$?
check "no node, DFORGE_IMPL unset: nothing on stdout, exit 2" "$out:$rc" ":2"
side sh "$REPO" --session s-1 status
(cd "$REPO" && PATH="$NONODE_PATH" DFORGE_IMPL=sh bash "$AR" --session s-1 status > "$TMP/out.nonode" 2> "$TMP/err.nonode")
printf '%s' "$?" > "$TMP/rc.nonode"
same "no node, DFORGE_IMPL=sh: the shell's stdout" "$TMP/out.nonode" "$TMP/out.sh"
same "no node, DFORGE_IMPL=sh: the shell's stderr" "$TMP/err.nonode" "$TMP/err.sh"
same "no node, DFORGE_IMPL=sh: the shell's exit" "$TMP/rc.nonode" "$TMP/rc.sh"
(export DFORGE_NODE_VERSION_FOR_TEST=20.11.0; side node "$REPO" --session s-1 status)
check "node 20: the floor on stderr" "$(cat "$TMP/err.node")" "auto-run: node 22 or newer is required (found 20.11.0)"
check "node 20: nothing on stdout" "$(cat "$TMP/out.node")" ""
check "node 20: exit 2" "$(cat "$TMP/rc.node")" 2
check "node 20: one node start" "$starts_node" 1

# --- a subcommand outside the wrapper's list runs the shell ---
mkdir -p "$TMP/node99"
printf '#!/usr/bin/env bash\n: > %q\nexit 99\n' "$TMP/node99-ran" > "$TMP/node99/node"
chmod +x "$TMP/node99/node"
(cd "$REPO" && DFORGE_IMPL=sh bash "$AR" no-such-subcommand 2> "$TMP/err.sh")
for args in "no-such-subcommand" "--session s-1 no-such-subcommand"; do
  # shellcheck disable=SC2086 # the words are the arguments
  (cd "$REPO" && PATH="$(path_entry "$TMP/node99"):$PATH" DFORGE_IMPL=node bash "$AR" $args 2> "$TMP/err.node"); rc=$?
  check "outside the list ($args): exit 2" "$rc" 2
  same "outside the list ($args): the shell's usage" "$TMP/err.node" "$TMP/err.sh"
  check "outside the list ($args): node is never started" "$([ -e "$TMP/node99-ran" ] && echo started || echo no)" no
done

# --- an internal error: the run log gets a row ---
# A core directory whose auto-run.mjs reads a session.mjs that fails on the
# cockpit check; every other module is the real one.
FAKE="$TMP/fake-core"
mkdir -p "$FAKE"
url=$(node -e 'process.stdout.write(require("url").pathToFileURL(process.argv[1]).href)' "$(native "$(cd "$CORE" && pwd)")")
printf "export * from '%s/session.mjs';\nexport function arSeenOk() { throw new Error('seen check failed'); }\n" "$url" > "$FAKE/session.mjs"
sed -e "s#'\./session\.mjs'#'@SESSION@'#" -e "s#'\./\([a-z-]*\.mjs\)'#'$url/\1'#" -e "s#'\.\./\([a-z-]*\.mjs\)'#'$url/../\1'#" \
  -e "s#'@SESSION@'#'./session.mjs'#" "$CORE/auto-run.mjs" > "$FAKE/auto-run.mjs"
LOG="$REPO/.dforge/sdd/auto-run-log.tsv"
(export DFORGE_NOW=1700000000 DFORGE_CORE_DIR_FOR_TEST; DFORGE_CORE_DIR_FOR_TEST=$(native "$FAKE"); side node "$REPO" --session s-1 status)
check "internal error: exit 1" "$(cat "$TMP/rc.node")" 1
check "internal error: the entry's line" "$(tail -n 1 "$TMP/err.node")" \
  "auto-run: internal error: seen check failed (DFORGE_IMPL=sh runs the shell implementation)"
check "internal error: the run log's row" "$(tail -n 1 "$LOG")" \
  "$(printf '2023-11-14T22:13:20Z\tinternal-error\ts-1\t%s\tstatus: seen check failed\t%s' "$(_rs_field "$RUN" phase)" "$(run_state_id "$REPO" s-1)")"

# --- a darkmem config the roots cannot read: the shell's message and exit 2 ---
. "$HERE/fixtures/darkmem-stores.sh"
DM="$TMP/darkmem"
repo "$DM"
stores_home "$HOME" "$DM" proj darkmem local >/dev/null
printf '{"darkmemEnabled":true,"darkmem":5}\n' > "$HOME/.dforge/config.json"
beat s-dm
side sh "$DM" --session s-dm start --spec "$SPEC"
rm -rf "$DM/.dforge"
beat s-dm
side node "$DM" --session s-dm start --spec "$SPEC"
outputs "start, a darkmem config that cannot be read"
check "start, a darkmem config that cannot be read: the config's message, exit 2" \
  "$(cat "$TMP/rc.node"):$(grep -c '^darkmem-config: .*darkmem must be an object$' "$TMP/err.node")" "2:1"
check "start, a darkmem config that cannot be read: no internal-error row" \
  "$(cat "$DM/.dforge/sdd/auto-run-log.tsv" 2>/dev/null | grep -c internal-error)" 0
rm -f "$HOME/.dforge/config.json" "$HOME/.dforge/stores.json"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
