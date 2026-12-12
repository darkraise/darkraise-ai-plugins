#!/usr/bin/env bash
# What auto-run and next-step start and the shapes they write, on Linux under
# strace -f:
# - forbidden: no call of the table below, one per auto-run subcommand and
#   next-step mode, execs jq, tr, awk, sed, grep, dirname, basename, date,
#   mktemp or stat, in the wrapper, node or any descendant, except inside the
#   subtree of a kept started program: scripts/executors and
#   scripts/<id>-gate, which auto-run preflight starts.
# - counts: in the spec's fixture (one three-task plan, its ledger, a register,
#   an active auto run), auto-run status starts at most 4 processes and
#   next-step PLAN at most 12, counted as forks over every descendant.
# - formats: one scripted run on the real clock (start, task-complete, phase,
#   stop, next-step) writes run ids, nonces, timestamps, the run log's impl and
#   the adhoc key in their shapes.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
. "$HERE/fixtures/cockpit-ack.sh"
SCRIPTS="$HERE/../../plugins/dforge/scripts"

pass=0 fail=0
ok() { printf 'ok   - %s\n' "$1"; pass=$((pass + 1)); }
bad() { # bad NAME DETAIL…
  printf 'FAIL - %s\n' "$1"
  shift
  printf '       %s\n' "$@"
  fail=$((fail + 1))
}
check() { # check NAME GOT WANT
  if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "want: [$3]" "got:  [$2]"; fi
}

command -v strace >/dev/null 2>&1 || { echo "node-processes tests: strace is required" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "node-processes tests: node is required but not on PATH" >&2; exit 2; }
command -v jq >/dev/null 2>&1 || { echo "node-processes tests: jq is required" >&2; exit 2; }
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
strace -f -qq -o "$TMP/strace-probe" true 2>/dev/null || { echo "node-processes tests: strace cannot trace here" >&2; exit 1; }
W="$TMP/w" TPL="$TMP/tpl"
export HOME="$W/home"
mkdir -p "$HOME"
cockpit_ack_start "$HOME"
export MSYS_NO_PATHCONV=1 DFORGE_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DFORGE_JQ DFORGE_FLOCK DFORGE_NODE_VERSION_FOR_TEST DFORGE_CORE_DIR_FOR_TEST DFORGE_NEXT_STEP_HANDOFF \
  DFORGE_PAUSE_AT DFORGE_PAUSE_DIR DFORGE_FAIL_AT DFORGE_BIND_WAIT DFORGE_PREFLIGHT_FREE DR_LOCK_TENTHS \
  DR_SUPERPOWERS_BUDGET DR_SUPERPOWERS_JQ CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_PROJECT_DIR AR_NO_BUDGET_LINE
unset CLAUDE_CODE_SESSION_ID
unset AR_SESSION AR_VERSION_CHECKED AR_RUN_FILE AR_RUN_FILE_SESSION AR_RESOLVE AR_LOCK_PRIMARY
NOW=1700000000
export DFORGE_NOW=$NOW DFORGE_BUDGET=300000

# The Node-start probe: a node on PATH that records each start.
REAL_NODE=$(command -v node)
mkdir -p "$TMP/probe"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "${2:-}" >> %q\nexec %q "$@"\n' "$TMP/node-starts" "$REAL_NODE" > "$TMP/probe/node"
chmod +x "$TMP/probe/node"
PROBE_PATH="$TMP/probe:$PATH"
FORBIDDEN='jq|tr|awk|gawk|mawk|nawk|sed|gsed|grep|egrep|fgrep|dirname|basename|date|mktemp|stat'
KEPT='"[^"]*/plugins/dforge/scripts/(executors|[a-z0-9]+-gate)"'

