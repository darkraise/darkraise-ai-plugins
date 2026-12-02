#!/usr/bin/env bash
# task-brief and review-package carry the budget line, so the controller sees
# the session budget before every task and every review without an extra
# request. A measurement problem must never fail them.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
P="$HERE/../../plugins/dforge"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

TMP="$(mktemp -d)"
# MSYS_NO_PATHCONV is exported below so jq --arg values stay opaque, which
# also stops Git Bash converting a POSIX TMP for native git; hand git a
# mixed-form path it understands on every host.
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m "$TMP"); fi
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
. "$HERE/fixtures/cockpit-ack.sh"
cockpit_ack_start "$HOME"
mkdir -p "$HOME/.claude"
printf '{"autoCompactWindow": 650000}
' > "$HOME/.claude/settings.json"
export MSYS_NO_PATHCONV=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DFORGE_BUDGET DFORGE_JQ DR_SUPERPOWERS_BUDGET DR_SUPERPOWERS_JQ CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_CODE_SESSION_ID AR_SESSION CLAUDE_PROJECT_DIR

REPO="$TMP/repo"
git init -q "$REPO"
mkdir -p "$REPO/docs"
printf '# Plan\n\n### Task 1: First\n\nBody.\n\n### Task 2: Second\n\nBody.\n\n### Task 3: Third\n\nBody.\n' > "$REPO/docs/plan.md"
git -C "$REPO" add -A && git -C "$REPO" commit -qm plan
BASE=$(git -C "$REPO" rev-parse HEAD)
printf 'x\n' > "$REPO/file.txt"
git -C "$REPO" add -A && git -C "$REPO" commit -qm file
cd "$REPO"

# --- no transcript: unknown, exit unchanged ---
out=$(bash "$P/scripts/task-brief" docs/plan.md 1 2>/dev/null); status=$?
check "task-brief: exit 0 with no transcript" "$status" "0"
check "task-brief: first line unchanged" "$(sed -n 1p <<<"$out" | cut -c1-6)" "wrote "
check "task-brief: last line is the budget line" "$(tail -n 1 <<<"$out")" \
  "budget: unknown — unknown — no transcript found"

