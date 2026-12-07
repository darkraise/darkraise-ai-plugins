# Sourced. An auto run's state (reference/auto-run.md): one JSON file per run
# in the primary checkout's self-ignoring sdd/auto-run/ directory, each bound
# to one session.
# Defines functions only; scripts/auto-run is the command line.
#
# AR_SESSION names the caller. A caller whose session the run is not bound to
# sees no run, so another session in the same repository never acts on it.

# Scripts and libraries source one another, so one shell names this file
# several times; it loads once for each path it is named by.
[ "${_LOADED_AUTO_RUN-}" != "${BASH_SOURCE[0]}" ] || return 0

. "${BASH_SOURCE[0]%[/\\]*}/seams.sh"

# plan.sh brings roots.sh, and the plan and ledger readers ar_enter_final uses.
. "${BASH_SOURCE[0]%[/\\]*}/plan.sh"
. "${BASH_SOURCE[0]%[/\\]*}/lock.sh"
. "${BASH_SOURCE[0]%[/\\]*}/register.sh"
. "${BASH_SOURCE[0]%[/\\]*}/session-live.sh"
. "${BASH_SOURCE[0]%[/\\]*}/finish-lock.sh"
AR_LIB_DIR=$(cd "${BASH_SOURCE[0]%[/\\]*}" && pwd)

AR_RESUME_CAP=3
AR_FAILURE_CAP=2
AR_STALL_CAP=3
AR_COMPACTION_CAP=3
AR_API_ERROR_CAP=10

# A native jq.exe ends its lines CRLF; every script sourcing this sets
# pipefail, so jq's own status, which -e relies on, still decides.
ar_jq() { "${DFORGE_JQ:-jq}" "$@" | tr -d '\r'; }

ar_primary_root() { plan_primary_root; }

# ar_in_primary — true in the primary checkout. A worktree run's tasks run in
# a linked worktree (dforge:using-git-worktrees), so a task step here would
# land on the run's base; auto-run guard (arGuard in core/auto-run.mjs)
# applies it to worktree runs only.
ar_in_primary() {
  local dir common
  dir=$(git rev-parse --absolute-git-dir 2>/dev/null) || return 1
  common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 1
  [ "$dir" = "$common" ]
}

# A run's state is one file per run: <state>/sdd/auto-run/<run id>.json in
# the primary checkout. A legacy <state>/sdd/auto-run.json, written before
# runs had files of their own, is read as one more run and never created.
# Lock order: the run directory's lock (ar_dir_locked) first, a run file's
# own lock only inside it.

ar_state_dir() { # ar_state_dir [PRIMARY]
  local primary=${1:-} state
  [ -n "$primary" ] || primary=$(ar_primary_root) || return 1
  dforge_dir_to state state "$primary"
  printf '%s/sdd\n' "$state"
}

ar_run_dir() { # ar_run_dir [PRIMARY]
  local sdir
  sdir=$(ar_state_dir "$@") || return 1
  printf '%s/auto-run\n' "$sdir"
}

# ar_here — the working directory's checkout top level, as a native path.
ar_here() {
  local top
  top=$(git rev-parse --show-toplevel 2>/dev/null) || return 1
  dr_native_path "$top"
}

ar_same_checkout() { # ar_same_checkout A B
  [ -n "$1" ] && [ -n "$2" ] || return 1
  [ "$(dr_native_path "$1")" = "$(dr_native_path "$2")" ] || [ "$1" -ef "$2" ]
}

# ar_dir_locked COMMAND [ARGS…] — COMMAND under the run directory's lock of
# the primary AR_LOCK_PRIMARY names, else of the working directory's
# repository. dr_locked is not re-entrant: never call it with the lock held.
ar_dir_locked() {
  local primary=${AR_LOCK_PRIMARY:-} rdir
  [ -n "$primary" ] || primary=$(ar_primary_root) || return 1
  rdir=$(ar_run_dir "$primary") || return 1
  mkdir -p "$rdir" || return 1
  dforge_self_ignore "$(dirname "$rdir")"
  dr_locked "$rdir/.dir" "$@"
}

