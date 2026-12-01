# Plan and ledger parsing shared by task-brief, plan-lint, plan-amend, next-step
# and repo-audit, so every reader agrees on what a task, the header and an
# amendment are. Sourced; defines functions only.

# Scripts and libraries source one another, so one shell names this file
# several times; it loads once for each path it is named by.
[ "${_LOADED_PLAN-}" != "${BASH_SOURCE[0]}" ] || return 0

. "${BASH_SOURCE[0]%[/\\]*}/roots.sh"

_PLAN_LIB_DIR=$(cd "${BASH_SOURCE[0]%[/\\]*}" && pwd)

# CommonMark fence rule, the one scripts/validate-repository.mjs uses: a fence
# closes only at a bare marker of the same character at least as long as the
# opener, so a 4-backtick block may hold 3-backtick fences. in_fence(line)
# returns 1 for fence markers and fenced lines. is_task(line) returns the task
# number of a task heading, or -1.
_PLAN_AWK='
function close_marker(t, open) {
  sub(/^ ? ? ?/, "", t); sub(/[ \t]+$/, "", t)
  return t ~ /^(`+|~+)$/ && substr(t, 1, 1) == substr(open, 1, 1) && length(t) >= length(open)
}
function in_fence(line,   mk) {
  if (FENCE != "") {
    if (close_marker(line, FENCE)) FENCE = ""
    return 1
  }
  if (match(line, /^ ? ? ?(`+|~+)/)) {
    mk = substr(line, RSTART, RLENGTH); sub(/^ +/, "", mk)
    if (length(mk) >= 3) { FENCE = mk; return 1 }
  }
  return 0
}
function is_task(line,   n) {
  if (line !~ /^#+[ \t]+Task[ \t]+[0-9]+([ \t:.-]|$)/) return -1
  n = line; sub(/^#+[ \t]+Task[ \t]+/, "", n); sub(/[^0-9].*$/, "", n)
  return n + 0
}
'

# plan_tasks FILE — one "N<TAB>title" line per task heading outside fences.
plan_tasks() {
  tr -d '\r' < "$1" | awk "$_PLAN_AWK"'
    in_fence($0) { next }
    is_task($0) >= 0 {
      line = $0
      sub(/^#+[ \t]+Task[ \t]+/, "", line)
      n = line; sub(/[^0-9].*$/, "", n)
      t = line; sub(/^[0-9]+[ \t]*[:.-]?[ \t]*/, "", t)
      print n "\t" t
    }
  '
}

# plan_lettered FILE — the task headings outside fences numbered with a letter
# (`### Task A1: …`), which plan_tasks does not read, so a caller can say why a
# plan has no tasks instead of passing over it.
plan_lettered() {
  tr -d '\r' < "$1" | awk "$_PLAN_AWK"'
    in_fence($0) { next }
    /^#+[ \t]+Task[ \t]+[A-Za-z]+[0-9]+/ { print }
  '
}

# ledger_done FILE — the task numbers with a "Task N: complete" line, sorted,
# unique.
ledger_done() {
  tr -d '\r' < "$1" | sed -n 's/^Task \([0-9][0-9]*\): complete.*/\1/p' | sort -un
}

# ledger_plan FILE — the plan path the ledger's identity line names, or nothing.
ledger_plan() {
  head -n 1 "$1" | tr -d '\r' | sed -n 's/^# SDD ledger — plan: //p'
}

# plan_primary_root is defined in dforge-dir.sh, which every helper that
# finds the primary checkout sources.

# ladder_block TAG — the lines of reference/ladder.md's ```TAG fenced block,
# blank lines dropped.
ladder_block() {
  tr -d '\r' < "$_PLAN_LIB_DIR/../../reference/ladder.md" \
    | awk -v tag="$1" 'stop { next } $0 == "```" tag { f = 1; next } f && /^```/ { stop = 1; next } f && NF { print }'
}

# ledger_blocked FILE — the task numbers whose terminal ledger line is
# "Task N: BLOCKED", sorted, unique. BLOCKED is terminal: a resumed session must
# not start the task. The Recovery rule both execution skills define reads the
# last "Task N:" line in file order, stepping over the kinds that are not
# terminal (a waiting line is a question asked, not a state), so a BLOCKED
# the owner resolved and the task re-ran is not blocked any more — a flat
# grep would keep reporting it forever.
ledger_blocked() {
  tr -d '\r' < "$1" | awk '
    !/^Task [0-9]+:/ { next }
    /^Task [0-9]+: (minor \(deferred\)|parked|Ruling:|waiting[[:space:]]+(—|–|-)[[:space:]])/ { next }
    { n = $2; sub(/:$/, "", n); blocked[n] = ($0 ~ /^Task [0-9]+: BLOCKED/) }
    END { for (n in blocked) if (blocked[n]) print n }
  ' | sort -un
}

# plan_header_line FILE LABEL — the first header line outside fences that
# begins "**LABEL:**", or nothing: the search stops at the first task heading,
# as plan_header does.
# awk stops at a flag rather than exit: exiting leaves tr writing into a closed
# pipe, and under pipefail that SIGPIPE becomes the caller's exit status on any
# plan larger than the pipe buffer.
plan_header_line() {
  tr -d '\r' < "$1" | awk -v p="**$2:**" "$_PLAN_AWK"'
    stop { next }
    in_fence($0) { next }
    is_task($0) >= 0 { stop = 1; next }
    index($0, p) == 1 { print; stop = 1 }
  '
}

# plan_header FILE — every line before the first task heading.
plan_header() {
  tr -d '\r' < "$1" | awk "$_PLAN_AWK"'
    stop { next }
    { f = in_fence($0) }
    !f && is_task($0) >= 0 { stop = 1; next }
    { print }
  '
}

# plan_is_codex HEADER — true when the plan header text HEADER has a
# `Host: codex` line outside a fence. A fenced Host line is an example, not
# the plan's own.
plan_is_codex() {
  awk "$_PLAN_AWK"'
    in_fence($0) { next }
    /^(\*\*)?Host:(\*\*)?[ \t]+codex[ \t]*$/ { found = 1 }
    END { exit !found }' <<<"$1"
}

# plan_task_text FILE N — task N from its heading to the line before the next
# task heading. Exit 3 when there is no such task.
plan_task_text() {
  tr -d '\r' < "$1" | awk -v want="$2" "$_PLAN_AWK"'
    { f = in_fence($0); k = f ? -1 : is_task($0) }
    k >= 0 { intask = (k == want + 0); if (intask) found = 1 }
    intask { print }
    END { exit found ? 0 : 3 }
  '
}

# plan_lines LABEL — the `**LABEL:**` lines of the task text on stdin that lie
# outside every fenced block, in order. A plan that shows a line inside a fence
# is documenting the format, not annotating a task.
plan_lines() {
  awk -v lab="$1" "$_PLAN_AWK"'
    in_fence($0) { next }
    index($0, "**" lab ":**") == 1 { print }
  '
}

# plan_task_parts — the part letters of the task text on stdin, in order, one
# per line. A `#### Part <L>:` heading inside a fence is an example, not a part.
plan_task_parts() {
  awk "$_PLAN_AWK"'
    in_fence($0) { next }
    /^#### Part [A-Z]:/ { print substr($3, 1, 1) }
  '
}

# plan_part_text PART — the text of one part of the task text on stdin, from its
# heading to the next part heading. A fenced line belongs to the part that
# opened the fence, so a fenced part heading neither opens nor closes a part.
plan_part_text() {
  awk -v p="$1" "$_PLAN_AWK"'
    in_fence($0) { if (on) print; next }
    /^#### Part [A-Z]:/ { on = (substr($3, 1, 1) == p) }
    on { print }
  '
}

# plan_eval_lines — the **Evaluation:** lines that score the task text on stdin.
# Fenced lines never score. When the text holds any part heading, only the lines
# at or after the first one score: a line left above `#### Part A` scores the
# task as it stood before the split, which is the score that forced the split.
plan_eval_lines() {
  awk "$_PLAN_AWK"'
    in_fence($0) { next }
    /^#### Part [A-Z]:/ { parts = 1; next }
    /^\*\*Evaluation:\*\*/ { if (parts) print; else pre[++k] = $0 }
    END { if (!parts) for (i = 1; i <= k; i++) print pre[i] }
  '
}

# plan_scores FILE — one "N<TAB>total<TAB>risk" line per task: the highest total
# and the highest risk among the task's Claude-host **Evaluation:** lines, as
# plan_eval_lines selects them. "N<TAB>-<TAB>-" when the task has no
# Evaluation line, "N<TAB>?<TAB>?" when one does not parse.
plan_scores() {
  local sep='( — | – | - | -- )' n _title evs ev tot risk bad
  while IFS=$'\t' read -r n _title; do
    [ -n "$n" ] || continue
    evs=$(plan_task_text "$1" "$n" | plan_eval_lines)
    if [ -z "$evs" ]; then printf '%s\t-\t-\n' "$n"; continue; fi
    tot=-1 risk=-1 bad=0
    while IFS= read -r ev; do
      if [[ "$ev" =~ ^\*\*Evaluation:\*\*\ files\ [0-9]+$sep"spec "[0-9]+$sep"coupling "[0-9]+$sep"risk "([0-9]+)\ =\ ([0-9]+) ]]; then
        [ "${BASH_REMATCH[4]}" -le "$risk" ] || risk=${BASH_REMATCH[4]}
        [ "${BASH_REMATCH[5]}" -le "$tot" ] || tot=${BASH_REMATCH[5]}
      else
        bad=1
      fi
    done <<<"$evs"
    if [ "$bad" -eq 1 ]; then printf '%s\t?\t?\n' "$n"; else printf '%s\t%s\t%s\n' "$n" "$tot" "$risk"; fi
  done < <(plan_tasks "$1")
}

# plan_heavy FILE — the heavy task numbers: a highest total of 5 or more, or a
# highest risk of 3, which task-brief lists on the **Heavy:** header line. One
# per line, ascending.
plan_heavy() {
  plan_scores "$1" | awk -F'\t' '$2 != "-" && $2 != "?" && ($2 + 0 >= 5 || $3 + 0 == 3) { print $1 }'
}

# plan_task_paths [--detail] — the repository paths the task text on stdin
# names in its `- Create:`, `- Modify:`, `- Test:` and `- Delete:` lines
# outside fences, in every part, one per line, unique. A `:123-145` or
# `:12,30-40` line range is dropped. With --detail, one
# `<kind>\t<path>\t<range>` line per such line, in order and not deduplicated,
# the range without its colon (`12`, `3-9`, `35-44,66-72`) or empty.
plan_task_paths() {
  local detail=0
  [ "${1:-}" = --detail ] && detail=1
  awk -v detail="$detail" "$_PLAN_AWK"'
    in_fence($0) { next }
    /^[ \t]*- (Create|Modify|Test|Delete):[ \t]*`[^`]+`/ {
      kind = $0; sub(/^[ \t]*- /, "", kind); sub(/:.*$/, "", kind)
      p = $0; sub(/^[^`]*`/, "", p); sub(/`.*$/, "", p)
      range = ""
      if (detail && match(p, /:[0-9]+(-[0-9]+)?(,[0-9]+(-[0-9]+)?)*$/)) {
        range = substr(p, RSTART + 1); p = substr(p, 1, RSTART - 1)
      }
      sub(/:[0-9]+(-[0-9]+)?(,[0-9]+(-[0-9]+)?)*$/, "", p)
      sub(/^\.\//, "", p)
      if (detail) { if (p != "") print kind "\t" p "\t" range }
      else if (p != "" && !seen[p]++) print p
    }
  '
}

