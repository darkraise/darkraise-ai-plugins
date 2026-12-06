#!/usr/bin/env bash
# A run's session binding names the primary checkout that holds its state, so
# the run follows its session out of the directory it started in.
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
STATE_REPO="$REPO"
SPEC=docs/dforge/specs/2026-11-25-widget-design.md
RUN="$HOME/.claude/dforge/sessions/run"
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
bfield() { jq -r --arg f "$2" '.[$f] | tostring' "$RUN/$1.json" 2>/dev/null; }

# --- binding ---
ar --session s-b1 start --spec "$SPEC" --force >/dev/null 2>&1
check "binding: start writes it" \
  "$(bfield s-b1 primary)|$(bfield s-b1 nonce | grep -c .)|$(jq -r '.at | type' "$RUN/s-b1.json" 2>/dev/null)" "$REPO|1|number"
n1=$(bfield s-b1 nonce)
ar --session s-b1 start --spec "$SPEC" --force >/dev/null 2>&1
n2=$(bfield s-b1 nonce)
check "binding: a second start writes a fresh nonce" "$([ -n "$n1" ] && [ "$n1" != "$n2" ] && echo differ)" "differ"

ar --session s-b3 start --spec "$SPEC" >/dev/null 2>&1
cp "$RUN/s-b3.json" "$TMP/b3.before"
ar --session s-b3 start --spec "$SPEC" >/dev/null 2>&1; status=$?
check "binding: a refused start leaves it" "$status|$(cmp -s "$RUN/s-b3.json" "$TMP/b3.before" && echo same)" "4|same"

# The command rewrote the binding (a newer write of the same session's): the
# rollback leaves it.
newer() { jq -n --arg p "$REPO" '{primary: $p, nonce: "newer", at: 0}' > "$RUN/s-b9.json"; return 1; }
rc=$( cd "$REPO" && . "$HERE/../../plugins/dforge/scripts/lib/context.sh" && . "$HERE/../../plugins/dforge/scripts/lib/auto-run.sh" && ar_binding_around s-b9 "$REPO" newer >/dev/null 2>&1; echo $? )
check "binding: a failed call keeps a newer binding" "$rc|$(bfield s-b9 nonce)" "1|newer"

jq '.rebind = true' "$(run_state_file "$STATE_REPO")" > "$(run_state_file "$STATE_REPO").tmp" && mv "$(run_state_file "$STATE_REPO").tmp" "$(run_state_file "$STATE_REPO")"
ar --session s-b2 rebind --to s-b2 --run "$(run_state_id "$STATE_REPO")" >/dev/null 2>&1
check "binding: rebind writes the new session's" "$(bfield s-b2 primary)|$(jq -r .session "$(run_state_file "$STATE_REPO")")" "$REPO|s-b2"

# A binding that cannot be written leaves the run with the session that can still stop it.
jq '.rebind = true | .pending = null' "$(run_state_file "$STATE_REPO")" > "$(run_state_file "$STATE_REPO").tmp" && mv "$(run_state_file "$STATE_REPO").tmp" "$(run_state_file "$STATE_REPO")"
HB="$TMP/home-b"
mkdir -p "$HB/.claude/dforge/sessions"
printf 'x\n' > "$HB/.claude/dforge/sessions/run"
(cd "$REPO" && HOME="$HB" bash "$AR" --session s-b9 rebind --to s-b9 --run "$(run_state_id "$STATE_REPO")" >/dev/null 2>&1); status=$?
check "binding: a rebind whose binding cannot be written leaves the state" \
  "$status|$(jq -r '"\(.session) \(.rebind) \(.pending)"' "$(run_state_file "$STATE_REPO")")" "1|s-b2 true null"

ar --session 'a/b:c' start --spec "$SPEC" --force >/dev/null 2>&1
check "binding: a session id is made file-safe" "$([ -f "$RUN/a-b-c.json" ] && echo yes)|$(bfield a-b-c primary)" "yes|$REPO"

# The resume of an active run is refused under the lock, after the write.
before=$(cksum < "$RUN/s-b1.json")
ar --session s-b1 resume >/dev/null 2>&1; s1=$?
ar --session s-b5 start --spec "$SPEC" >/dev/null 2>&1
cp "$RUN/s-b5.json" "$TMP/b5.before"
ar --session s-b5 resume >/dev/null 2>&1; s5=$?
check "binding: a refused resume restores it" \
  "$s1|$(cksum < "$RUN/s-b1.json")|$s5|$(cmp -s "$RUN/s-b5.json" "$TMP/b5.before" && echo same)|$(ls "$RUN" | grep -c keep)" \
  "4|$before|4|same|0"

