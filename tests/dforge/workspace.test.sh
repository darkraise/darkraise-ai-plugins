#!/usr/bin/env bash
# scripts/workspace and scripts/lib/workspace.sh: a feature workspace, the
# programme it serves and the lanes cut from it.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIB="$HERE/../../plugins/dforge/scripts/lib/workspace.sh"
WS="$HERE/../../plugins/dforge/scripts/workspace"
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
ws() { bash "$WS" "$@"; }
top() { git -C "$1" rev-parse --show-toplevel | tr -d '\r'; }
windows() { case $(uname -s) in MINGW*|MSYS*|CYGWIN*) return 0 ;; esac; return 1; }
skip_tmux() { printf 'skip - %s (no tmux on Windows)\n' "$1"; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export GIT_CONFIG_NOSYSTEM=1 TZ=UTC
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
# shellcheck source=../../plugins/dforge/scripts/lib/workspace.sh
. "$LIB"

# --- ws_slug ---
check "ws_slug: strips .md and the date prefix" \
  "$(ws_slug docs/dforge/registers/2026-11-28-data-programme.md) $(ws_slug plans/aot-matrix.md)" \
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

# --- status ---
# ws_group NAME — a primary at $TMP/NAME and its workspace for the data
# programme at $TMP/NAME-data-programme; sets WT to the workspace's top.
ws_group() {
  ws_repo "$TMP/$1"
  git -C "$TMP/$1" worktree add -q "../$1-data-programme" -b feat/data-programme
  ws_hand "$TMP/$1-data-programme" docs/dforge/registers/2026-11-28-data-programme.md
  WT=$(ws_native "$(top "$TMP/$1-data-programme")")
}
ws_group p
want_head=$(printf '%s\n' "workspace $WT" "programme docs/dforge/registers/2026-11-28-data-programme.md" \
  "branch feat/data-programme" "featureBase main")
out=$(cd "$WT" && ws status); rc=$?
check "status: a workspace prints its record and busy no" "$rc:$out" "0:$want_head
busy no"

git -C "$WT" switch -q -c plan/x
check "status: busy reasons — off the workspace branch" "$(cd "$WT" && ws status | tail -n 1)" \
  "busy yes — off the workspace branch (on plan/x)"
git -C "$WT" switch -q feat/data-programme
mkdir -p "$WT/docs/dforge/plans"
printf '# X\n\n### Task 1: x\n' > "$WT/docs/dforge/plans/2026-11-29-x.md"
ws_ledger "$WT" docs/dforge/plans/2026-11-29-x.md "Task 1: assigned"
check "status: busy reasons — an unfinished ledger" "$(cd "$WT" && ws status | tail -n 1)" \
  "busy yes — plan docs/dforge/plans/2026-11-29-x.md has an unfinished ledger"
ws_ledger "$WT" docs/dforge/plans/2026-11-29-x.md "Task 1: assigned" "Task 1: complete (commits a..b, unreviewed)"
check "status: busy reasons — a finished ledger is idle" "$(cd "$WT" && ws status | tail -n 1)" "busy no"
mkdir -p "$TMP/p/.dforge/sdd/auto-run"
jq -n --arg ws "$WT" '{runId: "r-busy", active: true, session: "s-busy-000001", isolation: "in-place",
  startCheckout: $ws, workspace: $ws, phase: "execute"}' > "$TMP/p/.dforge/sdd/auto-run/r-busy.json"
ws_beat s-busy-000001 0
check "status: busy reasons — an active auto run" "$(cd "$WT" && ws status | tail -n 1)" \
  "busy yes — auto run r-busy is active here"
rm -f "$TMP/p/.dforge/sdd/auto-run/r-busy.json"

lane=$(ws_lane_hand "$WT" docs/dforge/plans/2026-11-29-y.md)
out=$(cd "$lane" && ws status); rc=$?
check "status: a lane prints lane <plan>" "$rc:$out" "0:$want_head
busy no
lane docs/dforge/plans/2026-11-29-y.md"

