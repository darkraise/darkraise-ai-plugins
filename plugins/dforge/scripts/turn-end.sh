#!/usr/bin/env bash
# Stop hook: a turn that wrote a plan's ledger must end on the next step — the
# finishing menu once the final review is clean, or the `## Next session` block
# once finishing carried out the choice recorded before the run; otherwise the
# `## Next session` block from scripts/next-step. Controllers that summarize and
# stop (common on Sonnet) leave the human with neither. When the last message carries neither,
# block the stop once with the instruction; Claude Code sets stop_hook_active on
# the retry, which passes unless it ends the session over running work (below).
# A question to the human is no ending: scripts/ask records it in the ledger
# and leaves a marker beside the turn stamp, which releases this turn's hold
# unless work was recorded after it (lib/ask-marker.sh). It never releases an
# auto run's hold or a session-ending message over running work.
# Anything missing (jq, a ledger written this turn, or the turn stamp from scripts/turn-start.sh unless an auto run is
# bound to the session) passes silently, and so
# does a plain stop while an agent or command this session started in the
# background is still running: the controller is waiting on it, and its
# notification starts the next turn. A running service (a dev server, a
# watcher) is no such wait: it never ends on its own, so it neither passes a
# plain stop nor holds a session-ending one. The reverse is held once: a next-step
# block or finishing menu printed over running work would invite the human to
# end a session whose work is still in flight.
# A plan's hold also stands down while a task notification is still queued: its
# delivery starts another turn as soon as this one ends.
# An auto run is the exception to holding once: nobody is watching to send the
# next prompt, so its retries are held too, up to AUTO_HOLD_CAP in a row; past
# that the run stops and one last hold asks for the attended ending. Every hold
# also tells the user why the session went on (systemMessage).
# A session the cockpit's budget note told to hand off (`due` in the stamp's
# .handoff file) is held once per turn as well, plan or not, until a turn ends
# on the next-step block or a question.
# A message that ends on this turn's next-step block and asks a question (a
# line ending in `?`, outside the block and outside code fences) is held once
# per turn too, ledger or not: the session ends there, so nobody would answer.
# The hold sends the question to the handoff (scripts/handoff question), or to
# scripts/ask when the block resumes nothing. An auto run's sentinel message is
# never held for it: each question line goes on the run's ruling list.
set -uo pipefail

AUTO_HOLD_CAP=3

# Builtins where they can stand in for a process: most stops are held by
# nothing, and each process costs tens of milliseconds under Git Bash.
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
. "${SCRIPT_DIR}/lib/stand-down.sh"
! stand_down_active "$session_id" || exit 0
# auto-run and next-step need node, so no hold below could
# be acted on; session-start.sh names the requirement.
command -v node >/dev/null 2>&1 || exit 0
stamp="${HOME:-}/.claude/dforge/sessions/turns/${session_id//[^A-Za-z0-9]/-}"
# A node below the floor, as session-start.sh found it, fails the same way.
[ ! -e "$stamp.oldnode" ] || exit 0

hold() { # hold <reason> <what the user sees>
  jq -n --arg reason "$1" --arg msg "$2" '{decision: "block", reason: $reason, systemMessage: $msg}'
}

