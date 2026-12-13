# Sourced. A repository's dforge directories: .dforge/ and docs/dforge/.

# Scripts and libraries source one another, so one shell names this file
# several times; it loads once for each path it is named by.
[ "${_LOADED_DFORGE_DIR-}" != "${BASH_SOURCE[0]}" ] || return 0

# dforge_dir_to VAR state|docs [ROOT] — the directory under ROOT (default: .),
# put in the variable VAR. A caller in a hot path takes it this way: the
# subshell of $(dforge_dir …) costs a process, which under Git Bash is about
# as much as starting a program.
dforge_dir_to() {
  local _dd_leaf
  case ${2:-} in
    state) _dd_leaf=.dforge ;;
    docs) _dd_leaf=docs/dforge ;;
    *) printf 'dforge_dir: unknown kind %s (state or docs)\n' "${2:-}" >&2; return 2 ;;
  esac
  printf -v "$1" '%s/%s' "${3:-.}" "$_dd_leaf"
}

# dforge_dir state|docs [ROOT] — that directory, printed.
dforge_dir() {
  local _dd_dir
  dforge_dir_to _dd_dir "$@" || return
  printf '%s\n' "$_dd_dir"
}

# dforge_self_ignore DIR — give the existing directory DIR a self-ignoring
# .gitignore: nothing under it is ever committed, and the host repository need
# not list it. An existing .gitignore is left as it is. A cloned repository
# controls both names, so neither is written through a symbolic link, and
# noclobber refuses a file that appears between the test and the write.
dforge_self_ignore() {
  local dir=$1
  [ -d "$dir" ] && [ ! -L "$dir" ] && [ ! -e "$dir/.gitignore" ] && [ ! -L "$dir/.gitignore" ] || return 0
  (set -C; printf '*\n' > "$dir/.gitignore") 2>/dev/null || true
}

# dforge_state_ignore [ROOT] — the same for ROOT's state directory, as
# .dforge/sdd/ has.
dforge_state_ignore() {
  local dir
  dir=$(dforge_dir state "${1:-.}") || return
  dforge_self_ignore "$dir"
}

# dforge_dir_rel state|docs [ROOT] — the same directory, relative to ROOT.
dforge_dir_rel() {
  local dir
  dir=$(dforge_dir "$@") || return
  printf '%s\n' "${dir#"${2:-.}"/}"
}

# dforge_legacy_layout [ROOT] — each older path of the checkout at ROOT
# (default: .) that still exists, one per line: dr-superpowers' (before 3.0)
# and dr-forge's (3.x) state directories .superpowers/ and .forge/, docs trees
# docs/superpowers/ and docs/forge/, its git dir's dr-superpowers/ and
# dr-forge/, and the primary checkout's .superpowers/ and .forge/, which hold a
# linked worktree's handoff. It also names ~/.dr-superpowers when that home is
# unmigrated (its config holds a darkmem mapping the new config lacks, or its
# mirror folder still holds a mirror) and ~/.dr-forge while it holds anything.
# dforge reads none of them, so the migrate skill must move them first.
dforge_legacy_layout() {
  local root=${1:-.} gitdir common primary home=${HOME:-}/.dr-superpowers name
  if [ -n "${HOME:-}" ] && {
    { grep -qs '"darkmem"[[:space:]]*:' "$home/config.json" && ! grep -qs '"darkmem"[[:space:]]*:' "${HOME}/.dforge/config.json"; } ||
    [ -n "$(ls -A "$home/mirror" 2>/dev/null)" ]
  }; then printf '%s\n' "$home"; fi
  [ -z "${HOME:-}" ] || [ -z "$(ls -A "$HOME/.dr-forge" 2>/dev/null)" ] || printf '%s\n' "$HOME/.dr-forge"
  for name in .superpowers .forge docs/superpowers docs/forge; do
    [ ! -e "$root/$name" ] || printf '%s\n' "$root/$name"
  done
  gitdir=$(git -C "$root" rev-parse --absolute-git-dir 2>/dev/null) || return 0
  for name in dr-superpowers dr-forge; do
    [ ! -e "$gitdir/$name" ] || printf '%s\n' "$gitdir/$name"
  done
  common=$(git -C "$root" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 0
  [ "$common" != "$gitdir" ] || return 0
  primary=$(plan_primary_root "$root") || return 0
  for name in .superpowers .forge; do
    [ ! -e "$primary/$name" ] || printf '%s\n' "$primary/$name"
  done
  return 0
}

# plan_primary_root [DIR] — the primary checkout's top level for the worktree
# containing DIR (default: the current directory); nothing outside a repository.
# A checkout whose git directory is the common one (a standard, separate-git-dir
# or submodule checkout) is its own primary. A linked worktree's primary is the
# common directory's core.worktree when set (a submodule's), else its parent.
# A linked worktree of a --separate-git-dir repository without core.worktree
# still returns 1: git records no primary path for it.
plan_primary_root() {
  local dir=${1:-.} out gitdir common top
  # One git call answers all three. Without a work tree (a bare repository, or
  # DIR inside the git directory) it prints the first two and then fails.
  # Git for Windows can end a line with a carriage return; the top level is
  # printed as git gave it, as before.
  out=$(git -C "$dir" rev-parse --path-format=absolute --git-common-dir --absolute-git-dir --show-toplevel 2>/dev/null)
  { IFS= read -r common; IFS= read -r gitdir; IFS= read -r top; } <<<"$out"
  common=${common%$'\r'} gitdir=${gitdir%$'\r'}
  [ -n "$common" ] && [ -n "$gitdir" ] || return 1
  if [ "$gitdir" -ef "$common" ]; then
    [ -n "$top" ] || return 1
    printf '%s\n' "$top"
  else
    git -C "$common" rev-parse --show-toplevel 2>/dev/null \
      || git -C "$(dirname "$common")" rev-parse --show-toplevel 2>/dev/null
  fi
}

_LOADED_DFORGE_DIR=${BASH_SOURCE[0]}
