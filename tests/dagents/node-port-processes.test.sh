#!/usr/bin/env bash
# What dagents' Node port starts and the shapes it writes (spec A6, A9), on Linux
# under strace -f:
# - forbidden: no row of node-port-diff.test.sh's table that the wrapper sends
#   to node execs jq, tr, awk, sed, grep, dirname, basename, date, mktemp or
#   stat; the rows replay that suite's fixture and table, read from its file.
# - counts: in the spec's fixture (one three-task plan, its ledger, a register,
#   an active auto run), auto-run status starts at most 4 processes and
#   next-step PLAN at most 12, counted as forks over every descendant.
# - formats: one scripted run on the real clock (start, task-complete, phase,
#   stop, next-step) writes run ids, timestamps and the adhoc key in the shapes
#   the differential suites mask, on the shell and on node alike, and neither
#   writes a binding file or a run log.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
SCRIPTS="$HERE/../../plugins/dagents/scripts"
DIFF="$HERE/node-port-diff.test.sh"

pass=0 fail=0
ok() { printf 'ok   - %s\n' "$1"; pass=$((pass + 1)); }
bad() { # bad NAME DETAIL…
  printf 'FAIL - %s\n' "$1"
  shift
  printf '       %s\n' "$@"
  fail=$((fail + 1))
}
check() { # check NAME GOT WANT
  if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "want: [$3]" "got:  [$2]"; fi
}

command -v strace >/dev/null 2>&1 || { echo "node-port-processes tests: strace is required" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "node-port-processes tests: node is required but not on PATH" >&2; exit 2; }
command -v jq >/dev/null 2>&1 || { echo "node-port-processes tests: jq is required" >&2; exit 2; }
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
strace -f -qq -o "$TMP/strace-probe" true 2>/dev/null || { echo "node-port-processes tests: strace cannot trace here" >&2; exit 1; }
W="$TMP/w" TPL="$TMP/tpl"
export HOME="$W/home"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1 DAGENTS_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DAGENTS_IMPL DAGENTS_JQ DAGENTS_FLOCK DAGENTS_NODE_VERSION_FOR_TEST DAGENTS_CORE_DIR_FOR_TEST DAGENTS_NEXT_STEP_HANDOFF \
  DAGENTS_PAUSE_AT DAGENTS_PAUSE_DIR DAGENTS_FAIL_AT DAGENTS_BIND_WAIT DR_LOCK_TENTHS \
  DR_SUPERPOWERS_BUDGET DR_SUPERPOWERS_JQ CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_PROJECT_DIR AR_NO_BUDGET_LINE
unset CLAUDE_CODE_SESSION_ID
unset AR_SESSION AR_VERSION_CHECKED AR_RUN_FILE AR_RUN_FILE_SESSION AR_RESOLVE AR_LOCK_PRIMARY
NOW=1700000000
export DAGENTS_NOW=$NOW DAGENTS_BUDGET=300000

# The Node-start probe: a node on PATH that records each start.
REAL_NODE=$(command -v node)
mkdir -p "$TMP/probe"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "${2:-}" >> %q\nexec %q "$@"\n' "$TMP/node-starts" "$REAL_NODE" > "$TMP/probe/node"
chmod +x "$TMP/probe/node"
PROBE_PATH="$TMP/probe:$PATH"
# The subcommands the auto-run wrapper leaves to the shell.
SHELL_ONLY=' cd-prefix log due preflight '
FORBIDDEN='jq|tr|awk|gawk|mawk|nawk|sed|gsed|grep|egrep|fgrep|dirname|basename|date|mktemp|stat'

# section START END — the lines of the diff suite from the one that starts
# with START up to the one before the line that starts with END.
section() {
  local line on=0 out=""
  while IFS= read -r line; do
    case $line in "$2"*) [ "$on" = 0 ] || break ;; esac
    case $line in "$1"*) on=1 ;; esac
    [ "$on" = 0 ] || out+="$line"$'\n'
  done < "$DIFF"
  printf '%s' "$out"
}
FIXTURE=$(section '# --- the fixture' '# Run ids and binding nonces')
TABLE=$(section "done <<'TABLE'" 'TABLE')
TABLE=${TABLE#*$'\n'}
case $FIXTURE in *'restore() {'*) ;; *) echo "node-port-processes tests: no fixture section in $DIFF" >&2; exit 1 ;; esac
[ -n "$TABLE" ] || { echo "node-port-processes tests: no table in $DIFF" >&2; exit 1; }
eval "$FIXTURE"

