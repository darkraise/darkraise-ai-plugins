# Sourced. darkmem sync from the Claude Code hooks (darkmem store options spec
# §5): reconcile and pull at session start, a silent push at Stop. Defines
# functions only; each returns 0 whatever happens, since a hook must never fail
# on a sync. The session id is exported into every darkmem-sync call, so the
# run darkmem records is the session's, not the per-directory fallback.

. "${BASH_SOURCE[0]%[/\\]*}/roots.sh"
. "${BASH_SOURCE[0]%[/\\]*}/timeout.sh"
_DARKMEM_HOOK_SCRIPTS=$(cd "${BASH_SOURCE[0]%[/\\]*}/.." && pwd)

# No darkmem section and no applied family means no mapping and nothing in a
# mirror, and costs no node start: the common case for a home that never used
# darkmem. config.json alone says nothing, since every home has one.
_darkmem_configured() {
  [ -n "${HOME:-}" ] && command -v node >/dev/null 2>&1 && dforge_darkmem_possible
}

# _darkmem_watchdog SECONDS CMD... — CMD, killed with its children after
# SECONDS, where GNU timeout is missing (macOS ships none): an async hook's
# timeout is not enforced, so nothing else would stop it. set -m starts CMD in
# its own process group, which the kill takes whole, node included. SIGTERM
# first, SIGKILL after the grace period (DARKMEM_KILL_GRACE, 5 s) for a command
# that ignores it.
_darkmem_watchdog() {
  local seconds=$1 pid watchdog status monitor=1
  case $- in *m*) ;; *) monitor=0 ;; esac
  shift
  set -m
  "$@" &
  pid=$!
  (sleep "$seconds"; kill -TERM -- "-$pid"; sleep "${DARKMEM_KILL_GRACE:-5}"; kill -KILL -- "-$pid") >/dev/null 2>&1 &
  watchdog=$!
  wait "$pid" 2>/dev/null
  status=$?
  # A member of CMD's group that outlived it keeps the watchdog, so its
  # SIGTERM and SIGKILL still reach the survivor at the bound. The caller then
  # waits the full bound plus the grace, where GNU timeout returns when CMD
  # exits and leaves the survivor running; no darkmem-sync run leaves one.
  # Members TERMed with CMD may still be exiting when CMD's wait returns:
  # give them a second.
  local tries=0
  while [ "$tries" -lt 10 ] && kill -0 -- "-$pid" 2>/dev/null; do
    sleep 0.1
    tries=$((tries + 1))
  done
  if ! kill -0 -- "-$pid" 2>/dev/null; then
    kill -TERM -- "-$watchdog" 2>/dev/null
  fi
  wait "$watchdog" 2>/dev/null
  [ "$monitor" = 1 ] || set +m
  return "$status"
}

# _darkmem_bounded SECONDS CMD... — CMD under GNU timeout (timeout or
# gtimeout), else the watchdog; both escalate to SIGKILL after the same grace
# period. Only GNU timeout will do: it signals CMD's whole process group, where
# uutils' timeout (0.10.0) signals CMD alone and leaves its children running.
_darkmem_bounded() {
  if dforge_timeout && "$DFORGE_TIMEOUT" --version 2>/dev/null | grep -q 'GNU coreutils'; then
    "$DFORGE_TIMEOUT" -k "${DARKMEM_KILL_GRACE:-5}" "$@"
  else
    _darkmem_watchdog "$@"
  fi
}

# _darkmem_run DIR SID SECONDS COMMAND — darkmem-sync COMMAND in DIR, bounded.
_darkmem_run() {
  (cd "$1" 2>/dev/null && export DFORGE_SESSION_ID=$2 && _darkmem_bounded "$3" bash "$_DARKMEM_HOOK_SCRIPTS/darkmem-sync" "$4" </dev/null)
}

# _darkmem_fit MAXLINES MAXCHARS — the lines on stdin, fitted. Unindented lines
# (a family's reconcile line, a conflict, a failure, a summary) are kept in
# order until the first one the character room cannot hold, so no later line
# stands in for it; indented detail lines fill what is left of both rooms; one
# closing line counts what was left out. 100 characters stay free for that line.
_darkmem_fit() {
  awk -v maxlines="$1" -v maxchars="$2" '
    { line[NR] = $0; detail[NR] = ($0 ~ /^[ \t]/) }
    END {
      room = maxchars - 100
      for (i = 1; i <= NR; i++) {
        if (detail[i]) { details++; continue }
        size = length(line[i]) + 1
        if (!full && used + size <= room) { keep[i] = 1; used += size; tops++ } else full = 1
      }
      slots = maxlines - tops
      if (details > slots) slots--
      for (i = 1; i <= NR; i++) {
        if (!detail[i] || slots <= 0) continue
        size = length(line[i]) + 1
        if (used + size <= room) { keep[i] = 1; used += size; slots--; shown++ }
      }
      for (i = 1; i <= NR; i++) if (keep[i]) print line[i]
      if (NR > tops + shown) printf "darkmem-sync: %d more lines; run darkmem-sync reconcile or status to see them\n", NR - tops - shown
    }'
}