# Set while a session-ending message over running work has been held; a stop
# that is no retry starts a fresh count.
[ "$is_retry" = true ] || { [ ! -e "$stamp.bg-held" ] && [ ! -L "$stamp.bg-held" ]; } || rm -f "$stamp.bg-held" 2>/dev/null
# An auto run bound to this session (reference/auto-run.md) lives in the
# primary checkout, whichever worktree the turn ran in: its pending action. It
# is read before the stamp gate, so a session with no stamp (a cleared one,
# whose first prompt the cockpit submitted) is still held.
# A turn that removed its own worktree (finishing's merge) still has the
# checkout the turn started in: line 1 of the stamp's refs is the common git
# directory, whose parent is the primary checkout, or else the first worktree
# git lists for it.
. "${SCRIPT_DIR}/lib/turn-refs.sh"
stamp_root() { turn_primary "$(head -n 1 "$stamp.refs" 2>/dev/null | tr -d '\r')"; }
root=$(git -C "${cwd:-$PWD}" rev-parse --show-toplevel 2>/dev/null) || root=$(stamp_root) || root=""
auto_pending=$([ -n "$root" ] && cd "$root" 2>/dev/null && AR_RESOLVE=local bash "${SCRIPT_DIR}/auto-run" --session "$session_id" pending 2>/dev/null) || auto_pending=""
# A run of this session's in another repository: its binding names the
# primary, which then stands in for the session's repository.
# No binding can exist without the directory that holds them.
if [ -z "$auto_pending" ] && [ -d "${HOME:-}/.claude/dforge/sessions/run" ]; then
  bfile="${HOME:-}/.claude/dforge/sessions/run/$(printf '%s' "$session_id" | tr -c 'A-Za-z0-9' '-').json"
  bprimary=""
  [ ! -f "$bfile" ] || bprimary=$(jq -r '.primary // empty | strings' < "$bfile" 2>/dev/null | tr -d '\r') || bprimary=""
  if [ -n "$bprimary" ] && [ -d "$bprimary" ] \
     && bound_pending=$(cd "$bprimary" && AR_RESOLVE=local bash "${SCRIPT_DIR}/auto-run" --session "$session_id" pending 2>/dev/null) \
     && [ -n "$bound_pending" ]; then
    root=$bprimary auto_pending=$bound_pending
  fi
fi
[ -f "$stamp" ] || [ -n "$auto_pending" ] || exit 0
[ -n "$root" ] || exit 0
. "${SCRIPT_DIR}/lib/roots.sh"
# The checks below resolve the stores in subshells and scripts of their own.
dforge_stores_share "$root"
. "${SCRIPT_DIR}/lib/last-message.sh"
last=$(last_message "$stdin_json" "$transcript_path")
# The stop most turns make, which every check below passes: no auto run, no
# due handoff, a message that neither asks (no "?") nor ends the session, and
# no ledger, completed.md or roadmap written this turn. A file as new as the
# stamp counts as written, since -nt and find -newer may differ in precision.
# Outside a workspace or a lane the roadmap is <docs>/roadmap.md; inside one,
# the checks below read its programme.
if [ -z "$auto_pending" ] && [ -n "${DFORGE_STORES_SHARED:-}" ] && [ -f "$stamp" ] && [ ! -s "$stamp.handoff" ]; then
  case $last in
    *'?'* | *'## Next session'*) ;;
    *)
      written=""
      for f in "$_DFORGE_LEDGER_ROOT"/*/progress.md "$_DFORGE_LEDGER_ROOT"/.[!.]*/progress.md \
               "$_DFORGE_LEDGER_ROOT"/..?*/progress.md "$_DFORGE_DOCS_ROOT/plans/completed.md" "$_DFORGE_DOCS_ROOT/roadmap.md"; do
        if [ -e "$f" ] && ! [ "$stamp" -nt "$f" ]; then written=1; break; fi
      done
      dforge_dir_to state state "$root"
      [ -n "$written" ] || [ -e "$state/sdd/workspace.json" ] || [ -e "$state/sdd/worktree.json" ] || exit 0
      ;;
  esac
fi
. "${SCRIPT_DIR}/lib/plan.sh"
. "${SCRIPT_DIR}/lib/next-ending.sh"
. "${SCRIPT_DIR}/lib/ask-marker.sh"
PLUGIN_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
root_shown=$PLUGIN_ROOT
if command -v cygpath >/dev/null 2>&1; then root_shown=$(cygpath -m "$PLUGIN_ROOT" 2>/dev/null || printf '%s' "$PLUGIN_ROOT"); fi

