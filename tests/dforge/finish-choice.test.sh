#!/usr/bin/env bash
# finish-choice keeps the finish action chosen before execution; finishing
# carries it out at once and records that it did, so it is never re-run.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$HERE/../../plugins/dforge/scripts/finish-choice"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
has() { # has <name> <haystack> <needle>
  if grep -qF -- "$3" <<<"$2"; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       missing: [%s]\n       in: [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
# finish-choice reads ~/.dforge/config.json; a temporary home keeps the real one out.
export HOME="$TMP/home"
mkdir -p "$HOME"
export GIT_CONFIG_NOSYSTEM=1 TZ=UTC
# A no-plan record names the session that wrote it; the host's must not leak in.
unset CLAUDE_CODE_SESSION_ID CODEX_THREAD_ID CODEX_SESSION_ID
# The temporary home holds no identity, and a CI runner's account has no name for git to fall back on.
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
git init -q "$TMP/repo"
cd "$TMP/repo"
mkdir -p docs/plans && printf '# Plan\n' > docs/plans/p.md
fc() { bash "$SCRIPT" "$@"; }
T0=1760000000

# Read-only startup in an untouched plan and after a ledger has been opened.
printf '# Plan\n' > docs/plans/resumed.md
native_fc() { CODEX_THREAD_ID=finish-fixture DFORGE_CODEX_FINISH_ACTION=merge fc "$@" --plan docs/plans/resumed.md; }
native_fc peek >/dev/null 2>&1
check "peek: an absent record exits 3" "$?" "3"
check "peek: creates no state on an empty checkout" "$([ -e .dforge ] && echo state || echo clean)" "clean"
mkdir -p .dforge/sdd/resumed
printf '# SDD ledger — plan: docs/plans/resumed.md\n' > .dforge/sdd/resumed/progress.md
native_fc get >/dev/null 2>&1
check "resumed get: the current default cannot choose the finish" "$?" "3"
check "resumed next: a missing choice routes to the menu" "$(native_fc next)" "menu"
check "resumed next: no record seeded" "$([ -f .dforge/sdd/resumed/finish.json ] && echo seeded || echo absent)" "absent"
native_fc set pr --base main >/dev/null
check "peek: prints the recorded decision verbatim" "$(native_fc peek)" "$(cat .dforge/sdd/resumed/finish.json)"

# --- a plan run ---
FINISH_CHOICE_NOW=$T0 fc set pr --base main --plan docs/plans/p.md >/dev/null
file=".dforge/sdd/p/finish.json"
check "set: beside the plan's ledger" "$(jq -r '[.action, .base, .chosenAt] | join(" ")' "$file")" "pr main $T0"
check "set: git-ignored" "$(git status --porcelain --untracked-files=all | grep -c dforge)" "0"
fc set later --plan docs/plans/p.md >/dev/null 2>&1
check "set: refuses an unknown action" "$?" "2"
check "get: prints the choice" "$(fc get --plan docs/plans/p.md | jq -r '[.action, .base] | join(" ")')" "pr main"

# --- finishing acts on it ---
fc answer later --plan docs/plans/p.md >/dev/null 2>&1
check "answer: refuses an unknown action" "$?" "2"
check "answer: prints nothing" "$(FINISH_CHOICE_NOW=$((T0 + 60)) fc answer pr --plan docs/plans/p.md)" ""
check "answer: recorded" "$(jq -r '[.answer, .answeredAt] | join(" ")' "$file")" "pr $((T0 + 60))"
check "answer: get shows it" "$(fc get --plan docs/plans/p.md | jq -r .answer)" "pr"

# --- the timer is gone ---
for cmd in arm "job cron-7" due; do
  fc $cmd --plan docs/plans/p.md >/dev/null 2>&1
  check "$cmd: no longer a command" "$?" "2"
done

# --- a file an older version armed still reads ---
mkdir -p .dforge/sdd/old && printf '# Plan\n' > docs/plans/old.md
printf '{"action":"merge","base":"main","chosenAt":%d,"armedAt":%d,"dueAt":%d,"job":"cron-8","firedAt":%d}\n' \
  "$T0" "$T0" "$((T0 + 1800))" "$((T0 + 1800))" > .dforge/sdd/old/finish.json
out=$(fc get --plan docs/plans/old.md)
check "old file: get exits 0" "$?" "0"
check "old file: the action and base read" "$(jq -r '[.action, .base] | join(" ")' <<<"$out")" "merge main"

# --- wait, and work without a plan ---
fc set wait >/dev/null
check "no plan: under .dforge/sdd" "$(jq -r .action .dforge/sdd/finish.json)" "wait"
git init -q "$TMP/linked"
mkdir -p "$TMP/linked/.dforge/sdd" "$TMP/outside"
ln -s "$TMP/outside/planted" "$TMP/linked/.dforge/sdd/.gitignore"
(cd "$TMP/linked" && fc set wait >/dev/null 2>&1)
check "no plan: a linked ignore is never written through" "$([ -e "$TMP/outside/planted" ] && echo yes || echo no)" "no"
printf '!keep\n' > .dforge/sdd/.gitignore
fc set wait >/dev/null
check "no plan: an existing ignore is kept" "$(cat .dforge/sdd/.gitignore)" '!keep'
printf '*\n' > .dforge/sdd/.gitignore
fc clear
fc get >/dev/null 2>&1
check "clear: nothing chosen" "$?" "3"

# --- the finishAction setting ---
mkdir -p "$HOME/.dforge" docs/plans
for name in s r w; do printf '# Plan\n' > "docs/plans/$name.md"; done
fc get --plan docs/plans/s.md >/dev/null 2>&1
check "setting ask: nothing chosen still exits 3" "$?" "3"
printf '{"finishAction":"merge"}\n' > "$HOME/.dforge/config.json"
out=$(FINISH_CHOICE_NOW=$T0 fc get --plan docs/plans/s.md)
check "setting: get exits 0" "$?" "0"
check "setting: get records the configured action" \
  "$(jq -r '[.action, (.base | tostring), .source, (.chosenAt | tostring)] | join(" ")' .dforge/sdd/s/finish.json)" "merge null setting $T0"
has "setting: get prints the choice" "$out" '"action": "merge"'
fc set keep --plan docs/plans/r.md >/dev/null
check "a recorded choice wins over the setting" "$(fc get --plan docs/plans/r.md | jq -r '[.action, (.source // "asked")] | join(" ")')" "keep asked"
printf '{"finishAction":"wait"}\n' > "$HOME/.dforge/config.json"
check "setting wait: recorded" "$(fc get --plan docs/plans/w.md | jq -r .action)" "wait"
rm -f "$HOME/.dforge/config.json"

# --- the spec's Finish line, which the spec review writes ---
mkdir -p docs/specs
spec_plan() { # spec_plan <name> <spec text> [Spec line value]: a plan citing its spec
  printf '%s' "$2" > "docs/specs/$1.md"
  printf '# Plan\n\n**Spec:** %s\n\n### Task 1: One\n' "${3:-\`docs/specs/$1.md\`}" > "docs/plans/$1.md"
}
spec_plan bare $'# S\n\n## Decisions\n\n1. Finish: "Ask at spec review" — the owner\'s words\n\nFinish: keep\n\n## Problem\n'
printf '{"finishAction":"merge"}\n' > "$HOME/.dforge/config.json"
out=$(FINISH_CHOICE_NOW=$T0 fc get --plan docs/plans/bare.md); status=$?
check "spec line: get exits 0" "$status" "0"
check "spec line: outranks the setting, recorded with its source" \
  "$(jq -r '[.action, (.base | tostring), .source, (.chosenAt | tostring)] | join(" ")' .dforge/sdd/bare/finish.json)" "keep null spec $T0"
has "spec line: get prints the choice" "$out" '"action": "keep"'
rm -f "$HOME/.dforge/config.json"
for pair in 'dash:-' 'star:*' 'number:6.'; do
  name="marker-${pair%%:*}" marker=${pair#*:}
  spec_plan "$name" "# S"$'\n\n'"## Decisions"$'\n\n'"$marker Finish: pr"$'\n'
  check "spec line after a '$marker' marker: a fresh record" "$([ -e ".dforge/sdd/$name/finish.json" ] && echo exists || echo none)" "none"
  check "spec line after a '$marker' marker" "$(fc get --plan "docs/plans/$name.md" | jq -r '[.action, .source] | join(" ")')" "pr spec"
  check "spec line after a '$marker' marker: recorded in its own workspace" "$(jq -r .source ".dforge/sdd/$name/finish.json")" "spec"
done
{ printf '# S\n\n## Decisions\n\nFinish: keep\n\n## Problem\n\n'; seq 1 200000 | sed 's/^/filler line /'; } > docs/specs/large.md
printf '# Plan\n\n**Spec:** `docs/specs/large.md`\n\n### Task 1: One\n' > docs/plans/large.md
out=$(fc get --plan docs/plans/large.md); status=$?
check "a long spec: the line is read and recorded" "$status:$(jq -r '[.action, .source] | join(" ")' <<<"$out")" "0:keep spec"
spec_plan crlf $'# S\r\n\r\n## Decisions\r\n\r\nFinish: merge\r\n'
check "spec line: CRLF line endings" "$(fc get --plan docs/plans/crlf.md | jq -r .action)" "merge"
spec_plan plain 'plain text'
fc set merge --plan docs/plans/plain.md >/dev/null
printf '# S\n\n## Decisions\n\nFinish: keep\n' > docs/specs/plain.md
check "a recorded choice outranks the spec line" "$(fc get --plan docs/plans/plain.md | jq -r '[.action, (.source // "asked")] | join(" ")')" "merge asked"
spec_plan none $'# S\n\n## Decisions\n\n1. Keep it small.\n'
fc get --plan docs/plans/none.md >/dev/null 2>&1
check "no spec line, setting ask: exit 3" "$?" "3"
printf '{"finishAction":"pr"}\n' > "$HOME/.dforge/config.json"
check "no spec line: the setting stands in" "$(fc get --plan docs/plans/none.md | jq -r '[.action, .source] | join(" ")')" "pr setting"
rm -f "$HOME/.dforge/config.json"
mkdir -p docs/dforge/specs
printf '# S\n\n## Decisions\n\nFinish: keep\n' > docs/dforge/specs/legacy.md
printf '# Plan\n\n**Spec:** docs/superpowers/specs/legacy.md\n\n### Task 1: One\n' > docs/plans/legacy.md
check "a spec cited under the pre-4.0 prefix is found" "$(fc get --plan docs/plans/legacy.md | jq -r '[.action, .source] | join(" ")')" "keep spec"
for case in outside fenced worded quoted; do
  case $case in
    outside) text=$'# S\n\n## Decisions\n\n1. Small.\n\n## Problem\n\nFinish: keep\n' ;;
    fenced) text=$'# S\n\n## Decisions\n\n```\nFinish: keep\n```\n' ;;
    worded) text=$'# S\n\n## Decisions\n\nFinish: keep it for review\n' ;;
    quoted) text=$'# S\n\n## Decisions\n\n3. Finish: "Ask at spec review"\n' ;;
  esac
  spec_plan "not-$case" "$text"
  fc get --plan "docs/plans/not-$case.md" >/dev/null 2>&1
  check "a Finish line $case is not read" "$?" "3"
