#!/usr/bin/env bash
# The Node port of next-step's --target, --print and --print --handoff: each
# call runs once through the shell and once through node from the same files,
# and both print the same, exit the same and leave every file as it was.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NS="$HERE/../../plugins/dagents/scripts/next-step"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
same() { # same <name> <file> <want file> — byte for byte
  if cmp -s "$2" "$3"; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n' "$1"; diff "$3" "$2" | head -n 20 | sed 's/^/       /'; fail=$((fail + 1)); fi
}

command -v node >/dev/null 2>&1 || { echo "node-port-next-step-print tests: node is required but not on PATH" >&2; exit 2; }
TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
path_entry() { if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1 DAGENTS_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DAGENTS_IMPL DAGENTS_FLOCK DAGENTS_NODE_VERSION_FOR_TEST DAGENTS_CORE_DIR_FOR_TEST DAGENTS_NEXT_STEP_HANDOFF \
  DAGENTS_PAUSE_AT DAGENTS_PAUSE_DIR DAGENTS_FAIL_AT CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_PROJECT_DIR
unset CLAUDE_CODE_SESSION_ID
unset AR_SESSION AR_VERSION_CHECKED AR_RUN_FILE AR_RUN_FILE_SESSION AR_RESOLVE AR_LOCK_PRIMARY
NOW=1700000000
export DAGENTS_NOW=$NOW

# The Node-start probe: a node on PATH that records each start, then runs node.
REAL_NODE=$(command -v node)
mkdir -p "$TMP/probe"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "$$" >> %q\nexec %q "$@"\n' "$TMP/node-starts" "$REAL_NODE" > "$TMP/probe/node"
chmod +x "$TMP/probe/node"
PROBE_PATH="$(path_entry "$TMP/probe"):$PATH"

nonode_path() { # PATH with no node: a directory holding it stood in for by links to its other programs
  local d f m out='' IFS=:
  for d in $PATH; do
    if [ -x "$d/node" ] || [ -x "$d/node.exe" ]; then
      m="$TMP/nonode/$(printf '%s' "$d" | tr -c 'A-Za-z0-9' '_')"
      mkdir -p "$m"
      for f in "$d"/*; do
        case ${f##*/} in node | node.exe) continue ;; esac
        [ -d "$f" ] || ln -s "$f" "$m/" 2>/dev/null
      done
      d=$(path_entry "$m")
    fi
    out=${out:+$out:}$d
  done
  printf '%s\n' "$out"
}

# --- fixture: a repository with one plan per state, a draft and a roadmap ---
REPO="$TMP/repo"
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
for p in start resume final finishing stale blocked kept done; do plan_file "2026-11-0${#p}-$p"; done
plan_file 2026-11-10-sub '**Program:** `docs/dagents/specs/prog.md` — sub-project 1 of 3 — next: Second part'
plan_file 2026-11-11-last '**Program:** docs/dagents/specs/prog.md — sub-project 3 of 3 — last'
plan_file 2026-11-12-codex '**Host:** codex' '**Execution:** inline — codex gpt-6.2-sol / high'
P() { printf 'docs/dagents/plans/%s' "$(cd "$D/plans" && ls | grep -- "-$1.md$")"; }
printf '# Completed plans\n\n- 2026-10-01 — `%s` — merged\n' "$(P done)" > "$D/plans/completed.md"
printf '# M1\n\n**Source:** roadmap\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | Epic | docs/dagents/specs/demo.md | - | open | - |\n| 2 | Other | - | - | verify | - |\n' \
  > "$D/registers/m1.md"
{
  printf '# Shop — roadmap\n\n**Product:** a shop\n**Spec:** docs/dagents/specs/demo.md\n\n'
  printf '| M | Name | Exit criteria | Register | State | Note |\n|---|---|---|---|---|---|\n'
  printf '| M1 | One | done | docs/dagents/registers/m1.md | open | - |\n'
} > "$D/roadmap.md"
git -C "$REPO" add -A && git -C "$REPO" commit -qm init
HEAD7=$(git -C "$REPO" rev-parse --short HEAD)
ledger() { # ledger NAME LINE… — the plan's ledger
  local f="$REPO/.dagents/sdd/$(basename "$(P "$1")" .md)/progress.md"
  mkdir -p "${f%/*}"
  { printf '# SDD ledger — plan: %s\n' "$(P "$1")"; shift; printf '%s\n' "$@"; } > "$f"
}
ledger resume 'Task 1: complete (commits a..b, unreviewed) — done: x' 'Task 2: implementer inline (assigned; base abc)'
ledger final 'Task 1: complete (commits a..b) — x' 'Task 2: complete (commits b..c) — x' 'Task 3: complete (commits c..d) — x'
ledger finishing 'Task 1: complete (commits a..b) — x' 'Task 2: complete (commits b..c) — x' 'Task 3: complete (commits c..d) — x' \
  "Final review: clean (commits a..$HEAD7)"
