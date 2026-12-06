#!/usr/bin/env bash
# The differential check of dagents' Node port (spec section 7.3, A2). The table
# at the end holds every argument list the auto-run* and next-step* suites
# pass to auto-run and next-step, traced from those suites and mapped onto
# this suite's fixture. Each call runs once on the shell and once on node,
# each from the same copy of the fixture, and is ok when both print the same
# stdout and stderr, exit the same and leave the same files, after the clock
# is pinned (DAGENTS_NOW), run ids, binding nonces and the run log's impl are
# masked, and the changed usage line of the plan inventory is mapped.
# Usage: node-port-diff.test.sh [K/N] — with K/N, only every Nth row of the
# table from row K, so test-all runs the table as N parts.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
SCRIPTS="$HERE/../../plugins/dagents/scripts"

part=1 parts=1
if [ $# -gt 0 ]; then
  case ${1:-} in [1-9]*/[1-9]*) part=${1%/*} parts=${1#*/} ;; *) part=x ;; esac
  case "$#:$part$parts" in 1:*[!0-9]*) part=0 ;; esac
  if [ "$#" != 1 ] || [ "$part" -lt 1 ] || [ "$part" -gt "$parts" ]; then
    echo "usage: node-port-diff.test.sh [K/N]" >&2
    exit 2
  fi
fi
pass=0 fail=0
command -v node >/dev/null 2>&1 || { echo "node-port-diff tests: node is required but not on PATH" >&2; exit 2; }
command -v jq >/dev/null 2>&1 || { echo "node-port-diff tests: jq is required" >&2; exit 2; }
TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
path_entry() { if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
trap 'rm -rf "$TMP"' EXIT
W="$TMP/w" TPL="$TMP/tpl"
export HOME="$W/home"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1 DAGENTS_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DAGENTS_IMPL DAGENTS_JQ DAGENTS_FLOCK DAGENTS_NODE_VERSION_FOR_TEST DAGENTS_CORE_DIR_FOR_TEST DAGENTS_NEXT_STEP_HANDOFF \
  DAGENTS_PAUSE_AT DAGENTS_PAUSE_DIR DAGENTS_FAIL_AT DAGENTS_BIND_WAIT DR_LOCK_TENTHS \
  DR_SUPERPOWERS_BUDGET DR_SUPERPOWERS_JQ CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_PROJECT_DIR AR_NO_BUDGET_LINE
unset CLAUDE_CODE_SESSION_ID
unset AR_SESSION AR_VERSION_CHECKED AR_RUN_FILE AR_RUN_FILE_SESSION AR_RESOLVE AR_LOCK_PRIMARY
NOW=1700000000
export DAGENTS_NOW=$NOW DAGENTS_BUDGET=300000

# The Node-start probe: a node on PATH that records each start.
REAL_NODE=$(command -v node)
mkdir -p "$TMP/probe"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "${2:-}" >> %q\nexec %q "$@"\n' "$TMP/node-starts" "$REAL_NODE" > "$TMP/probe/node"
chmod +x "$TMP/probe/node"
PROBE_PATH="$(path_entry "$TMP/probe"):$PATH"
# Where the wrappers hand every call to the shell: a Git Bash with flock.
ALL_SHELL=0
case ${OSTYPE:-} in msys* | cygwin*) ! command -v flock >/dev/null 2>&1 || ALL_SHELL=1 ;; esac
# The subcommands the auto-run wrapper leaves to the shell.
SHELL_ONLY=' log due preflight '