done

# --- answer with nothing recorded creates the record (row 55) ---
rm -f .dforge/sdd/finish.json
FINISH_CHOICE_NOW=$T0 fc answer keep >/dev/null 2>&1; rc=$?
check "answer: no record still succeeds" "$rc:$(jq -r .answer .dforge/sdd/finish.json)" "0:keep"

# --- every write replaces the record, under its lock ---
ino() { stat -c %i "$1" 2>/dev/null || ls -i "$1" | awk '{ print $1 }'; }
before=$(ino "$file")
fc set keep --plan docs/plans/p.md >/dev/null
check "set: the record is replaced, never truncated" \
  "$([ "$(ino "$file")" != "$before" ] && echo replaced || echo truncated):$(jq -r .action "$file")" "replaced:keep"
printf '# Plan\n' > docs/plans/e.md; mkdir -p .dforge/sdd/e; : > .dforge/sdd/e/finish.json
before=$(ino .dforge/sdd/e/finish.json)
printf '{"finishAction":"pr"}\n' > "$HOME/.dforge/config.json"
fc get --plan docs/plans/e.md >/dev/null
check "setting: an empty record is replaced, never truncated" \
  "$([ "$(ino .dforge/sdd/e/finish.json)" != "$before" ] && echo replaced || echo truncated):$(jq -r .action .dforge/sdd/e/finish.json)" "replaced:pr"
