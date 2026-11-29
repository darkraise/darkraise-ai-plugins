#!/usr/bin/env bash
# scripts/workspace and scripts/lib/workspace.sh: a feature workspace, the
# programme it serves and the lanes cut from it.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIB="$HERE/../../plugins/dagents/scripts/lib/workspace.sh"
# shellcheck source=fixtures/workspace.sh
. "$HERE/fixtures/workspace.sh"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
has() { # has <name> <haystack> <needle>
  if grep -qF -- "$3" <<<"$2"; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       missing: [%s]\n       in: [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
lacks() { # lacks <name> <haystack> <needle>
  if ! grep -qF -- "$3" <<<"$2"; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       unexpected: [%s]\n       in: [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
windows() { case $(uname -s) in MINGW*|MSYS*|CYGWIN*) return 0 ;; esac; return 1; }
skip_tmux() { printf 'skip - %s (no tmux on Windows)\n' "$1"; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export GIT_CONFIG_NOSYSTEM=1 TZ=UTC
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
# shellcheck source=../../plugins/dagents/scripts/lib/workspace.sh
. "$LIB"

# --- ws_slug ---
check "ws_slug: strips .md and the date prefix" \
  "$(ws_slug docs/dagents/registers/2026-11-28-data-programme.md) $(ws_slug plans/aot-matrix.md)" \
  "data-programme aot-matrix"

# --- ws_launch ---
prompt="Start in \`$TMP/l\`; it's P"
name="ws_launch: tmux argv carries name, folder, config dir and the quoted prompt"
if windows; then skip_tmux "$name"; else
  stub_tmux "$TMP/t"
  out=$(PATH="$TMP/t/bin:$PATH" CLAUDE_CONFIG_DIR=/x/cfg ws_launch lane-a "$TMP/l" "claude --model opus --effort high" "$prompt"); rc=$?
  want=$(printf '%s\n' new-session -d -s lane-a -c "$TMP/l" -e CLAUDE_CONFIG_DIR=/x/cfg \
    "claude --model opus --effort high $(printf %q "$prompt")")
  check "$name" "$rc:$out:$(cat "$TMP/t/tmux.argv")" "0:attach: tmux attach -t lane-a:$want"
fi

name="ws_launch: no -e pair without CLAUDE_CONFIG_DIR"
if windows; then skip_tmux "$name"; else
  stub_tmux "$TMP/t2"
  out=$(unset CLAUDE_CONFIG_DIR; PATH="$TMP/t2/bin:$PATH" ws_launch lane-a "$TMP/l" "claude" "$prompt"); rc=$?
  argv=$(cat "$TMP/t2/tmux.argv")
  check "$name" "$rc:$(grep -c -x -- -e <<<"$argv"):$(sed -n 6p <<<"$argv")" "0:0:$TMP/l"
fi

name="ws_launch: no tmux returns 5 and starts nothing"
if windows; then skip_tmux "$name"; else
  stub_tmux "$TMP/t3"
  mkdir -p "$TMP/nobin"
  out=$(PATH="$TMP/nobin" ws_launch lane-a "$TMP/l" "claude" "$prompt"); rc=$?
  check "$name" "$rc:$out:$([ -e "$TMP/t3/tmux.argv" ] && echo argv || echo none)" "5::none"
fi


# --- ws_default_branch ---
git init -q -b main "$TMP/db1" && git -C "$TMP/db1" commit -q --allow-empty -m init
git -C "$TMP/db1" update-ref refs/remotes/origin/trunk HEAD
git -C "$TMP/db1" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/trunk
check "default branch: origin/HEAD names it" "$(cd "$TMP/db1" && ws_default_branch)" "trunk"
git init -q -b main "$TMP/db2" && git -C "$TMP/db2" commit -q --allow-empty -m init
check "default branch: only main" "$(cd "$TMP/db2" && ws_default_branch)" "main"
git -C "$TMP/db2" branch master
out=$(cd "$TMP/db2" && ws_default_branch); rc=$?
check "default branch: main and master with no origin" "$rc:$out" "1:"

# --- ws_log ---
top() { git -C "$1" rev-parse --show-toplevel | tr -d '\r'; }
ws_repo "$TMP/lg"
git -C "$TMP/lg" worktree add -q ../lg-data-programme -b feat/data-programme
ws_hand "$TMP/lg-data-programme" docs/dagents/registers/2026-11-28-data-programme.md
WT=$(ws_native "$(top "$TMP/lg-data-programme")")
ws_log "$WT" "sync" ok
ws_log "$WT" "sync" ok
log=$(cat "$WT/.dagents/workspace.log")
check "log: ws_log appends one tab-separated line" \
  "$(wc -l <<<"$log" | tr -d ' '):$(awk -F'\t' 'NF != 4 || $4 != "ok"' <<<"$log" | wc -l | tr -d ' ')" "2:0"
# --- outside guards: plans, specs and handoffs ---
SCRIPTS="$HERE/../../plugins/dagents/scripts"
GP="$TMP/gd"
GUARD=docs/dagents/plans/2026-11-29-guard.md
GSPEC=docs/dagents/specs/data-gates-design.md
DATA=docs/dagents/registers/2026-11-28-data-programme.md
ws_repo "$GP"
mkdir -p "$GP/docs/dagents/plans"
printf '%s\n' '# Guard' '' "**Spec:** $GSPEC" '' '### Task 1: guard' '' '- [ ] **Step 1: guard**' > "$GP/$GUARD"
git -C "$GP" add "$GUARD" && git -C "$GP" commit -q -m plan
git -C "$GP" worktree add -q ../gd-data-programme -b feat/data-programme
ws_hand "$TMP/gd-data-programme" "$DATA"
GWS=$(ws_native "$(top "$TMP/gd-data-programme")")
GL=$(ws_lane_hand "$GWS" "$GUARD")
gline="$GUARD belongs to the programme of workspace $GWS ($DATA); run this there"
# run_in DIR CMD… — CMD in DIR as no session; stderr goes to $TMP/err.
run_in() { local dir=$1; shift; (cd "$dir" && env -u CLAUDE_CODE_SESSION_ID -u AR_SESSION "$@" 2>"$TMP/err"); }

# dagents opens a task with task-step start (it has no task-brief --open).
run_in "$GP" bash "$SCRIPTS/task-step" start "$GUARD" 1 --inline >/dev/null; rc=$?
check "A21: task-step start is refused outside the workspace — the primary" \
  "$rc:$(cat "$TMP/err"):$([ -e "$GP/.dagents/sdd/2026-11-29-guard/task-1-step.json" ] && echo state || echo none)" \
  "4:task-step: $gline:none"
run_in "$GL" bash "$SCRIPTS/task-step" start "$GUARD" 1 --inline >/dev/null; rc=$?
check "A21: task-step start is refused outside the workspace — the lane" \
  "$rc:$([ -e "$GL/.dagents/sdd/2026-11-29-guard/task-1-step.json" ] && echo state || echo none)" "0:state"

hmark="<!-- next-step: kind=plan key=2026-11-29-guard session=- done=0 closed=0 subject=$GUARD at=1 -->"
mkdir -p "$GP/.dagents/handoff" "$GWS/.dagents/handoff"
printf '# Handoff\n%s\n' "$hmark" > "$GP/.dagents/handoff/2026-11-29-guard.md"
printf '# Handoff\n%s\n' "$hmark" > "$GWS/.dagents/handoff/2026-11-29-guard.md"
run_in "$GP" env CLAUDE_CODE_SESSION_ID=s-claim-000001 bash "$SCRIPTS/handoff" claim "$GP/.dagents/handoff/2026-11-29-guard.md" >/dev/null; rc=$?
check "A21: handoff claim is refused outside the workspace — the primary" \
  "$rc:$(cat "$TMP/err"):$([ -e "$GP/.dagents/handoff/claims/2026-11-29-guard" ] && echo claim || echo none)" \
  "4:handoff: $gline:none"
out=$(run_in "$GWS" env CLAUDE_CODE_SESSION_ID=s-claim-000001 bash "$SCRIPTS/handoff" claim "$GWS/.dagents/handoff/2026-11-29-guard.md"); rc=$?
check "A21: handoff claim is refused outside the workspace — the workspace" \
  "$rc:$out:$(sed -n 1p "$GP/.dagents/handoff/claims/2026-11-29-guard" 2>/dev/null)" "0:claimed 2026-11-29-guard:session=s-claim-000001"

ws_beat s-guard-000001 0
run_in "$GP" bash "$SCRIPTS/auto-run" --session s-guard-000001 start --spec "$GSPEC" --isolation in-place >/dev/null; rc=$?
check "A21: auto-run start is refused outside the workspace — the primary" \
  "$rc:$(cat "$TMP/err"):$(find "$GP/.dagents/sdd/auto-run" -name '*.json' 2>/dev/null | grep -c .)" \
  "4:auto-run: $GSPEC belongs to the programme of workspace $GWS ($DATA); run this there:0"
run_in "$GWS" bash "$SCRIPTS/auto-run" --session s-guard-000001 start --spec "$GSPEC" --isolation in-place >/dev/null; rc=$?
check "A21: auto-run start is refused outside the workspace — the workspace" \
  "$rc:$(find "$GP/.dagents/sdd/auto-run" -name '*.json' 2>/dev/null | grep -c .)" "0:1"

rm "$GWS/.dagents/sdd/workspace.json"
run_in "$GP" bash "$SCRIPTS/task-step" start "$GUARD" 1 --inline >/dev/null; rc=$?
check "A21: the refusal lifts once the record is gone" \
  "$rc:$([ -e "$GP/.dagents/sdd/2026-11-29-guard/task-1-step.json" ] && echo state || echo none)" "0:state"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