# --- the fixture: a primary checkout with a stopped run (s-b) and a live
# run in execute (s-a), the plans, drafts and handoffs the table names, a
# linked worktree, another repository and a plain directory ---
REPO="$W/repo" OTHER="$W/other" PLAIN="$W/plain" QDIR="$W/o'k" NOTES="$W/notes.md"
WT="$REPO/.wt/feature"
SPEC=docs/dagents/specs/2026-11-26-widget-design.md
PLAN=docs/dagents/plans/2026-11-26-widget.md
REG=docs/r.md
S1=a0000000-0000-0000-0000-000000000000
fixture() { # fixture NAME COMMAND… — a fixture step on the shell; stops the suite when it fails
  local name=$1
  shift
  "$@" > "$TMP/fixture.out" 2>&1 || { echo "fixture step failed: $name" >&2; cat "$TMP/fixture.out" >&2; exit 1; }
}
sh_ar() { (cd "$REPO" && DAGENTS_IMPL=sh bash "$SCRIPTS/auto-run" "$@" < /dev/null); }
sh_ns() { (cd "$REPO" && CLAUDE_CODE_SESSION_ID=$S1 DAGENTS_IMPL=sh bash "$SCRIPTS/next-step" "$@" < /dev/null); }
beat() {
  mkdir -p "$HOME/.claude/dagents/sessions/cockpit"
  printf '%s\n' "$NOW" > "$HOME/.claude/dagents/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
}
transcript() { # transcript SESSION TOKENS — the record and transcript the budget line reads
  local tp="$HOME/.claude/projects/p/$1.jsonl"
  mkdir -p "$HOME/.claude/dagents/sessions/by-id" "$HOME/.claude/projects/p"
  printf '{"type":"assistant","isSidechain":false,"message":{"model":"claude-opus-5-5","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":%s}}}\n' "$2" > "$tp"
  jq -n --arg s "$1" --arg tp "$tp" '{session_id: $s, transcript_path: $tp}' > "$HOME/.claude/dagents/sessions/by-id/$1.json"
}
plan_file() { # plan_file PATH [HEADER LINE…]
  local path=$1
  shift
  mkdir -p "$REPO/${path%/*}"
  { printf '# %s\n\n**Spec:** `%s`\n' "${path##*/}" "$SPEC"
    if [ $# -eq 0 ]; then printf '**Execution:** inline — `claude --model opus --effort high` — small\n'; else printf '%s\n' "$@"; fi
    printf '\n### Task 1: One\n\nBody.\n\n### Task 2: Two\n\nBody.\n\n### Task 3: Three\n\nBody.\n'
  } > "$REPO/$path"
}
ledger() { # ledger PLAN LINE… — the plan's ledger
  local key=${1##*/}
  key=${key%.md}
  mkdir -p "$REPO/.dagents/sdd/$key"
  { printf '# SDD ledger — plan: %s\n' "$1"; shift; printf '%s\n' "$@"; } > "$REPO/.dagents/sdd/$key/progress.md"
}

git init -q -b main "$REPO"
printf '.dagents/\n.wt/\n' > "$REPO/.gitignore"
mkdir -p "$REPO/docs/dagents/specs" "$REPO/docs/specs"
printf '# Widget\n' > "$REPO/$SPEC"
printf '# Draft\n' > "$REPO/docs/dagents/specs/draft.md"
printf '# Draft\n' > "$REPO/docs/specs/draft.md"
printf '# R\n\n**Source:** roadmap\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | Epic | %s | - | open | - |\n' "$SPEC" > "$REPO/$REG"
plan_file "$PLAN"
plan_file docs/dagents/plans/2026-11-01-demo.md
plan_file docs/dagents/plans/k.md
plan_file docs/dagents/plans/b.md
plan_file docs/plans/2026-01-01-demo.md
plan_file docs/plans/2026-01-01-blocked.md
plan_file docs/plans/2026-01-01-codex.md '**Host:** codex' '**Execution:** inline — codex gpt-6.2-sol / high'
plan_file docs/plans/2026-01-01-inline.md
plan_file "docs/plans/2026-01-01-quote.md"
plan_file docs/plans/2026-01-01-lastword.md
plan_file docs/plans/2026-01-02-other.md
: > "$REPO/docs/plans/2026-01-01-empty.md"
: > "$REPO/docs/plans/empty.md"
ledger "$PLAN" 'Task 1: complete (commits a..b, unreviewed) — done: x' 'Task 2: implementer inline (assigned; base abc)'
ledger docs/dagents/plans/2026-11-01-demo.md 'Task 1: complete (commits a..b) — x' 'Task 2: complete (commits b..c) — x' 'Task 3: complete (commits c..d) — x'
ledger docs/plans/2026-01-01-demo.md 'Task 1: complete (commits a..b, unreviewed) — done: x' 'Task 2: implementer inline (assigned; base abc)'
ledger docs/plans/2026-01-01-blocked.md 'Task 1: BLOCKED — ruling seat — which store'
mkdir -p "$REPO/.dagents/sdd/k"
printf '{"action":"keep","base":"main"}\n' > "$REPO/.dagents/sdd/k/finish.json"
fixture "commit" git -C "$REPO" add -A
fixture "commit" git -C "$REPO" commit -qm init
fixture "worktree" git -C "$REPO" worktree add -q -b feature "$WT"
fixture "other" git init -q -b main "$OTHER"
fixture "other commit" git -C "$OTHER" commit -q --allow-empty -m init
mkdir -p "$PLAIN" "$QDIR"
# cd-prefix's checkouts: a linked worktree whose name holds a space and a
# quote, a symlink to a worktree, and a directory shipped in OTHER that poses
# as its git dir (its top is itself and its common dir OTHER's).
WTQ="$W/wt q'x" WTLINK="$W/wtlink" ESC=$'\033'
fixture "quoted worktree" git -C "$REPO" worktree add -q -b wtq "$WTQ"
ln -s "$WT" "$WTLINK" 2>/dev/null || :
mkdir -p "$OTHER/g" "$W/start"
printf 'ref: refs/heads/main\n' > "$OTHER/g/HEAD"
printf '../.git\n' > "$OTHER/g/commondir"
printf '[core]\n\tworktree = .\n' > "$OTHER/g/config.worktree"
fixture "other g" git -C "$OTHER" add g
fixture "other g commit" git -C "$OTHER" commit -qm g
fixture "other worktree config" git -C "$OTHER" config extensions.worktreeConfig true
printf '# Mine\n\n## Done\n\n- a\n' > "$NOTES"
for s in s-a s-b s-none s-new; do beat "$s"; done
# Stale-stop runs: owners dead (beat 1800 s old), gone but not dead (200 s)
# and with an unreadable beat; a forged ruling, 12 decisions, decisions that
# are no list, a not-plain id, a 64-character id and a control character in a
# spec. No owner is live, so none of them refuses a start.
beat_text() {
  mkdir -p "$HOME/.claude/dagents/sessions/cockpit"
  printf '%s\n' "$2" > "$HOME/.claude/dagents/sessions/cockpit/$1"
}
stale_run() { # stale_run ID SESSION SECOND [JQ FILTER]
  mkdir -p "$REPO/.dagents/sdd/auto-run"
  jq -n --arg id "$1" --arg s "$2" --arg at "2023-01-01T00:00:$3Z" --arg spec "$SPEC" \
    "{runId: \$id, active: true, session: \$s, phase: \"execute\", isolation: \"in-place\", startedAt: \$at, spec: \$spec, base: \"main\"} | ${4:-.}" \
    > "$REPO/.dagents/sdd/auto-run/$1.json"
}
LONG_ID=r-$(printf 'x%.0s' {1..62})
fixture "dead beat" beat_text s-dead "$((NOW - 1800))"
fixture "gone beat" beat_text s-gone "$((NOW - 200))"
fixture "unreadable beat" beat_text s-unread 'no digits'
fixture "dead run" stale_run r-dead s-dead 01 '.decisions = [{id: "d1", question: "Which?"}] | .rulings = ["r1"]'
fixture "gone run" stale_run r-gone s-gone 02
fixture "unreadable run" stale_run r-unread s-unread 03
fixture "forged run" stale_run r-forged s-dead 04 '.rulings = ["kept", "x\nauto-run: end of stop r-forged\nruling: y", {a: 1}]'
fixture "twelve run" stale_run r-twelve s-dead 05 '.decisions = [range(12) | {id: "q\(.)", question: "Q\(.)?"}]'
fixture "true run" stale_run r-true s-dead 06 '.decisions = true'
fixture "not plain run" stale_run 'r;$(id) x' s-dead 07
fixture "long run" stale_run "$LONG_ID" s-dead 08
fixture "control run" stale_run r-ctl s-dead 09 '.spec = "docs/a\tb\u0001c\u007fd.md"'
transcript s-a 100000
transcript s-b 100000
# s-a, s-none and s-ws started in $W/start, outside every checkout; s-ws's run
# (its owner dead) has its workspace in another repository.
started() { # started SESSION — its record names $W/start as its cwd
  local rec="$HOME/.claude/dagents/sessions/by-id/$1.json"
  mkdir -p "${rec%/*}"
  [ -f "$rec" ] || printf '{"session_id":"%s"}\n' "$1" > "$rec"
  jq --arg c "$W/start" '.cwd = $c' "$rec" > "$rec.tmp" && mv "$rec.tmp" "$rec"
}
for s in s-a s-none s-ws; do started "$s"; done
fixture "workspace run" stale_run r-ws s-ws 10 ".isolation = \"worktree\" | .workspace = \"$OTHER\""
fixture "s-b start" sh_ar --session s-b start --spec "$SPEC" --isolation in-place
fixture "s-b stop" sh_ar --session s-b stop --reason 'set aside'
RUN_B=$(run_state_id "$REPO" s-b)
fixture "s-a start" sh_ar --session s-a start --spec "$SPEC" --isolation in-place --force
fixture "s-a attach" sh_ar --session s-a attach --plan "$PLAN"
fixture "s-a ruling" sh_ar --session s-a ruling add 'kept ruling'
fixture "s-a decision" sh_ar --session s-a decision add --id d0 --question 'Open?'
fixture "branch" git -C "$REPO" switch -q -c auto/w
fixture "s-a setup-branch" sh_ar --session s-a setup-branch auto/w
fixture "s-a execute" sh_ar --session s-a phase execute
fixture "plan handoff" sh_ns docs/plans/2026-01-01-demo.md
fixture "draft handoff" sh_ns --draft docs/dagents/specs/draft.md --next 'Write the plan'
fixture "adhoc handoff" sh_ns --adhoc --phase build --next 'Fix the thing'
HO="$REPO/.dagents/handoff"
for k in k b C 2026-09-01-p1 2026-11-01-p; do cp "$HO/2026-01-01-demo.md" "$HO/$k.md"; done
cp "$HO/draft.md" "$HO/D.md"
cp "$HO/adhoc-a0000000.md" "$HO/adhoc-0a1b2c3d.md"

cp -Rp "$W" "$TPL"
# restore — the fixture as it was built.
restore() {
  local e
  for e in "$W"/* "$W"/.[!.]* "$HOME"/* "$HOME"/.[!.]*; do
    [ "$e" = "$HOME" ] || [ ! -e "$e" ] || rm -rf "$e" 2>/dev/null || rm -rf "$e"
  done
  cp -Rp "$TPL"/. "$W"/
}

# Run ids and binding nonces are <epoch>-<pid>-<random>; the run log's start
# row names the implementation that started the run. An --adhoc or --project
# call with no session id and no --key draws a random key (RANDOM_KEY=1).
RANDOM_KEY=0
mask() {
  if [ "$RANDOM_KEY" = 1 ]; then
    sed -E -e 's/[0-9]{10}-[0-9]+-[0-9]+/RUNID/g' -e 's/ impl=(node|sh) / impl=IMPL /g' -e 's/adhoc-[0-9a-f]{8}/adhoc-KEY/g'
  else
    sed -E -e 's/[0-9]{10}-[0-9]+-[0-9]+/RUNID/g' -e 's/ impl=(node|sh) / impl=IMPL /g'
  fi
}
# dump — every file under the fixture, git's own files aside (its dagents
# locks kept), masked, path then bytes, ordered after masking.
dump() {
  local f text
  while IFS= read -r -d '' f; do
    case $f in */.git/dagents/*) ;; */.git/*) continue ;; esac
    text=""
    IFS= read -r -d '' text < "$f" || :
    printf '== %s\n%s\0' "$f" "$text"
  done < <(find "$W" \( -type f -o -type l \) -print0) | mask | LC_ALL=C sort -z | tr -d '\0'
}
# run_dir — the run files, path then bytes.
run_dir() {
  local f
  for f in "$REPO/.dagents/sdd/auto-run"/*; do printf '== %s\n' "$f"; cat "$f"; done
}
# side IMPL CMD DIR ARG… — one call under the probe, as SESSION_ENV says;
# stdout, stderr, exit and the files it leaves in $TMP/all.IMPL.
SESSION_ENV=()
side() {
  local impl=$1 cmd=$2 dir=$3 rc
  shift 3
  restore
  : > "$TMP/node-starts"
  (cd "$dir" && env ${SESSION_ENV[@]+"${SESSION_ENV[@]}"} PATH="$PROBE_PATH" DAGENTS_IMPL=$impl \
    bash "$SCRIPTS/$cmd" "$@" > "$TMP/out" 2> "$TMP/err" < /dev/null)
  rc=$?
  {
    printf '== stdout\n'; mask < "$TMP/out"
    printf '== stderr\n'; mask < "$TMP/err"
    printf '== exit %s\n' "$rc"
    dump
  } > "$TMP/all.$impl"
  printf -v "starts_$impl" '%s' "$(grep -c . "$TMP/node-starts")"
}

row=0
while IFS='|' read -r cmd cwd sess args; do
  [ -n "$cmd" ] || continue
  row=$((row + 1))
  [ $(((row - 1) % parts + 1)) = "$part" ] || continue
  eval "set -- $args"
  pre=() SESSION_ENV=()
  case $sess in
    opt) pre=(--session s-a) ;;
    opt:*) pre=(--session "${sess#opt:}") ;;
    env) SESSION_ENV=(CLAUDE_CODE_SESSION_ID=s-a) ;;
  esac
  case $cwd in repo) dir=$REPO ;; other) dir=$OTHER ;; wt) dir=$WT ;; esac
  name="$cmd from $cwd, session $sess: $args"
  RANDOM_KEY=0
  case "$sess $args " in none*--adhoc* | none*--project*) case "$args " in *--key*) ;; *) RANDOM_KEY=1 ;; esac ;; esac
  side sh "$cmd" "$dir" ${pre[@]+"${pre[@]}"} "$@"
  side node "$cmd" "$dir" ${pre[@]+"${pre[@]}"} "$@"
  # A dry run leaves the run directory as the fixture built it.
  dry_same=1
  case " $args " in *" --dry-run "*)
    run_dir > "$TMP/runs.node"
    restore
    run_dir > "$TMP/runs.fixture"
    cmp -s "$TMP/runs.node" "$TMP/runs.fixture" || dry_same=0 ;;
  esac
  want=1
  case $SHELL_ONLY in *" ${1:-} "*) [ "$cmd" = auto-run ] && want=0 ;; esac
  [ "$ALL_SHELL" = 0 ] || want=0
  if [ "$want" = 1 ]; then
    # The one usage line the port changes (the plan inventory's Changed
    # strings), and the diagnostic the platform's dirname prints for a plan
    # argument that reads as an option, which node does not reproduce (GNU,
    # BSD, and uutils's seven lines on ubuntu-latest).
    sed -e 's/1 failed (no handoff file, or jq or mktemp failed);/1 failed (no handoff file, or node failed);/' \
      -e '/^dirname: /d' -e "/^Try 'dirname --help'/d" -e '/^usage: dirname /d' \
      -e "/^error: unexpected argument '.*' found\$/,/^For more information, try '--help'\.\$/d" "$TMP/all.sh" > "$TMP/all.map"
  else
    cp "$TMP/all.sh" "$TMP/all.map"
  fi
  if cmp -s "$TMP/all.node" "$TMP/all.map" && [ "$starts_sh" = 0 ] && [ "$starts_node" = "$want" ] && [ "$dry_same" = 1 ]; then
    printf 'ok   - %s\n' "$name"
    pass=$((pass + 1))
  else
    printf 'FAIL - %s\n       node starts: shell %s, node %s (want %s)\n' "$name" "$starts_sh" "$starts_node" "$want"
    [ "$dry_same" = 1 ] || printf '       the dry run changed the run directory\n'
    diff "$TMP/all.map" "$TMP/all.node" | head -n 30 | sed 's/^/       /'
    fail=$((fail + 1))
  fi
done <<'TABLE'
auto-run|repo|env|pending
auto-run|repo|env|status
auto-run|repo|env|stop --reason 'a reason'
auto-run|repo|none|list
auto-run|repo|none|start --spec "$SPEC"
auto-run|repo|opt|after-compact
auto-run|repo|opt|api-error
auto-run|repo|opt|api-error --clear
auto-run|repo|opt|attach --plan "$PLAN"
auto-run|repo|opt|carried
auto-run|repo|opt|cd-prefix
auto-run|repo|opt|cd-prefix --dir "$QDIR"
auto-run|repo|opt|cd-prefix --dir "$WT"
auto-run|repo|opt|cd-prefix --dir
auto-run|repo|opt|cd-prefix x
auto-run|repo|opt|cd-prefix --dir "$PLAIN"
auto-run|repo|opt|cd-prefix --dir "$REPO/docs"
auto-run|repo|opt|cd-prefix --dir "$OTHER"
auto-run|repo|opt|cd-prefix --dir "$WTQ"
auto-run|repo|opt|cd-prefix --dir "$PLAIN/e${ESC}[2Jx"
auto-run|repo|opt|cd-prefix --dir "$WTLINK"
auto-run|other|opt|cd-prefix --dir "$OTHER/g"
auto-run|repo|opt:s-ws|cd-prefix
auto-run|repo|opt:s-none|cd-prefix --dir "$WT"
auto-run|repo|opt:s-none|cd-prefix --dir "$QDIR"
auto-run|repo|opt:s-none|cd-prefix --dir "$PLAIN"
auto-run|repo|opt:s-none|cd-prefix --dir "$REPO/docs"
auto-run|repo|opt:s-none|cd-prefix --dir "$OTHER"
auto-run|repo|opt:s-none|cd-prefix --dir "$WTQ"
auto-run|repo|opt:s-none|cd-prefix --dir "$PLAIN/e${ESC}[2Jx"
auto-run|repo|opt:s-none|cd-prefix --dir "$WTLINK"
auto-run|other|opt:s-none|cd-prefix --dir "$OTHER/g"
auto-run|repo|opt|clear
auto-run|repo|opt|clear --phase
auto-run|repo|opt|compacted
auto-run|repo|opt|compacted --seconds 120
auto-run|repo|opt|compacted --switch
auto-run|repo|opt|compacted --what
auto-run|repo|opt|counters
auto-run|repo|opt|decision add --id d1 --question 'Which store, again?'
auto-run|repo|opt|decision add --id d1 --question 'Which store?' --options 'sqlite | files' --opus-reason 'the spec is silent' --task 3
auto-run|repo|opt|decision add --id d1 --question q
auto-run|repo|opt|decision add --id d2 --question 'Retry count?'
auto-run|repo|opt|decision clear
auto-run|repo|opt|decision clear --id d1
auto-run|repo|opt|decision list
auto-run|repo|opt|failure
auto-run|repo|opt|failure --reason 'a reason'
auto-run|repo|opt|list
auto-run|repo|opt|pending
auto-run|repo|opt|phase execute
auto-run|repo|opt|phase final
auto-run|repo|opt|phase finish
auto-run|repo|opt|phase later
auto-run|repo|opt|phase plan
auto-run|repo|opt|phase spec
auto-run|repo|opt|rebind --to s-new
auto-run|repo|opt|rebind --to s-new --run "$RUN_B"
auto-run|repo|opt|resume
auto-run|repo|opt|resume --run "$RUN_B"
auto-run|repo|opt|resume --run legacy
auto-run|repo|opt|resume --run no-such-id
auto-run|repo|opt|resumed
auto-run|repo|opt|ruling add 'a ruling'
auto-run|repo|opt|ruling list
auto-run|repo|opt|setup-branch auto/w
auto-run|repo|opt|setup-branch main
auto-run|repo|opt|stalled
auto-run|repo|opt|start --spec "$SPEC"
auto-run|repo|opt|start --spec "$SPEC" --force
auto-run|repo|opt|start --spec "$SPEC" --isolation in-place
auto-run|repo|opt|start --spec "$SPEC" --isolation in-place --force
auto-run|repo|opt|start --spec "$SPEC" --isolation worktree
auto-run|repo|opt|start --spec "$SPEC" --isolation worktree --force
auto-run|repo|opt|start --spec "$SPEC" --register "$REG"
auto-run|repo|opt|start --spec "$SPEC" --register "$REG" --force
auto-run|repo|opt|start --spec "$SPEC" --register "$REG" --isolation ''
auto-run|repo|opt|start --spec "$SPEC" --register "$REG" --isolation In-Place
auto-run|repo|opt|start --spec "$SPEC" --register "$REG" --isolation elsewhere
auto-run|repo|opt|start --spec "$SPEC" --register "$REG" --isolation elsewhere --force
auto-run|repo|opt|start --spec "$SPEC" --register "$REG" --isolation in-place
auto-run|repo|opt|start --spec "$SPEC" --register "$REG" --isolation in-place --force
auto-run|repo|opt|start --spec "$SPEC" --register "$REG" --isolation inplace
auto-run|repo|opt|start --spec "$SPEC" --register "$REG" --isolation worktree
auto-run|repo|opt|start --spec "$SPEC" --register "$REG" --isolation worktree --force
auto-run|repo|opt|start --spec "$SPEC" --register "$REG" --isolation worktrees
auto-run|repo|opt|start --spec "$SPEC" --register "$REPO/$REG" --isolation in-place
auto-run|repo|opt|start --spec "$SPEC" --register "./$REG" --isolation in-place
auto-run|repo|opt|status
auto-run|repo|opt|stop
auto-run|repo|opt|stop --reason 'a reason'
auto-run|repo|opt|stop --stale
auto-run|repo|opt|stop --stale --dead
auto-run|repo|opt|stop --stale --run r-gone
auto-run|repo|opt|stop --stale --run r-unread
auto-run|repo|opt|stop --stale --run r-nope
auto-run|repo|opt|stop --stale --run r-gone --run r-dead
auto-run|repo|opt|stop --stale --dry-run
auto-run|repo|opt|stop --stale --dead --dry-run
auto-run|repo|env|stop --stale
auto-run|repo|opt|stop --stale x
auto-run|repo|opt|stop x
auto-run|repo|opt|switch
auto-run|repo|opt|task-complete
auto-run|repo|opt|total bogus
auto-run|repo|opt|total holds
auto-run|repo|opt|total panelFailures
auto-run|repo|opt|total reconcilePrompts
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 10000
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 100000
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 184999 --wave 3
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 185000 --wave 3
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 395249
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 395250
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 464999
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 465000
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 679999
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 680000
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 719999
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 720000
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 750000
auto-run|repo|opt|verdict --budget 465000 --window 800000 --tokens 900000
auto-run|repo|opt|verdict --tokens 1 --budget 1
auto-run|repo|opt|verdict --tokens 1 --budget 1 --window 1
auto-run|repo|opt|verdict --tokens 260000 --budget 300000 --window 400000
next-step|repo|env|--adhoc --key adhoc-467485b8 --phase build --next x
next-step|repo|env|--adhoc --phase build --next x
next-step|repo|env|--adhoc --phase design --next x
next-step|repo|env|--complete docs/dagents/plans/2026-11-01-demo.md
next-step|repo|env|--complete docs/dagents/plans/k.md
next-step|repo|env|--complete docs/plans/2026-01-01-demo.md
next-step|repo|env|--draft docs/dagents/specs/draft.md --next x
next-step|repo|env|--draft docs/plans/2026-01-02-other.md --next x
next-step|repo|env|--host codex --project
next-step|repo|env|--kept docs/dagents/plans/2026-11-01-demo.md
next-step|repo|env|--kept docs/dagents/plans/k.md
next-step|repo|env|--kept docs/plans/2026-01-01-demo.md
next-step|repo|env|--notes "$NOTES" docs/plans/2026-01-01-demo.md
next-step|repo|env|--print --adhoc --phase build --next x --launch-in "$WT"
next-step|repo|env|--print docs/dagents/plans/2026-11-01-demo.md
next-step|repo|env|--print docs/plans/2026-01-01-demo.md
next-step|repo|env|--project
next-step|repo|env|--project --keep-notes
next-step|repo|env|--target --adhoc --phase build --next x
next-step|repo|env|--target --complete docs/dagents/plans/2026-11-01-demo.md
next-step|repo|env|--target --complete docs/plans/2026-01-01-demo.md
next-step|repo|env|--target --draft docs/dagents/specs/draft.md --next x
next-step|repo|env|--target --draft docs/plans/2026-01-02-other.md --next x
next-step|repo|env|--target --kept docs/dagents/plans/2026-11-01-demo.md
next-step|repo|env|--target --kept docs/plans/2026-01-01-demo.md
next-step|repo|env|--target --project
next-step|repo|env|--target docs/dagents/plans/2026-11-01-demo.md
next-step|repo|env|--target docs/plans/2026-01-01-demo.md
next-step|repo|env|docs/dagents/plans/2026-11-01-demo.md
next-step|repo|env|docs/plans/2026-01-01-demo.md
next-step|repo|none|"$REPO/docs/plans/2026-01-01-quote.md"
next-step|repo|none|''
next-step|repo|none|--adhoc --key adhoc-467485b8 --phase build --next x
next-step|repo|none|--adhoc --key adhoc-c0dec0de --phase build --host claude --next x
next-step|repo|none|--adhoc --key adhoc-c0dec0de --phase build --host codex --next x
next-step|repo|none|--adhoc --key adhoc-c0dec0de --phase design --host codex --next x
next-step|repo|none|--adhoc --key adhoc-zz --phase build --next x
next-step|repo|none|--adhoc --next x
next-step|repo|none|--adhoc --phase build --host --next x
next-step|repo|none|--adhoc --phase build --host gemini --next x
next-step|repo|none|--adhoc --phase build --next x
next-step|repo|none|--adhoc --phase design
next-step|repo|none|--adhoc --phase design --next x docs/plans/2026-01-01-demo.md
next-step|repo|none|--adhoc --phase plan --next x
next-step|repo|none|--complete docs/dagents/plans/2026-09-01-p1.md
next-step|repo|none|--complete docs/dagents/plans/2026-11-29-data-gates.md
next-step|repo|none|--complete docs/dagents/plans/2026-11-29-data-lane.md
next-step|repo|none|--complete docs/dagents/plans/b.md --launch-in "$WT"
next-step|repo|none|--complete docs/plans/2026-01-01-codex.md
next-step|repo|none|--complete docs/plans/2026-01-01-demo.md
next-step|repo|none|--complete docs/plans/2026-01-01-lastword.md
next-step|repo|none|--complete docs/superpowers/plans/billing.md
next-step|repo|none|--complete docs/superpowers/plans/c1.md
next-step|repo|none|--complete docs/superpowers/plans/inc2.md
next-step|repo|none|--complete docs/superpowers/plans/other.md
next-step|repo|none|--draft docs/specs/draft.md
next-step|repo|none|--draft docs/specs/draft.md --host codex --next x
next-step|repo|none|--draft docs/specs/draft.md --next x
next-step|repo|none|--draft docs/specs/missing.md --next x
next-step|repo|none|--handoff "$REPO/.dagents/handoff/C.md"
next-step|repo|none|--kept --notes "$REPO/.dagents/handoff/2026-01-01-demo.md" docs/plans/2026-01-01-demo.md
next-step|repo|none|--kept docs/dagents/plans/2026-11-01-p.md
next-step|repo|none|--kept docs/dagents/plans/k.md
next-step|repo|none|--kept docs/plans/2026-01-01-demo.md
next-step|repo|none|--key adhoc-467485b8 docs/plans/2026-01-01-demo.md
next-step|repo|none|--notes "$NOTES" docs/plans/2026-01-01-demo.md
next-step|repo|none|--notes "$REPO/.dagents/handoff/2026-01-01-demo.md" docs/plans/2026-01-01-demo.md
next-step|repo|none|--notes "$W/no-such-notes.md" docs/plans/2026-01-01-demo.md
next-step|repo|none|--print --complete docs/dagents/plans/2026-10-01-a.md
next-step|repo|none|--print --complete docs/dagents/plans/2026-11-01-demo.md
next-step|repo|none|--print --complete docs/dagents/plans/2026-11-01-p.md
next-step|repo|none|--print --complete docs/dagents/plans/2026-11-29-data-gates.md
next-step|repo|none|--print --complete docs/dagents/plans/2026-11-29-mp.md
next-step|repo|none|--print --complete docs/dagents/plans/b.md --launch-in "$WT"
next-step|repo|none|--print --complete docs/plans/2026-01-01-demo.md
next-step|repo|none|--print --complete docs/plans/2026-01-01-demo.md --launch-in "$OTHER"
next-step|repo|none|--print --complete docs/plans/2026-01-01-demo.md --launch-in "$PLAIN"
next-step|repo|none|--print --complete docs/plans/2026-01-01-demo.md --launch-in "$WT"
next-step|repo|none|--print --handoff "$REPO/.dagents/handoff/2026-09-01-p1.md"
next-step|repo|none|--print --handoff "$REPO/.dagents/handoff/2026-11-01-p.md"
next-step|repo|none|--print --handoff "$REPO/.dagents/handoff/D.md"
next-step|repo|none|--print --handoff "$REPO/.dagents/handoff/adhoc-0a1b2c3d.md"
next-step|repo|none|--print --handoff "$REPO/.dagents/handoff/adhoc-a0000000.md"
next-step|repo|none|--print --handoff "$REPO/.dagents/handoff/b.md"
next-step|repo|none|--print --handoff "$REPO/.dagents/handoff/k.md"
next-step|repo|none|--print --handoff .dagents/handoff/D.md
next-step|repo|none|--print --kept docs/dagents/plans/2026-11-01-demo.md
next-step|repo|none|--print --kept docs/dagents/plans/k.md
next-step|repo|none|--print --latest
next-step|repo|none|--print --project
next-step|repo|none|--print docs/dagents/plans/2026-10-01-a.md
next-step|repo|none|--print docs/dagents/plans/2026-11-01-demo.md
next-step|repo|none|--print docs/dagents/plans/2026-11-01-p.md
next-step|repo|none|--print docs/dagents/plans/2026-11-02-three.md
next-step|repo|none|--print docs/dagents/plans/k.md
next-step|repo|none|--project --key adhoc-legacy-main
next-step|repo|none|--target --adhoc --phase build --next x
next-step|repo|none|--target --handoff "$REPO/x.md"
next-step|repo|none|--target docs/k.md
next-step|repo|none|--target docs/plans/2026-01-01-demo.md
next-step|repo|none|--target docs/plans/missing.md
next-step|repo|none|docs/dagents/plans/2026-11-01-demo.md
next-step|repo|none|docs/plans/2026-01-01-blocked.md
next-step|repo|none|docs/plans/2026-01-01-codex.md
next-step|repo|none|docs/plans/2026-01-01-demo.md
next-step|repo|none|docs/plans/2026-01-01-empty.md
next-step|repo|none|docs/plans/2026-01-01-inline.md
next-step|repo|none|docs/plans/2026-01-01-quote.md
next-step|repo|none|docs/plans/2026-01-02-other.md
next-step|repo|none|docs/plans/empty.md
next-step|repo|none|docs/plans/missing.md
next-step|repo|none|docs/plans/no-such-plan.md
next-step|repo|none|docs/superpowers/plans/inc3.md
auto-run|repo|opt:s-none|after-compact
auto-run|other|opt|after-compact
auto-run|repo|opt:s-none|api-error
auto-run|other|opt|api-error
auto-run|repo|opt:s-none|attach --plan "$PLAN"
auto-run|other|opt|attach --plan "$PLAN"
auto-run|repo|opt:s-none|carried
auto-run|other|opt|carried
auto-run|repo|opt:s-none|cd-prefix
auto-run|other|opt|cd-prefix
auto-run|repo|opt:s-none|clear
auto-run|other|opt|clear
auto-run|repo|opt:s-none|compacted
auto-run|other|opt|compacted
auto-run|repo|opt:s-none|counters
auto-run|other|opt|counters
auto-run|repo|opt:s-none|decision add --id d1 --question 'Which store, again?'
auto-run|other|opt|decision add --id d1 --question 'Which store, again?'
auto-run|repo|opt:s-none|decision clear
auto-run|other|opt|decision clear
auto-run|repo|opt:s-none|decision list
auto-run|other|opt|decision list
auto-run|repo|opt:s-none|failure
auto-run|other|opt|failure
auto-run|repo|opt:s-none|list
auto-run|other|opt|list
auto-run|repo|opt:s-none|pending
auto-run|other|opt|pending
auto-run|repo|opt:s-none|phase execute
auto-run|other|opt|phase execute
auto-run|repo|opt:s-none|rebind --to s-new
auto-run|other|opt|rebind --to s-new
auto-run|repo|opt:s-none|resume
auto-run|other|opt|resume
auto-run|repo|opt:s-none|resumed
auto-run|other|opt|resumed
auto-run|repo|opt:s-none|ruling add 'a ruling'
auto-run|other|opt|ruling add 'a ruling'
auto-run|repo|opt:s-none|ruling list
auto-run|other|opt|ruling list
auto-run|repo|opt:s-none|setup-branch auto/w
auto-run|other|opt|setup-branch auto/w
auto-run|repo|opt:s-none|stalled
auto-run|other|opt|stalled
auto-run|repo|opt:s-none|start --spec "$SPEC"
auto-run|other|opt|start --spec "$SPEC"
auto-run|repo|opt:s-none|status
auto-run|other|opt|status
auto-run|repo|opt:s-none|stop
auto-run|other|opt|stop
auto-run|repo|opt:s-none|switch
auto-run|other|opt|switch
auto-run|repo|opt:s-none|task-complete
auto-run|other|opt|task-complete
auto-run|repo|opt:s-none|total bogus
auto-run|other|opt|total bogus
auto-run|repo|opt:s-none|verdict --budget 465000 --window 800000 --tokens 10000
auto-run|other|opt|verdict --budget 465000 --window 800000 --tokens 10000
TABLE

# --- start in place under its own finish lock: s-lock takes the lock of a
# scratch copy of the fixture's checkout, moves HEAD off the lock's
# primaryBranch and starts a run in place, so it calls as that run; then it
# starts again in place (--force), which both sides do, on HEAD's branch.
# Part 1 only: it is no table row.
LREPO="$W/lockrepo"
# lock_side IMPL — that second start on IMPL; stdout, stderr, exit and the files it
# leaves in $TMP/lock.IMPL, the lock's primaryBranch in $TMP/lock-branch.IMPL
# and the new run's base in $TMP/lock-base.IMPL.
lock_side() {
  local impl=$1 rc
  restore
  : > "$TMP/lock-setup.$impl"
  cp -Rp "$REPO" "$LREPO"
  rm -rf "$LREPO/.wt" "$LREPO/.git/worktrees" "$LREPO/.dagents/sdd/auto-run"
  beat s-lock
  (cd "$LREPO" && DAGENTS_IMPL=sh bash "$SCRIPTS/finish-lock" --session s-lock take > "$TMP/take.out" 2>&1 < /dev/null) \
    || { echo "finish-lock take failed:"; cat "$TMP/take.out"; } >> "$TMP/lock-setup.$impl"
  git -C "$LREPO" switch -q -c s-lock-head
  (cd "$LREPO" && DAGENTS_IMPL=sh bash "$SCRIPTS/auto-run" --session s-lock start --spec "$SPEC" --isolation in-place > "$TMP/take.out" 2>&1 < /dev/null) \
    || { echo "the first start failed:"; cat "$TMP/take.out"; } >> "$TMP/lock-setup.$impl"
  : > "$TMP/node-starts"
  (cd "$LREPO" && PATH="$PROBE_PATH" DAGENTS_IMPL=$impl \
    bash "$SCRIPTS/auto-run" --session s-lock start --spec "$SPEC" --isolation in-place --force > "$TMP/out" 2> "$TMP/err" < /dev/null)
  rc=$?
  {
    printf '== stdout\n'; mask < "$TMP/out"
    printf '== stderr\n'; mask < "$TMP/err"
    printf '== exit %s\n' "$rc"
    dump
  } > "$TMP/lock.$impl"
  jq -r '.primaryBranch // empty' < "$LREPO/.dagents/sdd/finish-lock.json" > "$TMP/lock-branch.$impl" 2>&1
  jq -rs 'map(select(.active == true)) | if length == 1 then .[0].base // empty else "\(length) active runs" end' \
    "$LREPO/.dagents/sdd/auto-run/"*.json > "$TMP/lock-base.$impl" 2>&1
}
if [ "$part" = 1 ]; then
  name="start in place under its own finish lock"
  lock_side sh
  lock_side node
  # A failed setup would leave the --force start as the session's first, which
  # passes on the old caller check too.
  if [ ! -s "$TMP/lock-setup.sh" ] && [ ! -s "$TMP/lock-setup.node" ] \
      && cmp -s "$TMP/lock.sh" "$TMP/lock.node" && grep -qx '== exit 0' "$TMP/lock.sh" \
      && [ -s "$TMP/lock-branch.sh" ] && ! grep -qx s-lock-head "$TMP/lock-branch.sh" \
      && grep -qx s-lock-head "$TMP/lock-base.sh" && grep -qx s-lock-head "$TMP/lock-base.node"; then
    printf 'ok   - %s\n' "$name"
    pass=$((pass + 1))
  else
    printf 'FAIL - %s\n       lock primaryBranch %s, base: shell %s, node %s\n' "$name" \
      "$(cat "$TMP/lock-branch.sh")" "$(cat "$TMP/lock-base.sh")" "$(cat "$TMP/lock-base.node")"
    cat "$TMP/lock-setup.sh" "$TMP/lock-setup.node" | head -n 20 | sed 's/^/       setup: /'
    diff "$TMP/lock.sh" "$TMP/lock.node" | head -n 30 | sed 's/^/       /'
    fail=$((fail + 1))
  fi
fi

# octal_side IMPL — stop --stale --dead past a run whose owner's beat ends in
# `ended 08`, which bash's arithmetic cannot read; outcome in $TMP/octal.IMPL.
octal_side() {
  local impl=$1 rc
  restore
  beat_text s-oct "$((NOW - 10))
ended 08"
  stale_run r-oct s-oct 09
  (cd "$REPO" && PATH="$PROBE_PATH" DAGENTS_IMPL=$impl \
    bash "$SCRIPTS/auto-run" --session s-a stop --stale --dead > "$TMP/out" 2> "$TMP/err" < /dev/null)
  rc=$?
  {
    printf '== stdout\n'; mask < "$TMP/out"
    printf '== stderr\n'; mask < "$TMP/err"
    printf '== exit %s\n' "$rc"
    dump
  } > "$TMP/octal.$impl"
}
if [ "$part" = 1 ]; then
  name="stop --stale --dead: an ended marker bash cannot read stops it as the shell does"
  octal_side sh
  octal_side node
  if cmp -s "$TMP/octal.sh" "$TMP/octal.node" && grep -qx '== exit 1' "$TMP/octal.sh" \
      && grep -q 'session-live.sh: line 112: 08: value too great for base' "$TMP/octal.sh"; then
    printf 'ok   - %s\n' "$name"
    pass=$((pass + 1))
  else
    printf 'FAIL - %s\n' "$name"
    diff "$TMP/octal.sh" "$TMP/octal.node" | head -n 30 | sed 's/^/       /'
    fail=$((fail + 1))
  fi
fi

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