# question_lines MESSAGE — its lines that end in "?", outside code fences and
# above the `## Next session` block.
question_lines() {
  awk '{ sub(/\r$/, "") }
    /^[[:space:]]*(```|~~~)/ { fenced = !fenced; next }
    fenced { next }
    $0 == "## Next session" { exit }
    /\?[[:space:]]*$/ { sub(/^[[:space:]]+/, ""); sub(/[[:space:]]+$/, ""); print }' <<<"$1"
}
# held_handoff MESSAGE STAMP ROOT — the handoff next-step wrote this turn for
# the block MESSAGE ends on: the first one newer than STAMP whose Next line
# MESSAGE carries, else the newest one newer than STAMP. Prints nothing when
# no handoff was written this turn.
held_handoff() {
  local f next newest=""
  while IFS= read -r f; do
    [ -n "$f" ] && [ -f "$f" ] && [ "$f" -nt "$2" ] || continue
    next=$(_ending_field '**Next:** ' "$f")
    if [ -n "$next" ] && grep -qF -- "$next" <<<"$1"; then printf '%s\n' "$f"; return 0; fi
    [ -n "$newest" ] && ! [ "$f" -nt "$newest" ] || newest=$f
  done < <(dforge_handoff_files "$3" 2>/dev/null)
  [ -z "$newest" ] || printf '%s\n' "$newest"
}
# A message that ends on this turn's next-step block ends the session, so a
# question it asks reaches nobody: held once per turn, ledger or not, with
# where the question goes instead. Once by a marker of its own, since the block
# often arrives as the answer to another hold, where stop_hook_active alone
# would let it through; a marker that cannot be written on a retry passes,
# since the retry could otherwise loop. An auto run's turn is not held here:
# its sentinel branch below records the question.
if [ -z "$auto_pending" ] && [ ! -e "$stamp.q-held" ] && [ -n "$(question_lines "$last")" ] \
   && ending_released_any "$last" "$stamp" "$session_id" "$root" \
   && { { mkdir -p "$(dirname "$stamp")" && : > "$stamp.q-held"; } 2>/dev/null || [ "$is_retry" != true ]; }; then
  # A block that resumes nothing (the turn record's Next line), or one printed
  # with no handoff written this turn: no next session would read the question.
  qrecord=$(ending_turn_record "$session_id") qnext="" qhandoff=""
  [ -n "$qrecord" ] && [ "$qrecord" -nt "$stamp" ] && qnext=$(tr -d '\r' < "$qrecord" | sed -n 's/^next=//p' | head -n 1)
  case $qnext in 'Nothing — '*) ;; *) qhandoff=$(held_handoff "$last" "$stamp" "$root") ;; esac
  if [ -n "$qhandoff" ]; then
    hold "Your message asks a question and ends on the next-step block, so nobody will answer it. For each question run bash \"${root_shown}/scripts/handoff\" question \"${qhandoff}\" \"<question>\", then end on the same block with the questions removed." \
      "dforge held the stop: the message asks a question and ends on the next-step block"
  else
    hold "Your message asks a question and ends on a block that resumes nothing. Ask each question with bash \"${root_shown}/scripts/ask\" \"<question>\" and end on the question, without the block; run the same next-step call again once it is answered." \
      "dforge held the stop: the message asks a question and ends on a block that resumes nothing"
  fi
  exit 0
fi
# In a subshell, so a malformed config costs only this check, never the hook.
sdd=$(dforge_ledger_root "$root") || sdd=""
# A turn that merged a plan or closed a milestone ends on next-step's block for
# that transition, ledger or not: completed.md or roadmap.md changed this turn,
# after next-step last printed a block for this session (its turn record), and
# not by a pull (with documents in the
# checkout: still uncommitted, or committed since the stamp); the roadmap only
# when it now closes more milestones than at the turn's start.
transition="" docs="" rmap=""
if [ -f "$stamp" ]; then
  stamp_at=$(stat -c %Y "$stamp" 2>/dev/null || stat -f %m "$stamp" 2>/dev/null || echo 0)
  docs_store="" docs=""
  read -r docs_store docs < <(dforge_stores_init "$root" && printf '%s %s\n' "$_DFORGE_DOCS_STORE" "$_DFORGE_DOCS_ROOT")
  # The roadmap this checkout reads: a roadmap workspace's programme, none in
  # an epic-register workspace, else <docs>/roadmap.md.
  if [ -n "$docs" ]; then
    . "${SCRIPT_DIR}/lib/roadmap.sh"
    rmap=$(roadmap_file "$root")
  fi
  turn_head=$(tr -d '\r' < "$stamp.refs" 2>/dev/null | TOP=$root awk -F'\t' 'NR > 2 && $2 == ENVIRON["TOP"] { print $1; exit }')
  at_start() { [ -n "$turn_head" ] && git -C "$root" show "$turn_head:${1#"$root"/}" 2>/dev/null | tr -d '\r'; }
  # FILE changed this turn after next-step last printed a block for this
  # session, terminal blocks included (they write no handoff).
  turn_record=$(ending_turn_record "$session_id")
  # A roadmap outside git has no turn-start version: the closed count
  # turn-start.sh recorded stands in for it, when it was read from this
  # roadmap.
  closed_last="" closed_mirror="" closed_docs=""
  if [ "$docs_store" != local ] && [ -n "$rmap" ]; then
    IFS=$'\t' read -r closed_last closed_docs < <(tr -d '\r' 2>/dev/null < "$stamp.closed") || :
    [ "$closed_docs" = "$docs" ] || closed_last=""
    closed_mirror=$(roadmap_rows "$rmap" | awk -F'\t' '$5 == "closed"' | grep -c . || true)
  fi
  changed_here() { # FILE
    local commit_at
    [ -f "$1" ] && [ "$1" -nt "$stamp" ] || return 1
    ! [ "$turn_record" -nt "$1" ] || return 1
    [ "$docs_store" = local ] || return 0
    [ -n "$(git -C "$root" status --porcelain -- "$1" 2>/dev/null)" ] && return 0
    commit_at=$(git -C "$root" log -1 --format=%ct -- "$1" 2>/dev/null)
    [ "${commit_at:-0}" -ge "$stamp_at" ]
  }
  if [ -n "$docs" ] && changed_here "$docs/plans/completed.md"; then
    added=$(awk 'NR == FNR { seen[$0]; next } !($0 in seen) && /`/ { line = $0 } END { print line }' \
      <(at_start "$docs/plans/completed.md") <(tr -d '\r' < "$docs/plans/completed.md"))
    [ -n "$added" ] || added=$(tr -d '\r' < "$docs/plans/completed.md" | grep '`' | tail -n 1)
    plan=$(sed -n 's/^[^`]*`\([^`]*\)`.*/\1/p' <<<"$added")
    # The name goes into a command the model runs: only a plain path stays.
    [[ "$plan" =~ ^[A-Za-z0-9._/-]+\.md$ ]] || plan=PLAN_FILE
    transition="complete $plan"
  elif [ -n "$rmap" ] && changed_here "$rmap"; then
    if [ "$docs_store" = local ]; then
      closed_now=$(roadmap_rows "$rmap" | awk -F'\t' '$5 == "closed"' | grep -c . || true)
      closed_then=$(roadmap_rows <(at_start "$rmap") | awk -F'\t' '$5 == "closed"' | grep -c . || true)
      [ "$closed_now" -le "$closed_then" ] || transition=project
    else
      case $closed_last in '' | *[!0-9]*) ;; *) [ "$closed_mirror" -le "$closed_last" ] || transition=project ;; esac
    fi
  fi