# Counts flock calls: MSYS takes the lock directory, never flock.
if command -v flock >/dev/null 2>&1 && ! [[ ${OSTYPE-} == msys* || ${OSTYPE-} == cygwin* ]]; then
  printf '#!/usr/bin/env bash\nprintf "x\\n" >> "%s"\nexec flock "$@"\n' "$TMP/flock-calls" > "$TMP/flock-count"
  chmod +x "$TMP/flock-count"
  DFORGE_FLOCK="$TMP/flock-count" fc set keep --plan docs/plans/p.md >/dev/null
  check "set: runs under the record's lock" "$(cat "$TMP/flock-calls" 2>/dev/null | wc -l | tr -d ' ')" "1"
else
  printf "skip - set: runs under the record's lock: no flock, or MSYS\n"
fi
fc clear unexpected --plan docs/plans/p.md >/dev/null 2>&1; clear_rc=$?
rm -f .dforge/sdd/finish.json
fc get unexpected >/dev/null 2>&1; get_rc=$?
check "clear: an extra argument is a usage error" \
  "$clear_rc:$([ -e "$file" ] && echo kept || echo deleted):$get_rc:$([ -e .dforge/sdd/finish.json ] && echo created || echo none)" "2:kept:2:none"
rm -f "$HOME/.dforge/config.json"

