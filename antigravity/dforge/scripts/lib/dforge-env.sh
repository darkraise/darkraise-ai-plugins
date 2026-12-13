# Sourced. Reads dforge settings for the shell scripts.

# Scripts and libraries source one another, so one shell names this file
# several times; it loads once for each path it is named by.
[ "${_LOADED_DFORGE_ENV-}" != "${BASH_SOURCE[0]}" ] || return 0

_DFORGE_ENV_DIR="$(cd "${BASH_SOURCE[0]%[/\\]*}" && pwd)"

# dforge_setting KEY DEFAULT - the setting in force (scripts/dforge-config), or
# DEFAULT when the command cannot answer: no Node, an unknown key, or a settings
# file that cannot be read. A setting must never be what fails its caller.
# DFORGE_NO_SETTINGS answers DEFAULT outright, for a test suite that runs
# against the real home directory.
dforge_setting() {
  local value=""
  if [ -z "${DFORGE_NO_SETTINGS:-}" ]; then
    value=$(bash "$_DFORGE_ENV_DIR/../dforge-config" get "$1" 2>/dev/null) || value=""
    value=${value//$'\r'/}
  fi
  [ -n "$value" ] || value=$2
  printf '%s' "$value"
}

_LOADED_DFORGE_ENV=${BASH_SOURCE[0]}
