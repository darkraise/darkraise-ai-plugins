#!/usr/bin/env bash
# scripts/workspace and scripts/lib/workspace.sh: a feature workspace, the
# programme it serves and the lanes cut from it.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LIB="$HERE/../../plugins/dagents/scripts/lib/workspace.sh"
# shellcheck source=fixtures/workspace.sh
. "$HERE/fixtures/workspace.sh"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
has() { # has <name> <haystack> <needle>
  if grep -qF -- "$3" <<<"$2"; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       missing: [%s]\n       in: [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
lacks() { # lacks <name> <haystack> <needle>
  if ! grep -qF -- "$3" <<<"$2"; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       unexpected: [%s]\n       in: [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
windows() { case $(uname -s) in MINGW*|MSYS*|CYGWIN*) return 0 ;; esac; return 1; }
skip_tmux() { printf 'skip - %s (no tmux on Windows)\n' "$1"; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export GIT_CONFIG_NOSYSTEM=1 TZ=UTC
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
# shellcheck source=../../plugins/dagents/scripts/lib/workspace.sh
. "$LIB"

# --- ws_slug ---
check "ws_slug: strips .md and the date prefix" \
  "$(ws_slug docs/dagents/registers/2026-11-28-data-programme.md) $(ws_slug plans/aot-matrix.md)" \
  "data-programme aot-matrix"

# --- ws_launch ---
prompt="Start in \`$TMP/l\`; it's P"
name="ws_launch: tmux argv carries name, folder, config dir and the quoted prompt"
if windows; then skip_tmux "$name"; else
  stub_tmux "$TMP/t"
  out=$(PATH="$TMP/t/bin:$PATH" CLAUDE_CONFIG_DIR=/x/cfg ws_launch lane-a "$TMP/l" "claude --model opus --effort high" "$prompt"); rc=$?
  want=$(printf '%s\n' new-session -d -s lane-a -c "$TMP/l" -e CLAUDE_CONFIG_DIR=/x/cfg \
    "claude --model opus --effort high $(printf %q "$prompt")")
  check "$name" "$rc:$out:$(cat "$TMP/t/tmux.argv")" "0:attach: tmux attach -t lane-a:$want"
fi

name="ws_launch: no -e pair without CLAUDE_CONFIG_DIR"
if windows; then skip_tmux "$name"; else
  stub_tmux "$TMP/t2"
  out=$(unset CLAUDE_CONFIG_DIR; PATH="$TMP/t2/bin:$PATH" ws_launch lane-a "$TMP/l" "claude" "$prompt"); rc=$?
  argv=$(cat "$TMP/t2/tmux.argv")
  check "$name" "$rc:$(grep -c -x -- -e <<<"$argv"):$(sed -n 6p <<<"$argv")" "0:0:$TMP/l"
fi

name="ws_launch: no tmux returns 5 and starts nothing"
if windows; then skip_tmux "$name"; else
  stub_tmux "$TMP/t3"
  mkdir -p "$TMP/nobin"
  out=$(PATH="$TMP/nobin" ws_launch lane-a "$TMP/l" "claude" "$prompt"); rc=$?
  check "$name" "$rc:$out:$([ -e "$TMP/t3/tmux.argv" ] && echo argv || echo none)" "5::none"
fi


# --- ws_default_branch ---
git init -q -b main "$TMP/db1" && git -C "$TMP/db1" commit -q --allow-empty -m init
git -C "$TMP/db1" update-ref refs/remotes/origin/trunk HEAD
git -C "$TMP/db1" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/trunk
check "default branch: origin/HEAD names it" "$(cd "$TMP/db1" && ws_default_branch)" "trunk"
git init -q -b main "$TMP/db2" && git -C "$TMP/db2" commit -q --allow-empty -m init
check "default branch: only main" "$(cd "$TMP/db2" && ws_default_branch)" "main"
git -C "$TMP/db2" branch master
out=$(cd "$TMP/db2" && ws_default_branch); rc=$?
check "default branch: main and master with no origin" "$rc:$out" "1:"

# --- ws_log ---
top() { git -C "$1" rev-parse --show-toplevel | tr -d '\r'; }
ws_repo "$TMP/lg"
git -C "$TMP/lg" worktree add -q ../lg-data-programme -b feat/data-programme
ws_hand "$TMP/lg-data-programme" docs/dagents/registers/2026-11-28-data-programme.md
WT=$(ws_native "$(top "$TMP/lg-data-programme")")
ws_log "$WT" "sync" ok
ws_log "$WT" "sync" ok
log=$(cat "$WT/.dagents/workspace.log")
check "log: ws_log appends one tab-separated line" \
  "$(wc -l <<<"$log" | tr -d ' '):$(awk -F'\t' 'NF != 4 || $4 != "ok"' <<<"$log" | wc -l | tr -d ' ')" "2:0"
printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