# --- next: what finishing does now ---
rm -f "$HOME/.dforge/config.json"
np() { printf '# Plan\n' > "docs/plans/$1.md"; }
nx() { fc next --plan "docs/plans/$1.md"; }
rcs=""
np nt-none
out=$(nx nt-none); rcs+=$?
check "next table: nothing recorded is menu" "$out" "menu"
np nt-wait; fc set wait --plan docs/plans/nt-wait.md >/dev/null
out=$(nx nt-wait); rcs+=$?
check "next table: wait is menu" "$out" "menu"
np nt-merge; fc set merge --base main --plan docs/plans/nt-merge.md >/dev/null
out=$(nx nt-merge); rcs+=$?
check "next table: merge, then its base" "$out" $'merge\nbase main'
np nt-pr; fc set pr --plan docs/plans/nt-pr.md >/dev/null
out=$(nx nt-pr); rcs+=$?
check "next table: pr with no base line" "$out" "pr"
np nt-keep; fc set keep --plan docs/plans/nt-keep.md >/dev/null
out=$(nx nt-keep); rcs+=$?
check "next table: keep" "$out" "keep"
np nt-am; fc set merge --plan docs/plans/nt-am.md >/dev/null; fc answer merge --plan docs/plans/nt-am.md
out=$(nx nt-am); rcs+=$?
check "next table: an answered merge is menu" "$out" "menu"
np nt-ak; fc set keep --plan docs/plans/nt-ak.md >/dev/null; fc answer keep --plan docs/plans/nt-ak.md
out=$(nx nt-ak); rcs+=$?
check "next table: an answered keep is menu" "$out" "menu"
np nt-fired; mkdir -p .dforge/sdd/nt-fired
printf '{"action":"merge","base":"main","chosenAt":%d,"firedAt":%d}\n' "$T0" "$T0" > .dforge/sdd/nt-fired/finish.json
out=$(nx nt-fired); rcs+=$?
check "next table: a fired record is menu" "$out" "menu"
spec_plan nt-spec $'# S\n\n## Decisions\n\nFinish: pr\n'
out=$(nx nt-spec); rcs+=$?
check "next table: the spec's Finish line" "$out" "pr"
np nt-setting; printf '{"finishAction":"merge"}\n' > "$HOME/.dforge/config.json"
out=$(nx nt-setting); rcs+=$?
check "next table: the finishAction setting" "$out" "merge"
rm -f "$HOME/.dforge/config.json"
check "next table: every call exits 0" "$rcs" "0000000000"

# --- a blocker kept the choice from running ---
np nb; fc set merge --base main --plan docs/plans/nb.md >/dev/null
fc answer keep --blocked lock "the primary was held by run 1" --plan docs/plans/nb.md
check "next blocked: resumes the choice" "$(nx nb)" $'merge\nbase main\nblocked lock the primary was held by run 1'
fc answer keep --blocked staged "index" --plan docs/plans/nb.md
check "next blocked: a second blocker replaces the first" "$(nx nb)" $'merge\nbase main\nblocked staged index'
fc answer merge --plan docs/plans/nb.md
check "next blocked: a plain answer ends it" "$(nx nb):$(jq -r 'has("blocked")' .dforge/sdd/nb/finish.json)" "menu:false"