# --- the fixture: a primary checkout with a stopped run (s-b), a live run in
# execute (s-a) and stale runs of gone owners, the plans, drafts and handoffs
# the table names, a linked worktree and another repository ---
REPO="$W/repo" OTHER="$W/other" NOTES="$W/notes.md"
WT="$REPO/.wt/feature"
SPEC=docs/dforge/specs/2026-11-26-widget-design.md
PLAN=docs/dforge/plans/2026-11-26-widget.md
REG=docs/r.md
S1=a0000000-0000-0000-0000-000000000000
fixture() { # fixture NAME COMMAND… — a fixture step; stops the suite when it fails
  local name=$1
  shift
  "$@" > "$TMP/fixture.out" 2>&1 || { echo "fixture step failed: $name" >&2; cat "$TMP/fixture.out" >&2; exit 1; }
}
fx_ar() { (cd "$REPO" && bash "$SCRIPTS/auto-run" "$@" < /dev/null); }
fx_ns() { (cd "$REPO" && CLAUDE_CODE_SESSION_ID=$S1 bash "$SCRIPTS/next-step" "$@" < /dev/null); }
beat() {
  mkdir -p "$HOME/.claude/dforge/sessions/cockpit"
  printf '%s\n' "$NOW" > "$HOME/.claude/dforge/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
}
beat_text() {
  mkdir -p "$HOME/.claude/dforge/sessions/cockpit"
  printf '%s\n' "$2" > "$HOME/.claude/dforge/sessions/cockpit/$1"
}
transcript() { # transcript SESSION TOKENS — the record and transcript the budget line reads
  local tp="$HOME/.claude/projects/p/$1.jsonl"
  mkdir -p "$HOME/.claude/dforge/sessions/by-id" "$HOME/.claude/projects/p"
  printf '{"type":"assistant","isSidechain":false,"message":{"model":"claude-opus-5-5","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":%s}}}\n' "$2" > "$tp"
  jq -n --arg s "$1" --arg tp "$tp" '{session_id: $s, transcript_path: $tp}' > "$HOME/.claude/dforge/sessions/by-id/$1.json"
}
started() { # started SESSION — its record names $W/start as its cwd
  local rec="$HOME/.claude/dforge/sessions/by-id/$1.json"
  mkdir -p "${rec%/*}"
  [ -f "$rec" ] || printf '{"session_id":"%s"}\n' "$1" > "$rec"
  jq --arg c "$W/start" '.cwd = $c' "$rec" > "$rec.tmp" && mv "$rec.tmp" "$rec"
}
plan_file() { # plan_file PATH
  mkdir -p "$REPO/${1%/*}"
  printf '# %s\n\n**Spec:** `%s`\n**Execution:** inline — `claude --model opus --effort high` — small\n\n### Task 1: One\n\nBody.\n\n### Task 2: Two\n\nBody.\n\n### Task 3: Three\n\nBody.\n' \
    "${1##*/}" "$SPEC" > "$REPO/$1"
}
ledger() { # ledger PLAN LINE… — the plan's ledger
  local key=${1##*/}
  key=${key%.md}
  mkdir -p "$REPO/.dforge/sdd/$key"
  { printf '# SDD ledger — plan: %s\n' "$1"; shift; printf '%s\n' "$@"; } > "$REPO/.dforge/sdd/$key/progress.md"
}
stale_run() { # stale_run ID SESSION SECOND — an active run in execute, its owner's beat as the fixture left it
  mkdir -p "$REPO/.dforge/sdd/auto-run"
  jq -n --arg id "$1" --arg s "$2" --arg at "2023-01-01T00:00:$3Z" --arg spec "$SPEC" \
    '{runId: $id, active: true, session: $s, phase: "execute", isolation: "in-place", startedAt: $at, spec: $spec, base: "main"}' \
    > "$REPO/.dforge/sdd/auto-run/$1.json"
}

git init -q -b main "$REPO"
printf '.dforge/\n.wt/\n' > "$REPO/.gitignore"
mkdir -p "$REPO/docs/dforge/specs"
printf '# Widget\n' > "$REPO/$SPEC"
printf '# Draft\n' > "$REPO/docs/dforge/specs/draft.md"
printf '# R\n\n**Source:** roadmap\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | Epic | %s | - | open | - |\n' "$SPEC" > "$REPO/$REG"
plan_file "$PLAN"
plan_file docs/dforge/plans/2026-11-01-demo.md
plan_file docs/plans/2026-01-01-demo.md
ledger "$PLAN" 'Task 1: complete (commits a..b, unreviewed) — done: x' 'Task 2: implementer inline (assigned; base abc)'
ledger docs/dforge/plans/2026-11-01-demo.md 'Task 1: complete (commits a..b) — x' 'Task 2: complete (commits b..c) — x' 'Task 3: complete (commits c..d) — x'
ledger docs/plans/2026-01-01-demo.md 'Task 1: complete (commits a..b, unreviewed) — done: x' 'Task 2: implementer inline (assigned; base abc)'
fixture "commit" git -C "$REPO" add -A
fixture "commit" git -C "$REPO" commit -qm init
fixture "worktree" git -C "$REPO" worktree add -q -b feature "$WT"
fixture "other" git init -q -b main "$OTHER"
fixture "other commit" git -C "$OTHER" commit -q --allow-empty -m init
mkdir -p "$W/start"
printf '# Mine\n\n## Done\n\n- a\n' > "$NOTES"
for s in s-a s-b s-none s-new; do beat "$s"; done
# Stale-stop runs: owners dead (beat 1800 s old), gone but not dead (200 s)
# and with an unreadable beat.
fixture "dead beat" beat_text s-dead "$((NOW - 1800))"
fixture "gone beat" beat_text s-gone "$((NOW - 200))"
fixture "unreadable beat" beat_text s-unread 'no digits'
fixture "dead run" stale_run r-dead s-dead 01
fixture "gone run" stale_run r-gone s-gone 02
fixture "unreadable run" stale_run r-unread s-unread 03
transcript s-a 100000
transcript s-b 100000
for s in s-a s-none; do started "$s"; done
fixture "s-b start" fx_ar --session s-b start --spec "$SPEC" --isolation in-place
fixture "s-b stop" fx_ar --session s-b stop --reason 'set aside'
fixture "s-a start" fx_ar --session s-a start --spec "$SPEC" --isolation in-place --force
fixture "s-a attach" fx_ar --session s-a attach --plan "$PLAN"
fixture "s-a ruling" fx_ar --session s-a ruling add 'kept ruling'
fixture "s-a decision" fx_ar --session s-a decision add --id d0 --question 'Open?'
fixture "branch" git -C "$REPO" switch -q -c auto/w
fixture "s-a setup-branch" fx_ar --session s-a setup-branch auto/w
fixture "s-a execute" fx_ar --session s-a phase execute
fixture "plan handoff" fx_ns docs/plans/2026-01-01-demo.md
HO="$REPO/.dforge/handoff"
cp "$HO/2026-01-01-demo.md" "$HO/C.md"

# settle_seen — wait until the cockpit stand-in has echoed every binding.
settle_seen() {
  local f i
  for ((i = 0; i < 100; i++)); do
    for f in "$HOME/.claude/dforge/sessions/run/"*.json; do
      [ -f "$f" ] || continue
      cmp -s "$f" "${f%.json}.seen" || { sleep 0.05; continue 2; }
    done
    return 0
  done
}
settle_seen
cp -Rp "$W" "$TPL"
# restore — the fixture as it was built; HOME itself stays, for the stand-in.
restore() {
  local e
  settle_seen
  for e in "$W"/* "$W"/.[!.]* "$HOME"/* "$HOME"/.[!.]*; do
    [ "$e" = "$HOME" ] || [ ! -e "$e" ] || rm -rf "$e" 2>/dev/null || rm -rf "$e"
  done
  cp -Rp "$TPL"/. "$W"/
}

# traced OUT DIR CMD ARG… — one call under strace -f and the probe, as
# SESSION_ENV says; the trace in OUT, the probe's starts in $TMP/node-starts.
SESSION_ENV=()
traced() {
  local out=$1 dir=$2 cmd=$3
  shift 3
  : > "$TMP/node-starts"
  (cd "$dir" && env ${SESSION_ENV[@]+"${SESSION_ENV[@]}"} PATH="$PROBE_PATH" \
    strace -f -qq -s 4096 -o "$out" -e trace=execve,clone,clone3,fork,vfork bash "$SCRIPTS/$cmd" "$@" \
    > "$TMP/out" 2> "$TMP/err" < /dev/null)
}
# forbidden TRACE — the forbidden programs the trace execs (or tries on PATH)
# outside the subtrees of kept programs, then the number of processes that
# exec a kept program. The tree comes from the clone and fork results; a
# kept program is an execve whose argv names one.
forbidden() {
  FORB="^($FORBIDDEN)$" KEPT_RE=$KEPT awk '
    BEGIN { forb = ENVIRON["FORB"]; kept = ENVIRON["KEPT_RE"] }
    { pid = $1 }
    / (clone3?|v?fork)\(/ || /<\.\.\. (clone3?|v?fork) resumed>/ {
      if (match($0, /= [0-9]+$/)) parent[substr($0, RSTART + 2)] = pid
    }
    / execve\("/ {
      path = $0
      sub(/^[^"]*"/, "", path)
      sub(/".*/, "", path)
      n = split(path, part, "/")
      argv = $0
      sub(/^[^[]*\[/, "", argv)
      sub(/\], .*/, "", argv)
      if (argv ~ kept && !(pid in held)) { held[pid] = 1; nheld++ }
      if (part[n] ~ forb) { k++; who[k] = pid; prog[k] = part[n] }
    }
    END {
      for (i = 1; i <= k; i++) {
        p = who[i]
        while (p != "" && !(p in held)) p = parent[p]
        if (p == "" && !(prog[i] in seen)) { seen[prog[i]] = 1; out = out (out == "" ? "" : " ") prog[i] }
      }
      printf "%s|%d", out, nheld
    }' "$1"
}
# forks TRACE — the processes the trace's calls started: clones without
# CLONE_THREAD, forks and vforks (a call strace splits is counted once).
forks() {
  local line n=0
  while IFS= read -r line; do
    case $line in *' clone('* | *' clone3('* | *' fork('* | *' vfork('*) ;; *) continue ;; esac
    case $line in *CLONE_THREAD* | *'= -1 '*) continue ;; esac
    n=$((n + 1))
  done < "$1"
  printf '%s' "$n"
}

