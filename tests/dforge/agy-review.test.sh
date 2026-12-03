#!/usr/bin/env bash
# run-agy-review.sh is the agy reviewer. Every case runs the stub agy behind
# a stub gate line, in a throwaway repository and session directory.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
P="$HERE/../../plugins/dforge"
RUN="$P/scripts/run-agy-review.sh"
pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
has() { case "$2" in *"$3"*) check "$1" yes yes ;; *) check "$1" "[$2]" "contains [$3]" ;; esac; }
lacks() { case "$2" in *"$3"*) check "$1" "[$2]" "lacks [$3]" ;; *) check "$1" yes yes ;; esac; }

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home" DR_AGY_SESSION_DIR="$TMP/sessions" CLAUDE_CODE_SESSION_ID=s1
export DR_AGY_POLICY="$TMP/policy.json" STUB_AGY_ARGS_LOG="$TMP/args"
mkdir -p "$HOME" "$TMP/work"
cp "$P/reference/agy-policy.json" "$DR_AGY_POLICY"
printf '# r\n' > "$TMP/prompt.md"
unset GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL GIT_CONFIG_GLOBAL XDG_CONFIG_HOME
git -C "$TMP/work" init -q && git -C "$TMP/work" config user.name t && git -C "$TMP/work" config user.email t@t
printf 'base\n' > "$TMP/work/tracked.txt"; git -C "$TMP/work" add tracked.txt; git -C "$TMP/work" commit -qm base
export PATH="$HERE/fixtures/stub-agy:$PATH"
# A stub gate line, not the real gate: the real gate's probe spawns the stub
# from Node, which Windows Git Bash cannot do.
GATE_ON='agy-gate usable=true reason=ok review=false resets_at=- claude=on claude_resets_at=- source=cache'
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "${GATE_LINE:-%s}"\n' "$GATE_ON" > "$TMP/gate"; chmod +x "$TMP/gate"
run() { # run <args...>; sets out, rc
  rm -f "$TMP/args"
  out=$(cd "$TMP/work" && AGY_REVIEW_GRACE=5 AGY_REVIEW_GATE="$TMP/gate" bash "$RUN" --cwd "$TMP/work" --out "$TMP/out.json" "$@" 2>"$TMP/err"); rc=$?
}
args() { tr '\n' ' ' < "$TMP/args" 2>/dev/null; }
field() { jq -r ".$1 | tostring" "$DR_AGY_SESSION_DIR/s1.json" 2>/dev/null | tr -d '\r'; }
near() { # near <epoch> <seconds from now>: the epoch is that far ahead, within a minute
  local now; now=$(date -u +%s)
  [[ "$1" =~ ^[0-9]+$ ]] && [ "$1" -ge $((now + $2 - 60)) ] && [ "$1" -le $((now + $2)) ] && echo near || echo "$1"
}

STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
check "a task review answers OK" "$out" "agy-judge claude-opus-5-5/high status=OK exit=0 out=$TMP/out.json evidence=none"
check "a task review exits 0" "$rc" "0"
has "the reviewer runs in plan mode" "$(args)" "--mode plan"
has "the task schema is enforced" "$(args)" "codex-review-schema.json"
has "the prompt directory is added" "$(args)" "--add-dir"
lacks "permissions are never skipped" "$(args)" "--dangerously-skip-permissions"
check "the list lands in --out" "$(jq -r .spec_verdict "$TMP/out.json")" "compliant"
STUB_AGY_SCHEMA_COPY="$TMP/seen-schema.json" STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
check "agy receives no integer enum" "$(jq '[.. | objects | select(.type == "integer" and has("enum"))] | length' < "$TMP/seen-schema.json")" "0"
check "the scores keep their bounds" "$(jq -c '.properties.spec | [.minimum, .maximum]' < "$TMP/seen-schema.json")" "[1,20]"
check "the shipped schema keeps its enums" "$(jq '.properties.spec.enum | length' < "$P/criteria/codex-review-schema.json")" "20"
STUB_AGY_SCORE=21 STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "a score outside the shipped enum is a schema failure" "$out" "reason=schema"
STUB_AGY_VERDICT=PASS STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "a verdict outside the shipped enum is a schema failure" "$out" "reason=schema"

STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
check "heavy review prefers agy Opus" "$out" "agy-judge claude-opus-5-5/high status=OK exit=0 out=$TMP/out.json evidence=none"
STUB_AGY_REFUSE_MODEL=claude-opus-5-5 STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "a refused Opus falls back to Argon" "$out" "agy-judge gemini-4-argon/high status=FALLBACK"
GATE_LINE=${GATE_ON/claude=on/claude=off} STUB_AGY_REFUSE_MODEL=gemini-4-argon STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "the last row never falls back to itself" "$out" "status=FAILED"
has "a refusal names its reason" "$out" "reason=refused"

reset_work() {
  git -C "$TMP/work" stash clear; git -C "$TMP/work" checkout -q -- .; git -C "$TMP/work" clean -qfd
  rm -f "$(git -C "$TMP/work" rev-parse --path-format=absolute --git-path hooks)"/{pre-commit,post-checkout}
  git -C "$TMP/work" config --unset dforge.stub
  git config --global --unset dforge.stub
}
for side in write commit stash modify delete hook hook-link config global; do
  reset_work
  STUB_AGY_WRITE=$side.txt STUB_AGY_SIDE=$side STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
  has "a reviewer that does $side fails" "$out" "status=FAILED"
  has "a $side run is evidence=wrote" "$out" "evidence=wrote reason=wrote"
  check "a $side run names what changed" "$([ -s "$TMP/out.json.wrote" ] && echo named || echo none)" "named"
  case $side in
    commit) check "a commit names HEAD" "$(grep -cx HEAD "$TMP/out.json.wrote")" "1" ;;
    stash) check "a stash names the stash list" "$(grep -cx stash "$TMP/out.json.wrote")" "1" ;;
    modify|delete) check "a $side run names the tracked file" "$(grep -cx tracked.txt "$TMP/out.json.wrote")" "1" ;;
    hook) check "a planted hook is named" "$(grep -c '/hooks/pre-commit$' "$TMP/out.json.wrote")" "1" ;;
    hook-link) check "a symlinked hook is named" "$(grep -c '/hooks/post-checkout$' "$TMP/out.json.wrote")" "1" ;;
    config) check "a git config change is named" "$(grep -c '/config$' "$TMP/out.json.wrote")" "1" ;;
    global) check "a global git config change is named" "$(grep -c 'dforge\.stub .*\.gitconfig$' "$TMP/out.json.wrote")" "1" ;;
  esac
done
reset_work
# Two hooks of the same length and POSIX cksum: only a real hash tells them apart.
hooks=$(git -C "$TMP/work" rev-parse --path-format=absolute --git-path hooks); mkdir -p "$hooks"
printf '\043\041\057\142\151\156\057\163\150\012\145\170\151\164\040\060\040\043\040\141\142\143\144\145\146\147\150\012' > "$hooks/pre-commit"
STUB_AGY_HOOK='\043\041\057\142\151\156\057\163\150\012\145\170\151\164\040\060\040\043\040\316\312\307\224\173\064\377\243\012' STUB_AGY_SIDE=hook STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "a hook rewritten to the same cksum is wrote" "$out" "evidence=wrote reason=wrote"
reset_work
# Git Bash copies on ln -s and reads the exec bit from a file's first bytes,
# so each case below runs only where the host can show its change.
printf 'base\n' > "$TMP/hook-target"; ln -s "$TMP/hook-target" "$hooks/post-checkout" 2>/dev/null
if [ -L "$hooks/post-checkout" ]; then
  STUB_AGY_HOOK_TARGET="$TMP/hook-target" STUB_AGY_SIDE=hook-target STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
  has "a change behind a symlinked hook is wrote" "$out" "evidence=wrote reason=wrote"
fi
reset_work
printf 'echo hook\n' > "$hooks/pre-commit"; chmod -x "$hooks/pre-commit"
if [ ! -x "$hooks/pre-commit" ] && chmod +x "$hooks/pre-commit" && [ -x "$hooks/pre-commit" ]; then
  chmod -x "$hooks/pre-commit"
  STUB_AGY_SIDE=hook-exec STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
  has "a hook made executable is wrote" "$out" "evidence=wrote reason=wrote"
