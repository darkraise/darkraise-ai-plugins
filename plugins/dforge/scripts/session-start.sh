#!/usr/bin/env bash
# SessionStart hook: inject the using-dforge entry point, persist the
# session's transcript path for the budget tooling, and on the compact source
# append the compaction snapshot (scripts/lib/snapshot.sh). Injection must
# survive a missing jq or malformed stdin; persistence and the snapshot's
# transcript sections are allowed to degrade.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
. "${SCRIPT_DIR}/lib/roots.sh"
. "${SCRIPT_DIR}/lib/timeout.sh"
darkmem_hook=0
. "${SCRIPT_DIR}/lib/darkmem-hook.sh" 2>/dev/null && darkmem_hook=1

stdin_json="$(cat 2>/dev/null || true)"
# A second workflow plugin enabled beside dforge: the guard's block is the
# whole answer, and nothing else here runs (scripts/workflow-guard.mjs). The
# guard is given the 5 seconds its own timings assume; a guard that overruns
# them is treated as no conflict. The event goes in as an argument: the
# watchdog runs its command in the background, where stdin is /dev/null.
if command -v node >/dev/null 2>&1 && [ -f "$SCRIPT_DIR/workflow-guard.mjs" ]; then
  if [ "$darkmem_hook" = 1 ]; then
    guard_out=$(_darkmem_bounded 5 bash -c 'printf "%s" "$2" | node "$1" --host claude --self dforge --hook session-start' \
      guard "$(dr_native_path "$SCRIPT_DIR/workflow-guard.mjs")" "$stdin_json")
    guard_rc=$?
  else
    guard_out=$(printf '%s' "$stdin_json" | node "$(dr_native_path "$SCRIPT_DIR/workflow-guard.mjs")" --host claude --self dforge --hook session-start)
    guard_rc=$?
  fi
  if [ "$guard_rc" -eq 3 ]; then
    printf '%s\n' "$guard_out"
    exit 0
  fi
fi
transcript_path="" cwd=""