np br; fc set keep --plan docs/plans/br.md >/dev/null
cp .dforge/sdd/br/finish.json "$TMP/br-before"
fc answer keep --blocked lock "x" --plan docs/plans/br.md >/dev/null 2>&1; r1=$?
fc set merge --plan docs/plans/br.md >/dev/null
cp .dforge/sdd/br/finish.json "$TMP/br-merge"
fc answer keep --blocked nope "x" --plan docs/plans/br.md >/dev/null 2>&1; r2=$?
cmp -s .dforge/sdd/br/finish.json "$TMP/br-merge"; s2=$?
fc answer keep --blocked lock $'two\nlines' --plan docs/plans/br.md >/dev/null 2>&1; r3=$?
cmp -s .dforge/sdd/br/finish.json "$TMP/br-merge"; s3=$?
fc set keep --plan docs/plans/br.md >/dev/null
check "blocked refusals: a recorded keep, an unknown case, a line break" "$r1:$r2:$s2:$r3:$s3" "2:2:0:2:0"
fc answer keep --blocked lock "x" --plan docs/plans/br.md >/dev/null 2>&1
check "blocked refusals: the keep record is unchanged" "$(jq -r '[.action, (.answer | tostring), has("blocked")] | join(" ")' .dforge/sdd/br/finish.json)" "keep null false"

# --- the no-plan record of a blocked choice ---
git init -q -b w1 "$TMP/np"
git -C "$TMP/np" commit -q --allow-empty -m init
(
  cd "$TMP/np"
  fc set merge >/dev/null
  fc answer keep --blocked git "refused"
  err=$(fc clear 2>&1 >/dev/null); rc=$?
  check "no-plan blocked record: clear keeps it" "$rc:$err:$([ -s .dforge/sdd/finish.json ] && echo kept || echo gone)" \
    "0:finish-choice: kept the blocked record (git):kept"
  check "no-plan blocked record: next resumes it on its branch" "$(fc next)" $'merge\nblocked git refused'
  git switch -q -c w2
  check "no-plan blocked record: another branch is menu" "$(fc next)" "menu"
  printf '%s %s\n' "$pass" "$fail" > "$TMP/np-counts"
)
read -r np_pass np_fail < "$TMP/np-counts"; pass=$np_pass fail=$np_fail

# --- the plan's checkout ---
R="$TMP/pc"
git init -q -b main "$R"
mkdir -p "$R/docs/plans" && printf '# Plan\n' > "$R/docs/plans/p.md"
git -C "$R" add docs && git -C "$R" commit -q -m plan
git -C "$R" worktree add -q ../pc-wt -b wt
W=$(git -C "$TMP/pc-wt" rev-parse --show-toplevel)
mkdir -p "$W/.dforge/sdd/p" && printf '# SDD ledger — plan: docs/plans/p.md\n' > "$W/.dforge/sdd/p/progress.md"
printf '# Plan\n\n**Spec:** docs/primary-spec.md\n' > "$R/docs/plans/p.md"
printf '# Plan\n\n**Spec:** docs/feature-spec.md\n' > "$W/docs/plans/p.md"
printf '## Decisions\nFinish: merge\n' > "$R/docs/primary-spec.md"
printf '## Decisions\nFinish: pr\n' > "$R/docs/feature-spec.md"
printf '## Decisions\nFinish: keep\n' > "$W/docs/feature-spec.md"
check "resumed spec uses the execution checkout's plan and its spec" "$(cd "$R" && fc next --plan docs/plans/p.md)" "keep"
(cd "$R" && fc set merge --base main --plan docs/plans/p.md >/dev/null && fc answer keep --blocked git "refused" --plan docs/plans/p.md)
check "plan's checkout: the ledger's worktree holds the record" \
  "$(jq -r .action "$W/.dforge/sdd/p/finish.json" 2>/dev/null):$([ -e "$R/.dforge/sdd/p/finish.json" ] && echo primary || echo none)" "merge:none"
check "plan's checkout: next reads it there" "$(cd "$W" && fc next --plan docs/plans/p.md | head -1)" "merge"
rm -rf "$W/.dforge/sdd/p"
(cd "$W" && bash "$HERE/../../plugins/dforge/scripts/plan-worktree" mark --plan p >/dev/null)
(cd "$R" && fc set pr --plan docs/plans/p.md >/dev/null)
check "plan's checkout: a worktree made for the plan holds it" \
  "$(jq -r .action "$W/.dforge/sdd/p/finish.json" 2>/dev/null):$([ -e "$R/.dforge/sdd/p/finish.json" ] && echo primary || echo none)" "pr:none"
