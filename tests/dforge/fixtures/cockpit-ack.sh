# Sourced by suites that start an auto run. Stands in for the cockpit's echo
# of a session's run binding (syncBinding in
# plugins/dforge/hooks/cockpit/register.tsx), which start and resume wait for.

# cockpit_ack_start HOME_DIR — one background loop that copies each run
# binding under HOME_DIR whose content changed to its .seen name. It ends by
# itself once HOME_DIR is removed or the calling shell is gone, so a suite
# killed before its EXIT trap leaves no loop behind; no suite kills it.
cockpit_ack_start() {
  local home=$1 owner=$$
  mkdir -p "$home" || return
  # Forked twice, so the loop is no child of the suite and a bare wait in it
  # does not wait for the loop.
  ( (
    trap - EXIT
    dir="$home/.claude/dforge/sessions/run"
    declare -A last=()
    # A timed read on a FIFO nobody writes to waits without starting a
    # process. sleep starts one per pass, which under Git Bash kept a third
    # of a core busy for as long as the suite ran. Opened for reading and
    # writing, the FIFO never reports end of file.
    idle="" fifo="${TMPDIR:-/tmp}/cockpit-ack.$BASHPID.$RANDOM"
    if ! { mkfifo "$fifo" && exec {idle}<>"$fifo"; }; then idle=""; fi
    log=""; if [ -n "${COCKPIT_ACK_LOG:-}" ]; then log=$COCKPIT_ACK_LOG; ! command -v cygpath >/dev/null 2>&1 || log=$(cygpath -u "$log"); log="$log.$owner.$BASHPID"; fi
    say() { [ -z "$log" ] || printf '%(%H:%M:%S)T %s\n' -1 "$*" >> "$log"; }
    say "start owner=$owner pid=$BASHPID home=$home fifo=${idle:-none}"
    passes=0 beat=$SECONDS
    while [ -d "$home" ] && kill -0 "$owner" 2>/dev/null; do
      passes=$((passes + 1))
      if [ $((SECONDS - beat)) -ge 5 ]; then say "beat passes=$passes fifo=${idle:-none}"; beat=$SECONDS; fi
      for f in "$dir"/*.json; do
        [ -f "$f" ] || continue
        text=""
        IFS= read -r -d '' text < "$f"
        [ "${last[$f]-}" != "$text" ] || continue
        if printf '%s' "$text" > "${f%.json}.seen"; then last[$f]=$text; say "ack ${f##*/}"; else say "ack-failed ${f##*/}"; fi
      done
      if [ -n "$idle" ]; then
        # Any status but a timeout means the read did not wait.
        read -r -t 0.05 -u "$idle" _
        rs=$?
        [ $rs -gt 128 ] || { say "fifo read status=$rs, falling back to sleep"; idle=""; }
      else
        sleep 0.05
      fi
    done
    say "end passes=$passes home=$([ -d "$home" ] && echo y || echo n) owner=$(kill -0 "$owner" 2>/dev/null && echo y || echo n)"
    rm -f "$fifo"
  ) >/dev/null 2>>"${COCKPIT_ACK_LOG:-/dev/null}${COCKPIT_ACK_LOG:+.$$.err}" </dev/null & )
}