git -C "$REPO" commit -q --allow-empty -m later
ledger stale 'Task 1: complete (commits a..b) — x' 'Task 2: complete (commits b..c) — x' 'Task 3: complete (commits c..d) — x' \
  "Final review: clean (commits a..$HEAD7)"
ledger blocked 'Task 1: complete (commits a..b) — x' 'Task 2: BLOCKED — ruling seat — pick the schema - or keep it'
for p in held group grouped escalated assigned pending; do plan_file "2026-11-2${#p}-$p"; done
ledger held 'Task 1: complete (commits a..b) — x' 'Task 2: awaiting group review'
ledger group 'Task 1: awaiting group review' 'Task 2: awaiting group review' 'Task 3: awaiting group review'
ledger grouped 'Task 1: awaiting group review' 'Task 2: awaiting group review' 'Group 1-2: review round 1/2 (Task 1: 2 open; Task 2: clean)'
ledger escalated 'Task 1: escalated inline -> subagent — too large' 'Task 1: complete (commits a..b) — x'
ledger assigned 'Task 1: implementer sonnet (assigned; base abc)'
ledger pending 'Task 1: implementer codex (assigned; base abc; thread pending)'
# A linked worktree for --launch-in, and a finish record choosing keep.
git -C "$REPO" worktree add -q -b feature "$REPO/.wt/feature"
WT="$REPO/.wt/feature"
mkdir -p "$REPO/.dagents/sdd/$(basename "$(P kept)" .md)"
printf '{"action":"keep","base":"main"}\n' > "$REPO/.dagents/sdd/$(basename "$(P kept)" .md)/finish.json"

S1=a1111111-0000-0000-0000-000000000000
S2=b2222222-0000-0000-0000-000000000000
CALL_ENV=()