# traced OUT DIR CMD ARG… — one call on node under strace -f and the probe,
# as SESSION_ENV says; the trace in OUT, the probe's starts in $TMP/node-starts.
SESSION_ENV=()
traced() {
  local out=$1 dir=$2 cmd=$3
  shift 3
  : > "$TMP/node-starts"
  (cd "$dir" && env ${SESSION_ENV[@]+"${SESSION_ENV[@]}"} PATH="$PROBE_PATH" DAGENTS_IMPL=node \
    strace -f -qq -o "$out" -e trace=execve,clone,clone3,fork,vfork bash "$SCRIPTS/$cmd" "$@" \
    > "$TMP/out" 2> "$TMP/err" < /dev/null)
}
# forbidden TRACE — the forbidden programs the trace execs (or tries on PATH).
forbidden() {
  local line prog seen=" "
  while IFS= read -r line; do
    case $line in *'execve("'*) ;; *) continue ;; esac
    prog=${line#*execve(\"}
    prog=${prog%%\"*}
    prog=${prog##*/}
    [[ $prog =~ ^($FORBIDDEN)$ ]] || continue
    case $seen in *" $prog "*) ;; *) seen+="$prog " ;; esac
  done < "$1"
  seen=${seen# }
  printf '%s' "${seen% }"
}
# forks TRACE — the processes the trace's calls started: clones without
# CLONE_THREAD, forks and vforks (a call strace splits is counted once).
forks() {
  local line n=0
  while IFS= read -r line; do
    case $line in *' clone('* | *' clone3('* | *' fork('* | *' vfork('*) ;; *) continue ;; esac
    case $line in *CLONE_THREAD* | *'= -1 '*) continue ;; esac
    n=$((n + 1))
  done < "$1"
  printf '%s' "$n"
}

# --- forbidden ---
row=0 skipped=0
while IFS='|' read -r cmd cwd sess args; do
  [ -n "$cmd" ] || continue
  row=$((row + 1))
  eval "set -- $args"
  if [ "$cmd" = auto-run ]; then
    case $SHELL_ONLY in *" ${1:-} "*) skipped=$((skipped + 1)); continue ;; esac
  fi
  pre=() SESSION_ENV=()
  case $sess in
    opt) pre=(--session s-a) ;;
    opt:*) pre=(--session "${sess#opt:}") ;;
    env) SESSION_ENV=(CLAUDE_CODE_SESSION_ID=s-a) ;;
  esac
  case $cwd in repo) dir=$REPO ;; other) dir=$OTHER ;; wt) dir=$WT ;; esac
  name="forbidden: $cmd from $cwd, session $sess: $args"
  restore
  traced "$TMP/trace" "$dir" "$cmd" ${pre[@]+"${pre[@]}"} "$@"
  found=$(forbidden "$TMP/trace")
  starts=$(grep -c . "$TMP/node-starts")
  if [ -z "$found" ] && [ "$starts" = 1 ]; then
    ok "$name"
  else
    bad "$name" "node starts: $starts (want 1)" "forbidden programs started: ${found:-none}"
  fi
done <<< "$TABLE"
printf '# forbidden: %d rows traced, %d left to the shell\n' "$((row - skipped))" "$skipped"

# --- counts: the spec's fixture, in its own repository ---
SREPO="$TMP/spec/repo"
SPLAN=docs/dagents/plans/2026-11-27-gadget.md
SSPEC=docs/dagents/specs/2026-11-27-gadget-design.md
git init -q -b main "$SREPO"
printf '.dagents/\n' > "$SREPO/.gitignore"
mkdir -p "$SREPO/docs/dagents/specs" "$SREPO/docs/dagents/plans" "$SREPO/.dagents/sdd/2026-11-27-gadget"
printf '# Gadget\n' > "$SREPO/$SSPEC"
printf '# Gadget\n\n**Spec:** `%s`\n**Execution:** inline — `claude --model opus --effort high` — small\n\n### Task 1: One\n\nBody.\n\n### Task 2: Two\n\nBody.\n\n### Task 3: Three\n\nBody.\n' "$SSPEC" > "$SREPO/$SPLAN"
printf '# SDD ledger — plan: %s\nTask 1: complete (commits a..b, unreviewed) — done: x\nTask 2: implementer inline (assigned; base abc)\n' "$SPLAN" \
  > "$SREPO/.dagents/sdd/2026-11-27-gadget/progress.md"