# _plan_ctx PLAN — the directory whose checkout a plan belongs to: its own
# directory inside a git repository, else the working directory. A plan in
# the darkmem mirror belongs to the checkout it is worked from, even when the
# mirror lies inside a repository (a home directory under git).
_plan_ctx() {
  local dir here mirror="" physical=""
  # Native forms: callers hand the result to git -C, which under
  # MSYS_NO_PATHCONV=1 cannot open Git Bash's /tmp/... spelling of $PWD.
  dr_native_path_to dir "$(dirname "$1")"
  # The two physical paths cost a subshell each, so they are read only where
  # a mirror exists, and the working directory only where it is the answer.
  if [ -d "${HOME:-}/.dforge/mirror" ]; then
    mirror=$(cd "${HOME:-}/.dforge/mirror" 2>/dev/null && pwd -P) || mirror=""
    physical=$(cd "$dir" 2>/dev/null && pwd -P) || physical=""
  fi
  if [ -n "$mirror" ] && [ -n "$physical" ]; then
    case "$physical/" in "$mirror"/*) dr_native_path_to here "$PWD"; printf '%s\n' "$here"; return 0 ;; esac
  fi
  if git -C "$dir" rev-parse --show-toplevel >/dev/null 2>&1; then printf '%s\n' "$dir"; else dr_native_path_to here "$PWD"; printf '%s\n' "$here"; fi
}

# plan_root PLAN — the top level of the checkout PLAN belongs to (_plan_ctx:
# a mirror plan's is the working directory's, even in a HOME under git), else
# the working directory.
plan_root() {
  local top
  top=$(git -C "$(_plan_ctx "$1")" rev-parse --show-toplevel 2>/dev/null) && [ -n "$top" ] || top=$(pwd)
  printf '%s\n' "${top%$'\r'}"
}

# plan_locate PLAN — prefer the applied document store, then an existing
# checkout file; a missing mirror copy never falls back to stale local docs.
plan_locate() {
  local found name ctx
  ctx=$(_plan_ctx "$1")
  dforge_stores_init "$ctx"
  name=$(dforge_name "$1" "$ctx")
  found=$(dforge_resolve "$name" "$ctx")
  if [ "$_DFORGE_DOCS_STORE" = darkmem ]; then
    case $(dforge_name_key "$name") in
      docs/dforge/*)
        if [ -f "$found" ] || [ -f "$1" ]; then printf '%s\n' "$found"; return 0; fi ;;
    esac
  fi
  if [ -f "$1" ]; then printf '%s\n' "$1"
  elif [ -f "$found" ]; then printf '%s\n' "$found"
  else printf '%s\n' "$1"; fi
}

# plan_ledger PLAN — the plan's ledger file when it exists and its identity line
# names PLAN; nothing otherwise. A stale ledger under the same slug is ignored.
# Plan and identity are compared as name keys, so a ledger in darkmem can name a
# plan in the checkout and the reverse, under either docs prefix.
# plan_ledger_any ROOT PLAN — "<ledger>\t<checkout>" for the first progress.md
# whose identity line names PLAN: this checkout's ledger directory first, then
# every worktree's (dforge_ledger_files; a mirror ledger's checkout is the
# worktree holding its state directory). Status 1, nothing printed, when none.
plan_ledger_any() {
  local root=$1 want slug file wt
  dforge_stores_init "$root"
  want=$(dforge_name_key "$(dforge_name "$2" "$root")")
  slug=$(basename "$2" .md)
  file="$(dforge_ledger_dir "$slug" "$root")/progress.md"
  if _plan_ledger_names "$file" "$root" "$want"; then printf '%s\t%s\n' "$file" "$root"; return 0; fi
  while IFS=$'\t' read -r file wt; do
    [ -n "$file" ] || continue
    [ "$wt" != mirror ] || wt=$(_plan_ledger_tree "$root" "$slug")
    _plan_ledger_names "$file" "$wt" "$want" || continue
    printf '%s\t%s\n' "$file" "$wt"
    return 0
  done < <(dforge_ledger_files "$root")
  return 1
}

# plan_item_citations PLAN_FILE — one "<register>\037<id>" line per **Items:**
# citation outside fences, sorted and unique: a `<name>#<id>` citation (a
# `.md#` folded to `#`) names its register, a bare id leaves the field empty.
# plan-lint's item checks and register_plan_rows read citations only here.
plan_item_citations() {
  awk "$_PLAN_AWK"'
    in_fence($0) { next }
    index($0, "**Items:**") == 1 {
      line = substr($0, 11)
      while (match(line, /[A-Za-z0-9._-]*[A-Za-z._-][A-Za-z0-9._-]*#[0-9]+/)) {
        q = substr(line, RSTART, RLENGTH)
        line = substr(line, 1, RSTART - 1) " " substr(line, RSTART + RLENGTH)
        sub(/\.md#/, "#", q)
        sub(/#/, "\037", q)
        print q
      }
      gsub(/[^0-9]+/, " ", line)
      n = split(line, ids, " ")
      for (i = 1; i <= n; i++) print "\037" ids[i]
    }
  ' "$1" | sort -u
}

# plan_worktree_kind TOP PRIMARY — made, borrowed or none: the kind TOP's
# worktree record names; with no record, a worktree under PRIMARY's legacy
# .worktrees/ or worktrees/ folder counts as made. Returns 2, printing nothing,
# when the record cannot be read.
plan_worktree_kind() {
  local rec kind=none
  rec="$(dforge_dir state "$1")/sdd/worktree.json"
  if [ -s "$rec" ]; then
    kind=$(jq -r '.kind // "none"' < "$rec" 2>/dev/null) || return 2
    kind=${kind//$'\r'/}
  fi
  if [ "$kind" = none ] && [ ! "$1" -ef "$2" ]; then
    case $1/ in "$2"/.worktrees/*|"$2"/worktrees/*) kind=made ;; esac
  fi
  printf '%s\n' "$kind"
}

# plan_checkout ROOT PLAN — the absolute top level of the checkout PLAN's work
# lives in: the spec's one rule for it, which every reader of a plan's finish
# record and handoff shares. The checkout holding the plan's ledger, else the
# first linked worktree whose record says it was made for the plan, else ROOT.
# Never fails; reads one record per worktree that has one.
plan_checkout() {
  local root=$1 hit name wt rec primary=1
  if hit=$(plan_ledger_any "$root" "$2" 2>/dev/null) && [ -n "$hit" ]; then
    printf '%s\n' "${hit#*$'\t'}"
    return 0
  fi
  name=$(basename "$2" .md)
  while IFS= read -r wt; do
    if [ "$primary" -eq 1 ]; then primary=0; continue; fi
    rec="$(dforge_dir state "$wt")/sdd/worktree.json"
    [ -s "$rec" ] || continue
    [ "$(jq -r '.madeFor // empty' < "$rec" 2>/dev/null | tr -d '\r')" = "$name" ] || continue
    printf '%s\n' "$wt"
    return 0
  done < <(git -C "$root" worktree list --porcelain 2>/dev/null | tr -d '\r' | sed -n 's/^worktree //p')
  printf '%s\n' "$root"
}

# _plan_ledger_names LEDGER CHECKOUT KEY — true when LEDGER's identity line
# names the plan whose name key is KEY. An absolute path in another checkout is
# named from that checkout's top by prefix: naming it through the store roots
# would re-key them to that checkout for the rest of the caller.
_plan_ledger_names() {
  local named
  [ -f "$1" ] || return 1
  named=$(ledger_plan "$1")
  [ -n "$named" ] || return 1
  if command -v cygpath >/dev/null 2>&1; then
    named=$(cygpath -m "$named" 2>/dev/null || printf '%s' "$named")
  fi
  if [ "$2" != "$_DFORGE_TOP" ]; then
    case $named in "$2"/*) named=${named#"$2"/} ;; esac
  fi
  [ "$(dforge_name_key "$(dforge_name "$named")")" = "$3" ]
}

# _plan_ledger_tree ROOT SLUG — the checkout holding <state>/sdd/SLUG: ROOT
# when it is a linked worktree holding it, else the first linked worktree that
# does, else the primary when it does, else ROOT. The plan review leaves a
# workspace in the planning checkout, usually the primary, whatever worktree
# executes the plan, so the primary is tried last.
_plan_ledger_tree() {
  local wt primary="" found=""
  while IFS= read -r wt; do
    if [ -z "$primary" ]; then primary=$wt; continue; fi
    [ -d "$(dforge_dir state "$wt")/sdd/$2" ] || continue
    if [ "$wt" -ef "$1" ]; then printf '%s\n' "$1"; return 0; fi
    [ -n "$found" ] || found=$wt
  done < <(git -C "$1" worktree list --porcelain 2>/dev/null | tr -d '\r' | sed -n 's/^worktree //p')
  if [ -n "$found" ]; then printf '%s\n' "$found"
  elif [ -n "$primary" ] && [ -d "$(dforge_dir state "$primary")/sdd/$2" ]; then printf '%s\n' "$primary"
  else printf '%s\n' "$1"; fi
}

plan_ledger() {
  local ctx want file named
  ctx=$(_plan_ctx "$1")
  # In this shell, so a ConfigError exits the caller rather than a $(…) below.
  dforge_stores_init "$ctx"
  want=$(dforge_name_key "$(dforge_name "$1" "$ctx")")
  file="$(dforge_ledger_dir "$(basename "$1" .md)" "$ctx")/progress.md"
  [ -f "$file" ] || return 0
  named=$(ledger_plan "$file")
  [ -n "$named" ] || return 0
  if command -v cygpath >/dev/null 2>&1; then
    named=$(cygpath -m "$named" 2>/dev/null || printf '%s' "$named")
  fi
  [ "$(dforge_name_key "$(dforge_name "$named" "$ctx")")" != "$want" ] || printf '%s\n' "$file"
  return 0
}

# plan_apply_amendments PLAN AMEND — the plan with every amendments.md entry
# applied in file order; the plan unchanged when AMEND is missing or empty,
# with the read's own status. Exit 1, naming the entry on stderr, before
# applying any, when an entry lacks a closed Old or a closed New block, or does
# not apply: its Old lines must match a contiguous run of whole lines of its
# target exactly once.
plan_apply_amendments() {
  if [ ! -s "${2:-}" ]; then tr -d '\r' < "$1"; return; fi
  awk "$_PLAN_AWK"'
    function bounds(ent,   i, k) {
      FENCE = ""; S = 0; E = 0
      for (i = 1; i <= n; i++) {
        k = in_fence(L[i]) ? -1 : is_task(L[i])
        if (TGT[ent] == "H") { if (k >= 0) { S = 1; E = i - 1; return } }
        else if (S == 0 && k == TGT[ent] + 0) S = i
        else if (S > 0 && k >= 0) { E = i - 1; return }
      }
      if (TGT[ent] == "H") { S = 1; E = n } else if (S > 0) E = n
    }
    FNR == NR {
      sub(/\r$/, "")
      if (mode != "" ) {
        if (close_marker($0, open)) { CLOSED[m, mode] = 1; mode = ""; next }
        if (mode == "old") OLD[m, ++OC[m]] = $0; else NEW[m, ++NC[m]] = $0
        next
      }
      if ($0 ~ /^## A[0-9]+ (—|-) (Task [0-9]+|Header)[ \t]*$/) {
        m++; ID[m] = $2
        t = $0; sub(/^## A[0-9]+ (—|-) /, "", t); sub(/[ \t]+$/, "", t)
        if (t == "Header") TGT[m] = "H"; else { sub(/^Task /, "", t); TGT[m] = t }
        sect = ""; next
      }
      if ($0 ~ /^### Old[ \t]*$/) { sect = "old"; next }
      if ($0 ~ /^### New[ \t]*$/) { sect = "new"; next }
      if (sect != "" && match($0, /^(````+|~~~~+)/)) {
        open = substr($0, RSTART, RLENGTH); mode = sect; sect = ""; next
      }
      next
    }
    { sub(/\r$/, ""); L[++n] = $0 }
    END {
      # An entry is applied only whole: a missing or unclosed block would
      # otherwise apply as an empty one and delete its Old text.
      for (e = 1; e <= m; e++)
        if (!((e, "old") in CLOSED) || !((e, "new") in CLOSED)) {
          print "amendment " ID[e] " is not complete: it needs a closed Old and a closed New block" > "/dev/stderr"
          exit 1
        }
      for (e = 1; e <= m; e++) {
        bounds(e)
        k = OC[e] + 0; hits = 0
        if (S > 0 && k > 0)
          for (i = S; i + k - 1 <= E; i++) {
            ok = 1
            for (j = 1; j <= k; j++) if (L[i + j - 1] != OLD[e, j]) { ok = 0; break }
            if (ok) { hits++; at = i }
          }
        if (hits != 1) { print "amendment " ID[e] " does not apply" > "/dev/stderr"; exit 1 }
        c = 0
        for (i = 1; i < at; i++) N2[++c] = L[i]
        for (j = 1; j <= NC[e] + 0; j++) N2[++c] = NEW[e, j]
        for (i = at + k; i <= n; i++) N2[++c] = L[i]
        delete L; n = c
        for (i = 1; i <= n; i++) L[i] = N2[i]
        delete N2
      }
      for (i = 1; i <= n; i++) print L[i]
    }
  ' "$2" "$1"
}

# plan_amendments_file PLAN — <ledger dir>/amendments.md, beside the ledger
# (dforge_ledger_dir, the darkmem mirror's when progress is kept there), when
# PLAN belongs to a git checkout and that file is non-empty; otherwise
# nothing, which readers take as no amendments. Computed, not created: readers
# never bring the ledger directory into being. plan-amend computes the same
# path to write it.
plan_amendments_file() {
  local ctx file
  ctx=$(_plan_ctx "$1")
  git -C "$ctx" rev-parse --show-toplevel >/dev/null 2>&1 || return 0
  file="$(dforge_ledger_dir "$(basename "$1" .md)" "$ctx")/amendments.md"
  [ -s "$file" ] && printf '%s\n' "$file"
  return 0
}

# plan_amendments_ready PLAN — run in the caller's own shell, never inside
# $(…): it exits the caller. Amendments used to live in the workspace, which
# is not where darkmem keeps the ledger, so a session on another host lost
# them. When the ledger directory has no amendments file and the workspace
# has one, it is moved there (copied to a temporary name, hard-linked into
# place, then removed from the workspace) and the move is logged in the
# ledger, once. A file another reader published there meanwhile wins: the copy
# is dropped and nothing is logged.
# Then a ledger line citing `Ruling: amendment A<k>` whose `## A<k> ` heading
# the file lacks exits 2, naming it: the task text would be read without an
# amendment the run already applied.
plan_amendments_ready() {
  local me ctx slug ldir ws file old ledger tmp published k seen=" " bad=0
  local moved='Ruling: amendments moved beside the ledger — none'
  # Parameter expansion, not basename: plan-lint runs this with only the tools
  # its own checks need on PATH.
  me=${0##*/}
  ctx=$(_plan_ctx "$1")
  git -C "$ctx" rev-parse --show-toplevel >/dev/null 2>&1 || return 0
  dforge_stores_init "$ctx"
  slug=${1##*/} slug=${slug%.md}
  ldir=$(dforge_ledger_dir "$slug" "$ctx")
  ws=$(dforge_workspace "$slug" "$ctx")
  file="$ldir/amendments.md" old="$ws/amendments.md" ledger="$ldir/progress.md"
  if [ ! -s "$file" ] && [ -s "$old" ] && [ "$ldir" != "$ws" ] && ! [ "$ldir" -ef "$ws" ]; then
    tmp="$file.tmp.$$" published=0
    if { mkdir -p "$ldir" && cp -- "$old" "$tmp"; }; then
      # ln fails when the file exists, so a copy another reader moved, or
      # plan-amend wrote, meanwhile is never replaced. mv only where the
      # filesystem has no hard links.
      if ln -- "$tmp" "$file" 2>/dev/null; then published=1
      elif [ -s "$file" ]; then published=2
      elif mv -f -- "$tmp" "$file"; then published=1
      fi
    fi
    rm -f -- "$tmp"
    if [ "$published" -eq 0 ]; then
      printf '%s: could not move %s beside the ledger, to %s\n' "$me" "$old" "$file" >&2
      exit 2
    fi
    if [ "$published" -eq 1 ]; then
      rm -f -- "$old" \
        || printf '%s: moved %s beside the ledger but could not remove it\n' "$me" "$old" >&2
      if [ -f "$ledger" ] && ! grep -qxF -- "$moved" "$ledger"; then
        printf '%s\n' "$moved" >> "$ledger"
      fi
    fi
  fi
  [ -f "$ledger" ] || return 0
  for k in $(tr -d '\r' < "$ledger" | grep -oE 'Ruling: amendment A[0-9]+' | sed 's/.*A//'); do
    case $seen in *" $k "*) continue ;; esac
    seen="$seen$k "
    [ -f "$file" ] && [ "$(tr -d '\r' < "$file" | grep -c "^## A$k ")" -gt 0 ] && continue
    printf '%s: the ledger cites amendment A%s, which %s lacks\n' "$me" "$k" "$file" >&2
    bad=1
  done
  [ "$bad" -eq 0 ] || exit 2
}

