#!/usr/bin/env bash
# PostToolUse hook (Edit, Write): when the edited file is a UI file
# (scripts/ui-proof paths), return scripts/ui-lint's findings as additional
# context, and on the first UI edit of a session that has not loaded
# dforge:ui-ux, name the skill once; in fast mode (lib/fast-mode.sh) it does
# neither. It never blocks: it prints nothing or one
# hookSpecificOutput object, and always exits 0.
set -uo pipefail

# Builtins until the edit is known to be a UI file: most edits are not, and
# each process costs tens of milliseconds under Git Bash.
SCRIPT_DIR=.
case ${BASH_SOURCE[0]} in */* | *\\*) SCRIPT_DIR=${BASH_SOURCE[0]%[/\\]*} ;; esac
case $SCRIPT_DIR in /* | [A-Za-z]:[/\\]*) ;; *) SCRIPT_DIR=$PWD/$SCRIPT_DIR ;; esac
command -v jq >/dev/null 2>&1 || exit 0
IFS= read -r -d '' stdin_json 2>/dev/null || :
# One jq call; \037 separates the fields, so an empty one keeps its place.
fields=$(jq -j '[(.tool_input.file_path? // ""), (.session_id? // ""), (.transcript_path? // ""), (.cwd? // "")]
  | map(tostring) | join("\u001f")' <<<"$stdin_json" 2>/dev/null) || exit 0
file="" session_id="" transcript_path="" cwd="" root="" prefix=""
IFS=$'\037' read -r -d '' file session_id transcript_path cwd <<<"$fields"
# The here-string adds \n; a jq that ends lines with CR adds \r before it.
cwd=${cwd%$'\n'} cwd=${cwd%$'\r'}
. "$SCRIPT_DIR/lib/stand-down.sh"
! stand_down_active "$session_id" || exit 0
[ -n "$file" ] || exit 0
file=${file//\\//}
case $file in /*|[A-Za-z]:/*) ;; *) file="${cwd:-$PWD}/$file" ;; esac
[ -f "$file" ] || exit 0
dir=${file%/*}
case $dir in '' | [A-Za-z]:) dir=$dir/ ;; esac
# Not ${file#"$root"/}: git prints its top level resolved (C:/ on Windows,
# symlinks followed), so it need not spell the start of $file.
top=$(git -C "$dir" rev-parse --show-toplevel --show-prefix 2>/dev/null)
{ IFS= read -r root && IFS= read -r prefix; } <<<"$top"
root=${root%$'\r'} prefix=${prefix%$'\r'}
[ -n "$root" ] || exit 0
. "$SCRIPT_DIR/lib/ui-ux.sh"
rel="$prefix${file##*/}"
# Resolved once, in a subshell, so a malformed config costs only the shortcut:
# without a profile the globs are the defaults, which uiux_globs would print.
dforge_stores_share "$root"
if [ -n "${DFORGE_STORES_SHARED:-}" ] && [ ! -f "$_DFORGE_DOCS_ROOT/ui-ux/profile.md" ]; then
  globs=${UIUX_DEFAULT_GLOBS// /$'\n'}
else
  globs=$(uiux_globs "$root")
fi
uiux_is_ui "$rel" "$globs" || exit 0
. "$SCRIPT_DIR/lib/fast-mode.sh"
fast_mode_on "$transcript_path" && exit 0

lint=$(cd "$root" && bash "$SCRIPT_DIR/ui-lint" "$rel" 2>/dev/null)
lint_status=$?
remind=""
if [ -n "$session_id" ]; then
  marker="${HOME:-}/.claude/dforge/sessions/turns/$(printf '%s' "$session_id" | tr -c 'A-Za-z0-9' '-').ui-ux"
  # The marker is written once the reminder is printed, so a hook that dies
  # first leaves the reminder for the next edit.
  mark() { { mkdir -p "$(dirname "$marker")" && : > "$marker"; } 2>/dev/null; }
  if [ ! -f "$marker" ]; then
    if uiux_ran_skill "$transcript_path"; then mark
    else
      remind="This edit changes a UI file (${rel}). Load dforge:ui-ux with the Skill tool: it owns UI/UX work, and the work is not done until it is proven in the running UI."
    fi
  fi
fi

text=""
if [ -n "$lint" ]; then
  text="dforge ui-lint, $(grep -c . <<<"$lint") finding(s) in ${rel}:
$(sed 's/^/- /' <<<"$lint")"
fi
if [ "$lint_status" -eq 2 ]; then text="dforge ui-lint could not run on ${rel}; its findings are unknown, so lint it by hand."; fi
if [ -n "$remind" ]; then text="${text:+$text

}$remind"; fi
[ -n "$text" ] || exit 0
jq -n --arg t "$text" '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: $t}}' || exit 0
[ -z "$remind" ] || mark
exit 0