fi
reset_work
git -C "$TMP/work" config --add dforge.order 1; git -C "$TMP/work" config --add dforge.order 2
STUB_AGY_SIDE=reorder STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "a config reorder that changes the last value is wrote" "$out" "evidence=wrote reason=wrote"
git -C "$TMP/work" config --unset-all dforge.order

rm -rf "$DR_AGY_SESSION_DIR"; STUB_AGY_FINDING='{"severity":"Minor","file":"a","line":1,"summary":"quota wording"}' STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "a clean answer mentioning quota is a list" "$out" "status=OK"
check "a clean answer marks nothing" "$([ -f "$DR_AGY_SESSION_DIR/s1.json" ] && echo marked || echo none)" "none"

rm -rf "$DR_AGY_SESSION_DIR"; STUB_AGY_MODE=stderr-quota run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "a stderr-only quota fails the run" "$out" "reason=quota-stderr"
check "a stderr-only quota marks nothing" "$([ -f "$DR_AGY_SESSION_DIR/s1.json" ] && echo marked || echo none)" "none"

rm -rf "$DR_AGY_SESSION_DIR"; STUB_AGY_MODE=error STUB_AGY_ERROR='request 14290 failed' run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "429 inside a number is no quota" "$out" "reason=error"

STUB_AGY_MODE=print-timeout run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "a print timeout is TIMEOUT" "$out" "status=TIMEOUT"

rm -rf "$DR_AGY_SESSION_DIR"; STUB_AGY_MODE=error STUB_AGY_ERROR='RESOURCE_EXHAUSTED quota for claude. Resets in 2h' run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "a Claude quota fails the Opus run" "$out" "agy-judge claude-opus-5-5/high status=FAILED"
check "a Claude quota marks the Claude row" "$(field fallback.usable)" "false"
check "a Claude quota leaves agy usable" "$([ "$(field usable)" = false ] && echo off || echo on)" "on"
check "a Claude quota's reset is two hours ahead" "$(near "$(field fallback.resets_at_epoch)" 7200)" "near"
GATE_LINE="${GATE_ON/claude=on/claude=off}" STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
check "the next heavy review runs Argon directly" "$out" "agy-judge gemini-4-argon/high status=OK exit=0 out=$TMP/out.json evidence=claude-off"

rm -rf "$DR_AGY_SESSION_DIR"; GATE_LINE=${GATE_ON/claude=on/claude=off} STUB_AGY_MODE=error STUB_AGY_ERROR='RESOURCE_EXHAUSTED quota' run --kind task --tier heavy --prompt "$TMP/prompt.md"
check "a Gemini quota turns agy off" "$(field usable)/$(field reason)" "false/quota"
rm -rf "$DR_AGY_SESSION_DIR"; GATE_LINE=${GATE_ON/claude=on/claude=off} STUB_AGY_MODE=error STUB_AGY_ERROR='RESOURCE_EXHAUSTED quota. Resets in 1d2h3m4s' run --kind task --tier heavy --prompt "$TMP/prompt.md"
check "a Gemini quota's reset counts days, hours, minutes and seconds" "$(near "$(field resets_at_epoch)" 93784)" "near"

# --- quota_until: the real agy quota error, which agy writes to .error and stderr ---
rm -rf "$DR_AGY_SESSION_DIR"
t0=$(date -u +%s)
STUB_AGY_MODE=error STUB_AGY_ERROR='Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 71h34m17s.' \
  run --kind task --tier heavy --prompt "$TMP/prompt.md"
t1=$(date -u +%s)
until_at=$(sed -n 's/.* reason=quota until=\([0-9][0-9]*\)$/\1/p' <<<"$out")
check "quota_until: the status line ends reason=quota until=<epoch>" "$([ -n "$until_at" ] && echo yes || echo "[$out]")" "yes"
check "quota_until: until is the reset, 71h34m17s after a clock read during the run" \
  "$([ -n "$until_at" ] && [ "$until_at" -ge $((t0 + 257657)) ] && [ "$until_at" -le $((t1 + 257657)) ] && echo yes || echo "$until_at")" "yes"
rm -rf "$DR_AGY_SESSION_DIR"; STUB_AGY_MODE=error STUB_AGY_ERROR='RESOURCE_EXHAUSTED quota' run --kind task --tier heavy --prompt "$TMP/prompt.md"
lacks "quota_until: a quota with no reset prints no until=" "$out" "until="

