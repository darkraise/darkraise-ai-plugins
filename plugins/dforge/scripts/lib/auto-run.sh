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
# land on the run's base; ar_guard applies it to worktree runs only.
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

# ar_path_cache — resolve once and export the answer for later calls.
ar_path_cache() {
  local sid=${AR_SESSION:-${CLAUDE_CODE_SESSION_ID:-}} f
  unset AR_RUN_FILE AR_RUN_FILE_SESSION
  [ -n "$sid" ] || return 0
  f=$(_ar_path_find "$sid") || return 0
  _ar_use_file "$f"
}

# _ar_use_file FILE — the caller's commands act on FILE from here on.
_ar_use_file() {
  export AR_RUN_FILE=$1 AR_RUN_FILE_SESSION=${AR_SESSION:-${CLAUDE_CODE_SESSION_ID:-}}
}

# _ar_file_primary FILE — the primary holding a run file or the legacy file.
_ar_file_primary() {
  local d=${1%/*}
  [ "${d##*/}" != auto-run ] || d=${d%/*}
  d=${d%/*}
  printf '%s\n' "${d%/*}"
}

# ar_run_primary — the primary checkout holding the resolved run file.
ar_run_primary() {
  local path
  path=$(ar_path) || return 1
  _ar_file_primary "$path"
}

# ar_log_file — the run log, in the state directory of the run's primary.
ar_log_file() {
  local primary
  primary=$(ar_run_primary) || return 1
  printf '%s/auto-run-log.tsv\n' "$(ar_state_dir "$primary")"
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

# ar_refusal RULE FILE — the start refusal of rule b or c for the run in FILE.
ar_refusal() {
  ar_jq -r --arg rule "$1" --arg id "$(_ar_run_id "$2")" \
    '"\($id) (\(.spec // "none"), phase \(.phase // "none"), session \((.session // "")[0:8]))" as $r
    | if $rule == "b" then "auto-run: this checkout is the workspace of auto run \($r); stop it with auto-run stop, or pass --force"
      else "auto-run: auto run \($r) is writing its spec or plan in the primary checkout; an in-place run here would move it onto another branch" end' < "$2"
}

# _ar_lock_json [JSON] — the finish lock's JSON: JSON when given, else the
# lock on disk, an unreadable one reading as failed; nothing when it is free.
_ar_lock_json() {
  local json
  if [ $# -ge 1 ]; then printf '%s\n' "$1"; return 0; fi
  json=$(fl_json)
  [ -n "$json" ] || [ ! -f "$(fl_file)" ] || json='{"state":"failed"}'
  printf '%s\n' "$json"
}

# _ar_lock_stranded JSON — rule e: an unreadable lock records no
# primaryBranch, so it cannot have left the primary off it.
_ar_lock_stranded() {
  ar_jq -e 'has("primaryBranch")' <<<"$1" >/dev/null 2>&1 && _fl_stranded_json "$1"
}

# ar_lock_refusal CHECKOUT ISOLATION [JSON] — the start refusal of rule e
# (CHECKOUT is the primary, which a failed finish left off its branch) or d
# (an in-place run in the primary while another holder's finish holds the
# lock), for the lock in JSON, else on disk; status 1 when neither holds.
ar_lock_refusal() {
  local checkout=$1 iso=$2 json primary branch
  json=$(_ar_lock_json "${@:3}")
  [ -n "$json" ] || return 1
  primary=$(_fl_primary) || return 1
  ar_same_checkout "$checkout" "$primary" || return 1
  if _ar_lock_stranded "$json"; then
    branch=$(_fl_branch "$primary")
    ar_jq -r --arg b "${branch:-a detached HEAD}" \
      '"auto-run: the primary is on \($b), left there by a failed finish of \(.plan // "none"); it was on \(.primaryBranch // "a detached HEAD")"' <<<"$json"
    return 0
  fi
  if [ "$iso" = in-place ] && ar_jq -e '.state == "held"' <<<"$json" >/dev/null 2>&1 \
      && ! _fl_is_caller "$json" "$(fl_caller)"; then
    printf 'auto-run: a finish is merging in the primary checkout (%s); start again when it is done\n' "$(fl_holder_text "$json")"
    return 0
  fi
  return 1
}

# ar_lock_notice [JSON] — on a failed lock that is not stranded, the line a
# start prints after `auto-run: `; status 1 on any other lock.
ar_lock_notice() {
  local json
  json=$(_ar_lock_json "$@")
  [ -n "$json" ] && ar_jq -e '.state == "failed"' <<<"$json" >/dev/null 2>&1 || return 1
  ! _ar_lock_stranded "$json" || return 1
  ar_jq -r '"the base \(.base // "none") holds a failed merge of \(.plan // "none") at \(.failedHead // "unknown")"' <<<"$json"
}

# ar_foreign — true when the working directory is not in the run's primary
# checkout's repository, or in no repository at all.
ar_foreign() {
  local mine run
  mine=$(ar_primary_root) || return 0
  run=$(ar_run_primary) || return 0
  [ "$(dr_native_path "$mine")" != "$(dr_native_path "$run")" ]
}

# ar_checkout — where the run's steps run: its recorded workspace while that
# exists, else the worktree of the attached plan's ledger, else the run's primary.
ar_checkout() {
  local primary plan found ws
  primary=$(ar_run_primary) || return 1
  ws=$(ar_get workspace)
  if [ -n "$ws" ] && [ -d "$ws" ]; then
    printf '%s\n' "$ws"
    return 0
  fi
  plan=$(ar_get plan)
  if [ -n "$plan" ] && found=$(plan_ledger_any "$primary" "$plan" 2>/dev/null) && [ -n "${found#*$'\t'}" ]; then
    printf '%s\n' "${found#*$'\t'}"
  else
    printf '%s\n' "$primary"
  fi
}

_ar_quote() { local q="'\\''"; printf "'%s'" "${1//\'/$q}"; }

# _ar_checkout_top CHECKOUT PRIMARY — CHECKOUT's top level, as a native path,
# when CHECKOUT is PRIMARY's repository's main checkout or one of its linked
# worktrees, at its top; else return 4 naming both. A directory posing as a git
# dir (it names the common dir and itself as its work tree) has itself as its
# git dir, which is neither the common dir nor one of its worktrees.
_ar_checkout_top() {
  local checkout=$1 primary=$2 out top="" common="" gitdir="" pcommon
  out=$(git -C "$(dr_native_path "$checkout")" rev-parse --show-toplevel --path-format=absolute \
    --git-common-dir --absolute-git-dir 2>/dev/null | tr -d '\r')
  { IFS= read -r top; IFS= read -r common; IFS= read -r gitdir; } <<<"$out"
  pcommon=$(git -C "$(dr_native_path "$primary")" rev-parse --path-format=absolute --git-common-dir 2>/dev/null | tr -d '\r')
  if [ -n "$top" ] && ar_same_checkout "$top" "$checkout" \
      && [ -n "$common" ] && [ -n "$pcommon" ] && [ "$common" -ef "$pcommon" ] \
      && [ -n "$gitdir" ] && { [ "$gitdir" -ef "$common" ] || [ "${gitdir%/*}" -ef "$common/worktrees" ]; }; then
    dr_native_path "$top"
    return 0
  fi
  printf 'auto-run: %s is not a checkout of %s\n' "${checkout//[[:cntrl:]]/ }" "$primary" >&2
  return 4
}

# _ar_cd_refused DIR — a refused cd is logged in the caller's bound run.
_ar_cd_refused() { ! ar_bound || _ar_log_to "$(ar_path)" cd-refused "$1"; }

# ar_cd_prefix [DIR] — "cd '<DIR>' && " when DIR (default: the run's checkout)
# is outside the directory the caller's session started in; nothing when inside
# it or when that directory is unknown. The cd names git's top level of DIR,
# which must be a top-level checkout of the working directory's repository
# (without DIR, of the run's); otherwise exit 4 and no cd, and a bound run logs
# a cd-refused row.
ar_cd_prefix() {
  local sid=${AR_SESSION:-${CLAUDE_CODE_SESSION_ID:-}} rec cwd checkout=${1:-} primary top
  rec="${HOME:-}/.claude/dforge/sessions/by-id/$(_session_safe "$sid").json"
  [ -f "$rec" ] || return 0
  cwd=$(ar_jq -r '.cwd // empty | strings' < "$rec" 2>/dev/null) || return 0
  [ -n "$cwd" ] || return 0
  [ -n "$checkout" ] || checkout=$(ar_checkout) || return 0
  local d=$checkout up
  cwd=$(dr_native_path "$cwd")
  case $(dr_native_path "$checkout") in
    "$cwd" | "$cwd"/*) return 0 ;;
  esac
  # Another spelling of the same directory (an 8.3 short name under Git Bash,
  # a symlink) matches by identity: the checkout or one of its parents.
  if [ -d "$cwd" ]; then
    while [ -n "$d" ]; do
      [ "$d" -ef "$cwd" ] && return 0
      up=${d%/*}
      [ "$up" != "$d" ] || break
      d=$up
    done
  fi
  if [ -n "${1:-}" ]; then primary=$(ar_primary_root); else primary=$(ar_run_primary); fi \
    || { printf 'auto-run: no repository to check %s against\n' "${checkout//[[:cntrl:]]/ }" >&2; _ar_cd_refused "$checkout"; return 4; }
  top=$(_ar_checkout_top "$checkout" "$primary") || { _ar_cd_refused "$checkout"; return 4; }
  printf 'cd %s && ' "$(_ar_quote "$top")"
}

# ar_require_checkout — return 7, naming the command's checkout, when the
# caller is outside the run's repository.
ar_require_checkout() {
  ar_foreign || return 0
  printf "auto-run: run this from the run's checkout: cd %s && …\n" "$(_ar_quote "$(ar_checkout)")" >&2
  return 7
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

ar_binding_write() { # ar_binding_write SID PRIMARY — prints the nonce
  local f tmp nonce
  f=$(ar_binding_file "$1")
  mkdir -p "$(dirname "$f")" || return 1
  nonce="$(dr_now)-$$-$RANDOM"
  tmp=$(mktemp "$f.XXXXXX") || return 1
  if ar_jq -n --arg p "$2" --arg n "$nonce" --argjson at "$(dr_now)" '{primary: $p, nonce: $n, at: $at}' > "$tmp" \
     && [ -s "$tmp" ] && mv -f "$tmp" "$f"; then
    printf '%s\n' "$nonce"
  else
    rm -f "$tmp"
    return 1
  fi
}

ar_seen_ok() { # ar_seen_ok SID — the cockpit has read this binding
  local f
  f=$(ar_binding_file "$1")
  [ -f "$f" ] && [ -f "${f%.json}.seen" ] || return 1
  cat "$f" "${f%.json}.seen" 2>/dev/null | ar_jq -s -e \
    'length == 2 and (.[0].nonce | type == "string") and .[0].primary == .[1].primary and .[0].nonce == .[1].nonce' >/dev/null 2>&1
}

# ar_ack_wait SID — wait DFORGE_BIND_WAIT seconds (10 by default) for the
# cockpit to echo SID's binding. The wait is measured on the clock, not in
# passes: a pass costs two process starts, which are slow on Windows. SECONDS
# counts whole seconds, so the wait ends within a second after its length.
ar_ack_wait() {
  local wait=${DFORGE_BIND_WAIT:-10} end
  case $wait in '' | *[!0-9]*) wait=10 ;; esac
  end=$SECONDS
  [ "$wait" -eq 0 ] || end=$(( SECONDS + wait + 1 ))
  while :; do
    ar_seen_ok "$1" && return 0
    [ "$SECONDS" -lt "$end" ] || return 1
    sleep 0.05
  done
}

# ar_binding_around SID PRIMARY CMD [ARGS…] — write SID's binding, wait for
# the cockpit to echo it (return 2 without the echo), run CMD, and when either
# fails put the binding's earlier bytes back (or remove it when there was
# none), so a refused start or resume leaves no binding (the lock file
# beside it stays). The rollback runs under
# the binding's lock and only while the file still holds the nonce written
# here: a newer binding written meanwhile stays.
ar_binding_around() {
  local sid=$1 primary=$2 f keep="" rc nonce
  shift 2
  f=$(ar_binding_file "$sid")
  if [ -f "$f" ]; then
    keep=$(mktemp "$f.keep.XXXXXX") || return 1
    cp -p "$f" "$keep" || { rm -f "$keep"; return 1; }
  fi
  if ! nonce=$(ar_binding_write "$sid" "$primary"); then
    [ -z "$keep" ] || rm -f "$keep"
    return 1
  fi
  if ar_ack_wait "$sid"; then
    "$@"
    rc=$?
  else
    echo "auto-run: the cockpit in this session does not see this run" >&2
    rc=2
  fi
  if [ "$rc" -ne 0 ]; then
    dr_locked "$f" _ar_binding_rollback "$f" "$nonce" "$keep" || [ -z "$keep" ] || rm -f "$keep"
  else
    [ -z "$keep" ] || rm -f "$keep"
  fi
  return "$rc"
}

_ar_binding_rollback() { # _ar_binding_rollback FILE NONCE KEEP
  if [ "$(ar_jq -r '.nonce // empty' < "$1" 2>/dev/null)" = "$2" ]; then
    if [ -n "$3" ]; then mv -f "$3" "$1"; else rm -f "$1"; fi
  fi
  [ -z "$3" ] || rm -f "$3"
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
ar_beat_age() { session_beat_age "$@"; }

# ar_is_stale — true when whoever owned the run is gone (session_gone); a run
# with no session counts as gone.
ar_is_stale() { session_gone "$(ar_get session)"; }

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

# ar_stop_file FILE REASON [KIND [STOPPER [SAID]]] — stop the run in FILE
# whoever owns it, under the file's lock, and settle a held finish lock of the
# run. STOPPER, the stopping session's id, is kept as stoppedBy. SAID is printed
# once the stop is written, before the settle, so a caller killed while git
# settles the lock still said the stop. The caller holds the run directory's
# lock. A failed settle is said and does not fail the stop.
ar_stop_file() {
  dr_locked "$1" ar_put "$1" '.active = false | .stopped = (if $r == "" then null else $r end) | .pending = null
    | .stoppedAt = $now | .stoppedKind = (if $k == "" then null else $k end)
    | if $by == "" then del(.stoppedBy) else .stoppedBy = $by end' \
    --arg r "${2:-}" --arg k "${3:-}" --arg by "${4:-}" --arg now "$(dr_iso_now)" || return
  [ -z "${5:-}" ] || printf '%s\n' "$5"
  _ar_log_to "$1" stop "${2:-}"
  AR_LOCK_PRIMARY=$(_ar_file_primary "$1") fl_settle_for_run "$(_ar_run_id "$1")" \
    || echo "auto-run: could not settle the finish lock of run $(_ar_run_id "$1"); see finish-lock status" >&2
  return 0
}

# _ar_settle_run_lock FILE — a held finish lock of the run in FILE settled,
# under its primary's run directory lock, after the run stopped. A failure is
# said and does not undo the stop.
_ar_settle_run_lock() {
  local id primary
  [ -n "$1" ] || return 0
  primary=$(_ar_file_primary "$1")
  [ -f "$(fl_file "$primary")" ] || return 0
  id=$(_ar_run_id "$1")
  AR_LOCK_PRIMARY=$primary ar_dir_locked fl_settle_for_run "$id" \
    || echo "auto-run: could not settle the finish lock of run $id; see finish-lock status" >&2
  return 0
}

# _ar_active_of PRIMARY SID — the file of SID's active run in PRIMARY.
_ar_active_of() {
  ar_runs_json "$1" | ar_jq -r --arg s "$2" 'map(select(.session == $s and .active)) | first | .file // empty'
}

# _ar_own_run PRIMARY FORCE — refusal a for the session's active run in
# PRIMARY, or with FORCE its stop. The caller holds PRIMARY's directory lock.
_ar_own_run() {
  local file
  file=$(_ar_active_of "$1" "$AR_SESSION") || return 1
  [ -n "$file" ] || return 0
  if [ "$2" != 1 ]; then
    echo "auto-run: this session already owns an active auto run ($(ar_jq -r '.spec // empty' < "$file")); stop it with auto-run stop, or pass --force" >&2
    return 4
  fi
  ar_stop_file "$file" "replaced by a new start"
}

# _ar_ws_load — the workspace library, loaded on first use (it loads this one
# lazily as well).
_ar_ws_load() { declare -F ws_top >/dev/null || . "$AR_LIB_DIR/workspace.sh"; }

# ar_ws_isolation ISOLATION [DIR] — the isolation a run in DIR's checkout
# (default .) takes: a feature workspace or one of its lanes is already the
# run's own checkout, so worktree becomes in-place, said once on stderr.
ar_ws_isolation() {
  local ws
  _ar_ws_load
  if [ "$1" = worktree ] && ws=$(ws_top "${2:-.}" 2>/dev/null) && [ -n "$ws" ]; then
    printf 'auto-run: %s is a feature workspace; isolation in-place\n' "$ws" >&2
    echo in-place
    return 0
  fi
  printf '%s\n' "$1"
}

# ar_start SPEC REGISTER FORCE [ISOLATION] — prints the register path. A
# register it creates goes in the checkout the run starts from, where its path
# resolves. ISOLATION is worktree (the default) or in-place.
ar_start() {
  local spec=$1 register=$2 force=$3 iso=${4:-worktree} age primary bound_primary
  primary=$(ar_primary_root) || { echo "auto-run: not inside a git repository" >&2; return 2; }
  # Nothing would compact, switch or wake the run without the cockpit.
  age=$(ar_beat_age "$AR_SESSION") && [ "$age" -le "$AR_BEAT_SECONDS" ] \
    || { echo "auto-run: no live cockpit in this session" >&2; return 2; }
  iso=$(ar_ws_isolation "$iso")
  # A forced start that rule d or e refuses here stops no run in the primary
  # the binding names either; _ar_create_run judges them again under the lock.
  if [ "$force" = 1 ]; then ar_dir_locked _ar_lock_precheck "$iso" || return; fi
  # The session's active run in the primary its binding names, looked for
  # before the binding is rewritten to this one.
  _ar_own_bound "$primary" "$force" || return
  unset AR_RUN_FILE AR_RUN_FILE_SESSION
  ar_binding_around "$AR_SESSION" "$primary" _ar_start_bound "$spec" "$register" "$force" "$iso"
}

# _ar_lock_precheck ISOLATION — under the run directory's lock: a gone
# holder's finish lock settled, then the refusal of rule d or e, status 4.
_ar_lock_precheck() {
  local here line
  fl_settle || return 1
  here=$(ar_here) || return 1
  if line=$(ar_lock_refusal "$here" "$1"); then
    printf '%s\n' "$line" >&2
    return 4
  fi
}

# _ar_own_bound PRIMARY FORCE — refusal a, or its forced stop, for the
# session's active run in the other primary its binding names.
_ar_own_bound() {
  local bound_primary
  bound_primary=$(ar_binding_get "$AR_SESSION" primary)
  if [ -n "$bound_primary" ] && [ -d "$bound_primary" ] && ! ar_same_checkout "$bound_primary" "$1"; then
    AR_LOCK_PRIMARY=$bound_primary ar_dir_locked _ar_own_run "$bound_primary" "$2" || return
  fi
}

# _ar_start_bound SPEC REGISTER FORCE ISOLATION — ar_start once the cockpit
# sees the binding.
_ar_start_bound() {
  local spec=$1 register=$2 force=$3 iso=$4 top slug base regfile="" made="" rc rdir runid primary workspace="" lws
  top=$(git rev-parse --show-toplevel)
  dforge_stores_init "$top"
  if [ -z "$register" ]; then
    slug=$(basename "$spec" .md)
    slug=${slug%-design}
    slug=$(sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}-//' <<<"$slug")
    register="$(dforge_name "$(dforge_docs_root "$top")" "$top")/registers/$(dr_date +%Y-%m-%d)-$slug-auto.md"
    regfile=$(dforge_resolve "$register" "$top")
    if [ ! -f "$regfile" ]; then
      mkdir -p "$(dirname "$regfile")" || return 1
      printf '# Auto run: %s\n\n**Source:** items the auto run for `%s` deferred\n**Covers:** %s\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n' \
        "$slug" "$spec" "$spec" > "$regfile" || return 1
      made=1
    fi
  fi
  base=$(git symbolic-ref --short -q HEAD 2>/dev/null || true)
  # A lane's work merges into its workspace branch, so that is the run's base.
  _ar_ws_load
  if ws_lane_plan "$top" >/dev/null 2>&1 && lws=$(ws_top "$top" 2>/dev/null); then
    { base=$(ws_get branch "$lws" 2>/dev/null) && [ -n "$base" ]; } || base=$(git symbolic-ref --short -q HEAD 2>/dev/null || true)
  fi
  # A start from a linked worktree is recorded: its plan may exist only there.
  local started=""
  primary=$(ar_primary_root) || return 1
  ar_same_checkout "$top" "$primary" || started=$(dr_native_path "$top")
  # The run's workspace: the checkout an in-place run, or a run started in a
  # linked worktree, works in. A worktree run's is set when it executes.
  if [ -n "$started" ]; then workspace=$started
  elif [ "$iso" = in-place ]; then workspace=$(dr_native_path "$primary")
  fi
  rdir=$(ar_run_dir "$primary") || return 1
  runid="$(dr_now)-$$-$RANDOM"
  # Under the run directory's lock, so two starts of one session never both
  # find no run of it.
  ar_dir_locked _ar_create_run "$force" "$iso" "$rdir/$runid.json" --arg s "$AR_SESSION" --arg spec "$spec" --arg reg "$register" --arg base "$base" \
    --arg iso "$iso" --arg started "$started" --arg now "$(dr_iso_now)" '{
    active: true, session: $s, runId: $runId, rebind: false, stopped: null, startedAt: $now,
    spec: $spec, plan: null, register: $reg, base: (if $base == "" then null else $base end),
    phase: "spec", regime: "normal", pending: null, resumePrompt: null, launch: null,
    failures: 0, compactions: 0, resumes: 0, decisions: [], rulings: [],
    setupDue: false, stalls: 0, stalledAt: null, compactionsSinceTask: 0,
    progressMark: null, compactionsSinceProgress: 0,
    totals: {compactionSeconds: 0, holds: 0, stalls: 0, apiErrors: 0, reconcilePrompts: 0, panelFailures: 0},
    isolation: $iso, branch: null, branchBase: null, carried: null,
    startCheckout: (if $started == "" then null else $started end),
    workspace: (if $ws == "" then null else $ws end),
    version: $version, root: $root
  }' --arg version "$(ar_plugin_version)" --arg root "$AR_PLUGIN_ROOT" --arg runId "$runid" --arg ws "$workspace"
  rc=$?
  # A register this start made goes with the refused start.
  if [ "$rc" -ne 0 ]; then
    [ -z "$made" ] || rm -f "$regfile"
    return "$rc"
  fi
  _ar_use_file "$rdir/$runid.json"
  ar_log start "$spec impl=sh version=$(ar_plugin_version)"
  ar_log bind "$primary"
  # A register opened at the spec review before the spec existed may still
  # cover nothing, and next-step finds a register only through its Covers.
  [ -z "$regfile" ] && [ -n "$register" ] && regfile=$(dforge_resolve "$register" "$top")
  if [ -f "$regfile" ] && [ "$(register_field "$regfile" Covers)" = - ]; then
    local lockbase
    { lockbase=$(dr_lock_base "$regfile") && dr_locked "$lockbase" _ar_set_covers "$regfile" "$spec"; } \
      || echo "auto-run: could not set **Covers:** in $regfile to $spec; set it by hand, or next-step finds no register" >&2
  fi
  printf '%s\n' "$register"
}

# _ar_create_run FORCE ISOLATION FILE [jq options…] FILTER — under the run
# directory's lock: a gone holder's finish lock settled, refusals a, b and c,
# then d and e (which FORCE does not override); only then, with FORCE, the
# stop of each run in the way of a to c, so a start the finish lock refuses
# stops no run. Then FILE.
_ar_create_run() {
  local force=$1 iso=$2 run=$3 blockers rule file primary here line pbranch=""
  shift 2
  ar_sweep_runs || return 1
  fl_settle || return 1
  primary=$(ar_primary_root) || return 1
  here=$(ar_here) || return 1
  [ "$force" = 1 ] || _ar_own_run "$primary" 0 || return
  blockers=$(ar_blockers "$here" "$iso") || return 1
  if [ "$force" != 1 ]; then
    while IFS=$'\t' read -r rule file; do
      [ -n "$file" ] || continue
      ar_refusal "$rule" "$file" >&2
      return 4
    done <<<"$blockers"
  fi
  if line=$(ar_lock_refusal "$here" "$iso"); then
    printf '%s\n' "$line" >&2
    return 4
  fi
  if [ "$force" = 1 ]; then
    _ar_own_run "$primary" 1 || return
    while IFS=$'\t' read -r rule file; do
      [ -n "$file" ] || continue
      ar_stop_file "$file" "replaced by session ${AR_SESSION:0:8}'s start" || return 1
    done <<<"$blockers"
  fi
  if line=$(ar_lock_notice); then printf 'auto-run: %s\n' "$line" >&2; fi
  # A finish of another holder may have switched the primary: its base is the
  # branch the lock recorded for the primary, not HEAD.
  if ar_same_checkout "$here" "$primary" && [ "$(fl_state)" = held ] && ! _fl_is_caller "$(fl_json)" "$(fl_caller)"; then
    pbranch=$(fl_json | ar_jq -r '.primaryBranch // empty')
  fi
  ar_create "$@" || return
  # A run whose base could not be written is taken back: nothing else has
  # seen it under the run directory's lock.
  [ -z "$pbranch" ] || ar_put "$run" '.base = $b' --arg b "$pbranch" || { rm -f "$run"; return 1; }
}

# ar_sweep_runs — retention (spec §1): delete, with its lock, the file of a
# run that finished more than a day ago or stopped with a reason more than 30
# days ago (by stoppedAt, else the file's modification time), and of an active
# run whose owner is gone and which was last modified more than 30 days ago.
# The caller holds the run directory's lock.
ar_sweep_runs() {
  local primary json now file kind age sid mtime
  primary=${AR_LOCK_PRIMARY:-}
  [ -n "$primary" ] || primary=$(ar_primary_root) || return 1
  json=$(ar_runs_json "$primary") || return 1
  [ "$json" != '[]' ] || return 0
  now=$(dr_now)
  while IFS=$'\x1f' read -r file kind age sid; do
    [ -n "$file" ] && [ -f "$file" ] || continue
    if [ -z "$age" ] || [ "$kind" = active ]; then
      mtime=$(stat -c %Y -- "$file" 2>/dev/null || stat -f %m -- "$file" 2>/dev/null) || continue
      [[ $mtime =~ ^[0-9]+$ ]] || continue
      age=$((now - mtime))
    fi
    case $kind in
      finished) [ "$age" -gt 86400 ] ;;
      stopped) [ "$age" -gt 2592000 ] ;;
      *) [ "$age" -gt 2592000 ] && session_gone "$sid" ;;
    esac || continue
    rm -f -- "$file" && rm -rf -- "$file.lock" "$file.lockd"
  done < <(ar_jq -r --argjson now "$now" '.[]
    | ((.stoppedAt // "") | try fromdateiso8601 catch null) as $t
    | [.file, (if .active then "active" elif (.stopped // "") == "" then "finished" else "stopped" end),
       (if .active or $t == null then "" else ($now - $t | floor | tostring) end), .session // ""] | join("\u001f")' <<<"$json")
}

# _ar_set_covers REGISTER SPEC — under the register's lock, an empty Covers
# becomes SPEC. It is read again here: another writer may have set it since.
_ar_set_covers() {
  local tmp rc
  [ "$(register_field "$1" Covers)" = - ] || return 0
  tmp=$(mktemp) || return 1
  ! dr_fail_at ar-set-covers && COVERS="**Covers:** $2" awk '
    !done && /^\*\*Covers:\*\*[ \t]*-[ \t\r]*$/ { print ENVIRON["COVERS"]; done = 1; next }
    { print }' "$1" > "$tmp" && dr_replace "$1" "$tmp"
  rc=$?
  rm -f "$tmp"
  return "$rc"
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

# ar_resume — reactivate the stopped run for AR_SESSION (reference/auto-run.md
# §Resuming). Return 2 without a live cockpit, 4 with the reason on stderr
# when the run cannot resume.
ar_resume() { # ar_resume [RUN ID]
  local want=${1:-} primary path age cands here file occ n=0
  primary=$(ar_primary_root) || { echo "auto-run: not inside a git repository" >&2; return 2; }
  age=$(ar_beat_age "$AR_SESSION") && [ "$age" -le "$AR_BEAT_SECONDS" ] \
    || { echo "auto-run: no live cockpit in this session" >&2; return 2; }
  cands=$(ar_runs_json "$primary" | ar_jq -c 'map(select((.stopped // "") != ""))') || return 1
  [ "$cands" != '[]' ] || { echo "auto-run: there is no auto run to resume" >&2; return 4; }
  path=""
  if [ -n "$want" ]; then
    path=$(ar_jq -r --arg id "$want" 'map(select(.id == $id)) | first | .file // empty' <<<"$cands")
  else
    # The stopped run whose workspace, or home while it has none, is here.
    here=$(ar_here)
    while IFS=$'\x1f' read -r file occ; do
      [ -n "$file" ] && ar_same_checkout "$occ" "$here" || continue
      path=$file n=$((n + 1))
    done < <(ar_jq -r '.[] | [.file, (.workspace // .home // "")] | join("\u001f")' <<<"$cands")
    [ "$n" -eq 1 ] || path=""
  fi
  if [ -z "$path" ] || [ ! -f "$path" ]; then
    echo "auto-run: pass --run <id> to choose the run to resume:" >&2
    _ar_list_lines <<<"$cands" >&2
    return 4
  fi
  _ar_own_bound "$primary" 0 || return
  _ar_use_file "$path"
  ar_binding_around "$AR_SESSION" "$primary" ar_dir_locked _ar_resume_checked "$path" || return $?
  ar_log resume
  ar_log bind "$primary"
  ar_status
}

# _ar_resume_checked PATH — under the run directory's lock: a gone holder's
# finish lock settled, refusal a, then b or c for the run's workspace (its
# home while it has none) and isolation, then d or e for its home, then the
# resume under the run file's lock.
_ar_resume_checked() {
  local path=$1 occ iso home blockers rule file line
  fl_settle || return 1
  _ar_own_run "$(ar_primary_root)" 0 || return
  IFS=$'\x1f' read -r occ iso home < <(ar_runs_json | ar_jq -r --arg f "$path" \
    'map(select(.file == $f)) | first | [(.workspace // .home // ""), (.isolation // "worktree"), .home // ""] | join("\u001f")')
  blockers=$(ar_blockers "$occ" "$iso" "$path") || return 1
  while IFS=$'\t' read -r rule file; do
    [ -n "$file" ] || continue
    ar_refusal "$rule" "$file" >&2
    return 4
  done <<<"$blockers"
  if line=$(ar_lock_refusal "$home" "$iso"); then
    printf '%s\n' "$line" >&2
    return 4
  fi
  dr_locked "$path" _ar_resume_locked "$path"
}

# ar_list — one line per run of the repository, oldest first.
ar_list() {
  local json
  json=$(ar_runs_json) || return 1
  _ar_list_lines <<<"$json"
}

_ar_list_lines() { # _ar_list_lines — the list line of each run in the JSON array on stdin
  local id state phase iso sid ws spec live
  while IFS=$'\x1f' read -r id state phase iso sid ws spec; do
    [ -n "$id" ] || continue
    if ar_run_live "$sid"; then live=live; else live=gone; fi
    printf '%s — %s — phase %s — isolation %s — session %s %s — workspace %s — spec %s\n' \
      "$id" "$state" "$phase" "$iso" "${sid:0:8}" "$live" "${ws:-none}" "$spec"
  done < <(ar_jq -r 'sort_by(.startedAt // "")[]
    | [.id, (if .active then "active" elif (.stopped // "") == "" then "finished" else "stopped" end),
       .phase // "none", .isolation // "none", .session // "", .workspace // "", .spec // "none"] | join("\u001f")')
}

_ar_resume_locked() {
  local path=$1 stopped kind phase setup hit rc branch plan found top
  ar_jq -e '.active == true' < "$path" >/dev/null 2>&1 \
    && { echo "auto-run: the run is active, not stopped" >&2; return 4; }
  stopped=$(ar_get stopped)
  [ -n "$stopped" ] || { echo "auto-run: the run finished; there is nothing to resume" >&2; return 4; }
  kind=$(ar_get stoppedKind)
  # A run stopped before stoppedKind existed is known by the reasons
  # ar_task_complete writes.
  if [ -z "$kind" ]; then
    case $stopped in
      "a task was completed "*) kind=guard ;;
      "carried path "*" was committed" | "git could not check the carried paths") kind=carried ;;
    esac
  fi
  case $kind in
    guard) echo "auto-run: the run stopped on a workspace guard ($stopped) and cannot resume" >&2; return 4 ;;
    carried) echo "auto-run: the run stopped on a carried path ($stopped) and cannot resume" >&2; return 4 ;;
  esac
  hit=$(ar_carried_hit)
  rc=$?
  case $rc in
    0) echo "auto-run: carried path $hit was committed; the run cannot resume" >&2; return 4 ;;
    2) echo "auto-run: git could not check the carried paths; the run cannot resume" >&2; return 4 ;;
  esac
  phase=$(ar_get phase)
  setup=$(ar_get setupDue)
  if { [ "$phase" = execute ] && [ "$setup" != true ]; } || [ "$phase" = final ]; then
    if ar_guard; then
      case $AR_GUARD_RULE in
        1) echo "auto-run: HEAD is the run's base branch; resume from the run's workspace" >&2 ;;
        2) echo "auto-run: HEAD is off the run's branch $(ar_get branch); resume on it" >&2 ;;
        *) echo "auto-run: this is the primary checkout of a worktree run; resume from its worktree" >&2 ;;
      esac
      return 4
    fi
    if [ "$(ar_get isolation)" = in-place ]; then
      branch=$(ar_get branch)
      git show-ref --verify --quiet "refs/heads/$branch" \
        || { echo "auto-run: the run's branch $branch is gone" >&2; return 4; }
    else
      plan=$(ar_get plan)
      found=""
      top=$(git rev-parse --show-toplevel)
      [ -z "$plan" ] || found=$(plan_ledger_any "$top" "$plan")
      # Until Setup writes the ledger the worktree's path is not recorded, so
      # any checkout holding the plan is taken for it: a heuristic, since
      # another worktree with the plan resumes too. ar_guard has already
      # refused the primary and the base.
      if [ -n "$found" ]; then [ -d "${found#*$'\t'}" ]
      else [ -n "$plan" ] && [ -f "$(dforge_resolve "$plan" "$top")" ]
      fi || { echo "auto-run: the plan's worktree is gone (plan ${plan:-none})" >&2; return 4; }
    fi
  fi
  ar_put "$path" '.active = true | .session = $s | .rebind = false
    | .stopHistory = ((.stopHistory // []) + [{reason: .stopped, at: (.stoppedAt // null), resumedAt: $now}])
    | .stopped = null | .stoppedAt = null | .stoppedKind = null | del(.stoppedBy)
    | .stalls = 0 | .resumes = 0 | .failures = 0 | .apiErrors = 0 | .compactionsSinceTask = 0
    | .progressMark = null | .compactionsSinceProgress = 0
    | .stalledAt = null | .pending = null | .resumePrompt = null | .launch = null
    | .version = $version | .root = $root' \
    --arg s "$AR_SESSION" --arg now "$(dr_iso_now)" --arg version "$(ar_plugin_version)" --arg root "$AR_PLUGIN_ROOT"
}

# ar_review_skip FAMILY [UNTIL] — record a review family's quota failure in
# the run: skipped until UNTIL (epoch), or for 5 hours when none is known. A
# second quota failure of the family skips it for the rest of the run (until
# null).
ar_review_skip() {
  ar_update '.reviewSkips = ((.reviewSkips // []) as $s
    | if any($s[]; .family == $f)
      then $s | map(if .family == $f then .failedAt = $now | .until = null else . end)
      else $s + [{family: $f, failedAt: $now, until: ($until // ($now + 18000)), kind: "quota"}] end)' \
    --arg f "$1" --argjson now "$(dr_now)" --argjson until "${2:-null}"
}

# ar_review_skipped FAMILY — true while the family's recorded skip lasts.
ar_review_skipped() {
  ar_state | ar_jq -e --arg f "$1" --argjson now "$(dr_now)" \
    'any((.reviewSkips // [])[]; .family == $f and (.until == null or .until > $now))' >/dev/null 2>&1
}

# ar_total NAME [N] — add N (default 1) to the run's totals.NAME. No binding
# check, so a hook of the owning session books even while the binding moves;
# a stopped or finished run is left as it is.
ar_total() {
  local path
  path=$(ar_path) || return 1
  [ -f "$path" ] || return 1
  dr_locked "$path" ar_put "$path" 'if .active == true then .totals[$n] = ((.totals[$n] // 0) + $k) else . end' \
    --arg n "$1" --argjson k "${2:-1}" || return
  [ "$1" != holds ] || ! ar_jq -e '.active == true' < "$path" >/dev/null 2>&1 || ar_log hold
}

# ar_counters — the run's totals, one per line (reference/auto-run.md); the
# version line only when a mismatch was recorded.
ar_counters() {
  ar_state | ar_jq -r '(.totals // {}) as $t
    | "compactions: \(.compactions // 0) (\($t.compactionSeconds // 0) s)",
      "holds: \($t.holds // 0)",
      "stalls: \($t.stalls // 0)",
      "API errors: \($t.apiErrors // 0)",
      "reconcile prompts: \($t.reconcilePrompts // 0)",
      "panel failures: \($t.panelFailures // 0)",
      (.mismatch | select(. != null) | "version mismatch: \(.run) at \(.root) vs \(.call) at \(.callRoot)")'
}

ar_status() {
  local line
  line=$(ar_state | ar_jq -r '"auto run: \(.phase) — regime \(.regime) — pending \(.pending // "none") — \(.compactions) compactions — \(.resumes) resumes — \(.decisions | length) pending decisions — spec \(.spec) — plan \(.plan // "none") — base \(.base // "none") — register \(.register) — isolation \(.isolation // "worktree")\(if .branch then " — branch \(.branch)" else "" end)\(if .setupDue == true then " — setup due" else "" end)"') || return
  printf '%s\n' "$line"
  if ar_seen_ok "$AR_SESSION"; then echo "cockpit: sees this run"; else echo "cockpit: does not see this run"; fi
}

ar_pending() { ar_state | ar_jq -r '.pending // "none"'; }

# ar_setup_branch NAME — an in-place run's branch, checked out here: records
# it, the commit it starts from, and every path git status lists as carried,
# the user's uncommitted changes the run must never commit (the run's own
# register excepted). Refuses (return 4, recording nothing) a second call,
# which would move the carried check's start past commits already made, the
# run's base, a HEAD on another branch, and staged changes, which a task's
# commit would take along.
ar_setup_branch() {
  local name=$1 entry xy path staged=() paths=() carried recorded register head tmp top
  recorded=$(ar_get branch)
  if [ -n "$recorded" ]; then
    echo "auto-run: the run's branch is already recorded: $recorded" >&2
    return 4
  fi
  if [ "$name" = "$(ar_get base)" ]; then
    echo "auto-run: $name is the run's base branch" >&2
    return 4
  fi
  if [ "$(git symbolic-ref --short -q HEAD 2>/dev/null)" != "$name" ]; then
    echo "auto-run: HEAD is not on $name" >&2
    return 4
  fi
  head=$(git rev-parse HEAD) && [ -n "$head" ] || return 1
  top=$(git rev-parse --show-toplevel) || return 1
  register=$(dforge_resolve "$(ar_get register)" "$top")
  register=${register#"$top"/}
  tmp=$(mktemp) || return 1
  if ! git status --porcelain=v1 -z --untracked-files=all >"$tmp"; then
    rm -f "$tmp"
    return 1
  fi
  while IFS= read -r -d '' entry; do
    xy=${entry:0:2} path=${entry:3}
    case ${xy:0:1} in ' ' | '?') ;; *) staged+=("$path") ;; esac
    [ "$path" = "$register" ] || paths+=("$path")
    case $xy in
      *R* | *C*) IFS= read -r -d '' path && { [ "$path" = "$register" ] || paths+=("$path"); } ;;
    esac
  done <"$tmp"
  rm -f "$tmp"
  if [ ${#staged[@]} -gt 0 ]; then
    echo "auto-run: staged changes in this checkout: ${staged[*]}" >&2
    return 4
  fi
  carried=$( { [ ${#paths[@]} -eq 0 ] || printf '%s\0' "${paths[@]}"; } | ar_jq -Rsc 'split("\u0000") | map(select(. != ""))') || return 1
  local state seen
  state=$(ar_path) || return 1
  seen=$(ar_jq -r '.runId // empty' < "$state" 2>/dev/null)
  AR_RUN_SEEN=$seen dr_locked "$state" _ar_setup_branch_write "$state" "$name" "$head" "$carried"
}

# _ar_setup_branch_write PATH NAME HEAD CARRIED — ar_setup_branch's write,
# under the state's lock: a second call that passed the first look while this
# one waited finds the branch recorded.
_ar_setup_branch_write() {
  local recorded
  ar_write_ok "$1" || return
  recorded=$(ar_jq -r '.branch // empty' < "$1" 2>/dev/null)
  if [ -n "$recorded" ]; then
    echo "auto-run: the run's branch is already recorded: $recorded" >&2
    return 4
  fi
  ar_put "$1" '.branch = $b | .branchBase = $h | .carried = $c' --arg b "$2" --arg h "$3" --argjson c "$4"
}

ar_carried() { ar_state | ar_jq -r '(.carried // [])[]'; }

# ar_guard — true (0) when a task step here would land where the run must not
# commit, with AR_GUARD_RULE naming the rule: 1, HEAD is the run's base (or
# detached with no base); 2, an in-place run's HEAD is off its recorded
# branch, or no branch is recorded, so Setup's Step 0 never ran and the
# carried paths are unknown; 3, a worktree run is in the primary checkout. A worktree run checks
# 3 before 1, so its primary-checkout case keeps rule 3's message.
ar_guard() {
  local iso head base branch
  AR_GUARD_RULE=""
  iso=$(ar_get isolation)
  head=$(git symbolic-ref --short -q HEAD 2>/dev/null || true)
  base=$(ar_get base)
  if [ "$iso" != in-place ] && ar_in_primary; then AR_GUARD_RULE=3; return 0; fi
  if { [ -n "$base" ] && [ "$head" = "$base" ]; } || { [ -z "$base" ] && [ -z "$head" ]; }; then
    AR_GUARD_RULE=1
    return 0
  fi
  if [ "$iso" = in-place ]; then
    branch=$(ar_get branch)
    if [ -z "$branch" ] || [ "$head" != "$branch" ]; then AR_GUARD_RULE=2; return 0; fi
  fi
  return 1
}

# ar_carried_hit — prints the first path committed since branchBase that the
# run carried, the user's own uncommitted change; returns 1 when there is
# none, and 2 when git cannot tell, which callers treat as a hit rather than
# as clean. Each commit's paths count, so a change committed and then
# reverted is still a hit. --no-renames lists a renamed carried path under
# its old name too.
ar_carried_hit() {
  local bb carried path tmp
  bb=$(ar_get branchBase)
  [ -n "$bb" ] || return 1
  carried=$(ar_carried) || return 2
  [ -n "$carried" ] || return 1
  tmp=$(mktemp) || return 2
  # -m diffs a merge against each parent: a resolution can change a path alone.
  if ! git log -m --no-renames --name-only -z --format= "$bb..HEAD" >"$tmp"; then
    rm -f "$tmp"
    return 2
  fi
  while IFS= read -r -d '' path; do
    [ -n "$path" ] || continue
    if grep -Fxq -- "$path" <<<"$carried"; then
      rm -f "$tmp"
      printf '%s\n' "$path"
      return 0
    fi
  done <"$tmp"
  rm -f "$tmp"
  return 1
}

# A held finish lock of the run is settled after the stop: freed when nothing
# moved, else failed; a failed lock is left as it is.
ar_stop() { # ar_stop [REASON [KIND]] — KIND guard or carried marks a stop resume refuses
  local path
  path=$(ar_path) || path=""
  ar_update '.active = false | .stopped = (if $r == "" then null else $r end) | .pending = null
    | .stoppedAt = $now | .stoppedKind = (if $k == "" then null else $k end)' \
    --arg r "${1:-}" --arg k "${2:-}" --arg now "$(dr_iso_now)" || return
  ar_log stop "${1:-}"
  _ar_settle_run_lock "$path"
}

# ar_stop_stale — stop, from any session, every active run here whose owner
# is gone (session_gone), with reason `owner session <id> is gone (<why>)`,
# and print what each leaves undecided. A replaced or crashed session can
# never bind again, so no binding check applies. The caller's own run is never
# stopped. AR_STALE_DEAD=1 stops only a surely dead owner's run
# (session_dead); AR_STALE_RUNS, space-separated ids, limits the runs
# considered and keeps a named run whose beat is unreadable; AR_STALE_DRY=1
# says what would stop and changes nothing. A gone run left active is said
# as `gone, not dead`. Return 3 when no run stopped or would.
ar_stop_stale() { ar_dir_locked _ar_stop_stale_locked; }

# _ar_stale_block FILE STOPLINE — what stop --stale says for the run in FILE,
# printed whole before the settle: STOPLINE, a line per pending decision and
# per ruling, then an end line naming the id only when it is plain. Run-file
# text is untrusted, so a ruling is kept to one line and a reader of the
# stream knows where the block ends. A failed read still prints both ends,
# and a failed decisions read says so, so the count is never taken as none.
_ar_stale_block() {
  local decisions rulings rid line plain='^[A-Za-z0-9._-]+$' out=$2 unread=0
  decisions=$(ar_jq -c '(.decisions // [])[]' < "$1" 2>/dev/null) || unread=1
  rulings=$(ar_jq -r '(.rulings // [])[] | tostring | gsub("[[:cntrl:]]+"; " ")' < "$1" 2>/dev/null) || true
  if [ -n "$decisions" ]; then
    while IFS= read -r line; do out+=$'\n'"pending decision: $line"; done <<<"$decisions"
  fi
  [ "$unread" -eq 0 ] || out+=$'\n'"auto-run: decisions unreadable"
  if [ -n "$rulings" ]; then
    while IFS= read -r line; do out+=$'\n'"ruling: $line"; done <<<"$rulings"
  fi
  rid=$(_ar_run_id "$1")
  if [ "${#rid}" -le 64 ] && [[ $rid =~ $plain ]]; then out+=$'\n'"auto-run: end of stop $rid"
  else out+=$'\n'"auto-run: end of stop"; fi
  printf '%s\n' "$out"
}

_ar_stop_stale_locked() {
  local file sid id spec n=0 json why reason by="" wants=()
  json=$(ar_runs_json) || return 1
  [ -z "${AR_SESSION:-}" ] || by=${AR_SESSION:0:8}
  read -ra wants <<<"${AR_STALE_RUNS:-}"
  for id in ${wants[@]+"${wants[@]}"}; do
    ar_jq -e --arg id "$id" 'any(.[]; .id == $id)' <<<"$json" >/dev/null 2>&1 || echo "auto-run: no auto run $id here" >&2
  done
  while IFS=$'\x1f' read -r file sid id spec; do
    [ -n "$file" ] || continue
    [ -z "$sid" ] || [ "$sid" != "${AR_SESSION:-}" ] || continue
    [ -z "${AR_STALE_RUNS:-}" ] || case $AR_STALE_RUNS in *" $id "*) ;; *) continue ;; esac
    if [ "${AR_STALE_DEAD:-0}" = 1 ] && session_dead "$sid" "$file"; then
      why=$SESSION_GONE_REASON
    elif session_gone "$sid"; then
      why=$SESSION_GONE_REASON
      if [ "${AR_STALE_DEAD:-0}" = 1 ] || { [ -n "${AR_STALE_RUNS:-}" ] && [ "$why" = "beat unreadable" ]; }; then
        echo "auto-run: gone, not dead: $id ($spec) — owner session $sid, $why"
        continue
      fi
    else
      continue
    fi
    n=$((n + 1))
    if [ "${AR_STALE_DRY:-0}" = 1 ]; then
      echo "auto-run: would stop $id ($spec) — owner session $sid is gone ($why)"
      continue
    fi
    if [ -n "$by" ]; then reason="owner session $sid is gone ($why; stopped by session $by)"
    else reason="owner session $sid is gone ($why)"; fi
    ar_stop_file "$file" "$reason" "" "${AR_SESSION:-}" "$(_ar_stale_block "$file" "auto-run: stopped $id ($spec) — owner session $sid is gone ($why)")" || return 1
  done < <(ar_jq -r 'map(select(.active) | select(.file | test("[\n\r\u001f]") | not))
    | sort_by(.startedAt // "")[]
    | [.file] + ([.session // "", .id, .spec // "none"] | map(tostring | gsub("[[:cntrl:]]+"; " ")))
    | join("\u001f")' <<<"$json")
  [ "$n" -gt 0 ] || { echo "auto-run: no auto run has a gone owner" >&2; return 3; }
}

# ar_set_phase PHASE — refuses (return 4) execute where ar_guard does, since
# the workspace Setup prepares is missing, and final or finish once a carried
# path was committed. execute and final settle Setup.
ar_set_phase() {
  local hit rc
  if [ "$1" = execute ] && ar_guard; then
    if [ "$AR_GUARD_RULE" = 3 ]; then
      echo "auto-run: this is the primary checkout; create the execution worktree first (dforge:using-git-worktrees), then run auto-run phase execute from it" >&2
    else
      echo "auto-run: HEAD is not on the run's branch; follow dforge:using-git-worktrees Step 0 for the run, then run auto-run phase execute again" >&2
    fi
    return 4
  fi
  if [ "$1" = execute ]; then ar_settle_workspace 1 || return; fi
  if [ "$1" = final ] || [ "$1" = finish ]; then
    hit=$(ar_carried_hit)
    rc=$?
    if [ "$rc" = 0 ]; then
      echo "auto-run: carried path $hit was committed; stop the run" >&2
      return 4
    elif [ "$rc" = 2 ]; then
      echo "auto-run: git could not list the commits since the run's branch base; stop the run" >&2
      return 4
    fi
  fi
  # After the carried-path check: a refused final phase records no workspace.
  if [ "$1" = final ]; then ar_settle_workspace 0 || return; fi
  ar_update '.phase = $p | if $p == "execute" or $p == "final" then .setupDue = false else . end' --arg p "$1" || return
  ar_log phase "$1"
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
  # A worktree run never executes in the primary (ar_guard rule 3).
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

# ar_task_complete — a task's complete line is written, so the progress counts
# start again. During the execute or final phase a task where ar_guard refuses
# ran where the run must not commit, and in any phase a committed carried path
# is the user's change: the run stops (return 5) rather than finish there. The
# spec and plan phases belong in the primary checkout.
ar_task_complete() {
  local phase reason="" kind hit rc
  phase=$(ar_get phase)
  if { [ "$phase" = execute ] || [ "$phase" = final ]; } && ar_guard; then
    kind=guard
    case $AR_GUARD_RULE in
      1) reason="a task was completed on the run's base branch" ;;
      2) reason="a task was completed off the run's branch" ;;
      *) reason="a task was completed in the primary checkout" ;;
    esac
  else
    kind=carried
    hit=$(ar_carried_hit)
    rc=$?
    if [ "$rc" = 0 ]; then
      reason="carried path $hit was committed"
    elif [ "$rc" = 2 ]; then
      reason="git could not check the carried paths"
    fi
  fi
  if [ -n "$reason" ]; then
    ar_stop "$reason" "$kind" || return $?
    echo "auto-run: $reason; the run has stopped. End as reference/auto-run.md §Stopping says." >&2
    return 5
  fi
  if [ "$phase" = execute ] || [ "$phase" = final ]; then ar_settle_workspace 0 || return; fi
  ar_update '.resumes = 0 | .stalls = 0 | .stalledAt = null | .compactionsSinceTask = 0 | .apiErrors = 0 | .setupDue = false' || return $?
  ar_sweep_closes
}

# ar_sweep_closes — a close marker for every complete task the marker file
# lacks one for (a task closed by hand, or deferred by the run), so a usage
# report never runs a task's slice to the next open. Needs usage-marker.sh;
# never fails.
ar_sweep_closes() {
  declare -F um_mark >/dev/null || return 0
  local plan ledger markers rel closed line n range deferred
  plan=$(ar_get plan)
  [ -n "$plan" ] || return 0
  plan=$(plan_locate "$plan")
  [ -f "$plan" ] || return 0
  ledger=$(plan_ledger "$plan")
  [ -n "$ledger" ] && [ -f "$ledger" ] || return 0
  markers="$(dforge_dir state "$(ctx_primary_root 2>/dev/null)")/sdd/usage-markers.tsv"
  rel=$(_um_plan_rel "$plan")
  closed=""
  [ ! -f "$markers" ] || closed=$(UM_PLAN=$rel awk -F'\t' '{ sub(/\r$/, "") } $2 == "close" && $6 == ENVIRON["UM_PLAN"] { print $7 }' "$markers" 2>/dev/null)
  while IFS= read -r line; do
    [[ $line =~ ^Task\ ([0-9]+):\ complete\ \((.*) ]] || continue
    n=${BASH_REMATCH[1]} range="" deferred=""
    ! grep -qx "$n" <<<"$closed" || continue
    case ${BASH_REMATCH[2]} in
      'commits '*) range=${BASH_REMATCH[2]#commits }; range=${range%%[,)]*} ;;
      'deferred by the auto run)'*) deferred=1 ;;
    esac
    um_mark close "$plan" "$n" "" auto-run:task-complete "$range" "$deferred"
  done < <(tr -d '\r' < "$ledger")
  return 0
}

# ar_fenced FILE PREFIX — the first fenced block after the first line that
# starts with PREFIX.
ar_fenced() {
  awk -v h="$2" '
    !seen && index($0, h) == 1 { seen = 1; next }
    seen && !open && /^```/ { open = 1; next }
    open && /^```/ { exit }
    open { print }
  ' "$1"
}

# ar_owner_handoff DIR SID — the newest handoff of any checkout or the mirror
# (dforge_handoff_files) whose next-step marker carries session=SID.
ar_owner_handoff() {
  local f m word words mt best="" best_mt=-1 found
  [ -n "$2" ] || return 0
  while IFS= read -r f; do
    [ -f "$f" ] || continue
    m=$(tr -d '\r' < "$f" | grep -E '^<!-- next-step: .* -->$' | tail -n 1)
    m=${m#<!-- next-step: }
    read -ra words <<<"${m%% subject=*}"
    found=0
    for word in ${words[@]+"${words[@]}"}; do [ "$word" = "session=$2" ] && found=1; done
    [ "$found" -eq 1 ] || continue
    mt=$(stat -c %Y "$f" 2>/dev/null || stat -f %m "$f" 2>/dev/null) || mt=0
    if [ "${mt:-0}" -gt "$best_mt" ]; then best=$f best_mt=${mt:-0}; fi
  done < <(dforge_handoff_files "$1")
  [ -z "$best" ] || printf '%s\n' "$best"
}

# ar_plan_checkout HERE PLAN — HERE when PLAN exists there, else the first of
# the run's checkout and the checkout the run started in that holds it, else
# HERE. The cockpit calls from the session's own checkout, which need not hold
# a plan written on another worktree's branch.
ar_plan_checkout() {
  local c f
  for c in "$1" "$(ar_checkout 2>/dev/null)" "$(ar_get startCheckout)"; do
    [ -n "$c" ] && [ -d "$c" ] || continue
    f=$(dforge_resolve "$2" "$c") && [ -f "$f" ] && { printf '%s\n' "$c"; return 0; }
  done
  printf '%s\n' "$1"
}

# ar_handoff — the first prompt and launch from the handoff scripts/next-step
# just wrote, into AR_PROMPT, AR_MODEL and AR_EFFORT. Returns 5 when another
# live session holds the plan's handoff.
ar_handoff() {
  local primary here plan latest="" launch why=""
  AR_PROMPT="" AR_MODEL="" AR_EFFORT=""
  primary=$(ar_primary_root) || return 1
  dforge_stores_init "$primary"
  here=$(git rev-parse --show-toplevel 2>/dev/null) || here=$primary
  # The attached plan's handoff is the one next-step wrote for it, from this
  # checkout: where T falls can depend on where next-step runs.
  plan=$(ar_get plan)
  if [ -n "$plan" ]; then
    local err rc=0
    here=$(ar_plan_checkout "$here" "$plan")
    err=$(mktemp) || return 1
    latest=$(cd "$here" && bash "$AR_LIB_DIR/../next-step" --target "$plan" 2>"$err") || rc=$?
    # 7: another live session holds the plan's handoff, and next-step has
    # stopped this session's run; its line names the holder.
    if [ "$rc" -eq 7 ]; then
      grep '^next-step: ' "$err" >&2
      rm -f "$err"
      return 5
    fi
    [ "$rc" -eq 0 ] || { latest=""; why=$(grep -m 1 '^next-step: ' "$err"); }
    rm -f "$err"
  else
    # A design-phase clear: the newest handoff whose marker names the run's
    # owner session, read by name; another session's handoff is never resumed.
    latest=$(ar_owner_handoff "$here" "$(ar_get session)")
  fi
  [ -n "$latest" ] && [ -f "$latest" ] && AR_PROMPT=$(ar_fenced "$latest" 'Paste as the first prompt:')
  [ -n "$AR_PROMPT" ] || { echo "auto-run: no first prompt in ${latest:-any handoff of this run}; run scripts/next-step first${why:+ ($why)}" >&2; return 1; }
  launch=$(ar_fenced "$latest" 'Launch in ' | head -n 1)
  if [[ $launch =~ claude\ --model\ ([^ ]+)\ --effort\ ([^ ]+) ]]; then
    AR_MODEL=${BASH_REMATCH[1]} AR_EFFORT=${BASH_REMATCH[2]}
  fi
}

# ar_prompt_names_plan PLAN — AR_PROMPT names PLAN's file as a whole word:
# `myplan.md` is not `plan.md`.
ar_prompt_names_plan() {
  local name
  name=$(basename "$1")
  [[ $AR_PROMPT =~ (^|[^A-Za-z0-9._-])"$name"($|[^A-Za-z0-9_-]) ]]
}

# ar_switch — at plan saved, the move to execution: the first prompt
# and launch as ar_clear reads them. Refuses (return 4) without an attached
# plan, or when the first prompt names another plan. Never a self-resume.
# The phase moves to execute before the cockpit clears the session. Setup is
# due until a phase execute from the execution workspace, a task-complete or
# phase final.
ar_switch() {
  local plan
  plan=$(ar_get plan)
  [ -n "$plan" ] || { echo "auto-run: no plan is attached; run auto-run attach --plan first" >&2; return 4; }
  ar_handoff || return
  ar_prompt_names_plan "$plan" \
    || { echo "auto-run: the handoff's first prompt names another plan than $plan; run scripts/next-step $plan again" >&2; return 4; }
  ar_update '.pending = "switch" | .phase = "execute" | .setupDue = true | .compactionsSinceTask = 0 | .resumePrompt = $p
    | .launch = (if $m == "" then null else {model: $m, effort: $e} end)' \
    --arg p "$AR_PROMPT" --arg m "$AR_MODEL" --arg e "$AR_EFFORT" || return
  ar_log switch
}

# ar_clear PHASE — the cleared session's first prompt and launch, from the
# handoff scripts/next-step just wrote. PHASE 1 for a phase clear; otherwise
# the clear is a self-resume, and the AR_RESUME_CAP-th in a row stops the run
# (return 5).
ar_clear() {
  local is_phase=$1 plan rc=0
  ar_handoff || return
  # The plan's checkout may hold a block another session left there for
  # another plan; storing its prompt would resume the wrong plan.
  plan=$(ar_get plan)
  if [ -n "$plan" ] && ! ar_prompt_names_plan "$plan"; then
    echo "auto-run: the handoff's first prompt names another plan than $plan; run scripts/next-step $plan again" >&2
    return 4
  fi
  if [ "$is_phase" != 1 ]; then
    ar_capped '' '.resumes = ((.resumes // 0) + 1) | cap_stop(.resumes; $cap; "\($cap) self-resumes without a completed task")' \
      --argjson cap "$AR_RESUME_CAP" || rc=$?
    [ "$rc" -ne 5 ] || echo "auto-run: stopped — $AR_RESUME_CAP self-resumes in a row without a completed task" >&2
    [ "$rc" -eq 0 ] || return "$rc"
  fi
  ar_update '.pending = "clear" | .rebind = true | .resumePrompt = $p
    | .launch = (if $m == "" then null else {model: $m, effort: $e} end)' \
    --arg p "$AR_PROMPT" --arg m "$AR_MODEL" --arg e "$AR_EFFORT" || return
  if [ "$is_phase" = 1 ]; then ar_log clear phase; else ar_log clear resume; fi
}

# The cockpit rebinds from the session that replaced the cleared one, so no
# session check applies: the waiting clear is what authorises the rebind.
ar_rebind() { # ar_rebind ID RUN
  local path="" primary
  # The run RUN waiting for its session: here, else in the primary the
  # caller's binding names.
  for primary in "$(ar_primary_root 2>/dev/null)" "$(ar_binding_get "$AR_SESSION" primary 2>/dev/null)"; do
    [ -n "$primary" ] && [ -d "$primary" ] || continue
    path=$(ar_runs_json "$primary" | ar_jq -r --arg r "$2" 'map(select(.id == $r and .active and .rebind == true)) | first | .file // empty')
    [ -z "$path" ] || break
  done
  [ -n "$path" ] || { echo "auto-run: no clear is waiting for its session" >&2; return 4; }
  _ar_use_file "$path"
  dr_locked "$path" ar_rebind_locked "$path" "$1"
}

ar_rebind_locked() { # ar_rebind_locked PATH ID
  ar_jq -e '.active == true and .rebind == true' < "$1" >/dev/null 2>&1 \
    || { echo "auto-run: no clear is waiting for its session" >&2; return 4; }
  # The binding first: a failed write must leave the state with the session
  # that can still stop the run. It names the run's primary, which is not the
  # working directory's when the call comes from another repository.
  ar_binding_write "$2" "$(_ar_file_primary "$1")" >/dev/null || return
  ar_put "$1" '.session = $id | .rebind = false | .pending = "resume" | .failures = 0 | .regime = "normal"' --arg id "$2" \
    || { local rc=$?; rm -f "$(ar_binding_file "$2")"; return "$rc"; }
  ar_log rebind "$2"
}

# ar_resumed — the cockpit submitted its stage's prompt.
ar_resumed() {
  ar_update '.failures = 0
    | if .pending == "resume" then .pending = null else . end'
}

# ar_progress_mark — "<ledger lines>|<HEAD>|<newest mtime>": the attached
# plan's ledger line count (0 without one), HEAD of the run's checkout, and the
# newest modification time of the spec and of the plans whose Spec line names
# it. A part that cannot be read is empty.
ar_progress_mark() {
  local primary plan file lines=0 head spec newest="" mt
  primary=$(ar_run_primary) || primary=""
  plan=$(ar_get plan)
  spec=$(ar_get spec)
  head=$(git -C "$(ar_checkout 2>/dev/null)" rev-parse HEAD 2>/dev/null | tr -d '\r')
  [ -n "$primary" ] || { printf '%s|%s|' "$lines" "$head"; return 0; }
  if [ -n "$plan" ]; then
    # A worktree run keeps its ledger in the plan's worktree.
    file=$(plan_ledger_any "$primary" "$plan" 2>/dev/null | cut -f1)
    [ -z "$file" ] || [ ! -f "$file" ] || lines=$(wc -l < "$file" | tr -d ' ')
  fi
  if [ -n "$spec" ]; then
    declare -F _spec_plan_files >/dev/null || . "${BASH_SOURCE[0]%[/\\]*}/route.sh"
    while IFS= read -r file; do
      [ -n "$file" ] && [ -f "$file" ] || continue
      mt=$(stat -c %Y "$file" 2>/dev/null || stat -f %m "$file" 2>/dev/null) || continue
      [ -n "$newest" ] && [ "$newest" -ge "$mt" ] || newest=$mt
    done < <(cd "$primary" && { dforge_resolve "$spec" "$primary"; dforge_stores_init "$primary"; _spec_plan_files "$primary" "$spec" | cut -f2; } 2>/dev/null)
  fi
  printf '%s|%s|%s' "$lines" "$head" "$newest"
}

# ar_capped EVENT FILTER [jq options…] — ar_update with FILTER, in which
# cap_stop(COUNT; CAP; REASON) stops the run once COUNT reaches CAP: the count
# and the stop are one locked write, so no update lands between them. Logs
# EVENT (when not empty), then the stop; returns 5 when this update stopped the
# run.
ar_capped() {
  local event=$1 filter=$2 at stopped
  shift 2
  at=$(dr_iso_now)
  ar_update 'def cap_stop($n; $cap; $r): if $n >= $cap
      then .active = false | .stopped = $r | .stoppedAt = $at | .stoppedKind = null | .pending = null
      else . end; '"$filter" --arg at "$at" "$@" || return
  [ -z "$event" ] || ar_log "$event"
  stopped=$(ar_state | ar_jq -r --arg at "$at" 'select(.active == false and .stoppedAt == $at) | .stopped // empty')
  [ -n "$stopped" ] || return 0
  ar_log stop "$stopped"
  _ar_settle_run_lock "$(ar_path)"
  return 5
}

# ar_compacted — book a compaction. In execute it counts toward
# AR_COMPACTION_CAP, reached without a completed task; in the other phases
# toward the same cap, reached while ar_progress_mark stays unchanged. Either
# stops the run (return 5): a step that cannot fit in a window would otherwise
# loop. --seconds N adds the compaction's duration to totals.compactionSeconds.
ar_compacted() {
  local secs=0 mark=""
  [ "${1:-}" = --seconds ] && secs=$2
  [ "$(ar_get phase)" = execute ] || mark=$(ar_progress_mark)
  ar_capped compacted '.compactions += 1 | .failures = 0 | .pending = "after-compact"
    | .totals.compactionSeconds = ((.totals.compactionSeconds // 0) + $secs)
    | if .phase == "execute"
      then .compactionsSinceTask = ((.compactionsSinceTask // 0) + 1)
        | cap_stop(.compactionsSinceTask; $cap; "\($cap) compactions without a completed task")
      elif .progressMark == $mark
      then .compactionsSinceProgress = ((.compactionsSinceProgress // 0) + 1)
        | cap_stop(.compactionsSinceProgress; $cap; "\($cap) compactions in \(.phase) without progress")
      else .progressMark = $mark | .compactionsSinceProgress = 1 end' \
    --argjson secs "$secs" --arg mark "$mark" --argjson cap "$AR_COMPACTION_CAP"
}

ar_failure() { # ar_failure [REASON] — return 5 when this failure stops the run
  ar_capped '' '.failures = ((.failures // 0) + 1) | cap_stop(.failures; $cap; $r)' \
    --argjson cap "$AR_FAILURE_CAP" --arg r "${1:-the cockpit could not compact or clear}"
}

# ar_stalled — the cockpit found the run idle with no sentinel answered, and
# nudged it. The AR_STALL_CAP-th since the last completed task stops the run
# (return 5).
ar_stalled() {
  ar_capped stalled '.stalls = ((.stalls // 0) + 1) | .stalledAt = $now | .totals.stalls = ((.totals.stalls // 0) + 1)
    | cap_stop(.stalls; $cap; "\($cap) stalls without a completed task")' \
    --argjson now "$(dr_now)" --argjson cap "$AR_STALL_CAP"
}

# ar_api_error [--clear] — count a turn that ended on an API error, apart from
# stalls; the tenth in a row stops the run (return 5). --clear resets the count.
ar_api_error() {
  if [ "${1:-}" = --clear ]; then
    ar_update '.apiErrors = 0'
    return
  fi
  ar_capped '' '.apiErrors = ((.apiErrors // 0) + 1) | .totals.apiErrors = ((.totals.apiErrors // 0) + 1)
    | cap_stop(.apiErrors; $cap; "\($cap) API errors in a row")' --argjson cap "$AR_API_ERROR_CAP"
}

ar_decision_add() { # ar_decision_add ID QUESTION OPTIONS REASON TASK
  ar_update '.decisions = (((.decisions // []) | map(select(.id != $id))) + [{id: $id, question: $q, options: $o, opusReason: $r, task: (if $t == "" then null else $t end)}])' \
    --arg id "$1" --arg q "$2" --arg o "$3" --arg r "$4" --arg t "$5"
}

ar_decision_list() { ar_state | ar_jq -c '(.decisions // [])[]'; }

ar_decision_clear() { # ar_decision_clear [ID]
  if [ -n "${1:-}" ]; then
    ar_update '.decisions = ((.decisions // []) | map(select(.id != $id)))' --arg id "$1"
  else
    ar_update '.decisions = []'
  fi
}

ar_ruling_add() { ar_update '.rulings = ((.rulings // []) + [$t])' --arg t "$1"; }

ar_ruling_list() { ar_state | ar_jq -r '(.rulings // [])[]'; }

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