# plan_require_same_project FILE — return when FILE belongs to the working
# directory's checkout: inside its top level, or under the darkmem mirror's
# docs root while documents are applied darkmem. Otherwise name both on stderr
# and exit 2. Scripts find the repository from the working directory, but the
# plan functions resolve from the plan's location, so a plan in another
# checkout would split one plan's state across two. A linked worktree and its
# primary checkout have different top levels, so a worktree session given the
# primary checkout's plan path is refused as well.
plan_require_same_project() {
  local me cwd_top plan_top dir docs
  me=$(basename "$0")
  cwd_top=$(git rev-parse --show-toplevel 2>/dev/null) \
    || { printf '%s: not inside a git repository\n' "$me" >&2; exit 2; }
  plan_top=$(git -C "$(dirname "$1")" rev-parse --show-toplevel 2>/dev/null) || plan_top=""
  [ "$plan_top" != "$cwd_top" ] || return 0
  dforge_stores_init
  if [ "$_DFORGE_DOCS_STORE" = darkmem ]; then
    dir=$(cd "$(dirname "$1")" 2>/dev/null && pwd -P) || dir=""
    docs=$(cd "$_DFORGE_DOCS_ROOT" 2>/dev/null && pwd -P) || docs=""
    if [ -n "$dir" ] && [ -n "$docs" ]; then
      case "$dir/" in "$docs"/*) return 0 ;; esac
    fi
  fi
  printf "%s: %s is in %s, but the working directory is in %s; run from inside the plan's worktree\n" \
    "$me" "$1" "${plan_top:-no git repository}" "$cwd_top" >&2
  exit 2
}

# plan_final_review_state LEDGER [DIR] — whether the ledger's last
# `Final review: clean (commits <base>..<head>)` line still covers HEAD in DIR
# (default the working directory): `none` (no clean line); `current` (HEAD is
# <head>, or only docs-root paths changed since); `stale <from>` (a later
# commit touches code); `rewritten <head>` (<head> is no commit, or no
# ancestor of HEAD). <from> is <head>, or, when <head> reached HEAD through a
# merge, off its first-parent chain, that merge: only what came after it is
# unreviewed. A merge that resolved a conflict in a code path (a combined-diff
# `@@@` hunk) made edits of its own, so <from> is then its first parent. A
# clean line with no commits clause, or a DIR where HEAD does not
# resolve, reads `current`: git cannot judge it. A failed walk of the history
# after <head> reads `stale <head>`. The ledger records no branch, so the
# first-parent chain is the only base-branch test.
plan_final_review_state() {
  local dir line head full now changed from desc resolved
  dir=$(dr_native_path "${2:-$PWD}")
  line=$(tr -d '\r' < "$1" 2>/dev/null | grep '^Final review: clean' | tail -n 1)
  if [ -z "$line" ]; then echo none; return 0; fi
  head=$(sed -n 's/^Final review: clean (commits [^ .]*\.\.\([0-9A-Za-z]*\)[,)].*/\1/p' <<<"$line")
  if [ -z "$head" ]; then echo current; return 0; fi
  now=$(git -C "$dir" rev-parse --verify -q HEAD 2>/dev/null | tr -d '\r')
  if [ -z "$now" ]; then echo current; return 0; fi
  full=$(git -C "$dir" rev-parse --verify -q "$head^{commit}" 2>/dev/null | tr -d '\r')
  if [ -z "$full" ]; then echo "rewritten $head"; return 0; fi
  if [ "$full" = "$now" ]; then echo current; return 0; fi
  if ! git -C "$dir" merge-base --is-ancestor "$full" "$now" 2>/dev/null; then echo "rewritten $head"; return 0; fi
  # A git call that fails proves nothing, so it reads as stale: the scoped
  # re-review is the safe route, finishing is not.
  local chain
  chain=$(git -C "$dir" rev-list --first-parent "$now" 2>/dev/null) || { echo "stale $head"; return 0; }
  from=$full
  if ! grep -qxF -- "$full" <<<"${chain//$'\r'/}"; then
    # The oldest first-parent commit that descends from <head> is the merge
    # that brought it in.
    desc=$(git -C "$dir" rev-list --ancestry-path "$full..$now" 2>/dev/null) || { echo "stale $head"; return 0; }
    from=$(printf '%s\n--\n%s\n' "$desc" "$chain" | tr -d '\r' |
      awk '$0 == "--" { past = 1; next } !past { s[$0] = 1; next } $0 in s { m = $0 } END { print m }')
    [ -n "$from" ] || { echo "stale $head"; return 0; }
    resolved=$(git -C "$dir" -c core.quotepath=off diff-tree --cc -p --no-commit-id "$from" 2>/dev/null |
      awk '/^diff --cc / { f = substr($0, 11); next } /^@@@ / && f != "" && !seen[f]++ { print f }') \
      || { echo "stale $head"; return 0; }
    resolved=${resolved//$'\r'/}
    if [ -n "$resolved" ] && _plan_touches_code "$dir" "$resolved"; then
      from=$(git -C "$dir" rev-parse --verify -q "$from^1" 2>/dev/null | tr -d '\r')
      [ -n "$from" ] || { echo "stale $head"; return 0; }
    fi
    head=$(git -C "$dir" rev-parse --short "$from" 2>/dev/null | tr -d '\r')
    [ -n "$head" ] || head=$from
  fi
  changed=$(git -C "$dir" log --format= --name-only "$from..$now" 2>/dev/null) || { echo "stale $head"; return 0; }
  changed=$(tr -d '\r' <<<"$changed" | sed '/^$/d')
  if [ -z "$changed" ]; then echo current; return 0; fi
  if _plan_touches_code "$dir" "$changed"; then echo "stale $head"; else echo current; fi
}

# _plan_touches_code DIR PATHS — true when a path of the newline-separated
# PATHS, relative to DIR's top level, lies outside the docs root. Under darkmem
# documents no committed path is a docs path, so any path is code.
_plan_touches_code() {
  local top docs path
  [ "$(dforge_docs_store "$1")" = local ] || return 0
  top=$(dr_native_path "$(git -C "$1" rev-parse --show-toplevel 2>/dev/null | tr -d '\r')")
  docs=$(dr_native_path "$(dforge_docs_root "$1")")
  while IFS= read -r path; do
    [ -n "$path" ] || continue
    case "$top/$path" in "${docs%/}"/*) ;; *) return 0 ;; esac
  done <<<"$2"
  return 1
}

_LOADED_PLAN=${BASH_SOURCE[0]}