# The object ar_runs_json prints for each run; $dir is the run directory and
# $legacy the legacy file, both in the shell's own form, $primary native.
AR_RUN_OBJECT='(input_filename | split("/")) as $p
  | ($p[-2] == "auto-run") as $isrun
  | (.startCheckout // $primary) as $home
  | {file: (if $isrun then $dir + "/" + $p[-1] else $legacy end),
     id: (.runId // (if $isrun then ($p[-1] | sub("\\.json$"; "")) else "legacy" end)),
     legacy: ($isrun | not), active: (.active == true), session, phase, isolation, home: $home,
     workspace: (if has("workspace") then .workspace
       elif .isolation == "in-place" or .startCheckout != null then $home
       else null end),
     ledgerLookup: ((has("workspace") | not) and .isolation != "in-place" and .startCheckout == null and .plan != null),
     startedAt, stopped, stoppedAt, spec, plan, base, rebind}'

# ar_runs_json [PRIMARY] — every run of the primary as one JSON array, read
# with one jq process (none when there is no file). A file jq cannot parse is
# left out and hides no other run.
ar_runs_json() {
  local primary=${1:-} sdir rdir legacy nprimary nsdir f files=() natives=() out
  [ -n "$primary" ] || primary=$(ar_primary_root) || return 1
  sdir=$(ar_state_dir "$primary") || return 1
  rdir="$sdir/auto-run" legacy="$sdir/auto-run.json"
  dr_native_path_to nprimary "$primary"
  dr_native_path_to nsdir "$sdir"
  for f in "$rdir"/*.json; do
    [ -f "$f" ] || continue
    files+=("$f") natives+=("$nsdir/auto-run/${f##*/}")
  done
  if [ -f "$legacy" ]; then files+=("$legacy") natives+=("$nsdir/auto-run.json"); fi
  if [ "${#files[@]}" -eq 0 ]; then echo '[]'; return 0; fi
  if ! out=$(ar_jq -c -n --arg dir "$rdir" --arg legacy "$legacy" --arg primary "$nprimary" \
      "[inputs | objects | $AR_RUN_OBJECT]" "${natives[@]}" 2>/dev/null); then
    out=$(for f in "${natives[@]}"; do
        ar_jq -c -n --arg dir "$rdir" --arg legacy "$legacy" --arg primary "$nprimary" \
          "[inputs | objects | $AR_RUN_OBJECT]" "$f" 2>/dev/null || true
      done | ar_jq -c -s 'add // []') || return 1
  fi
  case $out in
    *'"ledgerLookup":true'*) _ar_runs_ledgers "$primary" "$out" ;;
    *) printf '%s\n' "$out" ;;
  esac
}

