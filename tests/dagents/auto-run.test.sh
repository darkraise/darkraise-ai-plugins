#!/usr/bin/env bash
# An auto run is one state file in the primary checkout's self-ignoring sdd/
# directory, bound to one session: another session sees no run, a stale run
# gives way, and each command changes only what it names.
set -uo pipefail
# Usage:
#   bash auto-run.test.sh           run every part
#   bash auto-run.test.sh budget    run the named parts only
ALL="start budget resume"
sel=""
for n in "$@"; do
  n=$(tr 'A-Z' 'a-z' <<<"$n")
  case " $ALL " in
    *" $n "*) sel="$sel $n" ;;
    *) printf 'auto-run.test.sh: unknown part %s (parts: %s)\n' "$n" "$ALL" >&2; exit 2 ;;
  esac
done
[ $# -gt 0 ] || sel=$ALL
want() { case " $sel " in *" $1 "*) return 0 ;; esac; return 1; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
AR="$HERE/../../plugins/dagents/scripts/auto-run"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
# A PATH entry takes the POSIX form: Git Bash splits a C:/ path at its colon.
path_entry() { if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
msys() { case ${OSTYPE-} in msys* | cygwin*) return 0 ;; esac; return 1; }
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1 DAGENTS_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DAGENTS_BUDGET DAGENTS_JQ DAGENTS_FLOCK DR_SUPERPOWERS_BUDGET DR_SUPERPOWERS_JQ CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_CODE_SESSION_ID AR_SESSION CLAUDE_PROJECT_DIR

REPO="$TMP/repo"
git init -q -b main "$REPO"
git -C "$REPO" commit -q --allow-empty -m init
STATE_REPO="$REPO"
SPEC=docs/dagents/specs/2026-10-13-widget-design.md
beat() { # beat <session> [age in seconds]: the heartbeat a live cockpit writes
  local f
  f="$HOME/.claude/dagents/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "$(( $(date +%s) - ${2:-0} ))" > "$f"
}
# Every call through ar has a live cockpit in the session it names.
ar() {
  [ "${1:-}" != --session ] || beat "$2"
  # A clearing session's handoff names it, as next-step writes it: a
  # design-phase clear reads the one whose marker names the run's session, and
  # with a plan attached the clear reads the keyed file next-step --target names.
  local h="$REPO/.dagents/handoff/stored.md" plan
  if [ "${1:-}" = --session ] && { [ "${3:-}" = clear ] || [ "${3:-}" = switch ]; } && [ -f "$h" ]; then
    { grep -v '^<!-- next-step: ' "$h"; printf '<!-- next-step: kind=adhoc session=%s done=0 closed=0 subject=- at=%s -->\n' "$2" "$(date +%s)"; } > "$h.tmp.$BASHPID" && mv "$h.tmp.$BASHPID" "$h"
    plan=$(jq -r '.plan // empty' "$(run_state_file "$STATE_REPO")" 2>/dev/null)
    [ -z "$plan" ] || [ ! -f "$REPO/$plan" ] || { cp "$h" "$h.cp.$BASHPID" && mv "$h.cp.$BASHPID" "$REPO/.dagents/handoff/$(basename "$plan")"; }
  fi
  (cd "$REPO" && bash "$AR" "$@")
}
rid() { run_state_id "$STATE_REPO" "$1"; } # rid SESSION — the id of the run SESSION owns
# The same, from the linked worktree $TMP/side (made below): where an auto
# run's execution happens.
side() { (cd "$TMP/side" && bash "$AR" "$@"); }
field() { jq -r --arg f "$1" '.[$f] | tostring' "$(run_state_file "$STATE_REPO")"; }
# A session's by-id record and transcript, written now or at a touch -d time.
live() { # live <session> [touch -d argument]
  local rec="$HOME/.claude/dagents/sessions/by-id/$1.json" tp="$HOME/.claude/projects/p/$1.jsonl"
  mkdir -p "$(dirname "$rec")" "$(dirname "$tp")"
  printf '{}\n' > "$tp"
  [ -z "${2:-}" ] || touch -d "$2" "$tp"
  jq -n --arg tp "$tp" '{transcript_path: $tp}' > "$rec"
}

# The fixtures one part makes and a later part uses. A part run without the
# part before it makes them for itself (part_fixtures).
# stored_handoff: the handoff a clear reads, and the plans a run attaches.
# Its body is not indented: the handoff is a here-document.
stored_handoff() {
mkdir -p "$REPO/.dagents/handoff"
cat > "$REPO/.dagents/handoff/stored.md" <<'EOF'
# Handoff

## Next session

**Status:** plan saved
**Next:** execute the plan

Launch in `/work/repo`:

```
claude --model sonnet --effort high
```

Paste as the first prompt:

```
Execute docs/plan.md with dagents:subagent-driven-development.
```
EOF
# The plans clears attach: next-step --target needs the plan file.
mkdir -p "$REPO/docs"
for f in plan other; do [ -f "$REPO/docs/$f.md" ] || printf '# Plan\n\n### Task 1: One\n' > "$REPO/docs/$f.md"; done
}
# The session after-compact measures: its settings, record and transcript.
T="$HOME/.claude/projects/p/s-1.jsonl"
asst() { printf '{"type":"assistant","isSidechain":false,"message":{"model":"claude-opus-5-5","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":%s}}}\n' "$1"; }
after() { (cd "$REPO" && CLAUDE_CODE_SESSION_ID=s-other DAGENTS_BUDGET=465000 bash "$AR" --session s-1 after-compact); }
measured_session() {
  mkdir -p "$HOME/.claude"
  printf '{"autoCompactWindow": 800000}\n' > "$HOME/.claude/settings.json"
  live s-1
}
# part_fixtures NAME…: each named fixture, unless an earlier part made it.
# s-1's record is two hours old where the start part leaves off, and its
# transcript holds 700k tokens where the budget part does.
part_fixtures() {
  local name
  for name in "$@"; do
    case $name in
      side) [ -d "$TMP/side" ] || git -C "$REPO" worktree add -q -b side "$TMP/side" ;;
      stored) [ -f "$REPO/.dagents/handoff/stored.md" ] || stored_handoff ;;
      session) [ -f "$HOME/.claude/dagents/sessions/by-id/s-1.json" ] || live s-1 '2 hours ago' ;;
      measured) [ -f "$HOME/.claude/settings.json" ] || { measured_session; asst 700000 > "$T"; } ;;
    esac
  done
}

if want start; then
# --- start ---
out=$(ar start --spec "$SPEC" 2>&1); status=$?
check "start without a session: exit 2" "$status" "2"
check "start without a session: says why" "$(grep -c 'no session id' <<<"$out")" "1"
out=$(ar --session s-1 start --spec "$SPEC" 2>&1); status=$?
check "start: exit 0" "$status" "0"
reg="docs/dagents/registers/$(date +%Y-%m-%d)-widget-auto.md"
check "start: prints the register it created" "$out" "$reg"
check "start: the register has the table header" "$(grep -c '^| # | Item | Assigned | Acceptance | State | Note |$' "$REPO/$reg")" "1"
check "start: the register covers the spec" "$(grep -c "^\*\*Covers:\*\* $SPEC$" "$REPO/$reg")" "1"
check "start: active, bound, based on main" "$(field active) $(field session) $(field base)" "true s-1 main"
check "start: phase spec, regime normal" "$(field phase) $(field regime)" "spec normal"
check "start: nothing pending" "$(field pending)" "null"
check "start: no stalls, no compactions since a task" "$(field stalls):$(field stalledAt):$(field compactionsSinceTask)" "0:null:0"
check "start: the state file is ignored by git" "$(git -C "$REPO" status --porcelain -- .dagents | grep -c .)" "0"
check "start: sdd ignores everything in it" "$(cat "$REPO/.dagents/sdd/.gitignore")" "*"

# A cloned repository controls .dagents/sdd/, so its ignore is never written
# through a symbolic link.
git init -q -b main "$TMP/linked"
git -C "$TMP/linked" commit -q --allow-empty -m init
mkdir -p "$TMP/linked/.dagents/sdd" "$TMP/outside"
ln -s "$TMP/outside/planted" "$TMP/linked/.dagents/sdd/.gitignore"
beat s-link
(cd "$TMP/linked" && bash "$AR" --session s-link start --spec "$SPEC" >/dev/null 2>&1)
check "start: linked ignore never written through" "$([ -e "$TMP/outside/planted" ] && echo yes || echo no)" "no"

# --- binding ---
ar --session s-2 status >/dev/null 2>&1; status=$?
check "another session: no run (exit 3)" "$status" "3"
ar --session s-2 stop >/dev/null 2>&1; status=$?
check "another session cannot stop it" "$status:$(field active)" "3:true"
out=$(ar --session s-1 status); status=$?
check "status: exit 0" "$status" "0"
check "status: one line" "$out" "auto run: spec — regime normal — pending none — 0 compactions — 0 resumes — 0 pending decisions — spec $SPEC — plan none — base main — register $reg — isolation worktree"
check "pending: none" "$(ar --session s-1 pending)" "none"
check "the environment names the session" "$(cd "$REPO" && CLAUDE_CODE_SESSION_ID=s-1 bash "$AR" pending)" "none"

# --- a second start: another session's run, live or gone, never blocks one ---
live s-1
ar --session s-2 start --spec "$SPEC" --register docs/r.md >/dev/null 2>&1; status=$?
check "a second start beside a live run of another session: exit 0, both active" \
  "$status:$(jq -r .active "$(run_state_file "$REPO" s-1)"):$(field session)" "0:true:s-2"
live s-1 '2 hours ago'
beat s-1 7200
S1F=$(run_state_file "$REPO" s-1)
jq '.decisions = [{"id":"d1"}] | .rulings = ["r1"]' "$S1F" > "$S1F.tmp" && mv "$S1F.tmp" "$S1F"
err=$(ar --session s-2 start --spec "$SPEC" --register docs/r.md --force 2>&1 >/dev/null); status=$?
check "a start beside a gone owner's run holding decisions leaves that run's file" \
  "$status:$(jq -r '[(.decisions | length), .active] | map(tostring) | join(":")' "$S1F"):$(field session)" "0:1:true:s-2"
check "a start beside a gone owner's run: its own run is the new one" "$status:$(field session):$(field register)" "0:s-2:docs/r.md"
mkdir -p "$HOME/.claude/projects/q"
printf '{}\n' > "$HOME/.claude/projects/q/s-2.jsonl"
rm -f "$HOME/.claude/dagents/sessions/cockpit/s-2"
ar --session s-1 start --spec "$SPEC" --register docs/r.md >/dev/null 2>&1; status=$?
check "a session's own active run refuses its start, its owner's liveness aside" "$status:$(field session)" "4:s-2"
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null 2>&1; status=$?
check "--force replaces a live run" "$status:$(field session)" "0:s-1"

# --- a start needs a live cockpit in its session ---
(cd "$REPO" && bash "$AR" --session s-3 start --spec "$SPEC" --register docs/r.md --force >/dev/null 2>"$TMP/err"); status=$?
check "start without a cockpit heartbeat: exit 2, the run unchanged" "$status:$(field session)" "2:s-1"
check "start without a cockpit heartbeat: says why" "$(grep -c 'no live cockpit in this session' "$TMP/err")" "1"
beat s-3 181
(cd "$REPO" && bash "$AR" --session s-3 start --spec "$SPEC" --register docs/r.md --force >/dev/null 2>&1); status=$?
check "a heartbeat older than 180 seconds: exit 2" "$status:$(field session)" "2:s-1"
beat s-1 181
ar --session s-3 start --spec "$SPEC" --register docs/r.md >/dev/null 2>&1; status=$?
# A start no longer asks whether another run's owner lives; session_gone,
# which stop --stale and the workspace rules ask, does.
gone_now() { (. "$HERE/../../plugins/dagents/scripts/lib/auto-run.sh"; session_gone "$1" && echo gone || echo live) 2>/dev/null; }
check "a run whose cockpit heartbeat is older than 180 seconds is stale" "$status:$(field session):$(gone_now s-1)" "0:s-3:gone"

# --- the heartbeat's age, on a clock that stands still ---
# A fixed clock, so the 180-second boundary cannot slip a second between
# writing a heartbeat and reading it.
NOW=$(date +%s)
stamp() { # stamp <session> <seconds before NOW; negative is ahead of it>
  local f
  f="$HOME/.claude/dagents/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "$(( NOW - $2 ))" > "$f"
}
at_now() { (cd "$REPO" && DAGENTS_NOW=$NOW bash "$AR" "$@"); }
age_of() { (export DAGENTS_NOW=$NOW; . "$HERE/../../plugins/dagents/scripts/lib/auto-run.sh"; ar_beat_age "$1") 2>/dev/null || echo fails; }
stamp s-4 180
check "a heartbeat 180 seconds old: age 180" "$(age_of s-4)" "180"
stamp s-4 -5
check "a heartbeat 5 seconds ahead (clock skew): age 0" "$(age_of s-4)" "0"
stamp s-4 -180
check "a heartbeat 180 seconds ahead: age 0" "$(age_of s-4)" "0"
stamp s-4 -181
check "a heartbeat 181 seconds ahead: no age" "$(age_of s-4)" "fails"
stamp s-4 180
at_now --session s-4 start --spec "$SPEC" --register docs/r.md --force >/dev/null 2>&1; status=$?
check "start with a heartbeat 180 seconds old: exit 0" "$status:$(field session)" "0:s-4"
gone_of() { (export DAGENTS_NOW=$NOW; . "$HERE/../../plugins/dagents/scripts/lib/auto-run.sh"; session_gone "$1" && echo gone || echo live) 2>/dev/null; }
stamp s-3 0
check "a run whose heartbeat is 180 seconds old is live" "$(gone_of s-4)" "live"
stamp s-4 181
check "a run whose heartbeat is 181 seconds old is gone" "$(gone_of s-4)" "gone"
stamp s-4 -5
check "a run whose heartbeat is a few seconds ahead is live" "$(gone_of s-4)" "live"
stamp s-4 -3600
check "a run whose heartbeat is an hour ahead is stale" "$(gone_of s-4)" "gone"
at_now --session s-3 start --spec "$SPEC" --register docs/r.md --force >/dev/null 2>&1; status=$?
check "a forced start beside a run whose heartbeat is an hour ahead" "$status:$(field session)" "0:s-3"
at_now --session s-4 start --spec "$SPEC" --register docs/r.md --force >/dev/null 2>&1; status=$?
check "start with its own heartbeat an hour ahead: no live cockpit" "$status:$(field session)" "2:s-3"
ar --session s.7 start --spec "$SPEC" --register docs/r.md --force >/dev/null 2>&1; status=$?
check "the beat helper names the file as ar_beat_file does" "$status:$(field session)" "0:s.7"