fi
# The cockpit writes `due` beside the stamp when its budget note says handoff,
# and empties the file once the note no longer stands (a compaction, a reading
# back under the budget, fast mode).
handoff_due=""
[ -f "$stamp" ] && [ "$(tr -d '\r\n' 2>/dev/null < "$stamp.handoff")" = due ] && handoff_due=1
[ -d "$sdd" ] || [ -n "$auto_pending" ] || [ -n "$transition" ] || [ -n "$handoff_due" ] || exit 0
asked=0
[ -f "$stamp" ] && ask_marker_released "$stamp" "$sdd" "$docs" "$rmap" && asked=1

# Every ledger written this turn must have its ending, since two plans can be
# active in one checkout. A plan whose final review is clean ends on the
# finishing menu, one of finishing's own stops (failing tests, a discard or
# worktree prompt) or the next-step block, which names finishing; any other
# plan ends on the next-step block, on the finish-preference question asked
# before its first task, or on a question to the human, asked through
# scripts/ask this turn or typed as the ledger's last line
# (`Task <N>: waiting — <question>`, any dash): the answer is the next
# prompt, so the session is not over. The next-step block counts only as
# next-step wrote it this turn (lib/next-ending.sh), never hand-typed. The
# first ledger without its ending names the reason.
ends_with() { local e; for e in "$@"; do case "$last" in *"$e"*) return 0 ;; esac; done; return 1; }
wrote_block() { ending_released_any "$last" "$stamp" "$session_id" "$root"; }
ledger="" clean=0
[ -d "$sdd" ] || sdd=""
ws="$(dforge_dir state "$root")/sdd"
# A plan whose last task open (the primary's usage markers) names another
# session is that session's work, however recent its ledger, while that task
# has no close and that session is live. A closed task, or a session gone
# since (a handoff, /clear, /resume), leaves the plan to whoever continues it.
um_primary=$(stamp_root 2>/dev/null) && [ -n "$um_primary" ] || um_primary=$root
markers="$(dforge_dir state "$um_primary")/sdd/usage-markers.tsv"
. "${SCRIPT_DIR}/lib/session-live.sh"
opened_elsewhere() { # LEDGER
  local owner
  [ -f "$markers" ] || return 1
  owner=$(tr -d '\r' < "$markers" | NAME=$(basename "$(dirname "$1")") awk -F'\t' '
    { p = $6; sub(/.*\//, "", p); sub(/\.md$/, "", p) }
    p != ENVIRON["NAME"] { next }
    $2 == "open" { o = $8; t = $7 }
    $2 == "close" && $7 == t { o = "" }
    END { print o }')
  [ -n "$owner" ] && [ "$owner" != "$session_id" ] && ! session_gone "$owner"
}
while IFS= read -r candidate; do
  [ -n "$candidate" ] || continue
  ! opened_elsewhere "$candidate" || continue
  # While progress is darkmem every worktree shares the mirror's work/sdd, and a
  # plan's workspace is always local: a ledger without one here is another
  # session's.
  [ -d "$ws/$(basename "$(dirname "$candidate")")" ] || continue
  # Only a clean line that still covers HEAD sends the session to finishing; a
  # stale or rewritten one is a plan advanced without its next step.
  if [ "$(plan_final_review_state "$candidate" "$root")" = current ]; then
    ends_with 'Which option?' "Type 'discard' to confirm" \
              'Must fix before completing' 'Worktree removal refused' && continue
    wrote_block && continue
    [ "$asked" = 1 ] && continue
    ledger=$candidate clean=1
  else
    ends_with 'Decide then: show the finish menu' && continue
    wrote_block && continue
    tr -d '\r' < "$candidate" | sed '/^[[:space:]]*$/d' | tail -n 1 | grep -Eq '^Task [0-9]+: waiting[[:space:]]+(—|–|-)[[:space:]]' && continue
    [ "$asked" = 1 ] && continue
    ledger=$candidate clean=0
  fi
  break
done < <([ -z "$sdd" ] || find "$sdd" -mindepth 2 -maxdepth 2 -name progress.md -newer "$stamp" 2>/dev/null | sort)
# A transition ends as a finished plan does: on finishing's own stops, on
# the block next-step wrote this turn, or on a question asked this turn.
if [ -n "$transition" ]; then
  if ends_with 'Which option?' "Type 'discard' to confirm" 'Must fix before completing' 'Worktree removal refused' || wrote_block || [ "$asked" = 1 ]; then
    transition=""
  fi
fi
# A due handoff ends the same way, plan or not.
if [ -n "$handoff_due" ]; then
  if ends_with 'Which option?' "Type 'discard' to confirm" 'Must fix before completing' 'Worktree removal refused' || wrote_block || [ "$asked" = 1 ]; then
    handoff_due=""
  fi
fi

# The transcript scan below costs seconds on a long session, and its result is
# read only when this stop could be held: an auto run is pending, a ledger
# written this turn lacks its ending, or the message ends the session.
case "$last" in
  *'## Next session'* | *'Which option?'*) ;;
  *) [ -n "$auto_pending" ] || [ -n "$ledger" ] || [ -n "$transition" ] || [ -n "$handoff_due" ] || exit 0 ;;
esac

. "${SCRIPT_DIR}/lib/in-flight.sh"
# Background work this session started that is still listed (lib/in-flight.sh):
# no finished notification yet, or an agent that reported but left work of its
# own running.
since=$(inflight_since "$session_id")
running=$(inflight_list "$transcript_path" "$since" "$session_id") \
  || running="(unknown: the transcript could not be scanned; check your background shells and agents by hand)"
# Services never end, so only work and timers are waited on.
running=$(awk -F '\t' '$6 != "service"' <<<"$running")
pending=$(grep -c . <<<"$running" || true)
has_pending_background() { [ "$pending" -gt 0 ]; }

# While background work runs, a plain stop is the controller waiting for it and
# passes, in any turn. A message that ends the session over it (the next-step
# block or the finishing menu) is held once, in any turn too: that is the
# handoff that would leave the work to die with the session. Once means once
# for this reason, retries included: the block often comes as the answer to an
# earlier hold, so stop_hook_active alone would let it through. A marker that
# cannot be written on a retry passes, since the retry could otherwise loop.
if has_pending_background; then
  case "$last" in
    *'## Next session'* | *'Which option?'*)
      [ "$is_retry" = true ] && [ -f "$stamp.bg-held" ] && exit 0
      { mkdir -p "$(dirname "$stamp")" && : > "$stamp.bg-held"; } 2>/dev/null || [ "$is_retry" != true ] || exit 0
      reason="Your message ends the session, but ${pending} background launch(es) are still running:
$(inflight_text <<<"$running" | sed 's/^/- /')
Wait for each (end the turn without the block), or stop it with TaskStop <id>, then run next-step again."
      hold "$reason" "dforge held the stop: this message ends the session while ${pending} background launch(es) still run"
      ;;
  esac
  exit 0
fi
[ "$is_retry" = true ] && [ -z "$auto_pending" ] && exit 0

# A turn of an auto run ends only on the sentinel line that answers its pending
# action; the cockpit clears or switches on that line. Any other ending is held
# once.
if [ -n "$auto_pending" ]; then
  final_line=$(printf '%s\n' "$last" | sed -e 's/[[:space:]]*$//' -e '/^$/d' | tail -n 1)
  case "$auto_pending:$final_line" in
    'clear:Auto run: clearing' | 'switch:Auto run: switching')
      # Nobody reads this message, so a question it asks is recorded, never
      # held: it reaches the run's final message with the other rulings.
      # A refused add (a session the run no longer names) would lose the
      # question without a trace, so it is said where the transcript keeps it.
      lost=""
      while IFS= read -r qline; do
        [ -n "$qline" ] || continue
        why=$(cd "$root" 2>/dev/null && AR_NO_BUDGET_LINE=1 bash "${SCRIPT_DIR}/auto-run" --session "$session_id" ruling add "Asked at a clear, unanswered: ${qline}" 2>&1 >/dev/null </dev/null) \
          || lost="$lost$qline ($(printf '%s\n' "$why" | tail -n 1))"$'\n'
      done < <(question_lines "$last")
      rm -f "$stamp.holds"
      [ -z "$lost" ] || jq -n --arg msg "dforge could not record a question asked at a clear: ${lost%$'\n'}" '{systemMessage: $msg}'
      exit 0 ;;
  esac
  holds=0
  [ "$is_retry" = true ] && holds=$(cat "$stamp.holds" 2>/dev/null || echo 0)
  case $holds in '' | *[!0-9]*) holds=0 ;; esac
  holds=$((holds + 1))
  # A count that cannot be kept would hold forever: treat it as the cap.
  unkept=""
  if ! { mkdir -p "$(dirname "$stamp")" && printf '%s\n' "$holds" > "$stamp.holds"; } 2>/dev/null; then
    holds=$((AUTO_HOLD_CAP + 1)) unkept=1
  fi
  (cd "$root" 2>/dev/null && bash "${SCRIPT_DIR}/auto-run" --session "$session_id" total holds >/dev/null 2>&1) || true
  # One hold past the cap stops the run; a retry after it passes, so a stop
  # that failed cannot hold for ever.
  if [ "$holds" -gt $((AUTO_HOLD_CAP + 1)) ]; then
    rm -f "$stamp.holds" 2>/dev/null
    exit 0
  fi
  if [ "$holds" -gt "$AUTO_HOLD_CAP" ]; then
    why="the turn ended ${AUTO_HOLD_CAP} times in a row without its sentinel line"
    if (cd "$root" 2>/dev/null && AR_RESOLVE=local bash "${SCRIPT_DIR}/auto-run" --session "$session_id" stop --reason "$why" >/dev/null 2>&1); then
      rm -f "$stamp.holds" 2>/dev/null
      hold "The auto run stopped: ${why}. End as reference/auto-run.md §Stopping says." "dforge: the auto run stopped (${why})"
    elif [ -n "$unkept" ] && [ "$is_retry" = true ]; then
      # No count and no stop: every retry would land here again.
      exit 0
    else
      hold "The auto run could not be stopped: ${why}. Run \`bash \"${root_shown}/scripts/auto-run\" stop --reason \"${why}\"\` yourself, then end as reference/auto-run.md §Stopping says." "dforge: the auto run could not be stopped (${why})"
    fi
    exit 0
  fi
  reason="An auto run is bound to this session (pending: ${auto_pending}; see reference/auto-run.md), so its turns end only on a sentinel line. Do not stop: carry on with the phase \`auto-run status\` names. When a budget line said handoff, finish the step in hand, record it and hand off as reference/auto-run.md §Clears says. After \`auto-run clear\` exits 0, end with \`Auto run: clearing\`. After \`auto-run switch\` exits 0, end with \`Auto run: switching\`. If the run must stop (your human partner asked, or a stop the reference names), run \`bash \"${root_shown}/scripts/auto-run\" stop --reason \"<why>\"\` first, then end as the attended flow would."
  if [ "$auto_pending" = switch ]; then
    reason="An auto run is bound to this session and the plan is saved (pending: switch; see reference/auto-run.md §The switch), so this turn ends only on the switching line. Do not stop: end your message with the line \`Auto run: switching\`; the cockpit then clears this session and starts the plan on its launch model. If the run must stop, run \`bash \"${root_shown}/scripts/auto-run\" stop --reason \"<why>\"\` first, then end as the attended flow would."
  fi
  prefix=$(cd "$root" 2>/dev/null && bash "${SCRIPT_DIR}/auto-run" --session "$session_id" cd-prefix 2>/dev/null) || prefix=""
  [ -z "$prefix" ] || reason="$reason Run every command as \`${prefix}…\`."
  hold "$reason" "dforge held the stop (auto run, hold ${holds} of ${AUTO_HOLD_CAP}): pending ${auto_pending}, and the turn did not end on its sentinel line"
  exit 0
