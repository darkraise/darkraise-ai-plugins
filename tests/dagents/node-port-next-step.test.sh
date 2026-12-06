#!/usr/bin/env bash
# The Node port of next-step's writing modes: each call runs once through the
# shell and once through node from the same files, and both print the same,
# exit the same and leave the same files: the handoff and its marker, the
# notes, the claims, the turn record and the finish records.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NS="$HERE/../../plugins/dagents/scripts/next-step"
HANDOFF="$HERE/../../plugins/dagents/scripts/handoff"
. "$HERE/fixtures/in-flight-live.sh"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
same() { # same <name> <file> <want file> — byte for byte
  if cmp -s "$2" "$3"; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n' "$1"; diff "$3" "$2" | head -n 20 | sed 's/^/       /'; fail=$((fail + 1)); fi
}

command -v node >/dev/null 2>&1 || { echo "node-port-next-step tests: node is required but not on PATH" >&2; exit 2; }
command -v jq >/dev/null 2>&1 || { echo "node-port-next-step tests: jq is required" >&2; exit 2; }
TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
path_entry() { if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1 DAGENTS_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DAGENTS_IMPL DAGENTS_FLOCK DAGENTS_NODE_VERSION_FOR_TEST DAGENTS_CORE_DIR_FOR_TEST DAGENTS_NEXT_STEP_HANDOFF \
  DAGENTS_PAUSE_AT DAGENTS_PAUSE_DIR DAGENTS_FAIL_AT CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_PROJECT_DIR DR_LOCK_TENTHS
unset CLAUDE_CODE_SESSION_ID
unset AR_SESSION AR_VERSION_CHECKED AR_RUN_FILE AR_RUN_FILE_SESSION AR_RESOLVE AR_LOCK_PRIMARY
NOW=1700000000
export DAGENTS_NOW=$NOW

# The Node-start probe: a node on PATH that records each start by the
# command entry.mjs runs (auto-run, next-step), then runs node.
REAL_NODE=$(command -v node)
mkdir -p "$TMP/probe"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "${2:-}" >> %q\nexec %q "$@"\n' "$TMP/node-starts" "$REAL_NODE" > "$TMP/probe/node"
chmod +x "$TMP/probe/node"
PROBE_PATH="$(path_entry "$TMP/probe"):$PATH"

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

# tree_dump — every file under the repository (git's own files aside, its
# locks kept) and HOME, path then bytes, ordered by path.
tree_dump() {
  local d f
  for d in "$REPO" "$HOME"; do
    while IFS= read -r -d '' f; do
      case $f in */.git/dagents/*) ;; */.git/*) continue ;; esac
      printf '== %s\n' "$f"
      cat "$f"
    done < <(find "$d" \( -type f -o -type l \) -print0 | LC_ALL=C sort -z)
  done
}
snapshot() { # snapshot — copy the repository and HOME aside
  rm -rf "$TMP/snap"
  mkdir -p "$TMP/snap"
  cp -Rp "$REPO" "$TMP/snap/repo"
  cp -Rp "$HOME" "$TMP/snap/home"
}
restore() { # restore — put the copies back
  rm -rf "$REPO" 2>/dev/null || rm -rf "$REPO"
  rm -rf "$HOME" 2>/dev/null || rm -rf "$HOME"
  cp -Rp "$TMP/snap/repo" "$REPO"
  cp -Rp "$TMP/snap/home" "$HOME"
}

# side IMPL DIR ARG… — one call under the probe: stdout, stderr and exit in
# $TMP/{out,err,rc}.IMPL, its node starts in starts_IMPL.
side() {
  local impl=$1 dir=$2
  shift 2
  : > "$TMP/node-starts"
  (cd "$dir" && env ${CALL_ENV[@]+"${CALL_ENV[@]}"} PATH="$PROBE_PATH" DAGENTS_IMPL=$impl bash "$NS" "$@" > "$TMP/out.$impl" 2> "$TMP/err.$impl")
  printf '%s' "$?" > "$TMP/rc.$impl"
  printf -v "starts_$impl" '%s' "$(tr '\n' ' ' < "$TMP/node-starts")"
}

# differ NAME DIR ARG… — the shell and node, each from the same files, give
# the same stdout, stderr, exit and files; node starts once and the shell
# never. Node's files are kept for the next case. want_rc names the exit both
# must give.
want_rc=0
differ() {
  snapshot
  side sh "${@:2}"
  tree_dump > "$TMP/files.sh"
  restore
  side node "${@:2}"
  tree_dump > "$TMP/files.node"
  same "$1: stdout" "$TMP/out.node" "$TMP/out.sh"
  same "$1: stderr" "$TMP/err.node" "$TMP/err.sh"
  same "$1: exit" "$TMP/rc.node" "$TMP/rc.sh"
  same "$1: files" "$TMP/files.node" "$TMP/files.sh"
  check "$1: exits $want_rc" "$(cat "$TMP/rc.node")" "$want_rc"
  check "$1: one node start, next-step's" "$starts_node" "next-step "
  check "$1: the shell starts no node" "$starts_sh" ""
  want_rc=0
}

# --- plain: a new handoff, then one with notes of its own ---
CALL_ENV=(CLAUDE_CODE_SESSION_ID=$S1)
differ "plain, new handoff" "$REPO" "$(P resume)"
check "plain: the handoff ends on its marker" \
  "$(tail -n 1 "$HO/$(K resume).md")" "<!-- next-step: kind=plan key=$(K resume) session=$S1 done=1 closed=1 subject=$(P resume) at=$NOW -->"
check "plain: the turn record" "$(head -n 1 "$HOME/.claude/dagents/sessions/turns/$(safe "$S1").next")" \
  "$(sed -n 's/^\*\*Status:\*\* /status=/p' "$TMP/out.node")"
printf '# Handoff\n\n## Notes\n\nmine\r\n\n## Next session\n\nold block\n<!-- next-step: kind=plan -->\n\n## After\n\nkept too\n' > "$HO/$(K resume).md"
differ "plain, notes kept and the block replaced" "$REPO" "$(P resume)"
printf '# Handoff\n\n## Notes only\n\nno block yet' > "$HO/$(K resume).md"
differ "plain, a handoff with no block gains one" "$REPO" "$(P resume)"

# --- --notes: the notes replace, the file goes ---
# Notes live under HOME, which each side gets back before it runs.
printf '# Mine\n\n## Done\n\n- a\r\n\n## Next session\n\nstale\n<!-- next-step: kind=x -->\n## Left\n\n- b\n\n \t\n\n' > "$HOME/notes.md"
differ "--notes" "$REPO" --notes "$HOME/notes.md" "$(P resume)"
check "--notes: the notes file is deleted" "$([ -e "$HOME/notes.md" ] && echo kept || echo deleted)" deleted
printf 'just one line' > "$REPO/notes-rel.md"
differ "--notes, a relative file" "$REPO" --notes notes-rel.md "$(P final)"
want_rc=2
differ "--notes, no such file" "$REPO" --notes "$TMP/nope.md" "$(P resume)"
want_rc=2
differ "--notes naming the handoff itself" "$REPO" --notes "$HO/$(K resume).md" "$(P resume)"

# --- --complete, --kept and --launch-in; the finish records ---
mkdir -p "$WT/.dagents/sdd"
printf '{"answer":"merge"}\n' > "$REPO/.dagents/sdd/finish.json"
printf '{"blocked":{"case":"x"},"action":"pr"}\n' > "$WT/.dagents/sdd/finish.json"
differ "--complete, the record removed and a blocked one kept" "$WT" --complete "$(P start)"
printf '[1]\n' > "$REPO/.dagents/sdd/finish.json"
printf '{"blocked":false}\n' > "$WT/.dagents/sdd/finish.json"
differ "--kept, a non-object and an unblocked record removed" "$WT" --kept "$(P kept)"
printf 'not json\n' > "$REPO/.dagents/sdd/finish.json"
differ "--kept, unparsable record removed" "$REPO" --kept "$(P kept)"
differ "--complete --launch-in" "$REPO" --complete --launch-in "$WT" "$(P start)"
differ "--kept --launch-in" "$REPO" --kept --launch-in "$WT" "$(P kept)"
differ "--complete of a plan with a next sub-project" "$REPO" --complete "$(P sub)"

# --- draft, adhoc, project, codex ---
differ "--draft" "$REPO" --draft docs/dagents/specs/draft.md --next "Write the plan"
differ "--adhoc" "$REPO" --adhoc --phase build --next "Finish the list"
differ "--adhoc, codex host" "$REPO" --host codex --adhoc --phase design --next "Write it!"
differ "--project" "$REPO" --project
differ "codex plan" "$REPO" "$(P codex)"
differ "held for group review" "$REPO" "$(P held)"
CALL_ENV=()
differ "--adhoc --key, no session" "$REPO" --key adhoc-0123abcd --adhoc --phase build --next "Go"
want_rc=2
differ "--adhoc with neither session nor key" "$REPO" --adhoc --phase build --next "Go"
differ "plain, no session: no turn record or claim" "$REPO" "$(P final)"

# --- supersede, release, consume ---
CALL_ENV=(CLAUDE_CODE_SESSION_ID=$S1)
printf '# Handoff\n\nstale copy\n' > "$WT/.dagents/handoff/$(K resume).md"
claim "$(K resume)" "$S1" 60
differ "a copy in another checkout is superseded, the claim released" "$REPO" "$(P resume)"
check "supersede: the other copy goes" "$(grep -c "^next-step: superseded .*/.wt/feature/.dagents/handoff/$(K resume).md$" "$TMP/err.node")" 1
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
differ "--notes consumes this session's finished claims, keeps unfinished ones" "$REPO" --notes "$HOME/notes.md" "$(P final)"
check "consume: the finished plan's handoff" "$(grep -c "^next-step: consumed .*/$(K done).md (claimed by this session)$" "$TMP/err.node")" 1
check "consume: the plan in flight is kept" "$(grep -c "^next-step: kept .*/$(K resume).md (released)$" "$TMP/err.node")" 1
check "consume: the unplanned draft is kept" "$(grep -c "^next-step: kept .*/draft.md (released)$" "$TMP/err.node")" 1
check "consume: another session's claim stays" "$(ls "$CLAIMS" | tr '\n' ' ')" "other "
claim "$(K resume)" "$S1" 60
differ "without --notes the claimed handoffs are kept, the claims released" "$REPO" "$(P final)"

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
differ "--complete, terminal: copies removed, notes deleted" "$REPO" --notes "$HOME/notes.md" --complete "$(P done)"
check "--complete, terminal: Next is Nothing" "$(grep -c '^\*\*Next:\*\* Nothing — ' "$TMP/out.node")" 1
check "--complete, terminal: no copy of the key is left" "$(ls "$HO/$(K done).md" "$WT/.dagents/handoff/$(K done).md" 2>/dev/null | grep -c .)" 0
differ "--project, terminal: the adhoc handoff stays" "$REPO" --project
check "--project, terminal: Next is Nothing" "$(grep -c '^\*\*Next:\*\* Nothing — ' "$TMP/out.node")" 1
CALL_ENV=()

# --- refusals: a live claim, background work ---
claim "$(K final)" "$S2" 7200
beat "$S2"
want_rc=7
differ "another live session's claim exits 7" "$REPO" "$(P final)"
check "a live claim: the holder is named" "$(grep -c "^next-step: handoff $(K final) is held by b2222222 (live, claimed 2h ago)$" "$TMP/err.node")" 1
CALL_ENV=(CLAUDE_CODE_SESSION_ID=$S2)
differ "this session's own claim writes" "$REPO" "$(P final)"
inflight_live "$S3"
CALL_ENV=(CLAUDE_CODE_SESSION_ID=$S3)
want_rc=5
differ "background work running exits 5" "$REPO" "$(P resume)"
check "background work: the list is printed first" "$(head -n 1 "$TMP/out.node")" "in-flight: 1 background launch(es) still running:"
want_rc=0
differ "--print with background work running" "$REPO" --print "$(P resume)"
CALL_ENV=()

# --- the handoff's lock: a note written during the merge is kept ---
CALL_ENV=(CLAUDE_CODE_SESSION_ID=$S1)
for impl in sh node; do
  printf '# Handoff\n\n## Notes\n\nfirst\n\n## Next session\n\nold\n' > "$HO/$(K resume).md"
  rm -rf "$TMP/pause"
  mkdir -p "$TMP/pause"
  (cd "$REPO" && CLAUDE_CODE_SESSION_ID=$S1 DAGENTS_IMPL=$impl DAGENTS_PAUSE_AT=ns-handoff-locked DAGENTS_PAUSE_DIR="$TMP/pause" \
    bash "$NS" "$(P resume)" > /dev/null 2>&1) &
  writer=$!
  for ((i = 0; i < 300; i++)); do [ -e "$TMP/pause/ns-handoff-locked.reached" ] && break; sleep 0.05; done
  check "$impl: the write pauses under the handoff's lock" "$([ -e "$TMP/pause/ns-handoff-locked.reached" ] && echo yes)" yes
  (cd "$REPO" && . "$HERE/../../plugins/dagents/scripts/lib/lock.sh" \
    && dr_locked "$(dr_lock_base "$HO/$(K resume).md")" sh -c 'printf "late note\n" >> "$1"' _ "$HO/$(K resume).md") 2> "$TMP/late.err" &
  late=$!
  sleep 0.3
  touch "$TMP/pause/ns-handoff-locked.go"
  wait "$writer"
  wait "$late"
  late_rc=$?
  # A wait that ran out exits 1 naming the lock; a lock taken from a live
  # holder exits 0, and the holder's merge then drops the note.
  check "$impl: the late writer gets the lock" "$late_rc$(sed 's/^/ /' "$TMP/late.err" | tr -d '\n')" 0
  check "$impl: the late note is kept once" "$(grep -c '^late note$' "$HO/$(K resume).md")" 1
  check "$impl: the late note is written after the merge" "$(tail -n 1 "$HO/$(K resume).md")" "late note"
  check "$impl: one Next session block" "$(grep -c '^## Next session' "$HO/$(K resume).md")" 1
done
CALL_ENV=()

# --- a Node next-step and a shell handoff claim race on one key ---
rm -rf "$CLAIMS"
mkdir -p "$CLAIMS"
beat "$S2"
for first in node claim; do
  rm -rf "$TMP/pause" "$CLAIMS/$(K final)"
  mkdir -p "$TMP/pause"
  if [ "$first" = node ]; then
    # node holds the claims lock; the shell claim of S2 waits on it.
    (cd "$REPO" && PATH="$PROBE_PATH" CLAUDE_CODE_SESSION_ID=$S1 DAGENTS_IMPL=node DAGENTS_PAUSE_AT=lock-held DAGENTS_PAUSE_DIR="$TMP/pause" \
      bash "$NS" "$(P final)" > "$TMP/race.ns" 2>&1; printf '%s' "$?" > "$TMP/race.ns.rc") &
  else
    (cd "$REPO" && CLAUDE_CODE_SESSION_ID=$S2 DAGENTS_PAUSE_AT=lock-held DAGENTS_PAUSE_DIR="$TMP/pause" \
      bash "$HANDOFF" claim "$HO/$(K final).md" > "$TMP/race.claim" 2>&1; printf '%s' "$?" > "$TMP/race.claim.rc") &
  fi
  holder=$!
  for ((i = 0; i < 300; i++)); do [ -e "$TMP/pause/lock-held.reached" ] && break; sleep 0.05; done
  check "race, $first first: it holds the claims lock" "$([ -e "$TMP/pause/lock-held.reached" ] && echo yes)" yes
  if [ "$first" = node ]; then
    (cd "$REPO" && CLAUDE_CODE_SESSION_ID=$S2 bash "$HANDOFF" claim "$HO/$(K final).md" > "$TMP/race.claim" 2>&1; printf '%s' "$?" > "$TMP/race.claim.rc") &
  else
    (cd "$REPO" && PATH="$PROBE_PATH" CLAUDE_CODE_SESSION_ID=$S1 DAGENTS_IMPL=node bash "$NS" "$(P final)" > "$TMP/race.ns" 2>&1; printf '%s' "$?" > "$TMP/race.ns.rc") &
  fi
  second=$!
  sleep 0.5
  touch "$TMP/pause/lock-held.go"
  wait "$holder"
  wait "$second"
  check "race, $first first: S2's claim stands" "$(sed -n 's/^session=//p' "$CLAIMS/$(K final)")" "$S2"
  check "race, $first first: the claim exits 0" "$(cat "$TMP/race.claim.rc")" 0
  if [ "$first" = node ]; then
    check "race, node first: next-step wrote" "$(cat "$TMP/race.ns.rc")" 0
  else
    check "race, claim first: next-step refuses the held key" "$(cat "$TMP/race.ns.rc")" 7
  fi
done

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