# --- a start from a linked worktree ---
git -C "$REPO" worktree add -q -b side "$TMP/side"
beat s-5
out=$(cd "$TMP/side" && bash "$AR" --session s-5 start --spec "$SPEC" --force 2>&1); status=$?
check "worktree: the register is created in that checkout" "$status:$([ -f "$TMP/side/$reg" ] && echo yes)" "0:yes"
check "worktree: the state stays in the primary checkout" "$(field session) $(field base)" "s-5 side"
side --session s-5 phase execute >/dev/null 2>&1; status=$?
check "a run started in a linked worktree: phase execute on its base is refused" "$status:$(field phase)" "4:spec"
git -C "$TMP/side" switch -q -c auto/side-run
side --session s-5 setup-branch auto/side-run
side --session s-5 phase execute; status=$?
check "a run started in a linked worktree: phase execute on its own branch passes" "$status:$(field phase)" "0:execute"
git -C "$TMP/side" switch -q side
# setup-branch looks for a recorded branch again under the lock: the wrapper
# records one while the call waits for it. MSYS, or a host without flock,
# takes the lock directory: the test records it while the call holds the lock,
# before the locked read, at the lock-held pause.
beat s-5
(cd "$TMP/side" && bash "$AR" --session s-5 start --spec "$SPEC" --register docs/r.md --isolation in-place --force >/dev/null)
git -C "$TMP/side" switch -q auto/side-run
if ! msys && command -v flock >/dev/null 2>&1; then
  cat > "$TMP/branch-flock" <<EOF
#!/usr/bin/env bash
if [ ! -e "$TMP/branch-flock.done" ]; then
  touch "$TMP/branch-flock.done"
  jq '.branch = "auto/first"' "$(run_state_file "$STATE_REPO")" > "$(run_state_file "$STATE_REPO").w" && mv -f "$(run_state_file "$STATE_REPO").w" "$(run_state_file "$STATE_REPO")"
fi
exec flock "\$@"
EOF
  chmod +x "$TMP/branch-flock"
  err=$(cd "$TMP/side" && DAGENTS_FLOCK="$TMP/branch-flock" bash "$AR" --session s-5 setup-branch auto/side-run 2>&1 >/dev/null); status=$?
else
  PD="$TMP/pause-branch"; mkdir -p "$PD"
  (cd "$TMP/side" && DAGENTS_PAUSE_AT=lock-held DAGENTS_PAUSE_DIR="$PD" bash "$AR" --session s-5 setup-branch auto/side-run 2>"$TMP/branch-err" >/dev/null) &
  held=$!
  for _ in $(seq 1 100); do [ -e "$PD/lock-held.reached" ] && break; sleep 0.1; done
  jq '.branch = "auto/first"' "$(run_state_file "$STATE_REPO")" > "$(run_state_file "$STATE_REPO").w" && mv -f "$(run_state_file "$STATE_REPO").w" "$(run_state_file "$STATE_REPO")"
  : > "$PD/lock-held.go"
  wait "$held"; status=$?
  err=$(cat "$TMP/branch-err")
fi
check "setup-branch: a branch recorded while it waited for the lock is kept" \
  "$status:$(grep -cxF "auto-run: the run's branch is already recorded: auto/first" <<<"$err"):$(field branch)" "4:1:auto/first"
git -C "$TMP/side" switch -q side
git -C "$REPO" worktree add -q --detach "$TMP/loose"
beat s-6
(cd "$TMP/loose" && bash "$AR" --session s-6 start --spec "$SPEC" --register docs/r.md --force >/dev/null)
check "a detached HEAD has no base" "$(field base)" "null"
check "a detached HEAD: status says none" "$(ar --session s-6 status | grep -c 'base none')" "1"
# side is the workspace of s-5's in-place run, started there, until it stops.
side --session s-5 stop >/dev/null 2>&1
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null

# --- progress ---
ar --session s-1 attach --plan docs/plan.md
ar --session s-1 phase execute 2>"$TMP/err"; status=$?
check "phase execute in the primary checkout: exit 4, phase unchanged" "$status:$(field phase)" "4:spec"
check "phase execute in the primary checkout: says to make the worktree" "$(grep -c 'create the execution worktree first (dagents:using-git-worktrees)' "$TMP/err")" "1"
side --session s-1 phase execute; status=$?
check "phase execute from a linked worktree: exit 0" "$status" "0"
check "attach and phase" "$(field plan) $(field phase)" "docs/plan.md execute"
ar --session s-1 phase later >/dev/null 2>&1; status=$?
check "an unknown phase: exit 2" "$status:$(field phase)" "2:execute"

# --- decisions and rulings ---
ar --session s-1 decision add --id d1 --question "Which store?" --options "sqlite | files" --opus-reason "the spec is silent" --task 3
ar --session s-1 decision add --id d2 --question "Retry count?"
check "decision list" "$(ar --session s-1 decision list | jq -r '.id' | tr -d '\r' | paste -sd, -)" "d1,d2"
check "a decision keeps its fields" "$(ar --session s-1 decision list | jq -r 'select(.id == "d1") | "\(.options)|\(.opusReason)|\(.task)"')" "sqlite | files|the spec is silent|3"
ar --session s-1 decision add --id d1 --question "Which store, again?"
check "adding an id again replaces it" "$(ar --session s-1 decision list | jq -r 'select(.id == "d1") | .question')" "Which store, again?"
ar --session s-1 decision clear --id d1
check "clear one" "$(ar --session s-1 decision list | jq -r '.id' | tr -d '\r' | paste -sd, -)" "d2"
ar --session s-1 decision clear
check "clear all" "$(ar --session s-1 decision list | grep -c .)" "0"
ar --session s-1 ruling add "Fable: keep the sqlite store — cost if wrong: one migration"
ar --session s-1 ruling add "Opus: three retries"
check "ruling list" "$(ar --session s-1 ruling list | paste -sd'|' -)" "Fable: keep the sqlite store — cost if wrong: one migration|Opus: three retries"

# --- clears ---
ar --session s-1 clear --phase >/dev/null 2>&1; status=$?
check "clear without a handoff file: exit 1, nothing pending" "$status:$(field pending)" "1:null"
stored_handoff
ar --session s-1 clear --phase; status=$?
check "clear --phase: exit 0" "$status" "0"
check "clear --phase: pending clear, awaiting a rebind" "$(field pending) $(field rebind)" "clear true"
check "clear --phase: the first prompt" "$(field resumePrompt)" "Execute docs/plan.md with dagents:subagent-driven-development."
check "clear --phase: the launch" "$(jq -r '.launch | "\(.model) \(.effort)"' "$(run_state_file "$STATE_REPO")")" "sonnet high"
check "clear --phase: not a self-resume" "$(field resumes)" "0"

# --- rebind ---
ar --session s-1 rebind --to s-9 --run "$(rid s-1)"; status=$?
check "rebind: exit 0" "$status" "0"
check "rebind: the cleared session is bound" "$(ar --session s-9 pending)" "resume"
ar --session s-1 status >/dev/null 2>&1; status=$?
check "rebind: the old session is not" "$status" "3"
check "rebind: nothing awaits a rebind" "$(field rebind)" "false"
ar --session s-9 resumed
check "resumed: nothing pending" "$(field pending)" "null"
ar --session s-7 rebind --to s-7 --run "$(rid s-9)" >/dev/null 2>&1; status=$?
check "rebind without a clear: exit 4" "$status:$(field session)" "4:s-9"
# The cockpit calls rebind from the session that replaced the cleared one.
ar --session s-9 clear --phase
ar --session s-20 rebind --to s-20 --run "$(rid s-9)"; status=$?
check "rebind from the new session: exit 0" "$status:$(field session):$(field pending)" "0:s-20:resume"
ar --session s-20 resumed
ar --session s-20 clear --phase; ar --session s-9 rebind --to s-9 --run "$(rid s-20)"; ar --session s-9 resumed

# --- self-resumes ---
ar --session s-9 clear; ar --session s-9 rebind --to s-10 --run "$(rid s-9)"
check "a clear without --phase counts" "$(field resumes)" "1"
side --session s-10 task-complete
check "task-complete resets the count" "$(field resumes)" "0"
ar --session s-10 clear; ar --session s-10 rebind --to s-11 --run "$(rid s-10)"
ar --session s-11 clear; ar --session s-11 rebind --to s-12 --run "$(rid s-11)"
ar --session s-12 clear >/dev/null 2>&1; status=$?
check "the third self-resume in a row stops the run" "$status:$(field active)" "5:false"
check "the stop says why" "$(field stopped)" "3 self-resumes without a completed task"

# --- compactions and failures ---
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session s-1 compacted
check "compacted: counted, after-compact pending" "$(field compactions) $(field pending)" "1 after-compact"
ar --session s-1 failure --reason "vetoed"; status=$?
check "a first failure: exit 0, counted" "$status:$(field failures):$(field active)" "0:1:true"
ar --session s-1 compacted
check "a compaction resets the failures" "$(field failures)" "0"
ar --session s-1 failure; ar --session s-1 failure --reason "refused twice"; status=$?
check "a second failure in a row stops the run" "$status:$(field active):$(field stopped)" "5:false:refused twice"

# --- concurrent counts: each increment is read and written under one lock ---
# The first caller pauses between its read of the count and its write, under
# the lock; the second starts meanwhile, so it would read the old value too
# if the two did not queue on the lock.
# together SUB — two SUBs at once, the first held at ar-update-locked.
together() {
  local gate="$TMP/gate-$lock-$1" first
  rm -rf "$gate"; mkdir -p "$gate"
  DAGENTS_PAUSE_AT=ar-update-locked DAGENTS_PAUSE_DIR=$gate DAGENTS_FLOCK=$lock ar --session s-1 "$1" >/dev/null 2>&1 &
  first=$!
  for _ in $(seq 100); do [ -e "$gate/ar-update-locked.reached" ] && break; sleep 0.1; done
  DAGENTS_FLOCK=$lock ar --session s-1 "$1" >/dev/null 2>&1 &
  sleep 1
  : > "$gate/ar-update-locked.go"
  wait
}
for lock in flock no-such-flock; do
  ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
  together failure
  check "$lock: two failures at once stop the run" "$(field failures):$(field active)" "2:false"
  ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
  together clear
  check "$lock: two clears at once count two self-resumes" "$(field resumes):$(field pending)" "2:clear"
done
check "no flock: the lock directory is gone" "$([ -e "$(run_state_file "$STATE_REPO").lockd" ] && echo left || echo gone)" "gone"
# An ownerless lock is a claim in progress until it is a minute old.
mkdir "$(run_state_file "$STATE_REPO").lockd"
DAGENTS_LOCK_TENTHS=5 DAGENTS_FLOCK=no-such-flock side --session s-1 ruling add 'past a fresh claim' 2>/dev/null; status=$?
check "no flock: a lock still being claimed is never taken" "$status:$(jq -r '.rulings | length' "$(run_state_file "$STATE_REPO")")" "1:0"
# ago SECONDS: that long ago as touch -t reads it, from GNU or BSD date.
ago() { local t=$(( $(date +%s) - $1 )); date -d "@$t" +%Y%m%d%H%M.%S 2>/dev/null || date -r "$t" +%Y%m%d%H%M.%S; }
touch -t "$(ago 10)" "$(run_state_file "$STATE_REPO").lockd"
DAGENTS_LOCK_TENTHS=5 DAGENTS_FLOCK=no-such-flock side --session s-1 ruling add 'past a stalled claim' 2>/dev/null; status=$?
check "no flock: a claim stalled ten seconds keeps its lock" "$status:$(jq -r '.rulings | length' "$(run_state_file "$STATE_REPO")")" "1:0"
touch -t "$(ago 40)" "$(run_state_file "$STATE_REPO").lockd"
DAGENTS_LOCK_TENTHS=5 DAGENTS_FLOCK=no-such-flock side --session s-1 task-complete; status=$?
check "no flock: a lock its holder left behind is taken within the wait" "$status:$(field resumes)" "0:0"
check "no flock: and released" "$([ -e "$(run_state_file "$STATE_REPO").lockd" ] && echo left || echo gone)" "gone"
# A held lock is taken over only from an owner that provably exited: a live
# but slow holder keeps it, and the waiter gives up rather than writing.
sleep 30 & live_holder=$!
mkdir "$(run_state_file "$STATE_REPO").lockd" && printf '%s\n' "$live_holder" > "$(run_state_file "$STATE_REPO").lockd/pid" && uname -n > "$(run_state_file "$STATE_REPO").lockd/host"
DAGENTS_LOCK_TENTHS=5 DAGENTS_FLOCK=no-such-flock side --session s-1 ruling add 'past a live holder' 2>/dev/null; status=$?
check "no flock: a live holder's lock is never taken" "$status:$(jq -r '.rulings | length' "$(run_state_file "$STATE_REPO")")" "1:0"
kill "$live_holder"; wait "$live_holder" 2>/dev/null
DAGENTS_LOCK_TENTHS=5 DAGENTS_FLOCK=no-such-flock side --session s-1 ruling add 'past a dead holder'; status=$?
check "no flock: a dead holder's lock is taken" "$status:$(jq -r '.rulings | length' "$(run_state_file "$STATE_REPO")")" "0:1"
check "no flock: and released after" "$([ -e "$(run_state_file "$STATE_REPO").lockd" ] && echo left || echo gone)" "gone"
mkdir "$(run_state_file "$STATE_REPO").lockd" && uname -n > "$(run_state_file "$STATE_REPO").lockd/host" && touch -t 202001010000 "$(run_state_file "$STATE_REPO").lockd"
DAGENTS_LOCK_TENTHS=5 DAGENTS_FLOCK=no-such-flock side --session s-1 ruling add 'past a claim killed before its pid'; status=$?
check "no flock: a claim killed before its pid is taken" "$status:$(jq -r '.rulings | length' "$(run_state_file "$STATE_REPO")")" "0:2"
# A reclaimer killed inside its guard leaves the guard; once old it is no bar.
sleep 0 & dead_holder=$!
wait "$dead_holder"
mkdir "$(run_state_file "$STATE_REPO").lockd" && printf '%s\n' "$dead_holder" > "$(run_state_file "$STATE_REPO").lockd/pid" && uname -n > "$(run_state_file "$STATE_REPO").lockd/host"
mkdir "$(run_state_file "$STATE_REPO").lockd.reclaim"
DAGENTS_LOCK_TENTHS=5 DAGENTS_FLOCK=no-such-flock side --session s-1 ruling add 'past a fresh guard' 2>/dev/null; status=$?
check "no flock: a fresh reclaim guard holds off a reclaim" "$status:$(jq -r '.rulings | length' "$(run_state_file "$STATE_REPO")")" "1:2"
touch -t 202001010000 "$(run_state_file "$STATE_REPO").lockd.reclaim"
DAGENTS_LOCK_TENTHS=5 DAGENTS_FLOCK=no-such-flock side --session s-1 ruling add 'past a stale guard'; status=$?
check "no flock: a stale reclaim guard is cleared" "$status:$(jq -r '.rulings | length' "$(run_state_file "$STATE_REPO")"):$([ -e "$(run_state_file "$STATE_REPO").lockd" ] && echo left || echo gone):$([ -e "$(run_state_file "$STATE_REPO").lockd.reclaim" ] && echo left || echo gone)" "0:3:gone:gone"

