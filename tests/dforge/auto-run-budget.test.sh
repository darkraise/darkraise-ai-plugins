#!/usr/bin/env bash
# An auto run's `hard` formula, its compaction count, which stops no run, and
# the budget line its commands print last.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
AR="$HERE/../../plugins/dforge/scripts/auto-run"
LIB="$HERE/../../plugins/dforge/scripts/lib"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
has() { # has <name> <text> <needle>
  case $2 in *"$3"*) check "$1" yes yes ;; *) check "$1" "$2" "contains: $3" ;; esac
}

TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m "$TMP"); fi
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
STATE_REPO="$REPO"
SPEC=docs/dforge/specs/2026-11-25-widget-design.md
beat() { # beat <session>: the heartbeat a live cockpit writes
  local f
  f="$HOME/.claude/dforge/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "$(date +%s)" > "$f"
}
ar() {
  [ "${1:-}" != --session ] || beat "$2"
  (cd "$REPO" && bash "$AR" "$@")
}
field() { jq -r --arg f "$1" '.[$f] | tostring' "$(run_state_file "$STATE_REPO")"; }
setf() { jq "$1" "$(run_state_file "$STATE_REPO")" > "$(run_state_file "$STATE_REPO").tmp" && mv "$(run_state_file "$STATE_REPO").tmp" "$(run_state_file "$STATE_REPO")"; }
compactions() { # compactions N: N compacted calls; prints their exits
  local i out=""
  for ((i = 0; i < $1; i++)); do ar --session s-p compacted >/dev/null 2>&1; out="$out$?"; done
  printf '%s' "$out"
}

# --- hard ---
hard() { (. "$LIB/context.sh" && . "$LIB/auto-run.sh" && ar_hard "$@"); }
check "hard: the formula (A9)" "$(hard 300000 800000)|$(hard 465000 500000)|$(hard 100000 800000)" "375000|465000|125000"

# --- compacted: counted, and no count of them stops a run ---
ar --session s-p start --spec "$SPEC" >/dev/null 2>&1
ar --session s-p phase plan >/dev/null 2>&1
check "compacted: three in plan without progress are counted and the run goes on (A7)" "$(compactions 3)|$(field compactions)|$(field active)" "000|3|true"
ar --session s-p start --spec "$SPEC" --force >/dev/null 2>&1
setf '.phase = "execute"'
check "compacted: three in execute without a completed task are counted and the run goes on (A7)" "$(compactions 3)|$(field compactions)|$(field active)" "000|3|true"

mkdir -p "$REPO/docs/dforge/plans"
printf '# Widget Plan\n\n**Spec:** `%s`\n\n### Task 1: One\n\nBody.\n' "$SPEC" > "$REPO/docs/dforge/plans/2026-11-26-widget.md"
mkdir -p "$HOME/.claude/dforge/sessions/by-id" "$HOME/.claude/projects/p"
printf '{"autoCompactWindow": 800000}\n' > "$HOME/.claude/settings.json"
transcript() { # transcript <session> <model> <tokens>
  local tp="$HOME/.claude/projects/p/$1.jsonl"
  printf '{"type":"assistant","isSidechain":false,"message":{"model":"%s","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":%s}}}\n' "$2" "$3" > "$tp"
  jq -n --arg s "$1" --arg tp "$tp" '{session_id: $s, transcript_path: $tp}' > "$HOME/.claude/dforge/sessions/by-id/$1.json"
}

# --- line: the commands that change a run print its budget line last ---
transcript s-d claude-opus-5-5 100000
last() { tail -n 1 <<<"$1" | cut -c1-6; }
ar --session s-d start --spec "$SPEC" --force >/dev/null 2>&1
git -C "$REPO" checkout -q -b auto/lines
setf '.isolation = "in-place" | .branch = "auto/lines"'
o1=$(DFORGE_BUDGET=300000 ar --session s-d phase plan); s1=$?
o2=$(DFORGE_BUDGET=300000 ar --session s-d phase execute); s2=$?
o3=$(DFORGE_BUDGET=300000 ar --session s-d phase final); s3=$?
check "line: phase plan, execute and final print the budget line last (A13)" \
  "$s1|$(last "$o1")|$s2|$(last "$o2")|$s3|$(last "$o3")" "0|budget|0|budget|0|budget"
