#!/usr/bin/env bash
# The SessionStart hook must inject the using-dforge entry point in the
# Claude Code JSON shape, persist the session record keyed by sanitized cwd and
# by session id, tolerate malformed stdin (inject anyway, persist nothing), and
# always exit 0.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$HERE/../../plugins/dforge/scripts/session-start.sh"
HOOKS="$HERE/../../plugins/dforge/hooks/hooks.json"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

TMP="$(mktemp -d)"
export WORKFLOW_GUARD_CLAUDE_DIR="$TMP/workflow-guard" WORKFLOW_GUARD_MANAGED_DIR="$TMP/workflow-guard" WORKFLOW_GUARD_PROJECT_DIR="$TMP/workflow-guard"
trap 'rm -rf "$TMP"' EXIT
unset CLAUDE_CODE_SESSION_ID AR_SESSION

payload() {
  MSYS_NO_PATHCONV=1 jq -n --arg tp '/tmp/fake-transcript.jsonl' --arg cwd 'D:\repo\example' \
    '{hook_event_name:"SessionStart",session_id:"s-123",transcript_path:$tp,cwd:$cwd,source:"startup"}'
}

# --- well-formed stdin ---
HOME_A="$TMP/a"; mkdir -p "$HOME_A"
out=$(payload | HOME="$HOME_A" bash "$SCRIPT" 2>/dev/null)
status=$?
check "well-formed: exits 0" "$status" "0"
check "well-formed: emits valid JSON" \
  "$(jq -e . >/dev/null 2>&1 <<<"$out" && echo yes || echo no)" "yes"
check "well-formed: event name is SessionStart" \
  "$(jq -r '.hookSpecificOutput.hookEventName // "MISSING"' <<<"$out" 2>/dev/null)" "SessionStart"
check "well-formed: names the plugin root" \
  "$(jq -r '.hookSpecificOutput.additionalContext' <<<"$out" 2>/dev/null | grep -c '^Plugin root: ')" "1"
check "well-formed: the plugin root line states the working-directory contract" \
  "$(jq -r '.hookSpecificOutput.additionalContext' <<<"$out" 2>/dev/null | grep -c ' — call scripts by this path, with the working directory inside the project$')" "1"
check "well-formed: additionalContext is non-empty" \
  "$(jq -r '(.hookSpecificOutput.additionalContext // "") | length > 0' <<<"$out" 2>/dev/null)" "true"
check "well-formed: context names the entry-point skill" \
  "$(jq -r '.hookSpecificOutput.additionalContext' <<<"$out" 2>/dev/null | grep -c 'dforge:using-dforge')" "1"
check "well-formed: emits no permissionDecision" \
  "$(jq -r '.hookSpecificOutput.permissionDecision // "ABSENT"' <<<"$out" 2>/dev/null)" "ABSENT"

RECORD="$HOME_A/.claude/dforge/sessions/D--repo-example.json"
check "well-formed: persists the session record" "$([ -f "$RECORD" ] && echo yes || echo no)" "yes"
check "record: transcript_path" \
  "$(jq -r '.transcript_path // "MISSING"' "$RECORD" 2>/dev/null)" "/tmp/fake-transcript.jsonl"
check "record: session_id" "$(jq -r '.session_id // "MISSING"' "$RECORD" 2>/dev/null)" "s-123"
check "record: source" "$(jq -r '.source // "MISSING"' "$RECORD" 2>/dev/null)" "startup"
check "record: cwd" "$(jq -r '.cwd // "MISSING"' "$RECORD" 2>/dev/null)" 'D:\repo\example'

# --- a second session in the same cwd ---
# The cwd record is last writer wins; each session keeps a record of its own.
MSYS_NO_PATHCONV=1 jq -n --arg tp '/tmp/second-transcript.jsonl' --arg cwd 'D:\repo\example' \
  '{hook_event_name:"SessionStart",session_id:"s-456",transcript_path:$tp,cwd:$cwd,source:"startup"}' \
  | HOME="$HOME_A" bash "$SCRIPT" >/dev/null 2>&1
BYID="$HOME_A/.claude/dforge/sessions/by-id"
check "shared cwd: the cwd record names the later session" "$(jq -r '.session_id' "$RECORD" 2>/dev/null)" "s-456"
check "shared cwd: the first session keeps its own record" \
  "$(jq -r '.transcript_path' "$BYID/s-123.json" 2>/dev/null)" "/tmp/fake-transcript.jsonl"
check "shared cwd: the second session has its own record" \
  "$(jq -r '.transcript_path' "$BYID/s-456.json" 2>/dev/null)" "/tmp/second-transcript.jsonl"

# --- a native jq ends its output lines with CR (Git Bash): the hook strips it ---
CRJQ="$TMP/crjq"; mkdir -p "$CRJQ"
cat > "$CRJQ/jq" <<CRJQ_EOF
#!/usr/bin/env bash
"$(command -v jq)" "\$@" | sed 's/\$/\r/'
exit "\${PIPESTATUS[0]}"
CRJQ_EOF
chmod +x "$CRJQ/jq"
HOME_CR="$TMP/cr"; mkdir -p "$HOME_CR"
MSYS_NO_PATHCONV=1 jq -n --arg tp /tmp/cr-transcript.jsonl --arg cwd "$TMP" \
  '{hook_event_name:"SessionStart",session_id:"s-cr",transcript_path:$tp,cwd:$cwd,source:"startup"}' \
  | PATH="$CRJQ:$PATH" HOME="$HOME_CR" bash "$SCRIPT" >/dev/null 2>&1
check "a jq that ends lines with CR: session-start keys its records by the clean id" \
  "$([ -f "$HOME_CR/.claude/dforge/sessions/by-id/s-cr.json" ] && echo yes || echo no)|$([ -f "$HOME_CR/.claude/dforge/sessions/turns/s-cr.since" ] && echo yes || echo no)" "yes|yes"

# --- records a month old are pruned; the session's own and recent ones stay ---
printf '{}\n' > "$BYID/s-old.json"
printf '{}\n' > "$HOME_A/.claude/dforge/sessions/D--gone-worktree.json"
touch -d '40 days ago' "$BYID/s-old.json" "$HOME_A/.claude/dforge/sessions/D--gone-worktree.json" "$BYID/s-123.json"
payload | HOME="$HOME_A" bash "$SCRIPT" >/dev/null 2>&1
check "prune: an old session record is removed" "$([ -e "$BYID/s-old.json" ] && echo yes || echo no)" "no"
check "prune: an old checkout record is removed" "$([ -e "$HOME_A/.claude/dforge/sessions/D--gone-worktree.json" ] && echo yes || echo no)" "no"
check "prune: the starting session's record is rewritten, not removed" "$(jq -r '.session_id' "$BYID/s-123.json" 2>/dev/null)" "s-123"
check "prune: a recent record stays" "$([ -e "$BYID/s-456.json" ] && echo yes || echo no)" "yes"