# The binding is checked again under the lock, so a caller that passed the
# first check before the run moved to another session changes nothing.
# The run moves as a rebind moves it: its file names another session.
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
LEFT=$(run_state_file "$REPO" s-1)
jq '.session = "s-2"' "$LEFT" > "$LEFT.tmp" && mv "$LEFT.tmp" "$LEFT"
( cd "$REPO" && . "$HERE/../../plugins/dagents/scripts/lib/context.sh" && . "$HERE/../../plugins/dagents/scripts/lib/auto-run.sh" && AR_SESSION=s-1 AR_RUN_FILE=$LEFT AR_RUN_FILE_SESSION=s-1 ar_stop 'from s-1' ) 2>/dev/null
status=$?
check "an update for a session the run left is refused" "$status:$(field active):$(field session)" "3:true:s-2"

# --- a start writes under the same lock as an update ---
# The holder reads the state, keeps the lock two seconds, then writes back what
# it read, as an update does: a start that does not wait for it is lost.
# held <name>: waits up to 10 s for the holder to touch "$(run_state_file "$STATE_REPO")".ready, which it
# does once it holds the lock; on timeout it fails <name> and stops the holder,
# so the case cannot hang. The flock holder's bash -c child keeps the lock and
# writes "$(run_state_file "$STATE_REPO")" after flock itself is killed, so the children go first.
held() {
  local i
  for i in $(seq 100); do
    [ -e "$(run_state_file "$STATE_REPO").ready" ] && return 0
    sleep 0.1
  done
  check "$1" "the holder never took the lock" "taken"
  pkill -P "$holder" 2>/dev/null
  kill "$holder" 2>/dev/null
  wait
  return 1
}
for lock in flock no-such-flock; do
  [ "$lock" = no-such-flock ] || command -v flock >/dev/null 2>&1 || continue
  ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
  OLD=$(run_state_file "$REPO" s-1)
  rm -f "$(run_state_file "$STATE_REPO").ready"
  if [ "$lock" = flock ]; then
    flock "$(run_state_file "$STATE_REPO").lock" bash -c 'touch "$1.ready"; s=$(cat "$1"); sleep 2; jq ".rulings = [\"held\"]" <<<"$s" > "$1.held" && mv -f "$1.held" "$1"' _ "$(run_state_file "$STATE_REPO")" &
  else
    mkdir "$(run_state_file "$STATE_REPO").lockd"
    touch "$(run_state_file "$STATE_REPO").ready"
    (s=$(cat "$(run_state_file "$STATE_REPO")"); sleep 2; jq '.rulings = ["held"]' <<<"$s" > "$(run_state_file "$STATE_REPO").held" && mv -f "$(run_state_file "$STATE_REPO").held" "$(run_state_file "$STATE_REPO")"; rmdir "$(run_state_file "$STATE_REPO").lockd") &
  fi
  holder=$!
  held "$lock: a forced start waits for the lock of the run it replaces" || continue
  DAGENTS_FLOCK=$lock ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
  wait
  check "$lock: a forced start waits for the lock of the run it replaces" \
    "$(field session):$(field rulings):$(jq -c '[.active, .rulings]' "$OLD")" 's-1:[]:[false,["held"]]'
done

# The refusal is the caller's own status, not a generic failure, from every
# update that follows a cap check or a read.
# One below the cap, the count and the stop take the lock once: the wrapper
# logs each lock taken.
printf '#!/usr/bin/env bash\necho x >> "%s"\nexec flock "$@"\n' "$TMP/flock.log" > "$TMP/count-flock"
chmod +x "$TMP/count-flock"
for fn in ar_failure ar_stalled ar_compacted; do
  ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
  LEFT=$(run_state_file "$REPO" s-1)
  jq '.session = "s-2"' "$LEFT" > "$LEFT.tmp" && mv "$LEFT.tmp" "$LEFT"
  ( cd "$REPO" && . "$HERE/../../plugins/dagents/scripts/lib/context.sh" && . "$HERE/../../plugins/dagents/scripts/lib/auto-run.sh" && AR_SESSION=s-1 AR_RUN_FILE=$LEFT AR_RUN_FILE_SESSION=s-1 $fn ) 2>/dev/null
  status=$?
  check "$fn for a session the run left: status 3" "$status:$(field session)" "3:s-2"
  if ! msys && command -v flock >/dev/null 2>&1; then
    case $fn in
      ar_failure) below='.failures = 1' ;;
      ar_stalled) below='.stalls = 2' ;;
      *) below='.phase = "execute" | .compactionsSinceTask = 2' ;;
    esac
    jq "$below" "$(run_state_file "$STATE_REPO")" > "$(run_state_file "$STATE_REPO").tmp" && mv "$(run_state_file "$STATE_REPO").tmp" "$(run_state_file "$STATE_REPO")"
    : > "$TMP/flock.log"
    ( cd "$REPO" && . "$HERE/../../plugins/dagents/scripts/lib/context.sh" && . "$HERE/../../plugins/dagents/scripts/lib/auto-run.sh" && AR_SESSION=s-2 AR_RUN_FILE=$LEFT AR_RUN_FILE_SESSION=s-2 DAGENTS_FLOCK="$TMP/count-flock" $fn ) >/dev/null 2>&1
    status=$?
    check "$fn: the cap stop is one locked update" "$status:$(field active):$(wc -l < "$TMP/flock.log" | tr -d ' ')" "5:false:1"
  else
    printf 'skip - %s cap stop: the shell takes no flock on this host\n' "$fn"
  fi
done

# A caller that passes the first binding check and then waits for the lock
# finds the run moved to another session meanwhile: it changes nothing.
for lock in flock no-such-flock; do
  [ "$lock" = no-such-flock ] || command -v flock >/dev/null 2>&1 || continue
  ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
  rm -f "$(run_state_file "$STATE_REPO").ready"
  if [ "$lock" = flock ]; then
    flock "$(run_state_file "$STATE_REPO").lock" bash -c 'touch "$1.ready"; sleep 2; jq ".session = \"s-2\"" "$1" > "$1.held" && mv -f "$1.held" "$1"' _ "$(run_state_file "$STATE_REPO")" &
  else
    mkdir "$(run_state_file "$STATE_REPO").lockd"
    touch "$(run_state_file "$STATE_REPO").ready"
    (sleep 2; jq '.session = "s-2"' "$(run_state_file "$STATE_REPO")" > "$(run_state_file "$STATE_REPO").held" && mv -f "$(run_state_file "$STATE_REPO").held" "$(run_state_file "$STATE_REPO")"; rmdir "$(run_state_file "$STATE_REPO").lockd") &
  fi
  holder=$!
  held "$lock: a caller that waited for the lock finds the run rebound meanwhile" || continue
  DAGENTS_FLOCK=$lock ar --session s-1 ruling add 'too late' >/dev/null 2>&1; status=$?
  wait
  check "$lock: a caller that waited for the lock finds the run rebound meanwhile" "$status:$(field session):$(jq -r '.rulings | length' "$(run_state_file "$STATE_REPO")")" "3:s-2:0"
done

# --- a start that is not forced re-checks for a live run under the lock ---
# s-1's worktree run is stopped, so s-9's first look finds nothing in the way
# of an in-place start in the primary. While s-9's start waits for the run
# directory's lock, the holder makes s-1's run live again, as a start that got
# the lock first would: s-9 must see it (rule c), not start beside it.
# It runs in a repository of its own; the shared one is left as the checks
# after it expect: s-1's run started, stopped and made live again.
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session s-1 stop >/dev/null
jq '.active = true' "$(run_state_file "$STATE_REPO" s-1)" > "$TMP/s1.json" && mv -f "$TMP/s1.json" "$(run_state_file "$STATE_REPO" s-1)"
SHARED_REPO=$REPO
REPO="$TMP/recheck"
git init -q -b main "$REPO"
git -C "$REPO" commit -q --allow-empty -m init
RDIR="$REPO/.dagents/sdd/auto-run"
for lock in flock no-such-flock; do
  [ "$lock" = no-such-flock ] || command -v flock >/dev/null 2>&1 || continue
  ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
  S1=$(run_state_file "$REPO" s-1)
  ar --session s-1 stop >/dev/null
  rm -f "$TMP/dir.ready"
  if [ "$lock" = flock ]; then
    flock "$RDIR/.dir.lock" bash -c 'touch "$2"; sleep 2; jq ".active = true" "$1" > "$1.held" && mv -f "$1.held" "$1"' _ "$S1" "$TMP/dir.ready" &
  else
    mkdir "$RDIR/.dir.lockd"
    touch "$TMP/dir.ready"
    (sleep 2; jq '.active = true' "$S1" > "$S1.held" && mv -f "$S1.held" "$S1"; rmdir "$RDIR/.dir.lockd") &
  fi
  holder=$!
  for _ in $(seq 100); do [ -e "$TMP/dir.ready" ] && break; sleep 0.1; done
  DAGENTS_FLOCK=$lock ar --session s-9 start --spec "$SPEC" --register docs/r.md --isolation in-place >/dev/null 2>&1; status=$?
  wait
  check "$lock: a start that waited for the lock finds the run made live meanwhile" \
    "$status:$(jq -r '"\(.session) \(.active)"' "$S1"):$(grep -l '"session": *"s-9"' "$RDIR"/*.json 2>/dev/null | wc -l | tr -d ' ')" "4:s-1 true:0"
done
REPO=$SHARED_REPO

# --- a run's identity: an update and a start refused under the lock ---
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
rc=$( cd "$REPO" && . "$HERE/../../plugins/dagents/scripts/lib/context.sh" && . "$HERE/../../plugins/dagents/scripts/lib/auto-run.sh" && AR_SESSION=s-1 AR_RUN_SEEN=r-old ar_write "$(run_state_file "$STATE_REPO")" '.x = 1' >/dev/null 2>&1; echo $? )
check "under the lock: an update observed against a replaced run is refused" "$rc:$(field x)" "3:null"

# ar_update reads the run's id before the lock: a run replaced while it waited
# (here, by the lock's holder) is refused.
rc=$( cd "$REPO" && . "$HERE/../../plugins/dagents/scripts/lib/context.sh" && . "$HERE/../../plugins/dagents/scripts/lib/auto-run.sh" \
  && dr_locked() { jq '.runId = "r-new"' "$(run_state_file "$STATE_REPO")" > "$(run_state_file "$STATE_REPO").held" && mv -f "$(run_state_file "$STATE_REPO").held" "$(run_state_file "$STATE_REPO")"; shift; "$@"; } \
  && AR_SESSION=s-1 ar_update '.x = 1' >/dev/null 2>&1; echo $? )
check "under the lock: an update whose run was replaced while it waited is refused" "$rc:$(field x)" "3:null"

beat s-9
# s-9's own active run refuses it under the directory lock: refusal a.
ar --session s-9 start --spec "$SPEC" --register docs/r.md --force >/dev/null
rc=$( cd "$REPO" && . "$HERE/../../plugins/dagents/scripts/lib/context.sh" && . "$HERE/../../plugins/dagents/scripts/lib/auto-run.sh" \
  && AR_SESSION=s-9 ar_start docs/dagents/specs/2026-10-14-gadget-design.md "" 0 >/dev/null 2>&1; echo $? )
check "start: a start refused under the lock leaves no register" \
  "$rc:$([ -e "$REPO/docs/dagents/registers/$(date +%Y-%m-%d)-gadget-auto.md" ] && echo kept || echo none)" "4:none"
fi

if want budget; then
part_fixtures side stored session
# --- stop ---
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session s-1 stop --reason "owner asked"
check "stop: inactive with the reason" "$(field active):$(field stopped)" "false:owner asked"
ar --session s-1 status >/dev/null 2>&1; status=$?
check "stop: no run is bound any more" "$status" "3"
ar --session s-1 start --spec "$SPEC" --register docs/r.md >/dev/null 2>&1; status=$?
check "a stopped run never blocks a start" "$status" "0"
ar --session s-1 stop
check "stop without a reason: finished" "$(field stopped)" "null"

# --- the rules (reference/auto-run.md §The budget line) ---
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
verdict() { ar --session s-1 verdict --budget 465000 --window 800000 "$@"; }
out=$(verdict --tokens 464999); status=$?
check "normal: under the budget" "$status:$out" "0:ok 465000 normal"
check "normal: ok leaves nothing pending" "$(field pending)" "null"
out=$(verdict --tokens 465000); status=$?
check "normal: at the budget, compact" "$status:$out" "6:compact 465000 normal"
check "compact is pending" "$(field pending)" "compact"
out=$(verdict --tokens 185000 --wave 3); status=$?
check "a wave of three reserves two tasks" "$status:$out" "6:compact 185000 normal"
out=$(verdict --tokens 184999 --wave 3)
check "a narrower probe that fits cancels the compaction" "$out:$(field pending)" "ok 185000 normal:null"
ar --session s-1 compacted
out=$(verdict --tokens 395249)
check "after a compaction under 85% of the budget: normal" "$out:$(field pending)" "ok 465000 normal:null"
ar --session s-1 compacted
out=$(verdict --tokens 395250)
check "after a compaction at 85% of the budget: high" "$out" "ok 720000 high"
out=$(verdict --tokens 719999)
check "high: under 90% of the window" "$out" "ok 720000 high"
out=$(verdict --tokens 720000); status=$?
check "high: at 90% of the window, compact" "$status:$out" "6:compact 720000 high"
ar --session s-1 compacted
out=$(verdict --tokens 679999)
check "after a compaction under 85% of the window: high stays" "$out" "ok 720000 high"
ar --session s-1 compacted
out=$(verdict --tokens 100000)
check "after a small compaction: back to normal" "$out" "ok 465000 normal"
ar --session s-1 compacted
out=$(verdict --tokens 680000); status=$?
check "after a compaction at 85% of the window: handoff" "$status:${out%% *}" "5:handoff"
check "a handoff stays pending" "$(field pending)" "handoff"
out=$(verdict --tokens 10000); status=$?
check "a re-probe before clear still hands off" "$status:${out%% *}" "5:handoff"
ar --session s-1 clear --phase
out=$(verdict --tokens 10000); status=$?
check "a pending clear answers handoff" "$status:${out%% *}" "5:handoff"
ar --session s-1 rebind --to s-1 --run "$(rid s-1)"
ar --session s-1 compacted
out=$(ar --session s-1 verdict --tokens 260000 --budget 300000 --window 400000)
check "another budget and window" "$out" "ok 360000 high"
ar --session s-x verdict --tokens 1 --budget 1 --window 1 >/dev/null 2>&1; status=$?
check "verdict for another session: exit 3" "$status" "3"
ar --session s-1 verdict --tokens 1 --budget 1 >/dev/null 2>&1; status=$?
check "verdict without a window: exit 2" "$status" "2"