# --- resolver: the run lives in B ($REPO), bound to s-x; A is another repository ---
A="$TMP/repo-a"
git init -q -b main "$A"
git -C "$A" commit -q --allow-empty -m init
ASTATE_REPO="$A"
a() {
  [ "${1:-}" != --session ] || beat "$2"
  (cd "$A" && bash "$AR" "$@")
}
setf() { jq "$1" "$(run_state_file "$STATE_REPO")" > "$(run_state_file "$STATE_REPO").tmp" && mv "$(run_state_file "$STATE_REPO").tmp" "$(run_state_file "$STATE_REPO")"; }
ar --session s-x start --spec "$SPEC" --force >/dev/null 2>&1

out=$(a --session s-x status 2>&1); status=$?
check "resolver: status from another repository" "${out%%$'\n'*}|$status" "$(ar --session s-x status 2>&1 | head -n 1)|0"
setf '.pending = "compact"'
out=$(a --session s-x pending 2>&1); status=$?
check "resolver: pending from another repository" "$out|$status" "compact|0"
setf '.pending = "after-compact"'
ar --session s-x after-compact >/dev/null 2>&1; here=$?
setf '.pending = "after-compact"'
a --session s-x after-compact >/dev/null 2>&1; there=$?
check "resolver: after-compact from another repository" "$there|$(jq -r .pending "$(run_state_file "$STATE_REPO")")" "$here|null"
setf '.pending = "compact"'
out=$(cd "$TMP" && bash "$AR" --session s-x pending 2>&1)
check "resolver: outside any repository" "$out" "compact"
setf '.pending = null | .rebind = true'
a --session s-x rebind --to s-y --run "$(run_state_id "$STATE_REPO")" >/dev/null 2>&1; status=$?
check "resolver: rebind from another repository binds the new session to the run's primary" \
  "$status|$(bfield s-y primary)|$(jq -r .session "$(run_state_file "$STATE_REPO")")" "0|$REPO|s-y"
setf '.session = "s-x" | .pending = null'

cp "$(run_state_file "$STATE_REPO")" "$TMP/b.before"
err=$(a --session s-x task-complete 2>&1 >/dev/null); status=$?
check "resolver: task-complete elsewhere exits 7" \
  "$status|$err|$(cmp -s "$(run_state_file "$STATE_REPO")" "$TMP/b.before" && echo same)" "7|auto-run: run this from the run's checkout: cd '$REPO' && …|same"
err=$(a --session s-x phase final 2>&1 >/dev/null); status=$?
check "resolver: phase final elsewhere exits 7" \
  "$status|$err|$(cmp -s "$(run_state_file "$STATE_REPO")" "$TMP/b.before" && echo same)" "7|auto-run: run this from the run's checkout: cd '$REPO' && …|same"

# --- cd-prefix ---
. "$HERE/../../plugins/dforge/scripts/lib/native-path.sh"
# gtop DIR — git's top level of DIR, the form cd-prefix prints.
gtop() { dr_native_path "$(git -C "$1" rev-parse --show-toplevel | tr -d '\r')"; }
cdp() { # cdp DIR ARGS… — auto-run from DIR: sets out, st and err
  [ "${2:-}" != --session ] || beat "$3"
  out=$(cd "$1" && bash "$AR" "${@:2}" 2>"$TMP/cdp.err"); st=$?
  err=$(cat "$TMP/cdp.err")
}
named() { case $err in *"$1 is not a checkout of"*) echo named ;; *) printf '%s' "$err" ;; esac; }
REC="$HOME/.claude/dforge/sessions/by-id/s-x.json"
mkdir -p "$(dirname "$REC")"
jq -n --arg c "$A" '{cwd: $c}' > "$REC"
out1=$(a --session s-x cd-prefix); s1=$?
jq -n --arg c "$REPO" '{cwd: $c}' > "$REC"
out2=$(a --session s-x cd-prefix); s2=$?
rm -f "$REC"
out3=$(a --session s-x cd-prefix); s3=$?
check "cd-prefix: outside the starting directory" "$out1|$s1|$out2|$s2|$out3|$s3" "cd '$(gtop "$REPO")' && |0||0||0"
# Another spelling of the same directory (an 8.3 short name under Git Bash, a
# symlink here) is still the starting directory.
if ln -s "$(dirname "$REPO")" "$TMP/alias" 2>/dev/null && [ -L "$TMP/alias" ]; then
  jq -n --arg c "$TMP/alias" '{cwd: $c}' > "$REC"
  out4=$(a --session s-x cd-prefix); s4=$?
  jq -n --arg c "$TMP/alias/$(basename "$REPO")" '{cwd: $c}' > "$REC"
  out5=$(a --session s-x cd-prefix); s5=$?
  rm -f "$REC"
  check "cd-prefix: another spelling of the starting directory needs no cd" "$out4|$s4|$out5|$s5" "|0||0"