# --- forbidden: one call per auto-run subcommand and next-step mode ---
# A row is COMMAND|CWD|SESSION|ARGS: CWD repo, other or wt; SESSION opt
# (--session s-a), opt:<id>, env (CLAUDE_CODE_SESSION_ID=s-a) or none.
row=0
while IFS='|' read -r cmd cwd sess args; do
  [ -n "$cmd" ] || continue
  row=$((row + 1))
  eval "set -- $args"
  pre=() SESSION_ENV=()
  case $sess in
    opt) pre=(--session s-a) ;;
    opt:*) pre=(--session "${sess#opt:}") ;;
    env) SESSION_ENV=(CLAUDE_CODE_SESSION_ID=s-a) ;;
  esac
  case $cwd in repo) dir=$REPO ;; other) dir=$OTHER ;; wt) dir=$WT ;; esac
  name="forbidden: $cmd from $cwd, session $sess: $args"
  restore
  traced "$TMP/trace" "$dir" "$cmd" ${pre[@]+"${pre[@]}"} "$@"
  found=$(forbidden "$TMP/trace")
  held=${found#*|} found=${found%|*}
  starts=$(grep -c . "$TMP/node-starts")
  # preflight with a valid isolation always starts scripts/executors ranked;
  # no other row starts a kept program.
  want_held=0
  case "$cmd $args" in "auto-run preflight --isolation in-place") want_held=1 ;; esac
  held_ok=0
  if [ "$want_held" = 1 ]; then [ "$held" -lt 1 ] || held_ok=1; else [ "$held" != 0 ] || held_ok=1; fi
  if [ -z "$found" ] && [ "$starts" = 1 ] && [ "$held_ok" = 1 ]; then
    ok "$name"
  else
    bad "$name" "node starts: $starts (want 1)" "forbidden programs started: ${found:-none}" \
      "kept programs started: $held (want $([ "$want_held" = 1 ] && echo 'at least 1' || echo 0))"
  fi