# --- an ok verdict clears a resume the cockpit never confirmed ---
ar --session s-1 clear --phase
ar --session s-1 rebind --to s-1 --run "$(rid s-1)"
check "rebind: a resume is pending" "$(field pending)" "resume"
out=$(verdict --tokens 10000); status=$?
check "an ok verdict clears a stale resume" "$status:${out%% *}:$(field pending)" "0:ok:null"

# --- after-compact measures the session it names ---
measured_session
ar --session s-1 compacted
asst 30000 > "$T"
out=$(after); status=$?
check "after-compact: a small context continues" "$status:$out" "0:continue — 30k after compaction; regime normal"
check "after-compact: nothing pending" "$(field pending)" "null"
ar --session s-1 compacted
asst 700000 > "$T"
out=$(after); status=$?
check "after-compact: 85% of the window hands off" "$status:${out%% *}" "5:handoff"
check "after-compact: the handoff stays pending" "$(field pending)" "handoff"
ar --session s-1 compacted
printf '{}\n' > "$T"
out=$(after); status=$?
check "after-compact: an unknown size continues and says to record it" "$status:${out%%;*}" "0:continue — the size after compaction is unknown"
check "after-compact: unknown leaves nothing pending" "$(field pending)" "null"

# --- concurrent updates ---
if command -v flock >/dev/null 2>&1; then
  ar --session s-1 stop
  ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
  for i in $(seq 1 12); do ar --session s-1 ruling add "r$i" & done
  wait
  check "concurrent updates all land" "$(ar --session s-1 ruling list | grep -c .)" "12"
fi

# --- after-compact never overwrites a pending action it did not book ---
asst 30000 > "$T"
ar --session s-1 clear --phase
out=$(after); status=$?
check "after-compact: a pending clear is a handoff in progress" "$status:${out%% *}:$(field pending):$(field rebind)" "5:handoff:clear:true"
printf '{}\n' > "$T"
out=$(after); status=$?
check "after-compact: a pending clear hands off when the size is unknown too" "$status:${out%% *}:$(field pending)" "5:handoff:clear"
ar --session s-1 rebind --to s-1 --run "$(rid s-1)"
asst 30000 > "$T"
out=$(after); status=$?
check "after-compact: a pending resume is measured, not written" "$status:${out%% *}:$(field pending)" "0:continue:resume"
asst 700000 > "$T"
out=$(after); status=$?
check "after-compact: a large size with a pending resume hands off without writing" "$status:${out%% *}:$(field pending)" "5:handoff:resume"
ar --session s-1 resumed
asst 30000 > "$T"
out=$(after); status=$?
check "after-compact: with nothing pending it only measures" "$status:${out%% *}:$(field pending)" "0:continue:null"
cp "$(run_state_file "$STATE_REPO")" "$TMP/state.keep60"
jq '.regime = "normal" | .phase = "spec" | .pending = null' "$(run_state_file "$STATE_REPO")" > "$(run_state_file "$STATE_REPO").tmp" && mv "$(run_state_file "$STATE_REPO").tmp" "$(run_state_file "$STATE_REPO")"
asst 450000 > "$T"
out=$(after); status=$?
check "after-compact: with nothing pending prints the stored regime" "$status:$out" "0:continue — 450k after compaction; regime normal"
mv -f "$TMP/state.keep60" "$(run_state_file "$STATE_REPO")"
ar --session s-1 compacted
asst 700000 > "$T"
after >/dev/null
asst 30000 > "$T"
out=$(after); status=$?
check "after-compact: a pending handoff stays a handoff" "$status:${out%% *}:$(field pending)" "5:handoff:handoff"

# --- resumed ends the failure count ---
ar --session s-1 clear --phase
ar --session s-1 rebind --to s-1 --run "$(rid s-1)"
ar --session s-1 failure --reason "model refused"
check "a failure after a rebind is counted" "$(field failures)" "1"
ar --session s-1 resumed
check "resumed resets the failures" "$(field failures):$(field pending)" "0:null"

# --- the switch (reference/auto-run.md §The switch) ---
ar --session s-1 stop
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session s-1 switch >/dev/null 2>&1; status=$?
check "switch without a plan: exit 4, nothing pending" "$status:$(field pending)" "4:null"
ar --session s-1 attach --plan docs/other.md
ar --session s-1 switch >/dev/null 2>&1; status=$?
check "switch: a first prompt naming another plan: exit 4" "$status:$(field pending)" "4:null"
ar --session s-1 attach --plan docs/plan.md
ar --session s-1 phase plan
cp "$REPO/.dagents/handoff/stored.md" "$TMP/stored.keep"
sed 's#Execute docs/plan.md#Execute docs/myplan.md#' "$TMP/stored.keep" > "$REPO/.dagents/handoff/stored.md"
ar --session s-1 switch >/dev/null 2>&1; status=$?
check "switch: a first prompt naming myplan.md is another plan" "$status:$(field pending):$(field phase)" "4:null:plan"
cp "$TMP/stored.keep" "$REPO/.dagents/handoff/stored.md"
ar --session s-1 attach --plan docs/plan.md
ar --session s-1 phase plan
ar --session s-1 switch; status=$?
check "switch: exit 0, switch pending" "$status:$(field pending)" "0:switch"
check "switch: the phase moves to execute" "$(field phase)" "execute"
check "switch: the first prompt" "$(field resumePrompt)" "Execute docs/plan.md with dagents:subagent-driven-development."
check "switch: the launch" "$(jq -r '.launch | "\(.model) \(.effort)"' "$(run_state_file "$STATE_REPO")")" "sonnet high"
check "switch: not a self-resume, no rebind" "$(field resumes):$(field rebind)" "0:false"
check "pending prints switch" "$(ar --session s-1 pending)" "switch"
ar --session s-1 compacted --switch >/dev/null 2>&1; status=$?
check "compacted --switch: a usage error, nothing booked" "$status:$(field compactions):$(field pending)" "2:0:switch"
usage_text=$(ar --session s-1 compacted --what 2>&1)
check "usage: compacted has no --switch" "$(grep -c -- '--switch' <<<"$usage_text")" "0"
check "usage: no switch-resume" "$(grep -c 'switch-resume' <<<"$usage_text")" "0"
ar --session s-1 clear --phase; status=$?
check "the switch's clear: exit 0, clear pending" "$status:$(field pending)" "0:clear"
check "the switch's clear: phase execute, setup due, no self-resume" "$(field phase):$(field setupDue):$(field resumes)" "execute:true:0"
check "status after the switch's clear: execute and setup due" "$(ar --session s-1 status | grep -c '^auto run: execute .* — 0 resumes .* — setup due$')" "1"
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session s-1 compacted --what >/dev/null 2>&1; status=$?
check "compacted with another flag: exit 2" "$status" "2"

# --- finishing in a clean session: phase finish first, then a phase clear ---
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session s-1 attach --plan docs/plan.md
ar --session s-1 phase final
ar --session s-1 phase finish
# The prompt next-step writes for a clean final review (next-step.test.sh).
finish_prompt='Resume `docs/plan.md` with dagents:resume-execution. Run dagents:finishing-a-development-branch.'
cp "$REPO/.dagents/handoff/stored.md" "$TMP/latest.keep"
sed "s|^Execute docs/plan.md with dagents:subagent-driven-development\.$|$finish_prompt|" "$TMP/latest.keep" > "$REPO/.dagents/handoff/stored.md"
ar --session s-1 clear --phase; status=$?
check "finishing's clear: exit 0, phase finish, clear pending" "$status:$(field phase):$(field pending)" "0:finish:clear"
check "finishing's clear: no self-resume" "$(field resumes)" "0"
check "finishing's clear: next-step's finishing prompt" "$(field resumePrompt)" "$finish_prompt"
cp "$TMP/latest.keep" "$REPO/.dagents/handoff/stored.md"
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null

# --- the plan, final and finish phases never hand off ---
for phase in plan final finish; do
  ar --session s-1 phase "$phase"
  ar --session s-1 compacted
  asst 700000 > "$T"
  out=$(after); status=$?
  check "after-compact in $phase: 85% of the window continues" "$status:${out%% *}:$(field pending)" "0:continue:null"
done
side --session s-1 phase execute
ar --session s-1 compacted
out=$(after); status=$?
check "after-compact in execute: 85% of the window still hands off" "$status:${out%% *}" "5:handoff"

# --- once a final-phase compaction ran, every budget line is ok ---
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session s-1 phase final
out=$(verdict --tokens 465000); status=$?
check "final, before a compaction: at the budget, compact" "$status:${out%% *}" "6:compact"
ar --session s-1 compacted
check "a final-phase compaction is recorded" "$(field finalCompacted)" "true"
out=$(verdict --tokens 750000); status=$?
check "final, after a compaction: ok above the high limit" "$status:${out%% *}:$(field pending)" "0:ok:null"
ar --session s-1 phase finish
out=$(verdict --tokens 900000); status=$?
check "finish, after a final-phase compaction: ok" "$status:${out%% *}" "0:ok"
fi

if want resume; then
part_fixtures side stored measured
# --- Setup after the switch: setupDue and the primary-checkout guard ---
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
check "start: setup is not due" "$(field setupDue)" "false"
ar --session s-1 attach --plan docs/plan.md
ar --session s-1 phase plan
ar --session s-1 switch
check "switch: setup is due" "$(field setupDue)" "true"
check "status: says setup is due" "$(ar --session s-1 status | grep -c ' — setup due$')" "1"
ar --session s-1 compacted
asst 30000 > "$T"
out=$(after); status=$?
check "after a switch, continue names Setup" "$status:$out" "0:continue — 30k after compaction; regime normal; setup due: begin at the execution skill's Setup, workspace first"
ar --session s-1 phase execute 2>/dev/null; status=$?
check "phase execute in the primary checkout keeps setup due" "$status:$(field setupDue)" "4:true"
side --session s-1 phase execute
check "phase execute from a worktree settles Setup" "$(field setupDue)" "false"
check "status: no setup note once settled" "$(ar --session s-1 status | grep -c 'setup due')" "0"
ar --session s-1 switch
side --session s-1 task-complete; status=$?
check "task-complete in a worktree: exit 0, Setup settled" "$status:$(field setupDue):$(field active)" "0:false:true"
ar --session s-1 switch
ar --session s-1 phase final
check "phase final settles Setup" "$(field setupDue)" "false"
ar --session s-1 task-complete 2>"$TMP/err"; status=$?
check "task-complete in the primary checkout stops the run" "$status:$(field active):$(field stopped)" "5:false:a task was completed in the primary checkout"
check "task-complete in the primary checkout: says to end as Stopping says" "$(grep -c 'the run has stopped. End as reference/auto-run.md §Stopping says.' "$TMP/err")" "1"
for phase in spec plan; do
  ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
  ar --session s-1 phase "$phase"
  ar --session s-1 stalled
  ar --session s-1 task-complete 2>"$TMP/err"; status=$?
  check "task-complete in the primary checkout in the $phase phase: the run goes on" "$status:$(field active):$(field stalls)" "0:true:0"
done
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session s-1 attach --plan docs/plan.md
ar --session s-1 phase plan
ar --session s-1 switch
ar --session s-1 task-complete 2>/dev/null; status=$?
check "task-complete in the primary checkout in the execute phase stops the run" "$status:$(field phase):$(field active)" "5:execute:false"

# --- progress caps: compactions and stalls without a completed task ---
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session s-1 attach --plan docs/plan.md
ar --session s-1 phase plan
ar --session s-1 compacted
ar --session s-1 compacted
ar --session s-1 compacted; status=$?
check "plan-phase compactions are not counted" "$status:$(field active):$(field compactionsSinceTask)" "0:true:0"
ar --session s-1 switch
side --session s-1 phase execute
ar --session s-1 compacted
ar --session s-1 compacted
check "two execute compactions: counted, the run goes on" "$(field compactionsSinceTask):$(field active)" "2:true"
side --session s-1 task-complete
check "task-complete resets the compaction count" "$(field compactionsSinceTask)" "0"
ar --session s-1 compacted
ar --session s-1 compacted
ar --session s-1 compacted; status=$?
check "the third execute compaction without a completed task stops the run" "$status:$(field active):$(field stopped)" "5:false:3 compactions without a completed task"
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
before=$(date +%s)
ar --session s-1 stalled; status=$?
after_s=$(date +%s)
first=$(field stalledAt)
check "stalled: exit 0, counted" "$status:$(field stalls)" "0:1"
check "stalled: stalledAt is the epoch seconds of the call" "$([ "$first" -ge "$before" ] && [ "$first" -le "$after_s" ] && echo within || echo "outside $before..$after_s")" "within"
sleep 1
ar --session s-1 stalled
check "a later stall refreshes stalledAt" "$([ "$(field stalledAt)" -gt "$first" ] && echo later || echo same)" "later"
side --session s-1 task-complete
check "task-complete resets the stalls" "$(field stalls):$(field stalledAt)" "0:null"
ar --session s-1 stalled
ar --session s-1 stalled
ar --session s-1 stalled; status=$?
check "the third stall without a completed task stops the run" "$status:$(field active):$(field stopped)" "5:false:3 stalls without a completed task"
ar --session s-1 stalled >/dev/null 2>&1; status=$?
check "stalled with no run bound: exit 3" "$status" "3"

# --- the progress fields: a state written before them, and the final phases ---
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
side --session s-1 phase execute
jq 'del(.stalls, .stalledAt, .compactionsSinceTask)' "$(run_state_file "$STATE_REPO")" > "$(run_state_file "$STATE_REPO").old" && mv -f "$(run_state_file "$STATE_REPO").old" "$(run_state_file "$STATE_REPO")"
ar --session s-1 stalled; status=$?
check "a state without the progress fields: a stall counts from zero" "$status:$(field stalls)" "0:1"
ar --session s-1 compacted; status=$?
check "a state without the progress fields: a compaction counts from zero" "$status:$(field compactionsSinceTask)" "0:1"
for phase in final finish; do
  ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
  ar --session s-1 phase "$phase"
  ar --session s-1 compacted
  ar --session s-1 compacted
  ar --session s-1 compacted; status=$?
  check "$phase-phase compactions are not counted" "$status:$(field active):$(field compactionsSinceTask)" "0:true:0"