if command -v jq >/dev/null 2>&1 && [ -n "$stdin_json" ] \
   && jq -e . >/dev/null 2>&1 <<<"$stdin_json"; then
  # One jq call; \037 separates the fields, so an empty one keeps its place.
  fields=$(jq -j '[(.session_id? // ""), (.transcript_path? // ""), (.cwd? // ""), (.source? // "")]
    | map(tostring) | join("\u001f")' <<<"$stdin_json" 2>/dev/null) || fields=""
  session_id="" source_event=""
  IFS=$'\037' read -r -d '' session_id transcript_path cwd source_event <<<"$fields"
  # The here-string adds \n; a jq that ends lines with CR adds \r before it.
  source_event=${source_event%$'\n'} source_event=${source_event%$'\r'}
  # Every record below lives under $HOME; with HOME empty its paths would start
  # at /.claude, so nothing is persisted.
  if [ -n "${HOME:-}" ] && [ -n "$transcript_path" ] && [ -n "$cwd" ]; then
    sessions_dir="${HOME:-}/.claude/dforge/sessions"
    key=$(printf '%s' "$cwd" | tr -c 'A-Za-z0-9' '-')
    # Git Bash rewrites POSIX-looking values passed as native-binary arguments;
    # every --arg here is opaque data, so suppress the conversion.
    record=$(MSYS_NO_PATHCONV=1 jq -n --arg sid "$session_id" --arg tp "$transcript_path" \
            --arg cwd "$cwd" --arg src "$source_event" \
            --arg ts "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
            '{session_id:$sid,transcript_path:$tp,cwd:$cwd,source:$src,timestamp:$ts}' 2>/dev/null)
    # Two sessions in one checkout share the cwd record, last writer wins, so
    # each session also gets a record of its own under by-id/, which
    # scripts/lib/context.sh prefers. The cwd record stays as the fallback.
    # A record is replaced whole, so a reader never sees half of one.
    put_record() { # FILE
      local tmp
      tmp=$(mktemp "$1.XXXXXX" 2>/dev/null) || return 0
      { printf '%s\n' "$record" > "$tmp" && mv -f "$tmp" "$1"; } 2>/dev/null || rm -f "$tmp"
    }
    if [ -n "$record" ] && mkdir -p "$sessions_dir" 2>/dev/null; then
      put_record "${sessions_dir}/${key}.json"
      if [ -n "$session_id" ] && mkdir -p "$sessions_dir/by-id" 2>/dev/null; then
        put_record "$sessions_dir/by-id/$(printf '%s' "$session_id" | tr -c 'A-Za-z0-9' '-').json"
      fi
      # Every session start rewrites its own records, so one untouched for a
      # month belongs to a session or a checkout that is gone.
      find "$sessions_dir" "$sessions_dir/by-id" -maxdepth 1 -type f -name '*.json' -mtime +30 -delete 2>/dev/null || true
      if . "${SCRIPT_DIR}/lib/session-state.sh" 2>/dev/null; then ss_prune; fi
    fi
  fi
  # The cockpit writes its heartbeat here (scripts/lib/auto-run.sh
  # ar_beat_file) with $.fs.write, which need not create a directory, so a
  # start that records no session makes it too.
  if [ -n "${HOME:-}" ]; then
    cockpit_dir="$HOME/.claude/dforge/sessions/cockpit"
    mkdir -p "$cockpit_dir" 2>/dev/null || true
    find "$cockpit_dir" -maxdepth 1 -type f -mtime +30 -delete 2>/dev/null || true
    find "$HOME/.claude/dforge/sessions/doctor" -maxdepth 1 -type f -mtime +30 -delete 2>/dev/null || true
  fi
  # Background work dies with the process, so a launch made before a startup or
  # resume never sends its notification. scripts/turn-end.sh counts only the
  # launches after this time as running.
  case "$source_event" in
    startup | resume)
      if [ -n "${HOME:-}" ] && [ -n "$session_id" ] && mkdir -p "${HOME:-}/.claude/dforge/sessions/turns" 2>/dev/null; then
        date -u +%Y-%m-%dT%H:%M:%S.000Z \
          > "${HOME:-}/.claude/dforge/sessions/turns/$(printf '%s' "$session_id" | tr -c 'A-Za-z0-9' '-').since" 2>/dev/null || true
      fi
      ;;
  esac
fi

# The frontmatter repeats the description the skill list already shows.
content="$(awk 'NR == 1 && $0 == "---" { fm = 1; next } fm && $0 == "---" { fm = 0; next } !fm' "${PLUGIN_ROOT}/skills/using-dforge/SKILL.md" 2>/dev/null || true)"
[ -n "$content" ] || exit 0

# Escape for JSON embedding with bash parameter substitution (single C-level
# pass per character class; no jq dependency on the injection path).
escape_for_json() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  s="${s//$'\n'/\\n}"
  s="${s//$'\r'/\\r}"
  s="${s//$'\t'/\\t}"
  printf '%s' "$s"
}

escaped=$(escape_for_json "$content")
# Skills call scripts by the plugin-root path with the working directory inside
# the project; this line is where the root is named.
plugin_root_shown=$PLUGIN_ROOT
if command -v cygpath >/dev/null 2>&1; then plugin_root_shown=$(cygpath -m "$PLUGIN_ROOT" 2>/dev/null || printf '%s' "$PLUGIN_ROOT"); fi
context="You have dforge. Its entry skill, 'dforge:using-dforge', follows; load every other skill with the Skill tool.\n\n${escaped}\n\nPlugin root: $(escape_for_json "$plugin_root_shown") — call scripts by this path, with the working directory inside the project"

