#!/usr/bin/env bash
# Every auto run keeps its own run file under the primary's sdd/auto-run/, so
# several runs share one repository, each in its own execution workspace.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
AR="$HERE/../../plugins/dagents/scripts/auto-run"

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
export MSYS_NO_PATHCONV=1 DAGENTS_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DAGENTS_BUDGET DAGENTS_JQ DAGENTS_FLOCK DR_SUPERPOWERS_BUDGET DR_SUPERPOWERS_JQ CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_CODE_SESSION_ID AR_SESSION CLAUDE_PROJECT_DIR

REPO="$TMP/repo"
git init -q -b main "$REPO"
git -C "$REPO" commit -q --allow-empty -m init
git -C "$REPO" worktree add -q -b wt "$TMP/wt"
SPEC=docs/dagents/specs/2026-11-29-widget-design.md
ar_in() { # ar_in <dir> [--session ID] ARGS…: auto-run in DIR, the session's cockpit live
  local dir=$1; shift
  [ "${1:-}" != --session ] || beat_aged "$2" 0
  (cd "$dir" && bash "$AR" "$@")
}

# --- the run-state fixture ---
check "run-state: no run file resolves to the legacy path" \
  "$(run_state_file "$REPO")|$(run_state_id "$REPO")" "$REPO/.dagents/sdd/auto-run.json|legacy"  # legacy file

mkdir -p "$REPO/.dagents/sdd/auto-run"
printf '%s\n' '{"active":true,"session":"s-fixture-a","runId":"1-1-1"}' > "$REPO/.dagents/sdd/auto-run/1-1-1.json"
touch -t 202001010000 "$REPO/.dagents/sdd/auto-run/1-1-1.json"
printf '%s\n' '{"active":false,"session":"s-fixture-b","runId":"2-2-2"}' > "$REPO/.dagents/sdd/auto-run/2-2-2.json"
check "run-state: the active run file goes before a newer inactive one" \
  "$(run_state_file "$REPO")|$(run_state_file "$REPO" s-fixture-b)|$(run_state_id "$REPO" s-fixture-b)" \
  "$REPO/.dagents/sdd/auto-run/1-1-1.json|$REPO/.dagents/sdd/auto-run/2-2-2.json|2-2-2"
rm -rf "$REPO/.dagents"