printf '# R\n\n**Source:** roadmap\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | Epic | %s | - | open | - |\n' "$SSPEC" > "$SREPO/docs/r.md"
fixture "spec commit" git -C "$SREPO" add -A
fixture "spec commit" git -C "$SREPO" commit -qm init
beat s-c
s_ar() { (cd "$SREPO" && DAGENTS_IMPL=sh bash "$SCRIPTS/auto-run" --session s-c "$@" < /dev/null); }
fixture "s-c start" s_ar start --spec "$SSPEC" --isolation in-place
fixture "s-c attach" s_ar attach --plan "$SPLAN"
fixture "s-c branch" git -C "$SREPO" switch -q -c auto/g
fixture "s-c setup-branch" s_ar setup-branch auto/g
fixture "s-c execute" s_ar phase execute
SESSION_ENV=(CLAUDE_CODE_SESSION_ID=s-c)
# count NAME LIMIT FIRST-LINE CMD ARG… — one traced call: exit 0, a first line
# starting FIRST-LINE, one node start, at most LIMIT processes.
count() {
  local name=$1 limit=$2 first=$3 rc n starts line
  shift 3
  traced "$TMP/trace" "$SREPO" "$@"
  rc=$?
  n=$(forks "$TMP/trace")
  starts=$(grep -c . "$TMP/node-starts")
  IFS= read -r line < "$TMP/out" || :
  if [ "$rc" = 0 ] && [ "$starts" = 1 ] && [ "$n" -le "$limit" ] && [[ $line == "$first"* ]]; then
    ok "counts: $name starts $n processes (at most $limit)"
  else
    bad "counts: $name starts at most $limit processes" "exit $rc, node starts $starts, processes $n, first line [$line]" \
      "stderr: $(head -c 300 "$TMP/err")"
  fi
}
count "auto-run status" 4 'auto run: ' auto-run status
count "next-step PLAN" 12 '## Next session' next-step "$SPLAN"
SESSION_ENV=()

# --- counts: pending with no run bound, before and after two other sessions'
# runs stop: no more processes with them than without, nor than status ---
NREPO="$TMP/norun/repo"
git init -q -b main "$NREPO"
printf '.dagents/\n' > "$NREPO/.gitignore"
fixture "norun commit" git -C "$NREPO" add -A
fixture "norun commit" git -C "$NREPO" commit -qm init
# no_run_pending — pending from s-n, bound to no run, in NREPO: true on exit 3
# with the no-run line and one node start; NR_FORKS is its process count.
no_run_pending() {
  local rc starts line
  SESSION_ENV=(CLAUDE_CODE_SESSION_ID=s-n)
  traced "$TMP/trace" "$NREPO" auto-run pending
  rc=$?
  SESSION_ENV=()
  NR_FORKS=$(forks "$TMP/trace")
  starts=$(grep -c . "$TMP/node-starts")
  IFS= read -r line < "$TMP/err" || :
  NR_SAID="exit $rc, node starts $starts, stderr [$line]"
  [ "$rc" = 3 ] && [ "$starts" = 1 ] && [ "$line" = "auto-run: no auto run is bound to this session" ]
}
no_run_pending
nr_none=$? forks_none=$NR_FORKS said_none=$NR_SAID
mkdir -p "$NREPO/.dagents/sdd/auto-run"
for s in s-o1 s-o2; do
  jq -n --arg s "$s" '{runId: ("r-" + $s), active: false, session: $s, stopped: "set aside", stoppedAt: "2023-01-01T00:00:00Z",
    phase: "execute", isolation: "in-place", startedAt: "2023-01-01T00:00:00Z", spec: "docs/s.md", base: "main"}' \
    > "$NREPO/.dagents/sdd/auto-run/r-$s.json"
done
no_run_pending
nr_two=$? forks_two=$NR_FORKS said_two=$NR_SAID
if [ "$nr_none" = 0 ] && [ "$nr_two" = 0 ] && [ "$forks_two" -le "$forks_none" ] && [ "$forks_two" -le 4 ]; then
  ok "counts: no-run pending starts $forks_two processes with two stopped runs, $forks_none with none (at most 4)"
else
  bad "counts: no-run pending starts no more processes with stopped runs, nor than status (4)" \
    "with none: $said_none, processes $forks_none" "with two: $said_two, processes $forks_two"
fi

