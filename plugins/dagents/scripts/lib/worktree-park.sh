# Sourced. Parking a worktree's state before the worktree goes: every state
# file a removal would lose moves to the primary's removed-worktrees/, and
# moves back when the removal fails. Defines functions only.

_WP_LIB_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=dagents-dir.sh
. "$_WP_LIB_DIR/dagents-dir.sh"

# _wp_files STATE_DIR [PLAN] — the state files, relative to STATE_DIR: every
# file but PLAN's workspace, the worktree record, the self-ignore files and
# locks.
_wp_files() {
  local skip="" list
  [ -d "$1" ] || return 0
  [ -z "${2:-}" ] || skip="sdd/$(basename "$2" .md)"
  # A find that failed listed only part of the state: nothing may be parked from it.
  list=$(cd "$1" && find . -mindepth 1 \( -type f -o -type l \) -print) || return 1
  sed 's#^\./##' <<<"$list" | while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    case $rel in
      sdd/worktree.json|.gitignore|*/.gitignore|*.lock|*.lock/*|*/*.lock/*) continue ;;
    esac
    [ -z "$skip" ] || case $rel in "$skip"/*) continue ;; esac
    printf '%s\n' "$rel"
  done
}

_wp_move() { # _wp_move FROM TO
  mkdir -p -- "$(dirname "$2")" || return 1
  mv -f -- "$1" "$2" 2>/dev/null || { cp -pR -- "$1" "$2" && rm -rf -- "$1"; }
}

# wp_park TOP PRIMARY [PLAN] — move TOP's state files to
# <PRIMARY>/<state>/removed-worktrees/<basename TOP> (-2, -3, … when taken)
# and print "<parked>\t<count>"; with no file to move, "\t0". When a file
# cannot move, print "<parked>\t<count>\tcannot move <file> aside" and return
# 1, leaving the files already moved for wp_restore.
wp_park() {
  local state files home parked name i=2 rel n=0
  state=$(dagents_dir state "$1")
  files=$(_wp_files "$state" "${3:-}") || { printf '\t0\tcannot list the state files in %s\n' "$state"; return 1; }
  if [ -z "$files" ]; then printf '\t0\n'; return 0; fi
  home="$(dagents_dir state "$2")/removed-worktrees"
  mkdir -p -- "$home"
  dagents_self_ignore "$home"
  name=$(basename "$1")
  parked="$home/$name"
  while [ -e "$parked" ]; do parked="$home/$name-$i"; i=$((i + 1)); done
  while IFS= read -r rel; do
    if _wp_move "$state/$rel" "$parked/$rel"; then
      n=$((n + 1))
    else
      # A failed copy's partial file must never replace its original.
      rm -rf -- "${parked:?}/$rel"
      printf '%s\t%d\tcannot move %s aside\n' "$parked" "$n" "$state/$rel"
      return 1
    fi
  done <<<"$files"
  printf '%s\t%d\n' "$parked" "$n"
}

# wp_restore TOP PARKED — move every file under PARKED back into TOP's state
# and remove PARKED; status 1, PARKED kept, when a file cannot move back or
# its original is still in place.
wp_restore() {
  local state rel stuck=""
  [ -n "$2" ] && [ -d "$2" ] || return 0
  state=$(dagents_dir state "$1")
  while IFS= read -r rel; do
    [ -n "$rel" ] || continue
    # An original still in place never finished moving aside, so its parked
    # copy may be partial: it must not replace the original.
    if [ -e "$state/$rel" ] || [ -L "$state/$rel" ]; then stuck=1; continue; fi
    _wp_move "$2/$rel" "$state/$rel" || stuck=1
  done < <(cd "$2" && find . -mindepth 1 \( -type f -o -type l \) -print | sed 's#^\./##')
  [ -z "$stuck" ] || return 1
  rm -rf -- "${2:?}"
}
