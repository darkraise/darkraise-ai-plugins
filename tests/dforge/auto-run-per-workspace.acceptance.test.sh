#!/usr/bin/env bash
# Acceptance QA for "One auto run per execution workspace"
# (docs/dforge/specs/2026-11-29-auto-run-per-workspace-design.md): the `test`
# statements are checked through scripts/auto-run and scripts/finish-lock in
# throwaway repositories. ONLY="A3 A4" runs just those statements.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
PLUGIN="$HERE/../../plugins/dforge"
AR="$PLUGIN/scripts/auto-run"
FL="$PLUGIN/scripts/finish-lock"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
want() { [ -z "${ONLY:-}" ] && return 0; case " $ONLY " in *" $1 "*) return 0 ;; esac; return 1; }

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

SP=docs/dforge/specs
PL=docs/dforge/plans/p1.md
STATE=.dforge
REPO="" W1="" W2="" RD=""
ST=0 OUT="" ERR=""

native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s\n' "$1"; fi; }
ar() { # ar DIR SESSION ARGS…: auto-run as SESSION in DIR with its cockpit live → ST OUT ERR
  local d=$1 s=$2; shift 2
  beat_aged "$s" 0
  OUT=$(cd "$d" && timeout 60 bash "$AR" --session "$s" "$@" 2>"$TMP/err"); ST=$?
  ERR=$(tr -d '\r' < "$TMP/err"); OUT=$(printf '%s' "$OUT" | tr -d '\r')
}
fl() { # fl DIR SESSION ARGS…: finish-lock as SESSION in DIR → ST OUT ERR
  local d=$1 s=$2; shift 2
  beat_aged "$s" 0
  OUT=$(cd "$d" && timeout 60 bash "$FL" --session "$s" "$@" 2>"$TMP/err"); ST=$?
  ERR=$(tr -d '\r' < "$TMP/err"); OUT=$(printf '%s' "$OUT" | tr -d '\r')
}
mk() { # mk NAME: a repository on main with two linked worktrees → REPO W1 W2 RD
  REPO="$TMP/$1" W1="$TMP/$1-w1" W2="$TMP/$1-w2" RD="$TMP/$1/$STATE/sdd/auto-run"
  git init -q -b main "$REPO"
  git -C "$REPO" commit -q --allow-empty -m init
  git -C "$REPO" worktree add -q -b w1 "$W1"
  git -C "$REPO" worktree add -q -b w2 "$W2"
}
jf() { jq -r --arg f "$2" '.[$f] | if . == null then "null" else tostring end' < "$1" | tr -d '\r'; } # jf FILE FIELD
rid() { run_state_id "$1" "$2"; }                  # the run id of SESSION's run in REPO
rp() { printf '%s/%s/sdd/auto-run/%s.json\n' "$1" "$STATE" "$2"; } # rp REPO ID
runck() { cksum < "$(rp "$1" "$2")"; }             # one run file's checksum
allck() { cat "$1/$STATE/sdd/auto-run/"*.json 2>/dev/null | cksum; }
nfiles() { find "$1/$STATE/sdd/auto-run" -maxdepth 1 -name '*.json' 2>/dev/null | wc -l | tr -d ' '; }
top() { native "$(git -C "$1" rev-parse --show-toplevel)"; }
lockck() { cksum < "$REPO/$STATE/sdd/finish-lock.json" 2>/dev/null || echo nolock; }
lockf() { jq -r --arg f "$1" '.[$f] | if . == null then "null" else tostring end' < "$REPO/$STATE/sdd/finish-lock.json" 2>/dev/null | tr -d '\r'; }
lockstate() { if [ -f "$REPO/$STATE/sdd/finish-lock.json" ]; then lockf state; else echo none; fi; }
age_run() { # age_run REPO ID DAYS: stoppedAt and the file's modification time DAYS days ago, in hours when HOURS=1
  local unit=days epoch iso
  [ -z "${HOURS:-}" ] || unit=hours
  epoch=$(date -d "$3 $unit ago" +%s)
  iso=$(date -u -d "@$epoch" +%Y-%m-%dT%H:%M:%SZ)
  jq --arg t "$iso" '.stoppedAt = $t' < "$(rp "$1" "$2")" > "$TMP/aged" && cat "$TMP/aged" > "$(rp "$1" "$2")"
  touch -d "@$epoch" "$(rp "$1" "$2")"
}
has_all() { # has_all TEXT TOKEN…: yes when every token occurs in TEXT, in any order
  local text=$1 t; shift
  for t in "$@"; do case $text in *"$t"*) ;; *) echo "missing:$t"; return ;; esac; done
  echo yes
}
in_order() { # in_order LINE TOKEN…: yes when the tokens appear in LINE from left to right
  local rest=$1 t; shift
  for t in "$@"; do
    case $rest in *"$t"*) rest=${rest#*"$t"} ;; *) echo "missing:$t"; return ;; esac
  done
  echo yes
}
now() { date +%s; }
inplace_exec() { # inplace_exec DIR SESSION BRANCH: an in-place run at DIR goes plan, attach, branch, execute
  ar "$1" "$2" phase plan >/dev/null
  ar "$1" "$2" attach --plan "$PL" >/dev/null
  git -C "$1" checkout -q -b "$3"
  ar "$1" "$2" setup-branch "$3" >/dev/null
  ar "$1" "$2" phase execute >/dev/null
}

# blocker KIND TAG: a repository TAG with session $S1's run in the way →
# CDIR (where the second session starts), CARGS (its start flags), BID (the run).
SEQ=0
sess() { SEQ=$((SEQ + 1)); S1="qb$SEQ-1" S2="qb$SEQ-2" S3="qb$SEQ-3"; } # fresh session ids: a binding outlives its repository
blocker() {
  mk "$2"
  sess
  case $1 in
    inplace-primary)
      ar "$REPO" $S1 start --spec "$SP/one-design.md" --isolation in-place >/dev/null
      CDIR=$REPO CARGS="--isolation worktree" ;;
    inplace-wt)
      ar "$W1" $S1 start --spec "$SP/one-design.md" --isolation in-place >/dev/null
      CDIR=$W1 CARGS="" ;;
    exec-wt)
      ar "$REPO" $S1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
      ar "$REPO" $S1 phase plan >/dev/null
      ar "$REPO" $S1 attach --plan "$PL" >/dev/null
      ar "$W1" $S1 phase execute >/dev/null
      CDIR=$W1 CARGS="" ;;
    nowork-primary)
      ar "$REPO" $S1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
      CDIR=$REPO CARGS="--isolation in-place" ;;
  esac
  BID=$(rid "$REPO" $S1)
}

# --- A1 ---
if want A1; then
  mk a1
  ar "$REPO" qa01-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; s1=$ST
  ar "$REPO" qa01-2 start --spec "$SP/two-design.md" --isolation worktree >/dev/null; s2=$ST
  ar "$REPO" qa01-1 status; o1=$OUT$ERR
  ar "$REPO" qa01-2 status; o2=$OUT$ERR
  check "A1: two worktree starts from the primary: exits, files and each session's own spec" \
    "$s1|$s2|$(nfiles "$REPO")|$(grep -c "$SP/one-design.md" <<<"$o1")|$(grep -c "$SP/two-design.md" <<<"$o1")|$(grep -c "$SP/two-design.md" <<<"$o2")|$(grep -c "$SP/one-design.md" <<<"$o2")" \
    "0|0|2|1|0|1|0"

  mk a1b
  ar "$REPO" qa01-3 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; s1=$ST
  ar "$W1" qa01-4 start --spec "$SP/two-design.md" --isolation worktree >/dev/null; s2=$ST
  ar "$REPO" qa01-3 status; o1=$OUT$ERR
  ar "$W1" qa01-4 status; o2=$OUT$ERR
  check "A1: one start from the primary and one from a linked worktree" \
    "$s1|$s2|$(nfiles "$REPO")|$(grep -c "$SP/one-design.md" <<<"$o1")|$(grep -c "$SP/two-design.md" <<<"$o1")|$(grep -c "$SP/two-design.md" <<<"$o2")|$(grep -c "$SP/one-design.md" <<<"$o2")" \
    "0|0|2|1|0|1|0"
