#!/usr/bin/env bash
# next-step must name exactly one next action for every plan state — start,
# resume, final review, next sub-project, program done, no follow-on — and
# keep the primary checkout's handoff file pointing at it.
set -uo pipefail
# Usage:
#   bash next-step.test.sh              run every part
#   bash next-step.test.sh registers    run the named parts only
# A part is the sections that share a fixture, wherever they sit in the file:
#   plan      the shared repository: one plan through every state of its ledger
#   registers registers, routing and the roadmap, each in a repository of its own
#   worktrees the shared repository again, from a reset: its plans in two worktrees
#   finish    finishing, each case in a repository of its own
ALL="plan registers worktrees finish"
sel=""
for n in "$@"; do
  n=$(tr 'A-Z' 'a-z' <<<"$n")
  case " $ALL " in
    *" $n "*) sel="$sel $n" ;;
    *) printf 'next-step.test.sh: unknown part %s (parts: %s)\n' "$n" "$ALL" >&2; exit 2 ;;
  esac
done
[ $# -gt 0 ] || sel=$ALL
want() { case " $sel " in *" $1 "*) return 0 ;; esac; return 1; }
unset CLAUDE_CODE_SESSION_ID

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/in-flight-live.sh"
SCRIPT="$HERE/../../plugins/dagents/scripts/next-step"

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

REPO="$TMP/repo"
git init -q "$REPO"
ROOT="$(git -C "$REPO" rev-parse --show-toplevel)"
PLAN_REL="docs/plans/2026-01-01-demo.md"
PLAN="$REPO/$PLAN_REL"
LEDGER_DIR="$REPO/.dagents/sdd/2026-01-01-demo"
LEDGER_SHOWN="$ROOT/.dagents/sdd/2026-01-01-demo/progress.md"
HANDOFF="$REPO/.dagents/handoff/2026-01-01-demo.md"
# The session the adhoc and project cases run as, and their handoff.
S0=a0000000-0000-0000-0000-000000000000
AD_H="$ROOT/.dagents/handoff/adhoc-a0000000.md"
DRAFT_H="$ROOT/.dagents/handoff/draft.md"
mkdir -p "$REPO/docs/plans"

write_plan() { # write_plan <file> <execution line> <program line or empty>
  {
    printf '# Demo Implementation Plan\n\n**Spec:** `docs/specs/demo.md`\n\n'
    printf '%s\n\n' "$2"
    [ -n "$3" ] && printf '%s\n\n' "$3"
    printf '## Task index\n\n1. First\n2. Second\n3. Third\n\n'
    # Scored so that review-route grades every task review=group: a held task
    # is then followed by one that can still be dispatched.
    printf '### Task 1: First thing\n\n**Evaluation:** files 0 - spec 0 - coupling 1 - risk 0 = 1\n\nBody.\n\n```bash\n### Task 9: fenced, not a task\n```\n\n'
    printf '### Task 2: Second thing\n\n**Evaluation:** files 0 - spec 0 - coupling 1 - risk 0 = 1\n\nBody.\n\n'
    printf '### Task 3: Third thing\n\n**Evaluation:** files 0 - spec 0 - coupling 1 - risk %s = %s\n\nBody.\n' "${TASK3_RISK:-0}" "$(( ${TASK3_RISK:-0} + 1 ))"
  } > "$1"
}
EXEC_SUB='**Execution:** subagent — `claude --model sonnet --effort high` — Task 2 scores 4'
PROG_NEXT='**Program:** `docs/specs/program.md` — sub-project 2 of 5 — next: Session budget'
write_plan "$PLAN" "$EXEC_SUB" "$PROG_NEXT"
git -C "$REPO" add -A && git -C "$REPO" commit -qm init

ledger() { # ledger <lines...> — first line is the identity line
  mkdir -p "$LEDGER_DIR"
  { printf '# SDD ledger — plan: %s\n' "$PLAN_REL"; printf '%s\n' "$@"; } > "$LEDGER_DIR/progress.md"
}
run() { # run <dir> <args...>; sets out and status
  out=$(cd "$1" && bash "$SCRIPT" "${@:2}" 2>"$TMP/stderr")
  status=$?
}

if want plan; then
# --- not started: no ledger ---
rm -f "$HANDOFF"
run "$REPO" "$PLAN_REL"
check "not started: exits 0" "$status" "0"
has "not started: block heading" "$out" "## Next session"
has "not started: status counts tasks outside fences only" "$out" "**Status:** Plan \`$PLAN_REL\`: 0 of 3 tasks complete (no ledger at \`$LEDGER_SHOWN\`)."
has "not started: next is Task 1" "$out" "**Next:** Start at Task 1 (First thing)."
has "not started: launch dir is the primary checkout" "$out" "Launch in \`$ROOT\`:"
has "not started: launch command from Execution line" "$out" "claude --model sonnet --effort high"
has "not started: prompt names the sdd skill and Setup" "$out" "Continue \`$PLAN_REL\` with dagents:subagent-driven-development. No ledger exists yet: begin at the skill's Setup, workspace first; the first task is Task 1 (First thing)."
check "not started: writes the handoff file" "$([ -f "$HANDOFF" ] && echo yes || echo no)" "yes"
check "not started: handoff carries the block" "$(grep -c '^\*\*Next:\*\* Start at Task 1' "$HANDOFF")" "1"

# --- mid-plan: tasks 1-2 complete, task 3 mid fix-round ---
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: complete (commits b..c, review clean)' \
       'Task 3: fix round 2/5 (1 addressed, 1 open — x; commits c..d)'
printf '# Handoff\n\n## Goal\nKeep me.\n\n## Next session\nOld stale block.\n\n## Do not\nKeep me too.\n' > "$HANDOFF"
run "$REPO" "$PLAN_REL"
check "mid-plan: exits 0" "$status" "0"
has "mid-plan: status counts completions" "$out" "2 of 3 tasks complete (ledger \`$LEDGER_SHOWN\`)."
has "mid-plan: resumes the fix-round task" "$out" "**Next:** Resume at Task 3 (Third thing)."
has "mid-plan: prompt points at the ledger" "$out" "Progress ledger: \`$LEDGER_SHOWN\` — trust its \`Task N: complete\` lines."
has "mid-plan: prompt routes through resume-execution" "$out" "Resume \`$PLAN_REL\` with dagents:resume-execution. Resume at Task 3 (Third thing)."
hand=$(cat "$HANDOFF")
has "mid-plan: handoff keeps earlier sections" "$hand" "Keep me."
has "mid-plan: handoff keeps later sections" "$hand" "## Do not"
lacks "mid-plan: handoff drops the stale block" "$hand" "Old stale block."
check "mid-plan: handoff has one Next session section" "$(grep -c '^## Next session' "$HANDOFF")" "1"
has "mid-plan: handoff carries the new next step" "$hand" "Resume at Task 3 (Third thing)."
lacks "mid-plan: no assigned-line warning" "$(cat "$TMP/stderr")" "warning"

# --- held tasks: a task awaiting its group review is not the next to start ---
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: implementer dagents:impl-sonnet-low (assigned; base bbbbbbb)' \
       'Task 2: awaiting group review (commits bbbbbbb..ccccccc)' \
       'Task 2: minor (deferred): rename'
run "$REPO" "$PLAN_REL"
check "held: exits 0" "$status" "0"
has "held: a held task is not complete" "$out" "1 of 3 tasks complete"
has "held: resumes at the first task neither complete nor held" "$out" "**Next:** Resume at Task 3 (Third thing). Task 2 is held for group review."
has "held: the prompt carries the held task" "$out" "Resume \`$PLAN_REL\` with dagents:resume-execution. Resume at Task 3 (Third thing). Task 2 is held for group review."
ledger 'Task 1: implementer dagents:impl-sonnet-low (assigned; base aaaaaaa)' \
       'Task 1: awaiting group review (commits aaaaaaa..bbbbbbb)'
run "$REPO" "$PLAN_REL"
has "held: with nothing complete, starts at the first task not held" "$out" "**Next:** Start at Task 2 (Second thing). Task 1 is held for group review."
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: awaiting group review (commits bbbbbbb..ccccccc)' \
       'Task 3: awaiting group review (commits ccccccc..ddddddd)'
run "$REPO" "$PLAN_REL"
has "held: every open task held means the group review is next" "$out" "**Next:** Review the held Tasks 2,3 as one group (\`task-step review --group\`), then write their complete lines."
lacks "held: no task is named to start" "$out" "Resume at Task"
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: complete (commits b..c, review clean)' \
       'Task 3: awaiting group review (commits ccccccc..ddddddd)'
run "$REPO" "$PLAN_REL"
has "held: one held task is named in the singular" "$out" "**Next:** Review the held Task 3 as one group (\`task-step review --group\`), then write its complete line."
# The next open task is reviewed alone (risk 2), so the held group goes first.
TASK3_RISK=2 write_plan "$PLAN" "$EXEC_SUB" "$PROG_NEXT"
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: awaiting group review (commits bbbbbbb..ccccccc)'
run "$REPO" "$PLAN_REL"
has "held: before a task reviewed alone, the group review is next" "$out" "**Next:** Review the held Task 2 as one group (\`task-step review --group\`), then write its complete line. Dispatch Task 3 (Third thing) only once the group is clean."
lacks "held: and Task 3 is not resumed first" "$out" "Resume at Task 3"
write_plan "$PLAN" "$EXEC_SUB" "$PROG_NEXT"

# --- a group in its fix rounds blocks every new dispatch ---
ledger 'Task 1: awaiting group review (commits aaaaaaa..bbbbbbb)' \
       'Task 2: awaiting group review (commits bbbbbbb..ccccccc)' \
       'Group 1,2: review round 1/2 (Task 1: 1 open — x; Task 2: clean; commits ccccccc..ddddddd (Task 1))'
run "$REPO" "$PLAN_REL"
has "group round 1: round 2 for the open members is next" "$out" "**Next:** Run fix round 2 of Group 1,2 for Task 1, then write the members' complete lines."
lacks "group round 1: the next task is not started" "$out" "Start at Task 3"
lacks "group round 1: the group is not reviewed again" "$out" "Review the held Tasks"
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: awaiting group review (commits bbbbbbb..ccccccc)' \
       'Task 3: awaiting group review (commits ccccccc..ddddddd)' \
       'Group 2,3: review round 1/2 (Task 2: 1 open — x; Task 3: 2 open — y, z; commits ddddddd..eeeeeee (Task 2), eeeeeee..fffffff (Task 3))' \
       'Group 2-3: review round 2/2 (Task 2: clean; Task 3: 1 open — z; commits fffffff..aaaaaaa (Task 3))'
run "$REPO" "$PLAN_REL"
has "group round 2: the open findings go to the breaker" "$out" "**Next:** Send the open findings of Group 2-3 (Task 3) to the breaker, then write the members' complete lines."
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: awaiting group review (commits bbbbbbb..ccccccc)' \
       'Task 3: awaiting group review (commits ccccccc..ddddddd)' \
       'Group 2,3: review round 1/2 (Task 2: clean; Task 3: clean; commits ddddddd..eeeeeee (Task 2))'
run "$REPO" "$PLAN_REL"
has "group clean: the complete lines are next" "$out" "**Next:** Write the complete lines of Group 2,3's members: the group is clean."
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: awaiting group review (commits bbbbbbb..ccccccc)' \
       'Task 3: awaiting group review (commits ccccccc..ddddddd)' \
       'Group 2,3: review round 1/2 (Task 2: clean; Task 3: open — y; commits ddddddd..eeeeeee (Task 2))'
run "$REPO" "$PLAN_REL"
has "group unread: a clause with no count is not read as clean" "$out" "it holds no \`<k> open\` or \`clean\` clause for Task 3."
lacks "group unread: and no complete line is called for" "$out" "the group is clean"
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: awaiting group review (commits bbbbbbb..ccccccc)' \
       'Task 2: complete (commits bbbbbbb..ccccccc, review clean)'
run "$REPO" "$PLAN_REL"
has "held: a held task that completed is not held" "$out" "**Next:** Resume at Task 3 (Third thing)."
lacks "held: and is not named as held" "$out" "held for group review"

# --- a ledger ending on an assigned line warns, and still prints the block ---
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: implementer impl-sonnet-low (assigned; base bbbbbbb; executor codex gpt-6.2-sol/low, thread pending)'
run "$REPO" "$PLAN_REL"
check "thread pending: exits 0" "$status" "0"
has "thread pending: still prints the block" "$out" "**Next:** Resume at Task 2 (Second thing)."
has "thread pending: warns on stderr" "$(cat "$TMP/stderr")" "Task 2 is assigned with its thread pending"
has "thread pending: names handoff step 0" "$(cat "$TMP/stderr")" "dagents:handoff step 0"
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: implementer dagents:impl-sonnet-low (assigned; base bbbbbbb)'
run "$REPO" "$PLAN_REL"
has "agent assigned: warns on stderr" "$(cat "$TMP/stderr")" "the ledger ends on an assigned line for Task 2"
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: implementer inline (assigned; base bbbbbbb)'
run "$REPO" "$PLAN_REL"
lacks "inline assigned: no warning, the controller is the implementer" "$(cat "$TMP/stderr")" "warning"

# --- a waves ledger: the lines that close a wave are not task lines ---
ledger 'Wave 1: started (base aaaaaaa; Tasks 1-2; at most 2 at once)' \
       'Task 1: complete (commits a..b, review clean; merged bbbbbbb)' \
       'Task 2: complete (commits a..c, review clean; merged ccccccc)' \
       'Wave 1: merged (head ccccccc; check at wave 3)'
run "$REPO" "$PLAN_REL"
check "wave merged: exits 0" "$status" "0"
has "wave merged: counts the complete tasks" "$out" "2 of 3 tasks complete"
has "wave merged: resumes at the next wave's task" "$out" "**Next:** Resume at Task 3 (Third thing)."
lacks "wave merged: no warning" "$(cat "$TMP/stderr")" "warning"
ledger 'Task 1: complete (commits a..b, review clean)' \
       'Task 2: complete (commits b..c, review clean)' \
       'Wave 2: fix round 1/2 (1 addressed, 0 open — x; commits c..d; fresh (wave))' \
       'Wave 2: integrated (head ddddddd; bash full.sh → pass; baseline failures only)'
run "$REPO" "$PLAN_REL"
has "wave integrated on a red baseline: counts the complete tasks" "$out" "2 of 3 tasks complete"
lacks "wave integrated on a red baseline: no warning" "$(cat "$TMP/stderr")" "warning"

# --- ledger for another plan is ignored ---
mkdir -p "$LEDGER_DIR"
printf '# SDD ledger — plan: docs/plans/other.md\nTask 1: complete (x)\n' > "$LEDGER_DIR/progress.md"
run "$REPO" "$PLAN_REL"
has "foreign ledger: treated as not started" "$out" "**Next:** Start at Task 1 (First thing)."
has "foreign ledger: says why" "$out" "belongs to another plan"

# --- all tasks complete, final review not yet run ---
ledger 'Task 1: complete (x)' 'Task 2: complete (x)' 'Group 2-3: review round 1/3' 'Task 3: complete (x)'
run "$REPO" "$PLAN_REL"
has "tasks done: status" "$out" "**Status:** Plan \`$PLAN_REL\`: all 3 tasks complete."
has "tasks done: next is final review then finishing" "$out" "**Next:** Run the final whole-branch review, then dagents:finishing-a-development-branch."

# --- --complete with a next sub-project ---
printf '# Handoff\n\n## Goal\nOld goal.\n\n## Next session\nOld.\n' > "$HANDOFF"
rm -rf "$LEDGER_DIR"
run "$REPO" --complete "$PLAN_REL"
check "complete/next: exits 0" "$status" "0"
has "complete/next: status" "$out" "**Status:** Plan \`$PLAN_REL\` is complete; sub-project 2 of 5 is done."
has "complete/next: next sub-project" "$out" "**Next:** Sub-project 3 (Session budget): write its spec in a fresh session."
has "complete/next: planning launch command" "$out" "claude --model opus --effort high"
has "complete/next: brainstorming prompt" "$out" "Start sub-project 3 (Session budget) of the program in \`docs/specs/program.md\`: use dagents:brainstorming to write its spec."
hand=$(cat "$HANDOFF")
lacks "complete/next: handoff replaced wholesale" "$hand" "Old goal."
has "complete/next: handoff carries next sub-project" "$hand" "Sub-project 3 (Session budget)"

