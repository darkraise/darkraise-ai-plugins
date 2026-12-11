#!/usr/bin/env bash
# Stop hook: a turn that leaves UI changes without a passing proof is held
# once. The changes are the UI files that differ from the commit this
# checkout's branch pointed at when the turn started (scripts/turn-start.sh
# records it), committed or not; a passing proof is `ui-proof check` exit 0.
# It applies only where the gate is on: the project has a UI profile, or the
# session ran dforge:ui-ux. It stands down while an auto run is bound to the
# session (the turn-end check owns those stops), on the retry (stop_hook_active), in
# fast mode (lib/fast-mode.sh), when the last message ends with
# "UI proof: pending — <why>", when it carries the `## Next session` block
# next-step wrote this turn (a handoff; lib/next-ending.sh; without a turn
# stamp, any such block), when a question was asked through scripts/ask this
# turn (lib/ask-marker.sh) or a ledger written this turn ends on a
# `Task <N>: waiting — ` question (any dash), and while finite background work
# or a timer runs (lib/in-flight.sh):
# each of those stops is not a claim that the UI work is done. The last message
# is the hook's, else the transcript's (lib/last-message.sh). Anything
# missing (jq, the turn stamp, a branch head for this checkout) passes.
set -uo pipefail

# Builtins where they can stand in for a process: most stops leave no UI
# change, and each process costs tens of milliseconds under Git Bash.
SCRIPT_DIR=.
case ${BASH_SOURCE[0]} in */* | *\\*) SCRIPT_DIR=${BASH_SOURCE[0]%[/\\]*} ;; esac
case $SCRIPT_DIR in /* | [A-Za-z]:[/\\]*) ;; *) SCRIPT_DIR=$PWD/$SCRIPT_DIR ;; esac
command -v jq >/dev/null 2>&1 || exit 0
IFS= read -r -d '' stdin_json 2>/dev/null || :
# One jq call; \037 separates the fields, so an empty one keeps its place.
fields=$(jq -j '[(.session_id? // ""), (.cwd? // ""), (.transcript_path? // ""), (.stop_hook_active? // false)]
  | map(tostring) | join("\u001f")' <<<"$stdin_json" 2>/dev/null) || exit 0
session_id="" cwd="" transcript_path="" is_retry=""
IFS=$'\037' read -r -d '' session_id cwd transcript_path is_retry <<<"$fields"
# The here-string adds \n; a jq that ends lines with CR adds \r before it.
is_retry=${is_retry%$'\n'} is_retry=${is_retry%$'\r'}
[ -n "$session_id" ] || exit 0
. "$SCRIPT_DIR/lib/stand-down.sh"
! stand_down_active "$session_id" || exit 0
# auto-run needs node: without it the hook cannot tell
# whether a run owns this stop, so it stands down; session-start.sh names
# the requirement.
command -v node >/dev/null 2>&1 || exit 0
stamp="${HOME:-}/.claude/dforge/sessions/turns/${session_id//[^A-Za-z0-9]/-}"
# A node below the floor, as session-start.sh found it, fails the same way.
[ ! -e "$stamp.oldnode" ] || exit 0
[ "$is_retry" = true ] && exit 0
root=$(git -C "${cwd:-$PWD}" rev-parse --show-toplevel 2>/dev/null) || exit 0

[ -f "$stamp.refs" ] || exit 0
# Lines 3 on: "<commit>\t<checkout>"; this checkout's first one is the base.
base="" n=0
while IFS= read -r line || [ -n "$line" ]; do
  n=$((n + 1))
  [ "$n" -ge 3 ] || continue
  line=${line//$'\r'/} top=${line#*$'\t'}
  [ "$top" != "$line" ] && [ "${top%%$'\t'*}" = "$root" ] || continue
  base=${line%%$'\t'*}
  break
done < "$stamp.refs"
[ -n "$base" ] || exit 0

. "$SCRIPT_DIR/lib/ui-ux.sh"
# No UI file differs from the base: ui-proof check would pass, so the stop
# passes before the transcript scans below, and before auto-run, whose
# pending run would pass it as well. A base git cannot resolve, or a change
# list git cannot produce, is left to the check, which holds with its error.
# Without a profile the globs are the defaults, made of * and plain
# characters, which match a path in bash as uiux_filter matches it; a path
# git quotes, and a profile, are left to uiux_changed.
if git -C "$root" rev-parse --verify --quiet "$base^{commit}" >/dev/null 2>&1; then
  ui_change=""
  dforge_stores_share "$root"
  if [ -n "${DFORGE_STORES_SHARED:-}" ] && [ ! -f "$_DFORGE_DOCS_ROOT/ui-ux/profile.md" ] \
     && d=$(git -c core.quotepath=off -C "$root" diff --no-renames --name-only "$base" -- 2>/dev/null) \
     && o=$(git -c core.quotepath=off -C "$root" ls-files -o --exclude-standard 2>/dev/null); then
    ui_change=none globs=${UIUX_DEFAULT_GLOBS// /$'\n'}
    while IFS= read -r path; do
      case $path in '') continue ;; '"'*) ui_change=""; break ;; esac
      if uiux_is_ui "$path" "$globs"; then ui_change=yes; break; fi
    done <<<"$d"$'\n'"$o"
  fi
  [ "$ui_change" != none ] || exit 0
  if [ -z "$ui_change" ] && changed=$(uiux_changed "$root" "$base") && [ -z "$changed" ]; then exit 0; fi
fi
if (cd "$root" && bash "$SCRIPT_DIR/auto-run" --session "$session_id" pending >/dev/null 2>&1); then exit 0; fi
active=() act=""
if [ ! -f "$(uiux_profile "$root")" ]; then
  uiux_ran_skill "$transcript_path" || exit 0
  active=(--active) act=" --active"
fi
. "$SCRIPT_DIR/lib/last-message.sh"
message=$(last_message "$stdin_json" "$transcript_path")
last=$(printf '%s\n' "$message" | tr -d '\r' | awk 'NF { l = $0 } END { print l }')
last=$(sed -E 's/^[[:space:]`]+//; s/[[:space:]`]+$//' <<<"$last")
# Only the closing line counts, so quoting the hook's own wording mid-message
# does not release it.
if grep -qE '^UI proof: pending[[:space:]]+(—|–|-)[[:space:]]*[^[:space:]]' <<<"$last"; then exit 0; fi
. "$SCRIPT_DIR/lib/fast-mode.sh"
fast_mode_on "$transcript_path" "$message" && exit 0
. "$SCRIPT_DIR/lib/roots.sh"
. "$SCRIPT_DIR/lib/next-ending.sh"
if [ -f "$stamp" ]; then
  ending_released_any "$message" "$stamp" "$session_id" "$root" && exit 0
else
  grep -qF '## Next session' <<<"$message" && exit 0
fi
if [ -f "$stamp" ]; then
  . "$SCRIPT_DIR/lib/plan.sh"
  . "$SCRIPT_DIR/lib/ask-marker.sh"
  sdd=$(dforge_ledger_root "$root") || sdd=""
  docs=$(dforge_stores_init "$root" && printf '%s' "$_DFORGE_DOCS_ROOT") || docs=""
  # The roadmap turn-end reads: a workspace's programme, not <docs>/roadmap.md.
  rmap=""
  if [ -n "$docs" ]; then
    . "$SCRIPT_DIR/lib/roadmap.sh"
    rmap=$(roadmap_file "$root")
  fi
  ask_marker_released "$stamp" "$sdd" "$docs" "$rmap" && exit 0
  ws="$(dforge_dir state "$root")/sdd"
  if [ -d "$sdd" ]; then
    while IFS= read -r ledger; do
      # As the turn-end check reads it: under darkmem progress every worktree shares
      # the mirror's ledgers, and one without a workspace here is another's.
      [ -d "$ws/$(basename "$(dirname "$ledger")")" ] || continue
      tr -d '\r' < "$ledger" | awk 'NF { l = $0 } END { print l }' | grep -qE '^Task [0-9]+: waiting[[:space:]]+(—|–|-)[[:space:]]' && exit 0
    done < <(find "$sdd" -name progress.md -newer "$stamp" 2>/dev/null)
  fi
fi
. "$SCRIPT_DIR/lib/in-flight.sh"
if running=$(inflight_list "$transcript_path" "$(inflight_since "$session_id")" "$session_id" 2>/dev/null) \
   && [ -n "$(awk -F '\t' '$6 == "work" || $6 == "timer"' <<<"$running")" ]; then
  exit 0
fi

out=$(cd "$root" && bash "$SCRIPT_DIR/ui-proof" check --base "$base" ${active[@]+"${active[@]}"} 2>&1)
status=$?
[ "$status" -ne 0 ] || exit 0
# Exit 2 means the check could not run (a bad base, no fingerprint); that is
# not a pass, so it holds like exit 1 and the reason carries the error.

PLUGIN_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
root_shown=$PLUGIN_ROOT
if command -v cygpath >/dev/null 2>&1; then root_shown=$(cygpath -m "$PLUGIN_ROOT" 2>/dev/null || printf '%s' "$PLUGIN_ROOT"); fi
named=$(grep -E '^ui-proof: FAIL (scope|coverage)' <<<"$out" | sed 's/^ui-proof: FAIL //' | tr '\n' ';' | cut -c1-300)
[ -n "$named" ] || named=$(head -n 1 <<<"$out" | cut -c1-200)
reason="Run the dforge:ui-ux Prove phase, then \`bash \"${root_shown}/scripts/ui-proof\" check --base ${base}${act}\`; if the proof cannot happen this turn, end your message with the line \`UI proof: pending — <why>\`. Failure: UI files changed without a passing UI proof (${named%;})."
jq -n --arg r "$reason" --arg m "dforge: Claude is proving the UI changes before it stops; nothing is needed from you." \
  '{decision: "block", reason: $r, systemMessage: $m}'
exit 0