done

# --- after-compact: an unknown size still names a due Setup ---
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session s-1 attach --plan docs/plan.md
ar --session s-1 phase plan
ar --session s-1 switch
ar --session s-1 compacted
printf '{}\n' > "$T"
out=$(after); status=$?
check "after-compact: an unknown size with setup due names Setup" "$status:$out:$(field pending)" "0:continue — the size after compaction is unknown; record that with auto-run ruling add, and Claude Code's own compaction stays the backstop; setup due: begin at the execution skill's Setup, workspace first:null"

# --- start --register fills an empty Covers (row 54) ---
mkdir -p "$REPO/docs"
printf '# Register\n\n**Source:** a review\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n' > "$REPO/docs/r-covers.md"
ar --session s-1 start --spec "$SPEC" --register docs/r-covers.md --force >/dev/null
check "start --register fills an empty Covers" "$(grep -c "^\*\*Covers:\*\* $SPEC$" "$REPO/docs/r-covers.md")" "1"
printf '# Register\n\n**Source:** a review\n**Covers:** -\n' > "$REPO/docs/r-tmp.md"
printf 'other\n' > "$REPO/docs/r-tmp.md.tmp"
ar --session s-1 start --spec "$SPEC" --register docs/r-tmp.md --force >/dev/null 2>&1
check "start: the Covers rewrite leaves another file's .tmp alone" \
  "$(grep -c "^\*\*Covers:\*\* $SPEC$" "$REPO/docs/r-tmp.md"):$(cat "$REPO/docs/r-tmp.md.tmp")" "1:other"
printf '# Register\n\n**Source:** a review\n**Covers:** -\n' > "$REPO/docs/r-stuck.md"
# The Covers rewrite fails at its seam, as when its awk failed.
err=$(DAGENTS_FAIL_AT=ar-set-covers ar --session s-1 start --spec "$SPEC" --register docs/r-stuck.md --force 2>&1 >/dev/null)
check "start --register says when it cannot fill Covers" "$(grep -c 'could not set \*\*Covers:\*\*' <<<"$err"):$(grep -c '^\*\*Covers:\*\* -$' "$REPO/docs/r-stuck.md")" "1:1"
# --- clear checks whose prompt it stores (row 32) ---
ar --session s-1 attach --plan docs/plan.md
mkdir -p "$REPO/.dagents/handoff"
printf '# Handoff\n\n## Next session\n\nPaste as the first prompt:\n\n```\nResume `docs/other.md` with dagents:resume-execution.\n```\n' > "$REPO/.dagents/handoff/stored.md"
pending_before=$(field pending) resumes_before=$(field resumes)
ar --session s-1 clear >/dev/null 2>&1; status=$?
check "clear: another plan's prompt is refused, nothing booked" "$status:$(field pending):$(field resumes)" "4:$pending_before:$resumes_before"
printf '# Handoff\n\n## Next session\n\nPaste as the first prompt:\n\n```\nResume `docs/myplan.md` with dagents:resume-execution.\n```\n' > "$REPO/.dagents/handoff/stored.md"
ar --session s-1 clear >/dev/null 2>&1; status=$?
check "clear: a plan whose name only ends in this one's is another plan" "$status:$(field pending):$(field resumes)" "4:$pending_before:$resumes_before"
# --- clear reads the attached plan's handoff (spec A8) ---
printf '# P\n\n**Execution:** inline — `claude --model sonnet --effort high` — x\n\n## Task index\n\n1. One\n\n### Task 1: One\n\nBody.\n' > "$REPO/docs/wplan.md"
git -C "$REPO" add docs/wplan.md && git -C "$REPO" -c user.name=t -c user.email=t@example.invalid commit -qm wplan
ARW="$TMP/ar-wt"; git -C "$REPO" worktree add -q -b ar-wt "$ARW"
mkdir -p "$ARW/.dagents/sdd/wplan" "$ARW/.dagents/handoff" "$REPO/.dagents/sdd/wplan"
printf '# SDD ledger — plan: docs/wplan.md\nTask 1: in progress\n' > "$ARW/.dagents/sdd/wplan/progress.md"
printf '# Handoff\n\n## Next session\n\nPaste as the first prompt:\n\n```\nResume `docs/wplan.md` with dagents:resume-execution. From W.\n```\n' > "$ARW/.dagents/handoff/wplan.md"
printf '# Handoff\n\n## Next session\n\nPaste as the first prompt:\n\n```\nContinue `docs/wplan.md` with dagents:executing-plans. From the primary.\n```\n' > "$REPO/.dagents/handoff/wplan.md"
ar --session s-1 attach --plan docs/wplan.md
ar --session s-1 clear --phase >/dev/null 2>&1; status=$?
check "A8: clear in the primary reads the worktree's handoff" "$status:$(field resumePrompt)" "0:Resume \`docs/wplan.md\` with dagents:resume-execution. From W."
(cd "$ARW" && bash "$AR" --session s-1 clear --phase >/dev/null 2>&1); status=$?
check "A8: clear in the worktree reads its own handoff" "$status:$(field resumePrompt)" "0:Resume \`docs/wplan.md\` with dagents:resume-execution. From W."
ar --session s-1 attach --plan docs/plan.md
# --- clear: a handoff another live session holds (row 75) ---
live s-9; beat s-9
mkdir -p "$REPO/.dagents/handoff/claims"
printf 'session=s-9\nat=%s\n' "$(date +%s)" > "$REPO/.dagents/handoff/claims/plan"
CLAUDE_CODE_SESSION_ID=s-1 ar --session s-1 clear >/dev/null 2>"$TMP/err"; status=$?
check "clear: a handoff held by another live session stops with exit 5" \
  "$status:$(grep -c 'handoff plan is held by s-9' "$TMP/err"):$(field active)" "5:1:false"