# A greenfield project's position: one line computed from its roadmap, so a
# fresh or compacted session never has to remember which milestone it is in or
# which epic is still open. Anything that fails here injects nothing extra.
roadmap_line=""
roadmap_root=$(git -C "${cwd:-$PWD}" rev-parse --show-toplevel 2>/dev/null || true)
# Every helper below runs in a subshell or a script of its own, so without a
# share each would start node to resolve the same stores.
[ -z "$roadmap_root" ] || dforge_stores_share "$roadmap_root"
[ -z "$roadmap_root" ] || dforge_state_ignore "$roadmap_root"
roadmap_probe() {
  [ -n "$roadmap_root" ] && . "${SCRIPT_DIR}/lib/roadmap.sh" 2>/dev/null \
    && [ -n "$(roadmap_file "$roadmap_root" 2>/dev/null)" ] || return 0
  bash "${SCRIPT_DIR}/roadmap" status --root "$roadmap_root" --line 2>/dev/null \
    | head -n 1 | tr -d '\001-\010\013\014\016-\037' || true
}

# Open handoffs of every checkout and the mirror, counted only: unclaimed or
# claimed by a gone session, and younger than three days. repo-audit lists,
# recomputes and cleans them; nothing here recomputes or deletes.
# One bounded runner for the scripts below: with-timeout needs GNU timeout,
# and _darkmem_bounded falls back to a watchdog without it. The probes run side
# by side, and on a slow Windows host the listing alone takes up to 8 seconds,
# so 20 seconds keeps contention from killing it into a count of zero.
bounded() { if [ "$darkmem_hook" = 1 ]; then _darkmem_bounded "$@"; else bash "${SCRIPT_DIR}/with-timeout" "$@"; fi; }
handoffs_probe() {
  [ -n "$roadmap_root" ] || return 0
  bounded 20 bash "${SCRIPT_DIR}/handoff" list --max-age 259200 "$roadmap_root" 2>/dev/null </dev/null \
    | tr -d '\r' | awk -F'\t' '$5 == "unclaimed" || $5 ~ / gone$/' | grep -c . || true
}

# The workflow settings that differ from their defaults, as one line the skills
# read where they would otherwise ask (scripts/dforge-config workflow). Without
# Node, or with a settings file that cannot be read, nothing is added. Every key
# the line names lives in ~/.dforge/config.json, so with no such file there is
# nothing to report and no node to start (tests/hook.test.sh pins this).
settings_probe() {
  [ -z "${HOME:-}" ] || [ -e "$HOME/.dforge/config.json" ] || return 0
  bash "${SCRIPT_DIR}/dforge-config" workflow 2>/dev/null \
    | head -n 1 | tr -d '\001-\010\013\014\016-\037\r' || true
}

# A handoff an older plugin wrote, which only the migrate script names.
legacy_handoffs_probe() {
  [ -n "$roadmap_root" ] || return 0
  (cd "$roadmap_root" && bounded 20 bash "$SCRIPT_DIR/dforge-migrate" --legacy-handoffs 2>/dev/null </dev/null \
    | tr -d '\001-\010\013-\037')
}

# The probes read nothing from one another, and each costs seconds under Git
# Bash, mostly in process starts, so they run side by side; their lines are
# still added in this order. Without a directory for their answers they run
# one after another.
probe_dir=$(mktemp -d 2>/dev/null) || probe_dir=""
probe_pids=()
probe_read() { # probe_read NAME — its answer as $(…) gives it: no trailing newlines
  local v=""
  IFS= read -r -d '' v < "$probe_dir/$1" 2>/dev/null || true
  while [[ $v == *$'\n' ]]; do v=${v%$'\n'}; done
  printf -v "probe_$1" '%s' "$v"
}
for probe in roadmap handoffs settings legacy_handoffs; do
  if [ -n "$probe_dir" ]; then
    "${probe}_probe" > "$probe_dir/$probe" 2>/dev/null &
    probe_pids+=($!)
  else
    printf -v "probe_$probe" '%s' "$("${probe}_probe" 2>/dev/null)"
  fi