# --- over budget: handoff, exit unchanged ---
native() { if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
KEY=$(printf '%s' "$(native "$(pwd)")" | tr -c 'A-Za-z0-9' '-')
mkdir -p "$HOME/.claude/projects/$KEY" "$HOME/.claude/dforge/sessions"
T="$HOME/.claude/projects/$KEY/s-1.jsonl"
printf '{"type":"assistant","isSidechain":false,"message":{"model":"claude-opus-5-5","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":500000}}}\n' > "$T"
jq -n --arg tp "$T" '{session_id:"s-1",transcript_path:$tp}' > "$HOME/.claude/dforge/sessions/$KEY.json"

out=$(bash "$P/scripts/review-package" docs/plan.md "$BASE" HEAD 2>/dev/null); status=$?
check "review-package: exit 0 over budget" "$status" "0"
check "review-package: first line unchanged" "$(sed -n 1p <<<"$out" | cut -c1-6)" "wrote "
check "review-package: budget line says handoff" "$(tail -n 1 <<<"$out")" \
  "budget: 500k of 465k (107%) — handoff — source: record"
out=$(bash "$P/scripts/task-brief" docs/plan.md 1 2>/dev/null)
check "task-brief: budget line says handoff" "$(tail -n 1 <<<"$out")" \
  "budget: 500k of 465k (107%) — handoff — source: record"

# --- the plan's last two tasks and its final phase keep the task budget ---
# In strict mode they are measured against it but never hand off, so the plan
# finishes here; review-package says where the plan stands as task-brief does.
L="$REPO/.dforge/sdd/plan/progress.md"
mkdir -p "$(dirname "$L")"
printf '# SDD ledger — plan: docs/plan.md
Task 1: complete (commit abc1234)
' > "$L"
out=$(bash "$P/scripts/task-brief" docs/plan.md 2 2>/dev/null)
check "task-brief: two tasks left: the tail line" "$(tail -n 1 <<<"$out")" \
  "budget (last 2 tasks): 500k of 465k (107%) — ok — source: record"
out=$(bash "$P/scripts/review-package" docs/plan.md "$BASE" HEAD 2>/dev/null)
check "review-package: two tasks left: the tail line" "$(tail -n 1 <<<"$out")" \
  "budget (last 2 tasks): 500k of 465k (107%) — ok — source: record"
printf 'Task 2: complete (commit abc1235)
' >> "$L"
out=$(bash "$P/scripts/task-brief" docs/plan.md 3 2>/dev/null)
check "task-brief: one task left: the tail line" "$(tail -n 1 <<<"$out")" \
  "budget (last task): 500k of 465k (107%) — ok — source: record"
printf '{"type":"assistant","isSidechain":false,"message":{"model":"claude-opus-5-5","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":375000}}}\n' > "$T"
out=$(DFORGE_BUDGET=300000 bash "$P/scripts/task-brief" docs/plan.md 3 2>/dev/null)
check "strict: task-brief in the tail hands off at hard (A12)" "$(tail -n 1 <<<"$out")" \
  "budget (last task): 375k of 300k (125%) — handoff — source: record"
printf '{"type":"assistant","isSidechain":false,"message":{"model":"claude-opus-5-5","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":560000}}}\n' > "$T"
out=$(bash "$P/scripts/task-brief" docs/plan.md 3 2>/dev/null); status=$?
check "task-brief: far past the budget in the tail: still ok" "$(tail -n 1 <<<"$out")" \
  "budget (last task): 560k of 465k (120%) — ok — source: record"
check "task-brief: far past the budget in the tail: exit unchanged" "$status" "0"
printf 'Task 3: complete (commit abc1236)
' >> "$L"
out=$(bash "$P/scripts/review-package" docs/plan.md "$BASE" HEAD 2>/dev/null)
check "review-package: every task complete: the final line" "$(tail -n 1 <<<"$out")" \
  "budget (final): 560k of 465k (120%) — ok — source: record"
rm -f "$L"
printf '{"type":"assistant","isSidechain":false,"message":{"model":"claude-opus-5-5","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":500000}}}\n' > "$T"

# --- relaxed handoff: a task brief measures against the final-phase limit ---
mkdir -p "$HOME/.dforge"
printf '{"handoffMode":"relaxed"}\n' > "$HOME/.dforge/config.json"
out=$(bash "$P/scripts/task-brief" docs/plan.md 1 2>/dev/null)
check "task-brief: relaxed measures against the final-phase limit" "$(tail -n 1 <<<"$out")" \
  "budget (relaxed): 500k of 553k (90%) — ok — source: record"
# 680k at an 800k window: the figure the cockpit's finalLimitFor asserts too.
printf '{"autoCompactWindow": 800000}\n' > "$HOME/.claude/settings.json"
out=$(bash "$P/scripts/task-brief" docs/plan.md 1 2>/dev/null)
check "task-brief: relaxed at an 800k window" "$(tail -n 1 <<<"$out")" \
  "budget (relaxed): 500k of 680k (73%) — ok — source: record"
printf '{"autoCompactWindow": 650000}\n' > "$HOME/.claude/settings.json"
rm -f "$HOME/.dforge/config.json"

# --- an auto run bound to this session: its own rule replaces the budget ---
mkdir -p "$HOME/.claude/dforge/sessions/cockpit"
date +%s > "$HOME/.claude/dforge/sessions/cockpit/s-1"
bash "$P/scripts/auto-run" --session s-1 start --spec docs/spec.md --register docs/reg.md >/dev/null
out=$(CLAUDE_CODE_SESSION_ID=s-1 bash "$P/scripts/task-brief" docs/plan.md 1 2>/dev/null); status=$?
check "task-brief: an auto run says compact" "$(tail -n 1 <<<"$out")" \
  "budget (auto): 500k of 465k (107%) — compact — source: record"
check "task-brief: exit unchanged under an auto run" "$status" "0"
out=$(CLAUDE_CODE_SESSION_ID=s-1 bash "$P/scripts/review-package" docs/plan.md "$BASE" HEAD 2>/dev/null)
check "review-package: an auto run says compact" "$(tail -n 1 <<<"$out")" \
  "budget (auto): 500k of 465k (107%) — compact — source: record"
printf '# SDD ledger — plan: docs/plan.md\nTask 1: complete (commit abc1234)\nTask 2: complete (commit abc1235)\n' > "$L"
out=$(CLAUDE_CODE_SESSION_ID=s-1 bash "$P/scripts/task-brief" docs/plan.md 3 2>/dev/null)
check "task-brief: an auto run replaces the tail limit" "$(tail -n 1 <<<"$out")" \
  "budget (auto): 500k of 465k (107%) — compact — source: record"
rm -f "$L"
cp "$T" "$HOME/.claude/projects/$KEY/s-2.jsonl"
out=$(CLAUDE_CODE_SESSION_ID=s-2 bash "$P/scripts/task-brief" docs/plan.md 1 2>/dev/null)
check "task-brief: another session keeps the task budget" "$(tail -n 1 <<<"$out")" \
  "budget: 500k of 465k (107%) — handoff — source: record"
rm -f "$HOME/.claude/projects/$KEY/s-2.jsonl"

# --- close_prints_auto_line: task-close prints the run's line last ---
CP='done: x; verified: y; remaining: none; discovered: none; assumptions: none'
open2() { printf '# SDD ledger — plan: docs/plan.md\nTask 1: complete (commits a..b, unreviewed) — x\nTask 2: implementer inline (assigned; base %s)\n' \
  "$(git rev-parse --short HEAD)" > "$L"; }
usage() { printf '{"type":"assistant","isSidechain":false,"message":{"model":"claude-opus-5-5","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":%s}}}\n' "$1" > "$T"; }
open2; usage 300000
out=$(CLAUDE_CODE_SESSION_ID=s-1 bash "$P/scripts/task-close" docs/plan.md 2 "$CP" 2>/dev/null); status=$?
check "close_prints_auto_line: exit 0 under budget" "$status" "0"
check "close_prints_auto_line: the last line is the run's line" "$(tail -n 1 <<<"$out")" \
  "budget (auto): 300k of 465k (64%) — ok — source: record"
open2; usage 500000
out=$(CLAUDE_CODE_SESSION_ID=s-1 bash "$P/scripts/task-close" docs/plan.md 2 "$CP" 2>/dev/null); status=$?
check "close_prints_auto_line: exit 0 over the limit" "$status" "0"
check "close_prints_auto_line: the last line says compact" "$(tail -n 1 <<<"$out")" \
  "budget (auto): 500k of 465k (107%) — compact — source: record"
# A run task-complete stops: exit 5 and no budget line.
KIT="$TMP/kit"; mkdir -p "$KIT"; cp -R "$P/scripts" "$P/.claude-plugin" "$P/config" "$KIT/"
printf '#!/usr/bin/env bash\nfor a in "$@"; do [ "$a" = task-complete ] && exit 5; done\nexec bash "$(dirname "$0")/auto-run.real" "$@"\n' > "$KIT/scripts/auto-run.stub"
mv "$KIT/scripts/auto-run" "$KIT/scripts/auto-run.real"; mv "$KIT/scripts/auto-run.stub" "$KIT/scripts/auto-run"
open2
out=$(CLAUDE_CODE_SESSION_ID=s-1 bash "$KIT/scripts/task-close" docs/plan.md 2 "$CP" 2>/dev/null); status=$?
check "close_prints_auto_line: a stopped run exits 5" "$status" "5"
check "close_prints_auto_line: a stopped run prints no budget line" "$(grep -c '^budget' <<<"$out")" "0"
rm -f "$L"

# --- every phase measures against its limit, and hard caps the high regime (A9) ---
printf '{"autoCompactWindow": 800000}\n' > "$HOME/.claude/settings.json"
ST_REPO="$REPO"
setst() { jq "$1" "$(run_state_file "$ST_REPO")" > "$(run_state_file "$ST_REPO").tmp" && mv "$(run_state_file "$ST_REPO").tmp" "$(run_state_file "$ST_REPO")"; }
cs() { out=$(CLAUDE_CODE_SESSION_ID=s-1 DFORGE_BUDGET=300000 bash "$P/scripts/context-size" 2>/dev/null); status=$?; out=${out% — source:*}; }
usage 310000
setst '.phase = "final" | .finalCompacted = true | .pending = null | .regime = "normal"'
cs
check "auto: compact after a compaction in final (A9)" "$status|$out" "6|budget (auto): 310k of 300k (103%) — compact"
for ph in plan finish; do
  setst ".phase = \"$ph\" | .finalCompacted = true | .pending = null"
  cs
  check "auto: compact in plan and finish ($ph, A9)" "$status|$out" "6|budget (auto): 310k of 300k (103%) — compact"
done
usage 380000
for ph in spec plan final finish; do
  setst ".phase = \"$ph\" | .regime = \"high\" | .pending = null"
  cs
  check "auto: the high regime is capped at hard outside execute ($ph, A9)" "$status|$out" "6|budget (auto, high): 380k of 375k (101%) — compact"
done
setst '.phase = "execute" | .regime = "high" | .pending = null'
cs
check "auto: the high regime is capped at hard outside execute (execute, A9)" "$status|$out" "0|budget (auto, high): 380k of 720k (52%) — ok"

# --- early compaction at a task boundary: limit - budget/5 in execute (A11) ---
csc() { # csc <caller>
  out=$(CLAUDE_CODE_SESSION_ID=s-1 DFORGE_BUDGET=300000 DFORGE_BUDGET_CALLER=$1 bash "$P/scripts/context-size" 2>/dev/null)
  status=$?; out=${out% — source:*}
}
pend() { bash "$P/scripts/auto-run" --session s-1 pending; }
setst '.phase = "execute" | .regime = "normal" | .pending = null'
usage 240000
csc task-close:3
check "auto: task-close compacts at the boundary (A11)" "$status|$out|$(pend)" "6|budget (auto): 240k of 300k (80%) — compact|compact"
setst '.pending = null'
csc task-brief:4
check "auto: task-brief compacts at the boundary (A11)" "$status|$out|$(pend)" "6|budget (auto): 240k of 300k (80%) — compact|compact"
setst '.pending = null'
usage 239000
csc task-close:3
check "auto: below the boundary is ok (A11)" "$status|$out|$(pend)" "0|budget (auto): 239k of 300k (79%) — ok|none"
usage 260000
got=""
for c in direct review-package task-step:verdict; do csc "$c"; got="$got$status|${out##* — };"; done
check "auto: other callers keep the limit" "$got" "0|ok;0|ok;0|ok;"
setst '.phase = "final"'
csc task-close:3
check "auto: no early compaction outside execute" "$status|$out" "0|budget (auto): 260k of 300k (86%) — ok"
setst '.phase = "execute" | .pending = null'
usage 245000
csc task-close:3; s0=$status
csc direct; o1=${out##* — }
csc review-package; o2=${out##* — }
check "auto: a boundary compaction survives another caller's line (A11)" "$s0|$o1|$o2|$(pend)" "6|ok|ok|compact"
setst '.pending = "compact"'
usage 239000
csc direct; o1=${out##* — }; p1=$(pend)
setst '.phase = "final" | .pending = "compact"'
usage 299000
csc direct; o2=${out##* — }; p2=$(pend)
check "auto: a booked compaction clears below the boundary" "$o1|$p1|$o2|$p2" "ok|none|ok|none"
setst '.phase = "execute" | .regime = "high" | .pending = null'
usage 660000
csc task-close:3; o1=$out
setst '.pending = null'
usage 659000
csc task-close:3; o2=${out##* — }
check "auto: the high regime's boundary" "$o1|$o2" "budget (auto, high): 660k of 720k (91%) — compact|ok"
printf '{"autoCompactWindow": 650000}\n' > "$HOME/.claude/settings.json"
bash "$P/scripts/auto-run" --session s-1 stop >/dev/null

# --- a missing task still fails the way it did ---
bash "$P/scripts/task-brief" docs/plan.md 9 >/dev/null 2>&1; status=$?
check "task-brief: missing task still exits 3" "$status" "3"

# --- header excerpt, --header, amendments ---
# An inline Claude plan's brief points at plan-header.md instead (task-open-close.test.sh);
# the excerpt is what a Codex plan's brief still carries.
cat > docs/full.md <<'EOF'
# Plan

**Execution:** inline — `claude --model sonnet --effort high` — x

Host: codex

## Global Constraints

- Bash only.

## Contracts

- `greet NAME` prints `hello NAME`.

## Task index

1. One

### Task 1: One

Print `hello NAME`.
EOF
out=$(bash "$P/scripts/task-brief" docs/full.md 1 "$TMP/b1.md" 2>/dev/null); status=$?
check "task-brief: explicit OUTFILE exit 0" "$status" "0"
check "task-brief: brief carries the excerpt heading" "$(grep -c '^## Plan header excerpt$' "$TMP/b1.md")" "1"
check "task-brief: excerpt carries Global Constraints" "$(grep -c '^- Bash only.$' "$TMP/b1.md")" "1"
check "task-brief: brief ends with Contracts" "$(tail -n 1 "$TMP/b1.md")" '- `greet NAME` prints `hello NAME`.'
check "task-brief: excerpt carries Contracts" "$(grep -c '^- `greet NAME` prints `hello NAME`.$' "$TMP/b1.md")" "1"
check "task-brief: excerpt omits Task index" "$(grep -c '^## Task index$' "$TMP/b1.md")" "0"
# plan-lint accepts a heading with trailing spaces, so the brief must too.
sed 's/^## Contracts$/## Contracts  /' docs/full.md > docs/spaced.md
bash "$P/scripts/task-brief" docs/spaced.md 1 "$TMP/b-spaced.md" >/dev/null 2>&1
check "task-brief: a trailing-space heading keeps its section" "$(grep -c '^- `greet NAME` prints `hello NAME`.$' "$TMP/b-spaced.md")" "1"

# A fenced `## ` line inside Contracts must not end the excerpt.
cat > docs/fenced.md <<'EOF'
# Plan

Host: codex

## Global Constraints

- Bash only.

## Contracts

- k1
```text
## not a section
```
- k2

## Task index

1. One

### Task 1: One

Body.
EOF
out=$(bash "$P/scripts/task-brief" docs/fenced.md 1 "$TMP/b4.md" 2>/dev/null); status=$?
check "task-brief: fenced-heading plan exit 0" "$status" "0"
check "task-brief: excerpt keeps Contracts before the fence" "$(grep -c '^- k1$' "$TMP/b4.md")" "1"
check "task-brief: excerpt keeps the fenced heading" "$(grep -c '^## not a section$' "$TMP/b4.md")" "1"
check "task-brief: excerpt survives the fence" "$(grep -c '^- k2$' "$TMP/b4.md")" "1"
check "task-brief: excerpt fence is closed" "$(grep -c '^```text$\|^```$' "$TMP/b4.md")" "2"
check "task-brief: fenced-heading excerpt omits Task index" "$(grep -c '^## Task index$' "$TMP/b4.md")" "0"
out=$(bash "$P/scripts/task-brief" --header docs/full.md 2>/dev/null); status=$?
check "task-brief --header: exit 0" "$status" "0"
check "task-brief --header: default path" "$(sed -n 1p <<<"$out" | grep -c 'plan-header.md: ')" "1"
check "task-brief --header: stops before Task 1" "$(tail -n 1 "$REPO/.dforge/sdd/full/plan-header.md")" ""
check "task-brief --header: carries Task index" "$(grep -c '^## Task index$' "$REPO/.dforge/sdd/full/plan-header.md")" "1"
mkdir -p "$REPO/.dforge/sdd/full"
printf '## A1 — Task 1\nReason: r\nCost if wrong: c\n### Old\n````text\nPrint `hello NAME`.\n````\n### New\n````text\nPrint `hi NAME`.\n````\n\n## A2 — Header\nReason: r\nCost if wrong: c\n### Old\n````text\n- Bash only.\n````\n### New\n````text\n- Bash 4 or later.\n````\n' \
  > "$REPO/.dforge/sdd/full/amendments.md"
bash "$P/scripts/task-brief" docs/full.md 1 "$TMP/b2.md" >/dev/null 2>&1
check "task-brief: amendment applied to the task, explicit OUTFILE" "$(grep -c '^Print `hi NAME`.$' "$TMP/b2.md")" "1"
check "task-brief: amendment applied to the excerpt" "$(grep -c '^- Bash 4 or later.$' "$TMP/b2.md")" "1"
bash "$P/scripts/task-brief" --header docs/full.md >/dev/null 2>&1
check "task-brief --header: amendment applied" "$(grep -c '^- Bash 4 or later.$' "$REPO/.dforge/sdd/full/plan-header.md")" "1"
printf '## A1 — Task 1\nReason: r\nCost if wrong: c\n### Old\n````text\nnot there\n````\n### New\n````text\nx\n````\n' \
  > "$REPO/.dforge/sdd/full/amendments.md"
err=$(bash "$P/scripts/task-brief" docs/full.md 1 "$TMP/b3.md" 2>&1 >/dev/null); status=$?
check "task-brief: non-applying amendment exits 4" "$status" "4"
check "task-brief: names the amendment" "$err" "amendment A1 does not apply"
bash "$P/scripts/task-brief" --header >/dev/null 2>&1; status=$?
check "task-brief --header without a plan: exit 2" "$status" "2"

# --- UI/UX contract items (dforge:ui-ux) ---
cat > docs/ui-spec.md <<'EOF'
# Spec

## UI/UX contract

**UI/UX depth:** feature — a dialog

- **UX-1** — Escape closes the dialog.
  Focus returns to the trigger.
- **UX-2** — The dialog traps focus.
EOF
cat > docs/ui-plan.md <<'EOF'
# Plan

**Spec:** `docs/ui-spec.md`

**Execution:** inline — `claude --model sonnet --effort high` — x

## Global Constraints

- Bash only.

## Contracts

- None.

## Task index

1. Dialog
2. Docs

### Task 1: Dialog

**UI/UX:** UX-1

Build the dialog.

### Task 2: Docs

Write the docs.
EOF
bash "$P/scripts/task-brief" docs/ui-plan.md 1 "$TMP/ui1.md" >/dev/null 2>&1
check "task-brief: a UI task's brief carries the items heading" "$(grep -c '^## UI/UX contract items$' "$TMP/ui1.md")" "1"
check "task-brief: the cited item, verbatim with its continuation" \
  "$(grep -c -e '^- \*\*UX-1\*\* — Escape closes the dialog\.$' -e '^  Focus returns to the trigger\.$' "$TMP/ui1.md")" "2"
check "task-brief: an uncited item is left out" "$(grep -c 'UX-2' "$TMP/ui1.md")" "0"
check "task-brief: the items come after the header pointer" \
  "$([ "$(grep -n '^## UI/UX contract items$' "$TMP/ui1.md" | cut -d: -f1)" -gt "$(grep -n '^## Plan header$' "$TMP/ui1.md" | cut -d: -f1)" ] && echo yes || echo no)" "yes"
bash "$P/scripts/task-brief" docs/ui-plan.md 2 "$TMP/ui2.md" >/dev/null 2>&1
check "task-brief: a task without a UI/UX line gets no items" "$(grep -c 'UI/UX contract items' "$TMP/ui2.md")" "0"
cat > docs/ui-split.md <<'EOF'
# Plan

**Spec:** `docs/ui-spec.md`

**Execution:** inline — `claude --model sonnet --effort high` — x

## Global Constraints

- Bash only.

## Contracts

- None.

## Task index

1. Dialog

### Task 1: Dialog

#### Part A: layout

**UI/UX:** UX-1

Build the dialog.

#### Part B: focus

**UI/UX:** UX-2

Trap focus.
EOF
bash "$P/scripts/task-brief" docs/ui-split.md 1 "$TMP/ui-split.md" >/dev/null 2>&1
check "task-brief: a split task's brief carries Part B's item" \
  "$(grep -c '^- \*\*UX-2\*\* — The dialog traps focus\.$' "$TMP/ui-split.md")" "1"

# --- the package pins its revisions to commits ---
out=$(bash "$P/scripts/review-package" docs/plan.md "$BASE" HEAD 2>/dev/null)
pkg_file=$(sed -n 's/^wrote \(.*\): [0-9]* commit(s).*/\1/p' <<<"$out")
check "review-package: the header pins HEAD to its commit" "$(sed -n 1p "$pkg_file" 2>/dev/null)" \
  "# Review package: $BASE..$(git -C "$REPO" rev-parse HEAD)"

# --- the package leaves out the branch's own design documents ---
# The suite's MSYS_NO_PATHCONV would hide a pathspec Git Bash rewrites.
PKG="$TMP/pkg"
git init -q "$PKG"
mkdir -p "$PKG/docs/dforge/specs" "$PKG/docs/dforge/plans" "$PKG/docs/dforge/registers" "$PKG/docs/superpowers/plans" "$PKG/docs/guide" "$PKG/src/deep"
printf '# Plan\n\n### Task 1: First\n\nBody.\n' > "$PKG/docs/dforge/plans/p.md"
printf 'a\n' > "$PKG/src/deep/code.txt"
printf 'a\n' > "$PKG/docs/guide/g.md"
printf 'a\n' > "$PKG/docs/dforge/specs/s.md"
printf 'a\n' > "$PKG/docs/dforge/registers/r.md"
printf 'a\n' > "$PKG/docs/superpowers/plans/old.md"
git -C "$PKG" add -A && git -C "$PKG" commit -qm pkg-base
PBASE=$(git -C "$PKG" rev-parse HEAD)
for f in docs/dforge/specs/s.md docs/dforge/plans/p.md docs/dforge/registers/r.md docs/superpowers/plans/old.md; do printf 'b\n' >> "$PKG/$f"; done
git -C "$PKG" add -A && git -C "$PKG" commit -qm pkg-docs
PDOCS=$(git -C "$PKG" rev-parse HEAD)
printf 'b\n' >> "$PKG/src/deep/code.txt"
printf 'b\n' >> "$PKG/docs/guide/g.md"
git -C "$PKG" add -A && git -C "$PKG" commit -qm pkg-code
pkg() { # pkg <directory to run from> <base> <head> <output name>
  (cd "$1" && env -u MSYS_NO_PATHCONV bash "$P/scripts/review-package" "$PKG/docs/dforge/plans/p.md" "$2" "$3" "$TMP/$4" >/dev/null 2>&1)
}
count() { grep -cF -- "$2" "$TMP/$1"; }
pkg "$PKG" "$PBASE" HEAD mixed.diff
check "package: the code is diffed" "$(count mixed.diff 'diff --git a/src/deep/code.txt')" "1"
for f in docs/dforge/specs/s.md docs/dforge/plans/p.md docs/dforge/registers/r.md docs/superpowers/plans/old.md; do
  check "package: $f is not diffed" "$(count mixed.diff "diff --git a/$f")" "0"
  check "package: $f is not in the stat" "$(grep -cE -- " ${f//./\\.} +\\|" "$TMP/mixed.diff")" "0"
done
check "package: the left-out line names each file" "$(grep '^Left out: ' "$TMP/mixed.diff")" \
  "Left out: docs/dforge/plans/p.md, docs/dforge/registers/r.md, docs/dforge/specs/s.md, docs/superpowers/plans/old.md — the seat has the spec and plan by path, or the brief"
check "package: another document stays" "$(count mixed.diff 'diff --git a/docs/guide/g.md')" "1"
check "package: the commit list keeps every commit" "$(count mixed.diff ' pkg-docs'):$(count mixed.diff ' pkg-code')" "1:1"
pkg "$PKG" "$PBASE" "$PDOCS" docs-only.diff
check "package: a documents-only range keeps its diff" "$(count docs-only.diff 'diff --git a/docs/dforge/specs/s.md')" "1"
check "package: a documents-only range leaves nothing out" "$(count docs-only.diff 'Left out:')" "0"
pkg "$PKG/src/deep" "$PBASE" HEAD subdir.diff
check "package: the same from a subdirectory" "$(cat "$TMP/subdir.diff")" "$(cat "$TMP/mixed.diff")"
. "$HERE/fixtures/darkmem-stores.sh"
SH="$TMP/stores-home"; mkdir -p "$SH"
MIRROR=$(stores_home "$SH" "$PKG" p darkmem local)
# plan_locate reads a plan from the applied store, never the checkout's copy.
mkdir -p "$MIRROR/dforge/plans"
cp "$PKG/docs/dforge/plans/p.md" "$MIRROR/dforge/plans/p.md"
(cd "$PKG" && HOME="$SH" env -u MSYS_NO_PATHCONV bash "$P/scripts/review-package" "$PKG/docs/dforge/plans/p.md" "$PBASE" HEAD "$TMP/store.diff" >/dev/null 2>&1); status=$?
check "package: a document store: exit 0" "$status" "0"
check "package: a document store: the code is still diffed" "$(count store.diff 'diff --git a/src/deep/code.txt')" "1"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