done <<'TABLE'
auto-run|repo|env|status
auto-run|repo|env|pending
auto-run|repo|opt|bound
auto-run|repo|opt|counters
auto-run|repo|none|list
auto-run|repo|none|log
auto-run|repo|opt|cd-prefix
auto-run|repo|opt|review-skipped codex
auto-run|repo|env|decision list
auto-run|repo|opt|ruling list
auto-run|repo|none|start --spec "$SPEC"
auto-run|repo|opt|resume
auto-run|repo|opt|attach --plan "$PLAN"
auto-run|repo|opt|setup-branch auto/w
auto-run|repo|opt|clear
auto-run|repo|opt|rebind --to s-new
auto-run|repo|env|stop --reason 'a reason'
auto-run|repo|opt|stop --stale
auto-run|repo|none|preflight --isolation in-place
auto-run|repo|opt|phase execute
auto-run|repo|env|task-complete
auto-run|repo|opt|ruling add 'a ruling'
auto-run|repo|opt|decision add --id d1 --question 'Which store, again?'
auto-run|repo|opt|decision clear
auto-run|repo|opt|compacted
auto-run|repo|opt|failure
auto-run|repo|opt|api-error
auto-run|repo|opt|total holds
auto-run|repo|opt|review-skip codex
auto-run|repo|opt|switch
auto-run|repo|opt|resumed
auto-run|repo|opt|stalled
auto-run|repo|opt|carried
next-step|repo|env|docs/dforge/plans/2026-11-01-demo.md
next-step|repo|env|--print --adhoc --phase build --next x --launch-in "$WT"
next-step|repo|env|--target --adhoc --phase build --next x
next-step|repo|env|--notes "$NOTES" docs/plans/2026-01-01-demo.md
next-step|repo|env|--complete docs/dforge/plans/2026-11-01-demo.md
next-step|repo|env|--kept docs/dforge/plans/2026-11-01-demo.md
next-step|repo|env|--draft docs/dforge/specs/draft.md --next x
next-step|repo|env|--adhoc --key adhoc-400d1e2c --phase build --next x
next-step|repo|env|--project
next-step|repo|env|--host codex --project
next-step|repo|none|--handoff "$REPO/.dforge/handoff/C.md"
next-step|repo|none|--key adhoc-400d1e2c docs/plans/2026-01-01-demo.md
TABLE
printf '# forbidden: %d rows traced\n' "$row"