# --- --complete on the last sub-project ---
write_plan "$PLAN" "$EXEC_SUB" '**Program:** `docs/specs/program.md` — sub-project 5 of 5 — last'
run "$REPO" --complete "$PLAN_REL"
has "complete/last: program done" "$out" "**Next:** Nothing — every sub-project of \`docs/specs/program.md\` is done."
lacks "complete/last: no launch block" "$out" "Launch in"

# --- --complete with no Program line ---
write_plan "$PLAN" "$EXEC_SUB" ""
run "$REPO" --complete "$PLAN_REL"
has "complete/none: no follow-on" "$out" "**Next:** Nothing — the plan records no follow-on work."
lacks "complete/none: no launch block" "$out" "Launch in"

# --- --complete with a Program line naming no next step ---
write_plan "$PLAN" "$EXEC_SUB" '**Program:** `docs/specs/program.md` — sub-project 2 of 5'
run "$REPO" --complete "$PLAN_REL"
has "complete/unreadable: points at the program spec" "$out" "**Next:** Read \`docs/specs/program.md\` for the sub-project after 2 — the plan's Program line names no next step."

# --- Execution line variants ---
write_plan "$PLAN" '**Execution:** inline -- claude --model sonnet --effort medium -- all tasks score <= 3' ""
run "$REPO" "$PLAN_REL"
has "inline: prompt names executing-plans" "$out" "with dagents:executing-plans."
has "inline: command without backticks" "$out" "claude --model sonnet --effort medium"
write_plan "$PLAN" '**Execution:** subagent — codex gpt-6.2-sol / high — Codex host' ""
run "$REPO" "$PLAN_REL"
has "codex pair: the launch command names the Codex client" "$out" "codex -m gpt-6.2-sol -c model_reasoning_effort=high"
lacks "codex pair: no claude command" "$out" "claude --model"
write_plan "$PLAN" '**Execution:** subagent — `claude --model opus;touch${IFS}x --effort high` — all tasks' ""
run "$REPO" "$PLAN_REL"
lacks "an Execution line whose model is shell text: no launch command" "$out" "claude --model opus;"
write_plan "$PLAN" '**Execution:** subagent — `claude --model claude-opus-5-5[1m] --effort xhigh` — all tasks' ""
run "$REPO" "$PLAN_REL"
has "an Execution line with a model id: its launch command" "$out" "claude --model claude-opus-5-5[1m] --effort xhigh"
write_plan "$PLAN" '**Execution:** subagent — whatever the owner pinned' ""
run "$REPO" "$PLAN_REL"
has "an Execution line naming no pair: points at the Execution line" "$out" "Launch from \`$ROOT\`: see the **Execution:** line in \`$PLAN_REL\`."
write_plan "$PLAN" '' ""
run "$REPO" "$PLAN_REL"
has "no Execution line: prompt names the default, subagent-driven-development" "$out" "with dagents:subagent-driven-development."

# --- CRLF plan ---
write_plan "$PLAN" "$EXEC_SUB" "$PROG_NEXT"
sed 's/$/\r/' "$PLAN" > "$PLAN.tmp" && mv "$PLAN.tmp" "$PLAN"
run "$REPO" "$PLAN_REL"
has "crlf: tasks still counted" "$out" "0 of 3 tasks complete"
lacks "crlf: no carriage return in output" "$out" $'\r'

# --- worktree: ledger in the worktree, handoff in the worktree ---
write_plan "$PLAN" "$EXEC_SUB" "$PROG_NEXT"
WT="$TMP/wt"
git -C "$REPO" worktree add -q -b feat "$WT"
WT_ROOT="$(git -C "$WT" rev-parse --show-toplevel)"
mkdir -p "$WT/.dagents/sdd/2026-01-01-demo"
printf '# SDD ledger — plan: %s\nTask 1: complete (x)\n' "$PLAN_REL" > "$WT/.dagents/sdd/2026-01-01-demo/progress.md"
rm -f "$HANDOFF"
run "$WT" "$PLAN_REL"
has "worktree: reads the worktree ledger" "$out" "1 of 3 tasks complete"
has "worktree: launch dir is the worktree" "$out" "Launch in \`$WT_ROOT\`:"
check "worktree: handoff written in the worktree" "$([ -f "$WT_ROOT/.dagents/handoff/2026-01-01-demo.md" ] && echo yes || echo no)" "yes"
check "worktree: no handoff in the primary" "$([ -f "$HANDOFF" ] && echo yes || echo no)" "no"
rm -f "$WT_ROOT/.dagents/handoff/2026-01-01-demo.md"
mkdir -p "$WT/.dagents/sdd" "$REPO/.dagents/sdd"
printf '{"action":"pr"}\n' > "$WT/.dagents/sdd/finish.json"
printf '{"action":"pr"}\n' > "$REPO/.dagents/sdd/finish.json"
CLAUDE_CODE_SESSION_ID=$S0 run "$WT" --adhoc --phase build --next "Ship the fix"
check "worktree: adhoc clears the no-plan record finish-choice wrote there" "$([ -e "$WT/.dagents/sdd/finish.json" ] && echo kept || echo gone)" "gone"
check "worktree: adhoc clears the primary's no-plan record too" "$([ -e "$REPO/.dagents/sdd/finish.json" ] && echo kept || echo gone)" "gone"
# The primary finds a worktree's ledger, so the cases below start from none.
rm -rf "$WT/.dagents/sdd/2026-01-01-demo"

# --- handoff write failure still prints the block ---
rm -rf "$REPO/.dagents/handoff"
printf 'not a dir' > "$REPO/.dagents/handoff"
run "$REPO" "$PLAN_REL"
check "unwritable handoff: exits 4" "$status" "4"
has "unwritable handoff: block still printed" "$out" "**Next:** Start at Task 1 (First thing)."
has "unwritable handoff: says so on stderr" "$(cat "$TMP/stderr")" "could not write"
has "unwritable handoff: says so on stdout" "$out" "next-step: could not write"
rm -f "$REPO/.dagents/handoff"
# A write that fails keeps the notes file: it is deleted only after a write.
printf 'not a dir' > "$REPO/.dagents/handoff"
printf 'session notes\n' > "$TMP/notes-4.md"
run "$REPO" --notes "$TMP/notes-4.md" "$PLAN_REL"
check "unwritable handoff: with --notes, exits 4" "$status" "4"
check "unwritable handoff: the notes file is kept as it was" "$(cat "$TMP/notes-4.md" 2>/dev/null)" "session notes"
rm -f "$REPO/.dagents/handoff"
target=$(cd "$REPO" && bash "$SCRIPT" --target "$PLAN_REL")
mkdir -p "$target"
run "$REPO" --notes "$TMP/notes-4.md" "$PLAN_REL"
check "handoff path is a directory: with --notes, exits 4" "$status" "4"
check "handoff path is a directory: the notes file is kept as it was" "$(cat "$TMP/notes-4.md" 2>/dev/null)" "session notes"
rmdir "$target"
# Notes that are the handoff itself are refused: the write would delete them.
run "$REPO" "$PLAN_REL"
before=$(cat "$target")
run "$REPO" --notes "$target" "$PLAN_REL"
check "notes naming the handoff: exits 2" "$status" "2"
has "notes naming the handoff: says why" "$(cat "$TMP/stderr")" "--notes names the handoff itself"
check "notes naming the handoff: the handoff is left as it was" "$(cat "$target" 2>/dev/null)" "$before"
rm -f "$target" "$TMP/notes-4.md"

# --- final review clean: finishing is next ---
ledger 'Task 1: complete (x)' 'Task 2: complete (x)' 'Task 3: complete (x)' "Final review: clean (commits a1b2c3d..$(git -C "$REPO" rev-parse --short HEAD))"
run "$REPO" "$PLAN_REL"
has "final review clean: status" "$out" "**Status:** Plan \`$PLAN_REL\`: all 3 tasks complete; the final review is clean."
has "final review clean: next is finishing" "$out" "**Next:** Run dagents:finishing-a-development-branch."
has "final review clean: prompt routes through resume-execution" "$out" "Resume \`$PLAN_REL\` with dagents:resume-execution. Run dagents:finishing-a-development-branch."
rm -rf "$LEDGER_DIR"

# --- draft mode: a design phase hands off ---
mkdir -p "$REPO/docs/specs" "$REPO/.dagents/handoff"
printf '# Draft\n' > "$REPO/docs/specs/draft.md"
printf '# Handoff\n\n## State\nKeep me.\n\n## Next session\nOld block.\n' > "$DRAFT_H"
run "$REPO" --draft docs/specs/draft.md --next "Write the implementation plan with dagents:writing-plans"
check "draft: exits 0" "$status" "0"
has "draft: status names the authority" "$out" "**Status:** Design in progress: \`docs/specs/draft.md\` is the authority."
has "draft: next action gains a full stop" "$out" "**Next:** Write the implementation plan with dagents:writing-plans."
has "draft: planning launch command" "$out" "claude --model opus --effort high"
has "draft: prompt" "$out" "Continue from \`docs/specs/draft.md\` (the authority): Write the implementation plan with dagents:writing-plans. Read \`$DRAFT_H\` first."
hand=$(cat "$DRAFT_H")
has "draft: handoff keeps the notes" "$hand" "Keep me."
lacks "draft: handoff drops the stale block" "$hand" "Old block."
run "$REPO" --draft docs/specs/draft.md
check "draft without --next: exits 2" "$status" "2"
run "$REPO" --draft docs/specs/missing.md --next "x"
check "draft of a missing file: exits 2" "$status" "2"

# --- adhoc mode: unplanned work hands off, its handoff is the authority ---
printf '# Handoff\n\n## State\nItem C unscoped.\n\n## Next session\nOld block.\n' > "$AD_H"
CLAUDE_CODE_SESSION_ID=$S0 run "$REPO" --adhoc --phase design --next "Scope item C with dagents:brainstorming"
check "adhoc design: exits 0" "$status" "0"
has "adhoc: status names the authority" "$out" "**Status:** Unplanned work: the notes in \`$AD_H\` are the authority."
has "adhoc: next action gains a full stop" "$out" "**Next:** Scope item C with dagents:brainstorming."
has "adhoc design: opus launch command" "$out" "claude --model opus --effort high"
has "adhoc: prompt" "$out" "Continue the unplanned work recorded in \`$AD_H\`: Scope item C with dagents:brainstorming."
hand=$(cat "$AD_H")
has "adhoc: handoff keeps the notes" "$hand" "Item C unscoped."
lacks "adhoc: handoff drops the stale block" "$hand" "Old block."
check "adhoc: the state directory ignores itself" "$(git -C "$REPO" status --porcelain --untracked-files=all -- .dagents)" ""
CLAUDE_CODE_SESSION_ID=$S0 run "$REPO" --adhoc --phase build --next "Commit items A and B"
check "adhoc build: exits 0" "$status" "0"
has "adhoc build: sonnet launch command" "$out" "claude --model sonnet --effort high"
lacks "adhoc build: no opus launch command" "$out" "claude --model opus"
run "$REPO" --adhoc --next "x"
check "adhoc without --phase: exits 2" "$status" "2"
run "$REPO" --adhoc --phase plan --next "x"
check "adhoc with an unknown phase: exits 2" "$status" "2"
run "$REPO" --adhoc --phase design
check "adhoc without --next: exits 2" "$status" "2"
run "$REPO" --adhoc --phase design --next "x" docs/plans/2026-01-01-demo.md
check "adhoc with a plan argument: exits 2" "$status" "2"

# --- usage errors ---
run "$REPO"
check "no args: exits 2" "$status" "2"
run "$REPO" docs/plans/missing.md
check "missing plan: exits 2" "$status" "2"
printf '# Empty plan\n\nNo tasks here.\n' > "$REPO/docs/plans/empty.md"
run "$REPO" docs/plans/empty.md
check "no tasks: exits 3" "$status" "3"

git -C "$REPO" worktree remove --force "$WT" >/dev/null 2>&1

# --- failures are visible on stdout ---
# Every non-zero exit prints on stdout too: a session that surfaces only
# stdout would otherwise see nothing at all from the script whose job is
# saying what happens next. Always go through run(): it cds into the fixture
# repo, so the script cannot resolve the real checkout and overwrite its
# handoff file.
run "$REPO" docs/plans/no-such-plan.md
check "missing plan: exits 2" "$status" "2"
has "missing plan: says so on stdout" "$out" "next-step: no such file"

printf '# Empty plan\n\n**Goal:** nothing\n' > "$REPO/docs/plans/2026-01-01-empty.md"
run "$REPO" docs/plans/2026-01-01-empty.md
check "no tasks: exits 3 (stdout form)" "$status" "3"
has "no tasks: says so on stdout" "$out" "next-step: no tasks in"

run "$REPO"
check "no arguments: exits 2" "$status" "2"
has "no arguments: prints usage on stdout" "$out" "next-step: usage:"

# --- a plan that escalated out of inline mode ---
# The ledger, not the Execution line, says which mode a run is in after a
# switch. The launch command has to follow it, or the resumed session starts at
# inline mode's model and effort.
INL="$REPO/docs/plans/2026-01-01-inline.md"
cat > "$INL" <<'PLAN'
# Inline plan

**Goal:** demo

**Spec:** docs/spec.md

**Execution:** inline — `claude --model sonnet --effort low` — every task scores 2

## Task index

1. First
2. Second

### Task 1: First

### Task 2: Second
PLAN
INL_LEDGER="$REPO/.dagents/sdd/2026-01-01-inline"
mkdir -p "$INL_LEDGER"
{
  echo "# SDD ledger — plan: docs/plans/2026-01-01-inline.md"
  echo "Task 1: implementer inline (assigned; base aaaaaaa)"
  echo "Task 1: complete (commits aaaaaaa..bbbbbbb, unreviewed) — done: x; verified: y → ok; remaining: none; discovered: none; assumptions: none"
  echo "Task 2: implementer inline (assigned; base bbbbbbb)"
  echo "Task 2: fix round 3/3 (build still red; commits bbbbbbb..ccccccc; still failing)"
  echo "Task 2: escalated inline -> subagent — still failing after fix round 3/3  "
} > "$INL_LEDGER/progress.md"

run "$REPO" docs/plans/2026-01-01-inline.md
has "escalated: launches the subagent pair" "$out" "claude --model sonnet --effort high"
lacks "escalated: drops the inline pair" "$out" "--effort low"
has "escalated: says the plan escalated" "$out" "This plan escalated to subagent mode at Task 2."

# A later inline assignment means the plan came back; the Execution line rules
# again.
echo "Task 2: implementer inline (assigned; base ccccccc)" >> "$INL_LEDGER/progress.md"
run "$REPO" docs/plans/2026-01-01-inline.md
has "returned to inline: launches the inline pair" "$out" "claude --model sonnet --effort low"
lacks "returned to inline: drops the escalation sentence" "$out" "This plan escalated to subagent mode"

# --- a mixed ledger: a delegated task mid-loop in an inline plan ---
# Mixed mode writes subagent grammar for a delegated task. An agent-named
# assignment is not a switch, and the plan stays in inline mode.
{
  echo "# SDD ledger — plan: docs/plans/2026-01-01-inline.md"
  echo "Task 1: implementer inline (assigned; base aaaaaaa)"
  echo "Task 1: complete (commits aaaaaaa..bbbbbbb, unreviewed) — done: x; verified: y → ok; remaining: none; discovered: none; assumptions: none"
  echo "Task 2: implementer dagents:impl-opus-medium (assigned; base bbbbbbb)"
  echo "Task 2: fix round 2/5 (1 addressed, 1 open — x; commits bbbbbbb..ccccccc; progress 9 -> 12; resumed)"
} > "$INL_LEDGER/progress.md"
run "$REPO" docs/plans/2026-01-01-inline.md
has "mixed ledger: keeps the inline pair" "$out" "claude --model sonnet --effort low"
lacks "mixed ledger: no mode switch" "$out" "This plan escalated to subagent mode"
has "mixed ledger: resumes the delegated task" "$out" "Resume at Task 2 (Second)."

