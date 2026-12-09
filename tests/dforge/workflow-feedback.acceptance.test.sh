#!/usr/bin/env bash
# Acceptance tests for the workflow-feedback spec, written from its Acceptance
# section and driven through the plugins' public scripts only.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
P="$ROOT/plugins/dforge"
OTHER="$ROOT/plugins/dagents"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
has() { # has <name> <text> <needle>
  case $2 in
    *"$3"*) printf 'ok   - %s\n' "$1"; pass=$((pass + 1)) ;;
    *) printf 'FAIL - %s\n       missing: [%s]\n       in:      [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)) ;;
  esac
}
lacks() { # lacks <name> <text> <needle>
  case $2 in
    *"$3"*) printf 'FAIL - %s\n       unexpected: [%s]\n       in:         [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)) ;;
    *) printf 'ok   - %s\n' "$1"; pass=$((pass + 1)) ;;
  esac
}

TMP="$(mktemp -d)"
# With MSYS_NO_PATHCONV set, native git takes /tmp/… as a path on the drive, not Git Bash's /tmp.
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
trap 'cd / && rm -rf "$TMP"' EXIT
export HOME="$TMP/home"; mkdir -p "$HOME"
. "$HERE/fixtures/cockpit-ack.sh"
cockpit_ack_start "$HOME"
export MSYS_NO_PATHCONV=1
unset CLAUDE_CONFIG_DIR CLAUDE_CODE_SESSION_ID AR_SESSION DFORGE_BUDGET CLAUDE_PROJECT_DIR DR_HEAVY_RUN_HELD
export CLAUDE_CODE_SESSION_ID=wf-acc
export DR_HEAVY_RUN_DIR="$TMP/heavy-run"
export DR_CODEX_SESSION_DIR="$TMP/codex-sessions" DR_AGY_SESSION_DIR="$TMP/agy-sessions"
export WORKFLOW_GUARD_CLAUDE_DIR="$TMP/wg" WORKFLOW_GUARD_MANAGED_DIR="$TMP/wg" WORKFLOW_GUARD_PROJECT_DIR="$TMP/wg"
TURNS="$HOME/.claude/dforge/sessions/turns"; mkdir -p "$TURNS"

REPO="$TMP/repo"
git init -q -b main "$REPO"
git -C "$REPO" config user.name Tester
git -C "$REPO" config user.email tester@example.com
git -C "$REPO" commit -q --allow-empty -m base

model_state() { # model_state <model id>
  mkdir -p "$HOME/.claude/dforge/sessions/state"
  jq -n --arg sid "$CLAUDE_CODE_SESSION_ID" --arg m "$1" --argjson now "$(($(date +%s) * 1000))" \
    '{session:$sid, updated:$now, window:200000, model:$m, partial:false, launches:[]}' \
    > "$HOME/.claude/dforge/sessions/state/$CLAUDE_CODE_SESSION_ID.json"
}
no_model() { rm -rf "$HOME/.claude/dforge/sessions/state"; }
review_surface() { # review_surface true|false
  rm -rf "$DR_CODEX_SESSION_DIR" "$DR_AGY_SESSION_DIR"
  [ "$1" = true ] || return 0
  mkdir -p "$DR_CODEX_SESSION_DIR"
  printf '{"session_id":"%s","usable":true,"review":true}\n' "$CLAUDE_CODE_SESSION_ID" > "$DR_CODEX_SESSION_DIR/$CLAUDE_CODE_SESSION_ID.json"
}

# ---------------------------------------------------------------- scripts/ask
ask() { (cd "$REPO" && bash "$P/scripts/ask" "$@"); }
MARK="$TURNS/$CLAUDE_CODE_SESSION_ID.asked"

rm -f "$MARK"
err=$(ask 'Should I merge now?' 2>&1 >/dev/null); st=$?
check "A1: a question holding I exits 2" "$st" "2"
has "A1: the refusal names the rule" "$err" 'Questions name the agent'
has "A1: the refusal names the word" "$err" '"I"'
has "A1: the refusal names --as-written" "$err" '--as-written'
check "A1: no marker is written" "$([ -e "$MARK" ] && echo yes || echo no)" "no"
ask --as-written 'Should I merge now?' >/dev/null 2>&1; st=$?
check "A1: --as-written writes the same question" "$st:$(cat "$MARK" 2>/dev/null)" "0:Should I merge now?"

rm -f "$MARK"
ask 'Should Claude merge now, or will you review first?' >/dev/null 2>&1
check "A2: a question naming the agent exits 0" "$?" "0"

rm -f "$MARK"
ask 'Does `I` stay in the "tell me" template for you?' >/dev/null 2>&1
check "A44: a first-person word inside backticks or double quotes exits 0" "$?" "0"
ask 'Is "my" quoted, or is `me` in code, for you?' >/dev/null 2>&1
check "A44: a second form with both quote kinds exits 0" "$?" "0"

ask 'Is I/O through my.cnf safe for you?' >/dev/null 2>&1
check "A63: I/O and my.cnf are not first-person words" "$?" "0"

# A1 on a ledger: no ledger line is written on refusal.
PLAN=docs/dforge/plans/2026-12-09-x.md
WS="$REPO/.dforge/sdd/2026-12-09-x"; mkdir -p "$WS"
printf '# SDD ledger — plan: %s\nTask 1: implementer inline (assigned; base abc1234)\n' "$PLAN" > "$WS/progress.md"
before=$(cksum < "$WS/progress.md")
ask "$PLAN" 1 'Should I go on?' >/dev/null 2>&1
check "A1: a refused question writes no ledger line" "$(cksum < "$WS/progress.md")" "$before"
ask --as-written "$PLAN" 1 'Should I go on?' >/dev/null 2>&1
check "A1: --as-written writes the ledger line" "$(tail -n 1 "$WS/progress.md")" "Task 1: waiting — Should I go on?"

# ---------------------------------------------------- A4: question templates
OLD1='Should I [investigate/ask/proceed]?'
OLD2="Or is there usage I'm missing?"
OLD3='Would you like me to set up an isolated worktree?'
for plug in "$P" "$OTHER"; do
  n=$(basename "$plug")
  check "A4: $n receiving-code-review has no first-person template" \
    "$(grep -cF -e "$OLD1" -e "$OLD2" "$plug/skills/receiving-code-review/SKILL.md")" "0"
  check "A4: $n using-git-worktrees has no first-person template" \
    "$(grep -cF -e "$OLD3" "$plug/skills/using-git-worktrees/SKILL.md")" "0"
  check "A4: $n user-review-gate has no 'let me know'" \
    "$(grep -ciF 'let me know if you want to make any changes' "$plug/skills/brainstorming/references/user-review-gate.md")" "0"
  check "A4: $n finish-preference: no 'Before I start' and no 'what should I do'" \
    "$(grep -cF -e 'Before I start' -e 'what should I do' "$plug/reference/finish-preference.md")" "0"
  check "A4: $n finish-preference: the fourth option reads Decide then" \
    "$(grep -cF 'Decide then: show the finish menu and wait for your answer' "$plug/reference/finish-preference.md")" "1"
  check "A4: $n finish-preference: no Ask me then" "$(grep -cF 'Ask me then' "$plug/reference/finish-preference.md")" "0"
  # Every question line of the listed templates passes scripts/ask.
  for f in skills/receiving-code-review/SKILL.md skills/using-git-worktrees/SKILL.md skills/brainstorming/references/user-review-gate.md reference/finish-preference.md; do
    lines=$(grep -E '\?\s*"?\s*$' "$plug/$f" | grep -E 'Should|Would|Or is|what should|Before' || true)
    bad=0
    while IFS= read -r l; do
      [ -n "$l" ] || continue
      ask "$(printf '%s' "$l" | tr -d '"')" >/dev/null 2>&1 || bad=$((bad + 1))
    done <<< "$lines"
    check "A4: $n $f: no question line trips the first-person rule" "$bad" "0"
  done
done

# ------------------------------------------------------ A80: heavy-run settings
for plug in dforge dagents; do
  cfg="$ROOT/plugins/$plug/scripts/$plug-config"
  out=$(cd "$REPO" && bash "$cfg" get heavyRun 2>&1); a=$out
  out=$(cd "$REPO" && bash "$cfg" get heavyRunSlots 2>&1); b=$out
  out=$(cd "$REPO" && bash "$cfg" get heavyRunWait 2>&1); c=$out
  check "A80: $plug defaults heavyRun, heavyRunSlots, heavyRunWait" "$a|$b|$c" "ci|1|3600"
  (cd "$REPO" && bash "$cfg" set heavyRunSlots 17 >/dev/null 2>&1); check "A80: $plug refuses heavyRunSlots 17" "$([ $? -ne 0 ] && echo refused)" "refused"
  (cd "$REPO" && bash "$cfg" set heavyRunSlots 0 >/dev/null 2>&1); check "A80: $plug refuses heavyRunSlots 0" "$([ $? -ne 0 ] && echo refused)" "refused"
  (cd "$REPO" && bash "$cfg" set heavyRunWait 59 >/dev/null 2>&1); check "A80: $plug refuses heavyRunWait 59" "$([ $? -ne 0 ] && echo refused)" "refused"
  (cd "$REPO" && bash "$cfg" set heavyRunWait 86401 >/dev/null 2>&1); check "A80: $plug refuses heavyRunWait 86401" "$([ $? -ne 0 ] && echo refused)" "refused"
  (cd "$REPO" && bash "$cfg" set heavyRun maybe >/dev/null 2>&1); check "A80: $plug refuses heavyRun maybe" "$([ $? -ne 0 ] && echo refused)" "refused"
done