# --- the edit and Stop hooks: node "$ENTRY" hook edit|stop run directly, not
# through the registration (run_hook's jq lookup would join the trace). No
# bash, jq, cygpath, awk, sed or tr anywhere in the hook's process tree, on a
# non-UI edit, a UI edit with a lint finding, a quiet stop and a stop held for
# a UI change without proof. ---
ENTRY="$SCRIPTS/lib/core/entry.mjs"
HOOK_FORBIDDEN='bash|jq|cygpath|awk|gawk|mawk|nawk|sed|gsed|tr'
HR="$TMP/hook-repo"
git init -q "$HR"
mkdir -p "$HR/src"
printf 'export const App = () => <main>Hi</main>;\n' > "$HR/src/App.tsx"
printf '<img src="a.png">\n' > "$HR/src/Bad.tsx"
printf '# readme\n' > "$HR/README.md"
git -C "$HR" add . && git -C "$HR" commit -q -m base
# A session that loaded the skill, so a UI change without proof holds.
HTR="$TMP/hook-transcript.jsonl"
jq -nc '{type:"assistant",message:{content:[{type:"tool_use",name:"Skill",input:{skill:"dforge:ui-ux"}}]}}' > "$HTR"
# traced_hook NAME HOOK INPUT WANT — one hook under strace -f from $HR: exit 0,
# stdout matching the extended regex WANT (empty: no output), nothing forbidden.
traced_hook() {
  local name=$1 hook=$2 input=$3 want=$4 st found out
  (cd "$HR" && env -u DFORGE_NOW strace -f -qq -s 4096 -o "$TMP/trace" -e trace=execve,clone,clone3,fork,vfork \
    node "$ENTRY" hook "$hook" <<<"$input" > "$TMP/out" 2> "$TMP/err")
  st=$?
  found=$(FORBIDDEN=$HOOK_FORBIDDEN forbidden "$TMP/trace")
  found=${found%|*}
  out=$(cat "$TMP/out")
  local got=no
  if [ -z "$want" ]; then [ -n "$out" ] || got=yes; elif grep -Eq "$want" <<<"$out"; then got=yes; fi
  if [ "$st" = 0 ] && [ -z "$found" ] && [ "$got" = yes ]; then
    ok "$name"
  else
    bad "$name" "exit: $st (want 0)" "forbidden programs started: ${found:-none}" "stdout: [$out] (want ${want:-nothing})"
  fi
}
hook_edit() { # hook_edit FILE
  jq -nc --arg cwd "$HR" --arg f "$HR/$1" \
    '{hook_event_name:"PostToolUse",session_id:"h-e",cwd:$cwd,transcript_path:"",tool_name:"Edit",tool_input:{file_path:$f}}'
}
hook_stop() { # hook_stop SESSION — after a prompt that stamps the turn
  jq -n --arg sid "$1" --arg cwd "$HR" '{hook_event_name:"UserPromptSubmit",session_id:$sid,cwd:$cwd,prompt:"go"}' \
    | (cd "$HR" && env -u DFORGE_NOW bash "$SCRIPTS/turn-start.sh" > /dev/null 2>&1)
  sleep 1
  [ "$1" = h-ui ] && printf '// a change\n' >> "$HR/src/App.tsx"
  jq -nc --arg sid "$1" --arg cwd "$HR" --arg tp "$HTR" \
    '{hook_event_name:"Stop",session_id:$sid,cwd:$cwd,transcript_path:$tp,stop_hook_active:false,last_assistant_message:"Done."}'
}
traced_hook "hook edit, a non-UI file: nothing forbidden" edit "$(hook_edit README.md)" ""
traced_hook "hook edit, a UI file with a finding: nothing forbidden" edit "$(hook_edit src/Bad.tsx)" 'img-alt'
traced_hook "hook stop, a quiet stop: nothing forbidden" stop "$(hook_stop h-quiet)" ""
traced_hook "hook stop, a UI change without proof: nothing forbidden" stop "$(hook_stop h-ui)" '"decision": *"block"'

