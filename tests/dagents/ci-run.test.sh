#!/usr/bin/env bash
# ci-run push pushes a plan's work branch to origin, dispatches each workflow a
# counted gate's CI: field names with inputs, finds the runs for the pushed
# commit, records them in <workspace>/ci-run.json and prints which heavy
# commands CI covers. Every case works in one throwaway repository whose origin
# is a bare repository beside it; gh is a PATH shim that logs its arguments and
# answers `run list` from a file the case writes. HOME points into the
# temporary directory.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
P="$HERE/../../plugins/dagents"
CI_RUN="$P/scripts/ci-run"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}
has() { # has <name> <text> <needle>
  case $2 in
    *"$3"*) printf 'ok   - %s\n' "$1"; pass=$((pass + 1)) ;;
    *) printf 'FAIL - %s\n       missing: [%s]\n       in:      [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)) ;;
  esac
}
lacks() { # lacks <name> <text> <needle>
  case $2 in
    *"$3"*) printf 'FAIL - %s\n       holds: [%s]\n       in:    [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)) ;;
    *) printf 'ok   - %s\n' "$1"; pass=$((pass + 1)) ;;
  esac
}

TMP=$(mktemp -d)
if command -v cygpath >/dev/null 2>&1; then TMP=$(cygpath -m "$TMP"); fi
# A PATH entry takes the POSIX form: Git Bash splits a C:/ path at its colon.
path_entry() { if command -v cygpath >/dev/null 2>&1; then cygpath -u "$1"; else printf '%s' "$1"; fi; }
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME"
export MSYS_NO_PATHCONV=1
# One second, not 120, for a workflow that has no run.
export CI_RUN_FIND_SECONDS=1