# ------------------------------------------------------------- seat-floor
OPUS=dforge:judge-opus SONNET=dforge:judge-sonnet-high FABLE=dforge:judge-fable
floor() { out=$(cd "$REPO" && bash "$P/scripts/seat-floor" "$@" 2>&1); st=$?; }
model_state claude-fable-5-2
floor --kind critic "$OPUS"
check "A11: a critic below a fable session is skipped" "$st:$out" "0:skip reason=below-session model=fable
Review skipped: critic — dforge:judge-opus is below the session's model (fable)"
floor --kind nonsense "$OPUS"
check "A11: an unknown kind exits 2" "$st" "2"
floor --kind requested "$OPUS"
check "A59: a requested review is raised to judge-fable" "$out" "seat=dforge:judge-fable raised-from=dforge:judge-opus model=fable"
model_state claude-opus-5-5
floor --kind ruling "$SONNET"
check "A12: a ruling below an opus session is raised" "$out" "seat=dforge:judge-opus raised-from=dforge:judge-sonnet-high model=opus"
for plug in "$P" "$OTHER"; do
  for kind in ruling ui-proof milestone distillation test-simplifier approach read-only; do
    n=$(grep -rlE "seat-floor.*--kind $kind|--kind $kind" "$plug/skills" "$plug/reference" 2>/dev/null | xargs -r grep -lE 'seat-floor' | wc -l | tr -d ' ')
    check "A12: $(basename "$plug") has a skill running seat-floor --kind $kind" "$([ "$n" -ge 1 ] && echo found || echo none)" "found"
  done
done
has "A12: the auto-run reference says a raised ruling skips run-api-judge" "$(tr '\n' ' ' < "$P/reference/auto-run.md")" "prints a raised seat goes to that seat directly and skips"

# ------------------------------------------------------------- review-route
sed 's/^|//' > "$TMP/plan.md" <<'EOF'
|# Routing Fixture Plan
|
|**Goal:** Fixture.
|
|## Task index
|
|1. light low
|2. risk three
|
|### Task 1: light low
|
|**Implementer:** dforge:impl-sonnet-high
|**Evaluation:** files 0 - spec 0 - coupling 1 - risk 0 = 1
|
|### Task 2: risk three
|
|**Implementer:** dforge:impl-sonnet-high
|**Evaluation:** files 1 - spec 1 - coupling 1 - risk 3 = 6
EOF
route() { out=$(cd "$REPO" && bash "$P/scripts/review-route" "$TMP/plan.md" "$@" 2>&1); st=$?; }

no_model; model_state claude-fable-5-2; review_surface false
route --plan-round 1
has "A6: fable session, no reviewer open: primary=skip" "$out" "primary=skip"
has "A6: fable session, no reviewer open: floor=fable" "$out" "floor=fable"
route --task 2
has "A7: fable session, risk-3 task, reviewers off: judge-fable seat" "$out" "dforge:judge-fable"
lacks "A7: ... and no judge-opus seat" "$out" "judge-opus"
review_surface true
route --task 2
has "A7: panel open: primary" "$out" "primary=panel:heavy+judge-fable"
has "A7: panel open: fallback" "$out" "fallback=dforge:judge-fable"

for m in claude-sonnet-5-5 claude-opus-5-5 claude-fable-5-2 none; do
  no_model; [ "$m" = none ] || model_state "$m"
  for args in "--final" "--ruling final-residual" "--ruling acceptance-ambiguous"; do
    # shellcheck disable=SC2086
    route $args; echo "$out" > "$TMP/seats.$m.$(echo "$args" | tr -c 'a-z\n' _)"
  done
done
for args in "--final" "--ruling final-residual" "--ruling acceptance-ambiguous"; do
  t=$(echo "$args" | tr -c 'a-z\n' _)
  check "A8: $args prints the same seats on sonnet and fable" "$(cat "$TMP/seats.claude-fable-5-2.$t")" "$(cat "$TMP/seats.claude-sonnet-5-5.$t")"
  check "A8: $args prints the same seats on opus and unknown" "$(cat "$TMP/seats.claude-opus-5-5.$t")" "$(cat "$TMP/seats.none.$t")"
  check "A8: $args prints the same seats on sonnet and opus" "$(cat "$TMP/seats.claude-sonnet-5-5.$t")" "$(cat "$TMP/seats.claude-opus-5-5.$t")"
done

# A9 / A10: a sonnet session and an unknown model print what an opus-free default prints.
review_surface true
for m in claude-sonnet-5-5 none; do
  no_model; [ "$m" = none ] || model_state "$m"
  route --plan-round 1; has "A9/A10 ($m): plan round keeps a Claude seat" "$out" "primary=panel:plan fallback=dforge:judge-opus"
  lacks "A9/A10 ($m): no skip, no floor" "$out" "floor="
  route --task 2; has "A9/A10 ($m): risk-3 task keeps the opus panel" "$out" "primary=panel:heavy+judge-opus fallback=dforge:judge-opus"
  route --ruling cannot-verify 1; has "A9/A10 ($m): a ruling keeps its seat" "$out" "primary=dforge:judge-sonnet-high"
  lacks "A9/A10 ($m): a ruling is not raised" "$out" "judge-fable"
done
review_surface false
for m in claude-sonnet-5-5 none; do
  no_model; [ "$m" = none ] || model_state "$m"
  route --task 2; has "A9/A10 ($m): reviewers off risk-3 task" "$out" "primary=dforge:judge-opus"
done


# ------------------------------------------------------------- suite-run
SUITE="$P/scripts/suite-run"; SUITE_D="$OTHER/scripts/suite-run"
WAIT_BIN=bash
mkrepo() { # mkrepo <dir>
  git init -q -b main "$1"
  git -C "$1" config user.name Tester; git -C "$1" config user.email tester@example.com
  printf 'one\n' > "$1/a.txt"; git -C "$1" add a.txt; git -C "$1" commit -q -m one
}
srun() { # srun <dir> <args...> — run suite-run in <dir>, output in $out, status in $st
  local d=$1; shift; out=$(cd "$d" && bash "$SUITE" "$@" 2>&1); st=$?
}
TL="$TMP/timeline"
# suite-run prints a checkout as git does: C:/... on Git Bash, where pwd -P says /c/...
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
order() { # the labels of the timeline in time order
  sort -k2,2n "$TL" | awk '{printf "%s ", $1}' | sed 's/ $//'
}
timed() { # timed <label> <seconds> — a command that logs its start and end
  printf 'bash -c "echo %s-s \\$(date +%%s%%N) >> %s; sleep %s; echo %s-e \\$(date +%%s%%N) >> %s"' "$1" "$TL" "$2" "$1" "$TL"
}
cmd_timed() { eval "set -- $(timed "$1" "$2")"; printf '%s\n' "$@"; }

W1="$TMP/w1"; mkrepo "$W1"
git -C "$W1" worktree add -q "$TMP/w2" -b w2
mkrepo "$TMP/other"
mkdir -p "$TMP/bin"

# A13: two worktrees of one repository
rm -f "$TL"
(cd "$W1" && bash "$SUITE" -- bash -c "echo 1s \$(date +%s%N) >> $TL; sleep 2; echo 1e \$(date +%s%N) >> $TL" >/dev/null 2>&1) &
p1=$!
(cd "$TMP/w2" && bash "$SUITE" -- bash -c "echo 2s \$(date +%s%N) >> $TL; sleep 2; echo 2e \$(date +%s%N) >> $TL" >/dev/null 2>&1) &
p2=$!
wait $p1 $p2
o=$(order)
case "$o" in "1s 1e 2s 2e"|"2s 2e 1s 1e") r=serial ;; *) r="overlap: $o" ;; esac
check "A13: two heavy runs from two worktrees of one repository never overlap" "$r" "serial"

# A14: two repositories, and a dforge run against a dagents run
rm -f "$TL"
(cd "$W1" && bash "$SUITE" -- bash -c "echo 3s \$(date +%s%N) >> $TL; sleep 2; echo 3e \$(date +%s%N) >> $TL" >/dev/null 2>&1) &
p1=$!
(cd "$TMP/other" && bash "$SUITE" -- bash -c "echo 4s \$(date +%s%N) >> $TL; sleep 2; echo 4e \$(date +%s%N) >> $TL" >/dev/null 2>&1) &
p2=$!
wait $p1 $p2
o=$(order)
case "$o" in "3s 3e 4s 4e"|"4s 4e 3s 3e") r=serial ;; *) r="overlap: $o" ;; esac
check "A14: two heavy runs from two repositories never overlap" "$r" "serial"
rm -f "$TL"
(cd "$W1" && bash "$SUITE" -- bash -c "echo 5s \$(date +%s%N) >> $TL; sleep 2; echo 5e \$(date +%s%N) >> $TL" >/dev/null 2>&1) &
p1=$!
(cd "$TMP/other" && bash "$SUITE_D" -- bash -c "echo 6s \$(date +%s%N) >> $TL; sleep 2; echo 6e \$(date +%s%N) >> $TL" >/dev/null 2>&1) &
p2=$!
wait $p1 $p2
o=$(order)
case "$o" in "5s 5e 6s 6e"|"6s 6e 5s 5e") r=serial ;; *) r="overlap: $o" ;; esac
check "A14: a dforge heavy run and a dagents heavy run never overlap" "$r" "serial"

# A15: a task-tier run starts at once while a heavy run holds the slot
rm -f "$TL"
(cd "$W1" && bash "$SUITE" -- bash -c "echo hs \$(date +%s%N) >> $TL; sleep 3; echo he \$(date +%s%N) >> $TL" >/dev/null 2>&1) &
p1=$!
for _ in $(seq 300); do grep -q '^hs ' "$TL" 2>/dev/null && break; sleep 0.1; done
srun "$TMP/other" --tier task -- bash -c "echo ts \$(date +%s%N) >> $TL"
check "A15: a task-tier run finishes while the heavy run still holds the slot" "$st:$(order)" "0:hs ts"
wait $p1