fi

# --- A2 ---
if want A2; then
  mk a2
  ar "$W1" qa02-1 start --spec "$SP/one-design.md" --isolation in-place >/dev/null
  ar "$REPO" qa02-2 start --spec "$SP/two-design.md" --isolation worktree >/dev/null
  ar "$REPO" qa02-3 start --spec "$SP/three-design.md" --isolation worktree >/dev/null
  r1=$(rid "$REPO" qa02-1) r2=$(rid "$REPO" qa02-2) r3=$(rid "$REPO" qa02-3)
  b2=$(runck "$REPO" "$r2") b3=$(runck "$REPO" "$r3")
  git -C "$W1" checkout -q -b run2
  for step in "ruling add kept" "phase plan" "attach --plan $PL" "setup-branch run2" "phase execute" "task-complete" "stop --reason qa-stop"; do
    b1=$(runck "$REPO" "$r1")
    ar "$W1" qa02-1 $step >/dev/null; st=$ST
    changed=$([ "$(runck "$REPO" "$r1")" != "$b1" ] && echo changed || echo same)
    want_changed=changed
    case $step in task-complete | attach* | setup-branch*) want_changed=$changed ;; esac
    check "A2: '$step' by one session leaves the other run files unchanged" \
      "$st|$changed|$(runck "$REPO" "$r2")|$(runck "$REPO" "$r3")" "0|$want_changed|$b2|$b3"
  done
  before=$(allck "$REPO")
  ar "$REPO" qa02-none total holds >/dev/null
  check "A2: total from a session that owns no run changes no run file and exits 3" \
    "$ST|$(allck "$REPO")" "3|$before"
fi

# --- A3 ---
if want A3; then
  for kind in inplace-primary inplace-wt exec-wt; do
    blocker "$kind" "a3-$kind"
    before=$(allck "$REPO")
    ar "$CDIR" $S2 start --spec "$SP/two-design.md" $CARGS >/dev/null
    check "A3: start in the workspace of a live run exits 4 and names it ($kind)" \
      "$ST|$([[ $ERR$OUT == *"$BID"* ]] && echo named)|$(nfiles "$REPO")|$(allck "$REPO")" "4|named|1|$before"
  done
  mk a3-ctl
  sess
  ar "$REPO" $S1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
  ar "$REPO" $S1 phase plan >/dev/null
  ar "$REPO" $S1 attach --plan "$PL" >/dev/null
  ar "$W1" $S2 start --spec "$SP/two-design.md" >/dev/null
  check "A3: a worktree run has no workspace before its phase execute, so a start in the checkout it will use exits 0" "$ST" "0"
fi

# --- A4 ---
if want A4; then
  blocker nowork-primary a4
  before=$(allck "$REPO")
  ar "$REPO" $S2 start --spec "$SP/two-design.md" --isolation in-place >/dev/null
  check "A4: an in-place start in the primary exits 4 while a worktree run there has no workspace" \
    "$ST|$([[ $ERR$OUT == *"$BID"* ]] && echo named)|$(nfiles "$REPO")|$(allck "$REPO")" "4|named|1|$before"
  ar "$REPO" $S3 start --spec "$SP/three-design.md" --isolation worktree >/dev/null
  check "A4: a worktree start in the primary still exits 0 beside it" "$ST|$(nfiles "$REPO")" "0|2"
fi

# --- A5 ---
if want A5; then
  for kind in inplace-primary exec-wt nowork-primary; do
    for how in stop gone; do
      blocker "$kind" "a5-$kind-$how"
      if [ "$how" = stop ]; then ar "$REPO" $S1 stop --reason "qa-stop" >/dev/null; else beat_aged $S1 200; fi
      ar "$CDIR" $S2 start --spec "$SP/two-design.md" $CARGS >/dev/null
      check "A5: the start exits 0 once the run in the way has $how ($kind)" "$ST|$(nfiles "$REPO")" "0|2"
    done
  done
fi

# --- A6 ---
if want A6; then
  mk a6
  ar "$REPO" qa06-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
  old=$(rid "$REPO" qa06-1)
  ar "$W1" qa06-3 start --spec "$SP/three-design.md" --isolation in-place >/dev/null
  r3=$(rid "$REPO" qa06-3)
  ar "$W1" qa06-3 stop --reason "qa-stop" >/dev/null
  ar "$REPO" qa06-1 start --spec "$SP/two-design.md" --isolation worktree >/dev/null
  check "A6: a second start by the session that owns an active run exits 4" "$ST|$(nfiles "$REPO")|$(jf "$(rp "$REPO" "$old")" active)" "4|2|true"
  ar "$W1" qa06-1 resume --run "$r3" >/dev/null
  check "A6: resume by the session that owns an active run exits 4" \
    "$ST|$(jf "$(rp "$REPO" "$r3")" active)|$(jf "$(rp "$REPO" "$old")" active)|$(jf "$(rp "$REPO" "$old")" session)" "4|false|true|qa06-1"
  ar "$REPO" qa06-1 start --spec "$SP/two-design.md" --isolation worktree --force >/dev/null; st=$ST
  new=$(rid "$REPO" qa06-1)
  check "A6: start --force leaves the replaced run's file, inactive with its reason, and starts the new run" \
    "$st|$([ -f "$(rp "$REPO" "$old")" ] && echo kept)|$(jf "$(rp "$REPO" "$old")" active)|$(jf "$(rp "$REPO" "$old")" stopped)|$([ "$new" != "$old" ] && echo new)|$(jf "$(rp "$REPO" "$new")" active)|$(jf "$(rp "$REPO" "$new")" spec)" \
    "0|kept|false|replaced by a new start|new|true|$SP/two-design.md"
  ar "$REPO" qa06-1 stop --reason "qa-stop" >/dev/null
  ar "$W1" qa06-1 resume --run "$r3" >/dev/null
  check "A6: the same resume exits 0 once the session owns no active run" "$ST|$(jf "$(rp "$REPO" "$r3")" active)" "0|true"
fi

# --- A7 ---
if want A7; then
  for kind in inplace-primary exec-wt nowork-primary; do
    blocker "$kind" "a7-$kind"
    ar "$CDIR" $S2 start --spec "$SP/two-design.md" $CARGS --force >/dev/null; st=$ST
    new=$(rid "$REPO" $S2)
    check "A7: start --force replaces the run in the way and names the caller's session ($kind)" \
      "$st|$([ -f "$(rp "$REPO" "$BID")" ] && echo kept)|$(jf "$(rp "$REPO" "$BID")" active)|$(jf "$(rp "$REPO" "$BID")" stopped | grep -c "$S2")|$([ "$new" != "$BID" ] && echo new)|$(jf "$(rp "$REPO" "$new")" active)|$(nfiles "$REPO")" \
      "0|kept|false|1|new|true|2"
  done
fi