path_without() { # path_without NAME — PATH with a stand-in directory of links for each entry holding NAME
  local d m out='' IFS=:
  for d in $PATH; do
    if [ -x "$d/$1" ] || [ -x "$d/$1.exe" ]; then
      m="$TMP/without/$(printf '%s' "$d" | tr -c 'A-Za-z0-9' '_')"
      mkdir -p "$m"
      ln -s "$d"/* "$m/" 2>/dev/null
      rm -f "$m/$1" "$m/$1.exe"
      d=$(path_entry "$m")
    fi
    out=${out:+$out:}$d
  done
  printf '%s\n' "$out"
}
NOGH_PATH=$(path_without gh)

export GH_LOG="$TMP/gh.log" GH_RUNS="$TMP/gh-runs.json" GIT_LOG="$TMP/git.log"
REAL_GIT=$(command -v git)
export REAL_GIT
mkdir -p "$TMP/shim" "$TMP/gitshim"
cat > "$TMP/shim/gh" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$GH_LOG"
[ "${1-} ${2-}" = 'run list' ] || exit 0
wf='' sha='' ev=''
while [ $# -gt 0 ]; do
  case $1 in
    --workflow) wf=$2; shift 2 ;;
    --commit) sha=$2; shift 2 ;;
    --event) ev=$2; shift 2 ;;
    *) shift ;;
  esac
done
[ -s "$GH_RUNS" ] || { printf '[]\n'; exit 0; }
jq -c --arg w "$wf" --arg s "$sha" --arg e "$ev" \
  '[.[] | select(.workflow == $w and .headSha == $s and ($e == "" or .event == $e)) | {databaseId, headSha}]' < "$GH_RUNS"
EOF
cat > "$TMP/gitshim/git" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$GIT_LOG"
exec "$REAL_GIT" "$@"
EOF
chmod +x "$TMP/shim/gh" "$TMP/gitshim/git"
PATH="$(path_entry "$TMP/shim"):$PATH"
export PATH
: > "$GH_LOG"

ORIGIN="$TMP/origin.git"
REPO="$TMP/repo"
git init -q --bare -b main "$ORIGIN"
cat > "$ORIGIN/hooks/pre-receive" <<EOF
#!/bin/sh
[ ! -e "$TMP/reject" ] || exit 1
printf 'push\n' >> "$TMP/pushes"
EOF
chmod +x "$ORIGIN/hooks/pre-receive"
pushes() { if [ -f "$TMP/pushes" ]; then wc -l < "$TMP/pushes" | tr -d ' '; else echo 0; fi; }
remote() { git ls-remote "$ORIGIN" | tr -d '\r' | sort; }

git init -q -b main "$REPO"
g() { git -C "$REPO" "$@"; }
g config user.name Tester
g config user.email tester@example.com
mkdir -p "$REPO/.github/workflows" "$REPO/docs/dagents/plans" "$REPO/plugins/u"
printf 'name: Validate marketplace\non:\n  pull_request:\n  workflow_dispatch:\n    inputs:\n      scope:\n        default: full\n' \
  > "$REPO/.github/workflows/validate.yml"
printf 'name: Release\non:\n  push:\n    branches: [main]\n' > "$REPO/.github/workflows/release.yml"
MANIFEST=$(cd "$REPO" && bash "$P/scripts/dagents-path" docs gates.md | tr -d '\r')
mkdir -p "$(dirname "$MANIFEST")"
sed 's/^|//' > "$MANIFEST" <<'GATES'
|# Gates
|
|## 1. Tests
|Tier: branch
|Setup: `unset C`
|Command: `node t.mjs`
|Evidence: exit
|CI: validate.yml scope=slice from={base}
|
|## 2. Unit u
|Tier: branch
|Command: `node u.mjs`
|Paths: plugins/u/*
|Evidence: exit
|CI: validate.yml scope=slice from={base}
|
|## 3. Lint
|Tier: branch
|Command: `node l.mjs`
|Evidence: exit
GATES
# One plan per case: a plan's workspace holds its own ci-run.json.
for name in p q e z s pd r; do
  sed 's/^|//' > "$REPO/docs/dagents/plans/$name.md" <<'PLAN'
|# P
|
|**Goal:** Fixture.
|
|**Spec:** `s.md`
|
|**Integration check:** `unset C && node t.mjs`
|
|**CI:** `.github/workflows/*.yml` — platforms: ubuntu-latest — local: `node k.mjs` — uncovered: none
|
|### Task 1: One
|
|body
PLAN
done
printf 'one\n' > "$REPO/a.txt"
g add -A
g commit -q -m one
g remote add origin "$ORIGIN"
g push -q origin main 2>/dev/null

workspace() { (cd "$REPO" && bash "$P/scripts/sdd-workspace" "docs/dagents/plans/$1.md" | tr -d '\r'); }
branch() { # branch <name> <from> — a new branch with one commit of its own
  g checkout -q -b "$1" "$2"
  printf '%s\n' "$1" >> "$REPO/a.txt"
  g commit -q -am "$1"
}
run_at() { # run_at <id> <workflow file> — gh answers a dispatched lookup with this run at HEAD
  printf '[{"databaseId":%s,"workflow":"%s","headSha":"%s","event":"workflow_dispatch"}]\n' "$1" "$2" "$(g rev-parse HEAD)" > "$GH_RUNS"
}
push() { # push <plan name> — stdout in $out, stderr in $err, exit code in $rc
  out=$(cd "$REPO" && timeout 120 bash "$CI_RUN" push "docs/dagents/plans/$1.md" 2>"$TMP/err" < /dev/null); rc=$?
  err=$(cat "$TMP/err")
}
sha7() { g rev-parse --short HEAD; }
lines() { printf '%s\n' "$@"; }

# --- a declared workflow is dispatched once, and coverage is printed ----------
g checkout -q -b feat/x main
printf 'u\n' > "$REPO/plugins/u/a.txt"
g add plugins/u/a.txt
g commit -q -m u
SHA=$(g rev-parse HEAD)
MB=$(g merge-base main HEAD)
run_at 501 validate.yml
push p
check "A52, A91: push dispatches a declared workflow once and prints coverage" "$rc|$out" "0|$(lines \
  "ci: pushed $(sha7) to origin/feat/x" \
  'ci: run 501 (validate.yml)' \
  'ci: no run: release.yml' \
  'covered: unset C && node t.mjs' \
  'covered: node u.mjs' \
  'covered: node k.mjs' \
  'local: node l.mjs')"
check "A52, A91: two counted gates with one CI value give one dispatch, with the gate's inputs" \
  "$(grep '^workflow run' "$GH_LOG")" "workflow run validate.yml --ref feat/x -f scope=slice -f from=$MB"
check "A52: the dispatched run is looked up by its event" \
  "$(grep -c -- "^run list --workflow validate.yml --commit $SHA --event workflow_dispatch --limit 1 --json databaseId,headSha\$" "$GH_LOG")" "1"
check "A52: origin has the branch at the pushed commit" "$(git -C "$ORIGIN" rev-parse refs/heads/feat/x)" "$SHA"
WS=$(workspace p)
check "A52: the state file records the branch, the commit, that the push created it, and the run" \
  "$(jq -c . < "$WS/ci-run.json" | tr -d '\r')" \
  "{\"branch\":\"feat/x\",\"sha\":\"$SHA\",\"created\":true,\"runs\":[{\"id\":501,\"workflow\":\"validate.yml\",\"dispatched\":true}]}"
lacks "A52: no pull request is opened" "$(cat "$GH_LOG")" "pr create"

# --- a second push cancels the run it supersedes ------------------------------
printf 'v\n' >> "$REPO/plugins/u/a.txt"
g commit -q -am v
SHA2=$(g rev-parse HEAD)
: > "$GH_LOG"
run_at 502 validate.yml
push p
check "A72: a second push cancels the run it supersedes" \
  "$(grep -E '^(run cancel|workflow run)' "$GH_LOG" | tr '\n' ';')" \
  "run cancel 501;workflow run validate.yml --ref feat/x -f scope=slice -f from=$MB;"
check "A72: the second push records its own run, and the branch is still one ci-run created" \
  "$(jq -c . < "$WS/ci-run.json" | tr -d '\r')" \
  "{\"branch\":\"feat/x\",\"sha\":\"$SHA2\",\"created\":true,\"runs\":[{\"id\":502,\"workflow\":\"validate.yml\",\"dispatched\":true}]}"

# --- a push at the commit of the run it cancelled -----------------------------
# gh still lists run 502 for this commit: the push cancelled it and must not
# take it for the run of its own dispatch.
: > "$GH_LOG"
push p
check "A72: a push at the same commit does not record the run it cancelled" "$rc|$out" "0|$(lines \
  "ci: pushed $(sha7) to origin/feat/x" \
  "ci: none — no run for $(sha7) within 1 s" \
  'ci: none — release.yml does not run for a pushed branch')"
check "A72: the cancelled run leaves the state file" "$(jq -c '[.sha, .runs]' < "$WS/ci-run.json" | tr -d '\r')" "[\"$SHA2\",[]]"
has "A72: and it was cancelled before the new dispatch" "$(grep -E '^(run cancel|workflow run)' "$GH_LOG" | tr '\n' ';')" "run cancel 502;workflow run validate.yml"

# --- a CI gate whose Paths match no changed file ------------------------------
branch feat/y main
run_at 601 validate.yml
push q
check "A75: a CI gate whose Paths match nothing is not counted" "$rc|$out" "0|$(lines \
  "ci: pushed $(sha7) to origin/feat/y" \
  'ci: run 601 (validate.yml)' \
  'ci: no run: release.yml' \
  'covered: unset C && node t.mjs' \
  'covered: node k.mjs' \
  'local: node l.mjs')"
lacks "A75: the uncounted gate is absent from the output" "$out" "node u.mjs"

# --- a branch that existed on origin is not one ci-run created ----------------
branch feat/e main
g push -q origin feat/e 2>/dev/null
printf 'e2\n' >> "$REPO/a.txt"
g commit -q -am e2
run_at 651 validate.yml
push e
check "a branch origin already had is recorded as not created" "$(jq -r .created < "$(workspace e)/ci-run.json" | tr -d '\r')" "false"

# --- a workflow no gate declares ----------------------------------------------
branch feat/z main
cp "$MANIFEST" "$TMP/gates.keep"
grep -v '^CI:' "$TMP/gates.keep" > "$MANIFEST"
: > "$GH_LOG"
: > "$GH_RUNS"
push z
check "A52: a workflow no gate declares is never dispatched" "$(grep -c '^workflow run' "$GH_LOG")" "0"
check "A52: with no run, each named workflow is said not to run for a pushed branch" "$rc|$out" "0|$(lines \
  "ci: pushed $(sha7) to origin/feat/z" \
  'ci: none — release.yml does not run for a pushed branch' \
  'ci: none — validate.yml does not run for a pushed branch')"
has "A52: a workflow named without inputs is looked up for the pushed commit" "$(cat "$GH_LOG")" \
  "run list --workflow validate.yml --commit $(g rev-parse HEAD) --limit 1 --json databaseId,headSha"
check "A52: and never by the dispatch event" "$(grep -c -- '--event' "$GH_LOG")" "0"
cp "$TMP/gates.keep" "$MANIFEST"

# --- no run within the bound --------------------------------------------------
branch feat/s main
: > "$GH_LOG"
: > "$GH_RUNS"
before=$(pushes)
t0=$SECONDS
CI_RUN_FIND_SECONDS=2 push s
took=$((SECONDS - t0))
check "A37: no run within the bound is said once, and nothing is covered" "$rc|$out" "0|$(lines \
  "ci: pushed $(sha7) to origin/feat/s" \
  "ci: none — no run for $(sha7) within 2 s" \
  'ci: none — release.yml does not run for a pushed branch')"
check "A37: the bound is shared by the two lookups (took ${took}s)" "$([ "$took" -lt 10 ] && echo yes || echo no)" "yes"
check "A37: no run within the bound pushes once" "$(($(pushes) - before))" "1"
check "A37: the workflow is dispatched once" "$(grep -c '^workflow run' "$GH_LOG")" "1"
check "A37: the push is recorded with no run" "$(jq -c '[.branch, .created, .runs]' < "$(workspace s)/ci-run.json" | tr -d '\r')" '["feat/s",true,[]]'

# --- a base branch or a detached HEAD -----------------------------------------
remote_before=$(remote)
: > "$GH_LOG"
g checkout -q main
push p
check "A38: main pushes nothing" "$rc|$out" "0|ci: none — main is a base branch"
g checkout -q -b master main
push p
check "A38: master pushes nothing" "$rc|$out" "0|ci: none — master is a base branch"
g checkout -q -b trunk main
g update-ref refs/remotes/origin/trunk main
g symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/trunk
push p
check "A38: the remote's default branch pushes nothing" "$rc|$out" "0|ci: none — trunk is a base branch"
g symbolic-ref -d refs/remotes/origin/HEAD
g update-ref -d refs/remotes/origin/trunk
g checkout -q -b develop main
printf 'd1\n' >> "$REPO/a.txt"; g commit -q -am d1
printf 'd2\n' >> "$REPO/a.txt"; g commit -q -am d2
printf '{"action":"pr","base":"develop"}\n' > "$(workspace pd)/finish.json"
push pd
check "A38: the plan's base branch pushes nothing" "$rc|$out" "0|ci: none — develop is a base branch"
g checkout -q --detach
push p
check "A38: a detached HEAD pushes nothing" "$rc|$out" "0|ci: none — HEAD is detached"
check "A38: origin is unchanged after the five refusals" "$(remote)" "$remote_before"
check "A38: a refusal calls gh for nothing" "$(wc -l < "$GH_LOG" | tr -d ' ')" "0"

# --- {base} is the merge base with the plan's base ------------------------------
branch feat/d develop
run_at 701 validate.yml
push pd
check "{base} is the merge base with the plan base, not with main" \
  "$(grep '^workflow run' "$GH_LOG")|$([ "$(g merge-base develop HEAD)" != "$(g merge-base main HEAD)" ] && echo differ)" \
  "workflow run validate.yml --ref feat/d -f scope=slice -f from=$(g merge-base develop HEAD)|differ"

# --- heavyRun local -----------------------------------------------------------
branch feat/l main
bash "$P/scripts/dagents-config" set heavyRun local > /dev/null
remote_before=$(remote)
: > "$GH_LOG"
push r
check "A39: heavyRun local pushes nothing" "$rc|$out" "0|ci: none — heavyRun is local"
check "A39: origin is unchanged and gh is not called" "$([ "$(remote)" = "$remote_before" ] && echo same)|$(wc -l < "$GH_LOG" | tr -d ' ')" "same|0"
bash "$P/scripts/dagents-config" set heavyRun ci > /dev/null

# --- a rejected push ----------------------------------------------------------
: > "$TMP/reject"
: > "$GIT_LOG"
PATH="$(path_entry "$TMP/gitshim"):$PATH" push r
rm -f "$TMP/reject"
check "A64: a rejected push is not forced" "$rc|$out" "0|ci: none — push rejected"
has "A64: the push went through git once, as a plain refspec" "$(grep '^push ' "$GIT_LOG")" "push -u origin refs/heads/feat/l:refs/heads/feat/l"
check "A64: no git call forces or carries a + refspec" "$(grep -cE -- '--force|(^| )\+' "$GIT_LOG")" "0"
check "A64: origin does not have the rejected branch" "$(git ls-remote "$ORIGIN" refs/heads/feat/l | wc -l | tr -d ' ')" "0"
check "A64: a rejected push records nothing" "$([ -e "$(workspace r)/ci-run.json" ] && echo yes || echo no)" "no"

# --- no gh, no origin ---------------------------------------------------------
before=$(pushes)
if PATH="$NOGH_PATH" command -v gh >/dev/null 2>&1; then
  printf 'skip - no gh: gh stays on PATH here\n'
else
  out=$(cd "$REPO" && PATH="$NOGH_PATH" timeout 120 bash "$CI_RUN" push docs/dagents/plans/r.md 2>/dev/null < /dev/null); rc=$?
  check "no gh pushes nothing" "$rc|$out|$(($(pushes) - before))" "0|ci: none — no gh|0"
fi
g remote remove origin
push r
check "no origin remote pushes nothing" "$rc|$out" "0|ci: none — no origin remote"

# --- the commands that arrive later -------------------------------------------
out=$(cd "$REPO" && bash "$CI_RUN" bogus docs/dagents/plans/p.md 2>&1); rc=$?
check "an unknown subcommand is a usage error" "$rc|$out" "2|usage: ci-run push PLAN_FILE | verdict PLAN_FILE [ID ...] | drop-branch PLAN_FILE"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