# A56 prepares a holder too; A51 reads the waiting line.
# A51 / A56: a waiter names the holder's checkout and slot count; HEAD is read after the wait
(cd "$W1" && bash "$SUITE" -- bash -c "sleep 4" >/dev/null 2>&1) &
p1=$!
sleep 1
(cd "$TMP/other" && bash "$SUITE" -- bash -c "echo waited" > "$TMP/wait.out" 2>&1) &
p2=$!
sleep 1.5
printf 'two\n' >> "$TMP/other/a.txt"; git -C "$TMP/other" commit -q -am two
newhead=$(git -C "$TMP/other" rev-parse HEAD)
wait $p1 $p2
wout=$(cat "$TMP/wait.out")
has "A51: the waiting line names the holder's checkout and the slot count" "$wout" "suite-run: waiting for the heavy-run lock ($(native "$(cd "$W1" && pwd -P)"), held 0m, 1 slot(s))"
row=$(tail -n 1 "$TMP/other/.dforge/suites.tsv")
check "A56: the row records the commit made while the run waited, as clean" "$(printf '%s' "$row" | cut -f1,2)" "$(printf '%s\tclean' "$newhead")"

# A19: the command's timeout counts from the moment the slot is taken
(cd "$W1" && bash "$SUITE" -- bash -c "sleep 4; echo h19" >/dev/null 2>&1) &
p1=$!
sleep 1
srun "$TMP/other" --timeout 3 -- bash -c "sleep 2; echo ran19"
wait $p1
check "A19: a command that outlasts its timeout only if the wait counted still passes" "$st" "0"
has "A19: and its output is there" "$out" "pass"

# A55: a suite-run started by the command that holds the slot starts at once
rm -f "$TL"
srun "$W1" -- bash -c "bash '$SUITE' -- bash -c 'echo inner55 >> $TL; true'"
check "A55: a nested suite-run starts its command at once" "$st:$(cat "$TL" 2>/dev/null)" "0:inner55"

# A57: an unwritable slot directory
: > "$TMP/notadir"
out=$(cd "$W1" && DR_HEAVY_RUN_DIR="$TMP/notadir/slots" bash "$SUITE" -- bash -c 'echo ran57' 2>&1); st=$?
check "A57: with an unwritable slot directory the command still runs" "$st" "0"
check "A57: exactly one warning line" "$(printf '%s\n' "$out" | grep -ciE 'warn|cannot|unwritable|no slot|without')" "1"

# A93, A34, A35, A40, A62, A78: the record
R="$TMP/rec"; mkrepo "$R"
export PROBE_RUNS="$TMP/probe-runs"; : > "$PROBE_RUNS"
runs() { wc -l < "$PROBE_RUNS" | tr -d ' '; }
PROBE=(bash -c 'echo x >> "$PROBE_RUNS"; sleep 1; echo probe-out')
srun "$R" -- "${PROBE[@]}"
check "A34: the first run starts the command" "$st:$(runs)" "0:1"
row=$(tail -n 1 "$R/.dforge/suites.tsv")
check "A40: the row has eleven columns" "$(printf '%s' "$row" | awk -F'\t' '{print NF}')" "11"
check "A40: the tree id column" "$(printf '%s' "$row" | cut -f8)" "$(git -C "$R" rev-parse 'HEAD^{tree}')"
check "A40: the tier column" "$(printf '%s' "$row" | cut -f9)" "heavy"
check "A40: the seconds-waited column is a number" "$(printf '%s' "$row" | cut -f10 | grep -cE '^[0-9]+$')" "1"
check "A40: the source column" "$(printf '%s' "$row" | cut -f11)" "run"
runrow=$row
git -C "$R" commit -q --allow-empty -m 'same tree, new commit'
srun "$R" -- "${PROBE[@]}"
check "A34: a pass is reused at another commit with the same tree" "$(runs)" "1"
has "A34: the line says reused" "$out" "reused pass"
row=$(tail -n 1 "$R/.dforge/suites.tsv")
check "A34: the reuse row's source is reused" "$(printf '%s' "$row" | cut -f11)" "reused"
check "A62: the reuse row carries the end time of the run it rests on" "$(printf '%s' "$row" | cut -f6)" "$(printf '%s' "$runrow" | cut -f6)"
check "A62: the reuse row carries the log of the run it rests on" "$(printf '%s' "$row" | cut -f5)" "$(printf '%s' "$runrow" | cut -f5)"
check "A78: the reuse row carries the duration of the run it rests on" "$(printf '%s' "$row" | cut -f7)" "$(printf '%s' "$runrow" | cut -f7)"
srun "$R" --no-reuse -- "${PROBE[@]}"
check "A93: --no-reuse starts the command where a clean pass exists" "$(runs)" "2"
printf 'two\n' >> "$R/a.txt"; git -C "$R" commit -q -am 'tree differs'
srun "$R" -- "${PROBE[@]}"
check "A35: a pass is not reused when the tree differs" "$(runs)" "3"
printf 'dirty\n' >> "$R/a.txt"
srun "$R" -- "${PROBE[@]}"
check "A35: a pass is not reused on a dirty checkout" "$(runs)" "4"
git -C "$R" checkout -q -- a.txt

# A45, A62: --from
FA="$TMP/fa"; mkrepo "$FA"
git -C "$FA" worktree add -q "$TMP/fb" -b fb
: > "$PROBE_RUNS"
srun "$FA" -- "${PROBE[@]}"
git -C "$TMP/fb" commit -q --allow-empty -m 'same tree in the other checkout'
srun "$TMP/fb" --from "$FA" -- "${PROBE[@]}"
check "A45: --from reuses the pass the other checkout recorded: no second start" "$st:$(runs)" "0:1"
frow=$(tail -n 1 "$TMP/fb/.dforge/suites.tsv")
check "A45: the reused row is written in the checkout it runs in" "$(printf '%s' "$frow" | cut -f11)" "reused"
srcrow=$(tail -n 1 "$FA/.dforge/suites.tsv")
check "A62: the --from reuse row carries the end time of the source run" "$(printf '%s' "$frow" | cut -f6)" "$(printf '%s' "$srcrow" | cut -f6)"
srclog=$(printf '%s' "$srcrow" | cut -f5)
copy="$TMP/fb/.dforge/suites/$(basename "$srclog")"
check "A62: a --from reuse leaves a copy of the log in the current checkout" "$(cmp -s "$srclog" "$copy" && echo same || echo missing)" "same"

# A67: the form a gate takes
rm -f "$TL"
G1="$TMP/g1"; mkrepo "$G1"; git -C "$G1" worktree add -q "$TMP/g2" -b g2
(cd "$G1" && bash "$SUITE" -- bash -c "echo setup >/dev/null && echo g1s \$(date +%s%N) >> $TL; sleep 2; echo g1e \$(date +%s%N) >> $TL" >/dev/null 2>&1) &
p1=$!
(cd "$TMP/g2" && bash "$SUITE" -- bash -c "echo setup >/dev/null && echo g2s \$(date +%s%N) >> $TL; sleep 2; echo g2e \$(date +%s%N) >> $TL" >/dev/null 2>&1) &
p2=$!
wait $p1 $p2
o=$(order)
case "$o" in "g1s g1e g2s g2e"|"g2s g2e g1s g1e") r=serial ;; *) r="overlap: $o" ;; esac
check "A67: two Setup && Command runs from two checkouts never overlap" "$r" "serial"
check "A67: each writes its row" "$(wc -l < "$G1/.dforge/suites.tsv" | tr -d ' ')$(wc -l < "$TMP/g2/.dforge/suites.tsv" | tr -d ' ')" "11"

# A18: two slots
(cd "$REPO" && bash "$P/scripts/dforge-config" set heavyRunSlots 2 >/dev/null 2>&1)
rm -f "$TL"
for i in a b c; do
  (cd "$TMP/other" && bash "$SUITE" -- bash -c "echo ${i}s \$(date +%s%N) >> $TL; sleep 3; echo ${i}e \$(date +%s%N) >> $TL; : $i" >/dev/null 2>&1) &
  eval "pp_$i=$!"
  sleep 0.7
done
wait $pp_a $pp_b $pp_c
echo "$(order)" > "$TMP/order18"
case "$(cat "$TMP/order18")" in
  [abc]"s "[abc]"s "[abc]"e "*) r=held ;;
  *) r="order: $(cat "$TMP/order18")" ;;
esac
check "A18: with two slots the first two overlap and the third starts after one ends" "$r" "held"
(cd "$REPO" && bash "$P/scripts/dforge-config" set heavyRunSlots 1 >/dev/null 2>&1)


# A17: a holder killed with SIGKILL frees the slot for a waiter
(cd "$W1" && exec bash "$SUITE" -- bash -c "sleep 120; echo h17" >/dev/null 2>&1) &
hp=$!
sleep 1
kids=""; for c in $(pgrep -P "$hp"); do kids="$kids $c $(pgrep -P "$c" | tr '\n' ' ')"; done
(cd "$TMP/other" && bash "$SUITE" -- bash -c "echo w17 > $TMP/w17" >/dev/null 2>&1) &
wp=$!
sleep 1
kill -9 "$hp" 2>/dev/null
# shellcheck disable=SC2086
[ -z "$kids" ] || kill $kids 2>/dev/null
t0=$(date +%s)
for _ in $(seq 1 60); do kill -0 "$wp" 2>/dev/null || break; sleep 1; done
t1=$(date +%s)
kill "$wp" 2>/dev/null; wait "$wp" 2>/dev/null
check "A17: a waiter takes the slot of a killed holder within 60 s" "$([ -f "$TMP/w17" ] && [ $((t1 - t0)) -lt 60 ] && echo took)" "took"

