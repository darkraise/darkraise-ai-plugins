#!/usr/bin/env bash
# The Node port of auto-run's task, phase and budget subcommands: each call
# runs once through the shell and once through node from the same files, and
# both print the same (the budget line included), exit the same and leave the
# same run state, bindings, ledgers, usage markers, budget log and run log,
# once run ids are masked.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
AR="$HERE/../../plugins/dforge/scripts/auto-run"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
same() { # same <name> <file> <want file> — byte for byte
  if cmp -s "$2" "$3"; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n' "$1"; diff "$3" "$2" | head -n 20 | sed 's/^/       /'; fail=$((fail + 1)); fi
}

command -v node >/dev/null 2>&1 || { echo "node-port-auto-run-budget tests: node is required but not on PATH" >&2; exit 2; }
TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
path_entry() { if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
. "$HERE/fixtures/cockpit-ack.sh"
cockpit_ack_start "$HOME"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1 DFORGE_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DFORGE_BUDGET DFORGE_JQ DFORGE_FLOCK DFORGE_IMPL DFORGE_NODE_VERSION_FOR_TEST DFORGE_CORE_DIR_FOR_TEST \
  DFORGE_PAUSE_AT DFORGE_PAUSE_DIR DFORGE_FAIL_AT DFORGE_BIND_WAIT DFORGE_PREFLIGHT_FREE \
  DR_SUPERPOWERS_BUDGET DR_SUPERPOWERS_JQ CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_PROJECT_DIR
unset CLAUDE_CODE_SESSION_ID
unset AR_SESSION AR_VERSION_CHECKED AR_RUN_FILE AR_RUN_FILE_SESSION AR_RESOLVE AR_LOCK_PRIMARY
NOW=1700000000
export DFORGE_NOW=$NOW AR_NO_BUDGET_LINE=1

# The Node-start probe: a node on PATH that records each start, then runs node.
REAL_NODE=$(command -v node)
mkdir -p "$TMP/probe"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "$$" >> %q\nexec %q "$@"\n' "$TMP/node-starts" "$REAL_NODE" > "$TMP/probe/node"
chmod +x "$TMP/probe/node"
PROBE_PATH="$(path_entry "$TMP/probe"):$PATH"

beat() { # beat <session>: the heartbeat a live cockpit writes, on the pinned clock
  local f
  f="$HOME/.claude/dforge/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "$NOW" > "$f"
}
repo() { git init -q -b main "$1" && git -C "$1" commit -q --allow-empty -m init; }
SPEC=docs/dforge/specs/2026-10-13-widget-design.md
sh_ar() { # sh_ar DIR ARG… — a fixture step through the shell
  (cd "$1" && DFORGE_IMPL=sh bash "$AR" "${@:2}" >/dev/null 2>&1)
}

# Run ids and binding nonces are <epoch>-<pid>-<random>; the start row of the
# run log names the implementation that started the run.
mask() { sed -E -e 's/[0-9]{10}-[0-9]+-[0-9]+/RUNID/g' -e 's/ impl=(node|sh) / impl=IMPL /g'; }

# side IMPL DIR ARG… — one call under the probe: its masked stdout, stderr and
# exit in $TMP/{out,err,rc}.IMPL, its node starts in starts_IMPL.
side() {
  local impl=$1 dir=$2
  shift 2
  : > "$TMP/node-starts"
  (cd "$dir" && PATH="$PROBE_PATH" DFORGE_IMPL=$impl AR_NO_BUDGET_LINE=${NOLINE-1} bash "$AR" "$@" > "$TMP/raw.out" 2> "$TMP/raw.err")
  printf '%s' "$?" > "$TMP/rc.$impl"
  mask < "$TMP/raw.out" > "$TMP/out.$impl"
  mask < "$TMP/raw.err" > "$TMP/err.$impl"
  printf -v "starts_$impl" '%s' "$(grep -c . "$TMP/node-starts")"
}

WATCH=()
# settle_seen — wait until the cockpit stand-in has echoed every binding.
settle_seen() {
  local f i
  for ((i = 0; i < 100; i++)); do
    for f in "$HOME/.claude/dforge/sessions/run/"*.json; do
      [ -f "$f" ] || continue
      cmp -s "$f" "${f%.json}.seen" || { sleep 0.05; continue 2; }
    done
    return 0
  done
}
# tree_dump — every file under the watched directories, masked, path then body.
tree_dump() {
  local d f
  settle_seen
  # Ordered after masking: run files whose ids share the pinned epoch sort by
  # their pids, which Windows hands out in no order.
  for d in "${WATCH[@]}"; do
    [ -d "$d" ] || continue
    while IFS= read -r -d '' f; do
      printf '== %s\n' "$f"
      cat "$f"
      printf '\0'
    done < <(find "$d" -type f -print0)
  done | mask | LC_ALL=C sort -z | tr -d '\0'
}
# differ_files NAME DIR ARG… — the shell and node, each from the same files,
# give the same stdout, stderr, exit and files; node starts once. Node's
# files are kept for the next case.
differ_files() {
  local i d
  settle_seen
  i=0
  for d in "${WATCH[@]}"; do
    rm -rf "$TMP/snap.$i"
    [ ! -d "$d" ] || cp -Rp "$d" "$TMP/snap.$i"
    i=$((i + 1))
  done
  side sh "${@:2}"
  tree_dump > "$TMP/files.sh"
  i=0
  for d in "${WATCH[@]}"; do
    # A late cockpit echo can land while the tree is removed; remove it again.
    rm -rf "$d" 2>/dev/null || rm -rf "$d"
    [ ! -d "$TMP/snap.$i" ] || cp -Rp "$TMP/snap.$i" "$d"
    i=$((i + 1))
  done
  side node "${@:2}"
  tree_dump > "$TMP/files.node"
  # The one usage line the port changes (the plan inventory's Changed strings).
  sed "s/1 failed (no handoff file, or jq or mktemp failed);/1 failed (no handoff file, or node failed);/" "$TMP/err.sh" > "$TMP/err.map" \
    && mv "$TMP/err.map" "$TMP/err.sh"
  same "$1: stdout" "$TMP/out.node" "$TMP/out.sh"
  same "$1: stderr" "$TMP/err.node" "$TMP/err.sh"
  same "$1: exit" "$TMP/rc.node" "$TMP/rc.sh"
  same "$1: files" "$TMP/files.node" "$TMP/files.sh"
  check "$1: one node start" "$starts_node" 1
}

export DFORGE_BUDGET=300000
# setf REPO SESSION FILTER — a fixture edit of a run's state.
setf() {
  local f
  f=$(run_state_file "$1" "$2")
  jq "$3" < "$f" > "$TMP/state.json" && cp "$TMP/state.json" "$f"
}
# A transcript and its session record, read by the budget line, due and
# after-compact; Claude Code's own setting caps the window at 800000.
mkdir -p "$HOME/.claude/dforge/sessions/by-id" "$HOME/.claude/projects/p"
printf '{"autoCompactWindow": 800000}\n' > "$HOME/.claude/settings.json"
transcript() { # transcript <session> <model> <tokens>
  local tp="$HOME/.claude/projects/p/$1.jsonl"
  printf '{"type":"assistant","isSidechain":false,"message":{"model":"%s","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":%s}}}\n' "$2" "$3" > "$tp"
  jq -n --arg s "$1" --arg tp "$tp" '{session_id: $s, transcript_path: $tp}' > "$HOME/.claude/dforge/sessions/by-id/$1.json"
}
PLAN=docs/dforge/plans/2026-10-14-widget.md
plan_files() { # plan_files REPO — the spec, a plan naming it, and its ledger
  mkdir -p "$1/docs/dforge/specs" "$1/docs/dforge/plans" "$1/.dforge/sdd/2026-10-14-widget"
  printf '# Widget\n' > "$1/$SPEC"
  printf '# Widget Plan\n\n**Spec:** `%s`\n**Execution:** inline — `claude --model opus --effort high` — small\n\n### Task 1: One\n\nBody.\n\n### Task 2: Two\n\nBody.\n\n### Task 3: Three\n\nBody.\n' "$SPEC" > "$1/$PLAN"
  printf '# SDD ledger — plan: %s\n' "$PLAN" > "$1/.dforge/sdd/2026-10-14-widget/progress.md"
}

A="$TMP/a" B="$TMP/b" C="$TMP/c" NOREPO="$TMP/norepo"
for r in "$A" "$B" "$C"; do repo "$r"; WATCH+=("$r/.dforge" "$r/docs"); done
mkdir -p "$NOREPO"
WATCH+=("$HOME/.claude/dforge")
for s in s-a s-b s-c; do beat "$s"; transcript "$s" claude-opus-5-5 100000; done
plan_files "$A"
plan_files "$B"

# --- phase, and the budget line after it ---
sh_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place
differ_files "phase spec" "$A" --session s-a phase spec
NOLINE='' differ_files "phase plan, the budget line last" "$A" --session s-a phase plan
check "phase plan, the budget line last: printed" "$(cut -c1-27 "$TMP/out.node")" "budget (auto): 100k of 300k"
differ_files "phase execute, no branch recorded" "$A" --session s-a phase execute
check "phase execute, no branch recorded: refused" "$(cat "$TMP/rc.node")" 4
differ_files "phase execute, from another checkout" "$B" --session s-a phase execute
check "phase execute, from another checkout: exit 7" "$(cat "$TMP/rc.node")" 7
differ_files "phase, no run bound" "$A" --session s-none phase spec
for args in "phase" "phase bogus" "phase plan x"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$A" --session s-a $args
done

# --- rulings and decisions ---
NOLINE='' differ_files "ruling add, the budget line last" "$A" --session s-a ruling add 'a first ruling'
differ_files "ruling add, a second line" "$A" --session s-a ruling add $'two\nlines'
transcript s-a claude-opus-5-5 310000
NOLINE='' differ_files "ruling add, a compact verdict keeps exit 0" "$A" --session s-a ruling add 'third'
check "ruling add, a compact verdict keeps exit 0: exit" "$(cat "$TMP/rc.node")" 0
check "ruling add, a compact verdict keeps exit 0: pending" "$(_rs_field "$(run_state_file "$A" s-a)" pending)" compact
transcript s-a claude-opus-5-5 100000
setf "$A" s-a '.pending = null'
for args in "ruling add" "ruling add a b"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$A" --session s-a $args
done
differ_files "usage: ruling add ''" "$A" --session s-a ruling add ''
differ_files "decision add, every field" "$A" --session s-a decision add --id d1 --question 'Which one?' --options 'a|b' --opus-reason 'r' --task 3
differ_files "decision add, the same id replaced" "$A" --session s-a decision add --id d1 --question 'Which, then?'
differ_files "decision add, a second id" "$A" --session s-a decision add --task 2 --id d2 --question 'And this?'
differ_files "decision clear --id" "$A" --session s-a decision clear --id d1
differ_files "decision clear --id ''" "$A" --session s-a decision clear --id ''
differ_files "decision add, again" "$A" --session s-a decision add --id d3 --question 'More?'
differ_files "decision clear" "$A" --session s-a decision clear
differ_files "decision add, no run bound" "$A" --session s-none decision add --id d1 --question q
for args in "decision add --id d1" "decision add --question q" "decision add --id" "decision add --bogus x --id d --question q" \
  "decision clear --id" "decision clear x" "decision clear --id a b"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$A" --session s-a $args
done

# --- review-skip, total, resumed, carried ---
differ_files "review-skip" "$A" --session s-a review-skip agy
differ_files "review-skip, a second quota failure" "$A" --session s-a review-skip agy
differ_files "review-skip --until" "$A" --session s-a review-skip codex --until 1700009999
for args in "review-skip" "review-skip agy --until" "review-skip agy --until x" "review-skip agy --until 1 x"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$A" --session s-a $args
done
differ_files "usage: review-skip ''" "$A" --session s-a review-skip ''
differ_files "total holds" "$A" --session s-a total holds
differ_files "total stalls" "$A" --session s-a total stalls
differ_files "total, unbound" "$A" --session s-none total reconcilePrompts
differ_files "total, outside a repository" "$NOREPO" --session s-none total holds
for args in "total" "total bogus" "total holds x"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$A" --session s-a $args
done
setf "$A" s-a '.pending = "resume" | .failures = 1'
differ_files "resumed" "$A" --session s-a resumed
differ_files "resumed, nothing pending" "$A" --session s-a resumed
differ_files "carried, none" "$A" --session s-a carried
for args in "resumed x" "carried x" "stalled x" "switch x" "task-complete x"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$A" --session s-a $args
done

# --- failure, api-error, stalled: the caps ---
differ_files "failure" "$A" --session s-a failure
differ_files "failure, the cap stops the run" "$A" --session s-a failure --reason 'the cockpit gave up'
check "failure, the cap stops the run: exit 5" "$(cat "$TMP/rc.node")" 5
differ_files "failure, no run bound" "$A" --session s-a failure
for args in "failure x" "failure --reason" "failure --reason a b"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$A" --session s-a $args
done
sh_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place --force
differ_files "api-error" "$A" --session s-a api-error
differ_files "api-error --clear" "$A" --session s-a api-error --clear
setf "$A" s-a '.apiErrors = 8'
differ_files "api-error, the ninth" "$A" --session s-a api-error
differ_files "api-error, the tenth stops the run" "$A" --session s-a api-error
check "api-error, the tenth stops the run: exit 5" "$(cat "$TMP/rc.node")" 5
for args in "api-error x" "api-error --clear x"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$A" --session s-a $args
done
sh_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place --force
differ_files "stalled" "$A" --session s-a stalled
differ_files "stalled, the second" "$A" --session s-a stalled
differ_files "stalled, the third stops the run" "$A" --session s-a stalled
check "stalled, the third stops the run: exit 5" "$(cat "$TMP/rc.node")" 5
differ_files "total, a stopped run" "$A" --session s-a total holds

# --- switch, then execute on the run's branch ---
sh_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place --force
differ_files "switch, no plan attached" "$A" --session s-a switch
check "switch, no plan attached: refused" "$(cat "$TMP/rc.node")" 4
sh_ar "$A" --session s-a attach --plan "$PLAN"
differ_files "switch, no handoff" "$A" --session s-a switch
(cd "$A" && CLAUDE_CODE_SESSION_ID=s-a DFORGE_IMPL=sh timeout 120 bash "$HERE/../../plugins/dforge/scripts/next-step" "$PLAN" >/dev/null 2>&1)
differ_files "switch" "$A" --session s-a switch
check "switch: pending switch" "$(_rs_field "$(run_state_file "$A" s-a)" pending)" switch
differ_files "switch, from another checkout" "$B" --session s-a switch
check "switch, from another checkout: exit 7" "$(cat "$TMP/rc.node")" 7
setf "$A" s-a '.pending = null | .phase = "plan"'
printf 'scratch\n' > "$A/scratch.txt"
git -C "$A" switch -q -c auto/w
sh_ar "$A" --session s-a setup-branch auto/w
differ_files "carried" "$A" --session s-a carried
NOLINE='' differ_files "phase execute, the budget line last" "$A" --session s-a phase execute
differ_files "compacted, in execute" "$A" --session s-a compacted
differ_files "compacted --seconds" "$A" --session s-a compacted --seconds 30
differ_files "compacted, the third without a task stops the run" "$A" --session s-a compacted --seconds 007
check "compacted, the third without a task stops the run: exit 5" "$(cat "$TMP/rc.node")" 5
for args in "compacted x" "compacted --seconds" "compacted --seconds x" "compacted --seconds 1 x"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$A" --session s-a $args
done
setf "$A" s-a '.active = true | .stopped = null | .stoppedAt = null | .stoppedKind = null'
setf "$A" s-a '.compactionsSinceTask = 2 | .resumes = 2 | .stalls = 1 | .apiErrors = 3 | .setupDue = true'
printf 'Task 1: complete (commits abc1234..def5678, unreviewed) — done: one\nTask 2: complete (deferred by the auto run) — x\nTask 3: implementer inline (assigned; base def5678)\n' \
  >> "$A/.dforge/sdd/2026-10-14-widget/progress.md"
NOLINE='' differ_files "task-complete, the budget line last" "$A" --session s-a task-complete
check "task-complete: the counts start again" "$(_rs_field "$(run_state_file "$A" s-a)" compactionsSinceTask)" 0
check "task-complete: close markers for tasks 1 and 2" "$(cut -f2 "$A/.dforge/sdd/usage-markers.tsv" | grep -c '^close')" 2
differ_files "task-complete, the closes already swept" "$A" --session s-a task-complete
differ_files "task-complete, from another checkout" "$B" --session s-a task-complete
NOLINE='' differ_files "phase final" "$A" --session s-a phase final
differ_files "phase finish" "$A" --session s-a phase finish
git -C "$A" add scratch.txt
git -C "$A" commit -q -m scratch
differ_files "phase final, a carried path committed" "$A" --session s-a phase final
check "phase final, a carried path committed: refused" "$(cat "$TMP/rc.node")" 4
differ_files "phase finish, a carried path committed" "$A" --session s-a phase finish
setf "$A" s-a '.phase = "execute"'
differ_files "task-complete, a carried path committed" "$A" --session s-a task-complete
check "task-complete, a carried path committed: exit 5" "$(cat "$TMP/rc.node")" 5
sh_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place --force
setf "$A" s-a '.phase = "execute" | .base = "auto/w" | .branchBase = "nosuch"'
differ_files "task-complete on the run's base" "$A" --session s-a task-complete
check "task-complete on the run's base: exit 5" "$(cat "$TMP/rc.node")" 5
sh_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place --force
setf "$A" s-a '.phase = "final" | .branch = "other" | .carried = ["x"] | .branchBase = "nosuch"'
differ_files "task-complete off the run's branch" "$A" --session s-a task-complete
setf "$A" s-a '.active = true | .stopped = null | .stoppedAt = null | .stoppedKind = null'
setf "$A" s-a '.phase = "spec"'
differ_files "task-complete, git cannot check the carried paths" "$A" --session s-a task-complete
setf "$A" s-a '.active = true | .stopped = null | .stoppedAt = null | .stoppedKind = null'
differ_files "phase final, git cannot check the carried paths" "$A" --session s-a phase final

# --- a worktree run: the primary is refused, a linked worktree is the workspace ---
sh_ar "$C" --session s-c start --spec "$SPEC"
differ_files "phase execute, the primary checkout" "$C" --session s-c phase execute
git -C "$C" worktree add -q -b feat "$TMP/c-feat"
WATCH+=("$TMP/c-feat/.dforge")
differ_files "phase execute, a linked worktree" "$TMP/c-feat" --session s-c phase execute
check "phase execute, a linked worktree: the workspace" "$(_rs_field "$(run_state_file "$C" s-c)" workspace)" "$(git -C "$TMP/c-feat" rev-parse --show-toplevel)"
differ_files "task-complete, the primary checkout" "$C" --session s-c task-complete

# --- compactions outside execute count against progress ---
sh_ar "$B" --session s-b start --spec "$SPEC" --isolation in-place
sh_ar "$B" --session s-b attach --plan "$PLAN"
sh_ar "$B" --session s-b phase plan
differ_files "compacted, in plan" "$B" --session s-b compacted
differ_files "compacted, in plan without progress" "$B" --session s-b compacted
printf 'Task 1: implementer inline (assigned; base abc1234)\n' >> "$B/.dforge/sdd/2026-10-14-widget/progress.md"
differ_files "compacted, in plan after a ledger line" "$B" --session s-b compacted
differ_files "compacted, in plan, the second without progress" "$B" --session s-b compacted
differ_files "compacted, in plan, the third stops the run" "$B" --session s-b compacted
check "compacted, in plan, the third stops the run: stopped" "$(_rs_field "$(run_state_file "$B" s-b)" stopped)" "3 compactions in plan without progress"
sh_ar "$B" --session s-b start --spec docs/dforge/specs/none.md --isolation in-place --force
sh_ar "$B" --session s-b phase spec
differ_files "compacted, in spec, no plan names the spec" "$B" --session s-b compacted

# --- due ---
sh_ar "$B" --session s-b start --spec "$SPEC" --isolation in-place --force
setf "$B" s-b '.phase = "final"'
differ_files "due, at the limit" "$B" --session s-b due --tokens 300000
check "due, at the limit: exit 6" "$(cat "$TMP/rc.node")" 6
setf "$B" s-b '.pending = null'
differ_files "due, below the limit" "$B" --session s-b due --tokens 299999
setf "$B" s-b '.pending = "after-compact"'
differ_files "due, something pending" "$B" --session s-b due --tokens 900000
setf "$B" s-b '.pending = null | .regime = "high" | .phase = "plan"'
differ_files "due, the capped high limit" "$B" --session s-b due --tokens 0010
setf "$B" s-b '.phase = "execute"'
differ_files "due, the high limit in execute" "$B" --session s-b due --tokens 720000
differ_files "due, from another repository" "$A" --session s-b due --tokens 1
differ_files "due, no run bound" "$B" --session s-none due --tokens 1
for args in "due" "due --tokens" "due --tokens x" "due --tokens 1 x" "due --wave 1"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$B" --session s-b $args
done
setf "$B" s-b '.pending = null | .regime = "normal" | .phase = "final"'
transcript s-b claude-unlisted-0 1000
rm -f "$HOME/.claude/settings.json"
differ_files "due, an unknown window" "$B" --session s-b due --tokens 900000

# --- after-compact ---
differ_files "after-compact, an unknown window" "$B" --session s-b after-compact
setf "$B" s-b '.pending = "after-compact"'
differ_files "after-compact, an unknown window settles the booking" "$B" --session s-b after-compact
printf '{"autoCompactWindow": 800000}\n' > "$HOME/.claude/settings.json"
transcript s-b claude-opus-5-5 100000
setf "$B" s-b '.pending = "clear"'
differ_files "after-compact, a clear in progress" "$B" --session s-b after-compact
check "after-compact, a clear in progress: exit 5" "$(cat "$TMP/rc.node")" 5
setf "$B" s-b '.pending = "handoff"'
differ_files "after-compact, a handoff in progress" "$B" --session s-b after-compact
setf "$B" s-b '.pending = "after-compact" | .phase = "execute"'
differ_files "after-compact, settled" "$B" --session s-b after-compact
setf "$B" s-b '.pending = "after-compact" | .setupDue = true'
transcript s-b claude-opus-5-5 260000
differ_files "after-compact, high, setup due" "$B" --session s-b after-compact
setf "$B" s-b '.pending = "after-compact"'
transcript s-b claude-opus-5-5 700000
differ_files "after-compact, a handoff" "$B" --session s-b after-compact
check "after-compact, a handoff: exit 5" "$(cat "$TMP/rc.node")" 5
setf "$B" s-b '.pending = "resume" | .phase = "final"'
differ_files "after-compact, measured only, the session held" "$B" --session s-b after-compact
setf "$B" s-b '.phase = "execute"'
differ_files "after-compact, measured only, a handoff" "$B" --session s-b after-compact
setf "$B" s-b '.pending = "after-compact"'
mv "$HOME/.claude/dforge/sessions/by-id/s-b.json" "$TMP/s-b.kept"
differ_files "after-compact, no transcript" "$B" --session s-b after-compact
mv "$TMP/s-b.kept" "$HOME/.claude/dforge/sessions/by-id/s-b.json"
differ_files "after-compact, no run bound" "$B" --session s-none after-compact
differ_files "usage: after-compact x" "$B" --session s-b after-compact x

# --- a shell attach during a Node ruling add paused under the run's lock ---
transcript s-b claude-opus-5-5 100000
setf "$B" s-b '.pending = null | .plan = null'
PAUSE="$TMP/pause"
mkdir -p "$PAUSE"
RUNB=$(run_state_file "$B" s-b)
: > "$TMP/node-starts"
(cd "$B" && PATH="$PROBE_PATH" DFORGE_IMPL=node DFORGE_PAUSE_AT=ar-update-locked DFORGE_PAUSE_DIR="$PAUSE" \
  bash "$AR" --session s-b ruling add 'a paused ruling' > "$TMP/ruling.out" 2>&1; echo $? > "$TMP/ruling.rc") &
rpid=$!
i=0
while [ "$i" -lt 300 ] && [ ! -e "$PAUSE/ar-update-locked.reached" ]; do sleep 0.05; i=$((i + 1)); done
check "concurrent: the Node ruling add reached the pause" "$([ -e "$PAUSE/ar-update-locked.reached" ] && echo yes)" yes
(cd "$B" && DFORGE_IMPL=sh bash "$AR" --session s-b attach --plan docs/dforge/plans/q.md > "$TMP/attach.out" 2>&1; echo $? > "$TMP/attach.rc") &
apid=$!
sleep 1
check "concurrent: the shell's attach waits for the lock" "$(_rs_field "$RUNB" plan)" ""
: > "$PAUSE/ar-update-locked.go"
wait "$rpid"
wait "$apid"
check "concurrent: ruling add exit" "$(cat "$TMP/ruling.rc")" 0
check "concurrent: attach exit" "$(cat "$TMP/attach.rc")" 0
check "concurrent: the ruling is kept" "$(jq -r '.rulings[-1]' < "$RUNB" | tr -d '\r')" "a paused ruling"
check "concurrent: the plan is kept" "$(_rs_field "$RUNB" plan)" docs/dforge/plans/q.md
check "concurrent: one node start" "$(grep -c . "$TMP/node-starts")" 1

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