# --- counts: the spec's fixture, in its own repository ---
SREPO="$TMP/spec/repo"
SPLAN=docs/dforge/plans/2026-11-27-gadget.md
SSPEC=docs/dforge/specs/2026-11-27-gadget-design.md
git init -q -b main "$SREPO"
printf '.dforge/\n' > "$SREPO/.gitignore"
mkdir -p "$SREPO/docs/dforge/specs" "$SREPO/docs/dforge/plans" "$SREPO/.dforge/sdd/2026-11-27-gadget"
printf '# Gadget\n' > "$SREPO/$SSPEC"
printf '# Gadget\n\n**Spec:** `%s`\n**Execution:** inline — `claude --model opus --effort high` — small\n\n### Task 1: One\n\nBody.\n\n### Task 2: Two\n\nBody.\n\n### Task 3: Three\n\nBody.\n' "$SSPEC" > "$SREPO/$SPLAN"
printf '# SDD ledger — plan: %s\nTask 1: complete (commits a..b, unreviewed) — done: x\nTask 2: implementer inline (assigned; base abc)\n' "$SPLAN" \
  > "$SREPO/.dforge/sdd/2026-11-27-gadget/progress.md"
printf '# R\n\n**Source:** roadmap\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | Epic | %s | - | open | - |\n' "$SSPEC" > "$SREPO/docs/r.md"
fixture "spec commit" git -C "$SREPO" add -A
fixture "spec commit" git -C "$SREPO" commit -qm init
beat s-c
s_ar() { (cd "$SREPO" && bash "$SCRIPTS/auto-run" --session s-c "$@" < /dev/null); }
fixture "s-c start" s_ar start --spec "$SSPEC" --isolation in-place
fixture "s-c attach" s_ar attach --plan "$SPLAN"
fixture "s-c branch" git -C "$SREPO" switch -q -c auto/g
fixture "s-c setup-branch" s_ar setup-branch auto/g
fixture "s-c execute" s_ar phase execute
settle_seen
SESSION_ENV=(CLAUDE_CODE_SESSION_ID=s-c)
# count NAME LIMIT FIRST-LINE CMD ARG… — one traced call: exit 0, a first line
# starting FIRST-LINE, one node start, at most LIMIT processes.
count() {
  local name=$1 limit=$2 first=$3 rc n starts line
  shift 3
  traced "$TMP/trace" "$SREPO" "$@"
  rc=$?
  n=$(forks "$TMP/trace")
  starts=$(grep -c . "$TMP/node-starts")
  IFS= read -r line < "$TMP/out" || :
  if [ "$rc" = 0 ] && [ "$starts" = 1 ] && [ "$n" -le "$limit" ] && [[ $line == "$first"* ]]; then
    ok "counts: $name starts $n processes (at most $limit)"
  else
    bad "counts: $name starts at most $limit processes" "exit $rc, node starts $starts, processes $n, first line [$line]" \
      "stderr: $(head -c 300 "$TMP/err")"
  fi
}
count "auto-run status" 4 'auto run: ' auto-run status
count "next-step PLAN" 12 '## Next session' next-step "$SPLAN"
SESSION_ENV=()