# --- formats: one scripted run on the real clock, per implementation ---
RUNID_RE='^([0-9]{10})-([1-9][0-9]*)-(0|[1-9][0-9]{0,4})$'
ISO_RE='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'
# runid_ok VALUE — <epoch>-<pid>-<0..32767>, the epoch inside the run.
runid_ok() { [[ $1 =~ $RUNID_RE ]] && [ "${BASH_REMATCH[3]}" -le 32767 ] && epoch_ok "${BASH_REMATCH[1]}"; }
epoch_ok() { [[ $1 =~ ^[0-9]{10}$ ]] && [ "$1" -ge "$T0" ] && [ "$1" -le "$T1" ]; }
iso_ok() { [[ $1 =~ $ISO_RE ]] && epoch_ok "$(date -u -d "$1" +%s 2>/dev/null)"; }
# all_ok TEST VALUE… — every value passes TEST, and there is at least one.
all_ok() {
  local t=$1 v
  shift
  [ $# -gt 0 ] || return 1
  for v in "$@"; do "$t" "$v" || return 1; done
}
lines() { # lines VAR FILE — VAR holds FILE's lines (an array)
  local _l
  eval "$1=()"
  while IFS= read -r _l; do eval "$1+=(\"\$_l\")"; done < "$2"
}

for impl in sh node; do
  F="$TMP/f-$impl/repo" S=s-f-$impl
  git init -q -b main "$F"
  printf '.dagents/\n' > "$F/.gitignore"
  mkdir -p "$F/docs/dagents/specs" "$F/docs/dagents/plans"
  printf '# Gadget\n' > "$F/$SSPEC"
  cp "$SREPO/$SPLAN" "$F/$SPLAN"
  fixture "$impl commit" git -C "$F" add -A
  fixture "$impl commit" git -C "$F" commit -qm init
  steps=0
  T0=$(date +%s)
  mkdir -p "$HOME/.claude/dagents/sessions/cockpit"
  date +%s > "$HOME/.claude/dagents/sessions/cockpit/$S"
  step() { # step [NAME=VALUE…] CMD ARG… — one call on this implementation with the real clock
    local vars=()
    while [[ $1 == *=* ]]; do vars+=("$1"); shift; done
    local cmd=$1
    shift
    (cd "$F" && env -u DAGENTS_NOW ${vars[@]+"${vars[@]}"} DAGENTS_IMPL=$impl bash "$SCRIPTS/$cmd" "$@" \
      > "$TMP/out" 2> "$TMP/err" < /dev/null) && steps=$((steps + 1)) \
      || bad "formats ($impl): $cmd $*" "exit $?" "$(head -c 300 "$TMP/err")"
  }
  step auto-run --session "$S" start --spec "$SSPEC" --isolation in-place
  fixture "$impl branch" git -C "$F" switch -q -c auto/f
  step auto-run --session "$S" attach --plan "$SPLAN"
  step auto-run --session "$S" setup-branch auto/f
  step auto-run --session "$S" phase execute
  step auto-run --session "$S" task-complete
  step auto-run --session "$S" stop --reason done
  mkdir -p "$F/.dagents/sdd/2026-11-27-gadget"
  printf '# SDD ledger — plan: %s\nTask 1: complete (commits a..b, unreviewed) — done: x\n' "$SPLAN" > "$F/.dagents/sdd/2026-11-27-gadget/progress.md"
  step CLAUDE_CODE_SESSION_ID="$S" next-step "$SPLAN"
  T1=$(date +%s)
  check "formats ($impl): every scripted call exits 0" "$steps" 7

  runs=("$F/.dagents/sdd/auto-run/"*.json)
  run=${runs[0]##*/}
  run=${run%.json}
  check "formats ($impl): one run file" "${#runs[@]}" 1
  if runid_ok "$run" && [ "$(jq -r .runId < "${runs[0]}")" = "$run" ]; then ok "formats ($impl): run id $run"
  else bad "formats ($impl): run id" "file ${runs[0]##*/}, runId $(jq -r .runId < "${runs[0]}")"; fi
  jq -r 'paths(type == "string") as $p | select($p[-1] | tostring | endswith("At")) | getpath($p)' < "${runs[0]}" > "$TMP/ats"
  lines ats "$TMP/ats"
  if [ "${#ats[@]}" -ge 2 ] && all_ok iso_ok "${ats[@]}"; then ok "formats ($impl): run file timestamps (${#ats[@]})"
  else bad "formats ($impl): run file timestamps" "${ats[*]:-none}"; fi

  if [ ! -e "$HOME/.claude/dagents/sessions/run/$S.json" ] && [ ! -e "$F/.dagents/sdd/auto-run-log.tsv" ]; then
    ok "formats ($impl): no binding file and no run log"
  else
    bad "formats ($impl): no binding file and no run log" "$(ls "$HOME/.claude/dagents/sessions/run" "$F/.dagents/sdd" 2>&1)"
  fi

  ho="$F/.dagents/handoff/2026-11-27-gadget.md"
  IFS= read -r first < "$ho" || :
  at=$(sed -n 's/^<!-- next-step: .* at=\([0-9]*\) -->$/\1/p' "$ho")
  if [[ $first =~ ^\#\ Handoff\ —\ [0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && epoch_ok "$at"; then ok "formats ($impl): handoff date and time"
  else bad "formats ($impl): handoff date and time" "first line [$first]" "at [$at]"; fi

  # The key an adhoc handoff with no session id and no --key draws.
  step next-step --target --adhoc --phase build --next 'Fix the thing'
  IFS= read -r target < "$TMP/out" || :
  if [[ $target == "$F/.dagents/handoff/adhoc-"* ]] && [[ ${target##*/} =~ ^adhoc-[0-9a-f]{8}\.md$ ]]; then ok "formats ($impl): adhoc key ${target##*/}"
  else bad "formats ($impl): adhoc key" "[$target]"; fi
done

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