# --- a ledger that merely quotes the escalation marker must not escalate ---
# The marker is its own ledger line, not a substring match anywhere in the
# ledger; a deferred-minor sentence describing the grammar is not an
# escalation.
QUOTE="$REPO/docs/plans/2026-01-01-quote.md"
cat > "$QUOTE" <<'PLAN'
# Quote plan

**Goal:** demo

**Spec:** docs/spec.md

**Execution:** inline — `claude --model sonnet --effort low` — every task scores 2

## Task index

1. First

### Task 1: First
PLAN
QUOTE_LEDGER="$REPO/.dagents/sdd/2026-01-01-quote"
mkdir -p "$QUOTE_LEDGER"
{
  echo "# SDD ledger — plan: docs/plans/2026-01-01-quote.md"
  echo "Task 1: implementer inline (assigned; base aaaaaaa)"
  echo "Task 1: minor (deferred): the Recovery row calls this a line \`Task N: escalated inline -> subagent\`, harmless"
} > "$QUOTE_LEDGER/progress.md"

run "$REPO" docs/plans/2026-01-01-quote.md
lacks "quoted clause: does not launch the subagent pair" "$out" "--effort high"
lacks "quoted clause: does not say the plan escalated" "$out" "This plan escalated to subagent mode"

# --- the ledger identity may carry an absolute or Windows-form path ---
ABS_LEDGER="$REPO/.dagents/sdd/2026-01-01-quote"
abs_plan="$(cd "$REPO" && pwd)/docs/plans/2026-01-01-quote.md"
{
  echo "# SDD ledger — plan: $abs_plan"
  echo "Task 1: implementer inline (assigned; base aaaaaaa)"
  echo "Task 1: complete (commits aaaaaaa..bbbbbbb, unreviewed) — done: x; verified: y → ok; remaining: none; discovered: none; assumptions: none"
} > "$ABS_LEDGER/progress.md"
run "$REPO" docs/plans/2026-01-01-quote.md
has "absolute identity path: ledger recognised" "$out" "all 1 tasks complete"
lacks "absolute identity path: not treated as another plan's" "$out" "belongs to another plan"

# --- a Program next-title ending in "last" is not the final sub-project ---
LASTP="$REPO/docs/plans/2026-01-01-lastword.md"
cat > "$LASTP" <<'PLAN'
# Last-word plan

**Goal:** demo

**Spec:** docs/spec.md

**Execution:** subagent — `claude --model sonnet --effort high` — x

**Program:** `docs/spec.md` — sub-project 1 of 3 — next: Cleanup at last

## Task index

1. First

### Task 1: First
PLAN
run "$REPO" --complete docs/plans/2026-01-01-lastword.md
has "next title ending in last: names the next sub-project" "$out" "Sub-project 2 (Cleanup at last)"
lacks "next title ending in last: not read as the final one" "$out" "every sub-project of"

# --- outside a repository the documented exit is 2 ---
out=$(cd "$TMP" && bash "$SCRIPT" "$(cd "$REPO" && pwd)/docs/plans/2026-01-01-quote.md" 2>/dev/null); status=$?
check "outside a repository: exits 2" "$status" "2"

# --- a BLOCKED task is terminal: no launch, a human decides ---
# The skills say never re-dispatch a BLOCKED task; a resume guide that said
# "Start at Task 2" would do exactly that.
BLK="$REPO/docs/plans/2026-01-01-blocked.md"
cat > "$BLK" <<'PLAN'
# Blocked plan

**Goal:** demo

**Spec:** docs/spec.md

**Execution:** subagent — `claude --model sonnet --effort high` — Task 2 scores 4

## Task index

1. First
2. Second
3. Third

### Task 1: First

### Task 2: Second

### Task 3: Third
PLAN
BLK_LEDGER="$REPO/.dagents/sdd/2026-01-01-blocked"
BLK_H="$REPO/.dagents/handoff/2026-01-01-blocked.md"
mkdir -p "$BLK_LEDGER"
{
  echo "# SDD ledger — plan: docs/plans/2026-01-01-blocked.md"
  echo "Task 1: implementer impl-sonnet-low (assigned; base aaaaaaa)"
  echo "Task 1: complete (commits aaaaaaa..bbbbbbb, review clean) — done: x; verified: y → ok; remaining: none; discovered: none; assumptions: none"
  echo "Task 2: implementer impl-sonnet-high (assigned; base bbbbbbb)"
  echo "Task 2: BLOCKED — ruling seat — whether the export keeps the legacy field"
} > "$BLK_LEDGER/progress.md"

run "$REPO" docs/plans/2026-01-01-blocked.md
check "blocked: exits 0" "$status" "0"
has "blocked: status names the task" "$out" "1 of 3 tasks complete; Task 2 is BLOCKED"
has "blocked: next carries the decision" "$out" "Your human partner decides: whether the export keeps the legacy field."
lacks "blocked: no start or resume instruction" "$out" "Resume at Task"
lacks "blocked: no launch command" "$out" "Launch in"
has "blocked: the handoff carries the block" "$(cat "$BLK_H")" "Task 2 is BLOCKED"
printf '%s\n' "Task 2: BLOCKED — ruling seat — pick the store - sqlite or files" >> "$BLK_LEDGER/progress.md"
run "$REPO" docs/plans/2026-01-01-blocked.md
has "blocked: a decision with a dash of its own is carried whole" "$out" "Your human partner decides: pick the store - sqlite or files."

# Writers share no temporary path: one another writer left behind, or holds,
# does not stop this one, and two at once leave one well-formed block.
mkdir -p "$BLK_H.tmp"
run "$REPO" docs/plans/2026-01-01-blocked.md
check "handoff: another writer's temporary path does not block the write" "$status" "0"
rmdir "$BLK_H.tmp"
(cd "$REPO" && bash "$SCRIPT" docs/plans/2026-01-01-blocked.md >/dev/null 2>&1) &
(cd "$REPO" && bash "$SCRIPT" docs/plans/2026-01-01-blocked.md >/dev/null 2>&1) &
wait
check "handoff: concurrent writers leave one Next session block" "$(grep -c '^## Next session' "$BLK_H")" "1"
check "handoff: no temporary file is left beside it" "$(ls -A "$REPO/.dagents/handoff" | grep -cvE '\.md$|^claims$')" "0"
# A note another writer adds to the handoff while next-step holds its copy must
# survive: next-step pauses at ns-handoff-locked with the merged copy read and
# not yet written, and the other writer appends under the same lock meanwhile.
GATE="$TMP/ns-gate"; rm -rf "$GATE"; mkdir -p "$GATE"
(cd "$REPO" && DAGENTS_PAUSE_AT=ns-handoff-locked DAGENTS_PAUSE_DIR="$GATE" bash "$SCRIPT" docs/plans/2026-01-01-blocked.md >/dev/null 2>&1) &
for _ in $(seq 100); do [ -e "$GATE/ns-handoff-locked.reached" ] && break; sleep 0.1; done
( . "$HERE/../../plugins/dagents/scripts/lib/lock.sh"
  dr_locked "$(dr_lock_base "$BLK_H")" bash -c 'printf "\n## Notes\nkept by the other writer\n" >> "$1"' _ "$BLK_H" ) &
sleep 1
: > "$GATE/ns-handoff-locked.go"
wait
check "handoff: a note added during the write is kept" "$(grep -c 'kept by the other writer' "$BLK_H")" "1"
check "handoff: and one Next session block remains" "$(grep -c '^## Next session' "$BLK_H")" "1"

# --- Codex host: the launch command names the Codex client, not Claude ---
# The session knows its host (native-codex.md identifies it from callable tool
# schemas, never from an executable), so the adhoc and draft paths take it as a
# flag. A plan carries `Host: codex` in its header instead.
CODEX_DESIGN='codex -m gpt-6.2-sol -c model_reasoning_effort=high'
CODEX_BUILD='codex -m gpt-6.2-sol -c model_reasoning_effort=high'

run "$REPO" --adhoc --key adhoc-c0dec0de --phase design --host codex --next "Scope item C with dagents:brainstorming"
check "adhoc design on codex: exits 0" "$status" "0"
has "adhoc design on codex: sol launch command" "$out" "$CODEX_DESIGN"
lacks "adhoc design on codex: no astra launch command" "$out" "gpt-6.2-astra"
lacks "adhoc design on codex: no claude launch command" "$out" "claude --model"
run "$REPO" --adhoc --key adhoc-c0dec0de --phase build --host codex --next "Commit items A and B"
check "adhoc build on codex: exits 0" "$status" "0"
has "adhoc build on codex: sol launch command" "$out" "$CODEX_BUILD"
run "$REPO" --draft docs/specs/draft.md --host codex --next "Write the implementation plan with dagents:writing-plans"
check "draft on codex: exits 0" "$status" "0"
has "draft on codex: sol launch command" "$out" "$CODEX_DESIGN"
run "$REPO" --adhoc --key adhoc-c0dec0de --phase build --host claude --next "Commit items A and B"
has "an explicit --host claude: keeps the claude launch command" "$out" "claude --model sonnet --effort high"
run "$REPO" --adhoc --phase build --host gemini --next "x"
check "an unknown --host: exits 2" "$status" "2"
run "$REPO" --adhoc --phase build --host --next "x"
check "--host without a value: exits 2" "$status" "2"

# A Codex plan's launch command comes from its own Execution line, exactly as a
# Claude plan's does. The header, not the flag, tells the plan path its host.
CODEX_PLAN_REL="docs/plans/2026-01-01-codex.md"
CODEX_PLAN="$REPO/$CODEX_PLAN_REL"
CODEX_LEDGER_DIR="$REPO/.dagents/sdd/2026-01-01-codex"
EXEC_CODEX='**Host:** codex

**Routing policy:** codex-v5

**Execution:** inline — `codex gpt-6.2-sol / medium` — every task totals 4 or less'
write_plan "$CODEX_PLAN" "$EXEC_CODEX" "$PROG_NEXT"
run "$REPO" "$CODEX_PLAN_REL"
check "codex plan: exits 0" "$status" "0"
has "codex plan: launch command from the Execution line" "$out" "codex -m gpt-6.2-sol -c model_reasoning_effort=medium"
lacks "codex plan: no fallback to reading the Execution line" "$out" "see the **Execution:** line"

run "$REPO" --complete "$CODEX_PLAN_REL"
check "codex plan complete: exits 0" "$status" "0"
has "codex plan complete: the next sub-project launches the design tier" "$out" "$CODEX_DESIGN"
lacks "codex plan complete: no claude launch command" "$out" "claude --model"