# --- counts: pending and bound with no run bound, before and after two other
# sessions' runs stop: no more processes with them than without, nor than
# status ---
NREPO="$TMP/norun/repo"
git init -q -b main "$NREPO"
printf '.dforge/\n' > "$NREPO/.gitignore"
fixture "norun commit" git -C "$NREPO" add -A
fixture "norun commit" git -C "$NREPO" commit -qm init
# no_run SUB — SUB from s-n, bound to no run, in NREPO: true on exit 3 with
# the no-run line and one node start; NR_FORKS is its process count.
no_run() {
  local rc starts line
  SESSION_ENV=(CLAUDE_CODE_SESSION_ID=s-n)
  traced "$TMP/trace" "$NREPO" auto-run "$1"
  rc=$?
  SESSION_ENV=()
  NR_FORKS=$(forks "$TMP/trace")
  starts=$(grep -c . "$TMP/node-starts")
  IFS= read -r line < "$TMP/err" || :
  NR_SAID="exit $rc, node starts $starts, stderr [$line]"
  [ "$rc" = 3 ] && [ "$starts" = 1 ] && [ "$line" = "auto-run: no auto run is bound to this session" ]
}
for sub in pending bound; do
  rm -rf "$NREPO/.dforge"
  no_run "$sub"
  nr_none=$? forks_none=$NR_FORKS said_none=$NR_SAID
  mkdir -p "$NREPO/.dforge/sdd/auto-run"
  for s in s-o1 s-o2; do
    jq -n --arg s "$s" '{runId: ("r-" + $s), active: false, session: $s, stopped: "set aside", stoppedAt: "2023-01-01T00:00:00Z",
      phase: "execute", isolation: "in-place", startedAt: "2023-01-01T00:00:00Z", spec: "docs/s.md", base: "main"}' \
      > "$NREPO/.dforge/sdd/auto-run/r-$s.json"
  done
  no_run "$sub"
  nr_two=$? forks_two=$NR_FORKS said_two=$NR_SAID
  if [ "$nr_none" = 0 ] && [ "$nr_two" = 0 ] && [ "$forks_two" -le "$forks_none" ] && [ "$forks_two" -le 4 ]; then
    ok "counts: no-run $sub starts $forks_two processes with two stopped runs, $forks_none with none (at most 4)"
  else
    bad "counts: no-run $sub starts no more processes with stopped runs, nor than status (4)" \
      "with none: $said_none, processes $forks_none" "with two: $said_two, processes $forks_two"
  fi
done