fi

[ -n "$ledger" ] || [ -n "$transition" ] || [ -n "$handoff_due" ] || exit 0
inflight_queued "$transcript_path" "$since" && exit 0

if [ -z "$ledger" ] && [ -z "$transition" ]; then
  hold "A budget note said handoff. Finish the task in flight, run dforge:handoff, and end with the block \`bash \"${root_shown}/scripts/next-step\"\` prints, verbatim. To ask your human partner first, run \`bash \"${root_shown}/scripts/ask\" \"<question>\"\` and end on the question." \
    "dforge held the stop: a budget note said handoff, and the message ends without the next step"
  exit 0
fi

if [ -z "$ledger" ]; then
  if [ "$transition" = project ]; then
    reason="This turn closed a milestone in the roadmap. Run \`bash \"${root_shown}/scripts/next-step\" --project\` and end with its block verbatim. To ask your human partner first, run \`bash \"${root_shown}/scripts/ask\" \"<question>\"\` and end on the question."
    shown="dforge held the stop: a milestone closed, and the message ends without the next step"
  else
    reason="This turn recorded plan ${transition#complete } in completed.md. Run \`bash \"${root_shown}/scripts/next-step\" --complete ${transition#complete }\` and end with its block verbatim. To ask your human partner first, run \`bash \"${root_shown}/scripts/ask\" \"<question>\"\` and end on the question."
    shown="dforge held the stop: plan ${transition#complete } was recorded complete, and the message ends without the next step"
  fi
  hold "$reason" "$shown"
  exit 0
fi

plan=$(head -n 1 "$ledger" | sed -n 's/^# SDD ledger — plan: //p' | tr -d '\r')
[[ "$plan" =~ ^[A-Za-z0-9._/-]+\.md$ ]] || plan="PLAN_FILE"

if [ "$clean" = 1 ]; then
  reason="Plan ${plan} passed its final review. Invoke dforge:finishing-a-development-branch with the Skill tool now and end on its menu or next-step block. To ask your human partner first, run \`bash \"${root_shown}/scripts/ask\" \"<question>\"\` and end on the question."
  shown="dforge held the stop: plan ${plan} passed its final review, and the message ends without the finishing menu"
else
  reason="Plan ${plan} advanced without a next step. Continue, or ask: run \`bash \"${root_shown}/scripts/ask\" ${plan} N \"<question>\"\` and end on the question. If the session is ending, run \`bash \"${root_shown}/scripts/next-step\" ${plan}\` and end with its block verbatim."
  shown="dforge held the stop: plan ${plan} advanced, and the message ends without the next step"
fi
hold "$reason" "$shown"
exit 0
