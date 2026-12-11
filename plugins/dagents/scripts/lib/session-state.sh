# Sourced; functions only; needs jq. The session state file the cockpit writes
# (hooks/cockpit/register.tsx writeSessionState): the context window of one
# session, read in place of a guess from the model name.

# Scripts and libraries source one another, so one shell names this file
# several times; it loads once for each path it is named by.
[ "${_LOADED_SESSION_STATE-}" != "${BASH_SOURCE[0]}" ] || return 0

_ss_id() { printf '%s' "$1" | tr -c 'A-Za-z0-9' '-'; }

# ss_window SID — the recorded window in tokens; status 1 when the file is
# missing or unparseable, names another session, or holds no positive window.
# jq reads the file on stdin: jq.exe cannot open the POSIX form of a Git Bash
# path.
ss_window() {
  local f out
  f="${HOME:-}/.claude/dagents/sessions/state/$(_ss_id "$1").json"
  [ -f "$f" ] || return 1
  out=$(MSYS_NO_PATHCONV=1 "${DAGENTS_JQ:-jq}" -r --arg sid "$1" '
      if type == "object" and .session == $sid and (.window | type) == "number"
         and .window > 0 and .window == (.window | floor)
      then .window else empty end' < "$f" 2>/dev/null | tr -d '\r') || return 1
  [ -n "$out" ] || return 1
  printf '%s\n' "$out"
}

# ss_prune — delete state files untouched for 30 days.
ss_prune() {
  find "${HOME:-}/.claude/dagents/sessions/state" -maxdepth 1 -type f -name '*.json' -mtime +30 -delete 2>/dev/null || true
}

_LOADED_SESSION_STATE=${BASH_SOURCE[0]}