# --- formats: one scripted run on the real clock ---
RUNID_RE='^([0-9]{10})-([1-9][0-9]*)-(0|[1-9][0-9]{0,4})$'
ISO_RE='^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'
# runid_ok VALUE — <epoch>-<pid>-<0..32767>, the epoch inside the run.
runid_ok() { [[ $1 =~ $RUNID_RE ]] && [ "${BASH_REMATCH[3]}" -le 32767 ] && epoch_ok "${BASH_REMATCH[1]}"; }
epoch_ok() { [[ $1 =~ ^[0-9]{10}$ ]] && [ "$1" -ge "$T0" ] && [ "$1" -le "$T1" ]; }
iso_ok() { [[ $1 =~ $ISO_RE ]] && epoch_ok "$(date -u -d "$1" +%s 2>/dev/null)"; }
# all_ok TEST VALUE… — every value passes TEST, and there is at least one.
all_ok() {
  local t=$1 v
  shift
  [ $# -gt 0 ] || return 1
  for v in "$@"; do "$t" "$v" || return 1; done
}
lines() { # lines VAR FILE — VAR holds FILE's lines (an array)
  local _l
  eval "$1=()"
  while IFS= read -r _l; do eval "$1+=(\"\$_l\")"; done < "$2"
}

F="$TMP/f-node/repo" S=s-f-node
git init -q -b main "$F"
printf '.dforge/\n' > "$F/.gitignore"
mkdir -p "$F/docs/dforge/specs" "$F/docs/dforge/plans"
printf '# Gadget\n' > "$F/$SSPEC"
cp "$SREPO/$SPLAN" "$F/$SPLAN"
fixture "node commit" git -C "$F" add -A
fixture "node commit" git -C "$F" commit -qm init
steps=0
T0=$(date +%s)
mkdir -p "$HOME/.claude/dforge/sessions/cockpit"
date +%s > "$HOME/.claude/dforge/sessions/cockpit/$S"
step() { # step [NAME=VALUE…] CMD ARG… — one call with the real clock
  local vars=()
  while [[ $1 == *=* ]]; do vars+=("$1"); shift; done
  local cmd=$1
  shift
  (cd "$F" && env -u DFORGE_NOW ${vars[@]+"${vars[@]}"} bash "$SCRIPTS/$cmd" "$@" \
    > "$TMP/out" 2> "$TMP/err" < /dev/null) && steps=$((steps + 1)) \
    || bad "formats (node): $cmd $*" "exit $?" "$(head -c 300 "$TMP/err")"
}
step auto-run --session "$S" start --spec "$SSPEC" --isolation in-place
fixture "node branch" git -C "$F" switch -q -c auto/f
step auto-run --session "$S" attach --plan "$SPLAN"
step auto-run --session "$S" setup-branch auto/f
step auto-run --session "$S" phase execute
step auto-run --session "$S" task-complete
step auto-run --session "$S" stop --reason done
mkdir -p "$F/.dforge/sdd/2026-11-27-gadget"
printf '# SDD ledger — plan: %s\nTask 1: complete (commits a..b, unreviewed) — done: x\n' "$SPLAN" > "$F/.dforge/sdd/2026-11-27-gadget/progress.md"
step CLAUDE_CODE_SESSION_ID="$S" next-step "$SPLAN"
settle_seen
T1=$(date +%s)
check "formats (node): every scripted call exits 0" "$steps" 7

runs=("$F/.dforge/sdd/auto-run/"*.json)
run=${runs[0]##*/}
run=${run%.json}
check "formats (node): one run file" "${#runs[@]}" 1
if runid_ok "$run" && [ "$(jq -r .runId < "${runs[0]}")" = "$run" ]; then ok "formats (node): run id $run"
else bad "formats (node): run id" "file ${runs[0]##*/}, runId $(jq -r .runId < "${runs[0]}")"; fi
jq -r 'paths(type == "string") as $p | select($p[-1] | tostring | endswith("At")) | getpath($p)' < "${runs[0]}" > "$TMP/ats"
lines ats "$TMP/ats"
if [ "${#ats[@]}" -ge 2 ] && all_ok iso_ok "${ats[@]}"; then ok "formats (node): run file timestamps (${#ats[@]})"
else bad "formats (node): run file timestamps" "${ats[*]:-none}"; fi

bind="$HOME/.claude/dforge/sessions/run/$S.json"
if runid_ok "$(jq -r .nonce < "$bind")" && epoch_ok "$(jq -r .at < "$bind")"; then ok "formats (node): binding nonce and time"
else bad "formats (node): binding nonce and time" "$(cat "$bind")"; fi

rows_ok=1 nrows=0
while IFS=$'\t' read -r at kind sid phase text id; do
  nrows=$((nrows + 1))
  iso_ok "$at" && [ "$id" = "$run" ] && [ "$sid" = "$S" ] || rows_ok=0
  if [ "$kind" = start ]; then [[ $text == *" impl=node version="* ]] || rows_ok=0; fi
done < "$F/.dforge/sdd/auto-run-log.tsv"
if [ "$rows_ok" = 1 ] && [ "$nrows" -ge 4 ]; then ok "formats (node): run log rows ($nrows)"
else bad "formats (node): run log rows" "$(cat "$F/.dforge/sdd/auto-run-log.tsv")"; fi

ho="$F/.dforge/handoff/2026-11-27-gadget.md"
IFS= read -r first < "$ho" || :
at=$(sed -n 's/^<!-- next-step: .* at=\([0-9]*\) -->$/\1/p' "$ho")
if [[ $first =~ ^\#\ Handoff\ —\ [0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] && epoch_ok "$at"; then ok "formats (node): handoff date and time"
else bad "formats (node): handoff date and time" "first line [$first]" "at [$at]"; fi

# The key an adhoc handoff with no session id and no --key draws.
step next-step --target --adhoc --phase build --next 'Fix the thing'
IFS= read -r target < "$TMP/out" || :
if [[ $target == "$F/.dforge/handoff/adhoc-"* ]] && [[ ${target##*/} =~ ^adhoc-[0-9a-f]{8}\.md$ ]]; then ok "formats (node): adhoc key ${target##*/}"
else bad "formats (node): adhoc key" "[$target]"; fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