# --- one run file per run ---
RD="$REPO/.dagents/sdd/auto-run"
SP=docs/dagents/specs
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s\n' "$1"; fi; }
ck() { cksum < "$(run_state_file "$1" "$2")"; }
all_ck() { cat "$1"/.dagents/sdd/auto-run/*.json 2>/dev/null | cksum; }
nfiles() { find "$1/.dagents/sdd/auto-run" -maxdepth 1 -name '*.json' 2>/dev/null | wc -l | tr -d ' '; }
no_legacy() { [ -e "$1/.dagents/sdd/auto-run.json" ] && echo legacy || echo none; }  # legacy file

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


# A legacy state file is a run of its own, used in place.
L="$TMP/legacy"
git init -q -b main "$L"
git -C "$L" commit -q --allow-empty -m init
mkdir -p "$L/.dagents/sdd"
jq -n '{active: true, session: "s-legacy-0001", runId: "5-5-5", rebind: false, stopped: null, startedAt: "2026-11-01T00:00:00Z",
  spec: "docs/leg-design.md", plan: null, register: "docs/r.md", base: "main", phase: "spec", regime: "normal", pending: null,
  resumePrompt: null, launch: null, failures: 0, compactions: 0, resumes: 0, decisions: [], rulings: [], setupDue: false,
  stalls: 0, stalledAt: null, compactionsSinceTask: 0, 
  totals: {compactionSeconds: 0, holds: 0, stalls: 0, apiErrors: 0, reconcilePrompts: 0, panelFailures: 0},
  isolation: "worktree", branch: null, branchBase: null, carried: null, startCheckout: null, version: null, root: null}' \
  > "$L/.dagents/sdd/auto-run.json"  # legacy file
LEG="$L/.dagents/sdd/auto-run.json"  # legacy file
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
# jq is the shell implementation's; under either one the git and node
# processes pending starts are counted too.
mkdir -p "$TMP/procbin"
for prog in git node; do
  real=$(command -v "$prog") || continue
  printf '#!/usr/bin/env bash\nprintf "x\\n" >> "%s"\nexec "%s" "$@"\n' "$TMP/proc.count" "$real" > "$TMP/procbin/$prog"
  chmod +x "$TMP/procbin/$prog"
done
procbin="$TMP/procbin"
if command -v cygpath >/dev/null 2>&1; then procbin=$(cygpath -u "$procbin"); fi
starts() { : > "$TMP/proc.count"; PATH="$procbin:$PATH" ar_in "$J" --session s-runs-0006 pending >/dev/null 2>&1; wc -l < "$TMP/proc.count" | tr -d ' '; }
: > "$TMP/jq.count"
p1=$(DAGENTS_IMPL=sh DAGENTS_JQ="$TMP/jq-counting" ar_in "$J" --session s-runs-0006 pending 2>&1)
n1=$(wc -l < "$TMP/jq.count" | tr -d ' ')
m1=$(starts)
for i in $(seq 1 19); do
  printf '{"active":false,"session":"s-other-%04d","runId":"9-9-%d","spec":"docs/x.md","startedAt":"2026-01-01T00:00:00Z","stopped":"old"}\n' "$i" "$i" \
    > "$J/.dagents/sdd/auto-run/9-9-$i.json"
done
: > "$TMP/jq.count"
p2=$(DAGENTS_IMPL=sh DAGENTS_JQ="$TMP/jq-counting" ar_in "$J" --session s-runs-0006 pending 2>&1)
n2=$(wc -l < "$TMP/jq.count" | tr -d ' ')
m2=$(starts)
ar_in "$J" --session s-runs-0007 start --spec "$SP/seven-design.md" --isolation worktree >/dev/null 2>&1
o=$(ar_in "$J" --session s-runs-0007 status 2>&1)
check "A32: pending starts as many jq processes with twenty run files as with one" \
  "$([ "$n1" -ge 1 ] && echo some)|$([ "$n1" = "$n2" ] && echo same)|$([ "$p1" = "$p2" ] && echo same)|$(grep -c "spec $SP/seven-design.md" <<<"$o")|$([ "$m1" -ge 1 ] && [ "$m1" = "$m2" ] && echo bounded)" \
  "some|same|same|1|bounded"

printf 'not json\n' > "$J/.dagents/sdd/auto-run/broken.json"
o=$(ar_in "$J" --session s-runs-0006 status 2>&1); st=$?
check "resolver: a run file jq cannot parse hides no other run" "$st|$(grep -c "spec $SP/six-design.md" <<<"$o")" "0|1"

# --- workspace rules: a start is refused only by the run whose workspace it would share ---
fresh() { # fresh NAME — a repository with linked worktrees W1 and W2; sets R, W1, W2 and their native tops
  R="$TMP/$1" W1="$TMP/$1-w1" W2="$TMP/$1-w2"
  git init -q -b main "$R"
  git -C "$R" commit -q --allow-empty -m init
  git -C "$R" worktree add -q -b w1 "$W1"
  git -C "$R" worktree add -q -b w2 "$W2"
  NW1=$(native "$(git -C "$W1" rev-parse --show-toplevel)") NW2=$(native "$(git -C "$W2" rev-parse --show-toplevel)")
}
field() { jq -r "$2" < "$1" | tr -d '\r'; }
refusal_b() { # refusal_b FILE — refusal b for the run in FILE
  printf 'auto-run: this checkout is the workspace of auto run %s (%s, phase %s, session %s); stop it with auto-run stop, or pass --force' \
    "$(field "$1" '.runId // "legacy"')" "$(field "$1" .spec)" "$(field "$1" .phase)" "$(field "$1" .session | cut -c1-8)"
}
refusal_c() { # refusal_c FILE — refusal c for the run in FILE
  printf 'auto-run: auto run %s (%s, phase %s, session %s) is writing its spec or plan in the primary checkout; an in-place run here would move it onto another branch' \
    "$(field "$1" .runId)" "$(field "$1" .spec)" "$(field "$1" .phase)" "$(field "$1" .session | cut -c1-8)"
}
set_field() { # set_field FILE FILTER — edit a run file by hand
  jq "$2" < "$1" > "$1.tmp" && mv -f "$1.tmp" "$1"
}

# (1) an in-place run's checkout, from its start
fresh ws1
ar_in "$R" --session s-work-0001 start --spec "$SP/one-design.md" --isolation in-place >/dev/null 2>&1
f1=$(run_state_file "$R" s-work-0001)
err=$(ar_in "$R" --session s-work-0002 start --spec "$SP/two-design.md" --isolation worktree 2>&1 >/dev/null); st=$?
check "A3: a start in an in-place run's checkout is refused" "$st|$err|$(nfiles "$R")" "4|$(refusal_b "$f1")|1"
ar_in "$R" --session s-work-0001 stop >/dev/null 2>&1
ar_in "$R" --session s-work-0002 start --spec "$SP/two-design.md" --isolation worktree >/dev/null 2>&1; st=$?
check "A5: a refused start goes through once the run in the way has stopped or its owner is gone — stopped" \
  "$st|$(field "$(run_state_file "$R" s-work-0002)" .active)" "0|true"

# (2) a worktree run's execution worktree, from its phase execute
fresh ws2
ar_in "$R" --session s-work-0003 start --spec "$SP/three-design.md" --isolation worktree >/dev/null 2>&1
f3=$(run_state_file "$R" s-work-0003)
ar_in "$W1" --session s-work-0003 phase execute >/dev/null 2>&1; st=$?
check "A8: phase execute records the workspace" "$st|$(field "$f3" '.workspace, .phase' | paste -sd'|' -)" "0|$NW1|execute"
err=$(ar_in "$W1" --session s-work-0004 start --spec "$SP/four-design.md" 2>&1 >/dev/null); st=$?
check "A3: a start in a worktree run's execution worktree is refused" "$st|$err" "4|$(refusal_b "$f3")"
ar_in "$R" --session s-work-0005 start --spec "$SP/five-design.md" --isolation worktree >/dev/null 2>&1
f5=$(run_state_file "$R" s-work-0005)
err=$(ar_in "$W1" --session s-work-0005 phase execute 2>&1 >/dev/null); st=$?
check "A8: phase execute in another live run's workspace is refused" \
  "$st|$err|$(field "$f5" '.workspace, .phase' | paste -sd'|' -)" \
  "4|auto-run: $NW1 is the workspace of auto run $(field "$f3" .runId) ($SP/three-design.md)|null|spec"
err=$(ar_in "$W2" --session s-work-0003 phase execute 2>&1 >/dev/null); st1=$?
git -C "$R" worktree remove --force "$W1"
ar_in "$W2" --session s-work-0003 phase execute >/dev/null 2>&1; st2=$?
check "workspace: phase execute from another checkout names the recorded one" \
  "$st1|$err|$st2|$(field "$f3" .workspace)" "4|auto-run: the run's workspace is $NW1; run phase execute there|0|$NW2"

# (3) task-complete and phase final settle Setup as phase execute does
fresh ws3
ar_in "$R" --session s-work-0008 start --spec "$SP/eight-design.md" --isolation worktree >/dev/null 2>&1
ar_in "$R" --session s-work-0009 start --spec "$SP/nine-design.md" --isolation worktree >/dev/null 2>&1
f8=$(run_state_file "$R" s-work-0008) f9=$(run_state_file "$R" s-work-0009)
set_field "$f8" '.phase = "execute" | .workspace = null'
set_field "$f9" '.phase = "execute" | .workspace = null'
b9=$(cksum < "$f9")
ar_in "$W2" --session s-work-0008 task-complete >/dev/null 2>&1; st1=$?
a9=$(cksum < "$f9")
b8=$(cksum < "$f8")
ar_in "$W1" --session s-work-0009 phase final >/dev/null 2>&1; st2=$?
check "workspace: task-complete and phase final record a missing workspace" \
  "$st1|$(field "$f8" .workspace)|$st2|$(field "$f9" '.workspace, .phase' | paste -sd'|' -)" "0|$NW2|0|$NW1|final"
check "A2: task-complete leaves the other run files unchanged" "$a9" "$b9"
check "A2: phase final leaves the other run files unchanged" "$(cksum < "$f8")" "$b8"
ar_in "$R" --session s-work-0016 start --spec "$SP/sixteen-design.md" --isolation worktree >/dev/null 2>&1
f16=$(run_state_file "$R" s-work-0016)
set_field "$f16" '.phase = "execute" | .workspace = null'
ar_in "$R" --session s-work-0016 phase final >/dev/null 2>&1; st=$?
check "workspace: phase final in the primary records none for a worktree run" \
  "$st|$(field "$f16" '.workspace, .phase' | paste -sd'|' -)" "0|null|final"

# (4) an in-place start in the primary while a worktree run there has no workspace yet
fresh ws4
ar_in "$R" --session s-work-0006 start --spec "$SP/six-design.md" --isolation worktree >/dev/null 2>&1
f6=$(run_state_file "$R" s-work-0006)
err=$(ar_in "$R" --session s-work-0007 start --spec "$SP/seven-design.md" --isolation in-place 2>&1 >/dev/null); st=$?
check "A4: an in-place start in the primary is refused while a worktree run writes its spec there" \
  "$st|$err|$(nfiles "$R")" "4|$(refusal_c "$f6")|1"
beat_aged s-work-0006 200
b6=$(cksum < "$f6")
ar_in "$R" --session s-work-0007 start --spec "$SP/seven-design.md" --isolation in-place >/dev/null 2>&1; st=$?
check "A5: a refused start goes through once the run in the way has stopped or its owner is gone — owner gone" \
  "$st|$([ "$(cksum < "$f6")" = "$b6" ] && echo same)|$(field "$f6" .active)|$(field "$(run_state_file "$R" s-work-0007)" .active)" \
  "0|same|true|true"

# (5), (6) --force stops the run in the way, in the A3 and the A4 state
fresh ws5
ar_in "$R" --session s-work-0021 start --spec "$SP/one-design.md" --isolation in-place >/dev/null 2>&1
f1=$(run_state_file "$R" s-work-0021)
ar_in "$R" --session s-work-0022 start --spec "$SP/two-design.md" --isolation worktree --force >/dev/null 2>&1; st=$?
check "A7: --force stops the run in the way and starts — workspace" \
  "$st|$([ -f "$f1" ] && echo kept)|$(field "$f1" '[.active, .stopped] | map(tostring) | join(",")')|$(field "$(run_state_file "$R" s-work-0022)" '[.active, .spec] | map(tostring) | join(",")')" \
  "0|kept|false,replaced by session s-work-0's start|true,$SP/two-design.md"
fresh ws6
ar_in "$R" --session s-work-0026 start --spec "$SP/six-design.md" --isolation worktree >/dev/null 2>&1
f6=$(run_state_file "$R" s-work-0026)
ar_in "$R" --session s-work-0027 start --spec "$SP/seven-design.md" --isolation in-place --force >/dev/null 2>&1; st=$?
check "A7: --force stops the run in the way and starts — spec in the primary" \
  "$st|$([ -f "$f6" ] && echo kept)|$(field "$f6" '[.active, .stopped] | map(tostring) | join(",")')|$(field "$(run_state_file "$R" s-work-0027)" '[.active, .spec] | map(tostring) | join(",")')" \
  "0|kept|false,replaced by session s-work-0's start|true,$SP/seven-design.md"

# (7) a run started in a linked worktree occupies it under either isolation
n=0
for first in worktree in-place; do
  for second in worktree in-place; do
    n=$((n + 1))
    fresh "ws7-$n"
    ar_in "$W2" --session "s-work-003$n" start --spec "$SP/ten-design.md" --isolation "$first" >/dev/null 2>&1
    f10=$(run_state_file "$R" "s-work-003$n")
    err=$(ar_in "$W2" --session "s-work-004$n" start --spec "$SP/eleven-design.md" --isolation "$second" 2>&1 >/dev/null); st=$?
    check "A27: a second start in a linked worktree is refused under either isolation — $first, then $second" \
      "$st|$err" "4|$(refusal_b "$f10")"
  done
done

# (8) a legacy run's workspace, read from a file without the field
fresh ws8
mkdir -p "$R/.dagents/sdd"
jq -n --arg w "$NW1" '{active: true, session: "s-legacy-0002", rebind: false, stopped: null, startedAt: "2026-11-01T00:00:00Z",
  spec: "docs/leg-design.md", plan: null, base: "w1", phase: "execute", isolation: "in-place", branch: "w1", startCheckout: $w}' \
  > "$R/.dagents/sdd/auto-run.json"  # legacy file
LEG="$R/.dagents/sdd/auto-run.json"  # legacy file
beat_aged s-legacy-0002 0
err=$(ar_in "$W1" --session s-work-0012 start --spec "$SP/twelve-design.md" 2>&1 >/dev/null); st1=$?
ar_in "$R" --session s-work-0013 start --spec "$SP/thirteen-design.md" --isolation worktree >/dev/null 2>&1; st2=$?
check "legacy workspace: an in-place legacy run started in a linked worktree occupies that worktree" \
  "$st1|$err|$st2" "4|$(refusal_b "$LEG")|0"

fresh ws8b
mkdir -p "$R/.dagents/sdd" "$W1/.dagents/sdd/2026-11-29-leg"
jq -n '{active: true, session: "s-legacy-0003", rebind: false, stopped: null, startedAt: "2026-11-01T00:00:00Z",
  spec: "docs/leg-design.md", plan: "docs/plans/2026-11-29-leg.md", base: "main", phase: "execute", isolation: "worktree",
  branch: null, startCheckout: null}' > "$R/.dagents/sdd/auto-run.json"  # legacy file
LEG="$R/.dagents/sdd/auto-run.json"  # legacy file
printf '# SDD ledger — plan: docs/plans/2026-11-29-leg.md\n' > "$W1/.dagents/sdd/2026-11-29-leg/progress.md"
beat_aged s-legacy-0003 0
err=$(ar_in "$W1" --session s-work-0017 start --spec "$SP/seventeen-design.md" 2>&1 >/dev/null); st1=$?
ar_in "$R" --session s-work-0018 start --spec "$SP/eighteen-design.md" --isolation worktree >/dev/null 2>&1; st2=$?
mkdir -p "$R/.dagents/sdd/2026-11-29-leg"
mv "$W1/.dagents/sdd/2026-11-29-leg/progress.md" "$R/.dagents/sdd/2026-11-29-leg/progress.md"
ar_in "$R" --session s-work-0019 start --spec "$SP/nineteen-design.md" --isolation worktree >/dev/null 2>&1; st3=$?
check "legacy workspace: a legacy worktree run with a plan occupies its ledger's worktree" \
  "$st1|$err|$st2|$st3" "4|$(refusal_b "$LEG")|0|0"

# (9) a clear keeps the run's workspace until its old session's beat is stale
fresh ws9
ar_in "$R" --session s-work-0014 start --spec "$SP/fourteen-design.md" --isolation in-place >/dev/null 2>&1
f14=$(run_state_file "$R" s-work-0014)
set_field "$f14" '.rebind = true'
beat_aged s-work-0014 100
err=$(ar_in "$R" --session s-work-0015 start --spec "$SP/fifteen-design.md" 2>&1 >/dev/null); st1=$?
beat_aged s-work-0014 200
ar_in "$R" --session s-work-0015 start --spec "$SP/fifteen-design.md" >/dev/null 2>&1; st2=$?
check "clear: a run waiting for its rebind keeps its workspace" "$st1|$err|$st2" "4|$(refusal_b "$f14")|0"

# --- list, resume --run, stop --stale, rebind --run, retention ---
sid_file() { run_state_file "$R" "$1"; }
sid_id() { run_state_id "$R" "$1"; }

fresh ls1
ar_in "$R" --session s-list-0001 start --spec "$SP/l1-design.md" --isolation worktree >/dev/null 2>&1
ar_in "$R" --session s-list-0002 start --spec "$SP/l2-design.md" --isolation worktree >/dev/null 2>&1
ar_in "$R" --session s-list-0002 stop --reason "a reason" >/dev/null 2>&1
ar_in "$R" --session s-list-0003 start --spec "$SP/l3-design.md" --isolation worktree >/dev/null 2>&1
ar_in "$R" --session s-list-0003 stop >/dev/null 2>&1
ar_in "$R" --session s-list-0004 start --spec "$SP/l4-design.md" --isolation worktree >/dev/null 2>&1
beat_aged s-list-0004 200
jq -n '{active: true, session: "s-list-0005", startedAt: "2026-01-01T00:00:00Z", stopped: null, spec: "docs/leg-design.md",
  phase: "plan", isolation: "worktree", startCheckout: null, plan: null}' > "$R/.dagents/sdd/auto-run.json"  # legacy file
beat_aged s-list-0005 0
out=$(ar_in "$R" list 2>&1); st=$?
line1="$(sid_id s-list-0001) — active — phase spec — isolation worktree — session s-list-0 live — workspace none — spec $SP/l1-design.md"
check "A14: list prints one line per run" \
  "$st|$(grep -c . <<<"$out")|$(grep -cxF "$line1" <<<"$out")|$(grep -c ' — stopped — ' <<<"$out")|$(grep -c ' — finished — ' <<<"$out")|$(grep -c ' gone — ' <<<"$out")|$(grep -c '^legacy — active — phase plan' <<<"$out")" \
  "0|5|1|1|1|1|1"
fresh ls0
out=$(ar_in "$R" list 2>&1); st=$?
check "A14: list prints one line per run — none" "$st|$out" "0|"

fresh ls2
ar_in "$W1" --session s-list-0012 start --spec "$SP/l12-design.md" --isolation in-place >/dev/null 2>&1
ar_in "$W1" --session s-list-0012 stop --reason "x" >/dev/null 2>&1
ar_in "$W2" --session s-list-0013 start --spec "$SP/l13-design.md" --isolation in-place >/dev/null 2>&1
ar_in "$W2" --session s-list-0013 stop --reason "x" >/dev/null 2>&1
f12=$(sid_file s-list-0012) f13=$(sid_file s-list-0013) id12=$(sid_id s-list-0012) id13=$(sid_id s-list-0013)
c12=$(cksum < "$f12") c13=$(cksum < "$f13")
want=$(printf 'auto-run: pass --run <id> to choose the run to resume:\n%s' "$(ar_in "$R" list | grep -F -e "$id12 " -e "$id13 ")")
err=$(ar_in "$R" --session s-list-0010 resume 2>&1 >/dev/null); st=$?
check "A11: resume from elsewhere lists the candidates" \
  "$st|$err|$(cksum < "$f12")|$(cksum < "$f13")" "4|$want|$c12|$c13"
ar_in "$W1" --session s-list-0010 resume >/dev/null 2>&1; st=$?
check "A11: resume from a stopped run's workspace resumes it" \
  "$st|$(field "$f12" '[.active, .session] | map(tostring) | join(",")')|$(cksum < "$f13")" "0|true,s-list-0010|$c13"
want=$(printf 'auto-run: pass --run <id> to choose the run to resume:\n%s' "$(ar_in "$R" list | grep -F -e "$id13 ")")
err=$(ar_in "$R" --session s-list-0011 resume --run no-such-id 2>&1 >/dev/null); st1=$?
ar_in "$R" --session s-list-0011 resume --run "$id13" >/dev/null 2>&1; st2=$?
fresh ls3
err3=$(ar_in "$R" --session s-list-0014 resume 2>&1 >/dev/null); st3=$?
check "A11: resume --run resumes the named run" \
  "$st1|$err|$st2|$(field "$f13" '[.active, .session] | map(tostring) | join(",")')|$st3|$err3" \
  "4|$want|0|true,s-list-0011|4|auto-run: there is no auto run to resume"
R="$TMP/ls2" W1="$TMP/ls2-w1"
ar_in "$R" --session s-list-0015 start --spec "$SP/l15-design.md" --isolation worktree >/dev/null 2>&1
ar_in "$R" --session s-list-0015 stop --reason "y" >/dev/null 2>&1
f15=$(sid_file s-list-0015) c15=$(cksum < "$(sid_file s-list-0015)")
err=$(ar_in "$R" --session s-list-0010 resume --run "$(sid_id s-list-0015)" 2>&1 >/dev/null); st=$?
check "A6: resume by a session that owns an active run is refused" "$st|$err|$(cksum < "$f15")" \
  "4|auto-run: this session already owns an active auto run ($SP/l12-design.md); stop it with auto-run stop, or pass --force|$c15"

fresh ls4
ar_in "$W1" --session s-list-0016 start --spec "$SP/l16-design.md" --isolation in-place >/dev/null 2>&1
ar_in "$W1" --session s-list-0016 stop --reason "z" >/dev/null 2>&1
ar_in "$W1" --session s-list-0017 start --spec "$SP/l17-design.md" --isolation in-place >/dev/null 2>&1
err=$(ar_in "$R" --session s-list-0018 resume --run "$(sid_id s-list-0016)" 2>&1 >/dev/null); st=$?
check "A35: resume is refused while the run's workspace is another live run's" "$st|$err" "4|$(refusal_b "$(sid_file s-list-0017)")"

fresh ls5
for s in s-list-0020 s-list-0021 s-list-0022; do
  ar_in "$R" --session "$s" start --spec "$SP/$s-design.md" --isolation worktree >/dev/null 2>&1
done
ar_in "$R" --session s-list-0020 ruling add "kept ruling" >/dev/null 2>&1
beat_aged s-list-0020 200; beat_aged s-list-0021 200
c22=$(cksum < "$(sid_file s-list-0022)")
out=$(ar_in "$R" --session s-list-0023 stop --stale 2>&1); st=$?
err=$(ar_in "$R" --session s-list-0023 stop --stale 2>&1 >/dev/null); st2=$?
check "A12: stop --stale stops the runs whose owner is gone and no other" \
  "$st|$(grep -cxF "auto-run: stopped $(sid_id s-list-0020) ($SP/s-list-0020-design.md) — owner session s-list-0020 is gone (beat 3m old)" <<<"$out")|$(grep -cxF "auto-run: stopped $(sid_id s-list-0021) ($SP/s-list-0021-design.md) — owner session s-list-0021 is gone (beat 3m old)" <<<"$out")|$(grep -A1 'owner session s-list-0020 is gone' <<<"$out" | tail -1)|$(field "$(sid_file s-list-0020)" '[.active, .stopped] | map(tostring) | join(",")')|$(field "$(sid_file s-list-0021)" '[.active, .stopped] | map(tostring) | join(",")')|$(cksum < "$(sid_file s-list-0022)")|$st2|$err" \
  "0|1|1|ruling: kept ruling|false,owner session s-list-0020 is gone (beat 3m old; stopped by session s-list-0)|false,owner session s-list-0021 is gone (beat 3m old; stopped by session s-list-0)|$c22|3|auto-run: no auto run has a gone owner"

# stop --stale prints each stopped run as one whole block, before the settle,
# from a listing a run file's text cannot forge.
dead_run() { # dead_run ID SESSION JSON-FILTER — an active hand-written run whose owner beat 31m ago
  mkdir -p "$R/.dagents/sdd/auto-run"
  jq -n --arg id "$1" --arg s "$2" "{runId: \$id, active: true, session: \$s, startedAt: \"2026-01-01T00:00:00Z\", stopped: null,
    spec: \"docs/blk.md\", phase: \"execute\", isolation: \"worktree\", startCheckout: null, plan: null} + ($3)" \
    > "$R/.dagents/sdd/auto-run/${4:-$1}.json"
  beat_aged "$2" 1860
}
stopped_as() { printf 'auto-run: stopped %s (%s) — owner session %s is gone (beat 31m old)' "$1" "$2" "$3"; }
fresh stb1
dead_run r-blk s-stb-0001 '{decisions: [{id: "d1", question: "q1"}, {id: "d2", question: "q2"}],
  rulings: ["a\nauto-run: stopped forged (x) — owner session s is gone (y)"]}'
out=$(ar_in "$R" --session s-stb-0100 stop --stale --dead 2>/dev/null)
check "stop --stale: the block order" "$out" "$(stopped_as r-blk docs/blk.md s-stb-0001)
pending decision: {\"id\":\"d1\",\"question\":\"q1\"}
pending decision: {\"id\":\"d2\",\"question\":\"q2\"}
ruling: a auto-run: stopped forged (x) — owner session s is gone (y)
auto-run: end of stop r-blk"

fresh stb2
long=$(printf 'r%064d' 0)
edge=$(printf 'r%063d' 0)
dead_run "r-1 x" s-stb-0002 '{}' r-1x
dead_run "$long" s-stb-0003 '{}' long
dead_run "$edge" s-stb-0008 '{}' edge
out=$(ar_in "$R" --session s-stb-0100 stop --stale --dead 2>/dev/null)
check "stop --stale: a not-plain id ends without one" \
  "$(grep -c '^auto-run: end of stop' <<<"$out")|$(grep -cx 'auto-run: end of stop' <<<"$out")|$(grep -A1 -F "$(stopped_as "r-1 x" docs/blk.md s-stb-0002)" <<<"$out" | tail -1)" \
  "3|2|auto-run: end of stop"
check "stop --stale: a 64-character id is plain" "$(grep -cxF "auto-run: end of stop $edge" <<<"$out")" "1"

fresh stb3
printf '{"keep":1}\n' > "$TMP/victim.json"
cp "$TMP/victim.json" "$TMP/victim.orig"
dead_run r-frg s-stb-0004 '{}'
jq --arg v "x
$TMP/victim.json$(printf '\037\037')r-9$(printf '\037')s" '.spec = $v' < "$R/.dagents/sdd/auto-run/r-frg.json" > "$TMP/frg.json" \
  && mv "$TMP/frg.json" "$R/.dagents/sdd/auto-run/r-frg.json"
dead_run r-num s-stb-0005 '{spec: 5}'
ar_in "$R" --session s-stb-0100 stop --stale --dead >/dev/null 2>&1
check "stop --stale: a forged listing record touches no file" \
  "$(cmp -s "$TMP/victim.json" "$TMP/victim.orig" && echo same)|$(field "$R/.dagents/sdd/auto-run/r-frg.json" '.active')|$(field "$R/.dagents/sdd/auto-run/r-num.json" '.active')" \
  "same|false|false"

fresh stb6
dead_run r-ctl s-stb-0009 '{spec: "docs/a\u001b[2Jb.md", rulings: ["x\u001b]0;t\u0007y\u009bz\tw"]}'
out=$(ar_in "$R" --session s-stb-0100 stop --stale --dead 2>/dev/null)
check "stop --stale: control characters in a run's text are made spaces" "$out" "$(stopped_as r-ctl 'docs/a [2Jb.md' s-stb-0009)
ruling: x ]0;t y z w
auto-run: end of stop r-ctl"

fresh stb7
nl=$'r-nl\nvictim'
if : > "$TMP/$nl" 2>/dev/null; then
  # Split at its line break, the listing would name two files the run did not
  # choose: the first fails its stop and ends the whole stale stop, the second
  # is ./victim.json.
  printf '{"keep":1}\n' > "$R/victim.json"
  cp "$R/victim.json" "$TMP/victim-nl.orig"
  dead_run r-nl s-stb-0010 '{}' "$nl"
  dead_run r-after s-stb-0011 '{startedAt: "2026-01-02T00:00:00Z"}'
  ar_in "$R" --session s-stb-0100 stop --stale --dead >/dev/null 2>&1; st=$?
  check "stop --stale: a run file whose path holds a line break is left alone" \
    "$st|$(cmp -s "$R/victim.json" "$TMP/victim-nl.orig" && echo same)|$(field "$R/.dagents/sdd/auto-run/$nl.json" '.active')|$(field "$R/.dagents/sdd/auto-run/r-after.json" '.active')" \
    "0|same|true|false"
else
  printf 'skip - stop --stale: a line break in a file name needs a system that allows one\n'
fi

fresh stb4
FLK="$HERE/../../plugins/dagents/scripts/finish-lock"
ar_in "$R" --session s-stb-0006 start --spec "$SP/stb4-design.md" --isolation worktree >/dev/null 2>&1
(cd "$R" && bash "$FLK" --session s-stb-0006 take --base main >/dev/null 2>&1)
f6=$(sid_file s-stb-0006)
set_field "$f6" '.decisions = [{id: "d1"}, {id: "d2"}]'
beat_aged s-stb-0006 1860
mkdir -p "$TMP/gategit"
cat > "$TMP/gategit/git" <<GATEGIT_EOF
#!/usr/bin/env bash
if [ ! -e '$TMP/gate.count' ] && [ "\$(jq -r '.active | tostring' < '$f6' | tr -d '\r')" = false ]; then
  wc -l < '$TMP/stb4.out' | tr -d ' ' > '$TMP/gate.count'
fi
exec '$(command -v git)' "\$@"
GATEGIT_EOF
chmod +x "$TMP/gategit/git"
gate_path=$(if command -v cygpath >/dev/null 2>&1; then cygpath -u "$TMP/gategit"; else printf '%s' "$TMP/gategit"; fi)
(beat_aged s-stb-0100 0; cd "$R" && PATH="$gate_path:$PATH" bash "$AR" --session s-stb-0100 stop --stale --dead > "$TMP/stb4.out" 2>/dev/null)
check "stop --stale: the block precedes the settle" "$(cat "$TMP/gate.count" 2>/dev/null)|$(field "$f6" '.active')" "4|false"

fresh stb5
dead_run r-bad s-stb-0007 '{decisions: "oops"}'
out=$(ar_in "$R" --session s-stb-0100 stop --stale --dead 2>/dev/null)
check "stop --stale: a failed decisions read keeps the stop and end lines and says so" \
  "$(grep -cxF "$(stopped_as r-bad docs/blk.md s-stb-0007)" <<<"$out")|$(grep -cx 'auto-run: decisions unreadable' <<<"$out")|$(grep -cx 'auto-run: end of stop r-bad' <<<"$out")|$(field "$R/.dagents/sdd/auto-run/r-bad.json" '.active')" \
  "1|1|1|false"

fresh ls6
ar_in "$R" --session s-list-0024 start --spec "$SP/l24-design.md" --isolation worktree >/dev/null 2>&1
ar_in "$R" --session s-list-0025 start --spec "$SP/l25-design.md" --isolation worktree >/dev/null 2>&1
f24=$(sid_file s-list-0024) f25=$(sid_file s-list-0025) id24=$(sid_id s-list-0024)
set_field "$f24" '.rebind = true'; set_field "$f25" '.rebind = true'
c25=$(cksum < "$f25")
ar_in "$R" --session s-list-0030 rebind --to s-list-0030 --run "$id24" >/dev/null 2>&1; st1=$?
ar_in "$R" --session s-list-0030 rebind --to s-list-0030 >/dev/null 2>&1; st2=$?
err=$(ar_in "$R" --session s-list-0031 rebind --to s-list-0031 --run "$id24" 2>&1 >/dev/null); st3=$?
check "A13: rebind --run binds only the named run" \
  "$st1|$(field "$f24" '[.session, .rebind] | map(tostring) | join(",")')|$(cksum < "$f25")|$st2|$st3|$err" \
  "0|s-list-0030,false|$c25|2|4|auto-run: no clear is waiting for its session"

fresh ls8
mkdir -p "$R/.dagents/sdd/auto-run"
ago() { jq -nr --argjson s "$1" 'now - $s | floor | todate'; }
put_run() { # put_run ID JSON-FILTER — a hand-written run file
  jq -n --arg id "$1" "{runId: \$id, session: (\"s-old-\" + \$id), startedAt: \"2026-01-01T00:00:00Z\", spec: \"docs/old.md\", phase: \"spec\", isolation: \"worktree\", startCheckout: null, plan: null} + ($2)" \
    > "$R/.dagents/sdd/auto-run/$1.json"
}
put_run r1 "{active: false, stopped: null, stoppedAt: \"$(ago 172800)\"}"
put_run r2 "{active: false, stopped: \"x\", stoppedAt: \"$(ago 2678400)\"}"
put_run r3 "{active: false, stopped: \"x\", stoppedAt: \"$(ago 2505600)\"}"
put_run r4 "{active: false, stopped: null, stoppedAt: \"$(ago 43200)\"}"
put_run r5 '{active: false, stopped: "x"}'
put_run r6 '{active: false, stopped: null}'
put_run r7 '{active: true, stopped: null}'
put_run r8 '{active: true, stopped: null}'
put_run r9 '{active: true, stopped: null, session: "s-live-0009"}'
put_run r10 '{active: true, stopped: null, session: "s-live-0010"}'
beat_aged s-live-0009 0
beat_aged s-live-0010 0
touch -t 202001010000 "$R/.dagents/sdd/auto-run/r5.json" "$R/.dagents/sdd/auto-run/r6.json" "$R/.dagents/sdd/auto-run/r7.json" \
  "$R/.dagents/sdd/auto-run/r10.json"
jq -n --arg t "$(ago 172800)" '{active: false, stopped: null, stoppedAt: $t, session: "s-old-leg", spec: "docs/old.md"}' \
  > "$R/.dagents/sdd/auto-run.json"  # legacy file
: > "$R/.dagents/sdd/auto-run/r1.json.lock"; mkdir -p "$R/.dagents/sdd/auto-run/r2.json.lockd"; : > "$R/.dagents/sdd/auto-run/r3.json.lock"
ar_in "$R" --session s-list-0050 start --spec "$SP/l50-design.md" --isolation worktree >/dev/null 2>&1; st=$?
left=$(cd "$R/.dagents/sdd/auto-run" && ls *.json | grep -v -e '^r' | wc -l | tr -d ' '):$(cd "$R/.dagents/sdd/auto-run" && ls r*.json | tr '\n' ' ')
check "A16: a start sweeps the run files past their retention" \
  "$st|$left|$(no_legacy "$R")|$(ls -d "$R"/.dagents/sdd/auto-run/r1.json.lock "$R"/.dagents/sdd/auto-run/r2.json.lockd 2>/dev/null | wc -l | tr -d ' ')|$([ -e "$R/.dagents/sdd/auto-run/r3.json.lock" ] && echo kept)" \
  "0|1:r10.json r3.json r4.json r8.json r9.json |none|0|kept"

# --- auto-run in a feature workspace or lane ---
. "$HERE/fixtures/workspace.sh"
ARLIB="$HERE/../../plugins/dagents/scripts/lib/auto-run.sh"
PWT="$HERE/../../plugins/dagents/scripts/plan-worktree"
FR="$TMP/fwr"
git init -q -b main "$FR"
mkdir -p "$FR/docs/dagents/plans"
FXP=docs/dagents/plans/2026-11-29-x.md
printf '# X\n\n**Spec:** %s\n\n### Task 1: One\n\nBody.\n' "$SP/data-design.md" > "$FR/$FXP"
printf '.dagents/\n' > "$FR/.gitignore"
git -C "$FR" add -A && git -C "$FR" commit -qm init
git -C "$FR" worktree add -q -b feat/data "$TMP/fwr-data"
FWS=$(native "$(git -C "$TMP/fwr-data" rev-parse --show-toplevel)")
ws_hand "$FWS" docs/dagents/registers/data.md
ar_in "$FWS" --session s-fws-0001 start --spec "$SP/data-design.md" --isolation in-place >/dev/null 2>&1; st=$?
ff=$(run_state_file "$FR" s-fws-0001)
check "A4: a start in a workspace records the workspace branch as base — the run" \
  "$st|$(jq -r '[.base, .isolation] | join(" ")' < "$ff" | tr -d '\r')" "0|feat/data in-place"
(cd "$FWS" && bash "$PWT" cut auto/x --plan "$FXP" >/dev/null 2>&1)
ar_in "$FWS" --session s-fws-0001 setup-branch auto/x >/dev/null 2>&1; st=$?
(cd "$FWS" && AR_SESSION=s-fws-0001 bash -c '. "$1"; ar_guard' _ "$ARLIB") >/dev/null 2>&1; gst=$?
ar_in "$FWS" --session s-fws-0001 phase execute >/dev/null 2>&1; pst=$?
check "A4: a start in a workspace records the workspace branch as base — setup-branch, the guard and phase execute" \
  "$st|$gst|$pst" "0|1|0"
ar_in "$FWS" --session s-fws-0001 stop --reason "test stop" >/dev/null 2>&1

ar_in "$FWS" --session s-fws-0002 start --spec "$SP/data2-design.md" --isolation worktree >/dev/null 2>"$TMP/fws.err"; st=$?
ff=$(run_state_file "$FR" s-fws-0002)
check "isolation: --isolation worktree in a workspace records in-place — the run" \
  "$st|$(jq -r .isolation < "$ff" | tr -d '\r')" "0|in-place"
check "isolation: --isolation worktree in a workspace records in-place — the notice" \
  "$(tr -d '\r' < "$TMP/fws.err")" "auto-run: $FWS is a feature workspace; isolation in-place"
ar_in "$FWS" --session s-fws-0002 stop --reason "test stop" >/dev/null 2>&1

FL=$(ws_lane_hand "$FWS" "$FXP")
ar_in "$FL" --session s-fws-0003 start --spec "$SP/data3-design.md" --isolation in-place >/dev/null 2>&1; st=$?
ff=$(run_state_file "$FR" s-fws-0003)
ar_in "$FL" --session s-fws-0003 setup-branch feat/data--x >/dev/null 2>&1; sst=$?
check "A30: a start in a lane records the workspace branch as base" \
  "$st|$(jq -r .base < "$ff" | tr -d '\r')|$sst" "0|feat/data|0"
ar_in "$FL" --session s-fws-0003 stop --reason "test stop" >/dev/null 2>&1

err=$(cd "$FWS" && bash "$AR" --session s-fws-0009 start --spec "$SP/data4-design.md" --isolation worktree 2>&1 >/dev/null); st=$?
check "isolation: a start refused for want of a cockpit prints no isolation notice" \
  "$st|$(tr -d '\r' <<<"$err")" "2|auto-run: no live cockpit in this session"

cp "$FWS/.dagents/sdd/workspace.json" "$TMP/fws-ws.bak"
jq '.branch = ""' < "$TMP/fws-ws.bak" > "$FWS/.dagents/sdd/workspace.json"
lane_branch=$(git -C "$FL" symbolic-ref --short HEAD | tr -d '\r')
ar_in "$FL" --session s-fws-0004 start --spec "$SP/data5-design.md" --isolation in-place >/dev/null 2>&1; st=$?
ff=$(run_state_file "$FR" s-fws-0004)
check "A30: a lane whose workspace record names no branch takes its own branch as base" \
  "$st|$(jq -r .base < "$ff" | tr -d '\r')" "0|$lane_branch"
ar_in "$FL" --session s-fws-0004 stop --reason "test stop" >/dev/null 2>&1
mv -f "$TMP/fws-ws.bak" "$FWS/.dagents/sdd/workspace.json"

# --- The Node checks of the retired node-port-auto-run-runs suite, on their own HOME ---
printf '%s %s\n' "$pass" "$((fail + 1))" > "$TMP/np.counts"
(
  NP="$TMP/np"
  mkdir -p "$NP"
  export HOME="$NP/home"
  mkdir -p "$HOME"
  unset DAGENTS_IMPL DAGENTS_PAUSE_AT DAGENTS_PAUSE_DIR DAGENTS_FAIL_AT AR_VERSION_CHECKED
  NOW=1700000000
  export DAGENTS_NOW=$NOW AR_NO_BUDGET_LINE=1
  AR="$HERE/../../plugins/dagents/scripts/auto-run"
  SPEC=docs/dagents/specs/2026-10-13-widget-design.md
  np_beat() {
    local f
    f="$HOME/.claude/dagents/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
    mkdir -p "$(dirname "$f")"
    printf '%s\n' "$NOW" > "$f"
  }
  np_repo() { git init -q -b main "$1" && git -C "$1" commit -q --allow-empty -m init; }
  np_mask() { sed -E -e 's/[0-9]{10}-[0-9]+-[0-9]+/RUNID/g'; }
  np_ar() { # np_ar DIR ARG… — one call: masked stdout and stderr, and exit, in $NP/{out,err,rc}
    (cd "$1" && bash "$AR" "${@:2}" > "$NP/raw.out" 2> "$NP/raw.err")
    printf '%s' "$?" > "$NP/rc"
    np_mask < "$NP/raw.out" > "$NP/out"
    np_mask < "$NP/raw.err" > "$NP/err"
  }

  A="$NP/a" B="$NP/b" C="$NP/c" E="$NP/e" F="$NP/f" G="$NP/g"
  for r in "$A" "$B" "$C" "$E" "$F" "$G"; do np_repo "$r"; done
  for s in s-a s-b s-c s-d s-e s-f s-g s-gone; do np_beat "$s"; done

  # start
  np_ar "$A" --session s-a start --spec "$SPEC" --isolation in-place
  check "start, in-place: the register is printed" "$(cat "$NP/out")" \
    "docs/dagents/registers/$(date -d "@$NOW" +%Y-%m-%d 2>/dev/null || date -r "$NOW" +%Y-%m-%d)-widget-auto.md"
  check "start, in-place: the run is active" "$(_rs_field "$(run_state_file "$A" s-a)" active)" true
  np_ar "$A" --session s-a start --spec "$SPEC"
  check "start, the session owns a run: refused" "$(cat "$NP/rc")" 4
  np_ar "$A" --session s-a start --spec "$SPEC" --force
  mkdir -p "$B/docs/dagents/registers"
  printf '# Given\n\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n' > "$B/docs/dagents/registers/given.md"
  np_ar "$B" --session s-b start --spec "$SPEC" --register docs/dagents/registers/given.md
  check "start --register: Covers is set" "$(grep -c "^\*\*Covers:\*\* $SPEC\$" "$B/docs/dagents/registers/given.md")" 1
  np_ar "$C" --session s-c start --spec "$SPEC" --isolation in-place
  np_ar "$C" --session s-d start --spec "$SPEC" --isolation in-place
  check "start, another session's workspace: refused" "$(cat "$NP/rc")" 4
  np_ar "$C" --session s-d start --spec "$SPEC" --isolation in-place --force
  check "start --force, another session's workspace: s-c's run stopped" \
    "$(cat "$C"/.dagents/sdd/auto-run/*.json | grep -c '"stopped": "replaced by session s-d')" 1
  mkdir -p "$G/docs/dagents/registers"
  printf '# Given\n\n**Covers:** -\n' > "$G/docs/dagents/registers/given.md"
  DAGENTS_FAIL_AT=ar-set-covers np_ar "$G" --session s-g start --spec "$SPEC" --register docs/dagents/registers/given.md
  check "start, Covers cannot be set: said" "$(grep -c 'could not set \*\*Covers:\*\*' "$NP/err")" 1

  # attach
  np_ar "$A" --session s-a attach --plan docs/dagents/plans/p.md
  check "attach: the plan is recorded" "$(_rs_field "$(run_state_file "$A" s-a)" plan)" docs/dagents/plans/p.md

  # clear
  mkdir -p "$F/.dagents/handoff"
  cat > "$F/.dagents/handoff/adhoc-0a1b2c3d.md" <<'EOF'
# Handoff

Launch in `/x`:

```
cd '/x' && claude --model opus --effort high
```

Paste as the first prompt:

```
Resume the work with dagents:resume-execution.
Second line.
```
<!-- next-step: kind=adhoc key=adhoc-0a1b2c3d session=s-f subject=x at=1 -->
EOF
  np_ar "$F" --session s-f start --spec "$SPEC" --isolation in-place
  np_ar "$F" --session s-f clear
  check "clear: pending clear" "$(_rs_field "$(run_state_file "$F" s-f)" pending)" clear
  np_ar "$F" --session s-f clear --phase
  np_ar "$F" --session s-f clear
  np_ar "$F" --session s-f clear
  check "clear, third self-resume stops the run: exit 5" "$(cat "$NP/rc")" 5
  np_ar "$F" --session s-f start --spec "$SPEC" --isolation in-place
  np_ar "$B" --session s-f clear

  # setup-branch
  git -C "$F" switch -q -c feat
  printf 'x\n' > "$F/scratch.txt"
  printf 'y\n' > "$F/staged.txt"
  np_ar "$F" --session s-f setup-branch feat
  check "setup-branch: the carried paths" "$(jq -c '.carried' < "$(run_state_file "$F" s-f)" | tr -d '\r')" \
    '[".dagents/handoff/adhoc-0a1b2c3d.md","scratch.txt","staged.txt"]'

  # rebind
  RUN=$(run_state_file "$A" s-a)
  RID=$(run_state_id "$A" s-a)
  jq '.rebind = true | .pending = "clear"' < "$RUN" > "$NP/run.json" && cp "$NP/run.json" "$RUN"
  np_ar "$A" --session s-new rebind --to s-new --run "$RID"
  check "rebind: the run's session" "$(_rs_field "$RUN" session)" s-new
  np_beat s-new

  # stop, resume
  np_ar "$A" --session s-new stop --reason 'a test stop'
  check "stop --reason: stopped" "$(_rs_field "$RUN" stopped)" "a test stop"
  np_ar "$A" --session s-new resume --run "$RID"
  check "resume --run: active again" "$(_rs_field "$RUN" active)" true

  # stop --stale
  np_ar "$E" --session s-gone start --spec "$SPEC"
  np_ar "$E" --session s-gone decision add --id d1 --question 'Which one?'
  np_ar "$E" --session s-gone ruling add $'first ruling\nsecond line'
  rm -f "$HOME/.claude/dagents/sessions/cockpit/s-gone"
  np_ar "$E" stop --stale
  check "stop --stale: the stop line" "$(sed -n 1p "$NP/out")" \
    "auto-run: stopped RUNID ($SPEC) — owner session s-gone is gone (no beat, no transcript)"
  check "stop --stale: the decision and the ruling" "$(sed -n '2,$p' "$NP/out" | cut -c1-20)" "pending decision: {\"
ruling: first ruling
auto-run: end of sto"

  # A ruling add during an attach paused under the run's lock.
  np_ar "$F" --session s-f phase spec
  PAUSE="$NP/pause"
  mkdir -p "$PAUSE"
  RUNF=$(run_state_file "$F" s-f)
  (cd "$F" && DAGENTS_PAUSE_AT=ar-update-locked DAGENTS_PAUSE_DIR="$PAUSE" \
    bash "$AR" --session s-f attach --plan docs/dagents/plans/q.md > "$NP/attach.out" 2>&1; echo $? > "$NP/attach.rc") &
  apid=$!
  i=0
  while [ "$i" -lt 300 ] && [ ! -e "$PAUSE/ar-update-locked.reached" ]; do sleep 0.05; i=$((i + 1)); done
  check "concurrent: the Node attach reached the pause" "$([ -e "$PAUSE/ar-update-locked.reached" ] && echo yes)" yes
  (cd "$F" && bash "$AR" --session s-f ruling add 'a concurrent ruling' > "$NP/ruling.out" 2>&1; echo $? > "$NP/ruling.rc") &
  rpid=$!
  sleep 1
  : > "$PAUSE/ar-update-locked.go"
  wait "$apid"
  wait "$rpid"
  check "concurrent: attach exit" "$(cat "$NP/attach.rc")" 0
  check "concurrent: ruling add exit" "$(cat "$NP/ruling.rc")" 0
  check "concurrent: the plan is kept" "$(_rs_field "$RUNF" plan)" docs/dagents/plans/q.md
  check "concurrent: the ruling is kept" "$(jq -r '.rulings[0]' < "$RUNF" | tr -d '\r')" "a concurrent ruling"
  printf '%s %s\n' "$pass" "$fail" > "$TMP/np.counts"
)
read -r pass fail < "$TMP/np.counts"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
