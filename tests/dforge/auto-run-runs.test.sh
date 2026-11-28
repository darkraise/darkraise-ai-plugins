#!/usr/bin/env bash
# Every auto run keeps its own run file under the primary's sdd/auto-run/, so
# several runs share one repository, each in its own execution workspace.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
AR="$HERE/../../plugins/dforge/scripts/auto-run"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
has() { # has <name> <text> <needle>
  case $2 in *"$3"*) check "$1" yes yes ;; *) check "$1" "$2" "contains: $3" ;; esac
}

TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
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
git -C "$REPO" worktree add -q -b wt "$TMP/wt"
SPEC=docs/dforge/specs/2026-11-29-widget-design.md
ar_in() { # ar_in <dir> [--session ID] ARGS…: auto-run in DIR, the session's cockpit live
  local dir=$1; shift
  [ "${1:-}" != --session ] || beat_aged "$2" 0
  (cd "$dir" && bash "$AR" "$@")
}

# --- the run-state fixture ---
check "run-state: no run file resolves to the legacy path" \
  "$(run_state_file "$REPO")|$(run_state_id "$REPO")" "$REPO/.dforge/sdd/auto-run.json|legacy"  # legacy file

mkdir -p "$REPO/.dforge/sdd/auto-run"
printf '%s\n' '{"active":true,"session":"s-fixture-a","runId":"1-1-1"}' > "$REPO/.dforge/sdd/auto-run/1-1-1.json"
touch -t 202001010000 "$REPO/.dforge/sdd/auto-run/1-1-1.json"
printf '%s\n' '{"active":false,"session":"s-fixture-b","runId":"2-2-2"}' > "$REPO/.dforge/sdd/auto-run/2-2-2.json"
check "run-state: the active run file goes before a newer inactive one" \
  "$(run_state_file "$REPO")|$(run_state_file "$REPO" s-fixture-b)|$(run_state_id "$REPO" s-fixture-b)" \
  "$REPO/.dforge/sdd/auto-run/1-1-1.json|$REPO/.dforge/sdd/auto-run/2-2-2.json|2-2-2"
rm -rf "$REPO/.dforge"

