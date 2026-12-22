# Terminal UI

**Status:** verified 2026-10-24 on Linux with tmux 3.5a: launch, send-keys, capture at 80 and 120 columns, kill; on Windows, the Python way, last on 2026-12-22.

- **Launch:** `tmux new-session -d -s uiux -x 80 -y 24 '<command>'`. Windows
  has no tmux: there a Python program does all of it, `pywinpty` for the
  terminal and `pyte` for its screen as text.
- **Drive:** `tmux send-keys -t uiux <keys>` (`Tab`, `Enter`, `Escape`,
  `Up`, `Down`, literal text with `-l`).
- **Capture:** `tmux capture-pane -t uiux -p -e > <file>.ansi` at 80 columns,
  then `tmux resize-window -t uiux -x 120 -y 40` and capture again. A
  captured pane is the evidence for a terminal row (cite the `.ansi` file).
- **Themes:** run once with `NO_COLOR=1` and once with colour; check that no
  state is shown by colour alone.
- **Clean up:** `tmux kill-session -t uiux`.