else
  printf 'skip - cd-prefix: another spelling needs a symlink this system does not make\n'
fi

mkdir -p "$REPO/docs"
printf '# P\n\n### Task 1: One\n' > "$REPO/docs/wplan.md"
git -C "$REPO" add docs/wplan.md && git -C "$REPO" commit -qm wplan
git -C "$REPO" worktree add -q -b side "$TMP/side"
mkdir -p "$TMP/side/.dforge/sdd/wplan"
printf '# SDD ledger — plan: docs/wplan.md\n' > "$TMP/side/.dforge/sdd/wplan/progress.md"
# K3's fixtures: W and Q are linked worktrees of REPO outside the starting
# directory ($A), S a checkout of the other repository A outside it, P a plain
# directory, L a symlink to W, and G a directory shipped in a clone that poses
# as a git dir.
W="$TMP/wt-w" Q="$TMP/wt q'x" S="$TMP/wt-s" P="$TMP/plain" L="$TMP/a b && c" GS="$TMP/gsrc" GC="$TMP/gclone"
git -C "$A" worktree add -q -b wt-s "$S"
git -C "$REPO" worktree add -q -b wt-w "$W"
git -C "$REPO" worktree add -q -b wt-q "$Q"
mkdir -p "$W/sub" "$P"
git init -q -b main "$GS"
mkdir -p "$GS/g"
printf 'ref: refs/heads/main\n' > "$GS/g/HEAD"
printf '../.git\n' > "$GS/g/commondir"
printf '[core]\n\tworktree = .\n' > "$GS/g/config.worktree"
git -C "$GS" add g && git -C "$GS" commit -qm g
git clone -q "$GS" "$GC"
git -C "$GC" config extensions.worktreeConfig true
ar --session s-x attach --plan docs/wplan.md
jq -n --arg c "$A" '{cwd: $c}' > "$REC"
check "cd-prefix: a worktree run names the ledger's worktree" "$(a --session s-x cd-prefix)" "cd '$(gtop "$TMP/side")' && "
out1=$(ar --session s-x cd-prefix --dir "$Q"); s1=$?
out2=$(a --session s-x cd-prefix --dir "$A/.worktrees/x"); s2=$?
qt=$(gtop "$Q")
check "cd-prefix: --dir names the given directory" "$out1|$s1|$out2|$s2" "cd '${qt%/*}/wt q'\''x' && |0||0"
rm -f "$REC"
# The pane's Resume button asks from a session that owns no run.
NOREC="$HOME/.claude/dforge/sessions/by-id/s-norun.json"
jq -n --arg c "$A" '{cwd: $c}' > "$NOREC"
out1=$(ar --session s-norun cd-prefix --dir "$TMP/side"); s1=$?
out2=$(a --session s-norun cd-prefix); s2=$?
rm -f "$NOREC"
check "cd-prefix: --dir needs no run, the run's checkout does" "$out1|$s1|$out2|$s2" "cd '$(gtop "$TMP/side")' && |0||3"

jq -n --arg c "$A" '{cwd: $c}' > "$REC"
got=""
for d in "$P" "$S" "$W/sub"; do
  cdp "$REPO" --session s-x cd-prefix --dir "$d"
  got+="[$out|$st|$(named "$d")]"