# A16: a wait past heavyRunWait exits 75, prints suite: busy and records no row
(cd "$REPO" && bash "$P/scripts/dforge-config" set heavyRunWait 60 >/dev/null 2>&1)
B="$TMP/busy"; mkrepo "$B"
(cd "$W1" && exec bash "$SUITE" -- bash -c "sleep 100" >/dev/null 2>&1) &
hp=$!
sleep 1
cat > "$TMP/busy.md" <<MIRROR
# P

**Spec:** \`s.md\`

**CI:** \`ci.yml\` — platforms: ubuntu-latest — local: \`echo first >> $TMP/mirror-runs\`; \`echo second >> $TMP/mirror-runs\` — uncovered: none

### Task 1: One

body
MIRROR
: > "$TMP/mirror-runs"
(cd "$B" && bash "$P/scripts/ci-mirror" "$TMP/busy.md" > "$TMP/mirror.out" 2> "$TMP/mirror.err"; echo $? > "$TMP/mirror.rc") &
mp=$!
srun "$B" -- bash -c 'echo never16'
wait "$mp"
check "A54: with the slot busy past the bound ci-mirror exits 3" "$(cat "$TMP/mirror.rc")" "3"
has "A54: ci-mirror prints ci: <cmd> — busy" "$(cat "$TMP/mirror.out")" "ci: echo first >> $TMP/mirror-runs — busy"
check "A54: ci-mirror starts no command, the later one included" "$(wc -l < "$TMP/mirror-runs" | tr -d ' ')" "0"
lacks "A54: ci-mirror's busy answer is no [ci] finding" "$(cat "$TMP/mirror.out" "$TMP/mirror.err")" "[ci]"
lacks "A54: ci-mirror's busy answer is no [suite] finding" "$(cat "$TMP/mirror.out")" "[suite]"
has "A16: the wait that ran out prints suite: busy" "$out" "suite: busy"
check "A16: it exits 75" "$st" "75"
check "A16: it records no row" "$([ -s "$B/.dforge/suites.tsv" ] && echo row || echo none)" "none"
pkill -P "$hp" 2>/dev/null; kill "$hp" 2>/dev/null; wait "$hp" 2>/dev/null
(cd "$REPO" && bash "$P/scripts/dforge-config" set heavyRunWait 3600 >/dev/null 2>&1)


# ------------------------------------------------- task-brief and plan-lint
TB="$P/scripts/task-brief"; PL="$P/scripts/plan-lint"
GR="$TMP/gates-repo"; mkrepo "$GR"; mkdir -p "$GR/docs/dforge/plans"
cat > "$GR/docs/dforge/gates.md" <<'GATES'
# Gates

## 1. Lib check
Command: `bash check-lib.sh`
Green: exit 0
Evidence: exit
Tier: task
Paths: lib/*
Budget: 30s

## 2. Docs check
Command: `bash check-docs.sh`
Green: exit 0
Evidence: exit
Tier: task
Paths: docs/*
Budget: 30s

## 3. Always check
Command: `bash always.sh`
Green: exit 0
Evidence: exit
Tier: task
Budget: 30s

## 4. Teardown gate
Command: `bash td.sh`
Green: exit 0
Evidence: exit
Tier: task
Teardown: rm -f x
Budget: 30s

## 5. Image gate
Command: `bash img.sh`
Green: looks right
Evidence: image
Tier: task
Budget: 30s

## 6. Repo gate
Command: `bash other.sh`
Green: exit 0
Evidence: exit
Tier: task
Repo: ../other
Budget: 30s
GATES
git -C "$GR" add -A; git -C "$GR" commit -q -m gates
gen_plan() { # gen_plan <slug> <header lines> <task count> [file prefix dir]
  local slug=$1 hdr=$2 count=$3 f="$GR/docs/dforge/plans/2026-12-09-$1.md" i
  {
    printf '# %s Implementation Plan\n\n**Goal:** Demo.\n\n**Execution:** inline — `claude --model sonnet --effort high` — Task 1 scores 1\n\n' "$slug"
    [ -z "$hdr" ] || printf '%s\n\n' "$hdr"
    printf '**Integration check:** `bash full.sh`\n\n**CI:** none\n\n## Task index\n\n'
    for i in $(seq 1 "$count"); do printf '%s. Thing %s\n' "$i" "$i"; done
    for i in $(seq 1 "$count"); do
      printf '\n### Task %s: Thing %s\n\n**Files:**\n- Create: `%s/f%s.sh`\n\n**Implementer:** dforge:impl-sonnet-high\n**Evaluation:** files 0 - spec 0 - coupling 1 - risk 0 = 1\n\n- [ ] **Step 1: Do it**\n' "$i" "$i" "${4:-lib}" "$i"
    done
  } > "$f"
  git -C "$GR" add -A; git -C "$GR" commit -q -m "plan $slug"
}
brief() { # brief <slug> <n>
  out=$(cd "$GR" && bash "$TB" --open "docs/dforge/plans/2026-12-09-$1.md" "$2" 2>&1 </dev/null | sed -n '/^task check:/p'); }

gen_plan sel '**Task check:** selected — gates.md task gates by path' 2 lib
brief sel 1
has "A29: the lib task prints the lib gate's command" "$out" "task check: bash check-lib.sh"
lacks "A29: and not the docs gate's command" "$out" "check-docs.sh"
has "A29: a task gate with no Paths: is printed" "$out" "task check: bash always.sh"
gen_plan seldocs '**Task check:** selected — gates.md task gates by path' 2 docs
brief seldocs 2
has "A29: the docs task prints the docs gate's command" "$out" "task check: bash check-docs.sh"
lacks "A29: and not the lib gate's command" "$out" "check-lib.sh"
has "A29: a task gate with no Paths: is printed for every task" "$out" "task check: bash always.sh"

# A60
has "A60: a Teardown gate is not selected and the brief says why" "$out" "task check: gate 4 skipped — Teardown needs dforge:running-gates"
has "A60: an image-evidence gate is not selected and the brief says why" "$out" "task check: gate 5 skipped — Evidence needs dforge:running-gates"
has "A60: a Repo gate is not selected and the brief says why" "$out" "task check: gate 6 skipped — Repo needs dforge:running-gates"
lacks "A60: no skipped gate's command is a task check" "$out" "task check: bash td.sh"

# A30: no task gate matches and the header names no command
git -C "$GR" mv docs/dforge/gates.md docs/dforge/gates-all.md 2>/dev/null
cat > "$GR/docs/dforge/gates.md" <<'GATES'
# Gates

## 1. Lib check
Command: `bash check-lib.sh`
Green: exit 0
Evidence: exit
Tier: task
Paths: lib/*
Budget: 30s
GATES
git -C "$GR" add -A; git -C "$GR" commit -q -m 'one gate'
gen_plan nomatch '**Task check:** none — the task'"'"'s own tests' 2 docs
brief nomatch 1
check "A30: a task matching no task gate prints the none line" "$out" "task check: none — the task's own tests"

# A31: the integration check is never a task check
for variant in 'none — full suite every 3 tasks' '`bash full.sh`' ''; do
  slug="neg$(printf '%s' "$variant" | tr -c 'a-z' x | cut -c1-8)"
  if [ -n "$variant" ]; then gen_plan "$slug" "**Task check:** $variant" 7 docs; else gen_plan "$slug" "" 7 docs; fi
  bad=0
  for i in 1 2 3 4 5 6 7; do
    brief "$slug" "$i"
    case "$out" in *"bash full.sh"*) bad=$((bad + 1)) ;; esac
  done
  check "A31: no task brief of any of 7 tasks names the integration check (Task check: ${variant:-absent})" "$bad" "0"
  brief "$slug" 1
  check "A31: the brief prints the none line instead (Task check: ${variant:-absent})" "$out" "task check: none — the task's own tests"
done

# A76: a header command equal to a selected gate's command prints once
gen_plan dup '**Task check:** `bash check-lib.sh`' 1 lib
brief dup 1
check "A76: a header command equal to a selected gate's command prints once" "$(printf '%s\n' "$out" | grep -cxF 'task check: bash check-lib.sh')" "1"

# A32: plan-lint
lint() { out=$(cd "$GR" && bash "$PL" "docs/dforge/plans/2026-12-09-$1.md" 2>&1); st=$?; }
gen_plan lintsel '**Task check:** selected — gates.md task gates by path' 1 lib; lint lintsel
base_err=$(printf '%s\n' "$out" | grep -c '^ERROR')
lacks "A32: 'selected — gates.md task gates by path' is accepted without a Task check warning" "$out" "Task check"
gen_plan lintsame '**Task check:** `bash full.sh`' 1 lib; lint lintsame
has "A32: a Task check equal to the Integration check warns" "$out" "WARN"
check "A32: ... on the Task check line" "$(printf '%s\n' "$out" | grep '^WARN' | grep -ci 'task check')" "1"
check "A32: ... and adds no error" "$(printf '%s\n' "$out" | grep -c '^ERROR')" "$base_err"
gen_plan lintnone '**Task check:** none — full suite every 3 tasks' 1 lib; lint lintnone
check "A32: 'none — full suite every 3 tasks' is accepted with a warning" "$(printf '%s\n' "$out" | grep '^WARN' | grep -ci 'task check')" "1"
check "A32: ... and no error" "$(printf '%s\n' "$out" | grep -c '^ERROR')" "$base_err"

# A48: the manifest test accepts Paths: and CI:
cat > "$TMP/manifest.md" <<'GATES'
# Gates

## 1. Build
Command: `npm run build`
Green: exit 0
Evidence: exit
Tier: task
Paths: src/* tests/*
Budget: 30s

## 2. Suite
Command: `npm test`
Green: `0 failed`
Tier: branch
CI: validate.yml scope=slice from={base}
GATES
out=$(bash "$HERE/gates-manifest.test.sh" "$TMP/manifest.md" 2>&1); st=$?
check "A48: gates-manifest.test.sh accepts a manifest whose gates carry Paths: and CI:" "$st" "0"
TPL="$P/skills/running-gates/references/gates-template.md"
check "A48: the template shows Paths:" "$(grep -c '^Paths:' "$TPL" | sed 's/^[1-9].*/some/')" "some"
check "A48: the template shows CI:" "$(grep -c '^CI:' "$TPL" | sed 's/^[1-9].*/some/')" "some"


# ------------------------------------------------------------- ci-run
CIR="$P/scripts/ci-run"
export CI_RUN_FIND_SECONDS=1
export GH_LOG="$TMP/gh.log" GH_RUNS="$TMP/gh-runs.json" GH_DIR="$TMP" GIT_LOG="$TMP/git.log" PROBE_LOG="$TMP/probe.log"
REAL_GIT=$(command -v git); export REAL_GIT
mkdir -p "$TMP/shim"
cat > "$TMP/shim/gh" <<'SHIM'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$GH_LOG"
case "${1-} ${2-}" in
  'run view')
    case " $* " in
      *' --log-failed '*) [ ! -f "$GH_DIR/gh-log-$3.txt" ] || cat "$GH_DIR/gh-log-$3.txt" ;;
      *) [ -f "$GH_DIR/gh-view-$3.json" ] || exit 1; cat "$GH_DIR/gh-view-$3.json" ;;
    esac
    exit 0 ;;
  'run list') ;;
  api\ *) [ ! -f "$GH_DIR/gh-path-${2##*/}.txt" ] || cat "$GH_DIR/gh-path-${2##*/}.txt"; exit 0 ;;
  *) exit 0 ;;
esac
wf='' sha='' ev=''
while [ $# -gt 0 ]; do
  case $1 in --workflow) wf=$2; shift 2 ;; --commit) sha=$2; shift 2 ;; --event) ev=$2; shift 2 ;; *) shift ;; esac
done
[ -s "$GH_RUNS" ] || { printf '[]\n'; exit 0; }
jq -c --arg w "$wf" --arg s "$sha" --arg e "$ev" \
  '[.[] | select(.workflow == $w and .headSha == $s and ($e == "" or .event == $e)) | {databaseId, headSha}]' < "$GH_RUNS"
SHIM
cat > "$TMP/shim/git" <<'SHIM'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$GIT_LOG"
exec "$REAL_GIT" "$@"
SHIM
chmod +x "$TMP/shim/gh" "$TMP/shim/git"
# A C:/ entry would split at the drive colon.
path_entry() { if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
export PATH="$(path_entry "$TMP/shim"):$PATH"
: > "$GH_LOG"; : > "$GIT_LOG"; : > "$PROBE_LOG"

ORIGIN="$TMP/origin.git"; CR="$TMP/cirepo"
git init -q --bare -b main "$ORIGIN"
cat > "$ORIGIN/hooks/pre-receive" <<HOOK
#!/bin/sh
[ ! -e "$TMP/reject" ] || exit 1
printf 'push\n' >> "$TMP/pushes"
HOOK
chmod +x "$ORIGIN/hooks/pre-receive"
pushes() { if [ -f "$TMP/pushes" ]; then wc -l < "$TMP/pushes" | tr -d ' '; else echo 0; fi; }
g() { git -C "$CR" "$@"; }
mkrepo "$CR"
mkdir -p "$CR/.github/workflows" "$CR/docs/dforge/plans" "$CR/plugins/u"
printf 'name: Validate marketplace\non:\n  pull_request:\n  workflow_dispatch:\n    inputs:\n      scope:\n        default: full\n' > "$CR/.github/workflows/validate.yml"
printf 'name: Release\non:\n  push:\n    branches: [main]\n' > "$CR/.github/workflows/release.yml"
MANIFEST=$(cd "$CR" && bash "$P/scripts/dforge-path" docs gates.md | tr -d '\r')
mkdir -p "$(dirname "$MANIFEST")"
cat > "$MANIFEST" <<'GATES'
# Gates

## 1. Tests
Tier: branch
Setup: `unset C`
Command: `node t.mjs`
Green: exit 0
Evidence: exit
CI: validate.yml scope=slice from={base}

## 2. Unit u
Tier: branch
Command: `node u.mjs`
Green: exit 0
Paths: plugins/u/*
Evidence: exit
CI: validate.yml scope=slice from={base}

## 3. Lint
Tier: branch
Command: `node l.mjs`
Green: exit 0
Evidence: exit

## 4. Elsewhere
Tier: branch
Command: `node e.mjs`
Green: exit 0
Paths: nowhere/*
Evidence: exit
CI: validate.yml scope=slice from={base}

## 5. Other repo
Tier: branch
Command: `node r.mjs`
Green: exit 0
Repo: ../x
Evidence: exit
CI: validate.yml scope=slice from={base}
GATES
mkplan() { # mkplan <name> <workflow glob>
  cat > "$CR/docs/dforge/plans/$1.md" <<PLAN
# P

**Goal:** Fixture.

**Spec:** \`s.md\`

**Integration check:** \`unset C && node t.mjs\`

**CI:** \`$2\` — platforms: ubuntu-latest — local: \`node k.mjs\` — uncovered: none

### Task 1: One

body
PLAN
}
for n in p q r s t u v w x y z; do mkplan $n '.github/workflows/validate.yml'; done
mkplan rel '.github/workflows/release.yml'
printf '%s\n' "import { appendFileSync } from 'node:fs';" "appendFileSync(process.env.PROBE_LOG, 'ran\\n');" > "$CR/t.mjs"
printf 'a\n' > "$CR/a2.txt"
g add -A; g commit -q -m ci-base
g remote add origin "$ORIGIN"; g push -q origin main 2>/dev/null
g checkout -q -b feat/x main
printf 'u\n' > "$CR/plugins/u/a.txt"; g add plugins/u/a.txt; g commit -q -m u
SHA=$(g rev-parse HEAD); MB=$(g merge-base main HEAD); SHA7=$(g rev-parse --short HEAD)
run_at() { printf '[{"databaseId":%s,"workflow":"%s","headSha":"%s","event":"workflow_dispatch"}]\n' "$1" "$2" "$(g rev-parse HEAD)" > "$GH_RUNS"; }
cpush() { out=$(cd "$CR" && timeout 120 bash "$CIR" push "docs/dforge/plans/$1.md" 2>"$TMP/cerr" </dev/null); rc=$?; cerr=$(cat "$TMP/cerr"); }
verdict() { out=$(cd "$CR" && timeout 120 bash "$CIR" verdict "docs/dforge/plans/$1.md" "${@:2}" 2>"$TMP/cerr" </dev/null); rc=$?; cerr=$(cat "$TMP/cerr"); }
view() { # view <id> <head> <status> <conclusion> [job=conclusion ...]
  local id=$1 head=$2 status=$3 concl=$4 jobs='' j; shift 4
  for j in "$@"; do jobs="$jobs${jobs:+,}{\"name\":\"${j%%=*}\",\"conclusion\":\"${j#*=}\"}"; done
  printf '{"headSha":"%s","status":"%s","conclusion":"%s","url":"https://github.com/o/r/actions/runs/%s","workflowName":"Validate marketplace","jobs":[%s]}\n' "$head" "$status" "$concl" "$id" "$jobs" > "$TMP/gh-view-$id.json"
}
suites() { cat "$CR/.dforge/suites.tsv" 2>/dev/null; }

# A52, A91: one dispatch for two counted gates with one CI: value; coverage lines
run_at 501 validate.yml
cpush p
check "A91: push exits 0" "$rc" "0"
has "A91: the integration check, a counted gate's Setup && Command, is covered" "$out" "covered: unset C && node t.mjs"
has "A91: a Paths: gate whose paths match is covered" "$out" "covered: node u.mjs"
has "A91: the plan's local: command, credited by the workflow's run, is covered" "$out" "covered: node k.mjs"
has "A91: a gate with no CI: field is local" "$out" "local: node l.mjs"
lacks "A91: a gate whose Paths: match no changed file is not counted" "$out" "node e.mjs"
lacks "A75: a gate whose Paths: match no changed file is not covered" "$out" "covered: node e.mjs"
lacks "A75: a gate with Repo takes no CI credit" "$out" "covered: node r.mjs"
check "A91: the workflow is dispatched once for two counted gates" "$(grep -c '^workflow run validate.yml' "$GH_LOG")" "1"
has "A52: the dispatch names the file and the branch" "$(grep '^workflow run' "$GH_LOG")" "workflow run validate.yml --ref feat/x"
has "A52: the dispatch carries the gate's inputs, with {base} filled in" "$(grep '^workflow run' "$GH_LOG")" "scope=slice"
has "A52: ... and the merge base" "$(grep '^workflow run' "$GH_LOG")" "from=$MB"
lacks "A52: a workflow no gate's CI: field names is never dispatched" "$(cat "$GH_LOG")" "release.yml"
check "A52: the branch reached origin" "$(git -C "$ORIGIN" rev-parse feat/x 2>/dev/null)" "$SHA"

# A73: verdict with no id reads the recorded run ids
view 501 "$SHA" completed success "unit=success" "lint=success"
: > "$GH_LOG"
verdict p
has "A73: verdict reads the run id push recorded" "$(cat "$GH_LOG")" "run view 501"
has "A36: a green run prints suite: pass (CI run 501)" "$out" "suite: pass (CI run 501)"
rows=$(suites)
has "A36: a row's source is ci:501" "$(printf '%s\n' "$rows" | cut -f11 | sort -u | tr '\n' ' ')" "ci:501"
check "A36: a row is written for each command the run covers (3)" "$(printf '%s\n' "$rows" | grep -c 'ci:501')" "3"
check "A78: a ci: row writes - as its duration" "$(printf '%s\n' "$rows" | cut -f7 | sort -u)" "-"
check "A36: a ci: row's tree is the pushed commit's tree" "$(printf '%s\n' "$rows" | cut -f8 | sort -u)" "$(g rev-parse "$SHA^{tree}")"
# A36, A68, A94: a later suite-run of the command at that tree reuses the row
: > "$PROBE_LOG"
out=$(cd "$CR" && bash "$SUITE" -- bash -c 'unset C && node t.mjs' 2>&1); st=$?
check "A68: suite-run of the integration check at that tree starts nothing" "$st:$(wc -l < "$PROBE_LOG" | tr -d ' ')" "0:0"
has "A94: the reuse line names the CI run" "$out" "suite: reused pass at $SHA7 ("
has "A94: ... with the run id" "$out" "; CI run 501)"
: > "$PROBE_LOG"
out=$(cd "$CR" && bash "$SUITE" -- bash -c 'node u.mjs' 2>&1); st=$?
check "A36: suite-run of a CI gate's command at that tree reuses it" "$st" "0"
has "A36: ... and says so" "$out" "reused pass"

# A62: a --from reuse resting on a ci: row copies no log
git -C "$CR" worktree add -q "$TMP/ciw" -b ciw HEAD
git -C "$TMP/ciw" commit -q --allow-empty -m 'same tree'
out=$(cd "$TMP/ciw" && bash "$SUITE" --from "$CR" -- bash -c 'node u.mjs' 2>&1); st=$?
check "A62: a --from reuse of a ci: row exits 0" "$st" "0"
check "A62: ... copies no log" "$(ls "$TMP/ciw/.dforge/suites" 2>/dev/null | wc -l | tr -d ' ')" "0"
check "A62: ... and writes a reused row in the current checkout" "$(tail -n 1 "$TMP/ciw/.dforge/suites.tsv" | cut -f11)" "reused"

# A53: HEAD moves after the push, before the verdict
rm -f "$CR/.dforge/suites.tsv"
g checkout -q -b feat/mv "$SHA"; run_at 901 validate.yml
cpush x
printf 'moved\n' >> "$CR/plugins/u/a.txt"; g commit -q -am moved
view 901 "$SHA" completed success "unit=success" "lint=success"
verdict x
check "A53: the verdict wrote rows" "$([ "$(suites | wc -l | tr -d ' ')" -ge 1 ] && echo rows)" "rows"
check "A53: every row is at the pushed commit's tree, not the moved HEAD's" "$(suites | cut -f8 | sort -u)" "$(g rev-parse "$SHA^{tree}")"
out=$(cd "$CR" && bash "$SUITE" -- bash -c 'node u.mjs' 2>&1)
check "A53: suite-run at the new HEAD does not reuse the row" "$(printf '%s' "$out" | grep -c 'reused pass')" "0"
g reset -q --hard "$SHA"

# A46: a red run
rm -f "$CR/.dforge/suites.tsv"
cpush q
view 502 "$SHA" completed failure "unit=failure" "lint=failure" "docs=success"
printf 'unit\tTest\t2026-12-09T00:00:00Z not ok 1 - a thing\nlint\tLint\t2026-12-09T00:00:00Z not ok 2 - another\n' > "$TMP/gh-log-502.txt"
run_at 502 validate.yml; cpush r; verdict r 502
check "A46: one [ci] finding per failed job" "$(printf '%s\n' "$out" | grep -c '\[ci\]')" "2"
check "A46: no pass row is written" "$(suites | wc -l | tr -d ' ')" "0"

# A53: a run whose head is another commit, and a green run of a workflow that covers nothing
printf '.github/workflows/validate.yml\n' > "$TMP/gh-path-503.txt"; printf '.github/workflows/validate.yml\n' > "$TMP/gh-path-505.txt"; printf '.github/workflows/validate.yml\n' > "$TMP/gh-path-506.txt"
view 503 "0000000000000000000000000000000000000000" completed success "unit=success"
verdict r 503
check "A53: a run for another commit writes no row" "$(suites | wc -l | tr -d ' ')" "0"
has "A53: ... and says ci: none" "$out" "ci: none"
view 504 "$SHA" completed success "rel=success"
printf '.github/workflows/release.yml\n' > "$TMP/gh-path-504.txt"
verdict r 504
check "A53: a green run of a workflow that does not cover the command writes no row" "$(suites | wc -l | tr -d ' ')" "0"

# A61: skipped jobs
view 505 "$SHA" completed success "unit=skipped" "lint=skipped"
verdict r 505
has "A61: a run whose jobs were all skipped is ci: none" "$out" "ci: none"
check "A61: ... and writes no row" "$(suites | wc -l | tr -d ' ')" "0"
view 506 "$SHA" completed success "unit=success" "docs=skipped"
verdict r 506
has "A61: a green run with a skipped job names it" "$out" "suite: pass (CI run 506; skipped: docs)"

# A72: a second push of the same plan cancels the run the first started
: > "$GH_LOG"; run_at 601 validate.yml; cpush s
run_at 602 validate.yml; : > "$GH_LOG"; cpush s
has "A72: a second push cancels the run the first started" "$(cat "$GH_LOG")" "run cancel 601"

tried_push() { grep -cE '(^| )push( |$)' "$GIT_LOG"; }
# A37, A38, A39, A64
before=$(pushes)
: > "$GH_RUNS"; : > "$GH_LOG"
g checkout -q -b feat/none main; printf 'n\n' > "$CR/n.txt"; g add n.txt; g commit -q -m n
cpush rel
has "A37: no run and no dispatchable workflow prints ci: none — <reason>" "$out" "ci: none — "
check "A37: it pushed at most once" "$([ $(( $(pushes) - before )) -le 1 ] && echo ok)" "ok"
for b in main master; do
  g checkout -q -B "$b" feat/none 2>/dev/null; before=$(pushes); heads=$(git -C "$ORIGIN" for-each-ref | wc -l | tr -d ' ')
  : > "$GIT_LOG"; cpush p
  check "A38: no git push is even tried from $b" "$(tried_push)" "0"
  check "A38: nothing is pushed from $b" "$(pushes):$(git -C "$ORIGIN" for-each-ref | wc -l | tr -d ' ')" "$before:$heads"
  has "A38: $b prints ci: none" "$out" "ci: none"
done
g checkout -q main; g branch -q -D master 2>/dev/null
g checkout -q -b develop main; printf 'dv\n' > "$CR/dv.txt"; g add dv.txt; g commit -q -m dv
git -C "$CR" push -q origin develop 2>/dev/null; git -C "$CR" remote set-head origin develop >/dev/null 2>&1
printf 'dv2\n' >> "$CR/dv.txt"; g commit -q -am dv2
before=$(pushes); heads=$(git -C "$ORIGIN" for-each-ref | wc -l | tr -d ' ')
: > "$GIT_LOG"; cpush p
check "A38: no git push is even tried from the remote's default branch" "$(tried_push)" "0"
check "A38: nothing is pushed from the remote's default branch" "$(pushes):$(git -C "$ORIGIN" for-each-ref | wc -l | tr -d ' ')" "$before:$heads"
has "A38: the remote's default branch prints ci: none" "$out" "ci: none"
git -C "$CR" remote set-head origin main >/dev/null 2>&1
g checkout -q --detach feat/none; before=$(pushes)
: > "$GIT_LOG"; cpush p
check "A38: no git push is even tried from a detached HEAD" "$(tried_push)" "0"
check "A38: nothing is pushed from a detached HEAD" "$(pushes)" "$before"
has "A38: a detached HEAD prints ci: none" "$out" "ci: none"
g checkout -q feat/none
printf 'more\n' >> "$CR/n.txt"; g commit -q -am 'a commit origin lacks'
before=$(pushes)
(cd "$CR" && bash "$P/scripts/dforge-config" set heavyRun local >/dev/null 2>&1)
: > "$GIT_LOG"; cpush p
check "A39: no git push is even tried with heavyRun=local" "$(tried_push)" "0"
check "A39: with heavyRun=local nothing is pushed" "$(pushes)" "$before"
has "A39: ... and it prints ci: none" "$out" "ci: none"
(cd "$CR" && bash "$P/scripts/dforge-config" set heavyRun ci >/dev/null 2>&1)
: > "$TMP/reject"; before=$(pushes); : > "$GIT_LOG"
g checkout -q -b feat/rej main; printf 'r\n' > "$CR/r.txt"; g add r.txt; g commit -q -m r
cpush t
has "A64: a rejected push prints ci: none — push rejected" "$out" "ci: none — push rejected"
check "A64: nothing was forced" "$(grep -cE 'push.*(--force( |$)| -f( |$)|\+refs|--force-with-lease)' "$GIT_LOG")" "0"
rm -f "$TMP/reject"

# A71: drop-branch after finishing
g checkout -q -b feat/drop main; printf 'd\n' > "$CR/d.txt"; g add d.txt; g commit -q -m d
DSHA=$(g rev-parse HEAD); run_at 701 validate.yml
cpush u
check "A71: ci-run created the remote branch" "$(git -C "$ORIGIN" rev-parse feat/drop 2>/dev/null)" "$DSHA"
: > "$GIT_LOG"
out=$(cd "$CR" && bash "$CIR" drop-branch docs/dforge/plans/u.md 2>&1); st=$?
check "A71: the delete carries the lease on the last pushed sha" "$(grep -cE "push --force-with-lease=(refs/heads/)?feat/drop:$DSHA origin :(refs/heads/)?feat/drop" "$GIT_LOG")" "1"
check "A71: the remote branch is gone" "$(git -C "$ORIGIN" rev-parse --verify -q feat/drop 2>/dev/null | wc -l | tr -d ' ')" "0"
# a remote head that ci-run did not push is left in place
g checkout -q -b feat/pre main; printf 'p\n' > "$CR/pp.txt"; g add pp.txt; g commit -q -m pre
git -C "$CR" push -q origin feat/pre 2>/dev/null
printf 'p2\n' > "$CR/pp.txt"; g commit -q -am pre2; run_at 702 validate.yml
cpush v
out=$(cd "$CR" && bash "$CIR" drop-branch docs/dforge/plans/v.md 2>&1)
EC="$P/skills/finishing-a-development-branch/references/execute-choice.md"
DROP_MERGE='After a local merge, run `bash <plugin-root>/scripts/ci-run drop-branch PLAN_FILE`'
DROP_DISCARD='Run `bash <plugin-root>/scripts/ci-run drop-branch PLAN_FILE` first'
for ec_plug in "$P" "$OTHER"; do
  ec_name=$(basename "$ec_plug"); ec_file="$ec_plug/skills/finishing-a-development-branch/references/execute-choice.md"
  check "A71: $ec_name finishing runs drop-branch after a local merge" "$(grep -cF -- "$DROP_MERGE" "$ec_file")" "1"
  check "A71: $ec_name finishing runs drop-branch after a discard" "$(grep -cF -- "$DROP_DISCARD" "$ec_file")" "1"
done
has "A71: a pull request keeps the pushed branch" "$(tr '\n' ' ' < "$EC")" "A pull request keeps the pushed branch"
check "A71: a remote branch ci-run did not create is left in place" "$(git -C "$ORIGIN" rev-parse --verify -q feat/pre >/dev/null && echo kept)" "kept"


# A74: a local: command is credited by a named workflow's run; one with no run is printed as no run
g checkout -q -b feat/glob main; mkplan glob '.github/workflows/*.yml'; printf 'g\n' > "$CR/g.txt"; g add -A; g commit -q -m g
run_at 801 validate.yml
cpush glob
has "A74: a named workflow with a run credits the local: command" "$out" "covered: node k.mjs"
has "A74: a named workflow with no run and no dispatch is printed as no run" "$out" "no run: release.yml"
lacks "A74: ... and its commands are not sent to a local run" "$out" "local: node k.mjs"


# ------------------------------------------------------------- handoff
H="$P/scripts/handoff"
HR="$TMP/hrepo"; git init -q -b main "$HR"; git -C "$HR" config user.name T; git -C "$HR" config user.email t@e.c; git -C "$HR" commit -q --allow-empty -m init
HD="$HR/.dforge/handoff"; mkdir -p "$HD"
beat() { local f="$HOME/.claude/dforge/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"; mkdir -p "$(dirname "$f")"; printf '%s\n' "$(( $(date +%s) - ${2:-0} ))" > "$f"; }
hf() { printf '# Handoff\n<!-- next-step: kind=plan key=%s session=- done=0 closed=0 subject=x at=1 -->\n\n## Status\n\nS.\n\n## Next session\n\n**Next:** Resume.\n' "$1" > "$HD/$1.md"; }
as() { local sid=$1; shift; (cd "$HR" && CLAUDE_CODE_SESSION_ID=$sid bash "$H" "$@" 2>&1); }
INSTR='Ask each of these with a dialog before any other work, and delete it once answered.'

hf Q1
out=$(as S1 claim "$HD/Q1.md")
check "A28: claim on a handoff with no bullet prints what it prints today" "$out" "claimed Q1"
as S1 question "$HD/Q1.md" 'Which name should Claude use?' >/dev/null
body=$(cat "$HD/Q1.md")
has "A28: the section is created" "$body" "## Open questions"
has "A28: the section holds the instruction line" "$body" "$INSTR"
has "A28: the bullet is added" "$body" "- Which name should Claude use?"
oq=$(grep -n '^## Open questions' "$HD/Q1.md" | cut -d: -f1); ns=$(grep -n '^## Next session' "$HD/Q1.md" | cut -d: -f1)
bl=$(grep -n '^- Which name should Claude use?' "$HD/Q1.md" | cut -d: -f1)
check "A28: the section sits above ## Next session, the bullet under the section" "$([ "$oq" -lt "$bl" ] && [ "$bl" -lt "$ns" ] && echo ordered)" "ordered"
as S1 question "$HD/Q1.md" 'And the second one?' >/dev/null
check "A28: a second question joins the same section" "$(grep -c '^## Open questions' "$HD/Q1.md"):$(grep -c '^- ' "$HD/Q1.md")" "1:2"
out=$(as S1 claim "$HD/Q1.md")
check "A28: claim prints the open-questions line after claimed" "$out" "claimed Q1
open questions: 2 — ask each with a dialog before any other work"
# a takeover
hf Q2; as S2 question "$HD/Q2.md" 'One?' >/dev/null
mkdir -p "$HD/claims"; printf 'session=S2\nat=%s\n' "$(( $(date +%s) - 120 ))" > "$HD/claims/Q2"; beat S2 3600
out=$(as S3 claim "$HD/Q2.md")
has "A28: after a took over line" "$out" "took over the claim of S2"
has "A28: ... the open-questions line follows" "$out" "open questions: 1 — ask each with a dialog before any other work"
# held by
hf Q3; as S2 question "$HD/Q3.md" 'One?' >/dev/null
printf 'session=S2\nat=%s\n' "$(( $(date +%s) - 120 ))" > "$HD/claims/Q3"; beat S2
out=$(as S3 claim "$HD/Q3.md")
has "A28: a held-by claim prints held by" "$out" "held by S2"
lacks "A28: ... and never the open-questions line" "$out" "open questions"

# ------------------------------------------------------------- the Stop hook
START="$P/scripts/turn-start.sh"; END="$P/scripts/turn-end.sh"; AR="$P/scripts/auto-run"
TR="$TMP/trepo"; git init -q -b main "$TR"; git -C "$TR" config user.name T; git -C "$TR" config user.email t@e.c; git -C "$TR" commit -q --allow-empty -m init
WSL="$TR/.dforge/sdd/2026-12-09-example"; mkdir -p "$WSL"
export CLAUDE_CODE_SESSION_ID_SAVE="$CLAUDE_CODE_SESSION_ID"; unset CLAUDE_CODE_SESSION_ID
prompt() { jq -n --arg sid "$1" --arg cwd "${2:-$TR}" '{hook_event_name:"UserPromptSubmit",session_id:$sid,cwd:$cwd,prompt:"go"}' | (cd "$TMP" && bash "$START"); }
stop() { # stop <session> <message> [active]
  jq -n --arg sid "$1" --arg cwd "$TR" --arg msg "$2" --argjson active "${3:-false}" \
    '{hook_event_name:"Stop",session_id:$sid,cwd:$cwd,transcript_path:"",stop_hook_active:$active,last_assistant_message:$msg}' | (cd "$TMP" && bash "$END"); }
decision() { jq -r '.decision // "none"' <<<"${1:-{\}}" 2>/dev/null || echo none; }
LATEST="$TR/.dforge/handoff/stored.md"
wrote_next() { sleep 1; mkdir -p "${LATEST%/*}"; printf '# Handoff\n\n## Next session\n\n**Status:** x\n**Next:** %s\n' "$1" > "$LATEST"; }
turn_rec() { local f="$HOME/.claude/dforge/sessions/turns/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-').next"; sleep 1; mkdir -p "${f%/*}"; printf 'status=%s\nnext=%s\n' "$2" "$3" > "$f"; }
QB=$'## Next session\n\n**Status:** Plan p: 1 of 3 tasks complete.\n**Next:** Resume at Task 2.'
QM=$'Should Claude keep the flag?\n\n'"$QB"
sleep 1; prompt s-q1; wrote_next 'Resume at Task 2.'; turn_rec s-q1 'Plan p: 1 of 3 tasks complete.' 'Resume at Task 2.'
out=$(stop s-q1 "$QM")
check "A25: a question line above this turn's block is held" "$(decision "$out")" "block"
has "A25: the hold names handoff question" "$(jq -r .reason <<<"$out")" "question"
has "A25: the hold names the handoff script" "$(jq -r .reason <<<"$out")" "handoff"
check "A25: the next such stop of the turn passes" "$(stop s-q1 "$QM")" ""
sleep 1; prompt s-q2; wrote_next 'Resume at Task 2.'; turn_rec s-q2 'Plan p: 1 of 3 tasks complete.' 'Resume at Task 2.'
check "A25: held once also when it arrives as the retry of another hold" "$(decision "$(stop s-q2 "$QM" true)")" "block"
check "A25: ... and the retry after that passes" "$(stop s-q2 "$QM" true)" ""
sleep 1; prompt s-q3; wrote_next 'Resume at Task 2.'; turn_rec s-q3 'Plan p: 1 of 3 tasks complete.' 'Resume at Task 2.'
check "A26: a message that ends on the block and asks nothing is not held" "$(stop s-q3 $'Done.\n\n'"$QB")" ""
check "A26: a '?' line only inside a code fence is not held" "$(stop s-q3 $'Run this:\n\n```\nwhat?\n```\n\n'"$QB")" ""
# A65: a terminal block names scripts/ask
sleep 1; prompt s-q5; wrote_next 'Nothing — the plan records no follow-on work.'; turn_rec s-q5 'Plan p is finished.' 'Nothing — the plan records no follow-on work.'
out=$(stop s-q5 $'Should Claude delete the branch?\n\n## Next session\n\n**Status:** Plan p is finished.\n**Next:** Nothing — the plan records no follow-on work.')
check "A65: a terminal block with a question is held" "$(decision "$out")" "block"
has "A65: the hold names scripts/ask" "$(jq -r .reason <<<"$out")" "scripts/ask"
lacks "A65: and not handoff question" "$(jq -r .reason <<<"$out")" "question \""
check "A65: it is held once" "$(stop s-q5 $'Should Claude delete the branch?\n\n## Next session\n\n**Status:** Plan p is finished.\n**Next:** Nothing — the plan records no follow-on work.')" ""

# A47: a clear or a switch is recorded, never held
mkdir -p "$HOME/.claude/dforge/sessions/cockpit"; date +%s > "$HOME/.claude/dforge/sessions/cockpit/s-1"
. "$HERE/fixtures/run-state.sh"
(cd "$TR" && bash "$AR" --session s-1 start --spec docs/s.md --register docs/r.md >/dev/null 2>&1)
pend() { local f; f=$(run_state_file "$TR"); jq --arg p "$1" '.pending = $p' "$f" > "$f.tmp" && mv "$f.tmp" "$f"; }
sleep 1; prompt s-1
pend clear
check "A47: a message that ends on Auto run: clearing and asks is not held" "$(stop s-1 $'Should Claude retry?\nAuto run: clearing')" ""
check "A47: ... the question line is on the run's ruling list" "$(cd "$TR" && bash "$AR" --session s-1 ruling list 2>&1 | grep -cF 'Asked at a clear, unanswered: Should Claude retry?')" "1"
pend switch
check "A47: a message that ends on Auto run: switching and asks is not held" "$(stop s-1 $'Should Claude switch?\nAuto run: switching')" ""
check "A47: ... its question line is on the list too" "$(cd "$TR" && bash "$AR" --session s-1 ruling list 2>&1 | grep -cF 'Asked at a clear, unanswered: Should Claude switch?')" "1"
export CLAUDE_CODE_SESSION_ID="$CLAUDE_CODE_SESSION_ID_SAVE"


# ------------------------------------------------------------- A95: next-step --complete twice
NR="$TMP/nrepo"; mkrepo "$NR"; mkdir -p "$NR/docs/dforge/plans" "$NR/.dforge/sdd/2026-12-09-fin"
cat > "$NR/docs/dforge/plans/2026-12-09-fin.md" <<'PLAN'
# Fin Implementation Plan

**Goal:** Demo.

## Task index

1. One

### Task 1: One

**Files:**
- Create: `a.sh`

**Implementer:** dforge:impl-sonnet-high
**Evaluation:** files 0 - spec 0 - coupling 1 - risk 0 = 1

- [ ] **Step 1: Do it**
PLAN
printf '# SDD ledger — plan: docs/dforge/plans/2026-12-09-fin.md\nTask 1: complete (commits a..b, unreviewed)\n' > "$NR/.dforge/sdd/2026-12-09-fin/progress.md"
printf '# Completed plans\n\n- 2026-12-09 — `docs/dforge/plans/2026-12-09-fin.md` — merged\n' > "$NR/docs/dforge/plans/completed.md"
git -C "$NR" add -A; git -C "$NR" commit -q -m fin
first=$(cd "$NR" && bash "$P/scripts/next-step" --complete docs/dforge/plans/2026-12-09-fin.md 2>&1)
second=$(cd "$NR" && bash "$P/scripts/next-step" --complete docs/dforge/plans/2026-12-09-fin.md 2>&1)
has "A95: the first --complete prints a terminal block" "$first" "Nothing —"
check "A95: a second --complete prints the same block as the first" "$second" "$first"

# ------------------------------------------------------------- A41, A78: usage-report
UF="$HERE/fixtures/usage/check-time"
if [ -d "$UF" ]; then
  UR="$TMP/urepo"; git init -q -b main "$UR"; git -C "$UR" config user.name T; git -C "$UR" config user.email t@e.c
  mkdir -p "$UR/docs/dforge/plans" "$UR/.dforge/sdd"
  printf '# P\n\n### Task 1: one\n\nBody.\n' > "$UR/docs/dforge/plans/ct.md"
  git -C "$UR" add -A; git -C "$UR" commit -q -m init
  cp "$UF/markers.tsv" "$UR/.dforge/sdd/usage-markers.tsv"; cp "$UF/suites.tsv" "$UR/.dforge/suites.tsv"
  UPROJ="$HOME/.claude/projects/$(git -C "$UR" rev-parse --show-toplevel | tr -d '\r\n' | tr -c 'A-Za-z0-9' '-')"
  mkdir -p "$UPROJ"; cp -R "$UF/proj/." "$UPROJ/"
  uout=$(cd "$UR" && bash "$P/scripts/usage-report" --plan docs/dforge/plans/ct.md 2>&1)
  has "A41: usage-report prints a check-time line for the plan, by time window" "$uout" "by time window"
  has "A41: ... with the task tier's seconds" "$uout" "task 1 run, 4s"
  has "A41: ... with the heavy tier's runs" "$uout" "heavy"
  has "A41: ... the reused passes" "$uout" "reused 1"
  has "A41: ... and the seconds waited for the slot" "$uout" "waited 30s"
  lacks "A78: seconds are counted from run rows only: the reused row's 120 s is not added" "$uout" "290s"
  lacks "A78: a - duration adds nothing" "$uout" "NaN"
fi


# ------------------------------------------------- task-step: A58 and A77
TS="$P/scripts/task-step"
TR2="$TMP/tsrepo"; mkrepo "$TR2"; mkdir -p "$TR2/docs/dforge/plans" "$TR2/lib"
TS_PLAN=docs/dforge/plans/2026-12-09-ts.md
cat > "$TR2/$TS_PLAN" <<'PLAN'
# TS Implementation Plan

**Goal:** Demo.

**Execution:** inline — `claude --model sonnet --effort high` — Task 1 scores 6

**Task check:** selected — gates.md task gates by path

**Integration check:** `bash full.sh`

**CI:** none

## Task index

1. Lib thing
2. Docs thing

### Task 1: Lib thing

**Files:**
- Create: `lib/a.sh`

**Implementer:** dforge:impl-sonnet-high
**Evaluation:** files 1 - spec 1 - coupling 1 - risk 3 = 6

- [ ] **Step 1: Do it**

### Task 2: Docs thing

**Files:**
- Create: `docs/b.md`

**Implementer:** dforge:impl-sonnet-high
**Evaluation:** files 1 - spec 1 - coupling 1 - risk 3 = 6

- [ ] **Step 1: Do it**
PLAN
mkdir -p "$TR2/docs/dforge"
cat > "$TR2/docs/dforge/gates.md" <<'GATES'
# Gates

## 1. Lib check
Command: `bash check-lib.sh`
Green: exit 0
Evidence: exit
Tier: task
Paths: lib/*
Budget: 30s

## 2. Always check
Command: `bash always.sh`
Green: exit 0
Evidence: exit
Tier: task
Budget: 30s
GATES
echo 0 > "$TR2/lib/a.sh"; git -C "$TR2" add -A; git -C "$TR2" commit -q -m base
tsrun() { out=$(cd "$TR2" && env DFORGE_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 bash "$TS" "$@" 2>"$TMP/ts-err"); st=$?; err=$(cat "$TMP/ts-err"); }
(cd "$TR2" && bash "$P/scripts/task-brief" --open "$TS_PLAN" 1 >/dev/null 2>&1; bash "$P/scripts/task-brief" --open "$TS_PLAN" 2 >/dev/null 2>&1)
echo 1 > "$TR2/lib/a.sh"; printf 'd\n' > "$TR2/docs/b.md"; git -C "$TR2" add -A; git -C "$TR2" commit -q -m work
TSWS=$(cd "$TR2" && bash "$P/scripts/sdd-workspace" "$TS_PLAN" | tr -d '\r')
tsrun review "$TS_PLAN" 1
check "A77: review on a risk-3 task with two selected task gates records one suite joined with &&, in manifest order" \
  "$(jq -r '.suite // empty' "$TSWS/task-1-step.json" | tr -d '\r')" "bash check-lib.sh && bash always.sh"
tsrun review "$TS_PLAN" 2
check "A77: a task whose files match one path gate plus the no-Paths gate records those two" \
  "$(jq -r '.suite // empty' "$TSWS/task-2-step.json" | tr -d '\r')" "bash always.sh"
# no gate selected: a manifest with only a non-matching gate
cat > "$TR2/docs/dforge/gates.md" <<'GATES'
# Gates

## 1. Elsewhere
Command: `bash elsewhere.sh`
Green: exit 0
Evidence: exit
Tier: task
Paths: nowhere/*
Budget: 30s
GATES
git -C "$TR2" add -A; git -C "$TR2" commit -q -m 'no match'
rm -f "$TSWS/task-1-step.json"
tsrun review "$TS_PLAN" 1
check "A77: with none selected the step records no suite (a step file exists)" "$([ -f "$TSWS/task-1-step.json" ] && echo file):$(jq -r '.suite // empty' "$TSWS/task-1-step.json" | tr -d '\r')" "file:"

# A58: rereview on a fable session
mkdir -p "$HOME/.claude/dforge/sessions/state"
model_state claude-fable-5-2
printf -- '- lib/a.sh: wrong value\n\nFixed.\n' > "$TSWS/task-1-fix-1.md"
tsrun rereview "$TS_PLAN" 1
check "A58: a missing fix commit is refused before the skip" "$([ "$st" -ne 0 ] && echo refused):$(printf '%s' "$out" | grep -c '^skip ')" "refused:0"
echo 2 > "$TR2/lib/a.sh"; git -C "$TR2" commit -q -am fix
tsrun rereview "$TS_PLAN" 1
check "A58: a fable session prints the skip line for a seat below it" "$st:$(printf '%s\n' "$out" | sed -n 1,2p)" "0:skip reason=below-session model=fable
Review skipped: rereview — dforge:judge-sonnet-high is below the session's model (fable)"
has "A58: the step state is re-review skipped" "$out" "re-review skipped"
lacks "A58: no seat line, so no review is dispatched" "$out" "seat:"

echo "# part 1: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