# --- A8 ---
if want A8; then
  mk a8
  ar "$REPO" qa08-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
  ar "$REPO" qa08-1 phase plan >/dev/null
  ar "$REPO" qa08-1 attach --plan "$PL" >/dev/null
  r1=$(rid "$REPO" qa08-1)
  check "A8: before phase execute the run has no workspace" "$(jf "$(rp "$REPO" "$r1")" workspace)" "null"
  ar "$W1" qa08-1 phase execute >/dev/null
  check "A8: phase execute from W records the workspace W" \
    "$ST|$(jf "$(rp "$REPO" "$r1")" workspace)|$(jf "$(rp "$REPO" "$r1")" phase)" "0|$(top "$W1")|execute"

  mk a8b
  ar "$W2" qa08-2 start --spec "$SP/two-design.md" --isolation in-place >/dev/null
  r2=$(rid "$REPO" qa08-2)
  ar "$REPO" qa08-3 start --spec "$SP/three-design.md" --isolation worktree >/dev/null
  ar "$REPO" qa08-3 phase plan >/dev/null
  ar "$REPO" qa08-3 attach --plan "$PL" >/dev/null
  r3=$(rid "$REPO" qa08-3)
  b2=$(runck "$REPO" "$r2")
  ar "$W2" qa08-3 phase execute >/dev/null
  check "A8: phase execute from another live run's workspace exits 4, names it and records nothing" \
    "$ST|$([[ $ERR$OUT == *"$r2"* ]] && echo named)|$(jf "$(rp "$REPO" "$r3")" workspace)|$(jf "$(rp "$REPO" "$r3")" phase)|$(runck "$REPO" "$r2")" \
    "4|named|null|plan|$b2"
fi

# --- A9 ---
if want A9; then
  legacy_from() { # legacy_from SESSION: SESSION's worktree run in the primary, moved to the legacy path
    ar "$REPO" "$1" start --spec "$SP/one-design.md" --isolation worktree >/dev/null
    local f; f=$(run_state_file "$REPO" "$1")
    mv "$f" "$REPO/$STATE/sdd/auto-run.json"
    rm -rf "$RD"
  }
  LEG="legacy-a9"
  mk "$LEG"
  legacy_from qa09-1
  LF="$REPO/$STATE/sdd/auto-run.json"
  ar "$REPO" qa09-1 status
  check "A9: status by the bound session reads the legacy file" "$ST|$([[ $OUT$ERR == *"$SP/one-design.md"* ]] && echo spec)" "0|spec"
  ar "$REPO" qa09-1 ruling add "legacy ruling" >/dev/null
  check "A9: ruling add acts on the legacy file in place" "$ST|$(jq -r '.rulings | join(",")' < "$LF" | tr -d '\r')|$([ -d "$RD" ] && echo dir || echo nodir)" "0|legacy ruling|nodir"
  ar "$REPO" qa09-1 phase plan >/dev/null
  check "A9: phase plan acts on the legacy file in place" "$ST|$(jf "$LF" phase)|$([ -d "$RD" ] && echo dir || echo nodir)" "0|plan|nodir"
  ar "$REPO" qa09-1 stop --reason "qa-stop" >/dev/null
  check "A9: stop acts on the legacy file in place" "$ST|$(jf "$LF" active)|$(jf "$LF" stopped)|$([ -d "$RD" ] && echo dir || echo nodir)" "0|false|qa-stop|nodir"

  mk legacy-a9b
  legacy_from qa09-3
  LF="$REPO/$STATE/sdd/auto-run.json"
  before=$(cksum < "$LF")
  ar "$REPO" qa09-4 start --spec "$SP/two-design.md" --isolation worktree >/dev/null
  check "A9: a second session's worktree start in the primary exits 0, creates a run file and leaves the legacy file's bytes" \
    "$ST|$(nfiles "$REPO")|$(cksum < "$LF")" "0|1|$before"
fi

# --- A10 ---
if want A10; then
  mk a10
  ar "$REPO" qa10-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
  ar "$W1" qa10-2 start --spec "$SP/two-design.md" --isolation in-place >/dev/null
  ar "$REPO" qa10-1 phase plan >/dev/null
  ar "$REPO" qa10-1 attach --plan "$PL" >/dev/null
  ar "$W2" qa10-1 phase execute >/dev/null
  ar "$W2" qa10-1 task-complete >/dev/null
  ar "$REPO" qa10-1 ruling add x >/dev/null
  ar "$REPO" qa10-1 decision add --id d1 --question q >/dev/null
  ar "$REPO" qa10-3 total holds >/dev/null
  ar "$REPO" qa10-3 stop --stale >/dev/null
  ar "$REPO" qa10-1 stop --reason qa-stop >/dev/null
  ar "$W2" qa10-1 resume >/dev/null
  ar "$REPO" qa10-1 start --spec "$SP/three-design.md" --force >/dev/null
  ar "$REPO" qa10-4 start --spec "$SP/four-design.md" --isolation worktree >/dev/null
  beat_aged qa10-4 200
  ar "$REPO" qa10-3 stop --stale >/dev/null
  ar "$REPO" qa10-3 list >/dev/null
  ar "$REPO" qa10-3 counters >/dev/null
  ar "$REPO" qa10-3 pending >/dev/null
  fl "$REPO" qa10-1 take >/dev/null
  fl "$REPO" qa10-1 release >/dev/null
  check "A10: no command created the legacy file" "$([ -e "$REPO/$STATE/sdd/auto-run.json" ] && echo legacy || echo none)|$([ -d "$RD" ] && echo dir)" "none|dir"
fi

# --- A11 ---
if want A11; then
  mk a11
  ar "$W1" qa11-1 start --spec "$SP/one-design.md" --isolation in-place >/dev/null; r1=$(rid "$REPO" qa11-1)
  ar "$W1" qa11-1 stop --reason "qa-one" >/dev/null
  ar "$W2" qa11-2 start --spec "$SP/two-design.md" --isolation in-place >/dev/null; r2=$(rid "$REPO" qa11-2)
  ar "$W2" qa11-2 stop --reason "qa-two" >/dev/null
  ar "$REPO" qa11-3 resume >/dev/null
  check "A11: resume from a checkout that is neither workspace exits 4 and lists both runs" \
    "$ST|$([[ $OUT$ERR == *"$r1"* ]] && echo one)|$([[ $OUT$ERR == *"$r2"* ]] && echo two)|$(jf "$(rp "$REPO" "$r1")" active)|$(jf "$(rp "$REPO" "$r2")" active)" \
    "4|one|two|false|false"
  ar "$W1" qa11-3 resume >/dev/null
  check "A11: resume from the workspace of one resumes that one" \
    "$ST|$(jf "$(rp "$REPO" "$r1")" active)|$(jf "$(rp "$REPO" "$r1")" session)|$(jf "$(rp "$REPO" "$r2")" active)" "0|true|qa11-3|false"
  ar "$W1" qa11-3 stop --reason "qa-three" >/dev/null
  ar "$REPO" qa11-3 resume --run "$r2" >/dev/null
  check "A11: resume --run resumes the named run" \
    "$ST|$(jf "$(rp "$REPO" "$r2")" active)|$(jf "$(rp "$REPO" "$r2")" session)|$(jf "$(rp "$REPO" "$r1")" active)" "0|true|qa11-3|false"
fi

# --- A12 ---
if want A12; then
  mk a12
  ar "$REPO" qa12-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; r1=$(rid "$REPO" qa12-1)
  ar "$W1" qa12-2 start --spec "$SP/two-design.md" --isolation in-place >/dev/null; r2=$(rid "$REPO" qa12-2)
  ar "$REPO" qa12-3 start --spec "$SP/three-design.md" --isolation worktree >/dev/null; r3=$(rid "$REPO" qa12-3)
  ar "$W2" qa12-4 start --spec "$SP/four-design.md" --isolation in-place >/dev/null; r4=$(rid "$REPO" qa12-4)
  ar "$W2" qa12-4 stop --reason "qa-four" >/dev/null
  beat_aged qa12-1 200; beat_aged qa12-2 200
  b3=$(runck "$REPO" "$r3") b4=$(runck "$REPO" "$r4")
  ar "$REPO" qa12-5 stop --stale
  check "A12: stop --stale stops every run whose owner is gone and prints each" \
    "$ST|$(jf "$(rp "$REPO" "$r1")" active)|$(jf "$(rp "$REPO" "$r2")" active)|$([[ $OUT == *"$r1"* && $OUT == *"$r2"* ]] && echo both)|$([[ $OUT == *"$r3"* ]] && echo livelisted)" \
    "0|false|false|both|"
  check "A12: stop --stale leaves the run whose owner lives and the stopped run as they were" \
    "$(jf "$(rp "$REPO" "$r3")" active)|$(runck "$REPO" "$r3")|$(runck "$REPO" "$r4")" "true|$b3|$b4"
  ar "$REPO" qa12-5 stop --stale >/dev/null
  check "A12: stop --stale exits 3 when no owner is gone" "$ST|$(jf "$(rp "$REPO" "$r3")" active)" "3|true"
