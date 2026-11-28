# Sourced by the suites. Where an auto run's state lives in a test repository:
# one run file per run under <primary>/.dagents/sdd/auto-run/, else the legacy
# <primary>/.dagents/sdd/auto-run.json.

_rs_field() { # _rs_field FILE FIELD — jq reads the file on stdin: a native jq.exe cannot open a POSIX path
  jq -r --arg f "$2" '.[$f] | if . == null then empty else tostring end' < "$1" 2>/dev/null | tr -d '\r'
}

# run_state_file REPO [SESSION] — the run file of SESSION in REPO (any session
# without one): the active one when exactly one is active, else the newest;
# with no run file, the legacy file's path, whether or not it exists.
run_state_file() {
  local repo=$1 session=${2:-} f active="" n=0 newest="" files=()
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    if [ -n "$session" ] && [ "$(_rs_field "$f" session)" != "$session" ]; then continue; fi
    files+=("$f")
  done < <(ls -t "$repo/.dagents/sdd/auto-run/"*.json 2>/dev/null)
  if [ "${#files[@]}" -eq 0 ]; then
    printf '%s\n' "$repo/.dagents/sdd/auto-run.json"
    return 0
  fi
  newest=${files[0]}
  for f in "${files[@]}"; do
    if [ "$(_rs_field "$f" active)" = true ]; then active=$f; n=$((n + 1)); fi
  done
  if [ "$n" -eq 1 ]; then printf '%s\n' "$active"; else printf '%s\n' "$newest"; fi
}

# run_state_id REPO [SESSION] — that file's runId, else legacy.
run_state_id() {
  local f id=""
  f=$(run_state_file "$@")
  [ ! -f "$f" ] || id=$(_rs_field "$f" runId)
  printf '%s\n' "${id:-legacy}"
}

# beat_aged SESSION SECONDS — SESSION's cockpit beat, SECONDS in the past;
# 200 is past AR_BEAT_SECONDS, so the session reads as gone.
beat_aged() {
  local f
  f="$HOME/.claude/dagents/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "$(( $(date +%s) - $2 ))" > "$f"
}