# --- malformed stdin ---
HOME_B="$TMP/b"; mkdir -p "$HOME_B"
out=$(printf 'not json' | HOME="$HOME_B" bash "$SCRIPT" 2>/dev/null)
status=$?
check "malformed: exits 0" "$status" "0"
check "malformed: still injects the entry point" \
  "$(jq -r '(.hookSpecificOutput.additionalContext // "") | length > 0' <<<"$out" 2>/dev/null)" "true"
check "malformed: persists nothing" \
  "$([ -d "$HOME_B/.claude" ] && echo yes || echo no)" "no"

# --- empty stdin ---
HOME_C="$TMP/c"; mkdir -p "$HOME_C"
out=$(printf '' | HOME="$HOME_C" bash "$SCRIPT" 2>/dev/null)
status=$?
check "empty: exits 0" "$status" "0"
check "empty: still injects the entry point" \
  "$(jq -r '(.hookSpecificOutput.additionalContext // "") | length > 0' <<<"$out" 2>/dev/null)" "true"

# --- compact source: the snapshot follows the entry point ---
export GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
REPO="$TMP/repo"
git init -q -b main "$REPO"
git -C "$REPO" commit -q --allow-empty -m init
mkdir -p "$REPO/.dforge/handoff"
# The compacted session's own handoff: its marker names the session (s-9).
printf '# Handoff\n\n## Next session\n\n**Next:** Resume at Task 4 (Four).\n<!-- next-step: kind=adhoc session=s-9 done=0 closed=0 subject=- at=%s -->\n' "$(date +%s)" > "$REPO/.dforge/handoff/adhoc-s9000000.md"
TR="$TMP/transcript.jsonl"
MSYS_NO_PATHCONV=1 jq -cn '{type:"user",isSidechain:false,origin:{kind:"human"},message:{role:"user",content:"keep the API stable"}}' > "$TR"
compact_payload() {
  MSYS_NO_PATHCONV=1 jq -n --arg tp "$TR" --arg cwd "$REPO" \
    '{hook_event_name:"SessionStart",session_id:"s-9",transcript_path:$tp,cwd:$cwd,source:"compact"}'
}
HOME_D="$TMP/d"; mkdir -p "$HOME_D"
out=$(compact_payload | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null)
status=$?
ctx=$(jq -r '.hookSpecificOutput.additionalContext // ""' <<<"$out" 2>/dev/null)
check "compact: exits 0" "$status" "0"
check "compact: emits valid JSON" "$(jq -e . >/dev/null 2>&1 <<<"$out" && echo yes || echo no)" "yes"
check "compact: entry point still injected" "$(grep -c 'dforge:using-dforge' <<<"$ctx")" "1"
check "compact: snapshot appended" "$(grep -c '^## Compaction snapshot' <<<"$ctx")" "1"
check "compact: carries the handoff next step" "$(grep -c 'Resume at Task 4 (Four)' <<<"$ctx")" "1"
check "compact: carries the owner prompt" "$(grep -c 'keep the API stable' <<<"$ctx")" "1"
check "compact: under the 10,000-character hook cap" "$([ "${#ctx}" -lt 10000 ] && echo yes || echo no)" "yes"
check "an existing state directory ignores itself" "$(git -C "$REPO" status --porcelain --untracked-files=all -- .dforge)" ""
BARE="$TMP/bare-repo"
git init -q -b main "$BARE"
MSYS_NO_PATHCONV=1 jq -n --arg cwd "$BARE" '{hook_event_name:"SessionStart",session_id:"s-10",transcript_path:"",cwd:$cwd,source:"startup"}' \
  | HOME="$HOME_D" bash "$SCRIPT" >/dev/null 2>&1
check "a checkout without a state directory gains none" "$([ -e "$BARE/.dforge" ] && echo yes || echo no)" "no"
LINKED="$TMP/linked-repo"
git init -q -b main "$LINKED"
mkdir -p "$LINKED/.dforge" "$TMP/outside"
ln -s "$TMP/outside/planted" "$LINKED/.dforge/.gitignore"
MSYS_NO_PATHCONV=1 jq -n --arg cwd "$LINKED" '{hook_event_name:"SessionStart",session_id:"s-11",transcript_path:"",cwd:$cwd,source:"startup"}' \
  | HOME="$HOME_D" bash "$SCRIPT" >/dev/null 2>&1
check "the state ignore is never written through a link" "$([ -e "$TMP/outside/planted" ] && echo yes || echo no)" "no"
startup_ctx=$(payload | HOME="$HOME_A" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""')
check "startup: no snapshot" "$(grep -c '^## Compaction snapshot' <<<"$startup_ctx")" "0"

# A prompt holding pasted terminal output carries raw C0 controls; JSON forbids
# them unescaped inside a string, so the hook must not emit them.
MSYS_NO_PATHCONV=1 jq -cn --arg c "$(printf 'red \033[31malert\033[0m done')" \
  '{type:"user",isSidechain:false,origin:{kind:"human"},message:{role:"user",content:$c}}' > "$TR"
esc_out=$(compact_payload | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null)
check "compact: control bytes keep the output valid JSON" \
  "$(jq -e . >/dev/null 2>&1 <<<"$esc_out" && echo yes || echo no)" "yes"
check "compact: control bytes stripped from the context" \
  "$(jq -r '.hookSpecificOutput.additionalContext // ""' <<<"$esc_out" 2>/dev/null | grep -c $'\033')" "0"

# --- a roadmap project: its position rides in every session ---
mkdir -p "$REPO/docs/dforge/registers" "$REPO/docs/dforge/specs"
: > "$REPO/docs/dforge/specs/shop-design.md"
printf '# M1 — item register\n\n**Source:** roadmap\n**Covers:** docs/superpowers/specs/shop-design.md\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n| 1 | Billing | - | - | done | - |\n| 2 | Search | - | - | open | - |\n' \
  > "$REPO/docs/dforge/registers/m1.md"
printf '# Shop — roadmap\n\n**Product:** a shop\n**Spec:** docs/superpowers/specs/shop-design.md\n\n| M | Name | Exit criteria | Register | State | Note |\n|---|---|---|---|---|---|\n| M1 | MVP | every epic resolved | docs/superpowers/registers/m1.md | open | - |\n' \
  > "$REPO/docs/dforge/roadmap.md"
startup_payload() {
  MSYS_NO_PATHCONV=1 jq -n --arg tp "$TR" --arg cwd "$REPO" \
    '{hook_event_name:"SessionStart",session_id:"s-10",transcript_path:$tp,cwd:$cwd,source:"startup"}'
}
rm_out=$(startup_payload | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null)
check "roadmap: output stays valid JSON" "$(jq -e . >/dev/null 2>&1 <<<"$rm_out" && echo yes || echo no)" "yes"
check "roadmap: the position is injected" \
  "$(jq -r '.hookSpecificOutput.additionalContext // ""' <<<"$rm_out" | grep -c '^Roadmap: M1 MVP, 1 of 2 epics resolved, open: #2 Search\.')" "1"
rm_ctx=$(compact_payload | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""')
check "roadmap: survives compaction alongside the snapshot" "$(grep -c '^Roadmap: M1 MVP' <<<"$rm_ctx")" "1"
check "roadmap: still under the 10,000-character hook cap" "$([ "${#rm_ctx}" -lt 10000 ] && echo yes || echo no)" "yes"
check "no roadmap: nothing injected" "$(grep -c '^Roadmap:' <<<"$startup_ctx")" "0"

# --- the compaction snapshot shows only the session's handoff ---
git -C "$REPO" worktree add -q -b hc "$TMP/hc"; mkdir -p "$TMP/hc/.dforge/handoff"
printf '# Handoff\n\n## Next session\n\n**Next:** hc next\n<!-- next-step: kind=adhoc session=s-hc done=0 closed=0 subject=- at=%s -->\n' "$(date +%s)" > "$TMP/hc/.dforge/handoff/adhoc-0c000000.md"
hc_compact=$(compact_payload | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""')
check "the compaction snapshot shows only the session's handoff" "$(grep -c 'hc next' <<<"$hc_compact"):$(grep -c 'Resume at Task 4 (Four)' <<<"$hc_compact")" "0:1"
git -C "$REPO" worktree remove --force "$TMP/hc"

# --- open_handoffs_count (spec A10): unclaimed or gone-claimed handoffs younger
# than three days, in every checkout, counted on every source; none deleted ---
OC="$TMP/oc"; git init -q -b main "$OC"; git -C "$OC" commit -q --allow-empty -m init
OC=$(git -C "$OC" rev-parse --show-toplevel)
git -C "$OC" worktree add -q -b ocw "$TMP/ocw"; OCW=$(git -C "$TMP/ocw" rev-parse --show-toplevel)
mkdir -p "$OC/.dforge/handoff/claims" "$OC/docs/dforge/plans" "$OCW/.dforge/handoff"
och() { # och <file> <kind> <subject>
  printf '# Handoff\n\n## Next session\n\n**Next:** n\n<!-- next-step: kind=%s key=%s session=- done=0 closed=0 subject=%s at=%s -->\n' \
    "$2" "$(basename "$1" .md)" "$3" "$(date +%s)" > "$1"
}
och "$OC/.dforge/handoff/adhoc-0000000a.md" adhoc -
och "$OCW/.dforge/handoff/adhoc-0000000b.md" adhoc -
och "$OC/.dforge/handoff/adhoc-0000000c.md" adhoc -
printf 'session=s-live\nat=%s\n' "$(date +%s)" > "$OC/.dforge/handoff/claims/adhoc-0000000c"
mkdir -p "$HOME_D/.claude/dforge/sessions/cockpit"; date +%s > "$HOME_D/.claude/dforge/sessions/cockpit/s-live"
printf '# Completed plans\n\n- 2026-11-01 — `docs/dforge/plans/2026-11-01-old.md` — merged\n' > "$OC/docs/dforge/plans/completed.md"
och "$OC/.dforge/handoff/2026-11-01-old.md" plan docs/dforge/plans/2026-11-01-old.md
touch -d '4 days ago' "$OC/.dforge/handoff/2026-11-01-old.md"
oc_before=$(cd "$OC" && find .dforge/handoff "$OCW/.dforge/handoff" -name '*.md' | sort)
oc_payload() { # oc_payload <source>
  MSYS_NO_PATHCONV=1 jq -n --arg tp "$TR" --arg cwd "$OC" --arg src "$1" \
    '{hook_event_name:"SessionStart",session_id:"s-oc",transcript_path:$tp,cwd:$cwd,source:$src}'
}
for src in startup compact; do
  oc_ctx=$(oc_payload "$src" | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""')
  check "A10 count: $src counts two open handoffs" "$(grep -c '^2 open handoffs [(]scripts/repo-audit lists them)\.$' <<<"$oc_ctx")" "1"
done
check "A10 count: no handoff is deleted" "$(cd "$OC" && find .dforge/handoff "$OCW/.dforge/handoff" -name '*.md' | sort)" "$oc_before"
printf 'session=s-gone\nat=%s\n' "$(date +%s)" > "$OC/.dforge/handoff/claims/adhoc-0000000a"
oc_ctx=$(oc_payload startup | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""')
check "A10 count: a gone session's claim still counts" "$(grep -c '^2 open handoffs ' <<<"$oc_ctx")" "1"
notimeout_path() { # PATH with no timeout or gtimeout: a directory holding one is stood in for by links to its other programs
  local d f m out='' keep IFS=:
  # Only a directory of a tool the hook runs is linked, and any other holding a
  # timeout is dropped: on Windows that is System32, thousands of files that
  # Git Bash copies one by one.
  keep=$(for f in bash jq git node awk sed find; do dirname "$(type -P "$f")"; done)
  for d in $PATH; do
    if [ -x "$d/timeout" ] || [ -x "$d/gtimeout" ]; then
      grep -qxF -- "$d" <<<"$keep" || continue
      m="$TMP/notimeout/$(printf '%s' "$d" | tr -c 'A-Za-z0-9' '_')"
      mkdir -p "$m"
      for f in "$d"/*; do case ${f##*/} in timeout | gtimeout | timeout.exe) ;; *) ln -s "$f" "$m/" 2>/dev/null ;; esac; done
      d=$m
    fi
    out=${out:+$out:}$d
  done
  printf '%s\n' "$out"
}
NT_PATH=$(notimeout_path)
oc_ctx=$(oc_payload startup | HOME="$HOME_D" PATH="$NT_PATH" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""')
check "A10 count: without timeout or gtimeout the open handoffs are still counted" \
  "$(grep -c '^2 open handoffs [(]scripts/repo-audit lists them)\.$' <<<"$oc_ctx")" "1"
touch -d '4 days ago' "$OC/.dforge/handoff/adhoc-0000000a.md" "$OCW/.dforge/handoff/adhoc-0000000b.md"
oc_ctx=$(oc_payload startup | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""')
check "A10 count: no line when none is open" "$(grep -c 'open handoffs' <<<"$oc_ctx")" "0"
git -C "$OC" worktree remove --force "$OCW"

# --- an older directory left behind is named, with the skill that moves it ---
check "4.0 layout: no migration line" "$(grep -c 'still uses an older layout' <<<"$rm_ctx")" "0"
mkdir -p "$REPO/.superpowers"
lg_out=$(startup_payload | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null)
check "older layout: output stays valid JSON" "$(jq -e . >/dev/null 2>&1 <<<"$lg_out" && echo yes || echo no)" "yes"
check "older layout: the migration line is injected" \
  "$(jq -r '.hookSpecificOutput.additionalContext // ""' <<<"$lg_out" | grep -cF "dforge: this repository still uses an older layout ($(git -C "$REPO" rev-parse --show-toplevel)/.superpowers); run the dforge:migrate skill (/dforge:migrate)")" "1"
rm -rf "$REPO/.superpowers"

# --- a latest.md an older plugin wrote is named, with its subject and the migrate skill ---
mkdir -p "$TMP/lh/.dforge/handoff"
git init -q -b main "$TMP/lh"
printf '# Handoff\n<!-- next-step: kind=plan session=- done=0 closed=0 subject=docs/dforge/plans/old.md at=1 -->\n' > "$TMP/lh/.dforge/handoff/latest.md"
lh_ctx=$(MSYS_NO_PATHCONV=1 jq -n --arg cwd "$TMP/lh" '{hook_event_name:"SessionStart",session_id:"s-lh",cwd:$cwd,source:"startup"}' \
  | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""')
check "older layout notice: session start names a remaining latest.md with its subject" \
  "$(grep -cxF "dforge: $(git -C "$TMP/lh" rev-parse --show-toplevel)/.dforge/handoff/latest.md is a handoff in an older layout (subject docs/dforge/plans/old.md); run the dforge:migrate skill (/dforge:migrate)" <<<"$lh_ctx")" "1"

# --- workflow settings ride in every session as one line ---
if command -v node >/dev/null 2>&1; then
  HOME_S="$TMP/s"; mkdir -p "$HOME_S/.dforge"
  s_ctx=$(payload | HOME="$HOME_S" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""')
  check "settings: nothing injected at the defaults" "$(grep -c '^dforge settings in force' <<<"$s_ctx")" "0"
  # The line reads only config.json, so with none there is no node start for it.
  mkdir -p "$TMP/node-log"
  printf '#!/usr/bin/env bash\nprintf "%%s\\n" "$*" >> %q\nexec %q "$@"\n' "$TMP/node-log/calls" "$(command -v node)" > "$TMP/node-log/node"
  chmod +x "$TMP/node-log/node"
  payload | HOME="$HOME_S" PATH="$TMP/node-log:$PATH" bash "$SCRIPT" >/dev/null 2>&1
  check "settings: no config.json starts no node for the line" "$(grep -c 'dforge-config.mjs' "$TMP/node-log/calls")" "0"
  check "settings: every key the line reads lives in config.json" \
    "$(cd "$HERE/../../plugins/dforge" && node --input-type=module -e "const S = (await import('./config/schema.mjs')).default; console.log(Object.values(S).filter(s => s.enforcedBy === 'skill').flatMap(s => [s, ...(s.inertWhen ? [S[s.inertWhen.key]] : [])]).every(s => s.target === 'dforge' && s.env === undefined))")" "true"
  printf '{"worktree":"always","processBias":"lighter","codexReview":false}\n' > "$HOME_S/.dforge/config.json"
  s_out=$(payload | HOME="$HOME_S" bash "$SCRIPT" 2>/dev/null)
  check "settings: output stays valid JSON" "$(jq -e . >/dev/null 2>&1 <<<"$s_out" && echo yes || echo no)" "yes"
  check "settings: the changed skill keys are injected" \
    "$(jq -r '.hookSpecificOutput.additionalContext // ""' <<<"$s_out" | grep -c '^dforge settings in force (each replaces the matching question or default in the skills): worktree=always; processBias=lighter$')" "1"
  s_ctx=$(compact_payload | HOME="$HOME_S" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""')
  check "settings: the line survives compaction" "$(grep -c '^dforge settings in force' <<<"$s_ctx")" "1"
  check "settings: still under the 10,000-character hook cap" "$([ "${#s_ctx}" -lt 10000 ] && echo yes || echo no)" "yes"
  printf 'not json' > "$HOME_S/.dforge/config.json"
  s_out=$(payload | HOME="$HOME_S" bash "$SCRIPT" 2>/dev/null); status=$?
  check "settings: a broken file still exits 0" "$status" "0"
  check "settings: a broken file injects no line" \
    "$(jq -r '.hookSpecificOutput.additionalContext // ""' <<<"$s_out" | grep -c '^dforge settings in force')" "0"
  check "settings: a broken file injects its problem line" \
    "$(jq -r '.hookSpecificOutput.additionalContext // ""' <<<"$s_out" | grep -c '^dforge: .*config.json is not a JSON object')" "1"
  check "settings: a broken file keeps the entry point" \
    "$(jq -r '.hookSpecificOutput.additionalContext // ""' <<<"$s_out" | grep -c 'dforge:using-dforge')" "1"
fi

# --- hooks.json wiring ---
check "hooks.json is valid JSON" \
  "$(jq -e . "$HOOKS" >/dev/null 2>&1 && echo yes || echo no)" "yes"
check "hooks.json registers SessionStart with the full matcher" \
  "$(jq -r '.hooks.SessionStart[0].matcher // "MISSING"' "$HOOKS" 2>/dev/null)" "startup|resume|clear|compact|fork"
check "hooks.json is synchronous" \
  "$(jq -r '.hooks.SessionStart[0].hooks[0].async // false' "$HOOKS" 2>/dev/null)" "false"
check "hooks.json forces the bash interpreter" \
  "$(jq -r '.hooks.SessionStart[0].hooks[0].shell // "MISSING"' "$HOOKS" 2>/dev/null)" "bash"
check "hooks.json has no PreToolUse entry" \
  "$(jq -r 'if .hooks.PreToolUse then "present" else "ABSENT" end' "$HOOKS" 2>/dev/null)" "ABSENT"
check "session-start.sh parses" \
  "$(bash -n "$SCRIPT" 2>/dev/null && echo yes || echo no)" "yes"

# The entry point rides in every session's baseline and shares the hook's
# 10,000-character cap with the compaction snapshot; 5,500 bytes leaves the
# snapshot about 4,500.
check "entry point is at most 5,500 bytes" \
  "$([ "$(wc -c < "$HERE/../../plugins/dforge/skills/using-dforge/SKILL.md")" -le 5500 ] && echo yes || echo no)" "yes"

# --- no node while darkmem is applied: one warning per session (row 15, A13) ---
. "$HERE/fixtures/darkmem-stores.sh"
nonode_path() { # PATH with no node: a directory holding node is dropped, or, when it holds git or jq too, stood in for by links to its other programs
  local d f m out='' IFS=:
  for d in $PATH; do
    if [ -x "$d/node" ] || [ -x "$d/node.exe" ]; then
      [ -x "$d/git" ] || [ -x "$d/git.exe" ] || [ -x "$d/jq" ] || [ -x "$d/jq.exe" ] || continue
      m="$TMP/nonode/$(printf '%s' "$d" | tr -c 'A-Za-z0-9' '_')"
      mkdir -p "$m"
      for f in "$d"/*; do case ${f##*/} in node | node.exe) ;; *) ln -s "$f" "$m/" 2>/dev/null ;; esac; done
      d=$m
    fi
    out=${out:+$out:}$d
  done
  printf '%s\n' "$out"
}
NN_PATH=$(nonode_path)
NN_REPO="$TMP/nn-repo"; git init -q "$NN_REPO"
HOME_N="$TMP/nn-home"; mkdir -p "$HOME_N"
stores_home "$HOME_N" "$NN_REPO" proj local darkmem > /dev/null
nn_ctx() { # nn_ctx <source> — the additionalContext of one start of session s-nn
  MSYS_NO_PATHCONV=1 jq -n --arg cwd "$NN_REPO" --arg src "$1" \
    '{hook_event_name:"SessionStart",session_id:"s-nn",transcript_path:"",cwd:$cwd,source:$src}' \
    | HOME="$HOME_N" PATH="$NN_PATH" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""'
}
if PATH="$NN_PATH" command -v node >/dev/null 2>&1 || ! PATH="$NN_PATH" command -v git >/dev/null 2>&1 \
   || ! PATH="$NN_PATH" command -v jq >/dev/null 2>&1; then
  printf 'skip - no node at session start: node shares a PATH directory with git or jq here\n'
else
  check "no node: the first start warns once" "$(nn_ctx startup | grep -c 'node is required while darkmem stores are applied')" "1"
  check "no node: a later start of the same session does not repeat it" "$(nn_ctx resume | grep -c 'node is required while darkmem stores are applied')" "0"
fi

# --- no GNU timeout under either name: the coreutils notice ---
# no_timeout_path DIR — fills DIR with a wrapper for every command on PATH
# (first one wins) except timeout and gtimeout.
no_timeout_path() {
  local d f n IFS=:
  mkdir -p "$1"
  for d in $PATH; do
    [ -d "$d" ] || continue
    for f in "$d"/*; do
      n=${f##*/}
      case $n in timeout | gtimeout | timeout.exe | gtimeout.exe) continue ;; esac
      [ -f "$f" ] && [ -x "$f" ] && [ ! -e "$1/$n" ] || continue
      printf '#!%s\nexec "%s" "$@"\n' "$BASH" "$f" > "$1/$n"
    done
  done
  chmod +x "$1"/*
}
case $(uname -s) in
  MINGW* | MSYS*)
    printf 'ok   - %s (skipped: Git Bash ships GNU timeout)\n' \
      "session start names coreutils when no timeout exists" "session start is silent about coreutils with gtimeout" ;;
  *)
    NT="$TMP/no-timeout-bin"; no_timeout_path "$NT"
    HOME_T="$TMP/no-timeout-home"; mkdir -p "$HOME_T"
    tmo_ctx() { payload | HOME="$HOME_T" PATH="$1" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""'; }
    ctx=$(tmo_ctx "$NT")
    check "session start names coreutils when no timeout exists" "$(grep -c 'brew install coreutils' <<<"$ctx")" "1"
    check "session start: the coreutils notice is the contract line" \
      "$(grep -cxF 'dforge: GNU timeout is not installed: run brew install coreutils (Homebrew installs it as gtimeout); suite-run, task-step and the review runners need it.' <<<"$ctx")" "1"
    printf '#!/bin/sh\nprintf "called\\n" >> "%s"\nexec "%s" "$@"\n' "$TMP/gtimeout.log" "$(command -v timeout)" > "$NT/gtimeout"
    chmod +x "$NT/gtimeout"
    check "session start is silent about coreutils with gtimeout" \
      "$(tmo_ctx "$NT" | grep -c 'brew install coreutils')|$(tmo_ctx "$PATH" | grep -c 'brew install coreutils')" "0|0"
    ;;
esac

# --- a feature workspace: its session start reads its own roadmap ---
. "$HERE/fixtures/workspace.sh"
WR="$TMP/wsroad"
ws_repo "$WR"
mkdir -p "$WR/docs/dforge/roadmaps"
ws_roadmap() { # ws_roadmap NAME STATE
  printf '%s\n' '# Roadmap' '' '**Product:** p' '' '| M | Name | Exit criteria | Register | State | Note |' '|---|---|---|---|---|---|' \
    "| M1 | $1 | every epic resolved | docs/dforge/registers/data-gates.md | $2 | - |"
}
ws_roadmap Inherited open > "$WR/docs/dforge/roadmap.md"
ws_roadmap Media closed > "$WR/docs/dforge/roadmaps/media.md"
git -C "$WR" add -A && git -C "$WR" commit -qm roadmaps
git -C "$WR" worktree add -q ../wsroad-media -b feat/media
git -C "$WR" worktree add -q ../wsroad-data -b feat/data
WMW=$(git -C "$TMP/wsroad-media" rev-parse --show-toplevel | tr -d '\r')
WDW=$(git -C "$TMP/wsroad-data" rev-parse --show-toplevel | tr -d '\r')
ws_hand "$WMW" docs/dforge/roadmaps/media.md
ws_hand "$WDW" docs/dforge/registers/2026-11-28-data-programme.md
ws_start() { # ws_start CWD — the Roadmap: lines session-start injects there
  MSYS_NO_PATHCONV=1 jq -n --arg tp "$TR" --arg cwd "$1" \
    '{hook_event_name:"SessionStart",session_id:"s-ws",transcript_path:$tp,cwd:$cwd,source:"startup"}' \
    | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""' | grep '^Roadmap:'
}
ws_ctx() { # ws_ctx CWD — the whole context session-start injects there
  MSYS_NO_PATHCONV=1 jq -n --arg tp "$TR" --arg cwd "$1" \
    '{hook_event_name:"SessionStart",session_id:"s-ws",transcript_path:$tp,cwd:$cwd,source:"startup"}' \
    | HOME="$HOME_D" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""'
}
# A roadmap workspace need not hold the primary's roadmap.md.
rm -f "$WMW/docs/dforge/roadmap.md"
check "hooks: session-start uses the workspace roadmap — a roadmap workspace" "$(ws_start "$WMW")" \
  "Roadmap: every milestone is closed (docs/dforge/roadmaps/media.md)."
git -C "$WMW" checkout -q -- docs/dforge/roadmap.md
check "hooks: session-start uses the workspace roadmap — an epic-register workspace" "$(ws_start "$WDW")" ""
check "hooks: session-start uses the workspace roadmap — an epic-register workspace still gets its context" \
  "$([ -n "$(ws_ctx "$WDW")" ] && echo context || echo none)" "context"
check "hooks: session-start uses the workspace roadmap — the primary" "$(ws_start "$WR" | grep -c '^Roadmap: M1 Inherited')" "1"

# --- session start runs the doctor (C8) ---
if command -v node >/dev/null 2>&1; then
  . "$HERE/fixtures/cockpit-ack.sh"
  . "$HERE/fixtures/run-state.sh"
  unset DFORGE_DOCTOR CLAUDE_CONFIG_DIR CODEX_HOME
  AR="$HERE/../../plugins/dforge/scripts/auto-run"
  HOME_9="$TMP/doctor-home"; mkdir -p "$HOME_9"
  cockpit_ack_start "$HOME_9"
  DP='dforge doctor: '
  N9=0
  d_repo() { N9=$((N9 + 1)); R9="$TMP/doctor-r-$N9"; git init -q -b main "$R9"; git -C "$R9" commit -q --allow-empty -m init; rm -f "$HOME_9/.dforge/config.json"; }
  d_beat() { # d_beat <session> <age in seconds>
    local f
    f="$HOME_9/.claude/dforge/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
    mkdir -p "${f%/*}"; printf '%s\n' "$(( $(date +%s) - $2 ))" > "$f"
  }
  d_spec() { printf 'docs/dforge/specs/2026-12-04-%s-design.md' "$1"; }
  d_run() { # d_run <owner> <decisions JSON> — an active run whose owner's beat is 31 min old
    local f
    d_beat "$1" 0
    (cd "$R9" && HOME="$HOME_9" DFORGE_NO_SETTINGS=1 bash "$AR" --session "$1" start --spec "$(d_spec "$1")" --isolation worktree >/dev/null 2>&1)
    f=$(run_state_file "$R9" "$1")
    jq --argjson d "$2" '.decisions = $d' < "$f" > "$f.tmp" && mv "$f.tmp" "$f"
    d_beat "$1" 1860
  }
  d_active() { jq -r '.active | tostring' < "$(run_state_file "$R9" "$1")" | tr -d '\r'; }
  d_settings() { mkdir -p "$HOME_9/.dforge"; printf '%s\n' "$1" > "$HOME_9/.dforge/config.json"; }
  d_report() { printf '%s/.claude/dforge/sessions/doctor/%s.json' "$HOME_9" "$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"; }
  d_ctx() { # d_ctx <source> <session> [VAR=value...] — the additionalContext of one start in R9
    local src=$1 sid=$2; shift 2
    MSYS_NO_PATHCONV=1 jq -n --arg sid "$sid" --arg cwd "$R9" --arg src "$src" \
      '{hook_event_name:"SessionStart",session_id:$sid,transcript_path:"/tmp/doctor-transcript.jsonl",cwd:$cwd,source:$src}' \
      | env HOME="$HOME_9" "$@" bash "$SCRIPT" 2>/dev/null | jq -r '.hookSpecificOutput.additionalContext // ""'
  }
  stop_text() { # stop_text <owner> <count> — the doctor's stop line for <owner>'s run in R9
    printf 'fixed: stopped auto run %s — its owner session is gone; %s' "$(run_state_id "$R9" "$1")" "$2"
  }
  resume_text() { printf 'the owner can resume it: ↻ Resume run in the pane, or scripts/auto-run resume --run %s; do not resume it unasked' "$1"; }
  TWO='[{"id":"d-1","question":"Pick A or B?"},{"id":"d-2","question":"Keep the cache?"}]'

  # (a) every source but compact stops the dead run, says it and removes the retired key
  for src in startup resume clear fork; do
    d_repo; owner="t9a-$src-owner" caller="t9a-$src-caller"
    d_run "$owner" "$TWO"; d_settings '{"codexLane":false}'
    id=$(run_state_id "$R9" "$owner")
    ctx=$(d_ctx "$src" "$caller")
    check "doctor $src (a): the stop line, then the resume line" \
      "$(grep -A1 -xF "$DP$(stop_text "$owner" "2 pending decisions")" <<<"$ctx")|$(d_active "$owner")" \
      "$DP$(stop_text "$owner" "2 pending decisions")
$DP$(resume_text "$id")|false"
    check "doctor $src (a): no pending decision is said" \
      "$(grep -c "^${DP}pending decision: " <<<"$ctx")" "0"
    check "doctor $src (a): the retired key is removed" \
      "$(grep -c "^${DP}fixed: removed codexLane (retired) — backup ~/.dforge/config.json\.[0-9]*\.bak$" <<<"$ctx")|$(tr -d ' \r\n' < "$HOME_9/.dforge/config.json")" "1|{}"
    check "doctor $src (a): the report names the key" "$(jq -c '.keys' < "$(d_report "$caller")" 2>/dev/null)" '["codexLane"]'
  done
  d_repo; owner=t9a-compact-owner caller=t9a-compact-caller
  d_run "$owner" "$TWO"; d_settings '{"codexLane":false}'
  ctx=$(d_ctx compact "$caller")
  check "doctor compact (a): no doctor line, nothing changed, no report" \
    "$(grep -c "^$DP" <<<"$ctx")|$(d_active "$owner")|$(tr -d ' \r\n' < "$HOME_9/.dforge/config.json")|$([ -e "$(d_report "$caller")" ] && echo report || echo none)" \
    '0|true|{"codexLane":false}|none'

  # (b) a clean start says nothing and writes no report
  d_repo
  ctx=$(d_ctx startup t9b-caller)
  check "doctor (b): a clean start has no doctor line and no report" \
    "$(grep -c "^$DP" <<<"$ctx")|$([ -e "$(d_report t9b-caller)" ] && echo report || echo none)" "0|none"

  # (c) the doctor's exit 1 keeps its lines
  d_repo; owner=t9c-owner
  d_run "$owner" '[]'; d_settings '{"zzNew":1}'
  ctx=$(d_ctx startup t9c-caller)
  check "doctor (c): exit 1 keeps the stop line and the left line" \
    "$(grep -cxF "$DP$(stop_text "$owner" "no pending decisions")" <<<"$ctx")|$(grep -cxF "${DP}left: zzNew in ~/.dforge/config.json is not a dforge setting — run /dforge:doctor" <<<"$ctx")" "1|1"

  # (d) a doctor past its 10 s bound: what it printed stays, the timed-out line follows
  d_repo
  cat > "$TMP/slow-doctor" <<SLOW_EOF
#!/usr/bin/env bash
printf 'fixed: stopped auto run r-slow (docs/dforge/specs/x-design.md) — owner session s-slow is gone (beat 31m old)\n'
sleep 30 &
printf '%s\n' "\$!" > "$TMP/slow-doctor.pid"
wait
SLOW_EOF
  t0=$(date +%s)
  ctx=$(d_ctx startup t9d-caller DFORGE_DOCTOR="$TMP/slow-doctor")
  took=$(( $(date +%s) - t0 ))
  check "doctor (d): the stop line, its resume line and the timed-out line" \
    "$(grep "^$DP" <<<"$ctx")" \
    "${DP}fixed: stopped auto run r-slow (docs/dforge/specs/x-design.md) — owner session s-slow is gone (beat 31m old)
$DP$(resume_text r-slow)
${DP}timed out after 10 s; run /dforge:doctor"
  check "doctor (d): the start returns within 25 s" "$([ "$took" -lt 25 ] && echo yes || echo "no: ${took}s")" "yes"
  slow=$(cat "$TMP/slow-doctor.pid" 2>/dev/null)
  check "doctor (d): the doctor's own children are killed" \
    "$([ -n "$slow" ] && ! kill -0 "$slow" 2>/dev/null && echo gone || echo running)" "gone"
  [ -z "$slow" ] || kill "$slow" 2>/dev/null
  printf '#!/usr/bin/env bash\nprintf "%%s\\n" %q\n' "fixed: stopped auto run r;\$(id) (docs/dforge/specs/x-design.md) — owner session s-odd is gone (beat 31m old)" > "$TMP/odd-doctor"
  ctx=$(d_ctx startup t9d-odd-caller DFORGE_DOCTOR="$TMP/odd-doctor")
  check "doctor (d): a run id that is not plain gets no resume command" \
    "$(grep -c "^${DP}fixed: stopped auto run r;" <<<"$ctx")|$(grep -c "^${DP}the owner can resume it" <<<"$ctx")" "1|0"

  # (e) many lines: each fitted to 240 characters, 1,500 in all, the rest counted
  d_repo
  long="Q00 $(printf 'é%.0s' $(seq 1 150))"
  many() { # many <tag> — a stop line and six lines, the first over 240 characters
    local i
    printf 'fixed: stopped auto run r-%s — its owner session is gone; 6 pending decisions\n' "$1"
    printf 'pending decision: %s-0 — %s\n' "$1" "$long"
    for i in 1 2 3 4 5; do printf 'pending decision: %s-%s — Q%s %s\n' "$1" "$i" "$i" "$(printf 'x%.0s' $(seq 1 97))"; done
  }
  { many a; many b; } > "$TMP/many-lines"
  printf '#!/usr/bin/env bash\ncat %q\n' "$TMP/many-lines" > "$TMP/many-doctor"
  ctx=$(d_ctx startup t9e-caller DFORGE_DOCTOR="$TMP/many-doctor")
  lines=$(grep "^$DP" <<<"$ctx")
  check "doctor (e): every doctor line is at most 240 characters" "$(LC_ALL=C awk 'length > 240' <<<"$lines" | grep -c .)" "0"
  check "doctor (e): the doctor lines are at most 1,500 characters in all" \
    "$(n=$(LC_ALL=C wc -c <<<"$lines" | tr -d ' '); [ "$n" -le 1500 ] && echo yes || echo "no: $n")" "yes"
  check "doctor (e): the last doctor line counts the rest" \
    "$(tail -n 1 <<<"$lines" | grep -cE "^${DP}[0-9]+ more lines; run /dforge:doctor$")" "1"
  check "doctor (e): a long line is cut whole characters only" \
    "$(grep -c "^${DP}pending decision: [ab]-0 — Q00 é" <<<"$lines" | awk '{ print ($1 >= 1) }')|$(grep -c $'\xef\xbf\xbd' <<<"$ctx")" "1|0"
  check "doctor (e): the whole context stays under the hook's 10,000 characters" \
    "$([ "${#ctx}" -lt 10000 ] && echo yes || echo "no: ${#ctx}")" "yes"

  # (i) no run-file text reaches the context, whatever field holds it
  d_hand() { # d_hand <file> <owner> <jq filter> — a hand-written active run in R9 whose owner beat 31 min ago
    mkdir -p "$R9/.dforge/sdd/auto-run"
    jq -n --arg s "$2" "{active: true, session: \$s, startedAt: \"2026-01-01T00:00:00Z\", stopped: null, spec: \"docs/x.md\",
      phase: \"execute\", isolation: \"worktree\", startCheckout: null, plan: null} + ($3)" > "$R9/.dforge/sdd/auto-run/$1.json"
    d_beat "$2" 1860
  }
  MRK_RUN='{runId: "r-mrk", spec: "MRK spec", plan: "MRK plan", base: "MRK base", workspace: "MRK workspace", stopped: "MRK stopped",
    rulings: ["MRK ruling"], decisions: [{id: "MRK id", question: "MRK question", options: ["MRK option"], reason: "MRK reason"}]}'
  for src in startup resume clear fork; do
    d_repo
    d_hand r-mrk "MRK-$src-owner" "$MRK_RUN"
    ctx=$(d_ctx "$src" "t9i-$src-caller")
    check "doctor $src (i): run-file text stays out" \
      "$(grep -c MRK <<<"$ctx")|$(grep -cxF "${DP}fixed: stopped auto run r-mrk — its owner session is gone; 1 pending decision" <<<"$ctx")|$(grep -cxF "$DP$(resume_text r-mrk)" <<<"$ctx")" \
      "0|1|1"
  done

  # (j) a not-plain id gets no resume line
  d_repo
  d_hand r-np t9j-owner '{runId: "r-1 x"}'
  ctx=$(d_ctx startup t9j-caller)
  check "doctor (j): a not-plain id gets no resume line" \
    "$(grep -cxF "${DP}fixed: stopped an auto run whose id is not plain — scripts/auto-run list names it" <<<"$ctx")|$(grep -c "^${DP}the owner can resume it" <<<"$ctx")|$(grep -c -- '--run r-1' <<<"$ctx")" \
    "1|0|0"

  # (f) no jq: the doctor does not start; neither does it for a cwd that is not a directory
  printf '#!/usr/bin/env bash\n: > "%s"\n' "$TMP/doctor-called" > "$TMP/mark-doctor"
  d_repo; rm -f "$TMP/doctor-called"
  d_ctx startup t9f-caller DFORGE_DOCTOR="$TMP/mark-doctor" >/dev/null
  check "doctor (f): with jq the override doctor starts" "$([ -e "$TMP/doctor-called" ] && echo yes || echo no)" "yes"
  nojq_path() { # PATH with each directory holding jq stood in for by links to its other programs
    local d f m out='' IFS=:
    for d in $PATH; do
      if [ -x "$d/jq" ] || [ -x "$d/jq.exe" ]; then
        m="$TMP/nojq/$(printf '%s' "$d" | tr -c 'A-Za-z0-9' '_')"; mkdir -p "$m"
        for f in "$d"/*; do case ${f##*/} in jq|jq.exe) continue ;; esac; ln -s "$f" "$m/" 2>/dev/null; done
        d=$m
      fi
      out=${out:+$out:}$d
    done
    printf '%s\n' "$out"
  }
  rm -f "$TMP/doctor-called"
  d_ctx startup t9f-caller DFORGE_DOCTOR="$TMP/mark-doctor" PATH="$(nojq_path)" >/dev/null
  check "doctor (f): without jq the doctor does not start" "$([ -e "$TMP/doctor-called" ] && echo yes || echo no)" "no"
  rm -f "$TMP/doctor-called"
  payload | HOME="$HOME_9" DFORGE_DOCTOR="$TMP/mark-doctor" bash "$SCRIPT" >/dev/null 2>&1
  check "doctor (f): a cwd that is no directory starts no doctor" "$([ -e "$TMP/doctor-called" ] && echo yes || echo no)" "no"

  # (g) doctor reports a month old are pruned
  mkdir -p "$HOME_9/.claude/dforge/sessions/doctor"
  printf '{}\n' > "$HOME_9/.claude/dforge/sessions/doctor/old.json"
  printf '{}\n' > "$HOME_9/.claude/dforge/sessions/doctor/new.json"
  touch -t 200001010000 "$HOME_9/.claude/dforge/sessions/doctor/old.json"
  d_repo
  d_ctx startup t9g-caller >/dev/null
  check "doctor (g): a report 31 days old is removed, a recent one stays" \
    "$(cd "$HOME_9/.claude/dforge/sessions/doctor" && ls old.json new.json 2>/dev/null | tr '\n' ' ')" "new.json "

  # (h) the injected entry point routes to the doctor skill, which exists
  d_repo
  ctx=$(d_ctx startup t9h-caller)
  check "doctor routing (h): the injected routing table names dforge:doctor" \
    "$(grep -cxF '| Something in the workspace is broken, or the pane warns | dforge:doctor |' <<<"$ctx")" "1"
  check "doctor routing (h): skills/doctor/SKILL.md is named doctor" \
    "$(sed -n '2p' "$HERE/../../plugins/dforge/skills/doctor/SKILL.md" 2>/dev/null)" "name: doctor"
fi

# --- antigravity-session-start: the agy SessionStart hook ---
AGY_HOOK="$HERE/../../plugins/dforge/scripts/antigravity-session-start"
AGY_ROOT="$TMP/agy-root"; mkdir -p "$AGY_ROOT/skills/using-dforge"
agy_hook() { # agy_hook [VAR=value ...] — stdin from the caller; sets out, status
  out=$(env -u DFORGE_REVIEW_SEAT -u ANTIGRAVITY_CONVERSATION_ID -u ANTIGRAVITY_ROOT_CONVERSATION_ID "$@" bash "$AGY_HOOK" 2>/dev/null); status=$?
}
agy_hook PLUGIN_ROOT="$AGY_ROOT" </dev/null
check "agy hook: exits 0" "$status" "0"
check "agy hook: the message names the entry point" \
  "$(jq -r '.injectSteps[0].systemMessage.systemMessage' <<<"$out" 2>/dev/null | grep -cF "$AGY_ROOT/skills/using-dforge/SKILL.md")" "1"
check "agy hook: injectSteps is the only top-level key" "$(jq -c 'keys' <<<"$out" 2>/dev/null)" '["injectSteps"]'
AGY_QUOTE="$TMP/a\"b\\c"; mkdir -p "$AGY_QUOTE"
agy_hook PLUGIN_ROOT="$AGY_QUOTE" </dev/null
check "agy hook: a quote and a backslash in the path stay valid JSON" \
  "$(jq -r '.injectSteps[0].systemMessage.systemMessage' <<<"$out" 2>/dev/null | grep -cF "$AGY_QUOTE/skills/using-dforge/SKILL.md")" "1"
AGY_NL="$TMP/n"$'\n'"l"
if mkdir -p "$AGY_NL" 2>/dev/null; then
  agy_hook PLUGIN_ROOT="$AGY_NL" </dev/null
  check "agy hook: a newline in the path stays valid JSON" \
    "$(jq -r '.injectSteps[0].systemMessage.systemMessage' <<<"$out" 2>/dev/null | grep -c 'l/skills/using-dforge/SKILL.md')" "1"
else
  printf 'skip - agy hook: a newline in the path (the filesystem refuses the name)\n'
fi
AGY_SOH="$TMP/s"$'\001'"h"
if mkdir -p "$AGY_SOH" 2>/dev/null; then
  agy_hook PLUGIN_ROOT="$AGY_SOH" </dev/null
  check "agy hook: another control character in the path stays valid JSON" \
    "$(jq -r '.injectSteps[0].systemMessage.systemMessage' <<<"$out" 2>/dev/null | grep -cF "$AGY_SOH/skills/using-dforge/SKILL.md")" "1"
else
  printf 'skip - agy hook: a control character in the path (the filesystem refuses the name)\n'
fi
agy_hook PLUGIN_ROOT="$AGY_ROOT" DFORGE_REVIEW_SEAT=1 </dev/null
check "agy hook: a review seat gets {}" "$status|$out" "0|{}"
agy_hook </dev/null
check "agy hook: no PLUGIN_ROOT gets {}" "$status|$out" "0|{}"
agy_hook PLUGIN_ROOT="$TMP/no-such-dir" </dev/null
check "agy hook: a missing plugin root gets {}" "$status|$out" "0|{}"
agy_hook PLUGIN_ROOT="$AGY_ROOT" ANTIGRAVITY_CONVERSATION_ID=child ANTIGRAVITY_ROOT_CONVERSATION_ID=root </dev/null
check "agy hook: a subagent conversation by environment gets {}" "$status|$out" "0|{}"
agy_hook PLUGIN_ROOT="$AGY_ROOT" ANTIGRAVITY_CONVERSATION_ID=same ANTIGRAVITY_ROOT_CONVERSATION_ID=same </dev/null
check "agy hook: equal root and conversation ids inject" \
  "$(jq -r '.injectSteps[0].systemMessage.systemMessage' <<<"$out" 2>/dev/null | grep -cF "$AGY_ROOT/skills/using-dforge/SKILL.md")" "1"
agy_hook PLUGIN_ROOT="$AGY_ROOT" <<<'{"conversationId":"child","rootConversationId":"root"}'
check "agy hook: a subagent conversation by payload gets {}" "$status|$out" "0|{}"
agy_hook PLUGIN_ROOT="$AGY_ROOT" <<<'{"conversationId":"top","rootConversationId":"top","modelName":"m"}'
check "agy hook: a root payload injects" \
  "$(jq -r '.injectSteps[0].systemMessage.systemMessage' <<<"$out" 2>/dev/null | grep -cF "$AGY_ROOT/skills/using-dforge/SKILL.md")" "1"

# run-agy-review.sh marks its agy child as a review seat, so the hook stands down.
AGY_STUB="$TMP/agy-stub"; mkdir -p "$AGY_STUB" "$TMP/agy-home" "$TMP/agy-work"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "${DFORGE_REVIEW_SEAT:-unset}" > "%s/seen-seat"\nexit 1\n' "$TMP" > "$AGY_STUB/agy"; chmod +x "$AGY_STUB/agy"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "agy-gate usable=true reason=ok review=false resets_at=- claude=off claude_resets_at=- source=cache"\n' > "$TMP/agy-gate"; chmod +x "$TMP/agy-gate"
cp "$HERE/../../plugins/dforge/reference/agy-policy.json" "$TMP/agy-policy.json"
printf '# r\n' > "$TMP/agy-prompt.md"
git -C "$TMP/agy-work" init -q && git -C "$TMP/agy-work" -c user.name=t -c user.email=t@t commit -q --allow-empty -m base
(cd "$TMP/agy-work" && env -u DFORGE_REVIEW_SEAT HOME="$TMP/agy-home" DR_AGY_SESSION_DIR="$TMP/agy-sessions" CLAUDE_CODE_SESSION_ID=s1 \
  DR_AGY_POLICY="$TMP/agy-policy.json" PATH="$AGY_STUB:$PATH" AGY_REVIEW_GRACE=5 AGY_REVIEW_GATE="$TMP/agy-gate" \
  timeout 120 bash "$HERE/../../plugins/dforge/scripts/run-agy-review.sh" --kind task --cwd "$TMP/agy-work" --out "$TMP/agy-out.json" \
  --prompt "$TMP/agy-prompt.md" >/dev/null 2>&1)
check "run-agy-review.sh passes DFORGE_REVIEW_SEAT=1 to agy" "$(cat "$TMP/seen-seat" 2>/dev/null)" "1"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