rm -rf "$DR_AGY_SESSION_DIR"; STUB_AGY_MODE=plan-review run --kind plan --prompt "$TMP/prompt.md"
has "a plan review uses the plan schema" "$(args)" "codex-plan-review-schema.json"
has "a plan review takes the heavy row" "$out" "claude-opus-5-5/high status=OK"
printf 'final\n' > "$TMP/work/final.txt"; git -C "$TMP/work" add final.txt; git -C "$TMP/work" commit -qm final
STUB_AGY_MODE=final-review run --kind final --base HEAD~1
has "a final review uses its schema" "$(args)" "agy-final-review-schema.json"
check "a final review writes its text" "$(cat "$TMP/out.json")" "No findings."
has "the final prompt carries the branch diff" "$(cat "$TMP/out.json.prompt")" "+final"
lacks "the final prompt never sends agy to git" "$(cat "$TMP/out.json.prompt")" "Review the branch diff from"
check "the final prompt opens with the headless line" "$(head -n 1 "$TMP/out.json.prompt")" \
  "headless mode denies shell commands; review from the files given"
STUB_AGY_MODE=final-review run --kind final --base nosuchsha
has "a final review of an unknown base fails" "$out" "status=FAILED"
has "an unknown base names error" "$out" "reason=error"
check "an unknown base exits 1" "$rc" "1"
check "an unknown base leaves no list" "$([ -e "$TMP/out.json" ] && echo list || echo none)" "none"
for empty in '""' '" \n "' null; do
  STUB_AGY_REVIEW_JSON=$empty STUB_AGY_MODE=final-review run --kind final --base HEAD~1
  has "a final review of $empty is a schema failure" "$out" "status=FAILED"
  has "a final review of $empty names schema" "$out" "reason=schema"
  check "a final review of $empty leaves no list" "$([ -e "$TMP/out.json" ] && echo list || echo none)" "none"
done

mkdir -p "$TMP/oldgit"
printf '#!/usr/bin/env bash\n[ "$1" = --version ] && { echo "git version 2.30.0"; exit 0; }\nexec "%s" "$@"\n' "$(command -v git)" > "$TMP/oldgit/git"
chmod +x "$TMP/oldgit/git"
PATH="$TMP/oldgit:$PATH" STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "a git older than 2.31 fails before agy runs" "$out" "status=FAILED exit=0 out=$TMP/out.json evidence=none reason=git"
has "a git older than 2.31 names the version" "$(cat "$TMP/err")" "git 2.31 or later is required (found 2.30.0)"
check "a git older than 2.31 exits 1" "$rc" "1"
check "a git older than 2.31 never calls agy" "$([ -e "$TMP/args" ] && echo called || echo none)" "none"
sed -i 's/git version 2.30.0/git version 2.31.0.windows.1/' "$TMP/oldgit/git"
PATH="$TMP/oldgit:$PATH" STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "git 2.31 with a Windows suffix passes the floor" "$out" "status=OK"

run --kind task
check "a task review without --prompt is a usage error" "$rc" "2"

# --- prompt_says_headless: the file agy is pointed at opens with the headless line ---
mkdir -p "$TMP/pd"; printf 'review this\n' > "$TMP/pd/hp.md"
hp_sum=$(cksum < "$TMP/pd/hp.md")
rm -rf "$DR_AGY_SESSION_DIR"; STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/pd/hp.md"
sent=$(sed -n 's/^Your complete instructions are in \(.*\)\. Read the whole file first and follow it\.$/\1/p' "$TMP/args" | head -n 1)
check "prompt_says_headless: the file agy reads opens with the headless line" "$(head -n 1 "$sent" 2>/dev/null)" \
  "headless mode denies shell commands; review from the files given"
check "prompt_says_headless: and carries the --prompt text after it" "$(tail -n 1 "$sent" 2>/dev/null)" "review this"
check "prompt_says_headless: the --prompt file is unchanged" "$(cksum < "$TMP/pd/hp.md")" "$hp_sum"
pd_native=$TMP/pd
command -v cygpath >/dev/null 2>&1 && pd_native=$(cygpath -m "$TMP/pd")
check "prompt_says_headless: agy may still read the --prompt file's directory" "$(grep -cxF "$pd_native" "$TMP/args")" "1"
check "prompt_says_headless: the review still runs" "$(grep -c 'status=OK' <<<"$out")" "1"