# _darkmem_session_step DIR SID SECONDS COMMAND — one session-start step, its
# output merged; 124 (GNU timeout) or 143 and 137 (the watchdog's TERM and
# KILL) mean it overran SECONDS.
_darkmem_session_step() {
  local status
  DARKMEM_SYNC_LOCK_WAIT_MS=10000 _darkmem_run "$@" 2>&1
  status=$?
  case $status in
    124 | 137 | 143) echo "darkmem-sync did not finish at session start; run darkmem-sync $4 by its plugin-root path" ;;
  esac
  return 0
}

# darkmem_session_lines DIR SID [ROOM] [SECONDS] — reconcile's and pull's lines
# for the session start note, without notes, "nothing to pull" or a pull
# summary that reports nothing, fitted by _darkmem_fit: the 20-line cap
# applies to indented detail lines and the closing count line, while
# unindented lines are bounded only by ROOM characters (default: no character
# limit), which session-start.sh sets from its 9500-character budget. A
# malformed config prints its one-line reason
# instead. A repository that is disabled or unmapped still reconciles while a
# family is in the mirror, so that family moves back.
#
# SECONDS (default 270) is all the time the two may take, kill grace included:
# a hook killed at its timeout loses the whole note, the entry point with it.
# Reconcile gets what pull's 60 seconds leave, up to 200; pull what reconcile
# left, up to 60; a step left under 10 seconds is skipped with a line. Each
# step is bounded again at DARKMEM_SESSION_STEP_SECONDS (20), so a slow sync
# delays the session's first prompt by seconds rather than minutes, and waits
# up to 10 seconds, below that bound, for a mirror lock a Stop push still
# running in the background may hold. A step that overruns its bound is one
# line naming the command to run by hand.
darkmem_session_lines() {
  local reason status end grace bound step
  _darkmem_configured || return 0
  reason=$( (dforge_docs_store "$1" >/dev/null) 2>&1 )
  status=$?
  [ "$status" = 0 ] || { printf '%s\n' "$reason" | head -n 1; return 0; }
  (dforge_project "$1") >/dev/null 2>&1 \
    || [ "$( (dforge_docs_store "$1") 2>/dev/null)" = darkmem ] \
    || [ "$( (dforge_progress_store "$1") 2>/dev/null)" = darkmem ] \
    || return 0
  end=$(( SECONDS + ${4:-270} )) grace=${DARKMEM_KILL_GRACE:-5} step=${DARKMEM_SESSION_STEP_SECONDS:-20}
  {
    bound=$(( end - SECONDS - 60 - 2 * grace ))
    [ "$bound" -le 200 ] || bound=200
    if [ "$bound" -lt 10 ]; then
      echo "darkmem-sync: reconcile and pull skipped at session start: too little of the hook's time is left; run darkmem-sync reconcile, then pull"
    else
      [ "$bound" -le "$step" ] || bound=$step
      _darkmem_session_step "$1" "$2" "$bound" reconcile
      bound=$(( end - SECONDS - grace ))
      [ "$bound" -le 60 ] || bound=60
      if [ "$bound" -lt 10 ]; then
        echo "darkmem-sync: pull skipped at session start: too little of the hook's time is left; run darkmem-sync pull"
      else
        [ "$bound" -le "$step" ] || bound=$step
        _darkmem_session_step "$1" "$2" "$bound" pull
      fi
    fi
  } \
    | tr -d '\r' \
    | grep -v -e '^note:' -e 'nothing to pull' -e 'reconcile moves it back$' -e 'until darkmemEnabled is set$' \
        -e '^darkmem-sync pull: 0 documents, 0 ledgers, 0 checkpoints; 0 conflicts, 0 failures$' \
    | _darkmem_fit 20 "${3:-1000000}"
  return 0
}

# darkmem_push_quietly DIR SID — the background Stop push
# (scripts/darkmem-stop-push.sh). Nothing it prints would reach anyone. It
# refuses at once when the mirror lock is held (a wait of 1 ms; 0 would mean the
# 100 s default), so Stop pushes never queue up ahead of a skill's own push or
# the next session's reconcile; the next stop pushes what this one missed. The
# config lookup (a node start) and the push are bounded apart: a bound around
# both would not reach the push, which runs in a process group of its own.
darkmem_push_quietly() {
  _darkmem_configured || return 0
  _darkmem_bounded 30 bash -c '. "$1" && dforge_project "$2"' darkmem-push "$_DARKMEM_HOOK_SCRIPTS/lib/roots.sh" "$1" >/dev/null 2>&1 || return 0
  DARKMEM_SYNC_LOCK_WAIT_MS=1 _darkmem_run "$1" "$2" 100 push >/dev/null 2>&1
  return 0
}