done
if [ -n "$probe_dir" ]; then
  wait "${probe_pids[@]}" 2>/dev/null
  for probe in roadmap handoffs settings legacy_handoffs; do probe_read "$probe"; done
  rm -rf "$probe_dir"
fi

roadmap_line=$probe_roadmap
if [ -n "$roadmap_line" ]; then
  context="${context}\n\n$(escape_for_json "$roadmap_line")"
fi

handoffs_line=""
open_handoffs=$probe_handoffs
if [[ $open_handoffs =~ ^[0-9]+$ ]] && [ "$open_handoffs" -ge 1 ]; then
  handoffs_line="$open_handoffs open handoffs (scripts/repo-audit lists them)."
  context="${context}\n\n$(escape_for_json "$handoffs_line")"
fi

settings_line=$probe_settings
if [ -n "$settings_line" ]; then
  context="${context}\n\n$(escape_for_json "$settings_line")"
fi

# The doctor's --auto pass: stops the runs whose owner is surely dead and
# removes retired settings, each change said as a line. It runs in the
# directory the event names, never in the one the hook happened to start in,
# so it judges only that checkout's runs. Its lines are fitted in bytes (at
# least the characters), and a cut never splits a UTF-8 character.
doctor_lines=""
case ${source_event:-} in
  startup | resume | clear | fork)
    if command -v jq >/dev/null 2>&1 && [ -n "${HOME:-}" ] && [ -n "${session_id:-}" ] \
       && [ -n "$cwd" ] && [ -d "$cwd" ]; then
      doctor_dir="$HOME/.claude/dforge/sessions/doctor"
      mkdir -p "$doctor_dir" 2>/dev/null || true
      doctor_out=$(cd "$cwd" && bounded 10 bash "${DFORGE_DOCTOR:-$SCRIPT_DIR/doctor}" --auto --session "$session_id" \
        --report "$doctor_dir/$(printf '%s' "$session_id" | tr -c 'A-Za-z0-9' '-').json" </dev/null 2>/dev/null)
      doctor_rc=$?
      case $doctor_rc in
        0 | 1 | 124 | 137 | 143)
          doctor_lines=$(printf '%s\n' "$doctor_out" | tr -d '\001-\011\013-\037\177' \
            | DOCTOR_TIMED_OUT=$([ "$doctor_rc" -gt 1 ] && echo 1) LC_ALL=C awk '
              function cut(s,   t) {
                if (length(s) <= 240) return s
                t = substr(s, 1, 240)
                if (t ~ /[\200-\377]$/) { sub(/[\200-\277]*$/, "", t); if (t ~ /[\300-\377]$/) t = substr(t, 1, length(t) - 1) }
                return t
              }
              $0 == "" { next }
              {
                line[++n] = cut("dforge doctor: " $0)
                if (index($0, "fixed: stopped auto run ") == 1) {
                  id = substr($0, 25); sub(/ .*/, "", id)
                  # The id comes from a run file: only a plain one goes into a command.
                  if (id ~ /^[A-Za-z0-9._-]+$/ && length(id) <= 64) line[++n] = cut("dforge doctor: the owner can resume it: ↻ Resume run in the pane, or scripts/auto-run resume --run " id "; do not resume it unasked")
                }
              }
              END {
                tail = ""
                if (ENVIRON["DOCTOR_TIMED_OUT"] != "") tail = "dforge doctor: timed out after 10 s; run /dforge:doctor"
                room = 1500 - (tail == "" ? 0 : length(tail) + 1)
                all = 0
                for (i = 1; i <= n; i++) all += length(line[i]) + 1
                if (all > room) room -= 60
                used = 0
                for (i = 1; i <= n; i++) {
                  if (used + length(line[i]) + 1 > room) break
                  print line[i]; used += length(line[i]) + 1
                }
                if (tail != "") print tail
                if (i <= n) print "dforge doctor: " (n - i + 1) " more lines; run /dforge:doctor"
              }')
          ;;
      esac
    fi
    ;;
esac
if [ -n "$doctor_lines" ]; then
  context="${context}\n\n$(escape_for_json "$doctor_lines")"
fi

# dforge reads none of the older names, so a repository that still has them
# would split its work between the old directories and the new ones unnoticed.
legacy_line=""
if [ -n "$roadmap_root" ]; then
  legacy=$(dforge_legacy_layout "$roadmap_root" | paste -sd, - | sed 's/,/, /g' | tr -d '\001-\037')
  [ -z "$legacy" ] || legacy_line="dforge: this repository still uses an older layout ($legacy); run the dforge:migrate skill (/dforge:migrate)"
  while IFS=$'\t' read -r lh_path lh_subject; do
    [ -n "$lh_path" ] || continue
    legacy_line="${legacy_line:+$legacy_line$'\n'}dforge: $lh_path is a handoff in an older layout (subject $lh_subject); run the dforge:migrate skill (/dforge:migrate)"
  done <<<"$probe_legacy_handoffs"
  [ -z "$legacy_line" ] || context="${context}\n\n$(escape_for_json "$legacy_line")"
fi

# A darkmem store applied with no node to read it: every script exits 2 from
# lib/roots.sh, and the hooks that read a root pass silently, so the session
# is told once, on its first start (a marker beside the turn stamp).
nonode_line=""
if [ -n "$roadmap_root" ] && ! command -v node >/dev/null 2>&1; then
  nonode_err=$( (dforge_stores_init "$roadmap_root") 2>&1 >/dev/null )
  case $nonode_err in
    *'node is required while darkmem stores are applied'*)
      nonode_marker=""
      if [ -n "${HOME:-}" ] && [ -n "${session_id:-}" ]; then
        nonode_marker="${HOME}/.claude/dforge/sessions/turns/$(printf '%s' "$session_id" | tr -c 'A-Za-z0-9' '-').nonode"
      fi
      if [ -z "$nonode_marker" ] || [ ! -e "$nonode_marker" ]; then
        nonode_line="dforge: node is required while darkmem stores are applied; install Node or set the stores local"
        context="${context}\n\n$(escape_for_json "$nonode_line")"
        [ -z "$nonode_marker" ] || { mkdir -p "$(dirname "$nonode_marker")" && : > "$nonode_marker"; } 2>/dev/null || true
      fi
      ;;
  esac
