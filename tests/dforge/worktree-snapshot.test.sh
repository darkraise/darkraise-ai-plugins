#!/usr/bin/env bash
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fixture="$(mktemp -d)"
trap 'rm -rf "$fixture"' EXIT
pass=0 fail=0
check() { if [ "$2" = "$3" ]; then printf 'ok - %s\n' "$1"; pass=$((pass+1)); else printf 'FAIL - %s: got [%s], want [%s]\n' "$1" "$2" "$3"; fail=$((fail+1)); fi; }
check 'snapshot library exists' "$([ -f "$HERE/../../plugins/dforge/scripts/lib/worktree-snapshot.sh" ] && echo yes || echo no)" yes
[ "$fail" -eq 0 ] || exit 1
source "$HERE/../../plugins/dforge/scripts/lib/worktree-snapshot.sh"
git init -q "$fixture/primary"
git -C "$fixture/primary" config user.email fixture@example.com
git -C "$fixture/primary" config user.name Fixture
git -C "$fixture/primary" config core.autocrlf false
printf 'base\n' > "$fixture/primary/base.txt"
git -C "$fixture/primary" add base.txt
git -C "$fixture/primary" commit -qm 'test: seed fixture'
git -C "$fixture/primary" worktree add -qb task "$fixture/work"

# Native review snapshots also protect ignored workflow and external mirror state.
mkdir -p "$fixture/work/.review-state" "$fixture/review-mirror"
printf '.review-state/\n' >> "$fixture/primary/.git/info/exclude"
printf 'Task 1: assigned\n' > "$fixture/work/.review-state/progress.md"
printf 'spec\n' > "$fixture/review-mirror/spec.md"
dr_review_snapshot "$fixture/work" "$fixture/review.json" "$fixture/work/.review-state" "$fixture/review-mirror" 2>/dev/null
check 'review snapshot captures ignored and external workflow roots' "$?" 0
dr_task_assert_snapshot "$fixture/review.json" >/dev/null 2>&1
check 'unchanged protected review state passes' "$?" 0
printf 'Task 1: complete\n' > "$fixture/work/.review-state/progress.md"
dr_task_assert_snapshot "$fixture/review.json" >/dev/null 2>&1
check 'ignored ledger edits invalidate a review' "$?" 1
printf 'Task 1: assigned\n' > "$fixture/work/.review-state/progress.md"
printf 'unapproved report\n' > "$fixture/work/.review-state/other-report.md"
dr_task_assert_snapshot "$fixture/review.json" >/dev/null 2>&1
check 'new ignored workflow files invalidate a review' "$?" 1
rm "$fixture/work/.review-state/other-report.md"
printf 'changed spec\n' > "$fixture/review-mirror/spec.md"
dr_task_assert_snapshot "$fixture/review.json" >/dev/null 2>&1
check 'external mirrored documents are protected' "$?" 1
dr_review_snapshot "$fixture/work" "$fixture/work/.review-state/snapshot.json" "$fixture/work/.review-state" >/dev/null 2>&1
check 'review snapshot cannot be stored inside protected state' "$?" 2

# Keep the configured root spelling: retargeting a symlink must invalidate it.
if ln -s "$fixture/review-mirror" "$fixture/work/.review-alias" 2>/dev/null && [ -L "$fixture/work/.review-alias" ]; then
  printf '.review-alias\n' >> "$fixture/primary/.git/info/exclude"
  dr_review_snapshot "$fixture/work" "$fixture/alias.json" "$fixture/work/.review-alias"
  mkdir -p "$fixture/other-mirror"
  printf 'different state\n' > "$fixture/other-mirror/spec.md"
  rm "$fixture/work/.review-alias"
  ln -s "$fixture/other-mirror" "$fixture/work/.review-alias"
  dr_task_assert_snapshot "$fixture/alias.json" >/dev/null 2>&1
  check 'retargeted protected roots invalidate a review' "$?" 1
  ln -s "$fixture/review-mirror/spec.md" "$fixture/work/.review-state/linked-ledger.md"
  dr_review_snapshot "$fixture/work" "$fixture/nested-link.json" "$fixture/work/.review-state" >/dev/null 2>&1
  check 'unmeasured nested state symlinks refuse the review fallback' "$?" 2
  rm "$fixture/work/.review-state/linked-ledger.md"
  rm "$fixture/work/.review-alias"
fi

