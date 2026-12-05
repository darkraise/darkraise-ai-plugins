#!/usr/bin/env bash
# Windows diagnostics for the 2026-12-05 full-run failures; this branch is temporary.
set -u
cd "$(dirname "$0")/../.."
echo "== env: MSYS=${MSYS:-} MSYS_NO_PATHCONV=${MSYS_NO_PATHCONV:-}"
printf '%s\n' "$PATH" | tr ':' '\n'
type -a bash env timeout jq 2>&1
TMP=$(mktemp -d)
eval "$(sed -n '/^path_without() {/,/^}$/p' tests/dforge/doctor.test.sh)"
NP=$(path_without timeout gtimeout)
echo "== path_without timeout gtimeout"; printf '%s\n' "$NP" | tr ':' '\n'
for d in "$TMP"/without/*/*; do echo "$d: $(ls -A "$d" 2>&1 | wc -l) entries; bash: $(ls "$d" 2>/dev/null | grep -c '^bash'); timeout: $(ls "$d" 2>/dev/null | grep -c '^timeout')"; done
PATH="$NP" type -a bash env timeout 2>&1 | head
env PATH="$NP" bash -c 'echo env-bash-ok' 2>&1 | head -3
eval "$(sed -n '/^  nojq_path() {/,/^  }$/p' tests/dforge/hook.test.sh)"
NJ=$(nojq_path)
echo "== nojq_path"; printf '%s\n' "$NJ" | tr ':' '\n'
for d in "$TMP"/nojq/*; do echo "$d: $(ls -A "$d" 2>&1 | tr '\n' ' ' | cut -c1-200)"; done
PATH="$NJ" type -a jq 2>&1 | head