rm -f "$W/.dforge/sdd/worktree.json"
(cd "$R" && fc set keep --plan docs/plans/p.md >/dev/null)
check "plan's checkout: otherwise the primary holds it" "$(jq -r .action "$R/.dforge/sdd/p/finish.json" 2>/dev/null)" "keep"
R="$TMP/pc2"
git init -q -b main "$R"
mkdir -p "$R/docs/plans" && printf '# Plan\n' > "$R/docs/plans/p.md"
git -C "$R" add docs && git -C "$R" commit -q -m plan
git -C "$R" worktree add -q ../pc2-a -b a
git -C "$R" worktree add -q ../pc2-b -b b
for w in "$TMP/pc2-a" "$TMP/pc2-b"; do (cd "$w" && bash "$HERE/../../plugins/dforge/scripts/plan-worktree" mark --plan p >/dev/null); done
listed=$(git -C "$R" worktree list --porcelain | sed -n 's/^worktree //p' | sed -n '2,3p')
first=$(sed -n 1p <<<"$listed") second=$(sed -n 2p <<<"$listed")
(cd "$R" && fc set merge --plan docs/plans/p.md >/dev/null)
check "plan's checkout: of two worktrees made for the plan, the first listed holds it" \
  "$(jq -r .action "$first/.dforge/sdd/p/finish.json" 2>/dev/null):$([ -e "$second/.dforge/sdd/p/finish.json" ] && echo second || echo none)" "merge:none"
rm -rf "$first/.dforge/sdd/p"
mkdir -p "$second/.dforge/sdd/p" && printf '# SDD ledger — plan: docs/plans/p.md\n' > "$second/.dforge/sdd/p/progress.md"
(cd "$R" && fc set pr --plan docs/plans/p.md >/dev/null)
check "plan's checkout: the ledger wins over an earlier worktree's record" \
  "$(jq -r .action "$second/.dforge/sdd/p/finish.json" 2>/dev/null):$([ -e "$first/.dforge/sdd/p/finish.json" ] && echo first || echo none)" "pr:none"

# --- in a feature workspace or lane, off the workspace branch: merge into it ---
. "$HERE/fixtures/workspace.sh"
mkdir -p "$TMP/fw"
ws_repo "$TMP/fw/p"
FWP=$(git -C "$TMP/fw/p" rev-parse --show-toplevel)
FP=docs/dforge/plans/2026-11-29-data-gates.md
mkdir -p "$FWP/docs/dforge/plans"
printf '# Gates\n\n**Spec:** docs/dforge/specs/data-gates-design.md\n\n### Task 1: One\n\nBody.\n' > "$FWP/$FP"
printf '# Data gates\n\n## Decisions\n\nFinish: pr\n' > "$FWP/docs/dforge/specs/data-gates-design.md"
printf '.dforge/\n' > "$FWP/.gitignore"
git -C "$FWP" add -A && git -C "$FWP" commit -qm plan
git -C "$FWP" worktree add -q -b feat/data ../p-data
FWS=$(git -C "$TMP/fw/p-data" rev-parse --show-toplevel)
ws_hand "$FWS" docs/dforge/registers/2026-11-28-data-programme.md
git -C "$FWS" switch -q -c plan/x
FREC="$FWS/.dforge/sdd/2026-11-29-data-gates/finish.json"
wfc() { (cd "$1" && shift && bash "$SCRIPT" "$@"); }
WANT=$'merge\nbase feat/data'
rm -f "$FREC"; wfc "$FWS" set pr --plan "$FP" >/dev/null
check "A5: off the workspace branch prints merge and the workspace base — an unanswered pr" "$(wfc "$FWS" next --plan "$FP")" "$WANT"
check "A5: off the workspace branch prints merge and the workspace base — the record is rewritten" \
  "$(jq -r '[.action, .base, .source] | join(" ")' "$FREC")" "merge feat/data workspace"
