#!/usr/bin/env bash
# lib/lock.sh: a reclaim removes only the lock instance it judged.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/../../plugins/dagents/scripts/lib/lock.sh"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
LOCK="$TMP/x.lockd"

# The owner a reclaim read releases and exits while the reclaim checks it, and
# a new holder takes the lock in between: the reclaim must leave that lock be.
sleep 0 & gone=$!
wait "$gone"
mkdir "$LOCK"
printf '%s\n' "$gone" > "$LOCK/pid"
uname -n > "$LOCK/host"
kill() {
  if [ "$1" = -0 ] && [ "${2:-}" = "$gone" ]; then
    rm -f -- "$LOCK/pid" "$LOCK/host" && rmdir -- "$LOCK"
    mkdir "$LOCK" && : > "$LOCK/claim" && printf '%s\n' "$$" > "$LOCK/pid"
  fi
  command kill "$@"
}
dr_lock_reclaim "$LOCK"; status=$?
unset -f kill
check "a lock taken during the reclaim: not reclaimed" "$status" "1"
check "a lock taken during the reclaim: its holder keeps it" "$(cat "$LOCK/pid" 2>/dev/null)" "$$"
check "a lock taken during the reclaim: its claim stays" "$([ -e "$LOCK/claim" ] && echo yes || echo no)" "yes"
dr_lock_release "$LOCK"

# A dead owner's lock is still reclaimed.
mkdir "$LOCK"
printf '%s\n' "$gone" > "$LOCK/pid"
uname -n > "$LOCK/host"
dr_lock_reclaim "$LOCK"; status=$?
check "a dead owner's lock: reclaimed" "$status:$([ -e "$LOCK" ] && echo left || echo gone)" "0:gone"

# Where mkdir is not exclusive (uutils), a second reclaimer's mkdir of the
# guard answers 0 while another holds it: only the guard's claim decides.
mkdir "$LOCK"
printf '%s\n' "$gone" > "$LOCK/pid"
uname -n > "$LOCK/host"
mkdir "$LOCK.reclaim"
: > "$LOCK.reclaim/claim"
mkdir() {
  if [ "${2:-}" = "$LOCK.reclaim" ] && [ -d "$LOCK.reclaim" ]; then return 0; fi
  command mkdir "$@"
}
err="$(dr_lock_reclaim "$LOCK" 2>&1)"; status=$?
unset -f mkdir
check "a guard held by another reclaimer: not reclaimed" "$status:$([ -e "$LOCK" ] && echo left || echo gone)" "1:left"
check "a guard held by another reclaimer: its claim stays" "$([ -e "$LOCK.reclaim/claim" ] && echo yes || echo no)" "yes"
check "a guard held by another reclaimer: nothing printed" "$err" ""
rm -rf -- "$LOCK" "$LOCK.reclaim"

# A guard left claimed by a reclaimer killed inside it is reclaimed once old.
mkdir "$LOCK"
printf '%s\n' "$gone" > "$LOCK/pid"
uname -n > "$LOCK/host"
mkdir "$LOCK.reclaim"
: > "$LOCK.reclaim/claim"
err="$(DAGENTS_LOCK_STALE_SECONDS=-1 dr_lock_reclaim "$LOCK" 2>&1)"; status=$?
check "a stale claimed guard: the lock is reclaimed" "$status:$([ -e "$LOCK" ] && echo left || echo gone)" "0:gone"
check "a stale claimed guard: no guard is left" "$(ls -d "$LOCK".reclaim* 2>/dev/null | grep -c .)" "0"
check "a stale claimed guard: nothing printed" "$err" ""

# An owner kill -0 cannot signal (EPERM: another user's process) is alive.
sleep 30 & live=$!
mkdir "$LOCK"
printf '%s\n' "$live" > "$LOCK/pid"
uname -n > "$LOCK/host"
kill() {
  if [ "$1" = -0 ] && [ "${2:-}" = "$live" ]; then return 1; fi
  command kill "$@"
}
dr_lock_reclaim "$LOCK"; status=$?
unset -f kill
check "an owner kill -0 cannot signal: not reclaimed" "$status:$([ -e "$LOCK" ] && echo left || echo gone)" "1:left"
kill "$live" 2>/dev/null; wait "$live" 2>/dev/null
rm -rf -- "$LOCK"

