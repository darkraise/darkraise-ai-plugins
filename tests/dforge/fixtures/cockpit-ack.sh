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
    while [ -d "$home" ] && kill -0 "$owner" 2>/dev/null; do
      for f in "$dir"/*.json; do
        [ -f "$f" ] || continue
        text=""
        # A binding removed between the test and the read is not echoed: the
        # empty .seen written for it would land in a directory being removed.
        { IFS= read -r -d '' text || :; } < "$f" || continue
        [ "${last[$f]-}" != "$text" ] || continue
        printf '%s' "$text" > "${f%.json}.seen" && last[$f]=$text
      done
      if [ -n "$idle" ]; then
        # Any status but a timeout means the read did not wait.
        read -r -t 0.05 -u "$idle" _
        [ $? -gt 128 ] || idle=""
      else
        sleep 0.05
      fi
    done
    rm -f "$fifo"
  ) >/dev/null 2>&1 </dev/null & )
}