fi

# --- A13 ---
if want A13; then
  mk a13
  ar "$REPO" qa13-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; r1=$(rid "$REPO" qa13-1)
  ar "$REPO" qa13-2 start --spec "$SP/two-design.md" --isolation worktree >/dev/null; r2=$(rid "$REPO" qa13-2)
  for r in "$r1" "$r2"; do
    jq '.rebind = true | .pending = "clear"' < "$(rp "$REPO" "$r")" > "$TMP/rb" && cat "$TMP/rb" > "$(rp "$REPO" "$r")"
  done
  b2=$(runck "$REPO" "$r2")
  ar "$REPO" qa13-x rebind --to qa13-x
  check "A13: rebind without --run exits 2 and changes no run" "$ST|$(runck "$REPO" "$r2")|$(jf "$(rp "$REPO" "$r1")" session)" "2|$b2|qa13-1"
  ar "$REPO" qa13-x rebind --to qa13-x --run "$r1"
  check "A13: rebind --to X --run R binds R to X and leaves the other run waiting" \
    "$ST|$(jf "$(rp "$REPO" "$r1")" session)|$(jf "$(rp "$REPO" "$r2")" session)|$(jf "$(rp "$REPO" "$r2")" rebind)|$(runck "$REPO" "$r2")" \
    "0|qa13-x|qa13-2|true|$b2"
fi

# --- A14 ---
if want A14; then
  mk a14
  ar "$REPO" qa14-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; r1=$(rid "$REPO" qa14-1)
  ar "$W1" qa14-2 start --spec "$SP/two-design.md" --isolation in-place >/dev/null; r2=$(rid "$REPO" qa14-2)
  ar "$W2" qa14-3 start --spec "$SP/three-design.md" --isolation in-place >/dev/null; r3=$(rid "$REPO" qa14-3)
  ar "$W2" qa14-3 stop >/dev/null
  ar "$REPO" qa14-4 start --spec "$SP/four-design.md" --isolation worktree >/dev/null; r4=$(rid "$REPO" qa14-4)
  ar "$REPO" qa14-4 stop --reason "qa-four" >/dev/null
  beat_aged qa14-2 200
  ar "$REPO" qa14-9 list
  lines=$(grep -c . <<<"$OUT")
  line_of() { grep -F "$1" <<<"$OUT" | head -1; }
  check "A14: list exits 0 and prints one line per run" "$ST|$lines" "0|4"
  check "A14: the active worktree run's line" \
    "$(in_order "$(line_of "$r1")" "$r1" active spec worktree qa14-1 live none "$SP/one-design.md")" yes
  check "A14: the gone in-place run's line names its workspace" \
    "$(in_order "$(line_of "$r2")" "$r2" active spec in-place qa14-2 gone "$(top "$W1")" "$SP/two-design.md")" yes
  check "A14: a run stopped with no reason is finished" \
    "$(in_order "$(line_of "$r3")" "$r3" finished spec in-place qa14-3 "$(top "$W2")" "$SP/three-design.md")" yes
  check "A14: a run stopped with a reason is stopped" \
    "$(in_order "$(line_of "$r4")" "$r4" stopped spec worktree qa14-4 none "$SP/four-design.md")" yes

  mk legacy-a14b
  ar "$REPO" qa14-5 list
  check "A14: list prints nothing and exits 0 when there is no run" "$ST|$OUT" "0|"
  ar "$REPO" qa14-6 start --spec "$SP/five-design.md" --isolation worktree >/dev/null
  f=$(run_state_file "$REPO" qa14-6)
  jq 'del(.runId)' < "$f" > "$TMP/lg" && mv "$TMP/lg" "$REPO/$STATE/sdd/auto-run.json"
  rm -rf "$RD"
  ar "$REPO" qa14-5 list
  check "A14: the legacy file without a run id is listed as legacy" "$ST|$(in_order "$OUT" legacy active spec worktree qa14-6 "$SP/five-design.md")|$(grep -c . <<<"$OUT")" "0|yes|1"
fi

# --- A15 ---
if want A15; then
  mk a15
  LOG="$REPO/$STATE/sdd/auto-run-log.tsv"
  rows_of() { tail -n +"$(($1 + 1))" "$LOG" 2>/dev/null | tr -d '\r'; }
  nrows() { [ -f "$LOG" ] && grep -c . "$LOG" || echo 0; }
  n=0
  ar "$REPO" qa15-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; r1=$(rid "$REPO" qa15-1)
  got=$(rows_of "$n" | awk -F'\t' -v id="$r1" 'NF >= 6 && $6 == id { ok++ } NF < 6 || $6 != id { bad++ } END { print (ok + 0) ">0|" (bad + 0) }')
  check "A15: the rows a start appends carry the run id in the sixth column" "$([ "${got%%|*}" != "0>0" ] && echo some)|${got##*|}" "some|0"
  n=$(nrows)
  ar "$REPO" qa15-2 start --spec "$SP/two-design.md" --isolation worktree >/dev/null; r2=$(rid "$REPO" qa15-2)
  ar "$REPO" qa15-2 phase plan >/dev/null
  ar "$REPO" qa15-2 ruling add x >/dev/null
  ar "$REPO" qa15-2 stop --reason qa-stop >/dev/null
  got=$(rows_of "$n" | awk -F'\t' -v id="$r2" 'NF >= 6 && $6 == id { ok++ } NF < 6 || $6 != id { bad++ } END { print (ok + 0) "|" (bad + 0) }')
  check "A15: every row the second run appends carries the second run's id" "$([ "${got%%|*}" -ge 3 ] && echo some)|${got##*|}" "some|0"
  n=$(nrows)
  ar "$REPO" qa15-1 phase plan >/dev/null
  ar "$REPO" qa15-1 stop --reason qa-stop >/dev/null
  got=$(rows_of "$n" | awk -F'\t' -v id="$r1" 'NF >= 6 && $6 == id { ok++ } NF < 6 || $6 != id { bad++ } END { print (ok + 0) "|" (bad + 0) }')
  check "A15: every row the first run appends later carries the first run's id" "$([ "${got%%|*}" -ge 2 ] && echo some)|${got##*|}" "some|0"
fi