setf '.phase = "execute"'
o1=$(DFORGE_BUDGET=300000 ar --session s-d task-complete); s1=$?
o2=$(DFORGE_BUDGET=300000 ar --session s-d ruling add "x"); s2=$?
check "line: task-complete and ruling add print it last (A13)" "$s1|$(last "$o1")|$s2|$(last "$o2")" "0|budget|0|budget"
git -C "$REPO" checkout -q main
o1=$(DFORGE_BUDGET=300000 ar --session s-d phase execute 2>/dev/null); s1=$?
check "line: a refused command keeps its exit and prints none (A13)" "$s1|$(grep -c '^budget' <<<"$o1")" "4|0"
o1=$(DFORGE_BUDGET=300000 ar --session s-d attach --plan docs/dforge/plans/2026-11-26-widget.md)
o2=$(DFORGE_BUDGET=300000 ar --session s-d phase finish 2>/dev/null)
check "line: attach and phase finish print none (A13)" "$(grep -c '^budget' <<<"$o1$o2")" "0"

# --- The Node checks of the retired node-port-auto-run-budget suite, on their own HOME ---
printf '%s %s\n' "$pass" "$((fail + 1))" > "$TMP/np.counts"
(
  NP="$TMP/np"
  mkdir -p "$NP"
  export HOME="$NP/home"
  cockpit_ack_start "$HOME"
  unset DFORGE_PAUSE_AT DFORGE_PAUSE_DIR DFORGE_FAIL_AT AR_VERSION_CHECKED
  NOW=1700000000
  export DFORGE_NOW=$NOW DFORGE_BUDGET=300000
  AR="$HERE/../../plugins/dforge/scripts/auto-run"
  SPEC=docs/dforge/specs/2026-10-13-widget-design.md
  PLAN=docs/dforge/plans/2026-10-14-widget.md
  np_beat() {
    local f
    f="$HOME/.claude/dforge/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
    mkdir -p "$(dirname "$f")"
    printf '%s\n' "$NOW" > "$f"
  }
  np_repo() { git init -q -b main "$1" && git -C "$1" commit -q --allow-empty -m init; }
  # np_ar DIR ARG… — one call, with no budget line unless NOLINE is set empty:
  # stdout, stderr and exit in $NP/{out,err,rc}.
  np_ar() {
    (cd "$1" && AR_NO_BUDGET_LINE=${NOLINE-1} bash "$AR" "${@:2}" > "$NP/out" 2> "$NP/err")
    printf '%s' "$?" > "$NP/rc"
  }
  setf() { # setf REPO SESSION FILTER — a fixture edit of a run's state
    local f
    f=$(run_state_file "$1" "$2")
    jq "$3" < "$f" > "$NP/state.json" && cp "$NP/state.json" "$f"
  }
  mkdir -p "$HOME/.claude/dforge/sessions/by-id" "$HOME/.claude/projects/p"
  printf '{"autoCompactWindow": 800000}\n' > "$HOME/.claude/settings.json"
  transcript() { # transcript <session> <model> <tokens>
    local tp="$HOME/.claude/projects/p/$1.jsonl"
    printf '{"type":"assistant","isSidechain":false,"message":{"model":"%s","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":%s}}}\n' "$2" "$3" > "$tp"
    jq -n --arg s "$1" --arg tp "$tp" '{session_id: $s, transcript_path: $tp}' > "$HOME/.claude/dforge/sessions/by-id/$1.json"
  }
  plan_files() { # plan_files REPO — the spec, a plan naming it, and its ledger
    mkdir -p "$1/docs/dforge/specs" "$1/docs/dforge/plans" "$1/.dforge/sdd/2026-10-14-widget"
    printf '# Widget\n' > "$1/$SPEC"
    printf '# Widget Plan\n\n**Spec:** `%s`\n**Execution:** inline — `claude --model opus --effort high` — small\n\n### Task 1: One\n\nBody.\n\n### Task 2: Two\n\nBody.\n\n### Task 3: Three\n\nBody.\n' "$SPEC" > "$1/$PLAN"
    printf '# SDD ledger — plan: %s\n' "$PLAN" > "$1/.dforge/sdd/2026-10-14-widget/progress.md"
  }

  A="$NP/a" B="$NP/b" C="$NP/c"
  for r in "$A" "$B" "$C"; do np_repo "$r"; done
  for s in s-a s-b s-c; do np_beat "$s"; transcript "$s" claude-opus-5-5 100000; done
  plan_files "$A"
  plan_files "$B"

  # phase, and the budget line after it
  np_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place
  np_ar "$A" --session s-a phase spec
  NOLINE='' np_ar "$A" --session s-a phase plan
  check "phase plan, the budget line last: printed" "$(cut -c1-27 "$NP/out")" "budget (plan): 100k of 375k"
  np_ar "$A" --session s-a phase execute
  check "phase execute, no branch recorded: refused" "$(cat "$NP/rc")" 4
  np_ar "$B" --session s-a phase execute
  check "phase execute, from another checkout: exit 7" "$(cat "$NP/rc")" 7

  # rulings
  NOLINE='' np_ar "$A" --session s-a ruling add 'a first ruling'
  np_ar "$A" --session s-a ruling add $'two\nlines'
  transcript s-a claude-opus-5-5 380000
  NOLINE='' np_ar "$A" --session s-a ruling add 'third'
  check "ruling add, a handoff verdict keeps exit 0: exit" "$(cat "$NP/rc")|$(grep -c -- ' — handoff — ' "$NP/out")" "0|1"
  transcript s-a claude-opus-5-5 100000

  # failure, api-error, stalled: the caps
  setf "$A" s-a '.pending = "resume" | .failures = 1'
  np_ar "$A" --session s-a resumed
  np_ar "$A" --session s-a failure
  np_ar "$A" --session s-a failure --reason 'the cockpit gave up'
  check "failure, the cap stops the run: exit 5" "$(cat "$NP/rc")" 5
  np_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place --force
  np_ar "$A" --session s-a api-error
  np_ar "$A" --session s-a api-error --clear
  setf "$A" s-a '.apiErrors = 8'
  np_ar "$A" --session s-a api-error
  np_ar "$A" --session s-a api-error
  check "api-error, the tenth stops the run: exit 5" "$(cat "$NP/rc")" 5
  np_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place --force
  np_ar "$A" --session s-a stalled
  np_ar "$A" --session s-a stalled
  np_ar "$A" --session s-a stalled
  check "stalled, the third stops the run: exit 5" "$(cat "$NP/rc")" 5

  # switch, then execute on the run's branch
  np_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place --force
  np_ar "$A" --session s-a switch
  check "switch, no plan attached: refused" "$(cat "$NP/rc")" 4
  np_ar "$A" --session s-a attach --plan "$PLAN"
  (cd "$A" && CLAUDE_CODE_SESSION_ID=s-a timeout 120 bash "$HERE/../../plugins/dforge/scripts/next-step" "$PLAN" >/dev/null 2>&1)
  np_ar "$A" --session s-a switch
  check "switch: pending switch" "$(_rs_field "$(run_state_file "$A" s-a)" pending)" switch
  np_ar "$B" --session s-a switch
  check "switch, from another checkout: exit 7" "$(cat "$NP/rc")" 7
  setf "$A" s-a '.pending = null | .phase = "plan"'
  printf 'scratch\n' > "$A/scratch.txt"
  git -C "$A" switch -q -c auto/w
  np_ar "$A" --session s-a setup-branch auto/w
  NOLINE='' np_ar "$A" --session s-a phase execute
  np_ar "$A" --session s-a compacted
  np_ar "$A" --session s-a compacted --seconds 30
  np_ar "$A" --session s-a compacted --seconds 007
  check "compacted, the third without a task: counted with its seconds, exit 0" \
    "$(cat "$NP/rc")|$(jq -r '"\(.compactions)|\(.totals.compactionSeconds)|\(.active)"' < "$(run_state_file "$A" s-a)" | tr -d '\r')" "0|3|37|true"
  setf "$A" s-a '.resumes = 2 | .stalls = 1 | .apiErrors = 3 | .setupDue = true'
  printf 'Task 1: complete (commits abc1234..def5678, unreviewed) — done: one\nTask 2: complete (deferred by the auto run) — x\nTask 3: implementer inline (assigned; base def5678)\n' \
    >> "$A/.dforge/sdd/2026-10-14-widget/progress.md"
  NOLINE='' np_ar "$A" --session s-a task-complete
  check "task-complete: the counts start again" \
    "$(jq -r '"\(.resumes)|\(.stalls)|\(.apiErrors)|\(.setupDue)"' < "$(run_state_file "$A" s-a)" | tr -d '\r')" "0|0|0|false"
  check "task-complete: close markers for tasks 1 and 2" "$(cut -f2 "$A/.dforge/sdd/usage-markers.tsv" | grep -c '^close')" 2
  NOLINE='' np_ar "$A" --session s-a phase final
  np_ar "$A" --session s-a phase finish
  git -C "$A" add scratch.txt
  git -C "$A" commit -q -m scratch
  np_ar "$A" --session s-a phase final
  check "phase final, a carried path committed: refused" "$(cat "$NP/rc")" 4
  setf "$A" s-a '.phase = "execute"'
  np_ar "$A" --session s-a task-complete
  check "task-complete, a carried path committed: exit 5" "$(cat "$NP/rc")" 5
  np_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place --force
  setf "$A" s-a '.phase = "execute" | .base = "auto/w" | .branchBase = "nosuch"'
  np_ar "$A" --session s-a task-complete
  check "task-complete on the run's base: exit 5" "$(cat "$NP/rc")" 5

  # a worktree run: a linked worktree is the workspace
  np_ar "$C" --session s-c start --spec "$SPEC"
  git -C "$C" worktree add -q -b feat "$NP/c-feat"
  np_ar "$NP/c-feat" --session s-c phase execute
  check "phase execute, a linked worktree: the workspace" "$(_rs_field "$(run_state_file "$C" s-c)" workspace)" \
    "$(git -C "$NP/c-feat" rev-parse --show-toplevel)"

  # compactions outside execute are counted too, and stop no run
  np_ar "$B" --session s-b start --spec "$SPEC" --isolation in-place
  np_ar "$B" --session s-b attach --plan "$PLAN"
  np_ar "$B" --session s-b phase plan
  np_ar "$B" --session s-b compacted
  np_ar "$B" --session s-b compacted
  np_ar "$B" --session s-b compacted
  check "compacted, in plan, the third without progress: counted, exit 0" \
    "$(cat "$NP/rc")|$(_rs_field "$(run_state_file "$B" s-b)" compactions)|$(_rs_field "$(run_state_file "$B" s-b)" active)" "0|3|true"

  # An attach during a ruling add paused under the run's lock.
  transcript s-b claude-opus-5-5 100000
  setf "$B" s-b '.pending = null | .plan = null'
  PAUSE="$NP/pause"
  mkdir -p "$PAUSE"
  RUNB=$(run_state_file "$B" s-b)
  (cd "$B" && AR_NO_BUDGET_LINE=1 DFORGE_PAUSE_AT=ar-update-locked DFORGE_PAUSE_DIR="$PAUSE" \
    bash "$AR" --session s-b ruling add 'a paused ruling' > "$NP/ruling.out" 2>&1; echo $? > "$NP/ruling.rc") &
  rpid=$!
  i=0
  while [ "$i" -lt 300 ] && [ ! -e "$PAUSE/ar-update-locked.reached" ]; do sleep 0.05; i=$((i + 1)); done
  check "concurrent: the Node ruling add reached the pause" "$([ -e "$PAUSE/ar-update-locked.reached" ] && echo yes)" yes
  (cd "$B" && AR_NO_BUDGET_LINE=1 bash "$AR" --session s-b attach --plan docs/dforge/plans/q.md > "$NP/attach.out" 2>&1; echo $? > "$NP/attach.rc") &
  apid=$!
  sleep 1
  : > "$PAUSE/ar-update-locked.go"
  wait "$rpid"
  wait "$apid"
  check "concurrent: ruling add exit" "$(cat "$NP/ruling.rc")" 0
  check "concurrent: attach exit" "$(cat "$NP/attach.rc")" 0
  check "concurrent: the ruling is kept" "$(jq -r '.rulings[-1]' < "$RUNB" | tr -d '\r')" "a paused ruling"
  check "concurrent: the plan is kept" "$(_rs_field "$RUNB" plan)" docs/dforge/plans/q.md
  printf '%s %s\n' "$pass" "$fail" > "$TMP/np.counts"
)
read -r pass fail < "$TMP/np.counts"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