rm -f "$FREC"; wfc "$FWS" set keep --plan "$FP" >/dev/null
check "A5: off the workspace branch prints merge and the workspace base — an unanswered keep" "$(wfc "$FWS" next --plan "$FP")" "$WANT"
rm -f "$FREC"; mkdir -p "$TMP/nomktemp" && printf '#!/usr/bin/env bash\nexit 1\n' > "$TMP/nomktemp/mktemp" && chmod +x "$TMP/nomktemp/mktemp"
out=$(cd "$FWS" && PATH="$TMP/nomktemp:$PATH" bash "$SCRIPT" next --plan "$FP" 2>"$TMP/nomktemp.err"); rc=$?
check "A5: off the workspace branch prints merge and the workspace base — a record it cannot write" \
  "$rc:$out:$(grep -c 'cannot record the workspace merge' "$TMP/nomktemp.err")" "0:$WANT:1"
rm -f "$FREC"; mkdir -p "$HOME/.dforge"; printf '{"finishAction":"pr"}\n' > "$HOME/.dforge/config.json"
check "A5: off the workspace branch prints merge and the workspace base — no record, Finish: pr and finishAction=pr" \
  "$(env -u DFORGE_NO_SETTINGS bash -c 'cd "$1" && shift && bash "$@"' _ "$FWS" "$SCRIPT" next --plan "$FP")" "$WANT"
rm -f "$HOME/.dforge/config.json"
rm -f "$FREC"; wfc "$FWS" set pr --plan "$FP" >/dev/null; wfc "$FWS" answer pr --plan "$FP" >/dev/null
check "A5: answered and blocked records keep today's output — answered" "$(wfc "$FWS" next --plan "$FP")" "menu"
rm -f "$FREC"; wfc "$FWS" set merge --base feat/data --plan "$FP" >/dev/null
wfc "$FWS" answer merge --blocked lock "held" --plan "$FP" >/dev/null
check "A5: answered and blocked records keep today's output — blocked" "$(wfc "$FWS" next --plan "$FP")" $'merge\nbase feat/data\nblocked lock held'
git -C "$FWS" switch -q feat/data
rm -f "$FREC"; wfc "$FWS" set pr --plan "$FP" >/dev/null
check "A5: on the workspace branch the output is today's" "$(wfc "$FWS" next --plan "$FP")" "pr"

FLANE=$(ws_lane_hand "$FWS" "$FP")
wfc "$FLANE" set pr --plan "$FP" >/dev/null
check "A5: off the workspace branch prints merge and the workspace base — a lane with a recorded pr" "$(wfc "$FLANE" next --plan "$FP")" "$WANT"
wfc "$FLANE" answer keep --blocked workspace-busy "workspace busy: plan Q has an unfinished ledger" --plan "$FP" >/dev/null 2>&1
check "workspace-busy: a lane keeps its branch with the new case" \
  "$?:$(jq -r '.blocked.case // empty' "$FLANE/.dforge/sdd/2026-11-29-data-gates/finish.json" 2>/dev/null)" "0:workspace-busy"

git init -q "$TMP/sess"
cd "$TMP/sess" || exit 1
CLAUDE_CODE_SESSION_ID=S0 fc set pr >/dev/null
check "A8: a no-plan write records the session" "$(jq -r '.session // "none"' .dforge/sdd/finish.json)" "S0"
fc answer keep >/dev/null
check "A8: a no-plan write with no session drops the key" "$(jq -r 'has("session")' .dforge/sdd/finish.json)" "false"

