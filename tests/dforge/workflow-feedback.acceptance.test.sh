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

echo "# part 1: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
