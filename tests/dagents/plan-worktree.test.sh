#!/usr/bin/env bash
# plan-worktree keeps a record in each worktree dagents made or borrowed for a
# plan, so finishing knows which worktree it may remove after the merge.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="$HERE/../../plugins/dagents/scripts/plan-worktree"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export GIT_CONFIG_NOSYSTEM=1 TZ=UTC
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
pw() { bash "$SCRIPT" "$@"; }
top() { git -C "$1" rev-parse --show-toplevel | tr -d '\r'; }

P="$TMP/primary"
git init -q -b main "$P"
git -C "$P" commit -q --allow-empty -m init
git init -q -b main "$TMP/subsrc"
git -C "$TMP/subsrc" commit -q --allow-empty -m sub
git -C "$P" worktree add -q ../wt-sib -b feat
git -C "$P" worktree add -q .claude/worktrees/n1 -b n1
git -C "$P" -c protocol.file.allow=always submodule add -q "$TMP/subsrc" sub >/dev/null 2>&1
git -C "$P" commit -q -m 'add sub'
ptop=$(top "$P")
sib=$(top "$TMP/wt-sib")

# --- check ---
(cd "$P" && pw check >/dev/null 2>&1); check "check: the primary is not a linked worktree" "$?" "0"
(cd "$P/sub" && pw check >/dev/null 2>&1); check "check: a submodule is not a linked worktree" "$?" "0"
out=$(cd "$TMP/wt-sib" && pw check 2>&1); rc=$?
check "check: a linked worktree exits 4" "$rc" "4"
check "check: names the linked worktree and its branch" "$out" "linked worktree $sib on feat"

# --- mark ---
out=$(cd "$TMP/wt-sib" && PLAN_WORKTREE_NOW=1760000000 pw mark --plan "$P/docs/plans/2026-11-29-x.md"); rc=$?
check "mark: exits 0 in a linked worktree" "$rc" "0"
check "mark: says what it recorded" "$out" "marked $sib made for 2026-11-29-x"
rec=$(cd "$TMP/wt-sib" && pw owned)
check "mark: the record's fields" \
  "$(jq -r '[.kind, .madeFor, .branch, (.returnTo | tostring), (.at | tostring)] | join(" ")' <<<"$rec")" \
  "made 2026-11-29-x feat null 1760000000"
check "mark: the record names the primary" "$(jq -r .primary <<<"$rec")" "$ptop"
check "mark: the record is git-ignored" "$(git -C "$TMP/wt-sib" status --porcelain --untracked-files=all | grep -c '\.dagents')" "0"
(cd "$TMP/wt-sib" && pw mark >/dev/null 2>&1); check "mark: a second mark exits 4" "$?" "4"
(cd "$P" && pw mark --plan x.md >/dev/null 2>&1); rc=$?
check "mark: the primary exits 4 and writes nothing" "$rc:$([ -e "$P/.dagents" ] && echo written || echo none)" "4:none"
out=$(cd "$P/.claude/worktrees/n1" && pw owned 2>/dev/null); rc=$?
check "mark: owned with no record exits 3 and prints nothing" "$rc:$out" "3:"
check "mark: no plan is made for -" "$(cd "$P/.claude/worktrees/n1" && pw mark)" "marked $(top "$P/.claude/worktrees/n1") made for -"

# --- cut ---
git -C "$P" worktree add -q --detach ../wt-det main
git -C "$P" branch base2 main
git -C "$P" worktree add -q ../wt-base base2
git -C "$P" worktree add -q ../wt-c -b c1
base=$(top "$TMP/wt-base")
out=$(cd "$TMP/wt-det" && pw check 2>&1)
check "check: a detached worktree names its commit" "$out" "linked worktree $(top "$TMP/wt-det") on detached $(git -C "$P" rev-parse --short=7 main)"
out=$(cd "$TMP/wt-base" && pw cut auto/x --plan p); rc=$?
check "cut: exits 0 in a linked worktree" "$rc" "0"
check "cut: says where it returns" "$out" "cut auto/x in $base; returns to base2"
check "cut: HEAD is on the new branch" "$(git -C "$TMP/wt-base" branch --show-current)" "auto/x"
check "cut: a borrowed record" \
  "$(cd "$TMP/wt-base" && pw owned | jq -r '[.kind, .returnTo, .madeFor, .branch] | join(" ")')" "borrowed base2 p auto/x"
(cd "$TMP/wt-det" && pw cut auto/d >/dev/null)
check "cut: a detached worktree returns to its commit" \
  "$(cd "$TMP/wt-det" && pw owned | jq -r '[.returnTo, (.madeFor | tostring)] | join(" ")')" "$(git -C "$P" rev-parse main) null"
(cd "$TMP/wt-base" && pw cut auto/y >/dev/null 2>&1); check "cut: a recorded worktree exits 4" "$?" "4"
(cd "$P" && pw cut auto/z >/dev/null 2>&1); check "cut: the primary exits 4" "$?" "4"
(cd "$TMP/wt-c" && pw cut main >/dev/null 2>&1); rc=$?
(cd "$TMP/wt-c" && pw owned >/dev/null 2>&1); owned_rc=$?
check "cut: a failed switch exits 1, stays put and records nothing" \
  "$rc:$(git -C "$TMP/wt-c" branch --show-current):$owned_rc" "1:c1:3"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