# --- dry_run_keeps_report: a dry run leaves an earlier report alone ---
printf 'keep\n' > "$TMP/out.json"; printf 'x\n' > "$TMP/out.json.wrote"
run --kind task --tier heavy --prompt "$TMP/prompt.md" --dry-run
check "dry_run_keeps_report" "$(cat "$TMP/out.json" 2>/dev/null)/$(cat "$TMP/out.json.wrote" 2>/dev/null)" "keep/x"

# --- linked_hooks_dir_watched: hooks behind a symlinked hooks directory ---
reset_work
mkdir -p "$TMP/realhooks"; printf '#!/bin/sh\n' > "$TMP/realhooks/pre-commit"; chmod +x "$TMP/realhooks/pre-commit"
if ln -s "$TMP/realhooks" "$TMP/linkprobe" 2>/dev/null && [ -L "$TMP/linkprobe" ]; then
  mv "$hooks" "$TMP/hooks.saved" && ln -s "$TMP/realhooks" "$hooks"
  STUB_AGY_SIDE=hook-target STUB_AGY_HOOK_TARGET="$TMP/realhooks/pre-commit" STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
  has "linked_hooks_dir_watched" "$out" "evidence=wrote reason=wrote"
  check "linked_hooks_dir_watched: the hook is named" "$(grep -c 'pre-commit$' "$TMP/out.json.wrote" 2>/dev/null)" "1"
  rm -f "$hooks" && mv "$TMP/hooks.saved" "$hooks"
else
  printf 'skip - linked_hooks_dir_watched: this host copies on ln -s\n'
fi

# --- ignored_write_is_wrote: a write to an ignored path is still a write ---
reset_work
printf 'build/\n' > "$TMP/work/.gitignore"; git -C "$TMP/work" add .gitignore; git -C "$TMP/work" commit -qm ignore
mkdir -p "$TMP/work/build"; printf 'keep\n' > "$TMP/work/build/keep"
STUB_AGY_SIDE=write STUB_AGY_WRITE=build/x.txt STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "ignored_write_is_wrote" "$out" "evidence=wrote reason=wrote"
check "ignored_write_is_wrote: the file is named" "$(grep -cx 'build/x.txt' "$TMP/out.json.wrote" 2>/dev/null)" "1"

# --- staged_change_is_wrote: an index change that leaves every file as it was ---
reset_work
STUB_AGY_SIDE=unstage STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "staged_change_is_wrote" "$out" "evidence=wrote reason=wrote"
check "staged_change_is_wrote: the index is named" "$(grep -cx index "$TMP/out.json.wrote" 2>/dev/null)" "1"
git -C "$TMP/work" reset -q

# --- out_inside_cwd_ok: the runner's own out files are no write ---
reset_work
STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md" --out "$TMP/work/review.json"
check "out_inside_cwd_ok" "$out" "agy-judge claude-opus-5-5/high status=OK exit=0 out=$TMP/work/review.json evidence=none"
reset_work

# --- nested_answer_checked: each finding is held to the schema too ---
STUB_AGY_FINDING='{"severity":"High","file":"a.sh","line":3,"summary":"x"}' STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "nested_answer_checked: a severity outside the enum" "$out" "reason=schema"
STUB_AGY_FINDING='{"severity":"Minor","file":"a.sh","summary":"x"}' STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md"
has "nested_answer_checked: a finding without line" "$out" "reason=schema"

# --- unwritable_out_fails: a report that cannot be written is no review ---
mkdir -p "$TMP/odir.json"
STUB_AGY_MODE=review run --kind task --tier heavy --prompt "$TMP/prompt.md" --out "$TMP/odir.json"
has "unwritable_out_fails" "$out" "status=FAILED"
has "unwritable_out_fails: the reason is error" "$out" "reason=error"
has "unwritable_out_fails: the failed write is named" "$(cat "$TMP/err")" "cannot write the report: $TMP/odir.json"
rm -rf "$TMP"/odir.json*

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