mkdir -p "$CODEX_LEDGER_DIR"
{ printf '# SDD ledger — plan: %s
' "$CODEX_PLAN_REL"
  printf 'Task 1: complete (commits a..b, review clean)
'
  printf 'Task 2: escalated inline -> subagent — fix round 3/3
'; } > "$CODEX_LEDGER_DIR/progress.md"
run "$REPO" "$CODEX_PLAN_REL"
check "codex plan escalated: exits 0" "$status" "0"
has "codex plan escalated: launches the build tier" "$out" "$CODEX_BUILD"
lacks "codex plan escalated: no claude launch command" "$out" "claude --model"


# --- the same directory under a second POSIX spelling ---
# Under Git Bash /tmp and /c/Users/…/Temp can name one directory, so stripping
# pwd output off the plan path degrades the status line to an absolute path
# wherever the two spellings differ. Git resolves the relative path instead.
ALIAS_PLAN_REL="docs/plans/2026-01-01-alias.md"
case $ROOT in
  [A-Za-z]:/*)
    ALT="/$(printf '%s' "${ROOT%%:*}" | tr '[:upper:]' '[:lower:]')${ROOT#?:}"
    if [ -d "$ALT" ] && [ "$ALT" != "$(cd "$REPO" && pwd)" ]; then
      write_plan "$REPO/$ALIAS_PLAN_REL" "$EXEC_SUB" ""
      run "$ALT" "$ALIAS_PLAN_REL"
      check "mount alias: exits 0" "$status" "0"
      has "mount alias: the plan path stays relative" "$out" "Plan \`$ALIAS_PLAN_REL\`"
    fi
    ;;
esac
fi

if want registers; then
# --- item registers outrank the Program line ---
# The frozen `next:` is copied when the plan is written, so a sub-project split
# decided later never reaches it. A register with an open row must stop the
# "every sub-project is done" answer.
RREPO="$TMP/registers"
git init -q -b main "$RREPO"
mkdir -p "$RREPO/docs/dagents/plans" "$RREPO/docs/dagents/specs" "$RREPO/docs/dagents/registers"
printf '.dagents/\n' > "$RREPO/.gitignore"
: > "$RREPO/docs/dagents/specs/prog-design.md"
cat > "$RREPO/docs/dagents/plans/c1.md" <<'PLAN'
# C1

**Goal:** One
**Spec:** docs/superpowers/specs/prog-design.md
**Execution:** inline — `claude --model sonnet --effort high` — small
**Program:** `docs/superpowers/specs/prog-design.md` — sub-project 3 of 4 — last

### Task 1: One
PLAN
git -C "$RREPO" add -A && git -C "$RREPO" commit -qm init

cat > "$RREPO/docs/dagents/registers/prog.md" <<'REG'
# Programme — item register

**Source:** owner list 2026-09-18
**Covers:** docs/superpowers/specs/prog-design.md

| # | Item | Assigned | Acceptance | State | Note |
|---|---|---|---|---|---|
| 1 | Status bar | - | - | done | - |
| 4 | Settings tabs | C2 Settings | Radius follows the axis | planned | - |
| 6 | Editor preview | C2 Settings | - | planned | - |
| 16 | Stale note | C2 Settings | - | planned | - |
| 17 | Unused UI font | C2 Settings | - | planned | - |
REG

OUT=$(cd "$RREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/c1.md 2>&1)
has "next-step: a register with open rows refuses 'Nothing'" "$OUT" "Register rows still open (4) in \`docs/dagents/registers/prog.md\`"
has "next-step: names the first rows" "$OUT" "#4 Settings tabs"
has "next-step: caps the list at three" "$OUT" "+1 more"
has "next-step: routes to the assignment" "$OUT" "\`C2 Settings\`: write its spec in a fresh session."
lacks "next-step: must not claim the program is done" "$OUT" "Nothing — every sub-project"

# An unassigned row routes to brainstorming instead.
bash "$HERE/../../plugins/dagents/scripts/register" set "$RREPO/docs/dagents/registers/prog.md" 4 open --assigned -
bash "$HERE/../../plugins/dagents/scripts/register" set "$RREPO/docs/dagents/registers/prog.md" 6 done
bash "$HERE/../../plugins/dagents/scripts/register" set "$RREPO/docs/dagents/registers/prog.md" 16 done
bash "$HERE/../../plugins/dagents/scripts/register" set "$RREPO/docs/dagents/registers/prog.md" 17 done
OUT=$(cd "$RREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/c1.md 2>&1)
has "next-step: an unassigned row routes to brainstorming" "$OUT" "Rule on the open rows with dagents:brainstorming."
has "next-step: one row still reports" "$OUT" "Register rows still open (1) in"

# Every row resolved: the Program line answers again, exactly as before.
bash "$HERE/../../plugins/dagents/scripts/register" set "$RREPO/docs/dagents/registers/prog.md" 4 done
OUT=$(cd "$RREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/c1.md 2>&1)
has "next-step: a fully resolved register restores the old answer" "$OUT" "Nothing — every sub-project"

# No register at all: unchanged behaviour, which is what keeps every existing
# plan in this repository working.
rm "$RREPO/docs/dagents/registers/prog.md"
OUT=$(cd "$RREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/c1.md 2>&1)
has "next-step: no register means no change" "$OUT" "Nothing — every sub-project"

# --- register routing: the Assigned cell decides the next step ---
# A row still assigned to the plan that just finished, or to one completed.md
# records, must not route back to it; an assigned plan is executed, not
# re-specified; verify rows and other repositories' rows are not work here.
GREPO="$TMP/routing"
git init -q -b main "$GREPO"
mkdir -p "$GREPO/docs/dagents/plans" "$GREPO/docs/dagents/specs" "$GREPO/docs/dagents/registers"
printf '.dagents/\n' > "$GREPO/.gitignore"
: > "$GREPO/docs/dagents/specs/lane-design.md"
: > "$GREPO/docs/dagents/specs/rev-design.md"
for p in inc1 inc2 inc3; do
  effort=high
  [ "$p" = inc3 ] && effort=medium
  cat > "$GREPO/docs/dagents/plans/$p.md" <<PLAN
# $p

**Goal:** $p
**Spec:** docs/superpowers/specs/lane-design.md
**Execution:** inline — \`claude --model sonnet --effort $effort\` — small

### Task 1: One
PLAN
done
printf '# Completed plans\n\n- 2026-01-01 `docs/superpowers/plans/inc1.md` — merged into `main` at abc1234\n' \
  > "$GREPO/docs/dagents/plans/completed.md"
cat > "$GREPO/docs/dagents/registers/lane.md" <<'REG'
# Lane — item register

**Source:** owner list 2026-01-01
**Covers:** docs/superpowers/specs/lane-design.md

| # | Item | Assigned | Acceptance | State | Note |
|---|---|---|---|---|---|
| 1 | Search and UI | docs/superpowers/plans/inc2.md | - | doing | - |
| 2 | Verbatim bodies | docs/superpowers/plans/inc1.md | - | verify | awaiting deploy |
| 3 | Sync client | other-repo: docs/superpowers/plans/sync.md | - | planned | - |
| 4 | Loose end | - | - | open | - |
| 5 | Revisions | docs/superpowers/plans/inc3.md | - | planned | - |
| 6 | Leftover | docs/superpowers/plans/inc1.md | - | open | - |
REG
git -C "$GREPO" add -A && git -C "$GREPO" commit -qm init
GREG="$GREPO/docs/dagents/registers/lane.md"

OUT=$(cd "$GREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/inc2.md 2>&1)
has "routing: still reports every unresolved row" "$OUT" "Register rows still open (6)"
has "routing: an assigned plan is executed" "$OUT" "Continue \`docs/superpowers/plans/inc3.md\` with dagents:executing-plans."
has "routing: launches the assigned plan's Execution pair" "$OUT" "claude --model sonnet --effort medium"
lacks "routing: never asks for a spec of a plan" "$OUT" "write its spec"
has "routing: names rows left on finished plans" "$OUT" "Still assigned to a finished plan: #1, #6"

# Either docs prefix names the same plan (spec §7.1): a completed.md entry and
# an Assigned cell spelled docs/dagents/ match the docs/superpowers/ plan.
printf '# Completed plans\n\n- 2026-01-01 `docs/dagents/plans/inc1.md` — merged into `main` at abc1234\n' \
  > "$GREPO/docs/dagents/plans/completed.md"
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 1 doing --assigned docs/dagents/plans/inc2.md >/dev/null
OUT=$(cd "$GREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/inc2.md 2>&1)
has "routing: either prefix names a finished plan" "$OUT" "Still assigned to a finished plan: #1, #6"
printf '# Completed plans\n\n- 2026-01-01 `docs/superpowers/plans/inc1.md` — merged into `main` at abc1234\n' \
  > "$GREPO/docs/dagents/plans/completed.md"
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 1 doing --assigned docs/superpowers/plans/inc2.md >/dev/null

# The reverse direction: Assigned cells spelled docs/forge/ match the plan
# being completed and a completed.md entry spelled docs/superpowers/.
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 1 doing --assigned docs/forge/plans/inc2.md >/dev/null
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 6 open --assigned docs/forge/plans/inc1.md >/dev/null
OUT=$(cd "$GREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/inc2.md 2>&1)
has "routing: docs/forge cells name docs/superpowers plans" "$OUT" "Still assigned to a finished plan: #1, #6"
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 1 doing --assigned docs/superpowers/plans/inc2.md >/dev/null
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 6 open --assigned docs/superpowers/plans/inc1.md >/dev/null

# An absolute Assigned cell is named from the roots: one naming the plan being
# completed and one naming a finished plan are both stale.
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 1 doing --assigned "$GREPO/docs/dagents/plans/inc2.md" >/dev/null
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 6 open --assigned "$GREPO/docs/dagents/plans/inc1.md" >/dev/null
OUT=$(cd "$GREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/inc2.md 2>&1)
has "routing: absolute Assigned cells name finished plans" "$OUT" "Still assigned to a finished plan: #1, #6"
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 1 doing --assigned docs/superpowers/plans/inc2.md >/dev/null
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 6 open --assigned docs/superpowers/plans/inc1.md >/dev/null

# From a linked worktree, an Assigned cell naming the primary checkout's copy
# of a finished plan is stale too. The worktree holds the committed register
# and completed.md (row 1 on inc2, row 6 on inc1, inc1 recorded).
GWT="$TMP/routing-wt"
git -C "$GREPO" worktree add -q -b routing-side "$GWT"
bash "$HERE/../../plugins/dagents/scripts/register" set "$GWT/docs/dagents/registers/lane.md" 6 open --assigned "$GREPO/docs/dagents/plans/inc1.md" >/dev/null
OUT=$(cd "$GWT" && bash "$SCRIPT" --complete docs/superpowers/plans/inc2.md 2>&1)
has "routing: a worktree names the primary checkout's absolute plan path" "$OUT" "Still assigned to a finished plan: #1, #6"
git -C "$GREPO" worktree remove --force "$GWT"
git -C "$GREPO" branch -q -D routing-side

# The deepest root wins, as in the JavaScript mapping: a cell naming a copy in a
# worktree nested inside the primary checkout is that worktree's plan, not a
# file of the primary named .nested-wt/docs/….
NWT="$GREPO/.nested-wt"
git -C "$GREPO" worktree add -q -b routing-nested "$NWT"
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 6 open --assigned "$NWT/docs/dagents/plans/inc1.md" >/dev/null
OUT=$(cd "$GREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/inc2.md 2>&1)
has "routing: a name in a nested worktree is named from that worktree" "$OUT" "Still assigned to a finished plan: #1, #6"
git -C "$GREPO" worktree remove --force "$NWT"
git -C "$GREPO" branch -q -D routing-nested
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 6 open --assigned docs/superpowers/plans/inc1.md >/dev/null

mkdir -p "$GREPO/.dagents/sdd/inc3"
printf '# SDD ledger — plan: docs/superpowers/plans/inc3.md\n' > "$GREPO/.dagents/sdd/inc3/progress.md"
OUT=$(cd "$GREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/inc2.md 2>&1)
has "routing: an assigned plan with a ledger resumes" "$OUT" "Resume \`docs/superpowers/plans/inc3.md\` with dagents:resume-execution."
printf '# SDD ledger — plan: docs/dagents/plans/inc3.md\nTask 1: complete (x)\n' > "$GREPO/.dagents/sdd/inc3/progress.md"
OUT=$(cd "$GREPO" && bash "$SCRIPT" docs/superpowers/plans/inc3.md 2>&1)
has "ledger check: an identity line under the other prefix is this plan's" "$OUT" "all 1 tasks complete."
rm -rf "$GREPO/.dagents/sdd/inc3"

bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 5 planned --assigned docs/superpowers/specs/rev-design.md
OUT=$(cd "$GREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/inc2.md 2>&1)
has "routing: an assigned spec gets its plan" "$OUT" "\`docs/superpowers/specs/rev-design.md\`: write its plan with dagents:writing-plans."
has "routing: planning launches the design pair" "$OUT" "claude --model opus --effort high"

printf '# P\n\n### Task A1: One\n' > "$GREPO/docs/dagents/plans/lettered.md"
bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 5 planned --assigned docs/superpowers/plans/lettered.md
OUT=$(cd "$GREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/inc2.md 2>&1)
has "routing: a plan with lettered headings is a plan, not a spec" "$OUT" "Continue \`docs/superpowers/plans/lettered.md\` with dagents:"
rm -f "$GREPO/docs/dagents/plans/lettered.md"

bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 5 done
OUT=$(cd "$GREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/inc2.md 2>&1)
has "routing: an unassigned row outranks rows on finished plans" "$OUT" "Rule on the open rows with dagents:brainstorming."

bash "$HERE/../../plugins/dagents/scripts/register" set "$GREG" 4 done
OUT=$(cd "$GREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/inc2.md 2>&1)
has "routing: nothing routable names the stale rows" "$OUT" "Still assigned to a finished plan: #1, #6"
has "routing: nothing routable names the verify rows" "$OUT" "Awaiting your check (verify): #2."
has "routing: nothing routable names other repositories' rows" "$OUT" "Assigned outside this repository: #3."
lacks "routing: nothing routable launches nothing" "$OUT" "Launch in"

# --- a roadmap outranks the Program line ---
# On a greenfield project the next epic comes from the current milestone's
# register, never from a copied `next:`; with nothing open the milestone goes
# to its audit, and only when every milestone is closed is there nothing to do.
MREPO="$TMP/roadmap"
git init -q -b main "$MREPO"
MD="$MREPO/docs/dagents"
mkdir -p "$MD/plans" "$MD/specs" "$MD/registers"
printf '.dagents/\n' > "$MREPO/.gitignore"
: > "$MD/specs/shop-design.md"
: > "$MD/specs/billing-design.md"
cat > "$MD/plans/billing.md" <<'PLAN'
# Billing

**Goal:** Billing
**Spec:** docs/superpowers/specs/billing-design.md
**Execution:** inline — `claude --model sonnet --effort high` — small
**Program:** `docs/superpowers/specs/shop-design.md` — sub-project 1 of 2 — last

### Task 1: One
PLAN
cat > "$MD/registers/m1.md" <<'REG'
# M1 — item register

**Source:** roadmap
**Covers:** docs/superpowers/specs/shop-design.md

| # | Item | Assigned | Acceptance | State | Note |
|---|---|---|---|---|---|
| 1 | Billing | docs/superpowers/specs/billing-design.md | - | verify | built; owner confirms at the milestone audit |
| 2 | Search | Search | - | open | - |
REG
cat > "$MD/roadmap.md" <<'RM'
# Shop — roadmap

**Product:** a shop
**Spec:** docs/superpowers/specs/shop-design.md

| M | Name | Exit criteria | Register | State | Note |
|---|---|---|---|---|---|
| M1 | MVP | every epic resolved | docs/superpowers/registers/m1.md | open | - |
RM
git -C "$MREPO" add -A && git -C "$MREPO" commit -qm init

OUT=$(cd "$MREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/billing.md 2>&1)
has "roadmap: the forgotten epic is the next step" "$OUT" "\`Search\`: write its spec in a fresh session."
has "roadmap: the built epic waits on the owner" "$OUT" "#1 Billing"
lacks "roadmap: the Program line's 'last' is not believed" "$OUT" "Nothing — every sub-project"

bash "$HERE/../../plugins/dagents/scripts/register" set "$MD/registers/m1.md" 2 n/a --note "owner dropped search" >/dev/null
# A verify row waits on the milestone audit, so it must lead there rather than
# stop at "awaiting your check".
OUT=$(cd "$MREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/billing.md 2>&1)
has "roadmap: only verify rows go to the audit" "$OUT" "Milestone M1 (MVP) has nothing else open: audit and close it with dagents:closing-a-milestone."
has "roadmap: the verify rows are named" "$OUT" "Awaiting your check (verify): #1."
has "roadmap: a verify-only audit gets a launch prompt" "$OUT" "Close milestone M1 (MVP)"

# A requirements register covering the milestone's spec joins the audit the
# same way: its verify rows go there, and an open row keeps the work first.
cat > "$MD/registers/billing-requirements.md" <<'REG'
# Billing requirements

**Source:** spec
**Covers:** docs/superpowers/specs/billing-design.md

| # | Item | Assigned | Acceptance | State | Note |
|---|---|---|---|---|---|
| 1 | Pay invoice | - | owner check | verify | built |
REG
OUT=$(cd "$MREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/billing.md 2>&1)
has "roadmap: verify requirements join the audit" "$OUT" 'Close milestone M1 (MVP)'
bash "$HERE/../../plugins/dagents/scripts/register" set "$MD/registers/billing-requirements.md" 1 open >/dev/null
OUT=$(cd "$MREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/billing.md 2>&1)
lacks "roadmap: open requirements prevent audit routing" "$OUT" 'Close milestone M1 (MVP)'
bash "$HERE/../../plugins/dagents/scripts/register" set "$MD/registers/billing-requirements.md" 1 verify >/dev/null
bash "$HERE/../../plugins/dagents/scripts/roadmap" close --root "$MREPO" M1 --note audit >/dev/null 2>&1
check "roadmap: verify rows still require sign-off" "$?" 1
bash "$HERE/../../plugins/dagents/scripts/register" set "$MD/registers/billing-requirements.md" 1 done --note 'audit: MET' >/dev/null
bash "$HERE/../../plugins/dagents/scripts/register" set "$MD/registers/m1.md" 1 done >/dev/null
OUT=$(cd "$MREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/billing.md 2>&1)
has "roadmap: nothing open goes to the audit" "$OUT" "Milestone M1 (MVP) has nothing open: audit and close it with dagents:closing-a-milestone."
has "roadmap: the audit gets a launch prompt" "$OUT" "Close milestone M1 (MVP)"

# A register covering the plan's spec but sitting outside the milestone is not
# below it, so the audit cannot resolve its verify rows.
: > "$MD/specs/other-design.md"
cat > "$MD/plans/other.md" <<'PLAN'
# Other

**Goal:** Other
**Spec:** docs/superpowers/specs/other-design.md
**Execution:** inline — `claude --model sonnet --effort high` — small
**Program:** `docs/superpowers/specs/other-design.md` — sub-project 1 of 1 — last

### Task 1: One
PLAN
cat > "$MD/registers/other.md" <<'REG'
# Other — item register

**Source:** spec
**Covers:** docs/superpowers/specs/other-design.md

| # | Item | Assigned | Acceptance | State | Note |
|---|---|---|---|---|---|
| 1 | Outside the milestone | - | owner check | verify | built |
REG
OUT=$(cd "$MREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/other.md 2>&1)
has "roadmap: a verify row outside the milestone waits on the owner" "$OUT" "Awaiting your check (verify): #1."
lacks "roadmap: a verify row outside the milestone is not an audit" "$OUT" "Close milestone M1 (MVP)"
lacks "roadmap: a verify row outside the milestone is not audited" "$OUT" "audit and close it"
rm "$MD/plans/other.md" "$MD/registers/other.md"

bash "$HERE/../../plugins/dagents/scripts/roadmap" close --root "$MREPO" M1 --note "audit: 1 MET" >/dev/null
OUT=$(cd "$MREPO" && bash "$SCRIPT" --complete docs/superpowers/plans/billing.md 2>&1)
has "roadmap: every milestone closed" "$OUT" "Nothing — every milestone in \`docs/dagents/roadmap.md\` is closed."
lacks "roadmap: closed launches nothing" "$OUT" "Launch in"
fi

if want plan; then
# --- a clean final review is current only for the head it names (C5) ---
done3() { ledger 'Task 1: complete (commits a..b, review clean)' 'Task 2: complete (commits b..c, review clean)' 'Task 3: complete (commits c..d, review clean)' "$@"; }
git -C "$REPO" checkout -q -b feat-c5
head7=$(git -C "$REPO" rev-parse --short HEAD)
done3 "Final review: clean (commits 0000000..$head7)"
run "$REPO" "$PLAN_REL"
has "C5: current clean line routes to finishing" "$out" "**Next:** Run dagents:finishing-a-development-branch."
mkdir -p "$REPO/docs/dagents/plans" && printf 'note\n' > "$REPO/docs/dagents/plans/completed.md"
git -C "$REPO" add docs/dagents/plans/completed.md && git -C "$REPO" commit -qm "docs: index"
run "$REPO" "$PLAN_REL"
has "C5: docs-only commits after the head keep it current" "$out" "**Next:** Run dagents:finishing-a-development-branch."
# A git call that fails is no evidence the head still covers HEAD.
REAL_GIT=$(command -v git)
for verb in 'rev-list --first-parent' 'log --format= --name-only'; do
  mkdir -p "$TMP/git-fails"
  printf '#!/usr/bin/env bash\ncase " $* " in *" %s "*) exit 128 ;; esac\nexec "%s" "$@"\n' "$verb" "$REAL_GIT" > "$TMP/git-fails/git"
  chmod +x "$TMP/git-fails/git"
  out=$(cd "$REPO" && PATH="$TMP/git-fails:$PATH" bash "$SCRIPT" "$PLAN_REL" 2>/dev/null)
  has "C5: a failed git ${verb%% *} routes to a scoped re-review, not finishing" "$out" "Re-review $head7..HEAD"
done
rm -rf "$TMP/git-fails"
printf 'x\n' > "$REPO/code.txt" && git -C "$REPO" add code.txt && git -C "$REPO" commit -qm "fix: later"
run "$REPO" "$PLAN_REL"
has "C5: a later code commit routes to a scoped re-review" "$out" "Re-review $head7..HEAD"
git -C "$REPO" reset -q --hard "$head7" && git -C "$REPO" commit -q --amend -m "rewritten"
run "$REPO" "$PLAN_REL"
has "C5: a rewritten head routes to a full final review" "$out" "Run the final whole-branch review, then dagents:finishing-a-development-branch."
head7=$(git -C "$REPO" rev-parse --short HEAD)
done3 "Final review: clean (commits 0000000..$head7)"
git -C "$REPO" checkout -q -
git -C "$REPO" merge -q --no-ff --allow-unrelated-histories -m "merge feat-c5" feat-c5
merge7=$(git -C "$REPO" rev-parse --short HEAD)
run "$REPO" "$PLAN_REL"
has "C5: a base branch that merged the head routes to finishing" "$out" "**Next:** Run dagents:finishing-a-development-branch."
printf 'note\n' > "$REPO/docs/dagents/plans/after-merge.md"
git -C "$REPO" add docs/dagents/plans/after-merge.md && git -C "$REPO" commit -qm "docs: after merge"
run "$REPO" "$PLAN_REL"
has "C5: docs-only commits after the merge keep it current" "$out" "**Next:** Run dagents:finishing-a-development-branch."
printf 'y\n' > "$REPO/base.txt" && git -C "$REPO" add base.txt && git -C "$REPO" commit -qm "fix: on base"
run "$REPO" "$PLAN_REL"
has "C5: a code commit after the merge routes to a re-review from the merge" "$out" "Re-review $merge7..HEAD"
git -C "$REPO" reset -q --hard HEAD~3 && git -C "$REPO" branch -qD feat-c5

# --- Keep as-is keeps the branch pending (C9) ---
ledger 'Task 1: complete (commits a..b, review clean)' 'Task 2: complete (commits b..c, review clean)' 'Task 3: complete (commits c..d, review clean)' 'Final review: clean (commits a..d)'
mkdir -p "$REPO/.dagents/sdd" && printf '{"action":"pr"}\n' > "$REPO/.dagents/sdd/finish.json"
run "$REPO" --kept "$PLAN_REL"
check "kept: exits 0" "$status" "0"
has "kept: names the branch" "$out" "$(git -C "$REPO" branch --show-current)"
lacks "kept: never says complete" "$out" "is complete"
has "kept: the finish choices stay open" "$out" "merge, pr or discard"
check "kept: the no-plan finish record is cleared" "$([ -e "$REPO/.dagents/sdd/finish.json" ] && echo kept || echo gone)" "gone"

fi

if want worktrees; then
# --- per-worktree handoffs (spec A2, A3, A6, A13, A14) ---
# The Keep as-is block left a ledger for this plan in the primary; plan_ledger_any
# checks the caller's checkout first, so it would make the primary T.
rm -rf "$LEDGER_DIR"
rm -rf "$HOME/.dagents" "$REPO/.dagents/handoff"
# A Program line and an open register row, so --complete and --project print a block.
write_plan "$PLAN" "$EXEC_SUB" "$PROG_NEXT"
OTHER_REL="docs/plans/2026-01-02-other.md"
write_plan "$REPO/$OTHER_REL" "$EXEC_SUB" ""
mkdir -p "$REPO/docs/dagents/registers"
printf '# Demo — item register\n\n**Source:** test\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | Open item | - | - | open | - |\n' \
  > "$REPO/docs/dagents/registers/demo.md"
git -C "$REPO" add "$PLAN_REL" "$OTHER_REL" docs/dagents/registers/demo.md && git -C "$REPO" commit -qm "two plans"
WA="$TMP/wa"; WB="$TMP/wb"
git -C "$REPO" worktree add -q -b wa "$WA"; git -C "$REPO" worktree add -q -b wb "$WB"
# WA is made for the demo plan, so its --complete T is the primary (spec §5).
(cd "$WA" && bash "$HERE/../../plugins/dagents/scripts/plan-worktree" mark --plan "$PLAN_REL" >/dev/null)
WA_ROOT=$(git -C "$WA" rev-parse --show-toplevel); WB_ROOT=$(git -C "$WB" rev-parse --show-toplevel)
WA_H="$WA_ROOT/.dagents/handoff/2026-01-01-demo.md"; WB_H="$WB_ROOT/.dagents/handoff/2026-01-02-other.md"
# The primary holds both plans' workspaces, as a plan review leaves them.
mkdir -p "$REPO/.dagents/sdd/2026-01-01-demo" "$REPO/.dagents/sdd/2026-01-02-other" \
  "$WA/.dagents/sdd/2026-01-01-demo" "$WB/.dagents/sdd/2026-01-02-other"
printf 'lint\n' > "$REPO/.dagents/sdd/2026-01-01-demo/plan-lint.txt"
printf 'lint\n' > "$REPO/.dagents/sdd/2026-01-02-other/plan-lint.txt"
printf '# SDD ledger — plan: %s\nTask 1: complete (x)\n' "$PLAN_REL" > "$WA/.dagents/sdd/2026-01-01-demo/progress.md"
printf '# SDD ledger — plan: %s\nTask 1: complete (x)\n' "$OTHER_REL" > "$WB/.dagents/sdd/2026-01-02-other/progress.md"
run "$WA" "$PLAN_REL"; run "$WB" "$OTHER_REL"
has "A2: the first worktree holds its plan's block" "$(cat "$WA_H")" "$PLAN_REL"
lacks "A2: the first worktree does not name the other plan" "$(cat "$WA_H")" "2026-01-02-other"
has "A2: the second worktree holds its plan's block" "$(cat "$WB_H")" "$OTHER_REL"
lacks "A2: the second worktree does not name the first plan" "$(cat "$WB_H")" "2026-01-01-demo"
check "A2: the primary's handoff is not written" "$([ -f "$HANDOFF" ] && echo yes || echo no)" "no"
rm -f "$WA_H"
run "$REPO" "$PLAN_REL"
has "A3: from the primary, the block launches in the ledger's worktree" "$out" "Launch in \`$WA_ROOT\`:"
check "A3: from the primary, the worktree's handoff is written" "$([ -f "$WA_H" ] && echo yes || echo no)" "yes"
check "A3: from the primary, the primary's handoff is not written" "$([ -f "$HANDOFF" ] && echo yes || echo no)" "no"
check "A13: --target from the primary names the worktree's handoff" "$(cd "$REPO" && bash "$SCRIPT" --target "$PLAN_REL")" "$WA_H"
rm -f "$WA_H"
check "A13: --target writes nothing" "$(cd "$WA" && bash "$SCRIPT" --target "$PLAN_REL" >/dev/null; [ -f "$WA_H" ] && echo yes || echo no)" "no"
check "A13: --target for adhoc work names this checkout's" "$(cd "$WB" && CLAUDE_CODE_SESSION_ID=$S0 bash "$SCRIPT" --target --adhoc --phase build --next x)" "$WB_ROOT/.dagents/handoff/adhoc-a0000000.md"
(cd "$REPO" && bash "$SCRIPT" --target --handoff "$REPO/x.md" >/dev/null 2>&1); check "A13: --target with --handoff is a usage error" "$?" "2"
(cd "$REPO" && bash "$SCRIPT" --target docs/plans/missing.md >/dev/null 2>&1); check "A13: --target of a missing plan exits 2" "$?" "2"
# A13, every mode: --target names exactly the file the same call then writes.
# Paths as git spells them (C:/… on Windows Git Bash), as --target prints them.
written() { local f; for f in "$ROOT/.dagents/handoff/"*.md "$WA_ROOT/.dagents/handoff/"*.md "$WB_ROOT/.dagents/handoff/"*.md; do [ -f "$f" ] && printf '%s ' "$f"; done; }
clear_handoffs() { rm -f "$ROOT/.dagents/handoff/"*.md "$WA_ROOT/.dagents/handoff/"*.md "$WB_ROOT/.dagents/handoff/"*.md; }
for args in "$PLAN_REL" "--complete $PLAN_REL" "--kept $PLAN_REL" "--draft $OTHER_REL --next x" "--adhoc --phase build --next x" "--project"; do
  clear_handoffs
  # shellcheck disable=SC2086
  t=$(cd "$WA" && CLAUDE_CODE_SESSION_ID=$S0 bash "$SCRIPT" --target $args 2>/dev/null)
  # shellcheck disable=SC2086
  CLAUDE_CODE_SESSION_ID=$S0 run "$WA" $args
  check "A13: --target names the file written ($args)" "$(written)" "$t "
done
clear_handoffs
# A13: background work running never stops --target (the session's transcript holds a live launch).
inflight_live s-live
(cd "$WA" && CLAUDE_CODE_SESSION_ID=s-live bash "$SCRIPT" "$PLAN_REL" >/dev/null 2>&1); check "A13: the in-flight stub makes a plain run exit 5" "$?" "5"
t=$(cd "$WA" && CLAUDE_CODE_SESSION_ID=s-live bash "$SCRIPT" --target "$PLAN_REL" 2>/dev/null); status=$?
check "A13: --target with background work running exits 0 and names the path" "$status:$t" "0:$WA_H"
rm -f "$HANDOFF" "$WA_H"
run "$WA" --complete "$PLAN_REL"
has "A6: --complete launches in the primary" "$out" "Launch in \`$ROOT\`:"
check "A6: --complete writes the primary's handoff" "$([ -f "$HANDOFF" ] && echo yes || echo no)" "yes"
rm -f "$HANDOFF" "$WA_H"
run "$WA" --kept "$PLAN_REL"
check "A6: --kept writes the handoff of the checkout it runs in" "$([ -f "$WA_H" ] && echo yes || echo no):$([ -f "$HANDOFF" ] && echo yes || echo no)" "yes:no"
rm -f "$WA_H"
# --- launch line and prompt (spec A4, A5, A15) ---
launch_of() { awk '/^Launch in /{f=1; next} f && /^```$/{ if (g) exit; g=1; next } f && g { print; exit }' <<<"$1"; }
mkdir -p "$TMP/stub"
printf '#!/bin/sh\npwd -P > "%s"\n' "$TMP/started" > "$TMP/stub/claude"; chmod +x "$TMP/stub/claude"
# A Windows Git Bash host has cygpath on PATH and gets no prefix (spec §3).
if command -v cygpath >/dev/null 2>&1; then a4_pre=""; else a4_pre="cd '$WA_ROOT' && "; fi
run "$WA" "$PLAN_REL"
launch=$(launch_of "$out")
check "A4: cd prefix on a POSIX host only" "$launch" "${a4_pre}claude --model sonnet --effort high"
if [ -n "$a4_pre" ]; then
  rm -f "$TMP/started"; (cd / && PATH="$TMP/stub:$PATH" bash -c "$launch")
  check "A4: the launch starts in the worktree" "$(cat "$TMP/started" 2>/dev/null)" "$(cd "$WA" && pwd -P)"
  ODD="$TMP/it's here"; git -C "$REPO" worktree add -q -b odd "$ODD"
  CLAUDE_CODE_SESSION_ID=$S0 run "$ODD" --adhoc --phase build --next x
  rm -f "$TMP/started"; (cd / && PATH="$TMP/stub:$PATH" bash -c "$(launch_of "$out")")
  check "A4: a path with a space and a quote survives" "$(cat "$TMP/started" 2>/dev/null)" "$(cd "$ODD" && pwd -P)"
  printf '#!/bin/sh\nfor a; do last=$a; done\nprintf "%%s\\n" "$last"\n' > "$TMP/stub/cygpath"; chmod +x "$TMP/stub/cygpath"
  out=$(cd "$WA" && PATH="$TMP/stub:$PATH" bash "$SCRIPT" "$PLAN_REL" 2>/dev/null)
  check "A4: with cygpath on PATH no cd prefix" "$(launch_of "$out")" "claude --model sonnet --effort high"
  rm -f "$TMP/stub/cygpath"
fi
# A Codex Execution line gets the same prefix (spec §3); WA reads its own copy of the plan.
write_plan "$WA/$PLAN_REL" '**Execution:** inline — codex gpt-6.2-sol / high — Codex host' "$PROG_NEXT"
run "$WA" "$PLAN_REL"
check "A4: a Codex launch gets the same prefix" "$(launch_of "$out")" "${a4_pre}codex -m gpt-6.2-sol -c model_reasoning_effort=high"
git -C "$WA" checkout -q -- "$PLAN_REL"
for args in "$PLAN_REL" "--draft $OTHER_REL --next x" "--adhoc --phase build --next x" "--project" "--kept $PLAN_REL"; do
  # shellcheck disable=SC2086
  h=$(cd "$WA" && CLAUDE_CODE_SESSION_ID=$S0 bash "$SCRIPT" --target $args)
  start="Start in \`$WA_ROOT\` (branch wa); its handoff is \`$h\`. If your working directory is not \`$WA_ROOT\`, enter it first."
  # shellcheck disable=SC2086
  CLAUDE_CODE_SESSION_ID=$S0 run "$WA" $args
  has "A5: prompt opens with Start in ($args)" "$out" "$start"
  lacks "A5: no First enter ($args)" "$out" "First enter the existing worktree"
done
run "$WA" --complete "$PLAN_REL"
has "A5: complete's prompt starts in the primary" "$out" "Start in \`$ROOT\`"
git -C "$WA" checkout -q --detach
CLAUDE_CODE_SESSION_ID=$S0 run "$WA" --adhoc --phase build --next x
has "A5: a detached checkout" "$out" "Start in \`$WA_ROOT\` (detached at \`$(git -C "$WA" rev-parse --short HEAD)\`)"
git -C "$WA" checkout -q wa
# --complete and --kept replace their plan's handoff wholesale, or with the
# notes --notes gives; --keep-notes is retired.
printf '# Handoff\n\n## State\nOld notes.\n\n## Next session\n\n**Next:** x\n<!-- next-step: kind=plan done=0 closed=0 subject=%s at=1 -->\n' "$PLAN_REL" > "$HANDOFF"
run "$WA" --complete "$PLAN_REL"
lacks "A15: --complete replaces its plan's handoff wholesale" "$(cat "$HANDOFF")" "Old notes."
check "A15: and says nothing on stderr" "$(cat "$TMP/stderr")" ""
mkdir -p "$WA_ROOT/.dagents/handoff/notes"
printf '## State\nFresh notes.\n\n' > "$WA_ROOT/.dagents/handoff/notes/2026-01-01-demo.md"
printf '# Handoff\n\n## State\nWA notes.\n\n## Next session\n\n**Next:** y\n' > "$WA_H"
run "$WA" --kept --notes "$WA_ROOT/.dagents/handoff/notes/2026-01-01-demo.md" "$PLAN_REL"
lacks "A15: --kept replaces its handoff" "$(cat "$WA_H")" "WA notes."
has "A15: with the notes --notes gives" "$(cat "$WA_H")" "Fresh notes."
check "A15: the notes file is deleted" "$([ -e "$WA_ROOT/.dagents/handoff/notes/2026-01-01-demo.md" ] && echo kept || echo gone)" "gone"
check "A15: the notes sit above one block" "$(awk '/Fresh notes/ { n = NR } /^## Next session/ { b = NR } END { print (n < b) }' "$WA_H"):$(grep -c '^## Next session' "$WA_H")" "1:1"
CLAUDE_CODE_SESSION_ID=$S0 run "$WA" --project --keep-notes
check "A15: --keep-notes is a usage error" "$status" "2"
rm -f "$HANDOFF" "$WA_H"

# --- key_fallback_without_session_id (A17): no session id, so --target mints a
# key and the write takes it back with --key ---
t=$(cd "$REPO" && bash "$SCRIPT" --target --adhoc --phase build --next x 2>/dev/null); status=$?
k=$(basename "$t" .md)
check "key_fallback_without_session_id: --target exits 0" "$status" "0"
check "key_fallback_without_session_id: --target mints adhoc-<8 hex>" "$(grep -cE '^adhoc-[0-9a-f]{8}$' <<<"$k")" "1"
check "key_fallback_without_session_id: in this checkout's handoff directory" "$(dirname "$t")" "$ROOT/.dagents/handoff"
run "$REPO" --adhoc --key "$k" --phase build --next x
check "key_fallback_without_session_id: --adhoc --key writes it" "$status:$([ -f "$t" ] && echo written)" "0:written"
has "key_fallback_without_session_id: its marker names the key and no session" "$(cat "$t" 2>/dev/null)" "kind=adhoc key=$k session=- "
before=$(ls "$ROOT/.dagents/handoff")
run "$REPO" --adhoc --phase build --next x
check "key_fallback_without_session_id: --adhoc alone exits 2" "$status" "2"
check "key_fallback_without_session_id: and writes nothing" "$(ls "$ROOT/.dagents/handoff")" "$before"
CLAUDE_CODE_SESSION_ID=$S0 run "$REPO" --adhoc --key "$k" --phase build --next x
check "key_fallback_without_session_id: --key with a session id exits 2" "$status" "2"
run "$REPO" --key "$k" "$PLAN_REL"
check "key_fallback_without_session_id: --key with a plan exits 2" "$status" "2"
run "$REPO" --adhoc --key adhoc-zz --phase build --next x
check "key_fallback_without_session_id: --key adhoc-zz exits 2" "$status" "2"
run "$REPO" --project --key adhoc-legacy-main
check "key_fallback_without_session_id: --project --key adhoc-legacy-* is accepted" "$status:$([ -f "$ROOT/.dagents/handoff/adhoc-legacy-main.md" ] && echo written)" "0:written"
run "$REPO" --notes "$TMP/no-such-notes.md" "$PLAN_REL"
check "key_fallback_without_session_id: --notes naming no file exits 2" "$status" "2"
rm -f "$t" "$ROOT/.dagents/handoff/adhoc-legacy-main.md"

# --- dagents_path_handoff_matches_target (A1): dagents-path handoff prints
# what next-step --target prints ---
PATHCMD="$(dirname "$SCRIPT")/dagents-path"
for args in "$PLAN_REL" "--draft $OTHER_REL --next x" "--adhoc --phase build --next x"; do
  # shellcheck disable=SC2086
  want=$(cd "$WA" && CLAUDE_CODE_SESSION_ID=$S0 bash "$SCRIPT" --target $args)
  # shellcheck disable=SC2086
  check "dagents_path_handoff_matches_target ($args)" "$(cd "$WA" && CLAUDE_CODE_SESSION_ID=$S0 bash "$PATHCMD" handoff $args)" "$want"
done
fi

if want finish; then
# --- amendments, notes and a terminal block ---
TR="$TMP/term"
git init -q -b main "$TR"
TR_ROOT="$(git -C "$TR" rev-parse --show-toplevel)"
mkdir -p "$TR/docs/plans"
write_plan "$TR/$PLAN_REL" "$EXEC_SUB" ""
git -C "$TR" add -A && git -C "$TR" commit -qm init
AMD="$TR/.dagents/sdd/2026-01-01-demo"
mkdir -p "$AMD"
printf '## A1 — Task 1\nReason: r\nCost if wrong: c\n### Old\n````text\n### Task 1: First thing\n````\n### New\n````text\n### Task 1: Renamed thing\n````\n' > "$AMD/amendments.md"
CLAUDE_CODE_SESSION_ID=s-term run "$TR" --print "$PLAN_REL"
has "amendments: routing reads the amended task title" "$out" "**Next:** Start at Task 1 (Renamed thing)."
rm -f "$AMD/amendments.md"
printf '## State\n\ns1\n\n## Next session\n\nold block\n' > "$TMP/notes-85.md"
CLAUDE_CODE_SESSION_ID=s-term run "$TR" --notes "$TMP/notes-85.md" "$PLAN_REL"
TH=$(cd "$TR" && CLAUDE_CODE_SESSION_ID=s-term bash "$SCRIPT" --target "$PLAN_REL")
check "notes: a Next session section in the notes is dropped" \
  "$status:$(grep -c '^## Next session' "$TH"):$(grep -c '^s1$' "$TH"):$(grep -c 'old block' "$TH")" "0:1:1:0"
HDT="$TR_ROOT/.dagents/handoff"
mkdir -p "$HDT/claims"
printf '# Other\n' > "$HDT/other.md"
printf 'session=s-term\n' > "$HDT/claims/other"
CLAUDE_CODE_SESSION_ID=s-term run "$TR" --complete "$PLAN_REL"
check "terminal: claims under other keys are released, their handoffs kept" \
  "$status:$([ -e "$HDT/claims/other" ] && echo held || echo released):$([ -e "$HDT/other.md" ] && echo kept || echo gone):$(grep -cF "next-step: kept $HDT/other.md (released)" "$TMP/stderr")" \
  "0:released:kept:1"
count_in() { # count_in TEXT NEEDLE — how many times NEEDLE occurs in TEXT
  local n=0 rest=$1
  while [[ $rest == *"$2"* ]]; do n=$((n + 1)); rest=${rest#*"$2"}; done
  echo "$n"
}
fi

if want registers; then
# plan_roots DIR — next-step.mjs's planRoots for DIR, one root per line.
plan_roots() {
  local core="$HERE/../../plugins/dagents/scripts/lib/core" dir=$1
  if command -v cygpath >/dev/null 2>&1; then core=$(cygpath -m "$core") dir=$(cygpath -m "$dir"); fi
  node --input-type=module -e '
    const { pathToFileURL } = await import("node:url");
    const [plan, nextStep, dir] = process.argv.slice(1);
    const { dagentsStoresInit } = await import(pathToFileURL(plan).href);
    const { planRoots } = await import(pathToFileURL(nextStep).href);
    dagentsStoresInit(dir);
    process.stdout.write(planRoots(dir).map((r) => r + "\n").join(""));
  ' "$core/plan.mjs" "$core/next-step.mjs" "$dir"
}

# --- a worktree whose path holds a newline is one plan root ---
NLW="$TMP/roots"$'\n'"wt"
git -C "$GREPO" worktree add -q -b roots-newline "$NLW"
roots=$(cd "$GREPO" && plan_roots "$GREPO" 2>&1)
# Read as its readers read it, line by line: no fragment of the path is a root.
check "worktree list: a path with a newline gives no bogus root" \
  "$(grep -c "$TMP/roots" <<<"$roots"):$(awk -F'\t' '$1 !~ /^(\/|[A-Za-z]:)/' <<<"$roots" | grep -c .)" "0:0"
check "worktree list: beside a newline path the docs root and the primary are listed" \
  "$(sed -n 1p <<<"$roots" | cut -f2):$(awk -F'\t' '$2 == "" && $1 ~ /\/routing$/' <<<"$roots" | grep -c .)" "docs/dagents:2"
git -C "$GREPO" worktree remove --force "$NLW"
git -C "$GREPO" branch -q -D roots-newline

# --- a git that refuses worktree list -z (before 2.36) ---
. "$HERE/fixtures/git-without-z.sh"
git_without_z "$TMP/noz"
PLW="$TMP/roots-plain"
git -C "$GREPO" worktree add -q -b roots-plain "$PLW"
roots=$(cd "$GREPO" && PATH="$TMP/noz:$PATH" plan_roots "$GREPO" 2>&1)
check "worktree list: a git without -z still lists a worktree as a plan root" "$(awk -F'\t' '$2 == "" && $1 ~ /\/roots-plain$/' <<<"$roots" | grep -c .)" "1"
git -C "$GREPO" worktree remove --force "$PLW"
git -C "$GREPO" branch -q -D roots-plain
fi

if want finish; then
# --- --kept reads the finish record in the plan's checkout ---
FC="$HERE/../../plugins/dagents/scripts/finish-choice"
PW="$HERE/../../plugins/dagents/scripts/plan-worktree"
KR="$TMP/kr"
git init -q -b main "$KR"
KTOP=$(git -C "$KR" rev-parse --show-toplevel)
KP=docs/dagents/plans/k.md
mkdir -p "$KR/docs/dagents/specs" "$KR/docs/dagents/plans" "$KR/docs/dagents/registers"
printf '# K\n' > "$KR/docs/dagents/specs/k.md"
printf '# K Plan\n\n**Spec:** `docs/dagents/specs/k.md`\n\n**Execution:** inline — `claude --model sonnet --effort high` — Task 1 scores 1\n\n## Task index\n\n1. One\n\n### Task 1: One\n\n**Items:** 2\n\nBody.\n' > "$KR/$KP"
{ printf '# R\n\n**Covers:** docs/dagents/specs/k.md\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n'
  printf '| 1 | Assigned row | docs/dagents/plans/k.md | - | planned | - |\n| 2 | Cited row | - | - | open | - |\n| 3 | Other open row | - | - | open | - |\n| 4 | Another plan row | docs/dagents/plans/z.md | - | planned | - |\n'; } > "$KR/docs/dagents/registers/k.md"
{ printf '# M1\n\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n'
  printf '| 1 | Epic of k | `docs/dagents/specs/k.md` | - | doing | - |\n| 2 | Later epic | - | - | open | - |\n'; } > "$KR/docs/dagents/registers/m1.md"
printf '# Roadmap\n\n| M | Name | Exit criteria | Register | State | Note |\n|---|---|---|---|---|---|\n| M1 | One | all | `docs/dagents/registers/m1.md` | open | - |\n' > "$KR/docs/dagents/roadmap.md"
git -C "$KR" add -A && git -C "$KR" commit -qm init
git -C "$KR" switch -q -c auto/p
fck() { (cd "$KR" && bash "$FC" "$@" >/dev/null); }
fck set keep --base main --plan "$KP"; fck answer keep --plan "$KP"
run "$KR" --print --kept "$KP"
has "kept chosen keep: Status names the branch, folder and base" "$out" "**Status:** Plan \`$KP\` is finished; its branch auto/p is kept in $KTOP, as chosen, and is not in main."
lacks "kept chosen keep: no finishing prompt" "$out" "dagents:finishing-a-development-branch"
next=$(grep '^\*\*Next:\*\*' <<<"$out")
lacks "kept chosen keep: Next leaves out the assigned row" "$next" "Assigned row"
lacks "kept chosen keep: Next leaves out the cited row" "$next" "Cited row"
lacks "kept chosen keep: Next leaves out the plan's epic" "$next" "Epic of k"
has "kept chosen keep: Next names the other open row" "$next" "Other open row"
rm -f "$KR/.dagents/sdd/k/finish.json"; fck set keep --plan "$KP"
run "$KR" --print --kept "$KP"
has "kept chosen keep: no base, no clause" "$out" "is kept in $KTOP, as chosen."
cp "$KR/docs/dagents/registers/k.md" "$KR/docs/dagents/registers/m1.md" "$KR/docs/dagents/roadmap.md" "$TMP/"
run "$KR" --kept "$KP"
check "kept chosen keep: a write run changes no register or roadmap" \
  "$status:$(cmp -s "$TMP/k.md" "$KR/docs/dagents/registers/k.md" && cmp -s "$TMP/m1.md" "$KR/docs/dagents/registers/m1.md" && cmp -s "$TMP/roadmap.md" "$KR/docs/dagents/roadmap.md" && echo same)" "0:same"
has "kept chosen keep: the marker says choice=keep" "$(cat "$KR/.dagents/handoff/k.md" 2>/dev/null)" "kind=kept branch=auto/p choice=keep key="

rm -f "$KR/.dagents/sdd/k/finish.json"; fck set wait --plan "$KP"
run "$KR" --print --kept "$KP"
has "kept unchosen keep: wait starts finishing" "$out" "dagents:finishing-a-development-branch"
rm -f "$KR/.dagents/sdd/k/finish.json"
run "$KR" --print --kept "$KP"
has "kept unchosen keep: no record starts finishing" "$out" "dagents:finishing-a-development-branch"

fck set merge --base main --plan "$KP"; fck answer keep --blocked deferred-rows "row A3 is deferred" --plan "$KP"
run "$KR" --print --kept "$KP"
has "kept blocked: the prompt carries out the recorded merge" "$out" "carry out the recorded merge into main; the run kept the branch because row A3 is deferred."
line=$(grep 'carry out the recorded' <<<"$out" | tail -n 1)
case $line in *"I have looked at: row A3 is deferred.") w=ends ;; *) w="$line" ;; esac
check "kept blocked: a waivable case ends with I have looked at" "$w" "ends"
fck answer keep --blocked lock "held" --plan "$KP"
run "$KR" --print --kept "$KP"
has "kept blocked: a rechecked case names its reason" "$out" "because held."
lacks "kept blocked: a rechecked case has no I have looked at" "$out" "I have looked at:"

# A blocked no-plan record survives the write runs that clear one.
rm -f "$KR/.dagents/sdd/k/finish.json"
for args in "--adhoc --phase build --next x" "--kept $KP" "--complete $KP"; do
  rm -f "$KR/.dagents/sdd/finish.json"; fck set merge; fck answer keep --blocked git "refused"
  CLAUDE_CODE_SESSION_ID=$S0 run "$KR" $args
  check "no-plan blocked record survives: $args" "$([ -s "$KR/.dagents/sdd/finish.json" ] && echo kept || echo gone)" "kept"
  rm -f "$KR/.dagents/sdd/finish.json"; fck set merge
  CLAUDE_CODE_SESSION_ID=$S0 run "$KR" $args
  check "no-plan blocked record survives: an unblocked one is still cleared by $args" "$([ -e "$KR/.dagents/sdd/finish.json" ] && echo kept || echo gone)" "gone"
done

# T of a plan with no ledger is the worktree made for it.
git -C "$KR" worktree add -q ../kr-made -b feat-made
KMADE=$(git -C "$TMP/kr-made" rev-parse --show-toplevel)
(cd "$KMADE" && bash "$PW" mark --plan "$KP" >/dev/null)
run "$KR" --print "$KP"
has "T of a plan with no ledger: launches in its worktree" "$out" "Launch in \`$KMADE\`:"
has "T of a plan with no ledger: starts in its worktree" "$out" "Start in \`$KMADE\`"
rm -f "$KMADE/.dagents/sdd/worktree.json"
run "$KR" --print "$KP"
has "T of a plan with no ledger: with no record, the primary" "$out" "Launch in \`$KTOP\`:"

# A blocked keep run from the primary names the ledger's worktree.
git -C "$KR" worktree add -q ../kr-led -b auto/q
KLED=$(git -C "$TMP/kr-led" rev-parse --show-toplevel)
mkdir -p "$KLED/.dagents/sdd/k" && printf '# SDD ledger — plan: %s\n' "$KP" > "$KLED/.dagents/sdd/k/progress.md"
fck set merge --base main --plan "$KP"; fck answer keep --blocked git "refused" --plan "$KP"
run "$KR" --print --kept "$KP"
has "kept from the primary: Status names the worktree's branch and folder" "$(grep '^\*\*Status:\*\*' <<<"$out")" "\`auto/q\` in \`$KLED\`"
has "kept from the primary: starts in the worktree" "$out" "Start in \`$KLED\`"

# --- --launch-in and T of a finished plan (spec §5) ---
LR="$TMP/lr"
git init -q -b main "$LR"
LTOP=$(git -C "$LR" rev-parse --show-toplevel)
mkdir -p "$LR/docs/plans"
write_plan "$LR/$PLAN_REL" "$EXEC_SUB" "$PROG_NEXT"
git -C "$LR" add -A && git -C "$LR" commit -qm init
git -C "$LR" worktree add -q -b lw "$TMP/lr-w"
LW=$(git -C "$TMP/lr-w" rev-parse --show-toplevel)
run "$LR" --print --complete "$PLAN_REL" --launch-in "$LW"
has "launch-in: Launch in names the folder" "$out" "Launch in \`$LW\`:"
has "launch-in: Start in names the folder" "$out" "Start in \`$LW\`"
run "$LR" --print --complete "$PLAN_REL"
has "launch-in: without the flag, in the primary, the primary" "$out" "Launch in \`$LTOP\`:"
(cd "$LW" && bash "$PW" mark --plan "$PLAN_REL" >/dev/null)
run "$LW" --print --complete "$PLAN_REL"
has "launch-in: without the flag, in a made worktree, the primary" "$out" "Launch in \`$LTOP\`:"
rm -f "$LW/.dagents/sdd/worktree.json"
run "$LW" --print --complete "$PLAN_REL"
has "launch-in: without the flag, in an unrecorded worktree, that worktree" "$out" "Launch in \`$LW\`:"
(cd "$LW" && bash "$PW" cut lw-cut >/dev/null)
run "$LW" --print --complete "$PLAN_REL"
has "launch-in: without the flag, in a borrowed worktree, that worktree" "$out" "Launch in \`$LW\`:"
git -C "$LR" worktree add -q -b lw-legacy .worktrees/lw
run "$LR/.worktrees/lw" --print --complete "$PLAN_REL"
has "launch-in: without the flag, in an unrecorded .worktrees/ worktree, the primary" "$out" "Launch in \`$LTOP\`:"
CLAUDE_CODE_SESSION_ID=$S0 run "$LR" --print --adhoc --phase build --next x --launch-in "$LW"
check "launch-in: with --adhoc is a usage error" "$status" "2"
git init -q "$TMP/lr-other"; mkdir -p "$TMP/lr-plain"
run "$LR" --print --complete "$PLAN_REL" --launch-in "$TMP/lr-other"; s1=$status
run "$LR" --print --complete "$PLAN_REL" --launch-in "$TMP/lr-plain"
check "launch-in: a folder outside the repository is a usage error" "$s1:$status" "2:2"

# --- --launch-in after a merge finished from a borrowed worktree (A26) ---
BR="$TMP/br"
git init -q -b main "$BR"
BTOP=$(git -C "$BR" rev-parse --show-toplevel)
BP=docs/dagents/plans/b.md
mkdir -p "$BR/docs/dagents/specs" "$BR/docs/dagents/plans" "$BR/docs/dagents/registers"
printf '# B\n' > "$BR/docs/dagents/specs/b.md"
printf '# B Plan\n\n**Spec:** `docs/dagents/specs/b.md`\n\n**Execution:** inline — `claude --model sonnet --effort high` — Task 1 scores 1\n\n## Task index\n\n1. One\n\n### Task 1: One\n\n**Items:** 2\n\nBody.\n' > "$BR/$BP"
{ printf '# R\n\n**Covers:** docs/dagents/specs/b.md\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n'
  printf '| 1 | Assigned row | docs/dagents/plans/b.md | - | planned | - |\n| 2 | Cited row | - | - | open | - |\n| 3 | Other open row | - | - | open | - |\n'; } > "$BR/docs/dagents/registers/b.md"
git -C "$BR" add -A && git -C "$BR" commit -qm init
git -C "$BR" branch base2
git -C "$BR" worktree add -q "$TMP/br-w" base2
BW=$(git -C "$TMP/br-w" rev-parse --show-toplevel)
(cd "$BW" && bash "$PW" cut feat-b --plan "$BP" >/dev/null)
printf 'work\n' > "$BW/work.txt"
git -C "$BW" add work.txt && git -C "$BW" commit -qm work
git -C "$BR" merge -q --no-ff -m "merge feat-b" feat-b
sed -i.bak -e 's/| Assigned row | docs\/dagents\/plans\/b.md | - | planned |/| Assigned row | docs\/dagents\/plans\/b.md | - | done |/' \
  -e 's/| Cited row | - | - | open |/| Cited row | - | - | done |/' "$BR/docs/dagents/registers/b.md" && rm -f "$BR/docs/dagents/registers/b.md.bak"
git -C "$BR" commit -qam "register: b rows done"
(cd "$BR" && bash "$PW" close "$BW" --branch feat-b --base main --plan "$BP" >/dev/null)
check "launch-in after a borrowed merge: close returned the worktree to base2" "$(git -C "$BW" branch --show-current)" "base2"
run "$BR" --complete "$BP" --launch-in "$BW"
BH="$BW/.dagents/handoff/b.md"
check "launch-in after a borrowed merge: exits 0 and writes the handoff into the worktree" \
  "$status:$([ -f "$BH" ] && echo yes || echo no):$([ -f "$BTOP/.dagents/handoff/b.md" ] && echo yes || echo no)" "0:yes:no"
hand=$(cat "$BH" 2>/dev/null)
lacks "launch-in after a borrowed merge: the block leaves out the assigned row" "$hand" "Assigned row"
lacks "launch-in after a borrowed merge: the block leaves out the cited row" "$hand" "Cited row"
has "launch-in after a borrowed merge: the block names the other open row" "$hand" "Other open row"
has "launch-in after a borrowed merge: the marker holds base=main" "$(grep '^<!-- next-step: ' <<<"$hand")" " base=main key=b "
git -C "$BR" switch -q -c away
run "$BW" --print --handoff "$BH"
check "launch-in after a borrowed merge: with no checkout on main, the stored block and a note" \
  "$status:$([ "$out" = "$(awk '/^## Next session/{f=1} f' "$BH")" ] && echo same || echo differs):$(cat "$TMP/stderr")" \
  "0:same:next-step: kept as stored: no checkout is on main"
git -C "$BR" switch -q main
# --- completion in a feature workspace hands off there and names check-finish ---
. "$HERE/fixtures/workspace.sh"
PW="$HERE/../../plugins/dagents/scripts/plan-worktree"
wsplan() { # wsplan REPO NAME SPEC — a one-task plan
  printf '# %s\n\n**Spec:** %s\n**Execution:** inline — `claude --model sonnet --effort high` — small\n\n### Task 1: One\n\nBody.\n' "$2" "$3" \
    > "$1/docs/dagents/plans/$2.md"
}
wsblock() { # wsblock DIR ARGS... — next-step ARGS in DIR; sets out, rc, next, prompt
  out=$(cd "$1" && shift && timeout 120 bash "$SCRIPT" "$@" 2>&1); rc=$?
  next=$(grep '^\*\*Next:\*\*' <<<"$out")
  prompt=$(awk '/^Paste as the first prompt:/ { on = 1; next } on && /^```$/ { if (in_f) exit; in_f = 1; next } in_f' <<<"$out")
}
GP=docs/dagents/plans/2026-11-29-data-gates.md
LPL=docs/dagents/plans/2026-11-29-data-lane.md
mkdir -p "$TMP/wsn"
ws_repo "$TMP/wsn/p"
WP=$(git -C "$TMP/wsn/p" rev-parse --show-toplevel)
mkdir -p "$WP/docs/dagents/plans"
wsplan "$WP" 2026-11-29-data-gates docs/dagents/specs/data-gates-design.md
wsplan "$WP" 2026-11-29-data-lane docs/dagents/specs/data-imports-design.md
printf '# Completed plans\n\n- 2026-11-29 — `%s` — merged\n- 2026-11-29 — `%s` — merged\n' "$GP" "$LPL" > "$WP/docs/dagents/plans/completed.md"
printf '.dagents/\n' > "$WP/.gitignore"
git -C "$WP" add -A && git -C "$WP" commit -qm plans
git -C "$WP" worktree add -q -b feat/data-programme ../p-data
WSD=$(git -C "$TMP/wsn/p-data" rev-parse --show-toplevel)
ws_hand "$WSD" docs/dagents/registers/2026-11-28-data-programme.md
(cd "$WSD" && bash "$PW" cut plan/data-gates --plan "$GP" >/dev/null)
printf 'gates\n' > "$WSD/gates.txt" && git -C "$WSD" add gates.txt && git -C "$WSD" commit -qm gates
git -C "$WP" branch -f feat/data-programme plan/data-gates
(cd "$WP" && bash "$PW" close "$WSD" --branch plan/data-gates --base feat/data-programme --plan "$GP" >/dev/null 2>&1)
wsblock "$WSD" --complete "$GP"
check "A6: completion in a workspace writes the handoff there — exits 0 on the workspace branch" \
  "$rc:$(git -C "$WSD" branch --show-current)" "0:feat/data-programme"
check "A6: completion in a workspace writes the handoff there — the handoff file" \
  "$([ -f "$WSD/.dagents/handoff/2026-11-29-data-gates.md" ] && echo there || echo missing)" "there"
has "A6: completion in a workspace writes the handoff there — the launch folder" "$out" "Launch in \`$WSD\`:"

LANE=$(ws_lane_hand "$WSD" "$LPL")
wsblock "$LANE" --complete "$LPL"
check "A30: a lane plan's completion targets the workspace — the handoff file" \
  "$rc:$([ -f "$WSD/.dagents/handoff/2026-11-29-data-lane.md" ] && echo there || echo missing)" "0:there"
has "A30: a lane plan's completion targets the workspace — the launch folder" "$out" "Launch in \`$WSD\`:"
lacks "A30: a lane plan's completion targets the workspace — not the primary" "$out" "Launch in \`$WP\`"

sed -i.bak 's/| open | - |$/| done | - |/' "$WSD/docs/dagents/registers/2026-11-28-data-programme.md" "$WSD/docs/dagents/registers/data-gates.md"
rm -f "$WSD"/docs/dagents/registers/*.bak
wsblock "$WSD" --print --complete "$GP"
has "A11: an epic-register programme with no open row names check-finish — the command" "$next" "scripts/workspace check-finish"
has "A11: an epic-register programme with no open row names check-finish — the finishing skill" "$next" "dagents:finishing-a-development-branch"
lacks "A11: an epic-register programme with no open row names check-finish — not Nothing" "$next" "Nothing —"

MR="$TMP/wsm/p"
mkdir -p "$TMP/wsm"
git init -q -b main "$MR"
mkdir -p "$MR/docs/dagents/roadmaps" "$MR/docs/dagents/registers" "$MR/docs/dagents/specs" "$MR/docs/dagents/plans"
printf '.dagents/\n' > "$MR/.gitignore"
: > "$MR/docs/dagents/specs/media.md"; : > "$MR/docs/dagents/specs/mp.md"
{ printf '# Media — roadmap\n\n**Product:** media\n**Spec:** docs/dagents/specs/media.md\n\n'
  printf '| M | Name | Exit criteria | Register | State | Note |\n|---|---|---|---|---|---|\n'
  printf '| M1 | One | done | docs/dagents/registers/m1.md | closed | audit |\n'
  printf '| M2 | Two | done | docs/dagents/registers/m2.md | open | - |\n'; } > "$MR/docs/dagents/roadmaps/media.md"
for m in m1 m2; do
  { printf '# %s\n\n**Source:** roadmap\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n' "$m"
    printf '| 1 | Epic | docs/dagents/specs/mp.md | - | done | - |\n'; } > "$MR/docs/dagents/registers/$m.md"
done
wsplan "$MR" 2026-11-29-mp docs/dagents/specs/mp.md
printf '# Completed plans\n\n- 2026-11-29 — `docs/dagents/plans/2026-11-29-mp.md` — merged\n' > "$MR/docs/dagents/plans/completed.md"
git -C "$MR" add -A && git -C "$MR" commit -qm init
git -C "$MR" worktree add -q -b feat/media ../p-media
MWS=$(git -C "$TMP/wsm/p-media" rev-parse --show-toplevel)
ws_hand "$MWS" docs/dagents/roadmaps/media.md
wsblock "$MWS" --print --complete docs/dagents/plans/2026-11-29-mp.md
has "A11: a roadmap programme names the audit, then check-finish — the last milestone open" "$prompt" "Close milestone M2 (Two) of \`docs/dagents/roadmaps/media.md\`"
sed -i.bak 's/| M2 | Two | done | docs\/dagents\/registers\/m2.md | open | - |/| M2 | Two | done | docs\/dagents\/registers\/m2.md | closed | audit |/' "$MWS/docs/dagents/roadmaps/media.md"
rm -f "$MWS/docs/dagents/roadmaps/media.md.bak"
wsblock "$MWS" --print --complete docs/dagents/plans/2026-11-29-mp.md
has "A11: a roadmap programme names the audit, then check-finish — every milestone closed" "$next" "scripts/workspace check-finish"
lacks "A11: a roadmap programme names the audit, then check-finish — not Nothing" "$next" "Nothing —"

# --- a workspace record caught mid-write is unreadable, not a programme of none ---
MREC="$MWS/.dagents/sdd/workspace.json"
sed -i.bak 's/| M2 | Two | done | docs\/dagents\/registers\/m2.md | closed | audit |/| M2 | Two | done | docs\/dagents\/registers\/m2.md | open | - |/' "$MWS/docs/dagents/roadmaps/media.md"
rm -f "$MWS/docs/dagents/roadmaps/media.md.bak"
CLAUDE_CODE_SESSION_ID=$S0 run "$MWS" --project
MPH="$MWS/.dagents/handoff/adhoc-a0000000.md"
check "UX-4: a truncated workspace record — the project handoff is written first" "$status:$([ -f "$MPH" ] && echo yes)" "0:yes"
cp "$MREC" "$TMP/mws-record.json"
printf '{"programme": "docs/dagents/road' > "$MREC"
run "$MWS" --print --handoff "$MPH"
check "UX-4: a truncated workspace record — --print --handoff is unreadable (exit 2), never gone" \
  "$status:$(cat "$TMP/stderr")" "2:next-step: cannot read the workspace record $MREC; repair it first"
CLAUDE_CODE_SESSION_ID=$S0 run "$MWS" --project
check "UX-4: a truncated workspace record — --project refuses and keeps the handoff" \
  "$status:$([ -f "$MPH" ] && echo kept)" "2:kept"
cp "$TMP/mws-record.json" "$MREC"
run "$MWS" --print --handoff "$MPH"
has "UX-4: a truncated workspace record — once it parses, the block is recomputed" "$status:$out" "0:## Next session"
fi

# --- The Node checks of the retired node-port-next-step suite, on their own HOME ---
printf '%s %s\n' "$pass" "$((fail + 1))" > "$TMP/np.counts"
(
  NP="$TMP/np"
  mkdir -p "$NP"
  # git.exe opens C:/x under MSYS_NO_PATHCONV, never /tmp/x.
  if command -v cygpath >/dev/null 2>&1; then NP=$(cygpath -m -l "$NP"); fi
  export HOME="$NP/home"
  mkdir -p "$HOME"
  unset DAGENTS_IMPL DAGENTS_FLOCK DAGENTS_NODE_VERSION_FOR_TEST DAGENTS_CORE_DIR_FOR_TEST DAGENTS_NEXT_STEP_HANDOFF \
    DAGENTS_PAUSE_AT DAGENTS_PAUSE_DIR DAGENTS_FAIL_AT CLAUDE_CODE_SESSION_ID DR_LOCK_TENTHS \
    AR_SESSION AR_VERSION_CHECKED AR_RUN_FILE AR_RUN_FILE_SESSION AR_RESOLVE AR_LOCK_PRIMARY
  NOW=1700000000
  export DAGENTS_NOW=$NOW MSYS_NO_PATHCONV=1 DAGENTS_NO_SETTINGS=1
  NS="$HERE/../../plugins/dagents/scripts/next-step"
  HANDOFF="$HERE/../../plugins/dagents/scripts/handoff"
  # np_ns NAME DIR ARG… — one call: stdout, stderr and exit in $NP/{out,err,rc};
  # it exits want_rc.
  want_rc=0
  np_ns() {
    (cd "$2" && env ${CALL_ENV[@]+"${CALL_ENV[@]}"} bash "$NS" "${@:3}" > "$NP/out" 2> "$NP/err")
    printf '%s' "$?" > "$NP/rc"
    check "$1: exits $want_rc" "$(cat "$NP/rc")" "$want_rc"
    want_rc=0
  }

  REPO="$NP/repo"
  git init -q -b main "$REPO"
  D="$REPO/docs/dagents"
  mkdir -p "$D/plans" "$D/specs" "$D/registers"
  printf '.dagents/\n.wt/\n' > "$REPO/.gitignore"
  printf '# Draft\n' > "$D/specs/draft.md"
  printf '# Spec\n' > "$D/specs/demo.md"
  printf '# Program\n' > "$D/specs/prog.md"
  plan_file() { # plan_file NAME [HEADER LINE…]
    local name=$1
    shift
    { printf '# %s\n\n**Spec:** docs/dagents/specs/demo.md\n' "$name"
      printf '**Execution:** inline — `claude --model sonnet --effort high` — small\n'
      [ $# -eq 0 ] || printf '%s\n' "$@"
      printf '\n### Task 1: One\n\nBody.\n\n### Task 2: Two\n\nBody.\n\n### Task 3: Three\n\nBody.\n'
    } > "$D/plans/$name.md"
  }
  for p in start resume final kept done; do plan_file "2026-11-0${#p}-$p"; done
  plan_file 2026-11-10-sub '**Program:** `docs/dagents/specs/prog.md` — sub-project 1 of 3 — next: Second part'
  plan_file 2026-11-12-codex '**Host:** codex' '**Execution:** inline — codex gpt-6.2-sol / high'
  P() { printf 'docs/dagents/plans/%s' "$(cd "$D/plans" && ls | grep -- "-$1.md$")"; }
  K() { basename "$(P "$1")" .md; }
  printf '# Completed plans\n\n- 2026-10-01 — `%s` — merged\n' "$(P done)" > "$D/plans/completed.md"
  printf '# M1\n\n**Source:** roadmap\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | Epic | docs/dagents/specs/demo.md | - | open | - |\n' \
    > "$D/registers/m1.md"
  {
    printf '# Shop — roadmap\n\n**Product:** a shop\n**Spec:** docs/dagents/specs/demo.md\n\n'
    printf '| M | Name | Exit criteria | Register | State | Note |\n|---|---|---|---|---|---|\n'
    printf '| M0 | Zero | done | - | closed | - |\n'
    printf '| M1 | One | done | docs/dagents/registers/m1.md | open | - |\n'
  } > "$D/roadmap.md"
  git -C "$REPO" add -A && git -C "$REPO" commit -qm init
  ledger() { # ledger NAME LINE… — the plan's ledger
    local f="$REPO/.dagents/sdd/$(K "$1")/progress.md"
    mkdir -p "${f%/*}"
    { printf '# SDD ledger — plan: %s\n' "$(P "$1")"; shift; printf '%s\n' "$@"; } > "$f"
  }
  ledger resume 'Task 1: complete (commits a..b, unreviewed) — done: x' 'Task 2: implementer inline (assigned; base abc)'
  ledger final 'Task 1: complete (commits a..b) — x' 'Task 2: complete (commits b..c) — x' 'Task 3: complete (commits c..d) — x'
  plan_file 2026-11-24-held
  ledger held 'Task 1: complete (commits a..b) — x' 'Task 2: awaiting group review'
  git -C "$REPO" worktree add -q -b feature "$REPO/.wt/feature"
  WT="$REPO/.wt/feature"
  mkdir -p "$REPO/.dagents/sdd/$(K kept)"
  printf '{"action":"keep","base":"main"}\n' > "$REPO/.dagents/sdd/$(K kept)/finish.json"

  S1=a1111111-0000-0000-0000-000000000000
  S2=b2222222-0000-0000-0000-000000000000
  S3=c3333333-0000-0000-0000-000000000000
  HO="$REPO/.dagents/handoff"
  CLAIMS="$HO/claims"
  safe() { printf '%s' "$1" | tr -c 'A-Za-z0-9' '-'; }
  beat() { # beat SESSION — SESSION is live: its cockpit beat is now
    mkdir -p "$HOME/.claude/dagents/sessions/cockpit"
    printf '%s\n' "$NOW" > "$HOME/.claude/dagents/sessions/cockpit/$(safe "$1")"
  }
  claim() { # claim KEY SESSION AGE
    mkdir -p "$CLAIMS"
    printf 'session=%s\nat=%s\n' "$2" $((NOW - $3)) > "$CLAIMS/$1"
  }
  CALL_ENV=()

  # --- plain: a new handoff, then one with notes of its own ---
  CALL_ENV=(CLAUDE_CODE_SESSION_ID=$S1)
  np_ns "plain, new handoff" "$REPO" "$(P resume)"
  check "plain: the handoff ends on its marker" \
    "$(tail -n 1 "$HO/$(K resume).md")" "<!-- next-step: kind=plan key=$(K resume) session=$S1 done=1 closed=1 subject=$(P resume) at=$NOW -->"
  check "plain: the turn record" "$(head -n 1 "$HOME/.claude/dagents/sessions/turns/$(safe "$S1").next")" \
    "$(sed -n 's/^\*\*Status:\*\* /status=/p' "$NP/out")"
  printf '# Handoff\n\n## Notes\n\nmine\r\n\n## Next session\n\nold block\n<!-- next-step: kind=plan -->\n\n## After\n\nkept too\n' > "$HO/$(K resume).md"
  np_ns "plain, notes kept and the block replaced" "$REPO" "$(P resume)"
  printf '# Handoff\n\n## Notes only\n\nno block yet' > "$HO/$(K resume).md"
  np_ns "plain, a handoff with no block gains one" "$REPO" "$(P resume)"

  # --- --notes: the notes replace, the file goes ---
  # Notes live under HOME, which each side gets back before it runs.
  printf '# Mine\n\n## Done\n\n- a\r\n\n## Next session\n\nstale\n<!-- next-step: kind=x -->\n## Left\n\n- b\n\n \t\n\n' > "$HOME/notes.md"
  np_ns "--notes" "$REPO" --notes "$HOME/notes.md" "$(P resume)"
  check "--notes: the notes file is deleted" "$([ -e "$HOME/notes.md" ] && echo kept || echo deleted)" deleted
  printf 'just one line' > "$REPO/notes-rel.md"
  np_ns "--notes, a relative file" "$REPO" --notes notes-rel.md "$(P final)"
  want_rc=2
  np_ns "--notes, no such file" "$REPO" --notes "$NP/nope.md" "$(P resume)"
  want_rc=2
  np_ns "--notes naming the handoff itself" "$REPO" --notes "$HO/$(K resume).md" "$(P resume)"

  # --- --complete, --kept and --launch-in; the finish records ---
  mkdir -p "$WT/.dagents/sdd"
  printf '{"answer":"merge"}\n' > "$REPO/.dagents/sdd/finish.json"
  printf '{"blocked":{"case":"x"},"action":"pr"}\n' > "$WT/.dagents/sdd/finish.json"
  np_ns "--complete, the record removed and a blocked one kept" "$WT" --complete "$(P start)"
  printf '[1]\n' > "$REPO/.dagents/sdd/finish.json"
  printf '{"blocked":false}\n' > "$WT/.dagents/sdd/finish.json"
  np_ns "--kept, a non-object and an unblocked record removed" "$WT" --kept "$(P kept)"
  printf 'not json\n' > "$REPO/.dagents/sdd/finish.json"
  np_ns "--kept, unparsable record removed" "$REPO" --kept "$(P kept)"
  np_ns "--complete --launch-in" "$REPO" --complete --launch-in "$WT" "$(P start)"
  np_ns "--kept --launch-in" "$REPO" --kept --launch-in "$WT" "$(P kept)"
  np_ns "--complete of a plan with a next sub-project" "$REPO" --complete "$(P sub)"

  # --- draft, adhoc, project, codex ---
  np_ns "--draft" "$REPO" --draft docs/dagents/specs/draft.md --next "Write the plan"
  np_ns "--adhoc" "$REPO" --adhoc --phase build --next "Finish the list"
  np_ns "--adhoc, codex host" "$REPO" --host codex --adhoc --phase design --next "Write it!"
  np_ns "--project" "$REPO" --project
  np_ns "codex plan" "$REPO" "$(P codex)"
  np_ns "held for group review" "$REPO" "$(P held)"
  CALL_ENV=()
  np_ns "--adhoc --key, no session" "$REPO" --key adhoc-0123abcd --adhoc --phase build --next "Go"
  want_rc=2
  np_ns "--adhoc with neither session nor key" "$REPO" --adhoc --phase build --next "Go"
  np_ns "plain, no session: no turn record or claim" "$REPO" "$(P final)"

  # --- supersede, release, consume ---
  CALL_ENV=(CLAUDE_CODE_SESSION_ID=$S1)
  printf '# Handoff\n\nstale copy\n' > "$WT/.dagents/handoff/$(K resume).md"
  claim "$(K resume)" "$S1" 60
  np_ns "a copy in another checkout is superseded, the claim released" "$REPO" "$(P resume)"
  check "supersede: the other copy goes" "$(grep -c "^next-step: superseded .*/.wt/feature/.dagents/handoff/$(K resume).md$" "$NP/err")" 1
  # Session S1 claimed two other handoffs: one names finished work, one a plan
  # in flight. With --notes the first is consumed and the second kept.
  printf '# Handoff\n\n## Next session\n\nx\n<!-- next-step: kind=plan key=%s session=%s done=1 closed=0 subject=%s at=%s -->\n' \
    "$(K done)" "$S1" "$(P done)" "$NOW" > "$HO/$(K done).md"
  printf '# Handoff\n\n## Next session\n\nx\n<!-- next-step: kind=plan key=%s session=%s done=1 closed=0 subject=%s at=%s -->\n' \
    "$(K resume)" "$S1" "$(P resume)" "$NOW" > "$HO/$(K resume).md"
  printf '# Handoff\n\n## Next session\n\nx\n<!-- next-step: kind=draft key=draft session=%s done=1 closed=0 subject=docs/dagents/specs/draft.md at=%s -->\n' \
    "$S1" "$NOW" > "$HO/draft.md"
  claim "$(K done)" "$S1" 60
  claim "$(K resume)" "$S1" 60
  claim draft "$S1" 60
  claim other "$S2" 60
  printf 'carried\n' > "$HOME/notes.md"
  np_ns "--notes consumes this session's finished claims, keeps unfinished ones" "$REPO" --notes "$HOME/notes.md" "$(P final)"
  check "consume: the finished plan's handoff" "$(grep -c "^next-step: consumed .*/$(K done).md (claimed by this session)$" "$NP/err")" 1
  check "consume: the plan in flight is kept" "$(grep -c "^next-step: kept .*/$(K resume).md (released)$" "$NP/err")" 1
  check "consume: the unplanned draft is kept" "$(grep -c "^next-step: kept .*/draft.md (released)$" "$NP/err")" 1
  check "consume: another session's claim stays" "$(ls "$CLAIMS" | tr '\n' ' ')" "other "
  claim "$(K resume)" "$S1" 60
  np_ns "without --notes the claimed handoffs are kept, the claims released" "$REPO" "$(P final)"

  # --- terminal: nothing open, so the block is printed, not written ---
  sed -i.bak 's/| open | - |$/| done | - |/' "$D/registers/m1.md" "$D/roadmap.md"
  sed -i.bak 's/| M1 | One | done | docs\/dagents\/registers\/m1.md | done | - |$/| M1 | One | done | docs\/dagents\/registers\/m1.md | closed | - |/' "$D/roadmap.md"
  rm -f "$D/registers/m1.md.bak" "$D/roadmap.md.bak"
  mkdir -p "$WT/.dagents/handoff"
  printf '# Handoff\n\nold\n' > "$WT/.dagents/handoff/$(K done).md"
  printf '# Handoff\n\nold\n' > "$HO/$(K done).md"
  claim "$(K done)" "$S1" 60
  claim "$(K resume)" "$S1" 60
  printf 'terminal notes\n' > "$HOME/notes.md"
  np_ns "--complete, terminal: copies removed, notes deleted" "$REPO" --notes "$HOME/notes.md" --complete "$(P done)"
  check "--complete, terminal: Next is Nothing" "$(grep -c '^\*\*Next:\*\* Nothing — ' "$NP/out")" 1
  check "--complete, terminal: no copy of the key is left" "$(ls "$HO/$(K done).md" "$WT/.dagents/handoff/$(K done).md" 2>/dev/null | grep -c .)" 0
  np_ns "--project, terminal: the adhoc handoff stays" "$REPO" --project
  check "--project, terminal: Next is Nothing" "$(grep -c '^\*\*Next:\*\* Nothing — ' "$NP/out")" 1
  CALL_ENV=()

  # --- refusals: a live claim, background work ---
  claim "$(K final)" "$S2" 7200
  beat "$S2"
  want_rc=7
  np_ns "another live session's claim exits 7" "$REPO" "$(P final)"
  check "a live claim: the holder is named" "$(grep -c "^next-step: handoff $(K final) is held by b2222222 (live, claimed 2h ago)$" "$NP/err")" 1
  CALL_ENV=(CLAUDE_CODE_SESSION_ID=$S2)
  np_ns "this session's own claim writes" "$REPO" "$(P final)"
  inflight_live "$S3"
  CALL_ENV=(CLAUDE_CODE_SESSION_ID=$S3)
  want_rc=5
  np_ns "background work running exits 5" "$REPO" "$(P resume)"
  check "background work: the list is printed first" "$(head -n 1 "$NP/out")" "in-flight: 1 background launch(es) still running:"
  want_rc=0
  np_ns "--print with background work running" "$REPO" --print "$(P resume)"
  CALL_ENV=()

  # --- a Node next-step and a shell handoff claim race on one key ---
  rm -rf "$CLAIMS"
  mkdir -p "$CLAIMS"
  beat "$S2"
  for first in node claim; do
    rm -rf "$NP/pause" "$CLAIMS/$(K final)"
    mkdir -p "$NP/pause"
    if [ "$first" = node ]; then
      # node holds the claims lock; the shell claim of S2 waits on it.
      (cd "$REPO" && CLAUDE_CODE_SESSION_ID=$S1 DAGENTS_PAUSE_AT=lock-held DAGENTS_PAUSE_DIR="$NP/pause" \
        bash "$NS" "$(P final)" > "$NP/race.ns" 2>&1; printf '%s' "$?" > "$NP/race.ns.rc") &
    else
      (cd "$REPO" && CLAUDE_CODE_SESSION_ID=$S2 DAGENTS_PAUSE_AT=lock-held DAGENTS_PAUSE_DIR="$NP/pause" \
        bash "$HANDOFF" claim "$HO/$(K final).md" > "$NP/race.claim" 2>&1; printf '%s' "$?" > "$NP/race.claim.rc") &
    fi
    holder=$!
    for ((i = 0; i < 300; i++)); do [ -e "$NP/pause/lock-held.reached" ] && break; sleep 0.05; done
    check "race, $first first: it holds the claims lock" "$([ -e "$NP/pause/lock-held.reached" ] && echo yes)" yes
    if [ "$first" = node ]; then
      (cd "$REPO" && CLAUDE_CODE_SESSION_ID=$S2 bash "$HANDOFF" claim "$HO/$(K final).md" > "$NP/race.claim" 2>&1; printf '%s' "$?" > "$NP/race.claim.rc") &
    else
      (cd "$REPO" && CLAUDE_CODE_SESSION_ID=$S1 bash "$NS" "$(P final)" > "$NP/race.ns" 2>&1; printf '%s' "$?" > "$NP/race.ns.rc") &
    fi
    second=$!
    sleep 0.5
    touch "$NP/pause/lock-held.go"
    wait "$holder"
    wait "$second"
    check "race, $first first: S2's claim stands" "$(sed -n 's/^session=//p' "$CLAIMS/$(K final)")" "$S2"
    check "race, $first first: the claim exits 0" "$(cat "$NP/race.claim.rc")" 0
    if [ "$first" = node ]; then
      check "race, node first: next-step wrote" "$(cat "$NP/race.ns.rc")" 0
    else
      check "race, claim first: next-step refuses the held key" "$(cat "$NP/race.ns.rc")" 7
    fi
  done

  printf '%s %s\n' "$pass" "$fail" > "$TMP/np.counts"
)
read -r pass fail < "$TMP/np.counts"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
