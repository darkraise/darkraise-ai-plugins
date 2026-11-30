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

# A Mac the network renamed: uname -n follows DHCP or a VPN, LocalHostName stays.
MAC="$TMP/mac-shim"; mkdir -p "$MAC"
printf '#!/bin/sh\ncase "$1" in -s) echo Darwin ;; -n) echo net-b.local ;; *) exec "%s" "$@" ;; esac\n' "$(command -v uname)" > "$MAC/uname"
printf '#!/bin/sh\n[ "$1 $2" = "--get LocalHostName" ] && echo mac-a\n' > "$MAC/scutil"
chmod +x "$MAC/uname" "$MAC/scutil"
mkdir "$LOCK"
printf '%s\n' "$gone" > "$LOCK/pid"
echo mac-a > "$LOCK/host"
PATH="$MAC:$PATH" dr_lock_reclaim "$LOCK"; status=$?
check "a dead owner's lock is reclaimed after a network rename" "$status:$([ -e "$LOCK" ] && echo left || echo gone)" "0:gone"
mkdir "$LOCK"
printf '%s\n' "$gone" > "$LOCK/pid"
echo mac-z > "$LOCK/host"
PATH="$MAC:$PATH" dr_lock_reclaim "$LOCK"; status=$?
check "a lock from another host is kept" "$status:$([ -e "$LOCK" ] && echo left || echo gone)" "1:left"
rm -rf -- "$LOCK"
mkdir "$LOCK"
printf '%s\n' "$gone" > "$LOCK/pid"
echo net-b.local > "$LOCK/host"
PATH="$MAC:$PATH" dr_lock_reclaim "$LOCK"; status=$?
check "a dead owner's lock an earlier release wrote under uname -n is reclaimed on a Mac" "$status:$([ -e "$LOCK" ] && echo left || echo gone)" "0:gone"
rm -rf -- "$LOCK" "$LOCK.reclaim"
mkdir "$LOCK"
PATH="$MAC:$PATH" dr_lock_claim "$LOCK"
check "a lock claimed on a Mac records its LocalHostName" "$(cat "$LOCK/host")" "mac-a"
rm -rf -- "$LOCK" "$LOCK.reclaim"

# A Mac without a LocalHostName (scutil missing, failing or silent).
NOLHN="$TMP/mac-no-lhn"; mkdir -p "$NOLHN"; cp "$MAC/uname" "$NOLHN/uname"
printf '#!/bin/sh\nexit 1\n' > "$NOLHN/scutil"; chmod +x "$NOLHN/scutil"
check "a Mac whose scutil fails names itself by uname -n" "$(PATH="$NOLHN:$PATH" dr_host_id)" "net-b.local"
printf '#!/bin/sh\nexit 0\n' > "$NOLHN/scutil"
check "a Mac whose scutil prints nothing names itself by uname -n" "$(PATH="$NOLHN:$PATH" dr_host_id)" "net-b.local"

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

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