# --- A12/A13: a no-plan record another live session owns is left alone ---
git init -q "$TMP/own"
cd "$TMP/own" || exit 1
mkdir -p .dforge/sdd
OWNF="$(git rev-parse --show-toplevel | tr -d '\r')/.dforge/sdd/finish.json"
OREC=.dforge/sdd/finish.json
beat_a() { mkdir -p "$HOME/.claude/dforge/sessions/cockpit"; printf '%s\n' "$1" > "$HOME/.claude/dforge/sessions/cockpit/S-A"; }
REC_A='{"action":"merge","base":null,"chosenAt":1,"session":"S-A"}'
REC_AB='{"action":"merge","base":null,"chosenAt":1,"session":"S-A","answer":"keep","answeredAt":2,"blocked":{"case":"lock","reason":"held","branch":"main"}}'
same_rec() { cmp -s "$OREC" "$TMP/own.json" && echo same || echo changed; }
for row in "fresh S-B" "unreadable S-B" "fresh -"; do
  read -r how me <<<"$row"
  [ "$me" != - ] || me=""
  if [ "$how" = fresh ]; then beat_a "$(date +%s)"; else beat_a x; fi
  for rec in "$REC_A" "$REC_AB"; do
    kind=open; [ "$rec" = "$REC_A" ] || kind=blocked
    printf '%s\n' "$rec" > "$OREC"; cp "$OREC" "$TMP/own.json"
    for args in "set pr" "get" "answer merge" "answer keep --blocked lock x" "clear"; do
      # shellcheck disable=SC2086
      err=$(CLAUDE_CODE_SESSION_ID=$me fc $args 2>&1 >/dev/null); rc=$?
      check "A12: $args on a $kind record of S-A ($how beat, caller ${me:-unset}) exits 4 and names the owner" \
        "$rc:$err" "4:finish-choice: the no-plan record $OWNF belongs to live session S-A"
      check "A12: $args on a $kind record of S-A ($how beat, caller ${me:-unset}) leaves it" "$(same_rec)" "same"
    done
    out=$(CLAUDE_CODE_SESSION_ID=$me fc next); rc=$?
    check "A12: next on a $kind record of S-A ($how beat, caller ${me:-unset}) prints menu and the owner" "$rc:$out" $'0:menu\nowner S-A'
    check "A12: next on a $kind record of S-A ($how beat, caller ${me:-unset}) leaves it" "$(same_rec)" "same"
  done
done

# In a lane off the workspace branch, next prints the workspace merge and
# leaves another live session's open no-plan record as it was.
beat_a "$(date +%s)"
LREC="$(git -C "$FLANE" rev-parse --show-toplevel | tr -d '\r')/.dforge/sdd/finish.json"
(cd "$FLANE" && CLAUDE_CODE_SESSION_ID=S-A bash "$SCRIPT" set pr >/dev/null)
cp "$LREC" "$TMP/lane.json"
out=$(cd "$FLANE" && CLAUDE_CODE_SESSION_ID=S-B bash "$SCRIPT" next); rc=$?
check "A12: next in a lane on an open record of S-A prints the workspace merge" "$rc:$out" "0:$WANT"
check "A12: next in a lane on an open record of S-A leaves it" "$(cmp -s "$LREC" "$TMP/lane.json" && echo same || echo changed):$(jq -r .session "$LREC")" "same:S-A"

# Records with no session, the caller's own, and a gone session's read and
# write as before.
beat_a 1000
for rec in '{"action":"merge","base":null,"chosenAt":1}' '{"action":"merge","base":null,"chosenAt":1,"session":"S-B"}' "$REC_A"; do
  name=$(jq -r '.session // "no session"' <<<"$rec")
  printf '%s\n' "$rec" > "$OREC"
  out=$(CLAUDE_CODE_SESSION_ID=S-B fc get); rc=$?
  check "A13: get on a record of $name prints it" "$rc:$(jq -r .action <<<"$out")" "0:merge"
  check "A13: next on a record of $name prints its action" "$(CLAUDE_CODE_SESSION_ID=S-B fc next)" "merge"
  CLAUDE_CODE_SESSION_ID=S-B fc set pr >/dev/null; rc=$?
  check "A13: set on a record of $name records it for the caller" "$rc:$(jq -r '[.action, .session] | join(" ")' "$OREC")" "0:pr S-B"
  CLAUDE_CODE_SESSION_ID=S-B fc answer pr >/dev/null; rc=$?
  check "A13: answer on a record of $name records it" "$rc:$(jq -r .answer "$OREC")" "0:pr"
  CLAUDE_CODE_SESSION_ID=S-B fc clear; rc=$?
  check "A13: clear on a record of $name removes it" "$rc:$([ -e "$OREC" ] && echo kept || echo removed)" "0:removed"
done
beat_a "$(date +%s)"
mkdir -p docs/plans .dforge/sdd/q && printf '# Plan\n' > docs/plans/q.md
printf '%s\n' "$REC_A" > .dforge/sdd/q/finish.json
CLAUDE_CODE_SESSION_ID=S-B fc set pr --plan docs/plans/q.md >/dev/null; rc=$?
check "A13: a --plan record naming a live other session is written as before" "$rc:$(jq -r .action .dforge/sdd/q/finish.json)" "0:pr"
check "A13: a --plan record naming a live other session is read as before" "$(CLAUDE_CODE_SESSION_ID=S-B fc next --plan docs/plans/q.md)" "pr"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
