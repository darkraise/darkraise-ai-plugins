#!/usr/bin/env bash
# Acceptance tests for the feature workspace spec, written from the spec's
# Acceptance section alone. Each test name starts with its statement id. The
# plugin under test is the directory this file sits in (tests/dforge or
# tests/dagents). Set ONLY="A3 A7" to run those statements.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN=$(basename "$HERE")
STATE=".$PLUGIN" DOCS="docs/$PLUGIN"
ROOT="$HERE/../.."
PLUGIN_ROOT="$ROOT/plugins/$PLUGIN"
SCRIPTS="$PLUGIN_ROOT/scripts"
WS="$SCRIPTS/workspace" PW="$SCRIPTS/plan-worktree" NS="$SCRIPTS/next-step" FC="$SCRIPTS/finish-choice"
FL="$SCRIPTS/finish-lock" HO="$SCRIPTS/handoff" AR="$SCRIPTS/auto-run" TS="$SCRIPTS/task-step"
TB="$SCRIPTS/task-brief" REG="$SCRIPTS/register" RM="$SCRIPTS/roadmap" AUDIT="$SCRIPTS/repo-audit"
SSTART="$SCRIPTS/session-start.sh" TSTART="$SCRIPTS/turn-start.sh" TEND="$SCRIPTS/turn-end.sh"
if [ "$PLUGIN" = dforge ]; then STORE_ENV=DFORGE_DOCUMENT_STORE; else STORE_ENV=DAGENTS_DOCUMENT_STORE; fi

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
  if grep -qF -- "$3" <<<"$2"; then printf 'FAIL - %s\n       unexpected: [%s]\n       in: [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1))
  else printf 'ok   - %s\n' "$1"; pass=$((pass + 1)); fi
}
nonzero() { # nonzero <name> <exit code>
  if [ "$2" -ne 0 ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: a non-zero exit\n       got:  %s\n' "$1" "$2"; fail=$((fail + 1)); fi
}
selected() { [ -z "${ONLY:-}" ] || [[ " $ONLY " == *" $1 "* ]]; }

TMP="$(mktemp -d)"
trap 'cd / && rm -rf "$TMP"' EXIT
cd "$TMP" || exit 1
export HOME="$TMP/home"
mkdir -p "$HOME"
# dforge's auto run waits for the cockpit to echo its binding; the fixture stands in for it.
if [ -f "$HERE/fixtures/cockpit-ack.sh" ]; then . "$HERE/fixtures/cockpit-ack.sh"; cockpit_ack_start "$HOME"; fi
unset CLAUDE_CODE_SESSION_ID CLAUDE_CONFIG_DIR AR_SESSION DFORGE_BUDGET DAGENTS_BUDGET CLAUDE_PROJECT_DIR \
  DFORGE_DOCUMENT_STORE DFORGE_PROGRESS_SOURCE DAGENTS_DOCUMENT_STORE DAGENTS_PROGRESS_SOURCE WORKSPACE_NOW PLAN_WORKTREE_NOW
export DFORGE_NO_SETTINGS=1 DAGENTS_NO_SETTINGS=1 GIT_CONFIG_NOSYSTEM=1 GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid AR_NO_BUDGET_LINE=1
export WORKFLOW_GUARD_CLAUDE_DIR="$TMP/workflow-guard" WORKFLOW_GUARD_MANAGED_DIR="$TMP/workflow-guard" WORKFLOW_GUARD_PROJECT_DIR="$TMP/workflow-guard"

# ---------------------------------------------------------------- fixtures
# Every fixture lives under $TMP/<name>; the primary checkout is $TMP/<name>/proj.
G=2026-11-29-data-gates I=2026-11-29-data-imports X=2026-11-29-data-export M=2026-11-29-media-x
DP=$DOCS/registers/2026-11-28-data-programme.md MP=$DOCS/registers/2026-11-27-media-programme.md
n=0
mkspec() { printf '# %s\n' "$1" > "$2/$DOCS/specs/$1-design.md"; }
mkplan() { # mkplan <repo> <date-slug> <spec slug>
  {
    printf '# %s\n\n**Spec:** %s/specs/%s-design.md\n' "$2" "$DOCS" "$3"
    printf '**Execution:** inline — `claude --model sonnet --effort high` — small\n'
    printf '\n### Task 1: One\n\nBody.\n\n### Task 2: Two\n\nBody.\n'
  } > "$1/$DOCS/plans/$2.md"
}
fx() { # fx <name> — a primary on main holding an epic-register programme of three open rows, a register and a plan per spec
  n=$((n + 1)); FX="$TMP/$1"; R="$FX/proj"
  mkdir -p "$FX"
  git init -q -b main "$R"
  mkdir -p "$R/$DOCS/registers" "$R/$DOCS/specs" "$R/$DOCS/plans"
  printf '%s/plans/completed.md merge=union\n' "$DOCS" > "$R/.gitattributes"
  printf '%s/\n' "$STATE" > "$R/.gitignore"
  printf '# Completed plans\n' > "$R/$DOCS/plans/completed.md"
  local s
  for s in data-gates data-imports data-export media-x; do
    mkspec "$s" "$R"
    printf '%s\n' "# $s" '' '**Source:** a test' "**Covers:** $DOCS/specs/$s-design.md" '' \
      '| # | Item | Assigned | Acceptance | State | Note |' '|---|---|---|---|---|---|' \
      "| 1 | the first $s item | - | - | open | - |" > "$R/$DOCS/registers/$s.md"
  done
  mkplan "$R" "$G" data-gates; mkplan "$R" "$I" data-imports; mkplan "$R" "$X" data-export; mkplan "$R" "$M" media-x
  printf '%s\n' '# Media programme' '' '**Source:** a test' '**Covers:** -' '' \
    '| # | Item | Assigned | Acceptance | State | Note |' '|---|---|---|---|---|---|' \
    "| 1 | media x | $DOCS/specs/media-x-design.md | - | open | - |" > "$R/$MP"
  printf '%s\n' '# Data programme' '' '**Source:** a test' '**Covers:** -' '' \
    '| # | Item | Assigned | Acceptance | State | Note |' '|---|---|---|---|---|---|' \
    "| 1 | data gates | $DOCS/specs/data-gates-design.md | - | open | - |" \
    "| 2 | data imports | $DOCS/specs/data-imports-design.md | - | open | - |" \
    "| 3 | data export | $DOCS/specs/data-export-design.md | - | open | - |" > "$R/$DP"
  git -C "$R" add -A >/dev/null && git -C "$R" commit -qm init
}
fxfw() { # fxfw <name> — fx as the framework repository: roadmap.md with media milestone M1 open beside the data epic register
  fx "$1"
  printf '# Media product design\n' > "$R/$DOCS/specs/media-product-design.md"
  printf '%s\n' '# media M1' '' '**Source:** roadmap' "**Covers:** $DOCS/specs/media-product-design.md" '' \
    '| # | Item | Assigned | Acceptance | State | Note |' '|---|---|---|---|---|---|' \
    "| 1 | media x epic | $DOCS/specs/media-x-design.md | - | open | - |" > "$R/$DOCS/registers/media-m1.md"
  printf '%s\n' '# Media — roadmap' '' '**Product:** media' "**Spec:** $DOCS/specs/media-product-design.md" '**Non-goals:** none' '' \
    '| M | Name | Exit criteria | Register | State | Note |' '|---|---|---|---|---|---|' \
    "| M1 | Media MVP | every epic resolved | $DOCS/registers/media-m1.md | open | - |" > "$R/$DOCS/roadmap.md"
  git -C "$R" add -A >/dev/null && git -C "$R" commit -qm "roadmap"
}
mkrmws() { # mkrmws <name>: fx plus a roadmap workspace "media" (milestone M1, one epic, one plan); sets W and RM1 (the roadmap)
  fx "$1"
  once "$R" bash "$WS" create --new media --kind roadmap
  W="$FX/proj-media" RM1="$DOCS/roadmaps/media.md"
  mkdir -p "$W/$DOCS/roadmaps"
  printf '# Media product design\n' > "$W/$DOCS/specs/media-product-design.md"
  printf '%s\n' '# media M1' '' '**Source:** roadmap' "**Covers:** $DOCS/specs/media-product-design.md" '' \
    '| # | Item | Assigned | Acceptance | State | Note |' '|---|---|---|---|---|---|' \
    "| 1 | media x epic | $DOCS/specs/media-x-design.md | - | open | - |" > "$W/$DOCS/registers/media-m1.md"
  printf '%s\n' '# Media — roadmap' '' '**Product:** media' "**Spec:** $DOCS/specs/media-product-design.md" '**Non-goals:** none' '' \
    '| M | Name | Exit criteria | Register | State | Note |' '|---|---|---|---|---|---|' \
    "| M1 | Media MVP | every epic resolved | $DOCS/registers/media-m1.md | open | - |" > "$W/$RM1"
  git -C "$W" add -A >/dev/null && git -C "$W" commit -qm "the roadmap"
}
beat() { # beat <session> [age]: the cockpit heartbeat of a live session (200 reads as gone)
  local f="$HOME/.claude/$PLUGIN/sessions/cockpit/$(printf '%s' "$1" | tr -c 'A-Za-z0-9' '-')"
  mkdir -p "$(dirname "$f")"
  printf '%s\n' "$(( $(date +%s) - ${2:-0} ))" > "$f"
}
claim() { # claim <checkout> <plan slug> <session>: the session claims the plan'"'"'s handoff there, live
  mkdir -p "$1/$STATE/handoff"
  [ -f "$1/$STATE/handoff/$2.md" ] || printf 'notes\n' > "$1/$STATE/handoff/$2.md"
  beat "$3" 0
  (cd "$1" && CLAUDE_CODE_SESSION_ID=$3 timeout 60 bash "$HO" claim "$STATE/handoff/$2.md" >/dev/null 2>&1)
}
ledger() { # ledger <checkout> <plan slug> [lines…]: an unfinished ledger
  local dir="$1/$STATE/sdd/$2" slug=$2
  mkdir -p "$dir"
  shift 2
  { printf '# SDD ledger — plan: %s/plans/%s.md\n' "$DOCS" "$slug"
    if [ $# -eq 0 ]; then printf 'Task 1: implementer inline (assigned; base 0000000)\n'; else printf '%s\n' "$@"; fi; } > "$dir/progress.md"
}
# once <dir> <cmd…>: runs a command once, sets OUT, ERR, ALL (both streams, interleaved) and RC.
once() {
  local dir=$1; shift
  OUT=$(cd "$dir" && timeout 120 "$@" 2>"$TMP/stderr"); RC=$?
  ERR=$(cat "$TMP/stderr"); ALL="$OUT"$'\n'"$ERR"
}
w() { local d=$1; shift; once "$d" bash "$WS" "$@"; }
top() { git -C "$1" rev-parse --show-toplevel | tr -d '\r'; }
wtcount() { git -C "$1" worktree list | wc -l | tr -d ' '; }
digest() { if command -v sha256sum >/dev/null 2>&1; then sha256sum < "$1"; else shasum -a 256 < "$1"; fi; }
jqf() { jq -r "$2" < "$1" | tr -d '\r'; } # jqf <file> <filter>
cm() { # cm <checkout> <file> <content> <message>: commit a file there
  mkdir -p "$(dirname "$1/$2")"
  printf '%s\n' "$3" > "$1/$2"
  git -C "$1" add -A >/dev/null && git -C "$1" commit -qm "$4"
}
mkws() { # mkws <name>: fx plus a workspace on the data programme; sets W (its top)
  fx "$1"
  once "$R" bash "$WS" create --programme "$DP"
  W="$FX/proj-data-programme"
  [ -d "$W" ] || { printf 'FAIL - fixture %s: workspace create made no %s\n%s\n' "$1" "$W" "$ALL"; fail=$((fail + 1)); }
}
wsrec() { printf '%s/%s/sdd/workspace.json' "$W" "$STATE"; }
lane_of() { # lane_of <workspace> <plan slug>: the lane's top, sibling of the workspace
  printf '%s--%s' "$W" "$1"
}

# ================================================================= A1
if selected A1; then
  fx a1
  once "$R" bash "$WS" create --programme "$DP"
  check "A1: create exits 0" "$RC" 0
  W="$FX/proj-data-programme"
  check "A1: the worktree is the primary's sibling proj-data-programme" "$([ -d "$W" ] && echo yes || echo no)" yes
  check "A1: it is a linked worktree on feat/data-programme" "$(git -C "$W" branch --show-current)" feat/data-programme
  check "A1: exactly one worktree was added" "$(wtcount "$R")" 2
  check "A1: workspace.json names the programme" "$(jqf "$(wsrec)" .programme)" "$DP"
  check "A1: workspace.json names the branch" "$(jqf "$(wsrec)" .branch)" feat/data-programme
  check "A1: workspace.json names the feature base" "$(jqf "$(wsrec)" .featureBase)" main
  w "$W" status
  check "A1: status exits 0" "$RC" 0
  has "A1: status prints the programme" "$OUT" "$DP"
  has "A1: status prints the branch" "$OUT" feat/data-programme
  has "A1: status prints the feature base" "$OUT" main
  has "A1: status prints busy no" "$OUT" "busy no"
  w "$R" status
  check "A1: status in the primary exits 3" "$RC" 3
fi

# ================================================================= A2
if selected A2; then
  # nothing_made <name> <worktrees before> — no worktree and no feat/ branch were added
  refused() { # refused <name> <worktrees before> <branches before>
    nonzero "A2: $1: exits non-zero" "$RC"
    check "A2: $1: no worktree was added" "$(wtcount "$R")" "$2"
    check "A2: $1: no feat/ branch was added" "$(git -C "$R" for-each-ref 'refs/heads/feat/*' | wc -l | tr -d ' ')" "$3"
  }
  # inside a linked worktree
  fx a2a
  git -C "$R" worktree add -q -b other "$FX/other"
  once "$FX/other" bash "$WS" create --programme "$DP"
  refused "inside a linked worktree" 2 0
  check "A2: inside a linked worktree: no sibling directory" "$(ls "$FX" | tr '\n' ' ')" "other proj "
  # a programme that already has a workspace
  fx a2b
  once "$R" bash "$WS" create --programme "$DP"
  once "$R" bash "$WS" create --programme "$DP" --branch feat/second --path "$FX/second"
  refused "a programme with a workspace" 2 1
  check "A2: a programme with a workspace: the chosen path was not made" "$([ -e "$FX/second" ] && echo yes || echo no)" no
  # a programme file untracked at the feature base
  fx a2c
  cp "$R/$DP" "$R/$DOCS/registers/2026-11-30-untracked.md"
  once "$R" bash "$WS" create --programme "$DOCS/registers/2026-11-30-untracked.md"
  refused "an untracked programme file" 1 0
  has "A2: an untracked programme file: names git add -f" "$ALL" "git add -f"
  # documentStore=darkmem (dforge only)
  if [ "$PLUGIN" = dforge ]; then
    fx a2d
    . "$HERE/fixtures/darkmem-stores.sh"
    stores_home "$HOME" "$R" proj darkmem local >/dev/null
    once "$R" bash "$WS" create --programme "$DP"
    rm -f "$HOME/.dforge/config.json" "$HOME/.dforge/stores.json"
    refused "documentStore=darkmem" 1 0
    has "A2: documentStore=darkmem: names the mode" "$ALL" darkmem
  fi
  # an unfinished ledger
  fx a2e
  ledger "$R" "$G"
  once "$R" bash "$WS" create --programme "$DP"
  refused "an unfinished ledger" 1 0
  has "A2: an unfinished ledger: names the plan" "$ALL" "data-gates"
  # a live claim
  fx a2f
  claim "$R" "$I" sess-live-1
  once "$R" bash "$WS" create --programme "$DP"
  refused "a live claim" 1 0
  has "A2: a live claim: names the plan" "$ALL" "data-imports"
  # off the default branch
  fx a2g
  git -C "$R" checkout -q -b topic
  once "$R" bash "$WS" create --programme "$DP"
  refused "off the default branch" 1 0
  # no default branch and no --base
  fx a2h
  git -C "$R" branch -m main trunk
  once "$R" bash "$WS" create --programme "$DP"
  refused "no default branch and no --base" 1 0
  # without the completed.md merge=union attribute
  fx a2i
  git -C "$R" rm -q .gitattributes && git -C "$R" commit -qm "no attribute"
  once "$R" bash "$WS" create --programme "$DP"
  refused "no merge=union attribute" 1 0
  has "A2: no merge=union attribute: names the attribute" "$ALL" "merge=union"
fi

# ================================================================= A3
if selected A3; then
  mkws a3
  cm "$W" note.txt ws-advance "advance the workspace branch"
  before=$(digest "$(wsrec)")
  P1="$DOCS/plans/$G.md"
  once "$W" bash "$PW" cut plan/data-gates --plan "$P1"
  check "A3: cut exits 0 in a workspace" "$RC" 0
  check "A3: the checkout is on plan/data-gates" "$(git -C "$W" branch --show-current)" plan/data-gates
  check "A3: the branch was cut from the workspace branch" "$(git -C "$W" rev-parse plan/data-gates)" "$(git -C "$W" rev-parse feat/data-programme)"
  check "A3: no second worktree was made" "$(wtcount "$R")" 2
  once "$W" bash "$PW" owned
  check "A3: the checkout has a record" "$RC" 0
  has "A3: the record is borrowed" "$OUT" borrowed
  has "A3: the record returns to the workspace branch" "$OUT" feat/data-programme
  check "A3: workspace.json is untouched" "$(digest "$(wsrec)")" "$before"
  skill=$(cat "$PLUGIN_ROOT/skills/using-git-worktrees/SKILL.md" "$PLUGIN_ROOT"/skills/using-git-worktrees/references/*.md 2>/dev/null)
  step0=$(awk '/^## Step 0/ { on = 1; next } /^## / && on { exit } on' <<<"$skill")
  has "A3: Step 0 tells a workspace session to read workspace status" "$step0" "workspace status"
  has "A3: Step 0 says to create no worktree" "$step0" "no worktree"
  has "A3: Step 0 says to ask no worktree question" "$step0" "no worktree question"
fi

# ================================================================= A4
if selected A4; then
  mkws a4
  cm "$W" note.txt ws-advance "advance the workspace branch"
  P1="$DOCS/plans/$G.md" SPEC1="$DOCS/specs/data-gates-design.md"
  beat s-a4 0
  once "$W" bash "$AR" --session s-a4 start --spec "$SPEC1" --isolation in-place
  check "A4: auto-run start in the workspace exits 0" "$RC" 0
  runfile=$(ls -t "$R/$STATE/sdd/auto-run/"*.json 2>/dev/null | head -1)
  check "A4: the run records the workspace branch as base" "$(jqf "${runfile:-/dev/null}" .base)" feat/data-programme
  once "$W" bash "$PW" cut auto/data-gates --plan "$P1"
  check "A4: the plan branch is cut in place" "$(git -C "$W" branch --show-current)" auto/data-gates
  once "$W" bash "$AR" --session s-a4 attach --plan "$P1"
  check "A4: attach exits 0" "$RC" 0
  once "$W" bash "$AR" --session s-a4 setup-branch auto/data-gates
  check "A4: setup-branch auto/data-gates accepts the branch cut in place" "$RC" 0
  once "$W" bash "$AR" --session s-a4 phase execute
  check "A4: phase execute accepts the branch cut in place" "$RC" 0
  once "$W" bash "$AR" --session s-a4 status
  lacks "A4: the run is still running" "$OUT" "stopped"
fi

# ================================================================= A5
if selected A5; then
  mkws a5
  P1="$DOCS/plans/$G.md"
  fc() { once "$1" bash "$FC" "${@:2}"; }
  # on the workspace branch: what it prints today
  fc "$W" set pr
  fc "$W" next
  check "A5: on the workspace branch a recorded pr prints pr" "$(sed -n 1p <<<"$OUT")" pr
  lacks "A5: on the workspace branch no base is printed for an unbased pr" "$OUT" "base feat/data-programme"
  fc "$W" clear
  # HEAD off the workspace branch: a plan branch cut in place
  once "$W" bash "$PW" cut plan/data-gates --plan "$P1"
  for choice in pr keep; do
    fc "$W" clear
    fc "$W" set "$choice"
    fc "$W" next
    check "A5: off the workspace branch an unanswered recorded $choice prints merge first" "$(sed -n 1p <<<"$OUT")" merge
    has "A5: off the workspace branch an unanswered recorded $choice prints the workspace branch as base" "$OUT" "base feat/data-programme"
  done
  # the spec's Finish: line
  fc "$W" clear
  printf '\n## Decisions\n\nFinish: keep\n' >> "$W/$DOCS/specs/data-gates-design.md"
  fc "$W" next --plan "$P1"
  check "A5: a spec Finish: keep is overridden to merge off the workspace branch" "$(sed -n 1p <<<"$OUT")" merge
  has "A5: and prints the workspace branch as base" "$OUT" "base feat/data-programme"
  # answered and blocked
  fc "$W" clear; fc "$W" set pr; fc "$W" answer pr
  fc "$W" next
  check "A5: an answered record prints menu" "$(sed -n 1p <<<"$OUT")" menu
  fc "$W" clear; fc "$W" set merge; fc "$W" answer merge --blocked lock "the lock is held"
  fc "$W" next
  has "A5: a blocked record prints its case" "$OUT" "blocked lock"
  has "A5: a blocked record prints its reason" "$OUT" "the lock is held"
  # a lane
  fc "$W" clear
  git -C "$W" checkout -q feat/data-programme 2>/dev/null
  once "$W" bash "$PW" close "$W" --branch plan/data-gates --base feat/data-programme --plan "$P1"
  w "$W" lane open --plan "$P1"
  L=$(lane_of data-gates)
  if [ -d "$L" ]; then
    fc "$L" set pr
    fc "$L" next
    check "A5: in a lane an unanswered recorded pr prints merge first" "$(sed -n 1p <<<"$OUT")" merge
    has "A5: in a lane it prints the workspace branch as base" "$OUT" "base feat/data-programme"
  else
    check "A5: lane fixture exists" "no lane" "lane"
  fi
fi

# ================================================================= A6
if selected A6; then
  mkws a6
  P1="$DOCS/plans/$G.md"
  once "$W" bash "$PW" cut plan/data-gates --plan "$P1"
  cm "$W" work.txt done "plan work"
  git -C "$W" checkout -q feat/data-programme
  git -C "$W" merge -q --no-ff plan/data-gates -m "merge the plan"
  once "$W" bash "$PW" close "$W" --branch plan/data-gates --base feat/data-programme --plan "$P1"
  check "A6: close exits 0" "$RC" 0
  check "A6: the workspace checkout is on the workspace branch" "$(git -C "$W" branch --show-current)" feat/data-programme
  check "A6: the plan branch is deleted" "$(git -C "$W" branch --list plan/data-gates | tr -d ' ')" ""
  check "A6: the workspace checkout still exists" "$([ -d "$W" ] && echo yes || echo no)" yes
  once "$W" bash "$NS" --complete "$P1"
  check "A6: next-step --complete exits 0" "$RC" 0
  check "A6: the handoff is written in the workspace" "$([ -f "$W/$STATE/handoff/$G.md" ] && echo yes || echo no)" yes
  check "A6: no handoff is written in the primary" "$([ -f "$R/$STATE/handoff/$G.md" ] && echo yes || echo no)" no
  has "A6: the block names the workspace as the launch folder" "$OUT" "Launch in \`$W\`"
  has "A6: the block lists the programme's open row" "$OUT" "$DP"
  has "A6: the block lists the programme's next plan" "$OUT" "$I.md"
  lacks "A6: the block lists no row of the other programme" "$OUT" "media"
fi

# ================================================================= A7
if selected A7; then
  fxfw a7
  # the data plan's own work is done: its row and register item are resolved
  (cd "$R" && bash "$REG" set "$DP" 1 done >/dev/null && bash "$REG" set "$DOCS/registers/data-gates.md" 1 done >/dev/null)
  git -C "$R" commit -qam "data gates done"
  once "$R" bash "$NS" --complete "$DOCS/plans/$G.md"
  check "A7: next-step --complete exits 0" "$RC" 0
  has "A7: the block names the data programme" "$OUT" "$DP"
  has "A7: the block names the data programme's next open row" "$OUT" "#2 data imports"
  has "A7: the block continues the data programme's next plan" "$OUT" "$I.md"
  lacks "A7: no row of the roadmap's register is listed" "$OUT" "media x epic"
  lacks "A7: the roadmap's register is not named" "$OUT" "media-m1"
  lacks "A7: the roadmap's plan is not named" "$OUT" "media-x"
  lacks "A7: the roadmap is not named" "$OUT" "roadmap.md"
  lacks "A7: no milestone is named" "$OUT" "M1"
fi

# ================================================================= A8
if selected A8; then
  # fixture: the data-gates plan is done; data-imports ranks first, data-export second
  a8fx() {
    fx "$1"
    (cd "$R" && bash "$REG" set "$DP" 1 done >/dev/null && bash "$REG" set "$DOCS/registers/data-gates.md" 1 done >/dev/null)
    git -C "$R" commit -qam "data gates done"
  }
  a8fx a8a
  once "$R" bash "$NS" --print --complete "$DOCS/plans/$G.md"
  has "A8: with no holder the first-ranked plan is routed" "$OUT" "Continue \`$DOCS/plans/$I.md\`"
  # a live session claims the first-ranked plan's handoff
  a8fx a8b
  claim "$R" "$I" s-holder-1
  once "$R" bash "$NS" --print --complete "$DOCS/plans/$G.md"
  check "A8: held by a live claim: exits 0" "$RC" 0
  has "A8: held by a live claim: listed as in progress" "$OUT" "In progress elsewhere"
  has "A8: held by a live claim: the checkout is named" "$OUT" "$R"
  has "A8: held by a live claim: the session is named" "$OUT" "s-holde"
  lacks "A8: held by a live claim: the held plan is not routed" "$OUT" "Continue \`$DOCS/plans/$I.md\`"
  has "A8: held by a live claim: the next-ranked plan is routed" "$OUT" "Continue \`$DOCS/plans/$X.md\`"
  # an active auto run names the first-ranked plan
  a8fx a8c
  beat s-run-1 0
  once "$R" bash "$AR" --session s-run-1 start --spec "$DOCS/specs/data-imports-design.md" --isolation in-place
  once "$R" bash "$AR" --session s-run-1 attach --plan "$DOCS/plans/$I.md"
  check "A8: the auto run is attached to the plan" "$RC" 0
  once "$R" bash "$NS" --print --complete "$DOCS/plans/$G.md"
  has "A8: named by an active auto run: listed as in progress" "$OUT" "In progress elsewhere"
  lacks "A8: named by an active auto run: the plan is not routed" "$OUT" "Continue \`$DOCS/plans/$I.md\`"
  has "A8: named by an active auto run: the next-ranked plan is routed" "$OUT" "Continue \`$DOCS/plans/$X.md\`"
fi

# ================================================================= A9
if selected A9; then
  fx a9
  (cd "$R" && bash "$REG" set "$DP" 1 done >/dev/null && bash "$REG" set "$DOCS/registers/data-gates.md" 1 done >/dev/null)
  git -C "$R" commit -qam "data gates done"
  git -C "$R" worktree add -q -b side "$FX/side"
  ledger "$FX/side" "$I"
  once "$R" bash "$NS" --print --complete "$DOCS/plans/$G.md"
  check "A9: exits 0" "$RC" 0
  has "A9: routes as Resume of the plan" "$OUT" "Resume"
  has "A9: names the plan" "$OUT" "$DOCS/plans/$I.md"
  has "A9: prints no live session" "$OUT" "no live session"
  has "A9: names the checkout holding the ledger as the launch folder" "$OUT" "Launch in \`$FX/side\`"
  lacks "A9: does not launch in the primary" "$OUT" "Launch in \`$R\`"
fi

# ================================================================= A10
if selected A10; then
  fx a10
  (cd "$R" && bash "$REG" set "$DP" 1 done >/dev/null && bash "$REG" set "$DOCS/registers/data-gates.md" 1 done >/dev/null)
  git -C "$R" commit -qam "data gates done"
  once "$R" bash "$NS" --complete "$DOCS/plans/$G.md"
  stored="$R/$STATE/handoff/$G.md"
  check "A10: the completion handoff was stored" "$([ -f "$stored" ] && echo yes || echo no)" yes
  has "A10: the stored block names the first-ranked plan" "$(cat "$stored")" "Continue \`$DOCS/plans/$I.md\`"
  claim "$R" "$I" s-holder-2
  once "$R" bash "$NS" --print --handoff "$stored"
  check "A10: --print --handoff exits 0" "$RC" 0
  lacks "A10: the corrected block no longer routes the held plan" "$OUT" "Continue \`$DOCS/plans/$I.md\`"
  has "A10: the corrected block routes the next-ranked plan" "$OUT" "Continue \`$DOCS/plans/$X.md\`"
  has "A10: the corrected block lists the held plan as in progress elsewhere" "$OUT" "In progress elsewhere"
fi

# ================================================================= A11
if selected A11; then
  # an epic-register workspace with no open row
  mkws a11a
  for k in 1 2 3; do (cd "$W" && bash "$REG" set "$DP" "$k" done >/dev/null); done
  for sl in data-gates data-imports data-export; do (cd "$W" && bash "$REG" set "$DOCS/registers/$sl.md" 1 done >/dev/null); done
  git -C "$W" commit -qam "every row done"
  once "$W" bash "$NS" --print --complete "$DOCS/plans/$X.md"
  check "A11: register workspace: exits 0" "$RC" 0
  has "A11: register workspace with no open row names workspace check-finish" "$OUT" "workspace check-finish"
  # the same workspace with an open row does not
  mkws a11b
  once "$W" bash "$NS" --print --complete "$DOCS/plans/$G.md"
  lacks "A11: register workspace with an open row does not name workspace check-finish" "$OUT" "workspace check-finish"
  # a roadmap workspace
  mkrmws a11c
  (cd "$W" && bash "$REG" set "$DOCS/registers/media-m1.md" 1 done >/dev/null && bash "$REG" set "$DOCS/registers/media-x.md" 1 done >/dev/null)
  git -C "$W" commit -qam "epic done"
  once "$W" bash "$NS" --print --complete "$DOCS/plans/$M.md"
  check "A11: roadmap workspace: exits 0" "$RC" 0
  has "A11: roadmap workspace with the last milestone open names the milestone audit" "$OUT" "closing-a-milestone"
  lacks "A11: roadmap workspace with the last milestone open does not name workspace check-finish" "$OUT" "workspace check-finish"
  once "$W" bash "$RM" close M1 --note "audit: 1 MET" --file "$RM1"
  check "A11: the milestone closes" "$RC" 0
  git -C "$W" commit -qam "M1 closed"
  once "$W" bash "$NS" --print --complete "$DOCS/plans/$M.md"
  has "A11: roadmap workspace with the last milestone closed names workspace check-finish" "$OUT" "workspace check-finish"
  lacks "A11: roadmap workspace with the last milestone closed no longer names the audit" "$OUT" "closing-a-milestone"
fi

# ================================================================= A12
if selected A12; then
  mkws a12a
  w "$W" check-finish
  check "A12: check-finish in an idle workspace with no lane exits 0" "$RC" 0
  has "A12: check-finish prints the workspace branch" "$OUT" "branch feat/data-programme"
  has "A12: check-finish prints the feature base" "$OUT" "base main"
  # busy: a plan branch cut in place
  once "$W" bash "$PW" cut plan/data-gates --plan "$DOCS/plans/$G.md"
  w "$W" check-finish
  check "A12: check-finish while the workspace is busy exits 4" "$RC" 4
  has "A12: check-finish while the workspace is busy names the blocker" "$ALL" "data-gates"
  git -C "$W" checkout -q feat/data-programme && rm -f "$W/$STATE/sdd/worktree.json"
  w "$W" check-finish
  check "A12: check-finish is clear again once the checkout is back" "$RC" 0
  # busy: an unfinished ledger
  ledger "$W" "$G"
  w "$W" check-finish
  check "A12: check-finish with an unfinished ledger exits 4" "$RC" 4
  has "A12: check-finish with an unfinished ledger names the plan" "$ALL" "data-gates"
  rm -rf "$W/$STATE/sdd/$G"
  # a lane is open
  w "$W" lane open --plan "$DOCS/plans/$I.md"
  check "A12: lane open exits 0" "$RC" 0
  w "$W" check-finish
  check "A12: check-finish with a lane open exits 4" "$RC" 4
  has "A12: check-finish with a lane open names the lane's plan" "$ALL" "data-imports"

  # remove after the merge
  mkws a12b
  cm "$W" feature.txt "the feature" "feature work"
  git -C "$R" merge -q --ff-only feat/data-programme
  once "$R" bash "$WS" remove
  check "A12: remove after the merge exits 0" "$RC" 0
  check "A12: remove deletes the worktree" "$([ -e "$W" ] && echo yes || echo no)" no
  check "A12: remove deletes the branch" "$(git -C "$R" branch --list feat/data-programme | tr -d ' ')" ""
  check "A12: remove leaves a single worktree" "$(wtcount "$R")" 1
  parked=$(find "$R/$STATE" -path '*removed-worktrees*' -type f 2>/dev/null)
  has "A12: remove parks workspace.log under removed-worktrees" "$parked" "workspace.log"
  has "A12: remove parks workspace.json under removed-worktrees" "$parked" "workspace.json"

  # remove after a PR: the branch is not merged
  mkws a12c
  cm "$W" feature.txt "the feature" "feature work"
  once "$R" bash "$WS" remove
  nonzero "A12: remove while the branch is unmerged is refused" "$RC"
  check "A12: the refused remove keeps the worktree" "$([ -d "$W" ] && echo yes || echo no)" yes
  check "A12: the refused remove keeps the branch" "$(git -C "$R" for-each-ref --format='%(refname:short)' refs/heads/feat/data-programme)" "feat/data-programme"
  check "A12: the refused remove keeps the record" "$([ -f "$(wsrec)" ] && echo yes || echo no)" yes
  git -C "$R" merge -q --ff-only feat/data-programme
  once "$R" bash "$WS" remove
  check "A12: remove once the branch is merged exits 0" "$RC" 0
  check "A12: remove once the branch is merged deletes the worktree" "$([ -e "$W" ] && echo yes || echo no)" no

  # --discard
  mkws a12d
  cm "$W" feature.txt "the feature" "feature work"
  once "$R" bash "$WS" remove --discard
  check "A12: remove --discard exits 0" "$RC" 0
  check "A12: remove --discard deletes the worktree" "$([ -e "$W" ] && echo yes || echo no)" no
  check "A12: remove --discard deletes the branch" "$(git -C "$R" branch --list feat/data-programme | tr -d ' ')" ""
  parked=$(find "$R/$STATE" -path '*removed-worktrees*' -type f 2>/dev/null)
  has "A12: remove --discard parks workspace.log" "$parked" "workspace.log"
  has "A12: remove --discard parks workspace.json" "$parked" "workspace.json"
fi

echo
printf '%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
