# Sourced. A feature workspace: one linked worktree a programme (a roadmap or
# an epic register) owns for its whole life, and the lanes cut from it.
# Defines functions only.

# ws_slug NAME — the basename without .md and without a leading YYYY-MM-DD-.
ws_slug() {
  local name
  name=$(basename "$1" .md)
  if [[ $name =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}-(.+)$ ]]; then name=${BASH_REMATCH[1]}; fi
  printf '%s\n' "$name"
}

# ws_launch NAME DIR LAUNCH PROMPT — start LAUNCH with PROMPT in a detached
# tmux session NAME in DIR, and print how to attach. The owner's tmux server
# keeps its own environment, so CLAUDE_CONFIG_DIR is passed explicitly. With
# no tmux on PATH nothing starts and the status is 5.
ws_launch() {
  local name=$1 dir=$2 launch=$3 prompt=$4 env=() status
  command -v tmux >/dev/null 2>&1 || return 5
  if [ -n "${CLAUDE_CONFIG_DIR+set}" ]; then env=(-e "CLAUDE_CONFIG_DIR=$CLAUDE_CONFIG_DIR"); fi
  tmux new-session -d -s "$name" -c "$dir" "${env[@]+"${env[@]}"}" "$launch $(printf %q "$prompt")"
  status=$?
  [ "$status" -ne 0 ] || printf 'attach: tmux attach -t %s\n' "$name"
  return "$status"
}
