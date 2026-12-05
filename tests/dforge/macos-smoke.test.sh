#!/usr/bin/env bash
# The macOS smoke suite: the dforge scripts whose sed, grep and tr programs
# once relied on GNU readings of \t, `; t;` and invalid bytes, run on fixtures.
# It passes on Linux either way; the macos CI job runs it under /bin/bash 3.2
# with BSD sed, grep and tr, where those programs went wrong.
set -uo pipefail
unset CLAUDE_CODE_SESSION_ID AR_SESSION

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
S="$HERE/../../plugins/dforge/scripts"
tab=$'\t'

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
  if grep -qF -- "$3" <<<"$2"; then printf 'FAIL - %s\n       unexpected: [%s]\n' "$1" "$3"; fail=$((fail + 1))
  else printf 'ok   - %s\n' "$1"; pass=$((pass + 1)); fi
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid

# programs <file> <flags> <needle> — every single-quoted program of a
# `sed <flags>` call in <file> that starts with <needle>, one per line, so a
# case runs the shipped expression from a file rather than through a
# nested-quote eval.
programs() {
  local line
  while IFS= read -r line; do
    line=${line#*"sed $2 '$3"}
    printf '%s%s\n' "$3" "${line%%\'*}"
  done < <(grep -F -- "sed $2 '$3" "$1")
}

# plan <spec line> — the plan-lint fixture: a clean plan with a task index.
plan() {
  cat <<EOF
# Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: the skill the **Execution:** line names.

**Goal:** Demo.

$1

**Execution:** inline — \`claude --model sonnet --effort high\` — Task 2 scores 4

**Program:** \`docs/program.md\` — sub-project 1 of 2 — next: Second part

**Task check:** \`bash quick.sh\` — gate 1 has Tier: task

**Integration check:** \`bash test.sh\`

**CI:** none

**Plan review:** 2026-09-12 — dforge:judge-fable — executability 18 / coherence 18 / coverage 18 / assumptions 18 (round 1)

## Global Constraints

- Bash only.

## Contracts

None

## Assumptions (evidence)

- None.

## Task index

1. First thing
2. Second thing

### Task 1: First thing

**Files:**
- Create: \`a.txt\`

**Implementer:** dforge:impl-sonnet-high
**Evaluation:** files 0 - spec 0 - coupling 1 - risk 0 = 1

- [ ] **Step 1: Write the failing test**

### Task 2: Second thing

**Files:**
- Modify: \`a.txt\`

**Implementer:** dforge:impl-sonnet-high
**Evaluation:** files 0 - spec 1 - coupling 1 - risk 2 = 4
**Approach:** inline - skip 2: follows the pattern

- [ ] **Step 1: Write the failing test**
EOF
}

# --- plan-lint: the task index and a bare Spec path ---
PL="$TMP/pl"
git init -q "$PL"
mkdir -p "$PL/docs/dforge/specs"
printf '# Spec\n' > "$PL/docs/dforge/specs/2026-01-01-test-design.md"
printf '# Spec\n' > "$PL/tests-design.md"
printf '# Program\n' > "$PL/docs/program.md"
plan '**Spec:** docs/dforge/specs/2026-01-01-test-design.md' > "$PL/bare.md"
plan '**Spec:** tests-design.md' > "$PL/t-path.md"
for f in bare t-path; do
  out=$(cd "$PL" && bash "$S/plan-lint" "$f.md" 2>&1); status=$?
  check "plan-lint accepts a task index and a bare Spec path ($f): exit 0" "$status" "0"
  lacks "plan-lint accepts a task index and a bare Spec path ($f): index matches" "$out" "Task index does not match"
  lacks "plan-lint accepts a task index and a bare Spec path ($f): Spec path found" "$out" "Spec path does not exist"
done

# --- next-step: a next: title and a draft named by a Spec line ---
NS="$TMP/ns"
git init -q "$NS"
mkdir -p "$NS/docs/dforge/plans" "$NS/docs/dforge/specs" "$NS/.dforge/handoff"
printf '.dforge/\n' > "$NS/.gitignore"
printf '# Program\n' > "$NS/docs/dforge/specs/program.md"
printf '# Spec\n' > "$NS/docs/dforge/specs/2026-01-01-prog-design.md"
{
  printf '# Prog\n\n**Spec:** `docs/dforge/specs/2026-01-01-prog-design.md`\n\n'
  printf '**Execution:** inline — `claude --model sonnet --effort high` — small\n\n'
  printf '**Program:** `docs/dforge/specs/program.md` — sub-project 1 of 2 — next: test harness audit\n\n'
  printf '### Task 1: One\n\nBody.\n'
} > "$NS/docs/dforge/plans/2026-01-01-prog.md"
git -C "$NS" add -A && git -C "$NS" commit -qm init
out=$(cd "$NS" && bash "$S/next-step" --print --complete docs/dforge/plans/2026-01-01-prog.md 2>&1)
has "next-step reads a next: title ending in t" "$out" "test harness audit"

DRAFT=docs/dforge/specs/2026-01-01-test-design.md
printf '# Draft\n' > "$NS/$DRAFT"
printf '# Handoff\n\n## Next session\n\n**Status:** Drafting.\n**Next:** Keep drafting.\n<!-- next-step: kind=draft key=2026-01-01-test-design session=s done=0 closed=0 subject=%s at=1 -->\n' \
  "$DRAFT" > "$NS/.dforge/handoff/2026-01-01-test-design.md"
for form in bare backticked; do
  if [ "$form" = bare ]; then line="**Spec:** $DRAFT"; else line="**Spec:** \`$DRAFT\`"; fi
  printf '# Test\n\n%s\n\n### Task 1: One\n\nBody.\n' "$line" > "$NS/docs/dforge/plans/2026-01-01-test.md"
  out=$(cd "$NS" && bash "$S/next-step" --print --handoff .dforge/handoff/2026-01-01-test-design.md 2>&1)
  has "next-step retires a draft named by a $form Spec line" "$out" "a plan's Spec line names the draft"
done

# --- Spec and Program extraction ---
for f in plan-lint lib/depth.sh lib/register.sh lib/roadmap.sh lib/workspace.sh usage-report next-step task-brief lens-route finish-choice; do
  fields=Spec
  [ "$f" = next-step ] && fields=Program
  for F in $fields; do
    progs=$(programs "$S/$f" -E "s/^\\*\\*$F:\\*\\*")
    check "Spec and Program extraction keeps every t ($f $F): found" "$( [ -n "$progs" ] && echo yes)" "yes"
    while IFS= read -r p; do
      [ -n "$p" ] || continue
      printf '%s\n' "$p" > "$TMP/prog.sed"
      check "Spec and Program extraction keeps every t ($f $F): bare" \
        "$(printf '**%s:** tests/a-test.md\n' "$F" | sed -E -f "$TMP/prog.sed")" "tests/a-test.md"
      check "Spec and Program extraction keeps every t ($f $F): backticked" \
        "$(printf '**%s:** `tests/a-test.md`\n' "$F" | sed -E -f "$TMP/prog.sed")" "tests/a-test.md"
      check "Spec and Program extraction keeps every t ($f $F): no match" \
        "$(printf 'no spec here\n' | sed -E -f "$TMP/prog.sed")" "no spec here"
    done <<<"$progs"
  done
done

# --- routing policy names ---
progs=$(programs "$S/plan-lint" -nE "s/^(\\*\\*)?Routing policy:")
check "routing policy names keep their t: found" "$( [ -n "$progs" ] && echo yes)" "yes"
while IFS= read -r p; do
  [ -n "$p" ] || continue
  printf '%s\n' "$p" > "$TMP/prog.sed"
  check "routing policy names keep their t" "$(printf 'Routing policy: test-v1\n' | sed -nE -f "$TMP/prog.sed")" "test-v1"
done <<<"$progs"

# --- suite-run reads output holding an invalid byte ---
SR="$TMP/sr"
git init -q "$SR"
printf '.dforge/\n' > "$SR/.gitignore"
git -C "$SR" add -A && git -C "$SR" commit -qm init
cat > "$TMP/bad-suite.sh" <<'EOF'
printf 'x\377y\nFAIL - after\n'
exit 1
EOF
out=$(cd "$SR" && bash "$S/suite-run" --timeout 60 -- bash "$TMP/bad-suite.sh" 2>&1)
check "suite-run counts a failure after an invalid byte" "$(grep -c '^FAIL - after$' <<<"$out")" "1"

# --- run-agy-review's git state lines ---
AG="$TMP/agy"
git init -q "$AG"
git -C "$AG" config smoke.key value
rm -rf "$AG/.git/hooks"
mkdir -p "$AG/.git/hooks"
printf '#!/bin/sh\nexit 0\n' > "$AG/.git/hooks/pre-commit"
chmod +x "$AG/.git/hooks/pre-commit"
sed -n '/^git_state() {/,/^}$/p' "$S/run-agy-review.sh" > "$TMP/git_state.sh"
out=$(cwd="$AG"; . "$TMP/git_state.sh"; git_state 2>&1)
has "agy state lines carry a tab: a config line" "$out" "config${tab}"
has "agy state lines carry a tab: a hook line" "$out" "hook${tab}"
check "agy state lines carry a tab: every line" "$(grep -cvE "^(config|hook)${tab}" <<<"$out")" "0"

# --- doctor --auto counts a stopped run's decisions under bash 3.2 ---
DR="$TMP/doctor-repo"
git init -q "$DR"
git -C "$DR" commit -q --allow-empty -m init
mkdir -p "$DR/.dforge/sdd/auto-run" "$HOME/.claude/dforge/sessions/cockpit"
printf '%s\n' '{"runId":"r-smoke","active":true,"session":"smoke-owner","startedAt":"2026-01-01T00:00:00Z","stopped":null,"spec":"docs/s.md","phase":"execute","isolation":"worktree","startCheckout":null,"plan":null,"decisions":[{"id":"d1"},{"id":"d2"}]}' \
  > "$DR/.dforge/sdd/auto-run/r-smoke.json"
printf '%s\n' "$(( $(date +%s) - 1860 ))" > "$HOME/.claude/dforge/sessions/cockpit/smoke-owner"
out=$(cd "$DR" && DFORGE_NO_SETTINGS=1 bash "$S/doctor" --auto --session smoke-caller 2>&1)
check "doctor --auto gives the count line" "$out" "fixed: stopped auto run r-smoke — its owner session is gone; 2 pending decisions"

# --- cd-prefix --dir under bash 3.2: git's top of a worktree, a plain directory refused ---
CR="$TMP/cd-repo"
git init -q "$CR"
git -C "$CR" commit -q --allow-empty -m init
git -C "$CR" worktree add -q "$TMP/cd-wt"
mkdir -p "$TMP/cd-start" "$TMP/cd-plain" "$HOME/.claude/dforge/sessions/by-id"
printf '{"cwd":"%s"}\n' "$TMP/cd-start" > "$HOME/.claude/dforge/sessions/by-id/smoke-cd.json"
wt=$( . "$S/lib/native-path.sh"; dr_native_path "$(git -C "$TMP/cd-wt" rev-parse --show-toplevel)")
o1=$(cd "$CR" && DFORGE_NO_SETTINGS=1 bash "$S/auto-run" --session smoke-cd cd-prefix --dir "$TMP/cd-wt" 2>/dev/null); s1=$?
o2=$(cd "$CR" && DFORGE_NO_SETTINGS=1 bash "$S/auto-run" --session smoke-cd cd-prefix --dir "$TMP/cd-plain" 2>/dev/null); s2=$?
check "cd-prefix --dir accepts a worktree and refuses a plain directory" "$o1|$s1|$o2|$s2" "cd '$wt' && |0||4"

# dr_host_id on the host itself: LocalHostName from the real scutil on macOS.
want=$(uname -n)
if [ "$(uname -s)" = Darwin ]; then
  local_name=$(scutil --get LocalHostName 2>/dev/null)
  [ -z "$local_name" ] || want=$local_name
fi
check "dr_host_id names this host by its LocalHostName on macOS" "$( . "$S/lib/lock.sh"; dr_host_id)" "$want"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
