# Sourced. Test seams the shell and the Node implementation both honour: a
# fixed clock (DFORGE_NOW), a pause at a named point (DFORGE_PAUSE_AT with
# DFORGE_PAUSE_DIR) and a failure at a named read or, at `lock`, at taking
# any lock (DFORGE_FAIL_AT). Unset, each is the plain behaviour. Defines
# functions only; bash 3.2.

[ "${_LOADED_SEAMS-}" != "${BASH_SOURCE[0]}" ] || return 0

# dr_now — the epoch seconds now: DFORGE_NOW when set.
dr_now() {
  printf '%s\n' "${DFORGE_NOW:-$(date +%s)}"
}

# dr_date [-u] +FORMAT — date's FORMAT for now (dr_now), in UTC with -u.
# GNU date reads an epoch from -d @N, BSD date from -r N.
dr_date() {
  local utc=""
  if [ "${1-}" = -u ]; then utc=-u; shift; fi
  if [ -z "${DFORGE_NOW-}" ]; then
    date $utc "$1"
    return
  fi
  date $utc -d "@$DFORGE_NOW" "$1" 2>/dev/null || date $utc -r "$DFORGE_NOW" "$1"
}

# dr_iso_now — now as YYYY-MM-DDTHH:MM:SSZ in UTC.
dr_iso_now() {
  dr_date -u +%Y-%m-%dT%H:%M:%SZ
}

# dr_pause POINT — when DFORGE_PAUSE_AT names POINT, create
# DFORGE_PAUSE_DIR/POINT.reached and wait until DFORGE_PAUSE_DIR/POINT.go
# exists, at most 30 seconds.
dr_pause() {
  [ -n "${DFORGE_PAUSE_AT-}" ] && [ "$DFORGE_PAUSE_AT" = "$1" ] && [ -n "${DFORGE_PAUSE_DIR-}" ] || return 0
  local i=0
  mkdir -p -- "$DFORGE_PAUSE_DIR" 2>/dev/null
  : > "$DFORGE_PAUSE_DIR/$1.reached" 2>/dev/null || return 0
  while [ ! -e "$DFORGE_PAUSE_DIR/$1.go" ] && [ "$i" -lt 600 ]; do
    sleep 0.05
    i=$((i + 1))
  done
  return 0
}

# dr_fail_at POINT — true when DFORGE_FAIL_AT names POINT: the read there
# fails as it would on a failed jq or awk.
dr_fail_at() {
  [ -n "${DFORGE_FAIL_AT-}" ] && [ "$DFORGE_FAIL_AT" = "$1" ]
}

_LOADED_SEAMS=${BASH_SOURCE[0]}
