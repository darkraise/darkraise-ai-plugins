#!/usr/bin/env bash
# The Node port of auto-run's start, resume and binding subcommands: each call
# runs once through the shell and once through node from the same files, and
# both print the same, exit the same and leave the same run state, bindings,
# .seen echoes, registers and run log, once run ids and nonces are masked.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/fixtures/run-state.sh"
AR="$HERE/../../plugins/dforge/scripts/auto-run"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
same() { # same <name> <file> <want file> — byte for byte
  if cmp -s "$2" "$3"; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n' "$1"; diff "$3" "$2" | head -n 20 | sed 's/^/       /'; fail=$((fail + 1)); fi
}

command -v node >/dev/null 2>&1 || { echo "node-port-auto-run-binding tests: node is required but not on PATH" >&2; exit 2; }
TMP="$(mktemp -d)"
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m -l "$TMP"); fi
path_entry() { if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
. "$HERE/fixtures/cockpit-ack.sh"
cockpit_ack_start "$HOME"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1 DFORGE_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
unset DFORGE_BUDGET DFORGE_JQ DFORGE_FLOCK DFORGE_IMPL DFORGE_NODE_VERSION_FOR_TEST DFORGE_CORE_DIR_FOR_TEST \
  DFORGE_PAUSE_AT DFORGE_PAUSE_DIR DFORGE_FAIL_AT DFORGE_BIND_WAIT DFORGE_PREFLIGHT_FREE \
  DR_SUPERPOWERS_BUDGET DR_SUPERPOWERS_JQ CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_PROJECT_DIR
unset CLAUDE_CODE_SESSION_ID
unset AR_SESSION AR_VERSION_CHECKED AR_RUN_FILE AR_RUN_FILE_SESSION AR_RESOLVE AR_LOCK_PRIMARY
NOW=1700000000
export DFORGE_NOW=$NOW AR_NO_BUDGET_LINE=1

# The Node-start probe: a node on PATH that records each start, then runs node.
REAL_NODE=$(command -v node)
mkdir -p "$TMP/probe"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "$$" >> %q\nexec %q "$@"\n' "$TMP/node-starts" "$REAL_NODE" > "$TMP/probe/node"
chmod +x "$TMP/probe/node"
PROBE_PATH="$(path_entry "$TMP/probe"):$PATH"

beat() { # beat <session>: the heartbeat a live cockpit writes, on the pinned clock
  local f
  f="$HOME/.claude/dforge/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "$NOW" > "$f"
}
repo() { git init -q -b main "$1" && git -C "$1" commit -q --allow-empty -m init; }
SPEC=docs/dforge/specs/2026-10-13-widget-design.md
sh_ar() { # sh_ar DIR ARG… — a fixture step through the shell
  (cd "$1" && DFORGE_IMPL=sh bash "$AR" "${@:2}" >/dev/null 2>&1)
}

# Run ids and binding nonces are <epoch>-<pid>-<random>; the start row of the
# run log names the implementation that started the run.
mask() { sed -E -e 's/[0-9]{10}-[0-9]+-[0-9]+/RUNID/g' -e 's/ impl=(node|sh) / impl=IMPL /g'; }

# side IMPL DIR ARG… — one call under the probe: its masked stdout, stderr and
# exit in $TMP/{out,err,rc}.IMPL, its node starts in starts_IMPL.
side() {
  local impl=$1 dir=$2
  shift 2
  : > "$TMP/node-starts"
  (cd "$dir" && PATH="$PROBE_PATH" DFORGE_IMPL=$impl bash "$AR" "$@" > "$TMP/raw.out" 2> "$TMP/raw.err")
  printf '%s' "$?" > "$TMP/rc.$impl"
  mask < "$TMP/raw.out" > "$TMP/out.$impl"
  mask < "$TMP/raw.err" > "$TMP/err.$impl"
  printf -v "starts_$impl" '%s' "$(grep -c . "$TMP/node-starts")"
}

WATCH=()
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
# tree_dump — every file under the watched directories, masked, path then body.
tree_dump() {
  local d f
  settle_seen
  # Ordered after masking: run files whose ids share the pinned epoch sort by
  # their pids, which Windows hands out in no order.
  for d in "${WATCH[@]}"; do
    [ -d "$d" ] || continue
    while IFS= read -r -d '' f; do
      printf '== %s\n' "$f"
      cat "$f"
      printf '\0'
    done < <(find "$d" -type f -print0)
  done | mask | LC_ALL=C sort -z | tr -d '\0'
}
# differ_files NAME DIR ARG… — the shell and node, each from the same files,
# give the same stdout, stderr, exit and files; node starts once. Node's
# files are kept for the next case.
differ_files() {
  local i d
  settle_seen
  i=0
  for d in "${WATCH[@]}"; do
    rm -rf "$TMP/snap.$i"
    [ ! -d "$d" ] || cp -R "$d" "$TMP/snap.$i"
    i=$((i + 1))
  done
  side sh "${@:2}"
  tree_dump > "$TMP/files.sh"
  i=0
  for d in "${WATCH[@]}"; do
    # A late cockpit echo can land while the tree is removed; remove it again.
    rm -rf "$d" 2>/dev/null || rm -rf "$d"
    [ ! -d "$TMP/snap.$i" ] || cp -R "$TMP/snap.$i" "$d"
    i=$((i + 1))
  done
  side node "${@:2}"
  tree_dump > "$TMP/files.node"
  # The one usage line the port changes (the plan inventory's Changed strings).
  sed "s/1 failed (no handoff file, or jq or mktemp failed);/1 failed (no handoff file, or node failed);/" "$TMP/err.sh" > "$TMP/err.map" \
    && mv "$TMP/err.map" "$TMP/err.sh"
  same "$1: stdout" "$TMP/out.node" "$TMP/out.sh"
  same "$1: stderr" "$TMP/err.node" "$TMP/err.sh"
  same "$1: exit" "$TMP/rc.node" "$TMP/rc.sh"
  same "$1: files" "$TMP/files.node" "$TMP/files.sh"
  check "$1: one node start" "$starts_node" 1
}

A="$TMP/a" B="$TMP/b" C="$TMP/c" E="$TMP/e" F="$TMP/f" G="$TMP/g" NOREPO="$TMP/norepo"
for r in "$A" "$B" "$C" "$E" "$F" "$G"; do repo "$r"; WATCH+=("$r/.dforge" "$r/docs"); done
mkdir -p "$NOREPO"
WATCH+=("$HOME/.claude/dforge")
for s in s-a s-b s-c s-d s-e s-f s-g s-gone; do beat "$s"; done

# --- start ---
differ_files "start, in-place" "$A" --session s-a start --spec "$SPEC" --isolation in-place
check "start, in-place: the register is printed" "$(cat "$TMP/out.node")" "docs/dforge/registers/$(date -d "@$NOW" +%Y-%m-%d 2>/dev/null || date -r "$NOW" +%Y-%m-%d)-widget-auto.md"
check "start, in-place: the run is active" "$(_rs_field "$(run_state_file "$A" s-a)" active)" true
differ_files "start, the session owns a run" "$A" --session s-a start --spec "$SPEC"
check "start, the session owns a run: refused" "$(cat "$TMP/rc.sh")" 4
differ_files "start --force, worktree" "$A" --session s-a start --spec "$SPEC" --force
mkdir -p "$B/docs/dforge/registers"
printf '# Given\n\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n' > "$B/docs/dforge/registers/given.md"
differ_files "start --register" "$B" --session s-b start --spec "$SPEC" --register docs/dforge/registers/given.md
check "start --register: Covers is set" "$(grep -c "^\*\*Covers:\*\* $SPEC\$" "$B/docs/dforge/registers/given.md")" 1
differ_files "start, no live cockpit" "$B" --session s-nobeat start --spec "$SPEC"
differ_files "start, outside a repository" "$NOREPO" --session s-b start --spec "$SPEC"
differ_files "start, no session" "$B" start --spec "$SPEC"
for args in "start" "start --spec" "start --spec $SPEC --isolation bad" "start --spec $SPEC --bogus" "start --register r.md"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$B" --session s-b $args
done
# Rule b: a live in-place run's checkout, then the forced start that stops it.
differ_files "start, in-place in C" "$C" --session s-c start --spec "$SPEC" --isolation in-place
differ_files "start, another session's workspace" "$C" --session s-d start --spec "$SPEC" --isolation in-place
check "start, another session's workspace: refused" "$(cat "$TMP/rc.sh")" 4
differ_files "start --force, another session's workspace" "$C" --session s-d start --spec "$SPEC" --isolation in-place --force
check "start --force, another session's workspace: s-c's run stopped" "$(cat "$C"/.dforge/sdd/auto-run/*.json | grep -c '"stopped": "replaced by session s-d')" 1
git -C "$C" worktree add -q -b side "$TMP/c-side"
WATCH+=("$TMP/c-side/.dforge")
differ_files "start from a linked worktree" "$TMP/c-side" --session s-e start --spec "$SPEC" --register docs/dforge/registers/side.md
printf '# Given\n\n**Covers:** -\n' > "$G/docs-given.md"
mkdir -p "$G/docs/dforge/registers"
cp "$G/docs-given.md" "$G/docs/dforge/registers/given.md"
(export DFORGE_FAIL_AT=ar-set-covers; differ_files "start, Covers cannot be set" "$G" --session s-g start --spec "$SPEC" --register docs/dforge/registers/given.md; echo "$pass $fail" > "$TMP/counts")
read -r pass fail < "$TMP/counts"
check "start, Covers cannot be set: said" "$(grep -c 'could not set \*\*Covers:\*\*' "$TMP/err.node")" 1

# --- attach ---
differ_files "attach" "$A" --session s-a attach --plan docs/dforge/plans/p.md
check "attach: the plan is recorded" "$(_rs_field "$(run_state_file "$A" s-a)" plan)" docs/dforge/plans/p.md
differ_files "attach, no run bound" "$A" --session s-none attach --plan p.md
for args in "attach" "attach --plan" "attach --plan p.md x" "attach --spec p.md"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$A" --session s-a $args
done

# --- clear ---
differ_files "clear, no first prompt from next-step" "$A" --session s-a clear
mkdir -p "$F/.dforge/handoff"
cat > "$F/.dforge/handoff/adhoc-0a1b2c3d.md" <<'EOF'
# Handoff

Launch in `/x`:

```
cd '/x' && claude --model opus --effort high
```

Paste as the first prompt:

```
Resume the work with dforge:resume-execution.
Second line.
```
<!-- next-step: kind=adhoc key=adhoc-0a1b2c3d session=s-f subject=x at=1 -->
EOF
differ_files "start, in-place in F" "$F" --session s-f start --spec "$SPEC" --isolation in-place
differ_files "clear" "$F" --session s-f clear
check "clear: pending clear" "$(_rs_field "$(run_state_file "$F" s-f)" pending)" clear
differ_files "clear --phase" "$F" --session s-f clear --phase
differ_files "clear, second self-resume" "$F" --session s-f clear
differ_files "clear, third self-resume stops the run" "$F" --session s-f clear
check "clear, third self-resume stops the run: exit 5" "$(cat "$TMP/rc.node")" 5
differ_files "clear, no run bound" "$F" --session s-f clear
for args in "clear x" "clear --phase x" "clear --stage"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$F" --session s-f $args
done
differ_files "start, in-place in F again" "$F" --session s-f start --spec "$SPEC" --isolation in-place
differ_files "clear, from another checkout" "$B" --session s-f clear
check "clear, from another checkout: exit 7" "$(cat "$TMP/rc.node")" 7

# --- setup-branch ---
git -C "$F" switch -q -c feat
printf 'x\n' > "$F/scratch.txt"
differ_files "setup-branch, the base branch" "$F" --session s-f setup-branch main
differ_files "setup-branch, HEAD elsewhere" "$F" --session s-f setup-branch other
printf 'y\n' > "$F/staged.txt"
git -C "$F" add staged.txt
differ_files "setup-branch, staged changes" "$F" --session s-f setup-branch feat
git -C "$F" reset -q staged.txt
differ_files "setup-branch" "$F" --session s-f setup-branch feat
check "setup-branch: the carried paths" "$(jq -c '.carried' < "$(run_state_file "$F" s-f)" | tr -d '\r')" '[".dforge/handoff/adhoc-0a1b2c3d.md","scratch.txt","staged.txt"]'
differ_files "setup-branch, already recorded" "$F" --session s-f setup-branch feat
differ_files "setup-branch, from another checkout" "$B" --session s-f setup-branch feat
for args in "setup-branch" "setup-branch a b"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: $args" "$F" --session s-f $args
done

# --- rebind ---
RUN=$(run_state_file "$A" s-a)
RID=$(run_state_id "$A" s-a)
differ_files "rebind, no clear waiting" "$A" --session s-new rebind --to s-new --run "$RID"
jq '.rebind = true | .pending = "clear"' < "$RUN" > "$TMP/run.json" && cp "$TMP/run.json" "$RUN"
differ_files "rebind, another run id" "$A" --session s-new rebind --to s-new --run nosuch
differ_files "rebind" "$A" --session s-new rebind --to s-new --run "$RID"
check "rebind: the run's session" "$(_rs_field "$RUN" session)" s-new
check "rebind: the new session's binding" "$(jq -r .primary < "$HOME/.claude/dforge/sessions/run/s-new.json" | tr -d '\r')" "$(jq -r .primary < "$HOME/.claude/dforge/sessions/run/s-a.json" | tr -d '\r')"
for args in "rebind --to s-x" "rebind --to s-x --run" "rebind --run r --to s-x" "rebind --to '' --run r"; do
  eval "set -- $args"
  differ_files "usage: $args" "$A" --session s-new "$@"
done
beat s-new

# --- stop, resume ---
differ_files "stop --reason" "$A" --session s-new stop --reason 'a test stop'
check "stop --reason: stopped" "$(_rs_field "$RUN" stopped)" "a test stop"
differ_files "stop, no run bound" "$A" --session s-new stop
differ_files "resume, no live cockpit" "$A" --session s-nobeat resume
differ_files "resume, two candidates" "$A" --session s-new resume
differ_files "resume --run, no such run" "$A" --session s-new resume --run nosuch
differ_files "resume --run" "$A" --session s-new resume --run "$RID"
check "resume --run: active again" "$(_rs_field "$RUN" active)" true
differ_files "resume, the run is active" "$A" --session s-new resume --run "$RID"
differ_files "stop" "$A" --session s-new stop
differ_files "resume, the run finished" "$A" --session s-new resume --run "$RID"
differ_files "resume, outside a repository" "$NOREPO" --session s-new resume
differ_files "resume, no session" "$A" resume
jq '.stopped = "a task was completed on the run base"' < "$RUN" > "$TMP/run.json" && cp "$TMP/run.json" "$RUN"
differ_files "resume, a guard stop" "$A" --session s-new resume --run "$RID"
for args in "resume x" "resume --run" "resume --run ''" "stop x" "stop --reason" "stop --reason a b" "stop --stale x"; do
  eval "set -- $args"
  differ_files "usage: $args" "$A" --session s-new "$@"
done
# An in-place run in execute whose branch is gone, and one on its base.
RUNB=$(run_state_file "$B" s-b)
sh_ar "$B" --session s-b stop --reason 'paused'
jq '.phase = "execute" | .isolation = "in-place" | .branch = "gone" | .base = "base"' < "$RUNB" > "$TMP/run.json" && cp "$TMP/run.json" "$RUNB"
differ_files "resume, the run's branch is gone" "$B" --session s-b resume
jq '.base = "main"' < "$RUNB" > "$TMP/run.json" && cp "$TMP/run.json" "$RUNB"
differ_files "resume, HEAD on the base" "$B" --session s-b resume

# --- stop --stale ---
sh_ar "$E" --session s-gone start --spec "$SPEC"
sh_ar "$E" --session s-gone decision add --id d1 --question 'Which one?'
sh_ar "$E" --session s-gone ruling add $'first ruling\nsecond line'
rm -f "$HOME/.claude/dforge/sessions/cockpit/s-gone"
differ_files "stop --stale" "$E" stop --stale
check "stop --stale: the stop line" "$(sed -n 1p "$TMP/out.node")" "auto-run: stopped RUNID ($SPEC) — owner session s-gone is gone (no beat, no transcript)"
check "stop --stale: the decision and the ruling" "$(sed -n '2,$p' "$TMP/out.node" | cut -c1-20)" "pending decision: {\"
ruling: first ruling
auto-run: end of sto"
differ_files "stop --stale, no gone owner" "$E" --session s-e stop --stale

# --- preflight ---
for args in "--isolation worktree" "--isolation in-place"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "preflight $args" "$A" preflight $args
done
for args in "" "--isolation" "--isolation bad" "--isolation worktree x"; do
  # shellcheck disable=SC2086 # the words are the arguments
  differ_files "usage: preflight $args" "$A" preflight $args
done

# --- a shell ruling add during a Node attach paused under the run's lock ---
sh_ar "$F" --session s-f phase spec
PAUSE="$TMP/pause"
mkdir -p "$PAUSE"
RUNF=$(run_state_file "$F" s-f)
: > "$TMP/node-starts"
(cd "$F" && PATH="$PROBE_PATH" DFORGE_IMPL=node DFORGE_PAUSE_AT=ar-update-locked DFORGE_PAUSE_DIR="$PAUSE" \
  bash "$AR" --session s-f attach --plan docs/dforge/plans/q.md > "$TMP/attach.out" 2>&1; echo $? > "$TMP/attach.rc") &
apid=$!
i=0
while [ "$i" -lt 300 ] && [ ! -e "$PAUSE/ar-update-locked.reached" ]; do sleep 0.05; i=$((i + 1)); done
check "concurrent: the Node attach reached the pause" "$([ -e "$PAUSE/ar-update-locked.reached" ] && echo yes)" yes
(cd "$F" && DFORGE_IMPL=sh bash "$AR" --session s-f ruling add 'a concurrent ruling' > "$TMP/ruling.out" 2>&1; echo $? > "$TMP/ruling.rc") &
rpid=$!
sleep 1
check "concurrent: the shell's ruling waits for the lock" "$(jq -r '.rulings | length' < "$RUNF" | tr -d '\r')" 0
: > "$PAUSE/ar-update-locked.go"
wait "$apid"
wait "$rpid"
check "concurrent: attach exit" "$(cat "$TMP/attach.rc")" 0
check "concurrent: ruling add exit" "$(cat "$TMP/ruling.rc")" 0
check "concurrent: the plan is kept" "$(_rs_field "$RUNF" plan)" docs/dforge/plans/q.md
check "concurrent: the ruling is kept" "$(jq -r '.rulings[0]' < "$RUNF" | tr -d '\r')" "a concurrent ruling"
check "concurrent: one node start" "$(grep -c . "$TMP/node-starts")" 1

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