git -C "$TMP/p" worktree add -q ../p-plain -b plain
out=$(cd "$TMP/p" && ws status 2>/dev/null); rc=$?
out2=$(cd "$TMP/p-plain" && ws status 2>/dev/null); rc2=$?
check "status: exit 3 outside a workspace" "$rc:$out:$rc2:$out2" "3::3:"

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
ws_group lg
ws_log "$WT" "sync" ok
ws_log "$WT" "sync" ok
(cd "$WT" && ws status >/dev/null)
log=$(cat "$WT/.dforge/workspace.log")
check "log: ws_log appends one tab-separated line" \
  "$(wc -l <<<"$log" | tr -d ' '):$(awk -F'\t' 'NF != 4 || $4 != "ok"' <<<"$log" | wc -l | tr -d ' ')" "3:0"

# --- find and list ---
ws_group fd
FDP="$TMP/fd"
GATES=docs/dforge/plans/2026-11-29-data-gates.md
DATA=docs/dforge/registers/2026-11-28-data-programme.md
mkdir -p "$WT/docs/dforge/plans"
printf '%s\n' '# Gates' '' '**Spec:** docs/dforge/specs/data-gates-design.md' '' '### Task 1: gates' > "$WT/$GATES"
git -C "$WT" add "$GATES" && git -C "$WT" commit -q -m plan
LANE=$(ws_lane_hand "$WT" "$GATES")
for row in "--spec docs/dforge/specs/data-gates-design.md" "--register $DATA" "--plan $GATES" "--programme $DATA"; do
  # shellcheck disable=SC2086
  out=$(cd "$FDP" && ws find $row); rc=$?
  check "find: spec, register, plan and programme name the workspace ($row)" "$rc:$out" "0:$WT"
done
out=$(cd "$FDP" && ws find --spec docs/dforge/specs/other.md 2>/dev/null); rc=$?
check "find: spec, register, plan and programme name the workspace (no owner)" "$rc:$out" "3:"

out=$(cd "$FDP" && ws list); rc=$?
check "list: workspace and lane lines" "$rc:$out" "0:workspace $WT — programme $DATA — branch feat/data-programme — busy no — open 3
  lane $LANE — plan $GATES — owner none — tmux - — ledger no ledger"

ws_claim "$FDP" 2026-11-29-data-gates s-lane-000001
ws_beat s-lane-000001 0
rec="$LANE/.dforge/sdd/worktree.json"
jq '.tmux = "p-data-programme--data-gates"' < "$rec" > "$rec.tmp" && mv "$rec.tmp" "$rec"
ws_ledger "$LANE" "$GATES" "Task 1: assigned"
mt=$(stat -c %Y "$LANE/.dforge/sdd/2026-11-29-data-gates/progress.md" 2>/dev/null || stat -f %m "$LANE/.dforge/sdd/2026-11-29-data-gates/progress.md")
out=$(cd "$FDP" && WORKSPACE_NOW=$((mt + 60)) ws list | tail -n 1)
check "list: owner, tmux, ledger age and waiting — live" "$out" \
  "  lane $LANE — plan $GATES — owner live — tmux p-data-programme--data-gates — ledger Task 1: assigned (1m)"
out=$(cd "$FDP" && WORKSPACE_NOW=$((mt + 1800)) ws list | tail -n 1)
has "list: owner, tmux, ledger age and waiting — waiting" "$out" "ledger Task 1: assigned (30m) — waiting"
ws_beat s-lane-000001 200
out=$(cd "$FDP" && WORKSPACE_NOW=$((mt + 60)) ws list | tail -n 1)
has "list: owner, tmux, ledger age and waiting — gone" "$out" "— owner gone —"

out=$(cd "$FDP" && ws_outside plan "$GATES"); rc=$?
check "ws_outside: refused outside, silent inside — the primary" "$rc:$out" \
  "0:$GATES belongs to the programme of workspace $WT ($DATA); run this there"
out=$(cd "$WT" && ws_outside plan "$GATES"); rc=$?
out2=$(cd "$LANE" && ws_outside plan "$GATES"); rc2=$?
check "ws_outside: refused outside, silent inside — the workspace and its lane" "$rc:$out:$rc2:$out2" "1::1:"
mv "$WT/.dforge/sdd/workspace.json" "$TMP/fd-workspace.json"
out=$(cd "$FDP" && ws_outside plan "$GATES"); rc=$?
check "ws_outside: refused outside, silent inside — no record" "$rc:$out" "1:"
mv "$TMP/fd-workspace.json" "$WT/.dforge/sdd/workspace.json"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
