#!/usr/bin/env bash
# The Auto run sentinel lines the Stop hook reads, as the execution skills and auto-run.md tell a session to write them.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
P="$HERE/../../plugins/dforge"
unset CLAUDE_CONFIG_DIR CLAUDE_CODE_SESSION_ID DFORGE_BUDGET CLAUDE_PROJECT_DIR

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
names() { # names <label> <file> <text>
  check "$1" "$(grep -qF -- "$3" "$2" && echo yes || echo no)" "yes"
}

flat() { tr '\n' ' ' < "$1" | tr -s ' '; }

names "executing-plans: a handoff ends the turn on the clearing line" "$P/skills/executing-plans/SKILL.md" '`Auto run: clearing` as its last line'
R="$P/reference/auto-run.md"
names "auto-run.md: the clearing line" "$R" '- `Auto run: clearing` after `scripts/auto-run clear` exits 0;'
names "auto-run.md: the switching line" "$R" '- `Auto run: switching` after `scripts/auto-run switch` exits 0.'
check "auto-run.md: two sentinel lines end a turn" "$(grep -c '^- `Auto run: ' "$R")" "2"

# --- a running auto run prints no resume guide: the cockpit submits its prompt ---
ending=$(awk '/^## Ending a turn/ { f = 1; next } f && /^## / { exit } f' "$R" | tr '\n' ' ' | tr -s ' ')
check "auto-run.md: a sentinel turn prints no next-step block" \
  "$(grep -cF 'A message that ends on a sentinel line carries no next-step block' <<<"$ending")" "1"
check "auto-run.md: §Clears no longer ends below the next-step block" "$(grep -c 'below the next-step block' "$R")" "0"
clears=$(awk '/^## Clears/ { f = 1; next } f && /^## / { exit } f' "$R" | tr '\n' ' ' | tr -s ' ')
check "auto-run.md: §Clears gives a handoff its steps, clear and sentinel" \
  "$(grep -cF 'run dforge:handoff steps 0-4, then `scripts/auto-run clear`, and end the turn on `Auto run: clearing`' <<<"$clears")" "1"
H="$P/skills/handoff/SKILL.md"
check "handoff: an auto run skips step 5's resume guide" \
  "$(flat "$H" | grep -cF 'run steps 0-4 only: no resume guide')" "1"

# --- the ruling ladder starts at the API rungs ---
PLAN_REF="$P/skills/writing-plans/references/auto-run-plan.md"
check "A31: auto-run-plan.md does not name the Opus seat" "$(grep -c 'dforge:judge-opus' "$PLAN_REF")" "0"
check "A31: auto-run-plan.md sends a planning choice up the ladder from its first rung" \
  "$(flat "$PLAN_REF" | grep -cF 'goes up the ladder in auto-run.md §Rulings, from its first rung.')" "1"
rulings=$(awk '/^## Rulings/ { f = 1; next } f && /^## / { exit } f' "$R")
line_of() { printf '%s\n' "$rulings" | grep -nF -- "$1" | head -1 | cut -d: -f1; }
pending=$(line_of '**The pending list.**')
check "A31: the Rulings section has a pending-list rung" "$([ -n "$pending" ] && echo yes || echo no)" "yes"
for rung in 'scripts/decide ask' 'scripts/run-api-judge'; do
  at=$(line_of "$rung")
  check "A31: $rung comes before the pending list" "$([ -n "$at" ] && [ "$at" -lt "${pending:-0}" ] && echo yes || echo no)" "yes"
done

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
