#!/usr/bin/env bash
# lib/session-state.sh: the cockpit's per-session state file, read with its
# validity rules, each rejection logged once per turn.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m "$TMP"); fi
export HOME="$TMP/home" MSYS_NO_PATHCONV=1 GIT_CONFIG_NOSYSTEM=1
unset CLAUDE_CONFIG_DIR CLAUDE_CODE_SESSION_ID AR_SESSION CLAUDE_PROJECT_DIR
git init -q "$TMP/repo" && cd "$TMP/repo" || exit 1
. "$HERE/../../plugins/dforge/scripts/lib/in-flight.sh"
. "$HERE/../../plugins/dforge/scripts/lib/session-state.sh"
SD="$HOME/.claude/dforge/sessions/state" TD="$HOME/.claude/dforge/sessions/turns"
mkdir -p "$SD" "$TD"
LOG="$TMP/repo/.dforge/session-state.log"
ms() { echo $(( ($(date +%s) - ${1:-0}) * 1000 )); } # ms [SECONDS_AGO]
state() { # state SID UPDATED_MS [PARTIAL] [SESSION]
  jq -nc --arg s "${4:-$1}" --argjson u "$2" --argjson p "${3:-false}" --argjson at "$(ms)" \
    '{session:$s, updated:$u, window:200000, model:"claude-x", partial:$p,
      launches:[{id:"b1", kind:"shell", what:"Dev server", command:"npm run dev", startedAt:$at, outputFile:"", service:true, timer:false}]}' > "$SD/$1.json"
}
touch -d '-60 seconds' "$TD/s-1"

check "the file name is the sanitised id" "$(ss_file 'a:b')" "$SD/a-b.json"
state s-1 "$(ms)"
check "window" "$(ss_window s-1)" "200000"
check "model" "$(ss_model s-1)" "claude-x"
check "launches: six fields with the service role" "$(ss_launches s-1 | cut -f1,2,4,5,6)" $'shell\tb1\tidle -\tDev server\tservice'
jq -nc --argjson u "$(ms)" --argjson at "$(ms)" \
  '{session:"s-1", updated:$u, window:200000, model:"claude-x", partial:false,
    launches:[{id:"a1", kind:"agent", what:"", startedAt:$at, outputFile:"", service:false, timer:false}]}' > "$SD/s-1.json"
check "launches: an empty what keeps the role column" "$(ss_launches s-1 | cut -f5,6)" $'\twork'

state s-1 "$(ms 120)"
ss_launches s-1 >/dev/null; rc=$?
check "launches older than the turn stamp are stale" "$rc" "1"
check "the window stays valid for the same session" "$(ss_window s-1)" "200000"
ss_launches s-1 >/dev/null
check "a rejection is logged once per turn" "$(grep -c $'\ts-1\tlaunches\tstale$' "$LOG")" "1"

state s-1 "$(ms)" true
ss_launches s-1 >/dev/null; rc=$?
check "partial launches are rejected" "$rc:$(grep -c $'\tlaunches\tpartial$' "$LOG")" "1:1"

state s-1 "$(ms)" false s-other
ss_window s-1 >/dev/null; rc=$?
check "another session's file is rejected" "$rc:$(grep -c $'\twindow\tsession mismatch$' "$LOG")" "1:1"

printf 'not json\n' > "$SD/s-1.json"
ss_window s-1 >/dev/null; rc=$?
check "an unparseable file is rejected" "$rc:$(grep -c $'\twindow\tunparseable$' "$LOG")" "1:1"

ss_window s-9 >/dev/null; rc=$?
check "a missing file is rejected" "$rc:$(grep -c $'\ts-9\twindow\tmissing$' "$LOG")" "1:1"

state s-2 "$(ms)"
ss_launches s-2 >/dev/null; rc=$?
check "no turn stamp: launches are stale" "$rc" "1"

state s-old "$(ms)"; touch -d '-31 days' "$SD/s-old.json"
ss_prune
check "prune: a file older than 30 days goes, a newer one stays" \
  "$([ -e "$SD/s-old.json" ] && echo kept || echo gone) $([ -e "$SD/s-2.json" ] && echo kept || echo gone)" "gone kept"

RD="$HOME/.claude/dforge/sessions/run"
mkdir -p "$RD" "$TMP/idle/.dforge/sdd" "$TMP/busy/.dforge/sdd"
printf '{"active":false,"session":"old"}\n' > "$TMP/idle/.dforge/sdd/auto-run.json"  # legacy file
printf '{"active":true,"session":"live"}\n' > "$TMP/busy/.dforge/sdd/auto-run.json"  # legacy file
for s in old:idle live:busy young:idle; do
  jq -nc --arg p "$TMP/${s#*:}" '{primary: $p, nonce: "n", at: 1}' > "$RD/${s%%:*}.json"
  cp "$RD/${s%%:*}.json" "$RD/${s%%:*}.seen"
done
touch -d '-31 days' "$RD/old.json" "$RD/old.seen" "$RD/live.json" "$RD/live.seen"
ss_prune
check "prune: old bindings and seen files go" \
  "$([ -e "$RD/old.json" ] && echo kept || echo gone) $([ -e "$RD/old.seen" ] && echo kept || echo gone) $([ -e "$RD/young.json" ] && echo kept || echo gone)" "gone gone kept"
check "prune: an active run's binding stays" \
  "$([ -e "$RD/live.json" ] && echo kept || echo gone) $([ -e "$RD/live.seen" ] && echo kept || echo gone)" "kept kept"

# prune_bound SESSION PRIMARY — an old binding and seen file of SESSION naming PRIMARY.
prune_bound() {
  jq -nc --arg p "$2" '{primary: $p, nonce: "n", at: 1}' > "$RD/$1.json"
  cp "$RD/$1.json" "$RD/$1.seen"
  touch -t 202001010000 "$RD/$1.json" "$RD/$1.seen"
}
kept() { printf '%s %s' "$([ -e "$RD/$1.json" ] && echo kept || echo gone)" "$([ -e "$RD/$1.seen" ] && echo kept || echo gone)"; }

mkdir -p "$TMP/many/.dforge/sdd/auto-run"
printf '{"active":false,"session":"s-other-0002"}\n' > "$TMP/many/.dforge/sdd/auto-run/100-1-1.json"
printf '{"active":true,"session":"s-prune-0001"}\n' > "$TMP/many/.dforge/sdd/auto-run/200-2-2.json"
prune_bound s-prune-0001 "$TMP/many"
ss_prune
first=$(kept s-prune-0001)
printf '{"active":false,"session":"s-prune-0001"}\n' > "$TMP/many/.dforge/sdd/auto-run/200-2-2.json"
ss_prune
check "prune: a binding is kept while a run file of its primary is active for the session" "$first / $(kept s-prune-0001)" "kept kept / gone gone"

mkdir -p "$TMP/old/.dforge/sdd"
printf '{"active":true,"session":"s-prune-0003"}\n' > "$TMP/old/.dforge/sdd/auto-run.json"  # legacy file
prune_bound s-prune-0003 "$TMP/old"
ss_prune
first=$(kept s-prune-0003)
printf '{"active":false,"session":"s-prune-0003"}\n' > "$TMP/old/.dforge/sdd/auto-run.json"  # legacy file
ss_prune
check "prune: a binding is kept for an active legacy run" "$first / $(kept s-prune-0003)" "kept kept / gone gone"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