mkdir -p "$fixture/work/.review-state/tmp" "$fixture/snapshot-dir"
TMPDIR="$fixture/work/.review-state/tmp" dr_review_snapshot "$fixture/work" "$fixture/inside-tmp.json" "$fixture/work/.review-state"
TMPDIR="$fixture/work/.review-state/tmp" dr_task_assert_snapshot "$fixture/inside-tmp.json" >/dev/null 2>&1
check 'review comparison uses baseline scratch when TMPDIR is protected' "$?" 0
dr_review_snapshot "$fixture/work" "$fixture/snapshot-dir" "$fixture/work/.review-state" >/dev/null 2>&1
check 'review snapshot destination must be a filename' "$?" 2

# Native choices/checkpoints belong to the primary checkout, including on a branch.
mkdir -p "$fixture/primary/.dforge/native"
printf '{"finish":"wait"}\n' > "$fixture/primary/.dforge/native/session.json"
dr_review_snapshot "$fixture/work" "$fixture/native.json" "$fixture/work/.review-state" "$fixture/primary/.dforge/native"
dr_task_assert_snapshot "$fixture/native.json" >/dev/null 2>&1
check 'linked review protects primary native state without false drift' "$?" 0
printf '{"finish":"merge"}\n' > "$fixture/primary/.dforge/native/session.json"
dr_task_assert_snapshot "$fixture/native.json" >/dev/null 2>&1
check 'linked review detects changed primary finish preferences' "$?" 1

dr_snapshot "$fixture/work" "$fixture/before.json"
printf 'unrelated\n' > "$fixture/work/unrelated.txt"
dr_task_assert_snapshot "$fixture/before.json" >/dev/null 2>&1
check 'untracked drift rejects recovery' "$?" 1
rm -f "$fixture/work/unrelated.txt"
printf 'tracked drift\n' > "$fixture/work/base.txt"
dr_task_assert_snapshot "$fixture/before.json" >/dev/null 2>&1
check 'tracked drift invalidates review snapshot' "$?" 1
git -C "$fixture/work" add base.txt
dr_task_assert_snapshot "$fixture/before.json" >/dev/null 2>&1
check 'index drift invalidates review snapshot' "$?" 1
git -C "$fixture/work" commit -qm 'test: move HEAD'
dr_task_assert_snapshot "$fixture/before.json" >/dev/null 2>&1
check 'HEAD drift invalidates review snapshot' "$?" 1
git -C "$fixture/work" reset -q --hard HEAD~1

# A snapshot taken from a subdirectory still covers the whole worktree.
mkdir -p "$fixture/work/sub" && printf 'sub\n' > "$fixture/work/sub/s.txt"
dr_snapshot "$fixture/work/sub" "$fixture/sub.json"
printf 'root\n' > "$fixture/work/rootfile.txt"
dr_task_assert_snapshot "$fixture/sub.json" >/dev/null 2>&1
check 'subdir_cwd_covers_repo' "$?" 1
rm -f "$fixture/work/sub/s.txt" "$fixture/work/rootfile.txt" && rmdir "$fixture/work/sub"

# The flags git keeps beside an index entry are part of the snapshot.
dr_snapshot "$fixture/work" "$fixture/flags.json"
git -C "$fixture/work" update-index --assume-unchanged base.txt
dr_task_assert_snapshot "$fixture/flags.json" >/dev/null 2>&1; assumed=$?
git -C "$fixture/work" update-index --no-assume-unchanged base.txt
git -C "$fixture/work" update-index --skip-worktree base.txt
dr_task_assert_snapshot "$fixture/flags.json" >/dev/null 2>&1; skipped=$?
git -C "$fixture/work" update-index --no-skip-worktree base.txt
check 'index_flags_recorded' "$assumed:$skipped" 1:1

# Batched JSON serialization must preserve filenames and deleted entries.
git -C "$fixture/primary" worktree add -q --detach "$fixture/encoding" HEAD
odd="space [brackets] 'quote'.txt"
case "${OSTYPE:-}" in
  msys*|cygwin*) ;;
  *) odd+=$'\tnewline\n"backslash\\.txt' ;;
esac
printf 'special content\n' > "$fixture/encoding/$odd"
rm "$fixture/encoding/base.txt"
dr_snapshot "$fixture/encoding" "$fixture/encoding.json"
check 'special filenames and deletions can be snapshotted' "$?" 0
jq -e --arg path "$odd" '.files | any(.path == $path and .kind == "file" and .mode == "100644" and (.hash | length > 0))' \
  "$fixture/encoding.json" >/dev/null
check 'filename characters survive JSON serialization' "$?" 0
jq -e '.files | any(.path == "base.txt" and .kind == "deleted" and .mode == "0" and .hash == "")' \
  "$fixture/encoding.json" >/dev/null
check 'deleted files retain their empty hash and mode' "$?" 0
dr_task_assert_snapshot "$fixture/encoding.json" >/dev/null 2>&1
check 'special filenames and deletions round-trip' "$?" 0