# --- A16 ---
if want A16; then
  mk a16
  ids=()
  for i in 1 2 3 4 5 6 7 8 9; do
    ar "$REPO" "qa16-$i" start --spec "$SP/s$i-design.md" --isolation worktree >/dev/null
    ids[$i]=$(rid "$REPO" "qa16-$i")
  done
  for i in 1 2 3 4 5 6 7 8; do ar "$REPO" "qa16-$i" stop >/dev/null; done # finished: no reason
  for i in 3 4 5 6 7 8; do # stopped with a reason: rewrite the state the stop wrote
    jq '.stopped = "qa-reason"' < "$(rp "$REPO" "${ids[$i]}")" > "$TMP/x" && cat "$TMP/x" > "$(rp "$REPO" "${ids[$i]}")"
  done
  age_run "$REPO" "${ids[1]}" 2                               # finished 2 days ago: deleted
  HOURS=1 age_run "$REPO" "${ids[2]}" 20                      # finished 20 hours ago: kept
  age_run "$REPO" "${ids[3]}" 31                              # stopped 31 days ago: deleted
  age_run "$REPO" "${ids[4]}" 29                              # stopped 29 days ago: kept
  age_run "$REPO" "${ids[5]}" 2                               # stopped 2 days ago: kept
  jq 'del(.stoppedAt)' < "$(rp "$REPO" "${ids[6]}")" > "$TMP/x" && cat "$TMP/x" > "$(rp "$REPO" "${ids[6]}")"
  touch -d "@$(date -d '31 days ago' +%s)" "$(rp "$REPO" "${ids[6]}")" # no stoppedAt: modification time 31 days: deleted
  jq 'del(.stoppedAt)' < "$(rp "$REPO" "${ids[7]}")" > "$TMP/x" && cat "$TMP/x" > "$(rp "$REPO" "${ids[7]}")"
  touch -d "@$(date -d '29 days ago' +%s)" "$(rp "$REPO" "${ids[7]}")" # modification time 29 days: kept
  jq 'del(.stoppedAt) | .stopped = null' < "$(rp "$REPO" "${ids[8]}")" > "$TMP/x" && cat "$TMP/x" > "$(rp "$REPO" "${ids[8]}")"
  touch -d "@$(date -d '3 days ago' +%s)" "$(rp "$REPO" "${ids[8]}")" # finished, no stoppedAt, modified 3 days ago: deleted
  touch -d "@$(date -d '40 days ago' +%s)" "$(rp "$REPO" "${ids[9]}")" # an active run of a live owner, old file: kept
  ar "$REPO" qa16-new start --spec "$SP/new-design.md" --isolation worktree >/dev/null; st=$ST
  have() { [ -f "$(rp "$REPO" "$1")" ] && echo y || echo n; }
  check "A16: a start deletes runs that finished over a day ago or stopped with a reason over 30 days ago" \
    "$st|$(have "${ids[1]}")|$(have "${ids[3]}")|$(have "${ids[6]}")|$(have "${ids[8]}")" "0|n|n|n|n"
  check "A16: a start keeps active runs and runs that ended later" \
    "$(have "${ids[2]}")|$(have "${ids[4]}")|$(have "${ids[5]}")|$(have "${ids[7]}")|$(have "${ids[9]}")|$(have "$(rid "$REPO" qa16-new)")" "y|y|y|y|y|y"
fi