fi

# auto-run and next-step run on node 22 or newer, and the Stop hooks pass
# silently without it, so every start says so. An older node leaves a marker
# beside the turn stamp, so the Stop hooks start no node to read the version.
# The variable that chose the retired shell implementation gets one notice.
[ -z "${DFORGE_IMPL:-}" ] || context="${context}\n\n$(escape_for_json "dforge: DFORGE_IMPL is no longer read; auto-run and next-step run on node")"
node_line=""
if ! command -v node >/dev/null 2>&1; then
  node_line="dforge: auto-run and next-step need node 22 or newer on PATH"
else
  oldnode_marker=""
  if [ -n "${HOME:-}" ] && [ -n "${session_id:-}" ]; then
    oldnode_marker="${HOME}/.claude/dforge/sessions/turns/$(printf '%s' "$session_id" | tr -c 'A-Za-z0-9' '-').oldnode"
  fi
  node_version=${DFORGE_NODE_VERSION_FOR_TEST:-$(node -p process.versions.node 2>/dev/null)}
  node_version=${node_version%$'\r'}
  case ${node_version%%.*} in
    '' | *[!0-9]*) ;;
    *)
      if [ "${node_version%%.*}" -lt 22 ]; then
        node_line="dforge: auto-run and next-step need node 22 or newer on PATH (found $node_version)"
        [ -z "$oldnode_marker" ] || { mkdir -p "$(dirname "$oldnode_marker")" && : > "$oldnode_marker"; } 2>/dev/null || true
      elif [ -n "$oldnode_marker" ]; then
        rm -f "$oldnode_marker" 2>/dev/null
      fi
      ;;
  esac
