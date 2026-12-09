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
trap 'cd / && rm -rf "$TMP"' EXIT
export HOME="$TMP/home"; mkdir -p "$HOME"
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
      ask "$l" >/dev/null 2>&1 || bad=$((bad + 1))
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
has "A12: the auto-run reference says a raised ruling skips run-api-judge" "$(tr '\n' ' ' < "$P/reference/auto-run.md")" "run-api-judge"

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
sleep 1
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
has "A51: the waiting line names the holder's checkout and the slot count" "$wout" "suite-run: waiting for the heavy-run lock ($(cd "$W1" && pwd -P), held 0m, 1 slot(s))"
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
check "A18: with two slots the first two overlap and the third starts after one ends" "$(cat "$TMP/order18")" "as bs ae cs be ce"
(cd "$REPO" && bash "$P/scripts/dforge-config" set heavyRunSlots 1 >/dev/null 2>&1)


# A17: a holder killed with SIGKILL frees the slot for a waiter
(cd "$W1" && exec bash "$SUITE" -- bash -c "sleep 120; echo h17" >/dev/null 2>&1) &
hp=$!
sleep 1
kids=$(pgrep -P "$hp" | tr '\n' ' ')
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
srun "$B" -- bash -c 'echo never16'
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

echo "# part 1: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