# _ar_runs_ledgers PRIMARY JSON — a legacy worktree run with an attached plan
# executes in the worktree of the plan's ledger.
_ar_runs_ledgers() {
  local primary=$1 json=$2 i plan found
  while IFS=$'\t' read -r i plan; do
    [ -n "$i" ] || continue
    found=$(plan_ledger_any "$primary" "$plan" 2>/dev/null) && [ -n "${found#*$'\t'}" ] || continue
    # A ledger in the primary names no execution worktree (spec §1: else none).
    ! ar_same_checkout "${found#*$'\t'}" "$primary" || continue
    json=$(ar_jq -c --argjson i "$i" --arg w "$(dr_native_path "${found#*$'\t'}")" '.[$i].workspace = $w' <<<"$json") || return 1
  done < <(ar_jq -r 'to_entries[] | select(.value.ledgerLookup) | "\(.key)\t\(.value.plan)"' <<<"$json")
  printf '%s\n' "$json"
}

# _ar_pick SID — from ar_runs_json on stdin, "<active|ended>\t<file>" for
# SID's run: the active one, else the one started last.
_ar_pick() {
  ar_jq -r --arg s "$1" '[.[] | select(.session == $s)]
    | ((map(select(.active)) | first) // (sort_by(.startedAt // "") | last))
    | select(. != null) | "\(if .active then "active" else "ended" end)\t\(.file)"'
}

# ar_path — the caller's run file: the session's active run, else its run
# started last, here; then the primary the session's binding names, where an
# active run goes before a run of the session's that ended here. Status 1
# when the session owns no run. AR_RESOLVE=local reads only the working
# directory's repository. AR_RUN_FILE caches the answer for AR_RUN_FILE_SESSION.
ar_path() {
  local sid=${AR_SESSION:-${CLAUDE_CODE_SESSION_ID:-}}
  [ -n "$sid" ] || return 1
  if [ -n "${AR_RUN_FILE:-}" ] && [ "${AR_RUN_FILE_SESSION:-}" = "$sid" ] && [ -f "$AR_RUN_FILE" ]; then
    printf '%s\n' "$AR_RUN_FILE"
    return 0
  fi
  _ar_path_find "$sid"
}

_ar_path_find() { # _ar_path_find SID
  local sid=$1 primary="" here="" there="" bound_primary
  if primary=$(ar_primary_root 2>/dev/null); then
    here=$(ar_runs_json "$primary" | _ar_pick "$sid")
  else
    primary=""
  fi
  if [ "${AR_RESOLVE:-}" != local ] && [ "${here%%$'\t'*}" != active ] && [ -f "$(ar_binding_file "$sid")" ]; then
    bound_primary=$(ar_binding_get "$sid" primary)
    if [ -n "$bound_primary" ] && [ -d "$bound_primary" ] && ! ar_same_checkout "$bound_primary" "$primary"; then
      there=$(ar_runs_json "$bound_primary" | _ar_pick "$sid")
    fi
  fi
  if [ "${here%%$'\t'*}" = active ]; then printf '%s\n' "${here#*$'\t'}"
  elif [ "${there%%$'\t'*}" = active ]; then printf '%s\n' "${there#*$'\t'}"
  elif [ -n "$here" ]; then printf '%s\n' "${here#*$'\t'}"
  elif [ -n "$there" ]; then printf '%s\n' "${there#*$'\t'}"
  else return 1
  fi
}

# _ar_file_primary FILE — the primary holding a run file or the legacy file.
_ar_file_primary() {
  local d=${1%/*}
  [ "${d##*/}" != auto-run ] || d=${d%/*}
  d=${d%/*}
  printf '%s\n' "${d%/*}"
}

ar_run_live() { ! session_gone "$1"; } # ar_run_live SESSION

# ar_blockers CHECKOUT ISOLATION [EXCEPT_FILE] — "<b|c>\t<file>" for each live
# run in the way of a run occupying CHECKOUT with ISOLATION: b, CHECKOUT is
# its workspace; c, an in-place run in the primary while a run whose home is
# the primary has no workspace yet. The caller's own runs and EXCEPT_FILE are
# skipped. The caller holds the run directory's lock.
ar_blockers() {
  local checkout=$1 iso=$2 except=${3:-} primary json file sid ws home
  primary=${AR_LOCK_PRIMARY:-}
  [ -n "$primary" ] || primary=$(ar_primary_root) || return 1
  json=$(ar_runs_json "$primary") || return 1
  # \x1f, not a tab: read collapses adjacent tabs, and a field may be empty.
  while IFS=$'\x1f' read -r file sid ws home; do
    [ -n "$file" ] && [ "$file" != "$except" ] && [ "$sid" != "${AR_SESSION:-}" ] || continue
    ar_run_live "$sid" || continue
    if [ -n "$ws" ] && ar_same_checkout "$ws" "$checkout"; then
      printf 'b\t%s\n' "$file"
    elif [ -z "$ws" ] && [ "$iso" = in-place ] && ar_same_checkout "$checkout" "$primary" \
        && ar_same_checkout "$home" "$primary"; then
      printf 'c\t%s\n' "$file"
    fi
  done < <(ar_jq -r '.[] | select(.active) | [.file, .session // "", .workspace // "", .home // ""] | join("\u001f")' <<<"$json")
}

# _ar_run_id FILE — the run's id: its runId, else its file's name, else legacy.
_ar_run_id() {
  local id
  id=$(ar_jq -r '.runId // empty' < "$1" 2>/dev/null)
  if [ -z "$id" ]; then
    case $1 in */auto-run/*.json) id=${1##*/}; id=${id%.json} ;; *) id=legacy ;; esac
  fi
  printf '%s\n' "$id"
}

# A session's binding names the primary checkout whose state holds the run
# bound to it; the cockpit echoes what it read to the .seen file beside it.
ar_binding_file() { # ar_binding_file SID
  printf '%s/.claude/dforge/sessions/run/%s.json\n' "${HOME:-}" "$(_session_safe "$1")"
}

ar_binding_get() { # ar_binding_get SID primary|nonce — empty when unreadable
  local f
  f=$(ar_binding_file "$1")
  [ -f "$f" ] || return 0
  ar_jq -r --arg k "$2" '.[$k] // empty | strings' < "$f" 2>/dev/null || true
}

ar_seen_ok() { # ar_seen_ok SID — the cockpit has read this binding
  local f
  f=$(ar_binding_file "$1")
  [ -f "$f" ] && [ -f "${f%.json}.seen" ] || return 1
  cat "$f" "${f%.json}.seen" 2>/dev/null | ar_jq -s -e \
    'length == 2 and (.[0].nonce | type == "string") and .[0].primary == .[1].primary and .[0].nonce == .[1].nonce' >/dev/null 2>&1
}

# ar_state — the state file's JSON; fails when there is none.
ar_state() {
  local path
  path=$(ar_path) || return 1
  [ -f "$path" ] || return 1
  ar_jq -e 'objects' < "$path" 2>/dev/null
}

# ar_bound — true when an active run is bound to AR_SESSION.
ar_bound() {
  [ -n "${AR_SESSION:-}" ] || return 1
  ! dr_fail_at ar-state-read || return 1
  ar_state | ar_jq -e --arg s "$AR_SESSION" '.active == true and .session == $s' >/dev/null 2>&1
}

# ar_update FILTER [jq options…] — apply a jq filter to the state atomically.
# Concurrent updates (a Stop auto press beside a ruling add) queue instead of
# each reading the file the other is about to replace. The binding is checked
# again under the lock: a caller that saw the run bound before it waited may
# find it stopped, replaced or rebound to another session.
# The run's id is read before the wait, so a run replaced meanwhile (a
# --force start of the same session) is refused too.
ar_update() {
  local path seen
  path=$(ar_path) || return 1
  seen=$(ar_jq -r '.runId // empty' < "$path" 2>/dev/null)
  AR_RUN_SEEN=$seen dr_locked "$path" ar_write "$path" "$@"
}

# ar_write PATH FILTER [jq options…] — with AR_RUN_SEEN set, the run must
# still be the one of that id; a state written before run ids skips that.
ar_write() {
  ar_write_ok "$1" || return
  AR_PUT_PAUSE=ar-update-locked ar_put "$@"
}

# ar_write_ok PATH — ar_write's binding check, for a locked write that reads
# the state before it writes.
ar_write_ok() {
  ar_jq -e --arg s "${AR_SESSION:-}" --arg r "${AR_RUN_SEEN:-}" \
    '.active == true and .session == $s and ($r == "" or .runId == null or .runId == $r)' < "$1" >/dev/null 2>&1 \
    || { echo "auto-run: no auto run is bound to this session" >&2; return 3; }
}

ar_put() { # ar_put PATH FILTER [jq options…] — ar_write without the binding check
  local path=$1 filter=$2 tmp
  shift 2
  tmp=$(mktemp "$path.XXXXXX") || return 1
  if ar_jq "$@" "$filter" < "$path" > "$tmp" 2>/dev/null && [ -s "$tmp" ]; then
    # A run-state update (ar_write) pauses here: read, not yet written.
    [ -z "${AR_PUT_PAUSE:-}" ] || dr_pause "$AR_PUT_PAUSE"
    mv -f "$tmp" "$path"
  else
    rm -f "$tmp"
    return 1
  fi
}

ar_create() { # ar_create PATH [jq options…] FILTER — the state from jq -n
  local path=$1 tmp
  shift
  tmp=$(mktemp "$path.XXXXXX") || return 1
  if ar_jq -n "$@" > "$tmp" && [ -s "$tmp" ]; then
    mv -f "$tmp" "$path"
  else
    rm -f "$tmp"
    return 1
  fi
}

# ar_get FIELD — one field, raw; empty for null or false.
ar_get() {
  ar_state | ar_jq -r --arg f "$1" '.[$f] // empty | if type == "array" or type == "object" then tojson else tostring end'
}

# The session helpers live in session-live.sh, beside AR_STALE_MINUTES and
# AR_BEAT_SECONDS.
ar_transcript() { session_transcript "$@"; }
ar_beat_file() { session_beat_file "$@"; }

# ar_log EVENT [DETAIL] — append one row to the run log in the state
# directory of the caller's run. Never fails its caller.
ar_log() {
  local path
  path=$(ar_path 2>/dev/null) || return 0
  _ar_log_to "$path" "$@"
}

_ar_log_to() { # _ar_log_to FILE EVENT [DETAIL] — the row names FILE's phase and run id
  local path=$1 phase="" detail=${3:-} sdir id
  [ -f "$path" ] && phase=$(ar_jq -r '.phase // empty' < "$path" 2>/dev/null)
  id=$(_ar_run_id "$path")
  detail=${detail//[$'\t\n\r']/ }
  sdir=$(ar_state_dir "$(_ar_file_primary "$path")")
  { printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$(dr_iso_now)" "$2" "${AR_SESSION:-}" "$phase" "$detail" "$id" \
      >> "$sdir/auto-run-log.tsv"; } 2>/dev/null
  return 0
}

# The plugin this library belongs to, as a run records the plugin it ran on.
AR_PLUGIN_ROOT=$(cd "${BASH_SOURCE[0]%[/\\]*}/../.." && pwd)
ar_plugin_version() { ar_jq -r '.version // empty' < "$AR_PLUGIN_ROOT/.claude-plugin/plugin.json"; }

# ar_version_check — warn once on stderr when this plugin's version differs
# from the one the run bound to AR_SESSION recorded, and record the first
# mismatch. The guard variable keeps the caller's child auto-run calls silent.
# A run recorded before versions were kept skips the check, and a different
# root with the same version is no mismatch.
ar_version_check() {
  [ "${AR_VERSION_CHECKED:-}" != 1 ] || return 0
  export AR_VERSION_CHECKED=1
  local path run mine
  ar_bound || return 0
  path=$(ar_path) || return 0
  run=$(ar_jq -r '.version // empty' < "$path" 2>/dev/null)
  [ -n "$run" ] || return 0
  mine=$(ar_plugin_version 2>/dev/null)
  [ -n "$mine" ] && [ "$mine" != "$run" ] || return 0
  printf 'auto run: plugin version mismatch — run %s at %s, this call %s at %s\n' \
    "$run" "$(ar_jq -r '.root // "unknown"' < "$path" 2>/dev/null)" "$mine" "$AR_PLUGIN_ROOT" >&2
  dr_locked "$path" ar_put "$path" 'if .mismatch then . else .mismatch = {run: .version, root: .root, call: $v, callRoot: $r, at: $now} end' \
    --arg v "$mine" --arg r "$AR_PLUGIN_ROOT" --arg now "$(dr_iso_now)" >/dev/null 2>&1 || true
}

ar_status() {
  local line
  line=$(ar_state | ar_jq -r '"auto run: \(.phase) — regime \(.regime) — pending \(.pending // "none") — \(.compactions) compactions — \(.resumes) resumes — \(.decisions | length) pending decisions — spec \(.spec) — plan \(.plan // "none") — base \(.base // "none") — register \(.register) — isolation \(.isolation // "worktree")\(if .branch then " — branch \(.branch)" else "" end)\(if .setupDue == true then " — setup due" else "" end)"') || return
  printf '%s\n' "$line"
  if ar_seen_ok "$AR_SESSION"; then echo "cockpit: sees this run"; else echo "cockpit: does not see this run"; fi
}

# ar_settle_workspace STRICT — record the working directory's checkout as the
# run's workspace when none is recorded or the recorded directory is gone.
# Return 4 when it is another live run's workspace, and with STRICT (phase
# execute) when the recorded workspace exists and is another checkout.
ar_settle_workspace() {
  local strict=$1 path primary here ws
  path=$(ar_path) || return 1
  primary=$(_ar_file_primary "$path")
  here=$(ar_here) || return 1
  ws=$(ar_runs_json "$primary" | ar_jq -r --arg f "$path" 'map(select(.file == $f)) | first | .workspace // empty')
  if [ -n "$ws" ] && [ -d "$ws" ]; then
    ar_same_checkout "$ws" "$here" && return 0
    [ "$strict" = 1 ] || return 0
    echo "auto-run: the run's workspace is $ws; run phase execute there" >&2
    return 4
  fi
  # A worktree run never executes in the primary (auto-run guard's rule 3).
  if [ "$(ar_get isolation)" != in-place ] && ar_in_primary; then return 0; fi
  AR_LOCK_PRIMARY=$primary ar_dir_locked _ar_record_workspace "$path" "$here"
}

# _ar_record_workspace PATH HERE — under the run directory's lock.
_ar_record_workspace() {
  local path=$1 here=$2 blockers file
  blockers=$(ar_blockers "$here" worktree "$path") || return 1
  file=$(awk -F'\t' '$1 == "b" { print $2; exit }' <<<"$blockers")
  if [ -n "$file" ]; then
    echo "auto-run: $here is the workspace of auto run $(_ar_run_id "$file") ($(ar_jq -r '.spec // "none"' < "$file"))" >&2
    return 4
  fi
  ar_update '.workspace = $w' --arg w "$here"
}

# ar_enter_final — in the execute phase, once the attached plan's ledger has a
# complete line for every task, move the run to the final phase, so the check
# after the last task is measured where no compaction hands off.
ar_enter_final() {
  local plan ledger tasks
  [ "$(ar_get phase)" = execute ] || return 0
  plan=$(ar_get plan)
  [ -n "$plan" ] || return 0
  plan=$(plan_locate "$plan")
  [ -f "$plan" ] || return 0
  ledger=$(plan_ledger "$plan")
  [ -n "$ledger" ] || return 0
  tasks=$(plan_tasks "$plan" | cut -f1 | sort -u)
  [ -n "$tasks" ] || return 0
  [ -z "$(comm -23 <(printf '%s\n' "$tasks") <(ledger_done "$ledger" | sort -u))" ] || return 0
  ar_settle_workspace 0 || return
  ar_update '.phase = "final" | .setupDue = false' || return
  ar_log phase final
}

AR_HIGH_PCT=90
AR_AFTER_HANDOFF_PCT=85
AR_AFTER_HIGH_PCT=85

# ar_hard BUDGET WINDOW — the most a session may hold outside execute:
# BUDGET plus a quarter, below Claude Code's compaction point (93% of the
# window) by 40000, and never below BUDGET.
ar_hard() {
  local hard point
  hard=$(( $1 * 125 / 100 )) point=$(( $2 * 93 / 100 - 40000 ))
  [ "$hard" -le "$point" ] || hard=$point
  [ "$hard" -ge "$1" ] || hard=$1
  echo "$hard"
}

# ar_limit BUDGET WINDOW REGIME [PHASE] — where a checkpoint compacts: the
# task budget, or AR_HIGH_PCT of the window in the high regime, capped at
# ar_hard in the phases no compaction hands off from or before (spec, plan,
# final, finish). PHASE defaults to the run's.
ar_limit() {
  local limit phase hard
  if [ $# -ge 4 ]; then phase=$4; else phase=$(ar_get phase 2>/dev/null); fi
  if [ "$3" = high ]; then
    limit=$(( $2 * AR_HIGH_PCT / 100 ))
    case $phase in
      spec | plan | final | finish)
        hard=$(ar_hard "$1" "$2")
        [ "$limit" -le "$hard" ] || limit=$hard
        ;;
    esac
  else
    limit=$1
  fi
  [ "$limit" -gt 0 ] || limit=1
  echo "$limit"
}

# ar_after P BUDGET WINDOW — the after-compaction rule: handoff, high or normal.
ar_after() {
  if [ $(( $1 * 100 )) -ge $(( $3 * AR_AFTER_HANDOFF_PCT )) ]; then echo handoff
  elif [ $(( $1 * 100 )) -ge $(( $2 * AR_AFTER_HIGH_PCT )) ]; then echo high
  else echo normal
  fi
}

# ar_holds_session — true in the phases no compaction hands off from: the plan
# is written, the final review runs, and finishing runs in its own session.
ar_holds_session() {
  ar_state | ar_jq -e '.phase == "plan" or .phase == "final" or .phase == "finish"' >/dev/null 2>&1
}

# ar_settle P BUDGET WINDOW — apply the after-compaction rule to the run: set
# the regime, clear pending, print continue; a handoff keeps the regime and
# stays pending until clear. A phase that holds the session takes the high
# regime instead of a handoff.
ar_settle() {
  local result
  result=$(ar_after "$1" "$2" "$3")
  if [ "$result" = handoff ] && ar_holds_session; then result=high; fi
  if [ "$result" = handoff ]; then
    ar_update '.pending = "handoff"' || return $?
    echo handoff
    return
  fi
  ar_update '.regime = $r | .pending = null' --arg r "$result" || return $?
  echo continue
}

# ar_verdict TOKENS BUDGET WINDOW [EARLY] — prints "<ok|compact|handoff>
# <limit> <regime>". A compaction not yet measured is settled first with TOKENS
# as its size; a pending clear is a handoff in progress. In execute the
# boundary is limit - BUDGET/5: with EARLY 1 (a task boundary) a compaction is
# due from there. An ok clears a pending compaction only below the boundary
# (the limit outside execute), so one booked at a task boundary survives other
# callers' lines; it also clears a resume the cockpit never confirmed: the
# session measuring itself is the resumed one.
# WINDOW 0 is an unknown window: "unknown 0 <regime>", status 3, and no
# size-based compaction or handoff; a pending compaction settles to continue,
# so a Stop hold that waits on it cannot repeat forever.
ar_verdict() {
  local tokens=$1 budget=$2 window=$3 early=${4:-0} pending regime limit settled boundary threshold
  pending=$(ar_get pending)
  if [ "$window" = 0 ]; then
    if [ "$pending" = after-compact ]; then ar_update '.pending = null' || return $?; fi
    regime=$(ar_get regime)
    echo "unknown 0 ${regime:-normal}"
    return 3
  fi
  if [ "$pending" = after-compact ]; then
    settled=$(ar_settle "$tokens" "$budget" "$window") || return $?
    [ "$settled" != handoff ] || pending=handoff
  fi
  regime=$(ar_get regime)
  regime=${regime:-normal}
  limit=$(ar_limit "$budget" "$window" "$regime")
  boundary=$limit
  if [ "$(ar_get phase)" = execute ]; then
    boundary=$(( limit - budget / 5 ))
    [ "$boundary" -ge 1 ] || boundary=1
  fi
  threshold=$limit
  [ "$early" != 1 ] || threshold=$boundary
  if [ "$pending" = handoff ] || [ "$pending" = clear ]; then
    echo "handoff $limit $regime"
  elif [ "$tokens" -ge "$threshold" ]; then
    ar_update '.pending = "compact"' || return $?
    echo "compact $limit $regime"
  else
    if { [ "$pending" = compact ] && [ "$tokens" -lt "$boundary" ]; } || [ "$pending" = resume ]; then
      ar_update '.pending = null' || return $?
    fi
    echo "ok $limit $regime"
  fi
}

_LOADED_AUTO_RUN=${BASH_SOURCE[0]}