# tree_dump — every file under the repository (its git objects aside) and
# HOME, path then bytes.
tree_dump() {
  local d f
  for d in "$REPO" "$HOME"; do
    while IFS= read -r -d '' f; do
      case $f in */.git/objects/*) continue ;; esac
      printf '== %s\n' "$f"
      cat "$f"
    done < <(find "$d" -type f -print0 | LC_ALL=C sort -z)
  done
}

# side IMPL DIR ARG… — one call under the probe: stdout, stderr and exit in
# $TMP/{out,err,rc}.IMPL, its node starts in starts_IMPL.
side() {
  local impl=$1 dir=$2
  shift 2
  : > "$TMP/node-starts"
  (cd "$dir" && env ${CALL_ENV[@]+"${CALL_ENV[@]}"} PATH="$PROBE_PATH" DAGENTS_IMPL=$impl bash "$NS" "$@" > "$TMP/out.$impl" 2> "$TMP/err.$impl")
  printf '%s' "$?" > "$TMP/rc.$impl"
  printf -v "starts_$impl" '%s' "$(grep -c . "$TMP/node-starts")"
}

# differ NAME DIR ARG… — the shell and node give the same stdout, stderr and
# exit, neither changes a file, and node starts once.
differ() {
  tree_dump > "$TMP/files.before"
  side sh "${@:2}"
  tree_dump > "$TMP/files.sh"
  side node "${@:2}"
  tree_dump > "$TMP/files.node"
  same "$1: stdout" "$TMP/out.node" "$TMP/out.sh"
  same "$1: stderr" "$TMP/err.node" "$TMP/err.sh"
  same "$1: exit" "$TMP/rc.node" "$TMP/rc.sh"
  same "$1: the shell changes no file" "$TMP/files.sh" "$TMP/files.before"
  same "$1: node changes no file" "$TMP/files.node" "$TMP/files.before"
  check "$1: one node start" "$starts_node" 1
  check "$1: the shell starts no node" "$starts_sh" 0
}

for mode in --print --target; do
  differ "$mode start" "$REPO" "$mode" "$(P start)"
  differ "$mode resume" "$REPO" "$mode" "$(P resume)"
  differ "$mode final review" "$REPO" "$mode" "$(P final)"
  differ "$mode finishing" "$REPO" "$mode" "$(P finishing)"
  differ "$mode stale review" "$REPO" "$mode" "$(P stale)"
  differ "$mode blocked" "$REPO" "$mode" "$(P blocked)"
  differ "$mode kept" "$REPO" "$mode" --kept "$(P kept)"
  differ "$mode complete" "$REPO" "$mode" --complete "$(P start)"
  differ "$mode complete, from completed.md" "$REPO" "$mode" "$(P done)"
  differ "$mode complete, next sub-project" "$REPO" "$mode" --complete "$(P sub)"
  differ "$mode complete, last sub-project" "$REPO" "$mode" --complete "$(P last)"
  differ "$mode complete with --launch-in" "$WT" "$mode" --complete --launch-in "$WT" "$(P start)"
  differ "$mode kept with --launch-in" "$REPO" "$mode" --kept --launch-in "$WT" "$(P kept)"
  differ "$mode codex plan" "$REPO" "$mode" "$(P codex)"
  differ "$mode held for group review" "$REPO" "$mode" "$(P held)"
  differ "$mode held group first" "$REPO" "$mode" "$(P group)"
  differ "$mode group in its fix rounds" "$REPO" "$mode" "$(P grouped)"
  differ "$mode escalated" "$REPO" "$mode" "$(P escalated)"
  differ "$mode assigned to an agent" "$REPO" "$mode" "$(P assigned)"
  differ "$mode thread pending" "$REPO" "$mode" "$(P pending)"
  differ "$mode draft" "$REPO" "$mode" --draft docs/dagents/specs/draft.md --next "Write the plan"
  differ "$mode from a linked worktree" "$WT" "$mode" "$(P start)"
  CALL_ENV=(CLAUDE_CODE_SESSION_ID=$S1)
  differ "$mode adhoc" "$REPO" "$mode" --adhoc --phase build --next "Finish the list"
  differ "$mode adhoc, codex host" "$REPO" --host codex "$mode" --adhoc --phase design --next "Write it!"
  differ "$mode project" "$REPO" "$mode" --project
  CALL_ENV=()
  differ "$mode adhoc --key" "$REPO" "$mode" --key adhoc-0123abcd --adhoc --phase build --next "Go"
  differ "$mode usage: --key with a plan" "$REPO" "$mode" --key adhoc-0123abcd "$(P start)"
  differ "$mode usage: no plan" "$REPO" "$mode"
  differ "$mode missing plan" "$REPO" "$mode" docs/dagents/plans/nope.md
  differ "$mode outside a repository" "$TMP" "$mode" --project
done
differ "--print --launch-in outside the repository is usage" "$REPO" --print --complete --launch-in "$TMP" "$(P start)"
differ "--target --handoff is usage" "$REPO" --target --handoff x.md

# --- --target: a live session's claim on the key refuses ---
CLAIMS="$REPO/.dagents/handoff/claims"
mkdir -p "$CLAIMS" "$HOME/.claude/dagents/sessions/cockpit"
printf 'session=%s\nat=%s\n' "$S2" $((NOW - 7200)) > "$CLAIMS/$(basename "$(P start)" .md)"
printf '%s\n' "$NOW" > "$HOME/.claude/dagents/sessions/cockpit/$(printf '%s' "$S2" | tr -c 'A-Za-z0-9' '-')"
differ "--target: a live claim exits 7" "$REPO" --target "$(P start)"
CALL_ENV=(CLAUDE_CODE_SESSION_ID=$S2)
differ "--target: this session's own claim" "$REPO" --target "$(P start)"
CALL_ENV=()
rm -rf "$CLAIMS" "$HOME/.claude"

# --- --print --handoff FILE: every marker kind, written by the shell ---
write_handoff() { # write_handoff ARG… — a handoff the shell writes, as session S1
  (cd "$REPO" && CLAUDE_CODE_SESSION_ID=$S1 DAGENTS_IMPL=sh bash "$NS" "$@" >/dev/null 2>&1)
}
HO="$REPO/.dagents/handoff"
write_handoff "$(P resume)"
write_handoff "$(P final)"
write_handoff --draft docs/dagents/specs/draft.md --next "Write the plan"
write_handoff --adhoc --phase build --next "Finish the list"
write_handoff --kept "$(P resume)"
for f in "$HO"/*.md; do
  differ "--print --handoff $(basename "$f")" "$REPO" --print --handoff "$f"
done
differ "--print --handoff, relative path" "$REPO" --print --handoff ".dagents/handoff/$(basename "$(P final)")"
differ "--print --handoff, host codex" "$REPO" --host codex --print --handoff "$HO/$(basename "$(P final)")"
mk_handoff() { # mk_handoff NAME MARKER — a handoff holding a block and MARKER
  printf '# Handoff\n\n## Notes\n\nkeep\n\n## Next session\n\n**Status:** Plan x: 1 of 3 tasks complete\n**Next:** Resume.\n\n%s\n' "$2" > "$HO/$1.md"
}
mk_handoff complete "<!-- next-step: kind=complete key=complete session=- done=1 closed=0 subject=$(P start) at=$NOW -->"
mk_handoff complete-base "<!-- next-step: kind=complete base=main key=complete-base session=- done=1 closed=0 subject=$(P start) at=$NOW -->"
mk_handoff complete-nobase "<!-- next-step: kind=complete base=nosuch key=complete-nobase session=- done=1 closed=0 subject=$(P start) at=$NOW -->"
mk_handoff project "<!-- next-step: kind=project key=project session=- done=1 closed=0 subject=- at=$NOW -->"
mk_handoff kept-keep "<!-- next-step: kind=kept branch=feature choice=keep key=kept-keep session=- done=1 closed=0 subject=$(P kept) at=$NOW -->"
mk_handoff kept-gone "<!-- next-step: kind=kept branch=gone key=kept-gone session=- done=1 closed=0 subject=$(P resume) at=$NOW -->"
mk_handoff kept-detached "<!-- next-step: kind=kept branch=detached:$HEAD7 key=kept-detached session=- done=1 closed=0 subject=$(P resume) at=$NOW -->"
mk_handoff plan-done "<!-- next-step: kind=plan key=plan-done session=- done=1 closed=0 subject=$(P done) at=$NOW -->"
mk_handoff plan-noledger "<!-- next-step: kind=plan key=plan-noledger session=- done=1 closed=0 subject=$(P start) at=$NOW -->"
mk_handoff draft-gone "<!-- next-step: kind=draft key=draft-gone session=- done=1 closed=0 subject=docs/dagents/specs/nope.md at=$NOW -->"
mk_handoff draft-planned "<!-- next-step: kind=draft key=draft-planned session=- done=1 closed=0 subject=docs/dagents/specs/demo.md at=$NOW -->"
mk_handoff bad-counts "<!-- next-step: kind=plan key=x session=- done=x closed=0 subject=$(P start) at=$NOW -->"
mk_handoff bad-subject "<!-- next-step: kind=plan key=x session=- done=1 closed=0 subject=-x.md at=$NOW -->"
mk_handoff bad-kind "<!-- next-step: kind=what key=x session=- done=1 closed=0 subject=- at=$NOW -->"
mk_handoff no-marker ""
touch -t 202001020304 "$HO/no-marker.md"
printf '# Handoff\n\n## Notes\n\nnothing here\n' > "$HO/no-section.md"
for f in complete complete-base complete-nobase project kept-keep kept-gone kept-detached plan-done plan-noledger draft-gone \
  draft-planned bad-counts bad-subject bad-kind no-marker no-section missing; do
  differ "--print --handoff $f" "$REPO" --print --handoff "$HO/$f.md"
done

# --- without node ---
NONODE_PATH=$(nonode_path)
out=$(cd "$REPO" && PATH="$NONODE_PATH" bash "$NS" --print "$(P start)" 2> "$TMP/err.nonode")
check "no node: exit 2" "$?" 2
check "no node: stdout names it" "$out" "next-step: node is required but not on PATH"
check "no node: stderr names it" "$(cat "$TMP/err.nonode")" "next-step: node is required but not on PATH"
out=$(cd "$REPO" && PATH="$NONODE_PATH" DAGENTS_IMPL=sh bash "$NS" --print "$(P start)" 2>/dev/null)
check "no node, DAGENTS_IMPL=sh: the shell prints the block" "$(head -n 1 <<<"$out")" "## Next session"
# An option's value is not a mode flag: --notes --print names a notes file,
# so the call is a write, refused for the missing file, not a print.
: > "$TMP/node-starts"
out=$(cd "$REPO" && PATH="$PROBE_PATH" CLAUDE_CODE_SESSION_ID=$S1 bash "$NS" --notes --print "$(P start)" 2>/dev/null)
check "--notes --print: the value is no mode flag, a write refused for its notes" "$out" "next-step: no notes file at $(cd "$REPO" && pwd)/--print"
check "--notes --print: one node start" "$(grep -c . "$TMP/node-starts")" 1
# Without a session id --target mints a key.
out=$(cd "$REPO" && PATH="$PROBE_PATH" bash "$NS" --target --project 2>&1)
check "--target --project without a session mints an adhoc key" "$(grep -cE "/\.dagents/handoff/adhoc-[0-9a-f]{8}\.md$" <<<"$out")" 1

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