# --- one run file per run ---
RD="$REPO/.dforge/sdd/auto-run"
SP=docs/dforge/specs
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s\n' "$1"; fi; }
ck() { cksum < "$(run_state_file "$1" "$2")"; }
all_ck() { cat "$1"/.dforge/sdd/auto-run/*.json 2>/dev/null | cksum; }
nfiles() { find "$1/.dforge/sdd/auto-run" -maxdepth 1 -name '*.json' 2>/dev/null | wc -l | tr -d ' '; }
no_legacy() { [ -e "$1/.dforge/sdd/auto-run.json" ] && echo legacy || echo none; }  # legacy file

ar_in "$REPO" --session s-runs-0001 start --spec "$SP/one-design.md" --isolation worktree >/dev/null 2>&1; st1=$?
ar_in "$REPO" --session s-runs-0002 start --spec "$SP/two-design.md" --isolation worktree >/dev/null 2>&1; st2=$?
names=ok
for f in "$RD"/*.json; do
  [ "$(basename "$f" .json)" = "$(jq -r .runId < "$f" | tr -d '\r')" ] || names="bad $f"
done
o1=$(ar_in "$REPO" --session s-runs-0001 status 2>&1)
o2=$(ar_in "$REPO" --session s-runs-0002 status 2>&1)
check "A1: two starts in the primary both run" \
  "$st1|$st2|$(nfiles "$REPO")|$names|$(grep -c "spec $SP/one-design.md" <<<"$o1")|$(grep -c "spec $SP/two-design.md" <<<"$o2")" \
  "0|0|2|ok|1|1"

ar_in "$TMP/wt" --session s-runs-0003 start --spec "$SP/three-design.md" >/dev/null 2>&1; st=$?
wt_top=$(native "$(git -C "$TMP/wt" rev-parse --show-toplevel)")
f3=$(run_state_file "$REPO" s-runs-0003)
check "A1: a start in a linked worktree runs beside them" \
  "$st|$(nfiles "$REPO")|$(jq -r '.startCheckout, .workspace' < "$f3" | tr -d '\r' | paste -sd'|' -)|$(jq -r '.workspace' < "$(run_state_file "$REPO" s-runs-0001)" | tr -d '\r')" \
  "0|3|$wt_top|$wt_top|null"

b2=$(ck "$REPO" s-runs-0002) b3=$(ck "$REPO" s-runs-0003)
ar_in "$REPO" --session s-runs-0001 ruling add "kept" >/dev/null 2>&1
ar_in "$REPO" --session s-runs-0001 phase plan >/dev/null 2>&1
ar_in "$REPO" --session s-runs-0001 stop --reason "test stop" >/dev/null 2>&1
check "A2: one session's commands leave the other run files unchanged" \
  "$(ck "$REPO" s-runs-0002)|$(ck "$REPO" s-runs-0003)|$(jq -r '[.rulings[0], .stopped] | join(",")' < "$(run_state_file "$REPO" s-runs-0001)" | tr -d '\r')" \
  "$b2|$b3|kept,test stop"

before=$(all_ck "$REPO")
err=$(ar_in "$REPO" --session s-runs-none total holds 2>&1 >/dev/null); st=$?
check "A2: total from a session that owns no run books nothing" \
  "$st|$err|$(all_ck "$REPO")" "3|auto-run: no auto run in this checkout|$before"

old2=$(run_state_file "$REPO" s-runs-0002)
err=$(ar_in "$REPO" --session s-runs-0002 start --spec "$SP/four-design.md" 2>&1 >/dev/null); st=$?
check "A6: a second start by the same session is refused" "$st|$err" \
  "4|auto-run: this session already owns an active auto run ($SP/two-design.md); stop it with auto-run stop, or pass --force"

ar_in "$REPO" --session s-runs-0002 start --spec "$SP/four-design.md" --force >/dev/null 2>&1; st=$?
new2=$(run_state_file "$REPO" s-runs-0002)
check "A6: --force replaces the session's own run" \
  "$st|$([ -f "$old2" ] && echo kept)|$(jq -r '[.active, .stopped] | map(tostring) | join(",")' < "$old2" | tr -d '\r')|$([ "$new2" != "$old2" ] && echo new)|$(jq -r '[.active, .spec] | map(tostring) | join(",")' < "$new2" | tr -d '\r')" \
  "0|kept|false,replaced by a new start|new|true,$SP/four-design.md"

err=$(ar_in "$REPO" --session s-runs-none status 2>&1 >/dev/null); st=$?
check "resolver: a session with no run is told so beside another session's run" \
  "$err|$st" "auto-run: no auto run is bound to this session|3"

check "log: the run log stays in the state directory" \
  "$([ -f "$REPO/.dforge/sdd/auto-run-log.tsv" ] && echo here)|$([ -e "$RD/auto-run-log.tsv" ] && echo moved || echo none)|$([ "$(ar_in "$REPO" --session s-runs-0001 log 2>/dev/null)" = "$(tr -d '\r' < "$REPO/.dforge/sdd/auto-run-log.tsv")" ] && echo printed)" \
  "here|none|printed"

# A legacy state file is a run of its own, used in place.
L="$TMP/legacy"
git init -q -b main "$L"
git -C "$L" commit -q --allow-empty -m init
mkdir -p "$L/.dforge/sdd"
jq -n '{active: true, session: "s-legacy-0001", runId: "5-5-5", rebind: false, stopped: null, startedAt: "2026-11-01T00:00:00Z",
  spec: "docs/leg-design.md", plan: null, register: "docs/r.md", base: "main", phase: "spec", regime: "normal", pending: null,
  resumePrompt: null, launch: null, failures: 0, compactions: 0, resumes: 0, decisions: [], rulings: [], setupDue: false,
  stalls: 0, stalledAt: null, compactionsSinceTask: 0, progressMark: null, compactionsSinceProgress: 0,
  totals: {compactionSeconds: 0, holds: 0, stalls: 0, apiErrors: 0, reconcilePrompts: 0, panelFailures: 0},
  isolation: "worktree", branch: null, branchBase: null, carried: null, startCheckout: null, version: null, root: null}' \
  > "$L/.dforge/sdd/auto-run.json"  # legacy file
LEG="$L/.dforge/sdd/auto-run.json"  # legacy file
o=$(ar_in "$L" --session s-legacy-0001 status 2>&1); s1=$?
ar_in "$L" --session s-legacy-0001 ruling add "x" >/dev/null 2>&1; s2=$?
ar_in "$L" --session s-legacy-0001 phase plan >/dev/null 2>&1; s3=$?
lck=$(cksum < "$LEG")
ar_in "$L" --session s-runs-0005 start --spec "$SP/five-design.md" --isolation worktree >/dev/null 2>&1; s4=$?
lck2=$(cksum < "$LEG")
ar_in "$L" --session s-legacy-0001 stop >/dev/null 2>&1; s5=$?
check "A9: a legacy run is used in place" \
  "$s1|$(grep -c 'docs/leg-design.md' <<<"$o")|$s2|$(jq -c '.rulings' < "$LEG")|$s3|$(jq -r '.phase' < "$LEG" | tr -d '\r')|$s4|$(nfiles "$L")|$([ "$lck" = "$lck2" ] && echo same)|$s5|$(jq -r '.active' < "$LEG" | tr -d '\r')" \
  '0|1|0|["x"]|0|plan|0|1|same|0|false'

check "A10: no command creates the legacy file" "$(no_legacy "$REPO")" "none"

# The resolver reads every run file in one jq pass.
J="$TMP/jqcount"
git init -q -b main "$J"
git -C "$J" commit -q --allow-empty -m init
ar_in "$J" --session s-runs-0006 start --spec "$SP/six-design.md" --isolation worktree >/dev/null 2>&1
printf '#!/usr/bin/env bash\nprintf "x\\n" >> "%s"\nexec jq "$@"\n' "$TMP/jq.count" > "$TMP/jq-counting"
chmod +x "$TMP/jq-counting"
: > "$TMP/jq.count"
p1=$(DFORGE_JQ="$TMP/jq-counting" ar_in "$J" --session s-runs-0006 pending 2>&1)
n1=$(wc -l < "$TMP/jq.count" | tr -d ' ')
for i in $(seq 1 19); do
  printf '{"active":false,"session":"s-other-%04d","runId":"9-9-%d","spec":"docs/x.md","startedAt":"2026-01-01T00:00:00Z","stopped":"old"}\n' "$i" "$i" \
    > "$J/.dforge/sdd/auto-run/9-9-$i.json"
done
: > "$TMP/jq.count"
p2=$(DFORGE_JQ="$TMP/jq-counting" ar_in "$J" --session s-runs-0006 pending 2>&1)
n2=$(wc -l < "$TMP/jq.count" | tr -d ' ')
ar_in "$J" --session s-runs-0007 start --spec "$SP/seven-design.md" --isolation worktree >/dev/null 2>&1
o=$(ar_in "$J" --session s-runs-0007 status 2>&1)
check "A32: pending starts as many jq processes with twenty run files as with one" \
  "$([ "$n1" -ge 1 ] && echo some)|$([ "$n1" = "$n2" ] && echo same)|$([ "$p1" = "$p2" ] && echo same)|$(grep -c "spec $SP/seven-design.md" <<<"$o")" \
  "some|same|same|1"

printf 'not json\n' > "$J/.dforge/sdd/auto-run/broken.json"
ar_in "$J" --session s-runs-0006 status >/dev/null 2>&1; st=$?
check "resolver: a run file jq cannot parse hides no other run" "$st" "0"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