rm -f "$REPO/.dagents/handoff/claims/plan"
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session s-1 attach --plan docs/plan.md
# s-1's run alone is active, as when the repository held one run.
for f in "$REPO"/.dagents/sdd/auto-run/*.json; do
  [ "$(jq -r '.session != "s-1" and .active == true' "$f")" = true ] || continue
  jq '.active = false | .stopped = "test: one run at a time here"' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
done
# --- stop --stale (row 33) ---
ar --session s-2 stop --stale >/dev/null 2>&1; status=$?
check "stop --stale: refused while the owner lives" "$status:$(field active)" "3:true"
beat s-1 100000
ar --session s-2 stop --stale >/dev/null 2>&1; status=$?
check "stop --stale: a dead owner's run stops" "$status:$(field active)" "0:false"
check "stop --stale: records when it stopped" "$(jq -r '"\(.stoppedAt | type):\(.stoppedKind)"' "$(run_state_file "$STATE_REPO")")" "string:null"
# A run started with --force between the check and the locked write is left
# alone: the fake flock swaps it in just before the lock is taken; with the
# lock directory, the test swaps it in at the lock-held pause, before the
# locked read.
ar --session s-1 start --spec "$SPEC" --register docs/r.md --force >/dev/null
beat s-1 100000
cp "$(run_state_file "$STATE_REPO")" "$TMP/fresh-run.json"
jq '.session = "s-3"' "$TMP/fresh-run.json" > "$TMP/swap.json"
beat s-3
if ! msys && command -v flock >/dev/null 2>&1; then
  printf '#!/usr/bin/env bash\n[ ! -f "%s" ] || mv -f "%s" "%s"\nexec flock "$@"\n' "$TMP/swap.json" "$TMP/swap.json" "$(run_state_file "$STATE_REPO")" > "$TMP/swap-flock"
  chmod +x "$TMP/swap-flock"
  DAGENTS_FLOCK="$TMP/swap-flock" ar --session s-2 stop --stale >/dev/null 2>&1; status=$?
else
  PD="$TMP/pause-swap"; mkdir -p "$PD"
  DAGENTS_PAUSE_AT=lock-held DAGENTS_PAUSE_DIR="$PD" ar --session s-2 stop --stale >/dev/null 2>&1 &
  held=$!
  for _ in $(seq 1 100); do [ -e "$PD/lock-held.reached" ] && break; sleep 0.1; done
  mv -f "$TMP/swap.json" "$(run_state_file "$STATE_REPO")"
  : > "$PD/lock-held.go"
  wait "$held"; status=$?
fi
check "stop --stale: a run that replaced the stale one meanwhile keeps running" "$status:$(field session):$(field active)" "3:s-3:true"

# --- stop --stale --dead, --run, --dry-run and stoppedBy (T3) ---
# Each row in its own repository; a run's owner beat is aged after its start.
T3N=0
t3_repo() { T3N=$((T3N + 1)); T3R="$TMP/t3-$T3N"; git init -q -b main "$T3R"; git -C "$T3R" commit -q --allow-empty -m init; }
t3() { (cd "$T3R" && bash "$AR" "$@"); }
t3_spec() { printf 'docs/dagents/specs/2026-12-04-%s-design.md' "$1"; }
t3_start() { beat "$1"; t3 --session "$1" start --spec "$(t3_spec "$1")" --isolation worktree >/dev/null 2>&1; }
t3_file() { run_state_file "$T3R" "$1"; }
t3_id() { run_state_id "$T3R" "$1"; }
t3_active() { jq -r '.active | tostring' < "$(t3_file "$1")" | tr -d '\r'; }
t3_unreadable() { printf 'abc\n' > "$HOME/.claude/dagents/sessions/cockpit/$1"; }
t3_ago() { local t=$(( $(date +%s) - $1 )); date -d "@$t" +%Y%m%d%H%M.%S 2>/dev/null || date -r "$t" +%Y%m%d%H%M.%S; }
t3_sums() { local f; for f in "$T3R"/.dagents/sdd/auto-run/*.json; do cksum < "$f"; done; }

# (a) --dead stops the dead owner's run alone; gone runs stay, each said
t3_repo
t3_start t3a-dead; t3_start t3a-gone; t3_start t3a-unread
beat t3a-dead 1800; beat t3a-gone 181; t3_unreadable t3a-unread
out=$(t3 --session t3-caller stop --stale --dead 2>/dev/null); st=$?
check "stop --stale --dead (a): stops the run whose owner is dead" \
  "$st|$(grep -cxF "auto-run: stopped $(t3_id t3a-dead) ($(t3_spec t3a-dead)) — owner session t3a-dead is gone (beat 30m old)" <<<"$out")|$(t3_active t3a-dead)" "0|1|false"
check "stop --stale --dead (a): a gone, not dead owner's runs stay active, each said" \
  "$(grep -cxF "auto-run: gone, not dead: $(t3_id t3a-gone) ($(t3_spec t3a-gone)) — owner session t3a-gone, beat 3m old" <<<"$out")|$(grep -cxF "auto-run: gone, not dead: $(t3_id t3a-unread) ($(t3_spec t3a-unread)) — owner session t3a-unread, beat unreadable" <<<"$out")|$(t3_active t3a-gone)|$(t3_active t3a-unread)" \
  "1|1|true|true"
t3_repo
t3_start t3a-only; beat t3a-only 181
err=$(t3 --session t3-caller stop --stale --dead 2>&1 >/dev/null); st=$?
check "stop --stale --dead (a): only a gone owner exits 3" "$st|$err|$(t3_active t3a-only)" "3|auto-run: no auto run has a gone owner|true"
out=$(t3 --session t3-caller stop --stale 2>/dev/null); st=$?
check "stop --stale (a): the plain stop takes the gone owner's run" \
  "$st|$(grep -cxF "auto-run: stopped $(t3_id t3a-only) ($(t3_spec t3a-only)) — owner session t3a-only is gone (beat 3m old)" <<<"$out")|$(t3_active t3a-only)" "0|1|false"

# (b) the caller's own run is never stopped, its owner dead or not
t3_repo
t3_start t3b-own; beat t3b-own 100000
t3 --session t3b-own stop --stale >/dev/null 2>&1; st1=$?
t3 --session t3b-own stop --stale --dead >/dev/null 2>&1; st2=$?
out=$(t3 --session t3b-own stop --stale --run "$(t3_id t3b-own)" 2>/dev/null); st3=$?
check "stop --stale (b): the caller's own run stays active" "$st1|$st2|$st3|$out|$(t3_active t3b-own)" "3|3|3||true"

# (c) --run takes only the runs it names
t3_repo
t3_start t3c-a; t3_start t3c-b; t3_start t3c-u
beat t3c-a 1800; beat t3c-b 1800; t3_unreadable t3c-u
out=$(t3 --session t3-caller stop --stale --run "$(t3_id t3c-a)" 2>/dev/null); st=$?
check "stop --stale --run (c): stops the named run and says nothing of another" \
  "$st|$(t3_active t3c-a)|$(t3_active t3c-b)|$(grep -c "$(t3_id t3c-b)" <<<"$out")|$(grep -c 't3c-b' <<<"$out")" "0|false|true|0|0"
out=$(t3 --session t3-caller stop --stale --run "$(t3_id t3c-u)" 2>/dev/null); st=$?
check "stop --stale --run (c): a named run whose beat is unreadable stays, said" \
  "$st|$(t3_active t3c-u)|$out" "3|true|auto-run: gone, not dead: $(t3_id t3c-u) ($(t3_spec t3c-u)) — owner session t3c-u, beat unreadable"

# (d) --dry-run says what it would do and changes nothing
t3_repo
t3_start t3d-dead; t3_start t3d-gone; t3_start t3d-unread
beat t3d-dead 1800; beat t3d-gone 181; t3_unreadable t3d-unread
before=$(t3_sums)
out=$(t3 --session t3-caller stop --stale --dead --dry-run 2>/dev/null); st=$?
check "stop --stale --dead --dry-run (d): would stop the dead owner's run, says the gone ones" \
  "$st|$(grep -cxF "auto-run: would stop $(t3_id t3d-dead) ($(t3_spec t3d-dead)) — owner session t3d-dead is gone (beat 30m old)" <<<"$out")|$(grep -c '^auto-run: gone, not dead: ' <<<"$out")|$(grep -c '^auto-run: stopped ' <<<"$out")" "0|1|2|0"
out=$(t3 --session t3-caller stop --stale --dry-run 2>/dev/null); st=$?
check "stop --stale --dry-run (d): would stop every gone owner's run" \
  "$st|$(grep -cxF "auto-run: would stop $(t3_id t3d-gone) ($(t3_spec t3d-gone)) — owner session t3d-gone is gone (beat 3m old)" <<<"$out")|$(grep -c '^auto-run: would stop ' <<<"$out")" "0|1|3"
check "stop --stale --dry-run (d): every run file is byte-identical" "$(t3_sums)" "$before"

# (e) the stopper is recorded, and resume clears it
t3_repo
t3_start t3e-own; beat t3e-own 1800
t3 --session s-abcdef12xyz stop --stale >/dev/null 2>&1; st=$?
f=$(t3_file t3e-own)
reason="owner session t3e-own is gone (beat 30m old; stopped by session s-abcdef)"
check "stop --stale (e): the reason and stoppedBy name the stopping session" \
  "$st|$(jq -r '"\(.stopped)|\(.stoppedBy)"' < "$f" | tr -d '\r')" "0|$reason|s-abcdef12xyz"
beat t3e-new
t3 --session t3e-new resume --run "$(t3_id t3e-own)" >/dev/null 2>&1; st=$?
check "stop --stale (e): resume clears stoppedBy" "$st|$(jq -r '"\(.active)|\(has("stoppedBy"))"' < "$f" | tr -d '\r')" "0|true|false"

# (f) no beat, no transcript: an orphan run file a day old is dead
t3_repo
t3_start t3f-old; t3_start t3f-new
rm -f "$HOME/.claude/dagents/sessions/cockpit/t3f-old" "$HOME/.claude/dagents/sessions/cockpit/t3f-new"
touch -t "$(t3_ago $(( 25 * 3600 )))" "$(t3_file t3f-old)"
touch -t "$(t3_ago 300)" "$(t3_file t3f-new)"
out=$(t3 --session t3-caller stop --stale --dead 2>/dev/null); st=$?
check "stop --stale --dead (f): a 25 h orphan run file stops, a 5 min one stays" \
  "$st|$(t3_active t3f-old)|$(t3_active t3f-new)|$(grep -c 'is gone (orphan run file)' <<<"$out")" "0|false|true|1"

# (g) a --run ID that names no run says so, apart from a run with no gone owner
t3_repo
t3_start t3g-live
err=$(t3 --session t3-caller stop --stale --run no-such-run 2>&1 >/dev/null); st=$?
check "stop --stale --run (g): an id that names no run is said" \
  "$st|$(grep -cxF 'auto-run: no auto run no-such-run here' <<<"$err")|$(t3_active t3g-live)" "3|1|true"
err=$(t3 --session t3-caller stop --stale --run "$(t3_id t3g-live)" 2>&1 >/dev/null); st=$?
check "stop --stale --run (g): a named run with a live owner says only the plain line" \
  "$st|$err" "3|auto-run: no auto run has a gone owner"

# (h) with no calling session the reason names no stopper and stoppedBy stays unset
t3_repo
t3_start t3h-own; beat t3h-own 1800
t3 stop --stale >/dev/null 2>&1; st=$?
check "stop --stale (h): no calling session, no stopper in the reason or stoppedBy" \
  "$st|$(jq -r '"\(.stopped)|\(has("stoppedBy"))"' < "$(t3_file t3h-own)" | tr -d '\r')" "0|owner session t3h-own is gone (beat 30m old)|false"


# --- every suite that runs the run-control scripts names its own session ---
# A subagent's shell carries the controller's CLAUDE_CODE_SESSION_ID, so a
# suite run there that leaves it set binds to the live auto run. A line runs a
# script when the path follows bash, "$, $ or starts a command; a line that
# only names it in quoted text, as a grep needle does, is not a match.
names='(context-size|auto-run|task-brief|review-package|repo-audit)([^[:alnum:]-]|$)'
runs='(bash[[:space:]]+|"\$|\$)[^[:space:]'"'"'`]*scripts/'"$names"'|(^|[;&|(])[[:space:]]*"?(\./)?scripts/'"$names"
sources='(^|[[:space:];&(])(\.|source)[[:space:]]+[^[:space:]]*scripts/lib/(auto-run|context)\.sh'
is_run() { grep -Eq "$runs|$sources" <<<"$1" && echo run || echo no; }
check "scan: bash and a path variable is a run" "$(is_run 'out=$(bash "$P/scripts/task-brief" docs/plan.md 1)')" "run"
check "scan: a path kept in a variable is a run" "$(is_run 'AR="$HERE/../../plugins/dagents/scripts/auto-run"')" "run"
check "scan: a command that starts with the path is a run" "$(is_run '(cd "$REPO" && scripts/context-size --final)')" "run"
check "scan: sourcing context.sh is a run" "$(is_run '. "$HERE/../../plugins/dagents/scripts/lib/context.sh"')" "run"
check "scan: a grep needle is not a run" "$(is_run "names \"x\" \"\$F\" '\`scripts/auto-run switch\` and end the turn'")" "no"
check "scan: another script of a similar name is not a run" "$(is_run 'bash "$P/scripts/auto-run-probe"')" "no"
named() { # named <suite> <variable>: the suite sets it with export or unsets it
  grep -Eq "^[[:space:]]*(export[[:space:]](.*[[:space:]])?$2=|unset[[:space:]](.*[[:space:]])?$2([;[:space:]]|\$))" "$1"
}
printf 'export AR_SESSION\n' > "$TMP/bare.sh"
check "scan: a bare export leaves the inherited value" "$(named "$TMP/bare.sh" AR_SESSION && echo named || echo unnamed)" "unnamed"
printf 'export X=1 AR_SESSION=t\n' > "$TMP/set.sh"
check "scan: an export that assigns names the variable" "$(named "$TMP/set.sh" AR_SESSION && echo named || echo unnamed)" "named"
printf 'unset X AR_SESSION\n' > "$TMP/unset.sh"
check "scan: an unset names the variable" "$(named "$TMP/unset.sh" AR_SESSION && echo named || echo unnamed)" "named"
found="" unnamed=""
for suite in "$HERE"/*.sh; do
  lines=$(grep -E "$runs|$sources" "$suite") || continue
  found="$found $(basename "$suite")"
  named "$suite" AR_SESSION && named "$suite" CLAUDE_CODE_SESSION_ID && continue
  # Or every such line passes both on its command line.
  [ -n "$(grep -v 'AR_SESSION=' <<<"$lines"; grep -v 'CLAUDE_CODE_SESSION_ID=' <<<"$lines")" ] || continue
  unnamed="$unnamed $(basename "$suite")"
done
check "scan: this suite is found" "$(case "$found " in *" auto-run.test.sh "*) echo found ;; *) echo missed ;; esac)" "found"
check "every suite that runs the run-control scripts sets or unsets both session variables" "${unnamed# }" ""

# --- keyed handoffs: the clear reads the run's own (spec A13), a held claim
# stops the run (A21, C16) ---
SA=abcdef01-0000-4000-8000-000000000001 OTHER=fedcba98-0000-4000-8000-000000000002
khandoff() { # khandoff <file> <session> <prompt>
  mkdir -p "${1%/*}"
  printf '# Handoff\n\n## Next session\n\n**Status:** s\n**Next:** n\n\nLaunch in `/work`:\n\n```\nclaude --model opus --effort high\n```\n\nPaste as the first prompt:\n\n```\n%s\n```\n<!-- next-step: kind=adhoc key=%s session=%s done=0 closed=0 subject=- at=%s -->\n' \
    "$3" "$(basename "$1" .md)" "$2" "$(date +%s)" > "$1"
}
REPO="$TMP/keyed"; git init -q -b main "$REPO"; printf '.dagents/\n' > "$REPO/.gitignore"
mkdir -p "$REPO/docs"; printf '# K\n\n### Task 1: One\n' > "$REPO/docs/k.md"
git -C "$REPO" add -A && git -C "$REPO" commit -qm init
STATE_REPO="$REPO"
# clear_reads_keyed_plan_handoff
ar --session "$SA" start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session "$SA" attach --plan docs/k.md
target=$(cd "$REPO" && bash "$HERE/../../plugins/dagents/scripts/next-step" --target docs/k.md)
khandoff "$target" "$SA" "Resume docs/k.md (KEYED-PLAN-PROMPT)."
khandoff "$REPO/.dagents/handoff/adhoc-abcdef01.md" "$SA" "NEWER-ADHOC-PROMPT"
touch -d '1 hour ago' "$target"
ar --session "$SA" clear --phase; status=$?
check "A13: with a plan, clear reads the next-step --target file" "$status:$(field resumePrompt)" "0:Resume docs/k.md (KEYED-PLAN-PROMPT)."
# clear_without_plan_reads_owner_handoff
ar --session "$SA" start --spec "$SPEC" --register docs/r.md --force >/dev/null
rm -f "$target"
touch -d '1 hour ago' "$REPO/.dagents/handoff/adhoc-abcdef01.md"
khandoff "$REPO/.dagents/handoff/adhoc-fedcba98.md" "$OTHER" "OTHER-SESSION-PROMPT"
ar --session "$SA" clear --phase; status=$?
check "A13: without a plan, clear reads the handoff whose marker names the owner" "$status:$(field resumePrompt)" "0:NEWER-ADHOC-PROMPT"
rm -f "$REPO/.dagents/handoff/adhoc-abcdef01.md"
ar --session "$SA" start --spec "$SPEC" --register docs/r.md --force >/dev/null
ar --session "$SA" clear --phase >/dev/null 2>&1; status=$?
check "A13: another session's handoff is never read" "$status:$(field pending)" "1:null"
# held_claim_stops_run
beat "$OTHER"
mkdir -p "$REPO/.dagents/handoff/claims"
printf 'session=%s\nat=%s\n' "$OTHER" "$(date +%s)" > "$REPO/.dagents/handoff/claims/adhoc-fedcba98"
ar --session "$SA" start --spec "$SPEC" --register docs/r.md --force >/dev/null
out=$(cd "$REPO" && CLAUDE_CODE_SESSION_ID=$SA AR_SESSION=$SA bash "$HERE/../../plugins/dagents/scripts/handoff" claim "$REPO/.dagents/handoff/adhoc-fedcba98.md" 2>&1); status=$?
check "A21: handoff claim of a live-held key exits 3" "$status" "3"
check "A21: and stops the run with the key and holder" "$(field active):$(field stopped)" "false:handoff adhoc-fedcba98 is held by fedcba98"
printf 'session=%s\nat=%s\n' "$OTHER" "$(date +%s)" > "$REPO/.dagents/handoff/claims/adhoc-abcdef01"
ar --session "$SA" start --spec "$SPEC" --register docs/r.md --force >/dev/null
out=$(cd "$REPO" && CLAUDE_CODE_SESSION_ID=$SA AR_SESSION=$SA bash "$HERE/../../plugins/dagents/scripts/next-step" --adhoc --phase build --next x 2>&1); status=$?
check "A21: next-step on a live-held key exits 7" "$status" "7"
check "A21: and stops the run with the key and holder" "$(field active):$(field stopped)" "false:handoff adhoc-abcdef01 is held by fedcba98"

# --- resume: each case in its own repository on branch b, based on main ---
PROOT="$(cd "$HERE/../../plugins/dagents" && pwd)"
PVERSION=$(jq -r .version < "$PROOT/.claude-plugin/plugin.json" | tr -d '\r')
rs_repo() { # rs_repo DIR
  git init -q -b main "$1"
  git -C "$1" commit -q --allow-empty -m init
  git -C "$1" switch -q -c b
  mkdir -p "$1/.dagents/sdd"
}
rs_state() { # rs_state DIR FILTER — a run of session s1, changed by FILTER
  jq -n --arg spec "$SPEC" '{active: true, session: "s1", rebind: true, stopped: null, startedAt: "2026-01-01T00:00:00Z",
    spec: $spec, plan: "docs/p.md", register: "docs/r.md", base: "main", phase: "execute", regime: "normal",
    pending: "compact", resumePrompt: "p", launch: {at: 1}, failures: 1, compactions: 7, resumes: 2, decisions: [],
    rulings: [], setupDue: false, stalls: 3, stalledAt: "2026-01-01T00:00:00Z", compactionsSinceTask: 2, apiErrors: 4,
    isolation: "in-place", branch: "b", branchBase: null, carried: null} | '"$2" > "$(run_state_file "$1")"
}
rs() { local d=$1; shift; beat "$2"; (cd "$d" && bash "$AR" "$@"); }
rs_resume() { # rs_resume DIR [ARGS…] — resume from s2 with a live beat; sets status, out and err
  beat s2
  out=$(cd "$1" && bash "$AR" --session s2 resume "${@:2}" 2>"$TMP/err"); status=$?
}
reason() { [ -s "$TMP/err" ] && echo said || echo silent; }

# --- resume_reactivates ---
D="$TMP/rs1"; rs_repo "$D"; rs_state "$D" .
rs "$D" --session s1 stop --reason x >/dev/null 2>&1
rs_resume "$D"
check "resume_reactivates: exit 0" "$status" "0"
check "resume_reactivates: prints the status line" "$(grep -c '^auto run: execute — ' <<<"$out")" "1"
check "resume_reactivates: the run is kept and bound to s2" \
  "$(jq -c '[.active, .session, .phase, .base, .plan, .register, .isolation, .compactions, .branch]' "$(run_state_file "$D")")" \
  '[true,"s2","execute","main","docs/p.md","docs/r.md","in-place",7,"b"]'
check "resume_reactivates: the cap counters reset" \
  "$(jq -c '[.stalls, .resumes, .failures, .apiErrors, .compactionsSinceTask, .stalledAt, .pending, .resumePrompt, .launch, .rebind, .stopped]' "$(run_state_file "$D")")" \
  '[0,0,0,0,0,null,null,null,null,false,null]'
check "resume_reactivates: the stop moves to stopHistory" \
  "$(jq -c '[(.stopHistory | length), .stopHistory[0].reason, (.stopHistory[0].at | type), (.stopHistory[0].resumedAt | type)]' "$(run_state_file "$D")")" \
  '[1,"x","string","string"]'
check "resume_reactivates: the calling plugin's version and root" \
  "$(jq -r '"\(.version) \(.root)"' "$(run_state_file "$D")")" "$PVERSION $PROOT"

# --- resume_refusals ---
D="$TMP/rs2"; rs_repo "$D"; rs_state "$D" .
rs_resume "$D"
check "resume_refusals: an active run: exit 4 with the reason" "$status:$(reason)" "4:said"
rs_state "$D" '.active = false'
rs_resume "$D"
check "resume_refusals: a finished run: exit 4 with the reason" "$status:$(reason)" "4:said"
rs_state "$D" .
git -C "$D" switch -q main
rs "$D" --session s1 task-complete >/dev/null 2>&1
check "resume_refusals: a task completed on the base records a guard stop" "$(jq -r .stoppedKind "$(run_state_file "$D")")" "guard"
git -C "$D" switch -q b
rs_resume "$D"
check "resume_refusals: a guard stop: exit 4 with the reason" "$status:$(reason)" "4:said"
rs_state "$D" '.active = false | .stopped = "a task was completed on the run'"'"'s base branch"'
rs_resume "$D"
check "resume_refusals: an older guard stop, by its reason: exit 4" "$status:$(reason)" "4:said"
rs_state "$D" '.active = false | .stopped = "x" | .branch = "gone"'
rs_resume "$D"
check "resume_refusals: the run's branch is gone: exit 4 with the reason" "$status:$(reason)" "4:said"
rs_state "$D" '.active = false | .stopped = "carried path c was committed" | .stoppedKind = "carried"'
rs_resume "$D"
check "resume_refusals: a carried stop: exit 4 with the reason" "$status:$(reason)" "4:said"
rs_state "$D" '.active = false | .stopped = "x" | .phase = "plan" | .carried = ["c.txt"]'
jq --arg bb "$(git -C "$D" rev-parse HEAD)" '.branchBase = $bb' "$(run_state_file "$D")" > "$TMP/st" && mv "$TMP/st" "$(run_state_file "$D")"
printf 'c\n' > "$D/c.txt"; git -C "$D" add c.txt; git -C "$D" commit -q -m c
rs_resume "$D"
check "resume_refusals: a carried path committed since the stop: exit 4 with the reason" "$status:$(reason)" "4:said"
git -C "$D" rm -q c.txt; git -C "$D" commit -q -m 'revert c'
rs_resume "$D"
check "resume_refusals: a carried path committed then reverted: exit 4 with the reason" "$status:$(reason)" "4:said"
D="$TMP/rs4"; rs_repo "$D"
rs_state "$D" '.active = false | .stopped = "x" | .phase = "plan" | .carried = ["c.txt"]'
jq --arg bb "$(git -C "$D" rev-parse HEAD)" '.branchBase = $bb' "$(run_state_file "$D")" > "$TMP/st" && mv "$TMP/st" "$(run_state_file "$D")"
git -C "$D" switch -q -c side; printf 's\n' > "$D/s.txt"; git -C "$D" add s.txt; git -C "$D" commit -q -m s
git -C "$D" switch -q b; git -C "$D" merge -q --no-ff --no-commit side
printf 'c\n' > "$D/c.txt"; git -C "$D" add c.txt; git -C "$D" commit -q -m merge
rs_resume "$D"
check "resume_refusals: a carried path changed only in a merge commit: exit 4 with the reason" "$status:$(reason)" "4:said"
D="$TMP/rs3"; rs_repo "$D"; git -C "$D" switch -q main
git -C "$D" worktree add -q "$TMP/rs3-wt" -b w
rs_state "$D" '.active = false | .stopped = "x" | .isolation = "worktree" | .branch = null'
git -C "$D" worktree remove --force "$TMP/rs3-wt"
rs_resume "$D"
check "resume_refusals: a worktree run whose worktree is gone: exit 4 with the reason" "$status:$(reason)" "4:said"
(cd "$D" && bash "$AR" --session s9 resume) >/dev/null 2>&1; status=$?
check "resume_refusals: no live beat: exit 2" "$status" "2"

# --- resume_early_phase ---
D="$TMP/rs4"; rs_repo "$D"; git -C "$D" switch -q main
rs_state "$D" '.active = false | .stopped = "x" | .isolation = "worktree" | .branch = null | .phase = "plan" | .plan = null'
rs_resume "$D"
check "resume_early_phase: a worktree run stopped in the plan phase resumes from the primary" "$status" "0"
D="$TMP/rs5"; rs_repo "$D"
rs_state "$D" '.active = false | .stopped = "x" | .phase = "spec" | .plan = null | .branch = "gone"'
rs_resume "$D"
check "resume_early_phase: an in-place run stopped in the spec phase resumes without its branch" "$status" "0"
D="$TMP/rs6"; rs_repo "$D"; git -C "$D" switch -q main
W="$TMP/rs6-wt"; git -C "$D" worktree add -q "$W" -b w
mkdir -p "$W/docs"; printf '# W\n' > "$W/docs/wplan.md"
rs_state "$D" '.active = false | .stopped = "x" | .isolation = "worktree" | .branch = null | .plan = "docs/wplan.md"'
# Its home is the primary until Setup records a workspace, so W names it by id.
rs_resume "$W" --run legacy
check "resume_early_phase: a worktree run stopped before its ledger exists resumes from its worktree" \
  "$status:$(jq -r .active "$(run_state_file "$D")")" "0:true"

# --- one plugin version per run: copies of this plugin at other roots ---
vcopy() { # vcopy DIR VERSION — this plugin's scripts, agents and manifest at DIR, with VERSION
  mkdir -p "$1/.claude-plugin"
  cp -R "$PROOT/scripts" "$PROOT/reference" "$PROOT/agents" "$PROOT/criteria" "$PROOT/config" "$1/"
  jq --arg v "$2" '.version = $v' < "$PROOT/.claude-plugin/plugin.json" > "$1/.claude-plugin/plugin.json"
}
vcopy "$TMP/R2" 5.2.0
vcopy "$TMP/R3" 5.1.1
R2=$(cd "$TMP/R2" && pwd) R3=$(cd "$TMP/R3" && pwd)
printf '%s\n' '#!/usr/bin/env bash' 'echo "codex-gate usable=false reason=off review=false lane=false resets_at=- source=cache"' > "$TMP/gate-stub"
vrepo() { # vrepo DIR [FILTER] — a repository on branch b with a two-task plan and a run of s1 recorded at 5.1.1 in R1
  rs_repo "$1"
  mkdir -p "$1/docs"
  {
    printf '# V\n\n**Goal:** v.\n\n**Execution:** subagent — `claude --model sonnet --effort high` — v\n\n'
    printf '## Global Constraints\n\n- None.\n\n## Contracts\n\n- None.\n'
    for t in 1 2; do
      printf '\n### Task %s: t%s\n\n**Implementer:** dagents:impl-sonnet-low\n**Evaluation:** files 0 - spec 0 - coupling 0 - risk 0 = 0\n\nBody.\n' "$t" "$t"
    done
  } > "$1/docs/p.md"
  git -C "$1" add docs/p.md && git -C "$1" commit -q -m plan
  rs_state "$1" '.pending = null | .launch = null | .stalls = 0 | .compactionsSinceTask = 0 | .version = "5.1.1" | .root = "R1"'
  [ -z "${2:-}" ] || { jq "$2" "$(run_state_file "$1")" > "$TMP/st" && mv "$TMP/st" "$(run_state_file "$1")"; }
}
vcall() { # vcall DIR ROOT SCRIPT ARGS… — sets out and the count of warnings on stderr
  local d=$1 root=$2 script=$3
  shift 3
  beat s1
  out=$(cd "$d" && CLAUDE_CODE_SESSION_ID=s1 DAGENTS_CODEX_SESSION_DIR="$TMP/sessions" TASK_STEP_CODEX_GATE="$TMP/gate-stub" \
    bash "$root/scripts/$script" "$@" 2>"$TMP/verr")
  warned=$(grep -c '^auto run: plugin version mismatch' "$TMP/verr")
}
WARN="auto run: plugin version mismatch — run 5.1.1 at R1, this call 5.2.0 at $R2"

# --- version_mismatch_warns_once ---
D="$TMP/v1"; vrepo "$D"
vcall "$D" "$R2" task-step start docs/p.md 1
check "version_mismatch_warns_once: task-step start warns once" "$warned" "1"
check "version_mismatch_warns_once: task-step start opened the task" "$(grep -c '^Task 1: ' "$D/.dagents/sdd/p/progress.md" 2>/dev/null)" "1"
check "version_mismatch_warns_once: the warning names both versions and roots" "$(grep '^auto run: plugin' "$TMP/verr")" "$WARN"
check "version_mismatch_warns_once: the first mismatch is recorded" \
  "$(jq -c '[.mismatch.run, .mismatch.root, .mismatch.call, .mismatch.callRoot, (.mismatch.at | type)]' "$(run_state_file "$D")")" \
  "[\"5.1.1\",\"R1\",\"5.2.0\",\"$R2\",\"string\"]"
first_at=$(jq -r .mismatch.at "$(run_state_file "$D")")
vcall "$D" "$R2" auto-run status
check "version_mismatch_warns_once: a direct auto-run call warns once" "$warned" "1"
check "version_mismatch_warns_once: a later call keeps the first record" "$(jq -r .mismatch.at "$(run_state_file "$D")")" "$first_at"
vcall "$D" "$R2" task-brief docs/p.md 2
check "version_mismatch_warns_once: task-brief for task 2 warns once" "$warned" "1"
vcall "$D" "$R2" auto-run stop --reason x
check "version_mismatch_warns_once: stop does not check" "$warned" "0"

# --- same_version_other_root_silent ---
D="$TMP/v2"; vrepo "$D"
vcall "$D" "$R3" task-step start docs/p.md 1
check "same_version_other_root_silent: task-step start prints nothing" "$warned" "0"
vcall "$D" "$R3" auto-run status
check "same_version_other_root_silent: auto-run status prints nothing" "$warned" "0"
check "same_version_other_root_silent: no mismatch recorded" "$(jq -r 'has("mismatch")' "$(run_state_file "$D")")" "false"

# --- legacy_run_skips ---
D="$TMP/v3"; vrepo "$D" 'del(.version, .root)'
vcall "$D" "$R2" auto-run status
check "legacy_run_skips: a run with no version prints nothing" "$warned" "0"
check "legacy_run_skips: and records nothing" "$(jq -r 'has("mismatch")' "$(run_state_file "$D")")" "false"

# --- api_error_counts_apart ---
D="$TMP/ae1"; rs_repo "$D"; rs_state "$D" '.pending = null | .stalls = 1 | .apiErrors = 0'
AES_REPO="$D"
for i in 1 2 3 4 5 6 7 8 9; do rs "$D" --session s1 api-error >/dev/null 2>&1; done
check "api_error_counts_apart: nine API errors count 9, apart from stalls, and the run goes on" \
  "$(jq -c '[.apiErrors, .stalls, .active]' "$(run_state_file "$AES_REPO")")" '[9,1,true]'
rs "$D" --session s1 api-error >/dev/null 2>&1; status=$?
check "api_error_counts_apart: the tenth exits 5 and stops the run" "$status:$(jq -c '[.active, .stopped]' "$(run_state_file "$AES_REPO")")" '5:[false,"10 API errors in a row"]'
rs_state "$D" '.pending = null | .apiErrors = 4'
rs "$D" --session s1 api-error --clear >/dev/null 2>&1; status=$?
check "api_error_counts_apart: --clear resets the count" "$status:$(jq -r .apiErrors "$(run_state_file "$AES_REPO")")" "0:0"
rs_state "$D" '.pending = null | .apiErrors = 4'
rs "$D" --session s1 task-complete >/dev/null 2>&1
check "api_error_counts_apart: task-complete resets the count" "$(jq -r .apiErrors "$(run_state_file "$AES_REPO")")" "0"

# --- counters_after_events ---
D="$TMP/ct1"; rs_repo "$D"
rs_state "$D" '.pending = null | .compactions = 0 | .stalls = 0 | .apiErrors = 0 | .compactionsSinceTask = 0 | del(.totals)'
CTS_REPO="$D"
rs "$D" --session s1 compacted --seconds 120 >/dev/null 2>&1
rs "$D" --session s1 stalled >/dev/null 2>&1
rs "$D" --session s1 api-error >/dev/null 2>&1
for t in holds reconcilePrompts panelFailures; do rs "$D" --session s1 total "$t" >/dev/null 2>&1; done
rs "$D" --session s1 task-complete >/dev/null 2>&1
rs "$D" --session s1 stop --reason x >/dev/null 2>&1
rs_resume "$D"
check "counters_after_events: resumed" "$status" "0"
out=$(rs "$D" --session s2 counters 2>&1); status=$?
check "counters_after_events: task-complete and resume keep the totals" "$status:$out" "0:compactions: 1 (120 s)
holds: 1
stalls: 1
API errors: 1
reconcile prompts: 1
panel failures: 1"
jq '.mismatch = {run: "5.1.1", root: "R1", call: "5.2.0", callRoot: "R2", at: "2026-01-01T00:00:00Z"}' "$(run_state_file "$CTS_REPO")" > "$TMP/st" && mv "$TMP/st" "$(run_state_file "$CTS_REPO")"
check "counters_after_events: a recorded mismatch adds the version line" \
  "$(rs "$D" --session s2 counters 2>&1 | sed -n '7,$p')" "version mismatch: 5.1.1 at R1 vs 5.2.0 at R2"
err=$(rs "$D" --session s9 counters 2>&1 >/dev/null); status=$?
check "counters_after_events: counters from a session that owns no run exits 3" "$status|$err" "3|auto-run: no auto run in this checkout"
rs "$D" --session s2 stop --reason y >/dev/null 2>&1
rs "$D" --session s2 total holds >/dev/null 2>&1
check "counters_after_events: total leaves a stopped run as it is" "$(jq -r .totals.holds "$(run_state_file "$CTS_REPO")")" "1"
rs "$D" --session s2 total bogus >/dev/null 2>&1; status=$?
check "counters_after_events: an unknown total is a usage error" "$status" "2"
fi

# --- cd-prefix --dir (the Resume button's prompt) ---
. "$HERE/../../plugins/dagents/scripts/lib/native-path.sh"
# gtop DIR — git's top level of DIR, the form cd-prefix prints.
gtop() { dr_native_path "$(git -C "$1" rev-parse --show-toplevel | tr -d '\r')"; }
cdp() { # cdp DIR ARGS… — auto-run from DIR: sets out, st and err
  [ "${2:-}" != --session ] || beat "$3"
  out=$(cd "$1" && bash "$AR" "${@:2}" 2>"$TMP/cdp.err"); st=$?
  err=$(cat "$TMP/cdp.err")
}
named() { case $err in *"$1 is not a checkout of"*) echo named ;; *) printf '%s' "$err" ;; esac; }
cdrec() { jq -n --arg c "$TMP/cd-start" '{cwd: $c}' > "$HOME/.claude/dagents/sessions/by-id/$1.json"; }
# K3's fixtures: R a repository with linked worktrees W and Q outside the
# starting directory, S a second repository, P a plain directory, L a symlink
# to W, and G a directory shipped in a clone that poses as a git dir.
R="$TMP/cd-r" S="$TMP/cd-s" W="$TMP/cd-w" Q="$TMP/cd q'x" P="$TMP/cd-other" L="$TMP/a b && c" GS="$TMP/gsrc" GC="$TMP/gclone"
for r in "$R" "$S"; do git init -q -b main "$r"; git -C "$r" commit -q --allow-empty -m init; done
git -C "$R" worktree add -q -b cd-w "$W"
git -C "$R" worktree add -q -b cd-q "$Q"
CDREC="$HOME/.claude/dagents/sessions/by-id/s-cd.json"
mkdir -p "$TMP/cd-start/sub" "$W/sub" "$P" "${CDREC%/*}"
git init -q -b main "$GS"
mkdir -p "$GS/g"
printf 'ref: refs/heads/main\n' > "$GS/g/HEAD"
printf '../.git\n' > "$GS/g/commondir"
printf '[core]\n\tworktree = .\n' > "$GS/g/config.worktree"
git -C "$GS" add g && git -C "$GS" commit -qm g
git clone -q "$GS" "$GC"
git -C "$GC" config extensions.worktreeConfig true
cdrec s-cd
cdp "$R" --session s-cd cd-prefix --dir "$W"; out1=$out s1=$st
cdp "$R" --session s-cd cd-prefix --dir "$TMP/cd-start/sub"; out2=$out s2=$st
cdp "$R" --session s-cd cd-prefix --dir "$Q"; out3=$out s3=$st
rm -f "$CDREC"
cdp "$R" --session s-cd cd-prefix --dir "$W"; out4=$out s4=$st
qt=$(gtop "$Q")
check "cd-prefix: --dir outside the starting directory is named, inside it is not, a quote is escaped, no record names nothing" \
  "$out1|$s1|$out2|$s2|$out3|$s3|$out4|$s4" "cd '$(gtop "$W")' && |0||0|cd '${qt%/*}/cd q'\\''x' && |0||0"
(cd "$TMP/cd-start" && bash "$AR" --session s-cd cd-prefix --dir >/dev/null 2>&1); s5=$?
check "cd-prefix: --dir with no directory is a usage error" "$s5" "2"

cdrec s-cd
got=""
for d in "$P" "$S" "$W/sub"; do
  cdp "$R" --session s-cd cd-prefix --dir "$d"
  got+="[$out|$st|$(named "$d")]"
done
check "cd-prefix --dir: refusals" "$got" "[|4|named][|4|named][|4|named]"
cdp "$R" --session s-cd cd-prefix --dir "$P/e$(printf '\033')[2Jx"
check "cd-prefix --dir: a refusal names the path with its control characters made spaces" \
  "$out|$st|$(named "$P/e [2Jx")|$(grep -c $'\033' <<<"$err")" "|4|named|0"
# G's top is itself and its common dir the clone's, so only the git-dir test
# can refuse it.
poses=$( { [ "$(git -C "$GC/g" rev-parse --show-toplevel | tr -d '\r')" -ef "$GC/g" ] \
  && [ "$(git -C "$GC/g" rev-parse --path-format=absolute --git-common-dir | tr -d '\r')" -ef "$GC/.git" ]; } 2>/dev/null && echo poses)
cdp "$GC" --session s-cd cd-prefix --dir "$GC/g"
check "cd-prefix --dir: a shipped git dir is refused by the git-dir test" "$poses|$out|$st|$(named "$GC/g")" "poses||4|named"
if ln -s "$W" "$L" 2>/dev/null && [ -L "$L" ]; then
  cdp "$R" --session s-cd cd-prefix --dir "$L"
  check "cd-prefix --dir: a symlink names the real top" "$out|$st" "cd '$(gtop "$W")' && |0"
else
  printf 'skip - cd-prefix --dir: a symlink needs a symlink this system does not make\n'
fi
cdp "$TMP" --session s-cd cd-prefix --dir "$W"
check "cd-prefix --dir: no repository" "$out|$st|$err" "|4|auto-run: no repository to check $W against"
rm -f "$CDREC"
# dagents finds a session's run only in the working directory's repository, so
# each half runs where its run lives.
cdws() { # cdws REPO SESSION — SESSION's run in REPO, its workspace W
  local f
  cdrec "$2"
  cdp "$1" --session "$2" start --spec "$SPEC"
  f=$(run_state_file "$1" "$2")
  jq --arg w "$W" '.workspace = $w' < "$f" > "$TMP/cdws" && mv "$TMP/cdws" "$f"
}
cdws "$S" s-cds
cdp "$S" --session s-cds cd-prefix; o1=$out s1=$st e1=$(named "$W")
cdws "$R" s-cdr
cdp "$R" --session s-cdr cd-prefix; o2=$out s2=$st
check "cd-prefix: no --dir checks the working directory's repository" "$o1|$s1|$e1|$o2|$s2" "|4|named|cd '$(gtop "$W")' && |0"

# --- The Node checks of the retired node-port-auto-run suite, on their own HOME ---
printf '%s %s\n' "$pass" "$((fail + 1))" > "$TMP/np.counts"
(
  NP="$TMP/np"
  mkdir -p "$NP/home"
  export HOME="$NP/home"
  unset DAGENTS_NOW DAGENTS_PAUSE_AT DAGENTS_PAUSE_DIR AR_VERSION_CHECKED AR_NO_BUDGET_LINE
  AR="$HERE/../../plugins/dagents/scripts/auto-run"
  SPEC=docs/dagents/specs/2026-10-13-widget-design.md
  np_beat() {
    local f
    f="$HOME/.claude/dagents/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
    mkdir -p "$(dirname "$f")"
    printf '%s\n' "${DAGENTS_NOW:-$(date +%s)}" > "$f"
  }
  np_repo() { git init -q -b main "$1" && git -C "$1" commit -q --allow-empty -m init; }
  np_ar() { # np_ar DIR ARG… — one call: stdout, stderr and exit in $NP/{out,err,rc}
    (cd "$1" && bash "$AR" "${@:2}" > "$NP/out" 2> "$NP/err")
    printf '%s' "$?" > "$NP/rc"
  }
  np_step() { # np_step DIR ARG… — a fixture step
    (cd "$1" && bash "$AR" "${@:2}" >/dev/null 2>&1)
  }
  np_start() { np_beat "$2"; np_step "$1" --session "$2" start --spec "$SPEC"; }

  REPO="$NP/repo" OTHER="$NP/other" STOPPED="$NP/stopped"
  np_repo "$REPO"
  np_start "$REPO" s-1
  check "fixture: s-1's run is active" "$(_rs_field "$(run_state_file "$REPO" s-1)" active)" true
  git -C "$REPO" worktree add -q -b side "$NP/side"
  np_repo "$OTHER"
  np_start "$OTHER" s-2
  for s in s-1 s-2; do np_beat "$s"; done
  np_ar "$REPO" --session s-1 status
  check "status, bound run: one line" "$(grep -c . "$NP/out")" 1
  np_ar "$NP/side" --session s-1 status
  check "status, bound run from a linked worktree: answered" "$(cat "$NP/rc")" 0
  np_ar "$REPO" --session s-2 status
  check "status, run in another repository: not bound here" "$(cat "$NP/rc")" 3

  (cd "$REPO" && bash "$AR" --session s-1 status 2> "$NP/epipe.err" | :)
  check "status, a reader that closes early: nothing on stderr" "$(cat "$NP/epipe.err")" ""

  RUN=$(run_state_file "$REPO" s-1)
  cp "$RUN" "$NP/run.orig"
  jq '.version = "0.0.1-test"' < "$RUN" > "$NP/run.json" && cp "$NP/run.json" "$RUN"
  DAGENTS_NOW=1700000000 np_ar "$REPO" --session s-1 status
  check "version mismatch: recorded" "$(jq -r '.mismatch.run + " " + .mismatch.at' < "$RUN" | tr -d '\r')" "0.0.1-test 2023-11-14T22:13:20Z"
  AR_VERSION_CHECKED=1 np_ar "$REPO" --session s-1 status
  check "version mismatch, already checked: no warning" "$(cat "$NP/err")" ""
  cp "$NP/run.orig" "$RUN"

  # The read-only subcommands.
  np_repo "$STOPPED"
  np_start "$STOPPED" s-3
  np_step "$STOPPED" --session s-3 total holds
  np_step "$STOPPED" --session s-3 stop --reason 'a test stop'
  check "fixture: s-3's run is stopped" "$(_rs_field "$(run_state_file "$STOPPED" s-3)" active)" false
  np_step "$REPO" --session s-1 review-skip codex
  np_step "$REPO" --session s-1 review-skip agy --until 1000
  for s in s-1 s-2 s-3; do np_beat "$s"; done
  check "bound run: codex is skipped, agy is not" \
    "$(np_ar "$REPO" --session s-1 review-skipped codex; cat "$NP/rc")$(np_ar "$REPO" --session s-1 review-skipped agy; cat "$NP/rc")" 01
  check "stopped run: counters still read it" "$(np_ar "$STOPPED" --session s-3 counters; sed -n 2p "$NP/out")" "holds: 1"
  jq '.version = "0.0.1-test"' < "$RUN" > "$NP/run.json" && cp "$NP/run.json" "$RUN"
  DAGENTS_NOW=1700000000 np_ar "$REPO" --session s-1 counters
  check "version mismatch: counters name the recorded one" "$(grep -c '^version mismatch: 0.0.1-test at ' "$NP/out")" 1
  cp "$NP/run.orig" "$RUN"

  # The task, phase and budget subcommands.
  export DAGENTS_NOW=1700000000
  D="$NP/d"
  np_repo "$D"
  np_start "$D" s-4
  setf() { # setf FILTER — a fixture edit of D's run
    local f
    f=$(run_state_file "$D" s-4)
    jq "$1" < "$f" > "$NP/state.json" && cp "$NP/state.json" "$f"
  }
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
  np_beat s-4

  np_ar "$D" --session s-4 phase spec
  np_ar "$D" --session s-4 phase plan
  np_ar "$D" --session s-4 phase execute
  check "phase execute, no branch recorded: refused" "$(cat "$NP/rc")" 4
  np_ar "$D" --session s-4 ruling add $'a ruling\non two lines'
  setf '.pending = "resume" | .failures = 1'
  np_ar "$D" --session s-4 resumed
  np_ar "$D" --session s-4 failure
  np_ar "$D" --session s-4 failure --reason 'the cockpit gave up'
  check "failure, the cap stops the run: exit 5" "$(cat "$NP/rc")" 5
  np_start "$D" s-4
  setf '.stalls = 2'
  np_ar "$D" --session s-4 stalled
  check "stalled, the third stops the run: exit 5" "$(cat "$NP/rc")" 5
  np_start "$D" s-4
  np_step "$D" --session s-4 attach --plan "$PLAN"
  (cd "$D" && CLAUDE_CODE_SESSION_ID=s-4 timeout 120 bash "$HERE/../../plugins/dagents/scripts/next-step" "$PLAN" >/dev/null 2>&1)
  np_ar "$D" --session s-4 switch
  check "switch: pending switch" "$(_rs_field "$(run_state_file "$D" s-4)" pending)" switch
  setf '.pending = null | .phase = "final"'
  np_ar "$D" --session s-4 compacted --seconds 30
  check "compacted, in final: recorded" "$(_rs_field "$(run_state_file "$D" s-4)" finalCompacted)" true
  setf '.phase = "execute" | .compactionsSinceTask = 1'
  np_ar "$D" --session s-4 compacted
  np_ar "$D" --session s-4 compacted
  check "compacted, the third without a task stops the run: exit 5" "$(cat "$NP/rc")" 5
  np_start "$D" s-4
  np_step "$D" --session s-4 attach --plan "$PLAN"
  printf 'scratch\n' > "$D/scratch.txt"
  git -C "$D" switch -q -c auto/w
  setf '.isolation = "in-place"'
  np_step "$D" --session s-4 setup-branch auto/w
  np_ar "$D" --session s-4 phase execute
  setf '.compactionsSinceTask = 2 | .resumes = 2 | .setupDue = true'
  np_ar "$D" --session s-4 task-complete
  check "task-complete: close markers for tasks 1 and 2" "$(cut -f2 "$D/.dagents/sdd/usage-markers.tsv" | grep -c '^close')" 2
  check "task-complete: the budget line last" "$(cut -c1-14 "$NP/out")" "budget (auto):"
  np_ar "$D" --session s-4 phase final
  git -C "$D" add scratch.txt
  git -C "$D" commit -q -m scratch
  np_ar "$D" --session s-4 phase finish
  setf '.phase = "execute"'
  np_ar "$D" --session s-4 task-complete
  check "task-complete, a carried path committed: exit 5" "$(cat "$NP/rc")" 5
  np_start "$D" s-4
  setf '.phase = "execute"'
  setf '.pending = "clear"'
  np_ar "$D" --session s-4 verdict --tokens 1 --budget 465000 --window 800000
  check "verdict, a clear in progress: exit 5" "$(cat "$NP/rc")" 5
  setf '.pending = "after-compact"'
  np_ar "$D" --session s-4 verdict --tokens 700000 --budget 465000 --window 800000
  setf '.pending = "clear"'
  np_ar "$D" --session s-4 after-compact
  setf '.pending = "after-compact" | .setupDue = true'
  np_ar "$D" --session s-4 after-compact
  setf '.pending = "after-compact"'
  transcript 900000
  np_ar "$D" --session s-4 after-compact
  check "after-compact, a handoff: exit 5" "$(cat "$NP/rc")" 5
  setf '.pending = "resume" | .phase = "final"'
  np_ar "$D" --session s-4 after-compact
  transcript 100000

  # An attach during a ruling add paused under the run's lock.
  PAUSE="$NP/pause"
  mkdir -p "$PAUSE"
  RUND=$(run_state_file "$D" s-4)
  (cd "$D" && DAGENTS_PAUSE_AT=ar-update-locked DAGENTS_PAUSE_DIR="$PAUSE" \
    bash "$AR" --session s-4 ruling add 'a paused ruling' > "$NP/ruling.out" 2>&1; echo $? > "$NP/ruling.rc") &
  rpid=$!
  i=0
  while [ "$i" -lt 300 ] && [ ! -e "$PAUSE/ar-update-locked.reached" ]; do sleep 0.05; i=$((i + 1)); done
  check "concurrent: the Node ruling add reached the pause" "$([ -e "$PAUSE/ar-update-locked.reached" ] && echo yes)" yes
  (cd "$D" && bash "$AR" --session s-4 attach --plan docs/dagents/plans/q.md > "$NP/attach.out" 2>&1; echo $? > "$NP/attach.rc") &
  apid=$!
  sleep 1
  : > "$PAUSE/ar-update-locked.go"
  wait "$rpid"
  wait "$apid"
  check "concurrent: ruling add exit" "$(cat "$NP/ruling.rc")" 0
  check "concurrent: attach exit" "$(cat "$NP/attach.rc")" 0
  check "concurrent: the ruling is kept" "$(jq -r '.rulings[-1]' < "$RUND" | tr -d '\r')" "a paused ruling"
  check "concurrent: the plan is kept" "$(_rs_field "$RUND" plan)" docs/dagents/plans/q.md
  printf '%s %s\n' "$pass" "$fail" > "$TMP/np.counts"
)
read -r pass fail < "$TMP/np.counts"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