fi
[ -z "$node_line" ] || context="${context}\n\n$(escape_for_json "$node_line")"

# GNU timeout under neither name (macOS ships none): suite-run, task-step and
# the review runners refuse to start, so every start says how to install it.
timeout_line=""
if ! dforge_timeout; then
  timeout_line="dforge: GNU timeout is not installed: run brew install coreutils (Homebrew installs it as gtimeout); suite-run, task-step and the review runners need it."
  context="${context}\n\n$(escape_for_json "$timeout_line")"
fi

# darkmem's reconcile and pull (darkmem store options spec §5), on every
# source: a line per moved or refused family and the pull's result, fitted to
# the room the hook's 10,000-character cap leaves the entry point. A
# compaction's snapshot gets what remains after them. Under 100 characters of
# room the closing line alone would not fit, so the sync still runs but prints
# nothing. The sync gets what is left of the hook's 300-second timeout less 30
# seconds for the snapshot and the reply, since a killed hook injects nothing.
darkmem_lines=""
if [ "$darkmem_hook" = 1 ]; then
  room=$(( 9500 - ${#content} - 400 - ${#roadmap_line} - ${#handoffs_line} - ${#settings_line} - ${#legacy_line} - ${#nonode_line} - ${#node_line} - ${#timeout_line} - ${#doctor_lines} ))
  if [ "$room" -ge 100 ]; then
    darkmem_lines=$(darkmem_session_lines "${cwd:-$PWD}" "${session_id:-}" "$room" $(( 270 - SECONDS )) \
      | tr -d '\001-\010\013\014\016-\037')
  else
    darkmem_session_lines "${cwd:-$PWD}" "${session_id:-}" 0 $(( 270 - SECONDS )) >/dev/null
  fi
  if [ -n "$darkmem_lines" ]; then
    context="${context}\n\n$(escape_for_json "$darkmem_lines")"
  fi
fi
# Reconcile may have moved a family: the snapshot resolves the stores again.
dforge_stores_forget

# The compact source is detected without jq, so a machine without jq still
# gets the handoff and ledger sections. Hook output over 10,000 characters is
# replaced by a file reference, so the snapshot gets only the room the entry
# point leaves, with headroom for the wrapper text.
if grep -qE '"source"[[:space:]]*:[[:space:]]*"compact"' <<<"$stdin_json" \
   && . "${SCRIPT_DIR}/lib/snapshot.sh" 2>/dev/null; then
  cap=$(( 9500 - ${#content} - 400 - ${#roadmap_line} - ${#handoffs_line} - ${#settings_line} - ${#legacy_line} - ${#nonode_line} - ${#node_line} - ${#timeout_line} - ${#doctor_lines} - ${#darkmem_lines} ))
  [ "$cap" -le "$SNAPSHOT_CAP" ] || cap=$SNAPSHOT_CAP
  if [ "$cap" -gt 1000 ]; then
    # Transcript text can carry raw C0 controls (pasted terminal output with
    # ANSI codes); JSON forbids them unescaped and escape_for_json only covers
    # the newline, carriage return and tab it re-encodes.
    snapshot=$(snapshot_build "$transcript_path" "${cwd:-$PWD}" "$cap" "${session_id:-}" 2>/dev/null \
      | tr -d '\001-\010\013\014\016-\037' || true)
    if [ -n "$snapshot" ]; then
      context="${context}\n\n$(escape_for_json "$snapshot")"
    fi
  fi
fi

printf '{\n  "hookSpecificOutput": {\n    "hookEventName": "SessionStart",\n    "additionalContext": "%s"\n  }\n}\n' "$context"
exit 0
