# run_hook <name>: runs the command of the registration in
# $HOOK_RUN_ROOT/hooks/hooks.json (default: the dagents plugin) whose command
# ends in " hook <name>", as Claude Code runs it, passing stdin, stdout,
# stderr and the exit status through.
_HOOK_RUN_DEFAULT_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../plugins/dagents" && { pwd -W 2>/dev/null || pwd; })

run_hook() {
  local root=${HOOK_RUN_ROOT:-$_HOOK_RUN_DEFAULT_ROOT} cmd
  # A native jq.exe cannot open a POSIX path, so the file goes in on stdin.
  cmd=$(jq -r --arg end " hook $1" '[.hooks[][].hooks[].command | select(endswith($end))][0] // empty' < "$root/hooks/hooks.json" | tr -d '\r')
  if [ -z "$cmd" ]; then
    printf 'run_hook: no registration for %s\n' "$1" >&2
    return 2
  fi
  CLAUDE_PLUGIN_ROOT=$root bash -c "$cmd"
}