# dr_lock_reclaimable DIR judges as dr_lock_reclaim would, and creates and
# writes nothing.
listing() {
  local p
  find "$TMP" | sort | while IFS= read -r p; do
    printf '%s %s %s\n' "$p" "$(stat -c %Y -- "$p" 2>/dev/null || stat -f %m -- "$p")" \
      "$([ -f "$p" ] && cksum < "$p")"
  done
}
judge() { # judge <name> <want status>
  local before after status
  before="$(listing)"
  dr_lock_reclaimable "$LOCK"; status=$?
  after="$(listing)"
  check "dr_lock_reclaimable: $1" "$status" "$2"
  check "dr_lock_reclaimable: $1: nothing created or written" "$after" "$before"
}
owned() { # owned <pid> <host> [start]
  rm -rf -- "$LOCK"; mkdir "$LOCK"
  printf '%s\n' "$1" > "$LOCK/pid"
  printf '%s\n' "$2" > "$LOCK/host"
  [ $# -lt 3 ] || printf '%s\n' "$3" > "$LOCK/start"
}
sleep 30 & live=$!
owned "$gone" "$(uname -n)"
judge "this host, its process gone" 0
owned "$live" "$(uname -n)" "$(dr_proc_start "$live")"
judge "this host, live process with its start" 1
owned "$live" "$(uname -n)" "not-the-start"
judge "this host, live pid started at another time" 0
owned "$gone" "another-host.invalid"
judge "another host" 1
rm -rf -- "$LOCK"; mkdir "$LOCK"; touch -t 200001010000 "$LOCK"
judge "no pid, older than DR_LOCK_STALE_SECONDS" 0
rm -rf -- "$LOCK"; mkdir "$LOCK"
judge "no pid, fresh" 1
kill "$live" 2>/dev/null; wait "$live" 2>/dev/null
rm -rf -- "$LOCK"

# A background child of the locked command must not inherit the flock
# descriptor, or the lock is held until that child exits.
if command -v flock >/dev/null 2>&1; then
  dr_locked "$TMP/b" bash -c 'sleep 30 >/dev/null 2>&1 & echo $! > "$0"' "$TMP/bg.pid"; first=$?
  check "a background child of the locked command: the first call ran" "$first:$([ -s "$TMP/bg.pid" ] && echo pid)" "0:pid"
  out=$(DAGENTS_LOCK_TENTHS=10 dr_locked "$TMP/b" true 2>&1); status=$?
  check "a background child of the locked command does not keep the lock" "$status:$out" "0:"
  bg=$(cat "$TMP/bg.pid" 2>/dev/null)
  [ -z "$bg" ] || kill "$bg" 2>/dev/null
else
  printf 'skip - a background child of the locked command does not keep the lock: no flock\n'
fi

if command -v flock >/dev/null 2>&1; then
  # The command's own 75 is its status, not a busy flock.
  err=$(dr_locked "$TMP/s" bash -c 'exit 75' 2>&1); status=$?
  check "under flock: a command exiting 75 returns 75, quietly" "$status:$err" "75:"
  # A busy marker a killed holder left is cleared by the next holder.
  : > "$TMP/m.flock-busy"
  err=$(dr_locked "$TMP/m" touch "$TMP/m-ran" 2>&1); status=$?
  check "under flock: a stale busy marker does not stop the lock" \
    "$status:$err:$([ -e "$TMP/m-ran" ] && echo ran):$([ -e "$TMP/m.flock-busy" ] && echo marker || echo none)" "0::ran:none"
  # A lock file that cannot be opened fails, runs nothing and frees the directory.
  mkdir "$TMP/d.lock"
  err=$(dr_locked "$TMP/d" touch "$TMP/d-ran" 2>&1); status=$?
  check "under flock: a lock file that cannot be opened fails with its reason" \
    "$status:$(grep -c 'd.lock: Is a directory' <<<"$err")" "1:1"
  check "under flock: a lock file that cannot be opened runs nothing and frees the directory" \
    "$([ -e "$TMP/d-ran" ] && echo ran || echo no):$([ -e "$TMP/d.lockd" ] && echo held || echo free)" "no:free"
else
  printf 'skip - under flock: a command exiting 75, a stale busy marker, an unopenable lock file: no flock\n'
fi

# A25: nine writers racing at the default wait all get the lock in turn.
printf '0\n' > "$TMP/c"
pids=()
for _ in 1 2 3 4 5 6 7 8 9; do
  dr_locked "$TMP/nine" bash -c 'n=$(cat "$0"); echo $((n + 1)) > "$0"' "$TMP/c" & pids+=($!)
done
statuses=""
for p in "${pids[@]}"; do wait "$p"; statuses="$statuses$?"; done
check "A25: nine concurrent writers all get the lock" "$(cat "$TMP/c"):$statuses" "9:000000000"

# A missing parent directory fails at once with its reason, running nothing.
t0=$SECONDS
err=$(dr_locked "$TMP/no-such-dir/x" touch "$TMP/ran" 2>&1 >/dev/null); status=$?
check "a missing parent directory: fails with its reason" "$status:$err" "1:$TMP/no-such-dir/x.lockd: No such file or directory"
check "a missing parent directory: fails at once" "$((SECONDS - t0 < 2))" "1"
check "a missing parent directory: the command does not run" "$([ -e "$TMP/ran" ] && echo ran || echo no)" "no"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