done
check "cd-prefix --dir: refusals" "$got" "[|4|named][|4|named][|4|named]"
cdp "$REPO" --session s-x cd-prefix --dir "$P/e$(printf '\033')[2Jx"
check "cd-prefix --dir: a refusal names the path with its control characters made spaces" \
  "$out|$st|$(named "$P/e [2Jx")|$(grep -c $'\033' <<<"$err")" "|4|named|0"
# G's top is itself and its common dir the clone's, so only the git-dir test
# can refuse it.
poses=$( { [ "$(git -C "$GC/g" rev-parse --show-toplevel | tr -d '\r')" -ef "$GC/g" ] \
  && [ "$(git -C "$GC/g" rev-parse --path-format=absolute --git-common-dir | tr -d '\r')" -ef "$GC/.git" ]; } 2>/dev/null && echo poses)
cdp "$GC" --session s-x cd-prefix --dir "$GC/g"
check "cd-prefix --dir: a shipped git dir is refused by the git-dir test" "$poses|$out|$st|$(named "$GC/g")" "poses||4|named"
if ln -s "$W" "$L" 2>/dev/null && [ -L "$L" ]; then
  cdp "$REPO" --session s-x cd-prefix --dir "$L"
  check "cd-prefix --dir: a symlink names the real top" "$out|$st" "cd '$(gtop "$W")' && |0"
else
  printf 'skip - cd-prefix --dir: a symlink needs a symlink this system does not make\n'
fi
setf ".workspace = \"$S\""
cdp "$A" --session s-x cd-prefix; o1=$out s1=$st e1=$(named "$S")
setf ".workspace = \"$W\""
cdp "$A" --session s-x cd-prefix; o2=$out s2=$st
setf '.workspace = null'
check "cd-prefix: a bound run's workspace in another repository" "$o1|$s1|$e1|$o2|$s2" "|4|named|cd '$(gtop "$W")' && |0"
cdp "$A" --session s-x cd-prefix --dir "$W"; o1=$out s1=$st e1=$(named "$W")
cdp "$REPO" --session s-x cd-prefix --dir "$W"; o2=$out s2=$st
check "cd-prefix --dir: the working directory's repository only" "$o1|$s1|$e1|$o2|$s2" "|4|named|cd '$(gtop "$W")' && |0"
cdp "$TMP" --session s-x cd-prefix --dir "$W"
check "cd-prefix --dir: no repository" "$out|$st|$err" "|4|auto-run: no repository to check $W against"
rm -f "$REC"
cdp "$REPO" --session s-x cd-prefix --dir "$W"; o1=$out s1=$st
cdp "$REPO" --session s-x cd-prefix --dir; s2=$st
check "cd-prefix --dir: no session record names nothing, no directory is a usage error" "$o1|$s1|$s2" "|0|2"
# K4: a refusal for the bound run is logged; one from an unbound session is not.
LOGB="$REPO/.dforge/sdd/auto-run-log.tsv"
cdrows() { awk -F'\t' '$2 == "cd-refused" { n++; d = $5 } END { print (n + 0) "|" d }' "$LOGB" 2>/dev/null | tr -d '\r'; }
jq -n --arg c "$A" '{cwd: $c}' > "$REC"
setf ".workspace = \"$S\""
r0=$(cdrows)
cdp "$A" --session s-x cd-prefix; s1=$st
r1=$(cdrows)
setf '.workspace = null'
jq -n --arg c "$A" '{cwd: $c}' > "$NOREC"
cdp "$REPO" --session s-norun cd-prefix --dir "$P"; s2=$st
r2=$(cdrows)
rm -f "$REC" "$NOREC"
check "cd-prefix: a bound refusal is logged" "$s1|$(( ${r1%%|*} - ${r0%%|*} ))|${r1#*|}|$s2|$(( ${r2%%|*} - ${r1%%|*} ))" "4|1|$S|4|0"

# --- resolver: the working directory's run, and the commands that act on it ---
ar --session s-x stop >/dev/null 2>&1
cp "$(run_state_file "$STATE_REPO")" "$TMP/b.before"
a --session s-x start --spec docs/a-spec.md >/dev/null 2>&1
check "resolver: start ignores a binding to a finished run (A49)" \
  "$(jq -r .session "$(run_state_file "$ASTATE_REPO")" 2>/dev/null)|$(cmp -s "$(run_state_file "$STATE_REPO")" "$TMP/b.before" && echo same)" "s-x|same"
jq -n --arg p "$REPO" '{primary: $p, nonce: "n", at: 0}' > "$RUN/s-x.json"
check "resolver: a local run of the caller wins" "$(a --session s-x status | head -n 1 | grep -c 'spec docs/a-spec.md')" "1"

# A run of the caller's that ended here must not hide the active one its binding names.
a --session s-x stop >/dev/null 2>&1
setf '.active = true | .stopped = null | .pending = "compact"'
out=$(a --session s-x pending 2>&1); status=$?
setf '.active = false'
out2=$(a --session s-x pending 2>&1); s2=$?
check "resolver: an active bound run goes before an ended local run" "$out|$status|$s2" "compact|0|3"

a --session s-old start --spec docs/old.md --force >/dev/null 2>&1
beat s-old && printf '%s\n' "$(( $(date +%s) - 1000 ))" > "$HOME/.claude/dforge/sessions/cockpit/s-old"
ar --session s-x start --spec "$SPEC" --force >/dev/null 2>&1
# Stopped, so s-x owns no active run its resume would be refused by (refusal a),
# and is a run a resume that followed the binding would take.
ar --session s-x stop --reason "set aside" >/dev/null 2>&1
cp "$(run_state_file "$STATE_REPO")" "$TMP/b.before"
(cd "$A" && bash "$AR" --session s-x stop --stale >/dev/null 2>&1); s1=$?
active1=$(jq -r .active "$(run_state_file "$ASTATE_REPO")")
a --session s-x resume >/dev/null 2>&1; s2=$?
check "resolver: stop --stale and resume act on this repository" \
  "$s1|$active1|$s2|$(jq -r '"\(.active) \(.session)"' "$(run_state_file "$ASTATE_REPO")")|$(cmp -s "$(run_state_file "$STATE_REPO")" "$TMP/b.before" && echo same)" \
  "0|false|0|true s-x|same"

# --- ack: a second HOME whose cockpit never echoes ---
H2="$TMP/home2"
mkdir -p "$H2"
RN="$TMP/repo-n"
git init -q -b main "$RN"
git -C "$RN" commit -q --allow-empty -m init
NSTATE_REPO="$RN"
mute() { # mute <session> ARGS… — from RN, in H2, with a live beat and a 1 s wait
  local s=$1 f
  shift
  f="$H2/.claude/dforge/sessions/cockpit/$s"
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "$(date +%s)" > "$f"
  (cd "$RN" && HOME="$H2" DFORGE_BIND_WAIT=${WAIT:-1} bash "$AR" --session "$s" "$@")
}
err=$(mute s-n1 start --spec "$SPEC" 2>&1 >/dev/null); status=$?
check "ack: start without an echo exits 2 (A3)" \
  "$status|$err|$([ -e "$(run_state_file "$NSTATE_REPO")" ] && echo state)|$([ -e "$H2/.claude/dforge/sessions/run/s-n1.json" ] && echo binding)" \
  "2|auto-run: the cockpit in this session does not see this run||"

(cd "$RN" && beat s-n0 && bash "$AR" --session s-n0 start --spec "$SPEC" >/dev/null 2>&1)
mkdir -p "$H2/.claude/dforge/sessions/run"
printf '{"primary":"/elsewhere","nonce":"old","at":1}\n' > "$H2/.claude/dforge/sessions/run/s-n1.json"
cp "$H2/.claude/dforge/sessions/run/s-n1.json" "$TMP/n1.before"
cp "$(run_state_file "$NSTATE_REPO")" "$TMP/n.before"
mute s-n1 start --spec "$SPEC" --force >/dev/null 2>&1; status=$?
check "ack: start --force over another run changes nothing (A3)" \
  "$status|$(cmp -s "$(run_state_file "$NSTATE_REPO")" "$TMP/n.before" && echo same)|$(cmp -s "$H2/.claude/dforge/sessions/run/s-n1.json" "$TMP/n1.before" && echo same)" "2|same|same"

(cd "$RN" && beat s-n0 && bash "$AR" --session s-n0 stop --reason "set aside" >/dev/null 2>&1)
cp "$(run_state_file "$NSTATE_REPO")" "$TMP/n.before"
err=$(mute s-n1 resume 2>&1 >/dev/null); status=$?
check "ack: resume without an echo exits 2 (A3)" \
  "$status|$err|$(cmp -s "$(run_state_file "$NSTATE_REPO")" "$TMP/n.before" && echo same)" "2|auto-run: the cockpit in this session does not see this run|same"

ar --session s-n3 start --spec "$SPEC" --force >/dev/null 2>&1; status=$?
check "ack: an echoed start succeeds" "$status|$(jq -r .session "$(run_state_file "$STATE_REPO")")" "0|s-n3"

check "status: cockpit sees this run (A4)" "$(ar --session s-n3 status | sed -n 2p)" "cockpit: sees this run"
rm -f "$RUN/s-n3.seen"
s1=$(ar --session s-n3 status | sed -n 2p)
jq -c '.nonce = "other"' "$RUN/s-n3.json" > "$RUN/s-n3.seen"
check "status: cockpit does not see this run (A4)" "$s1|$(ar --session s-n3 status | sed -n 2p)" "cockpit: does not see this run|cockpit: does not see this run"

jq '.active = true | .rebind = true | .stopped = null' "$(run_state_file "$NSTATE_REPO")" > "$(run_state_file "$NSTATE_REPO").tmp" && mv "$(run_state_file "$NSTATE_REPO").tmp" "$(run_state_file "$NSTATE_REPO")"
t0=$(date +%s%N)
WAIT=10 mute s-n2 rebind --to s-n2 --run "$(run_state_id "$RN")" >/dev/null 2>&1; status=$?
ms=$(( ($(date +%s%N) - t0) / 1000000 ))
check "ack: rebind does not wait (A4)" \
  "$status|$([ "$ms" -lt 5000 ] && echo quick || echo "$ms ms")|$([ -f "$H2/.claude/dforge/sessions/run/s-n2.json" ] && echo written)" "0|quick|written"

# --- log ---
LR="$TMP/repo-log"
git init -q -b main "$LR"
git -C "$LR" commit -q --allow-empty -m init
LOG="$LR/.dforge/sdd/auto-run-log.tsv"
lr() {
  [ "${1:-}" != --session ] || beat "$2"
  (cd "$LR" && bash "$AR" "$@")
}
handoff_for() { # handoff_for <session>: the handoff a clear of that session reads
  mkdir -p "$LR/.dforge/handoff"
  printf '# Handoff\n\n## Next session\n\n**Status:** s\n**Next:** n\n\nLaunch in `/work`:\n\n```\nclaude --model opus --effort high\n```\n\nPaste as the first prompt:\n\n```\nKeep designing.\n```\n<!-- next-step: kind=adhoc session=%s done=0 closed=0 subject=- at=%s -->\n' \
    "$1" "$(date +%s)" > "$LR/.dforge/handoff/stored.md"
}
lr --session s-l1 start --spec "$SPEC" >/dev/null 2>&1
lr --session s-l1 phase plan >/dev/null 2>&1
lr --session s-l1 compacted >/dev/null 2>&1
handoff_for s-l1
lr --session s-l1 clear --phase >/dev/null 2>&1
lr --session s-l1 stop --reason "disk full" >/dev/null 2>&1
lr --session s-l2 start --spec "$SPEC" --force >/dev/null 2>&1
out=$(lr log); status=$?
check "log: a stopped run survives the next start (A6)" \
  "$status|$(cut -f2 <<<"$out" | head -n 8 | tr '\n' ' ')|$(awk -F'\t' '$2 == "stop" { print $5 }' <<<"$out")|$(cut -f2 <<<"$out" | grep -cx start)" \
  "0|start bind phase compacted clear stop start bind |disk full|2"
check "log: rows have six columns" \
  "$(awk -F'\t' 'NF != 6 || $1 !~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9:][0-9:][0-9:][0-9:][0-9:][0-9:][0-9:][0-9:]Z$/' <<<"$out" | wc -l | tr -d ' ')|$(awk -F'\t' '$2 == "phase" || $2 == "compacted" || $2 == "start" { printf "%s %s %s;", $2, $3, $4 }' <<<"$out")" \
  "0|start s-l1 spec;phase s-l1 plan;compacted s-l1 plan;start s-l2 spec;"

lr --session s-l2 stop --reason $'a\tb\nc' >/dev/null 2>&1
check "log: a reason with a tab stays one row" "$(tail -n 1 "$LOG" | cut -f2,5)" $'stop\ta b c'

lr --session s-l2 resume --run "$(run_state_id "$LR" s-l2)" >/dev/null 2>&1
lr --session s-l2 total holds >/dev/null 2>&1
lr --session s-l2 stalled >/dev/null 2>&1
handoff_for s-l2
lr --session s-l2 clear >/dev/null 2>&1
lr --session s-l3 rebind --to s-l3 --run "$(run_state_id "$LR")" >/dev/null 2>&1
check "log: a hold, a stall, a rebind and a resume are rows" \
  "$(cut -f2 "$LOG" | tail -n 6 | tr '\n' ' ')|$(awk -F'\t' '$2 == "rebind" { print $5 }' "$LOG")" \
  "resume bind hold stalled clear rebind |s-l3"

mv "$LOG" "$TMP/log.aside" && mkdir "$LOG"
lr --session s-l3 phase plan >/dev/null 2>&1; status=$?
rmdir "$LOG" && mv "$TMP/log.aside" "$LOG"
check "log: an unwritable log never fails the command" "$status" "0"

NL="$TMP/repo-nolog"
git init -q -b main "$NL"
git -C "$NL" commit -q --allow-empty -m init
out=$(cd "$NL" && bash "$AR" log 2>/dev/null); status=$?
check "log: no log exits 3" "$status|$out" "3|"

# --- a start beside the session's active run in the primary its binding names ---
FL="$HERE/../../plugins/dforge/scripts/finish-lock"
RA="$TMP/own-a" RB="$TMP/own-b"
for r in "$RA" "$RB"; do git init -q -b main "$r"; git -C "$r" commit -q --allow-empty -m init; done
in_dir() { # in_dir <dir> [--session ID] ARGS…: auto-run in DIR
  local d=$1; shift
  [ "${1:-}" != --session ] || beat "$2"
  (cd "$d" && bash "$AR" "$@")
}
rb_run() { jq -r "$1" "$(run_state_file "$RB" s-own-0001)" 2>/dev/null; }
in_dir "$RB" --session s-own-0001 start --spec "$SPEC" --isolation worktree >/dev/null 2>&1
err=$(in_dir "$RA" --session s-own-0001 start --spec "$SPEC" --isolation worktree 2>&1 >/dev/null); s1=$?
check "own bound run: a start in another repository is refused by rule a" \
  "$s1|$(rb_run .active)|$(find "$RA/.dforge/sdd/auto-run" -name '*.json' 2>/dev/null | wc -l | tr -d ' ')" "4|true|0"
has "own bound run: the refusal names the session's own run" "$err" "this session already owns an active auto run"
(cd "$RA" && beat s-own-0002 && bash "$FL" --session s-own-0002 take --plan docs/p.md --base main) >/dev/null 2>&1
err=$(in_dir "$RA" --session s-own-0001 start --spec "$SPEC" --isolation in-place --force 2>&1 >/dev/null); s2=$?
check "own bound run: a forced start rule d refuses stops no run in the bound primary" "$s2|$(rb_run .active)" "4|true"
has "own bound run: the refusal is rule d's" "$err" "a finish is merging in the primary checkout"
(cd "$RA" && bash "$FL" --session s-own-0002 release) >/dev/null 2>&1
in_dir "$RA" --session s-own-0001 start --spec "$SPEC" --isolation in-place --force >/dev/null 2>&1; s3=$?
check "own bound run: a forced start stops it, replaced by a new start" "$s3|$(rb_run '"\(.active) \(.stopped)"')" \
  "0|false replaced by a new start"

# --- The Node checks of the retired node-port-auto-run-binding suite, on their own HOME ---
printf '%s %s\n' "$pass" "$((fail + 1))" > "$TMP/np.counts"
(
  NP="$TMP/np"
  mkdir -p "$NP"
  export HOME="$NP/home"
  cockpit_ack_start "$HOME"
  unset DFORGE_IMPL DFORGE_PAUSE_AT DFORGE_PAUSE_DIR DFORGE_FAIL_AT AR_VERSION_CHECKED
  NOW=1700000000
  export DFORGE_NOW=$NOW AR_NO_BUDGET_LINE=1
  AR="$HERE/../../plugins/dforge/scripts/auto-run"
  SPEC=docs/dforge/specs/2026-10-13-widget-design.md
  np_beat() {
    local f
    f="$HOME/.claude/dforge/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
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
    "docs/dforge/registers/$(date -d "@$NOW" +%Y-%m-%d 2>/dev/null || date -r "$NOW" +%Y-%m-%d)-widget-auto.md"
  check "start, in-place: the run is active" "$(_rs_field "$(run_state_file "$A" s-a)" active)" true
  np_ar "$A" --session s-a start --spec "$SPEC"
  check "start, the session owns a run: refused" "$(cat "$NP/rc")" 4
  np_ar "$A" --session s-a start --spec "$SPEC" --force
  mkdir -p "$B/docs/dforge/registers"
  printf '# Given\n\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n' > "$B/docs/dforge/registers/given.md"
  np_ar "$B" --session s-b start --spec "$SPEC" --register docs/dforge/registers/given.md
  check "start --register: Covers is set" "$(grep -c "^\*\*Covers:\*\* $SPEC\$" "$B/docs/dforge/registers/given.md")" 1
  np_ar "$C" --session s-c start --spec "$SPEC" --isolation in-place
  np_ar "$C" --session s-d start --spec "$SPEC" --isolation in-place
  check "start, another session's workspace: refused" "$(cat "$NP/rc")" 4
  np_ar "$C" --session s-d start --spec "$SPEC" --isolation in-place --force
  check "start --force, another session's workspace: s-c's run stopped" \
    "$(cat "$C"/.dforge/sdd/auto-run/*.json | grep -c '"stopped": "replaced by session s-d')" 1
  mkdir -p "$G/docs/dforge/registers"
  printf '# Given\n\n**Covers:** -\n' > "$G/docs/dforge/registers/given.md"
  DFORGE_FAIL_AT=ar-set-covers np_ar "$G" --session s-g start --spec "$SPEC" --register docs/dforge/registers/given.md
  check "start, Covers cannot be set: said" "$(grep -c 'could not set \*\*Covers:\*\*' "$NP/err")" 1

  # attach
  np_ar "$A" --session s-a attach --plan docs/dforge/plans/p.md
  check "attach: the plan is recorded" "$(_rs_field "$(run_state_file "$A" s-a)" plan)" docs/dforge/plans/p.md

  # clear
  mkdir -p "$F/.dforge/handoff"
  cat > "$F/.dforge/handoff/adhoc-0a1b2c3d.md" <<'EOF'
# Handoff

Launch in `/x`:

```
cd '/x' && claude --model opus --effort high
```

Paste as the first prompt:

```
Resume the work with dforge:resume-execution.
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
  check "clear, from another checkout: exit 7" "$(cat "$NP/rc")" 7

  # setup-branch
  git -C "$F" switch -q -c feat
  printf 'x\n' > "$F/scratch.txt"
  printf 'y\n' > "$F/staged.txt"
  np_ar "$F" --session s-f setup-branch feat
  check "setup-branch: the carried paths" "$(jq -c '.carried' < "$(run_state_file "$F" s-f)" | tr -d '\r')" \
    '[".dforge/handoff/adhoc-0a1b2c3d.md","scratch.txt","staged.txt"]'

  # rebind
  RUN=$(run_state_file "$A" s-a)
  RID=$(run_state_id "$A" s-a)
  jq '.rebind = true | .pending = "clear"' < "$RUN" > "$NP/run.json" && cp "$NP/run.json" "$RUN"
  np_ar "$A" --session s-new rebind --to s-new --run "$RID"
  check "rebind: the run's session" "$(_rs_field "$RUN" session)" s-new
  check "rebind: the new session's binding" "$(jq -r .primary < "$HOME/.claude/dforge/sessions/run/s-new.json" | tr -d '\r')" \
    "$(jq -r .primary < "$HOME/.claude/dforge/sessions/run/s-a.json" | tr -d '\r')"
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
  rm -f "$HOME/.claude/dforge/sessions/cockpit/s-gone"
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
  (cd "$F" && DFORGE_PAUSE_AT=ar-update-locked DFORGE_PAUSE_DIR="$PAUSE" \
    bash "$AR" --session s-f attach --plan docs/dforge/plans/q.md > "$NP/attach.out" 2>&1; echo $? > "$NP/attach.rc") &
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
  check "concurrent: the plan is kept" "$(_rs_field "$RUNF" plan)" docs/dforge/plans/q.md
  check "concurrent: the ruling is kept" "$(jq -r '.rulings[0]' < "$RUNF" | tr -d '\r')" "a concurrent ruling"
  printf '%s %s\n' "$pass" "$fail" > "$TMP/np.counts"
)
read -r pass fail < "$TMP/np.counts"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