# --- A19 ---
if want A19; then
  mk a19
  inprog() { # inprog REPO: inProgress with no ledger sources, one reason per line
    (cd "$1" && timeout 60 node --input-type=module -e '
      import { pathToFileURL } from "node:url";
      const { inProgress } = await import(pathToFileURL(process.argv[1]).href);
      const cfg = { repoRoot: process.argv[2], progress: { applied: "local" }, documents: { applied: "local" } };
      for (const one of inProgress(cfg, [process.argv[2]])) console.log(one);
    ' "$(native "$PLUGIN/scripts/lib/darkmem-reconcile.mjs")" "$1" 2>&1) | tr -d '\r'
  }
  ar "$REPO" qa19-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; r1=$(rid "$REPO" qa19-1)
  ar "$REPO" qa19-2 start --spec "$SP/two-design.md" --isolation worktree >/dev/null; r2=$(rid "$REPO" qa19-2)
  check "A19: inProgress reports an active auto run when run files are active" "$(inprog "$REPO")" "an auto run is active"
  ar "$REPO" qa19-1 stop --reason qa-stop >/dev/null
  check "A19: inProgress reports it while any one run file is active" "$(inprog "$REPO")" "an auto run is active"
  ar "$REPO" qa19-2 stop --reason qa-stop >/dev/null
  check "A19: inProgress reports no auto run once every run file is inactive" "$(inprog "$REPO")" ""

  # ss_prune keeps the binding of a session whose run in its primary is active
  old() { touch -d "@$(date -d '40 days ago' +%s)" "$HOME/.claude/dforge/sessions/run/$1.json" "$HOME/.claude/dforge/sessions/run/$1.seen" 2>/dev/null; }
  prune() { bash -c ". '$PLUGIN/scripts/lib/session-state.sh'; ss_prune" >/dev/null 2>&1; }
  bound() { [ -f "$HOME/.claude/dforge/sessions/run/$1.json" ] && echo kept || echo gone; }
  mk a19b
  ar "$REPO" qa19-3 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
  ar "$REPO" qa19-4 start --spec "$SP/two-design.md" --isolation worktree >/dev/null
  ar "$REPO" qa19-4 stop --reason qa-stop >/dev/null
  check "A19: both bindings exist after the starts" "$(bound qa19-3)|$(bound qa19-4)" "kept|kept"
  old qa19-3; old qa19-4
  prune
  check "A19: ss_prune keeps a 40-day-old binding while its session's run is active and prunes the other" "$(bound qa19-3)|$(bound qa19-4)" "kept|gone"
  ar "$REPO" qa19-3 stop --reason qa-stop >/dev/null
  old qa19-3
  prune
  check "A19: ss_prune prunes that binding once the run stopped" "$(bound qa19-3)" "gone"
fi

# --- A20 ---
if want A20; then
  mk a20
  git -C "$REPO" branch dev
  for pair in "main dev" "dev main" "main main"; do
    set -- $pair
    fl "$REPO" qa20-1 take --plan docs/dforge/plans/p1.md --base "$1"; s1=$ST
    fl "$REPO" qa20-2 take --wait 0 --plan docs/dforge/plans/p2.md --base "$2"; s2=$ST; msg=$OUT$ERR
    check "A20: the second session's take exits 4 and names the holder and its plan (bases $1 / $2)" \
      "$s1|$s2|$([[ $msg == *qa20-1* ]] && echo holder)|$([[ $msg == *docs/dforge/plans/p1.md* ]] && echo plan)" "0|4|holder|plan"
    fl "$REPO" qa20-1 release >/dev/null
    fl "$REPO" qa20-2 take --plan docs/dforge/plans/p2.md --base "$2"
    check "A20: after release the second take exits 0 (bases $1 / $2)" "$ST|$(lockf holder | tr -d '\n')" "0|$(jq -c . <<<'{"kind":"session","id":"qa20-2"}' | tr -d '\r\n')"
    fl "$REPO" qa20-2 release >/dev/null
  done
  fl "$REPO" qa20-1 take >/dev/null
  fl "$REPO" qa20-2 take --wait 0 >/dev/null; s2=$ST
  beat_aged qa20-1 200
  fl "$REPO" qa20-2 take >/dev/null
  check "A20: once the holder is gone the second take exits 0" "$s2|$ST|$(lockf session)" "4|0|qa20-2"
fi

# --- A21 ---
if want A21; then
  mk a21
  fl "$REPO" qa21-1 take >/dev/null
  ( sleep 1; cd "$REPO" && bash "$FL" --session qa21-1 release >/dev/null 2>&1 ) &
  rel=$!
  t0=$(now)
  fl "$REPO" qa21-2 take --wait 20; st=$ST
  t1=$(now)
  wait "$rel"
  check "A21: take --wait 20 exits 0 within 20 seconds when the holder releases meanwhile" "$st|$([ $((t1 - t0)) -le 20 ] && echo in-time)|$(lockf session)" "0|in-time|qa21-2"
  fl "$REPO" qa21-2 release >/dev/null

  ar "$REPO" qa21-3 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
  fl "$REPO" qa21-3 take >/dev/null
  held=$(lockstate)
  ar "$REPO" qa21-3 stop --reason qa-stop >/dev/null
  fl "$REPO" qa21-3 status
  check "A21: auto-run stop releases a held lock of its run whose base has not moved" "$held|$(lockstate)|$OUT" "held|none|finish-lock: free"
fi

# --- A23 ---
if want A23; then
  mk a23
  line_of() { grep -c '^preflight: a start here would be refused: ' <<<"$OUT"; }
  ar "$REPO" qa23-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; r1=$(rid "$REPO" qa23-1)
  ar "$REPO" qa23-9 preflight --isolation in-place
  check "A23: refused by c (a worktree run with no workspace in the primary): the line, naming the run" \
    "$ST|$(line_of)|$([[ $OUT == *"$r1"* ]] && echo named)" "0|1|named"
  ar "$REPO" qa23-9 preflight --isolation worktree
  check "A23: a worktree start in the primary is not refused by c: no line" "$ST|$(line_of)" "0|0"
  ar "$W1" qa23-2 start --spec "$SP/two-design.md" --isolation in-place >/dev/null; r2=$(rid "$REPO" qa23-2)
  ar "$W1" qa23-9 preflight --isolation worktree
  check "A23: refused by b (the workspace of a live in-place run): the line, naming the run" \
    "$ST|$(line_of)|$([[ $OUT == *"$r2"* ]] && echo named)" "0|1|named"
  ar "$W2" qa23-9 preflight --isolation worktree
  check "A23: a free linked worktree: no line" "$ST|$(line_of)" "0|0"
  ar "$REPO" qa23-1 stop --reason qa-stop >/dev/null
  fl "$REPO" qa23-3 take >/dev/null
  ar "$REPO" qa23-9 preflight --isolation in-place
  check "A23: refused by d (another session holds a held finish lock): the line, naming the holder" \
    "$ST|$(line_of)|$([[ $OUT == *qa23-3* ]] && echo named)" "0|1|named"
  ar "$REPO" qa23-9 preflight --isolation worktree
  check "A23: a held lock does not refuse a worktree start: no line" "$ST|$(line_of)" "0|0"
  fl "$REPO" qa23-3 release >/dev/null
  ar "$REPO" qa23-9 preflight --isolation in-place
  check "A23: the free primary: no line" "$ST|$(line_of)" "0|0"
fi

# --- A27 ---
if want A27; then
  for iso1 in in-place worktree; do
    for phase in spec execute; do
      mk "a27-$iso1-$phase"
      sess
      ar "$W1" $S1 start --spec "$SP/one-design.md" --isolation "$iso1" >/dev/null
      if [ "$phase" = execute ]; then
        if [ "$iso1" = in-place ]; then inplace_exec "$W1" $S1 run27
        else
          ar "$W1" $S1 phase plan >/dev/null
          ar "$W1" $S1 attach --plan "$PL" >/dev/null
          ar "$W1" $S1 phase execute >/dev/null
        fi
      fi
      for iso2 in in-place worktree; do
        before=$(allck "$REPO")
        ar "$W1" $S2 start --spec "$SP/two-design.md" --isolation "$iso2" >/dev/null
        check "A27: a second $iso2 start in the worktree exits 4 beside a live $iso1 run in its $phase phase" "$ST|$(nfiles "$REPO")|$(allck "$REPO")" "4|1|$before"
      done
    done
  done
fi

# --- A28 ---
if want A28; then
  mk a28
  ar "$REPO" qa28-1 start --spec "$SP/one-design.md" --isolation in-place >/dev/null
  fl "$REPO" qa28-2 take; st2=$ST; l2=$(lockstate)
  fl "$REPO" qa28-1 take; st1=$ST
  check "A28: take exits 4 while the primary is another live run's workspace, and 0 for that run itself" "$st2|$l2|$st1|$(lockstate)" "4|none|0|held"
  fl "$REPO" qa28-1 release >/dev/null
  ar "$REPO" qa28-1 stop --reason qa-stop >/dev/null

  mk a28b
  fl "$REPO" qa28-3 take >/dev/null
  ar "$REPO" qa28-4 start --spec "$SP/two-design.md" --isolation in-place >/dev/null; s1=$ST
  ar "$REPO" qa28-4 start --spec "$SP/two-design.md" --isolation in-place --force >/dev/null; s2=$ST
  check "A28: an in-place start in the primary exits 4, with or without --force, while another session holds a held lock" \
    "$s1|$s2|$(nfiles "$REPO")|$(lockstate)" "4|4|0|held"
fi

# --- A29 ---
if want A29; then
  mk a29
  ar "$REPO" qa29-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
  fl "$REPO" qa29-1 take --plan docs/dforge/plans/p1.md >/dev/null
  head=$(git -C "$REPO" rev-parse HEAD)
  fl "$REPO" qa29-1 fail; sf=$ST
  t0=$(now)
  fl "$REPO" qa29-2 take --wait 40; s2=$ST; msg=$OUT$ERR
  t1=$(now)
  check "A29: after fail another session's take exits 5 at once and prints the plan and the failed head" \
    "$sf|$s2|$([ $((t1 - t0)) -lt 30 ] && echo at-once)|$([[ $msg == *docs/dforge/plans/p1.md* ]] && echo plan)|$([[ $msg == *"${head:0:7}"* ]] && echo head)|$(lockstate)" \
    "0|5|at-once|plan|head|failed"
  before=$(lockck)
  ar "$REPO" qa29-1 stop --reason qa-stop >/dev/null
  check "A29: auto-run stop by the holder leaves the failed lock as it is" "$(lockck)|$(lockstate)" "$before|failed"
  fl "$REPO" qa29-3 clear
  check "A29: clear removes a failed lock from any session" "$ST|$(lockstate)" "0|none"
  fl "$REPO" qa29-4 take >/dev/null
  fl "$REPO" qa29-5 clear
  check "A29: clear on a held lock exits 4 and leaves it" "$ST|$(lockstate)" "4|held"
fi

# --- A30 ---
if want A30; then
  mk a30
  ar "$REPO" qa30-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; r1=$(rid "$REPO" qa30-1)
  fl "$REPO" qa30-1 take >/dev/null
  bh=$(lockf baseHead) pb=$(lockf primaryBranch)
  git -C "$REPO" checkout -q -b other
  git -C "$REPO" commit -q --allow-empty -m moved
  jq '.rebind = true | .pending = "clear"' < "$(rp "$REPO" "$r1")" > "$TMP/rb" && cat "$TMP/rb" > "$(rp "$REPO" "$r1")"
  ar "$REPO" qa30-new rebind --to qa30-new --run "$r1"; sr=$ST
  fl "$REPO" qa30-new take; st=$ST
  check "A30: a run rebound to a new session still holds the lock: take exits 0 and keeps baseHead and primaryBranch" \
    "$sr|$st|$(lockf baseHead)|$(lockf primaryBranch)|$(lockstate)" "0|0|$bh|$pb|held"
  fl "$REPO" qa30-new release
  check "A30: release from the new session removes the lock" "$ST|$(lockstate)" "0|none"
fi

# --- A31 ---
if want A31; then
  mk a31
  fl "$REPO" qa31-1 take >/dev/null
  before=$(lockck)
  fl "$W1" qa31-2 with -- touch "$TMP/a31-wt"; st=$ST
  check "A31: with runs COMMAND at once in a linked worktree beside another holder, leaving the lock" \
    "$st|$([ -f "$TMP/a31-wt" ] && echo ran)|$(lockck)" "0|ran|$before"
  fl "$W1" qa31-2 with -- bash -c 'exit 3'
  check "A31: with exits with COMMAND's status" "$ST" "3"
  fl "$REPO" qa31-1 with -- touch "$TMP/a31-mine"; st=$ST
  check "A31: with runs COMMAND when the caller holds the lock, which stays held" \
    "$st|$([ -f "$TMP/a31-mine" ] && echo ran)|$(lockstate)|$(lockf session)" "0|ran|held|qa31-1"
  t0=$(now)
  fl "$REPO" qa31-2 with --wait 2 -- touch "$TMP/a31-wait"; st=$ST; msg=$OUT$ERR
  t1=$(now)
  check "A31: in the primary with another holder, with waits, exits 4 and does not run COMMAND" \
    "$st|$([ -f "$TMP/a31-wait" ] && echo ran || echo not-run)|$([ $((t1 - t0)) -ge 2 ] && echo waited)|$([[ $msg == *qa31-1* ]] && echo holder)|$(lockf session)" \
    "4|not-run|waited|holder|qa31-1"
  ( sleep 1; cd "$REPO" && bash "$FL" --session qa31-1 release >/dev/null 2>&1 ) &
  rel=$!
  t0=$(now)
  fl "$REPO" qa31-2 with --wait 20 -- touch "$TMP/a31-after"; st=$ST
  t1=$(now)
  wait "$rel"
  check "A31: with takes the lock when the holder releases, runs COMMAND and releases the lock it took" \
    "$st|$([ -f "$TMP/a31-after" ] && echo ran)|$([ $((t1 - t0)) -le 20 ] && echo in-time)|$(lockstate)" "0|ran|in-time|none"

  fl "$REPO" qa31-3 take >/dev/null
  fl "$REPO" qa31-3 fail >/dev/null
  fl "$REPO" qa31-4 with -- touch "$TMP/a31-failed"; st=$ST
  check "A31: with runs COMMAND at once on a failed lock, in the primary" \
    "$st|$([ -f "$TMP/a31-failed" ] && echo ran)|$(lockstate)" "0|ran|failed"
fi

# --- A32 ---
if want A32; then
  REAL_JQ=$(command -v jq)
  mkdir -p "$TMP/jqbin"
  printf '#!/usr/bin/env bash\necho x >> "%s"\nexec "%s" "$@"\n' "$TMP/jq-count" "$REAL_JQ" > "$TMP/jqbin/jq"
  chmod +x "$TMP/jqbin/jq"
  jqbin="$TMP/jqbin"
  if command -v cygpath >/dev/null 2>&1; then jqbin=$(cygpath -u "$jqbin"); fi
  count_pending() { # count_pending DIR SESSION: how many jq processes the shell implementation's pending starts
    : > "$TMP/jq-count"
    local d=$1 s=$2
    beat_aged "$s" 0
    (cd "$d" && PATH="$jqbin:$PATH" DFORGE_IMPL=sh timeout 60 bash "$AR" --session "$s" pending >/dev/null 2>&1)
    grep -c x "$TMP/jq-count"
  }
  mkdir -p "$TMP/procbin"
  for prog in git node; do
    real=$(command -v "$prog") || continue
    printf '#!/usr/bin/env bash\necho x >> "%s"\nexec "%s" "$@"\n' "$TMP/proc-count" "$real" > "$TMP/procbin/$prog"
    chmod +x "$TMP/procbin/$prog"
  done
  procbin="$TMP/procbin"
  if command -v cygpath >/dev/null 2>&1; then procbin=$(cygpath -u "$procbin"); fi
  count_starts() { # count_starts DIR SESSION: how many git and node processes pending starts, either implementation
    : > "$TMP/proc-count"
    local d=$1 s=$2
    beat_aged "$s" 0
    (cd "$d" && PATH="$procbin:$PATH" timeout 60 bash "$AR" --session "$s" pending >/dev/null 2>&1)
    grep -c x "$TMP/proc-count"
  }
  mk a32a
  sess
  ar "$REPO" $S1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
  n1=$(count_pending "$REPO" $S1)
  m1=$(count_starts "$REPO" $S1)
  mk a32b
  sess
  ar "$REPO" $S1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
  src=$(run_state_file "$REPO" $S1)
  for i in $(seq 1 19); do
    id="170000000$i-$i-$i"
    jq --arg id "$id" --arg s "$S2-o$i" '.runId = $id | .session = $s' < "$src" > "$RD/$id.json"
    beat_aged "$S2-o$i" 0
  done
  n20=$(count_pending "$REPO" $S1)
  m20=$(count_starts "$REPO" $S1)
  check "A32: pending starts the same number of jq processes with one run file and with twenty" \
    "$(nfiles "$REPO")|$([ "$n1" -gt 0 ] && echo some)|$n20|$([ "$m1" -gt 0 ] && [ "$m1" = "$m20" ] && echo bounded)" "20|some|$n1|bounded"
fi

# --- A33 ---
if want A33; then
  mk a33
  LOG="$REPO/$STATE/sdd/auto-run-log.tsv"
  ar "$REPO" qa33-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; r1=$(rid "$REPO" qa33-1)
  fl_rows() { [ -f "$LOG" ] && awk -F'\t' '$2 == "finish-lock"' "$LOG" | tr -d '\r' || true; }
  rows() { fl_rows | grep -c .; }
  n0=$(rows)
  fl "$REPO" qa33-1 take --plan docs/dforge/plans/p1.md >/dev/null
  n1=$(rows)
  fl "$REPO" qa33-1 fail >/dev/null
  n2=$(rows)
  fl "$REPO" qa33-1 clear >/dev/null
  fl "$REPO" qa33-1 take >/dev/null
  fl "$REPO" qa33-1 release >/dev/null
  n3=$(rows)
  check "A33: take and fail by a session that owns a run each append a finish-lock row" "$((n1 - n0))|$((n2 - n1))" "1|1"
  check "A33: a second take and its release append two more rows" "$((n3 - n2))" "2"
  check "A33: each finish-lock row carries the run id in the sixth column" \
    "$(fl_rows | awk -F'\t' -v id="$r1" '$6 == id { ok++ } END { print ok + 0 }')" "$(rows)"
fi

# --- A33, status half ---
if want A33; then
  mk a33s
  fl "$REPO" qa33-5 status
  check "A33: status prints finish-lock: free when there is no lock" "$ST|$OUT" "0|finish-lock: free"
  ar "$REPO" qa33-5 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; r5=$(rid "$REPO" qa33-5)
  fl "$REPO" qa33-5 take --plan docs/dforge/plans/p5.md --base main >/dev/null
  fl "$REPO" qa33-6 status
  stripped=${OUT//"$r5"/}
  check "A33: status of a held lock prints the holder, plan, base, state, liveness and an age" \
    "$ST|$(has_all "$OUT" "$r5" docs/dforge/plans/p5.md main held live)|$(grep -Ec '[0-9]+ ?(s|sec|m|min|h)\b' <<<"$stripped")" "0|yes|1"
  beat_aged qa33-5 200
  fl "$REPO" qa33-6 status
  check "A33: status names a gone holder" "$([[ $OUT == *gone* ]] && echo gone)" "gone"
  beat_aged qa33-5 0
  fl "$REPO" qa33-5 fail >/dev/null
  fl "$REPO" qa33-6 status
  check "A33: status of a failed lock says failed" "$ST|$([[ $OUT == *failed* ]] && echo failed)" "0|failed"
fi

# --- A35 ---
if want A35; then
  mk a35
  ar "$W1" qa35-1 start --spec "$SP/one-design.md" --isolation in-place >/dev/null; r1=$(rid "$REPO" qa35-1)
  ar "$W1" qa35-1 stop --reason qa-stop >/dev/null
  ar "$W1" qa35-2 start --spec "$SP/two-design.md" --isolation in-place >/dev/null; r2=$(rid "$REPO" qa35-2)
  ar "$W1" qa35-3 resume --run "$r1"
  check "A35: resume exits 4 while the run's workspace is another live run's workspace, naming it" \
    "$ST|$([[ $OUT$ERR == *"$r2"* ]] && echo named)|$(jf "$(rp "$REPO" "$r1")" active)" "4|named|false"
  ar "$REPO" qa35-3 resume --run "$r1"
  check "A35: the same refusal from another checkout" "$ST|$(jf "$(rp "$REPO" "$r1")" active)" "4|false"
  ar "$W1" qa35-2 stop --reason qa-stop >/dev/null
  ar "$W1" qa35-3 resume --run "$r1"
  check "A35: resume exits 0 once that run stopped" "$ST|$(jf "$(rp "$REPO" "$r1")" active)" "0|true"

  mk a35b
  ar "$REPO" qa35-4 start --spec "$SP/one-design.md" --isolation worktree >/dev/null; r4=$(rid "$REPO" qa35-4)
  ar "$REPO" qa35-4 stop --reason qa-stop >/dev/null
  ar "$REPO" qa35-5 start --spec "$SP/two-design.md" --isolation in-place >/dev/null; r5=$(rid "$REPO" qa35-5)
  ar "$REPO" qa35-6 resume --run "$r4"
  check "A35: resume exits 4 while the run's home, with no workspace, is another live run's workspace" \
    "$ST|$([[ $OUT$ERR == *"$r5"* ]] && echo named)|$(jf "$(rp "$REPO" "$r4")" active)" "4|named|false"

  mk a35c
  ar "$REPO" qa35-7 start --spec "$SP/one-design.md" --isolation in-place >/dev/null; r7=$(rid "$REPO" qa35-7)
  ar "$REPO" qa35-7 stop --reason qa-stop >/dev/null
  fl "$REPO" qa35-8 take >/dev/null
  ar "$REPO" qa35-9 resume --run "$r7"
  check "A35: resume of an in-place run whose home is the primary exits 4 while another session holds a held lock" \
    "$ST|$(jf "$(rp "$REPO" "$r7")" active)" "4|false"
  fl "$REPO" qa35-8 release >/dev/null
  ar "$REPO" qa35-9 resume --run "$r7"
  check "A35: resume exits 0 once the lock is released" "$ST|$(jf "$(rp "$REPO" "$r7")" active)" "0|true"
fi

# --- A36 ---
if want A36; then
  # a36 PATH: the lock state after PATH ends the run's holding of it
  mk a36
  git -C "$REPO" checkout -q -b side
  printf 'x\n' > "$REPO/x.txt"; git -C "$REPO" add x.txt; git -C "$REPO" commit -q -m side
  git -C "$REPO" checkout -q main
  printf 'y\n' > "$REPO/y.txt"; git -C "$REPO" add y.txt; git -C "$REPO" commit -q -m main-y

  ar "$REPO" qa36-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
  fl "$REPO" qa36-1 take >/dev/null
  git -C "$REPO" commit -q --allow-empty -m moved
  ar "$REPO" qa36-1 stop --reason qa-stop >/dev/null
  check "A36: stop with the base moved since the take leaves the lock failed" "$(lockstate)" "failed"
  fl "$REPO" qa36-9 clear >/dev/null

  ar "$REPO" qa36-2 start --spec "$SP/two-design.md" --isolation worktree >/dev/null
  fl "$REPO" qa36-2 take >/dev/null
  git -C "$REPO" merge --no-commit --no-ff side >/dev/null 2>&1
  merging=$([ -f "$(git -C "$REPO" rev-parse --absolute-git-dir)/MERGE_HEAD" ] && echo merging || echo not-merging)
  ar "$REPO" qa36-2 stop --reason qa-stop >/dev/null
  check "A36: stop with a merge in progress in the primary leaves the lock failed" "$merging|$(lockstate)" "merging|failed"
  git -C "$REPO" merge --abort >/dev/null 2>&1
  fl "$REPO" qa36-9 clear >/dev/null

  ar "$REPO" qa36-3 start --spec "$SP/three-design.md" --isolation worktree >/dev/null
  fl "$REPO" qa36-3 take >/dev/null
  beat_aged qa36-3 200
  git -C "$REPO" commit -q --allow-empty -m moved-again
  fl "$REPO" qa36-4 take; st=$ST
  check "A36: a take over a gone holder whose base moved exits 5 and the lock is failed" "$st|$(lockstate)" "5|failed"
  fl "$REPO" qa36-9 clear >/dev/null

  ar "$REPO" qa36-5 start --spec "$SP/five-design.md" --isolation worktree >/dev/null
  fl "$REPO" qa36-5 take >/dev/null
  git -C "$REPO" merge --no-commit --no-ff side >/dev/null 2>&1
  merging=$([ -f "$(git -C "$REPO" rev-parse --absolute-git-dir)/MERGE_HEAD" ] && echo merging || echo not-merging)
  beat_aged qa36-5 200
  fl "$REPO" qa36-6 take; st=$ST
  check "A36: a take over a gone holder with a merge in progress exits 5 and the lock is failed" "$merging|$st|$(lockstate)" "merging|5|failed"
  git -C "$REPO" merge --abort >/dev/null 2>&1
  fl "$REPO" qa36-9 clear >/dev/null

  ar "$REPO" qa36-7 start --spec "$SP/seven-design.md" --isolation worktree >/dev/null
  fl "$REPO" qa36-7 take >/dev/null
  ar "$REPO" qa36-7 stop --reason qa-stop >/dev/null
  check "A36: stop with the base unmoved, no merge in progress and the primary on primaryBranch frees the lock" "$(lockstate)" "none"

  ar "$REPO" qa36-8 start --spec "$SP/eight-design.md" --isolation worktree >/dev/null
  fl "$REPO" qa36-8 take >/dev/null
  beat_aged qa36-8 200
  fl "$REPO" qa36-9 take; st=$ST
  check "A36: a take over a gone holder in that clean state exits 0 and the caller holds the lock" "$st|$(lockf session)|$(lockstate)" "0|qa36-9|held"
fi

# --- A38 ---
if want A38; then
  mk a38
  fl "$REPO" qa38-1 take >/dev/null
  pb=$(lockf primaryBranch)
  git -C "$REPO" checkout -q -b other
  ar "$REPO" qa38-2 start --spec "$SP/two-design.md" --isolation worktree >/dev/null; st=$ST
  check "A38: a start in the primary during a held lock records the branch the lock recorded as its base" \
    "$st|$pb|$(jf "$(rp "$REPO" "$(rid "$REPO" qa38-2)")" base)" "0|main|main"
  mk a38b
  git -C "$REPO" checkout -q -b other
  ar "$REPO" qa38-3 start --spec "$SP/three-design.md" --isolation worktree >/dev/null
  check "A38: with no held lock the base is the branch HEAD is on" "$ST|$(jf "$(rp "$REPO" "$(rid "$REPO" qa38-3)")" base)" "0|other"
fi

# --- A39 ---
if want A39; then
  mk a39
  ar "$REPO" qa39-1 start --spec "$SP/one-design.md" --isolation worktree >/dev/null
  fl "$REPO" qa39-1 take >/dev/null
  pb=$(lockf primaryBranch)
  git -C "$REPO" checkout -q -b other
  ar "$REPO" qa39-1 stop --reason qa-stop >/dev/null
  check "A39: stop with the primary off primaryBranch leaves the lock failed even with the base unmoved" "$pb|$(lockstate)" "main|failed"
  for iso in worktree in-place; do
    ar "$REPO" qa39-2 start --spec "$SP/two-design.md" --isolation "$iso" >/dev/null; s1=$ST
    ar "$REPO" qa39-2 start --spec "$SP/two-design.md" --isolation "$iso" --force >/dev/null; s2=$ST
    check "A39: start ($iso) in the primary exits 4 with or without --force while the lock is failed and the primary is elsewhere" "$s1|$s2|$(nfiles "$REPO")" "4|4|1"
  done
  fl "$REPO" qa39-2 with --wait 0 -- touch "$TMP/a39-marker"
  check "A39: finish-lock with in the primary does not run COMMAND" "$([ -f "$TMP/a39-marker" ] && echo ran || echo not-run)|$ST" "not-run|4"
  git -C "$REPO" checkout -q main
  ar "$REPO" qa39-2 start --spec "$SP/two-design.md" --isolation worktree >/dev/null
  check "A39: once the primary is back on P, start goes through" "$ST" "0"
  fl "$REPO" qa39-2 with --wait 0 -- touch "$TMP/a39-marker"
  check "A39: and finish-lock with runs COMMAND" "$ST|$([ -f "$TMP/a39-marker" ] && echo ran || echo not-run)" "0|ran"
fi

# --- A10, across every repository the suite built ---
if [ -z "${ONLY:-}" ]; then
  stray=""
  for d in "$TMP"/*/; do
    case $d in *legacy-*) continue ;; esac
    [ ! -d "$d/.git" ] || [ ! -e "$d/$STATE/sdd/auto-run.json" ] || stray="$stray $d"
  done
  check "A10: no test repository, apart from the two that built a legacy file by hand, holds an auto-run.json" "$stray" ""
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