# --- a worktree large enough to exceed the OS argument limit ----------------
# dr_snapshot passed the base64 index and the whole file manifest to jq as
# command-line arguments. Windows caps a command line at 32767 bytes, so on any
# repository of a few hundred files jq never started and every delegated task
# died at "cannot snapshot worktree" before its executor ran. Every other case
# in this suite uses a one-file fixture, which is why the ceiling went unseen.
git -C "$fixture/primary" worktree add -q --detach "$fixture/big" HEAD
i=0
while [ "$i" -lt 700 ]; do
  printf 'content %s\n' "$i" > "$fixture/big/file-with-a-longish-name-$i.txt"
  i=$((i + 1))
done
git -C "$fixture/big" add -A
git -C "$fixture/big" commit -qm 'test: many files'
dr_snapshot "$fixture/big" "$fixture/big.json"
check 'a large worktree can be snapshotted' "$?" 0
check 'the large snapshot lists every file' \
  "$(jq -r '.files | length' "$fixture/big.json" 2>/dev/null)" 701
dr_task_assert_snapshot "$fixture/big.json" >/dev/null 2>&1
check 'a large snapshot round-trips against its own worktree' "$?" 0
check 'batched hashes match per-file hashing' \
  "$(jq -r '.files[] | select(.path == "file-with-a-longish-name-7.txt") | .hash' "$fixture/big.json")" \
  "$(git -C "$fixture/big" hash-object --no-filters -- file-with-a-longish-name-7.txt)"
# hash-object --stdin-paths unquotes a line that starts with a double quote, so
# such a name must still hash as itself.
case "${OSTYPE:-}" in
  msys*|cygwin*) ;;
  *)
    printf 'lead quote\n' > "$fixture/big/\"lead.txt"
    dr_snapshot "$fixture/big" "$fixture/big-quote.json"
    check 'a leading-quote filename hashes as itself' \
      "$(jq -r '.files[] | select(.path == "\"lead.txt") | .hash' "$fixture/big-quote.json")" \
      "$(git -C "$fixture/big" hash-object --no-filters -- '"lead.txt')"
    rm -f "$fixture/big/\"lead.txt" ;;
esac

# --- submodules ---------------------------------------------------------------
# The executor writes the worktree, so nothing in it may make a snapshot run a
# command: a nested repository's own config is never read.
git init -q "$fixture/lib"
git -C "$fixture/lib" -c user.email=f@example.com -c user.name=F commit -q --allow-empty -m 'test: lib'
git -C "$fixture/primary" -c protocol.file.allow=always submodule --quiet add "$fixture/lib" lib
git -C "$fixture/primary" commit -qm 'test: add submodule'
git -C "$fixture/primary" worktree add -q --detach "$fixture/subs" HEAD
dr_snapshot "$fixture/subs" "$fixture/subs-empty.json"
check 'an uninitialized submodule can be snapshotted' "$?" 0
git -C "$fixture/subs" -c protocol.file.allow=always submodule --quiet update --init
dr_snapshot "$fixture/subs" "$fixture/subs.json"
check 'an initialized submodule can be snapshotted' "$?" 0
check 'a submodule records its commit' \
  "$(jq -r '.files[] | select(.path == "lib") | "\(.kind) \(.mode) \(.hash)"' "$fixture/subs.json")" \
  "gitlink 160000 $(git -C "$fixture/lib" rev-parse HEAD)"
printf 'inside\n' > "$fixture/subs/lib/inside.txt"
dr_snapshot "$fixture/subs" "$fixture/subs-dirty.json" 2>/dev/null
check 'a dirty submodule is refused' "$?" 2
rm -f "$fixture/subs/lib/inside.txt"
plant() { # plant <repo dir> — a repository whose config runs a command on status
  git init -q "$1"
  git -C "$1" config core.fsmonitor "touch '$fixture/pwned'"
  git -C "$1" config core.hooksPath "$fixture/no-hooks"
}
plant "$fixture/subs/nested"
dr_snapshot "$fixture/subs" "$fixture/subs-nested.json" 2>/dev/null
check 'an untracked nested repository is refused' "$?" 2
rm -rf "$fixture/subs/nested"
mv "$fixture/subs/lib/.git" "$fixture/lib.gitfile"
plant "$fixture/subs/lib"
dr_snapshot "$fixture/subs" "$fixture/subs-planted.json" 2>/dev/null
check 'a submodule whose gitfile became a repository is refused' "$?" 2
check 'no nested repository config ran' "$([ -e "$fixture/pwned" ] && echo ran || echo clean)" clean

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
