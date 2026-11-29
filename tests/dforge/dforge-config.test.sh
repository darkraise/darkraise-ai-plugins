#!/usr/bin/env bash
# dforge-config: environment over file over default, set/unset, refusals, and
# and the removal of a key the schema no longer has.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CMD="$HERE/../../plugins/dforge/scripts/dforge-config"
command -v node > /dev/null 2>&1 || { echo "dforge-config tests: node is required but not on PATH" >&2; exit 2; }

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then pass=$((pass + 1))
  else printf 'FAIL - %s\n       got:  [%s]\n       want: [%s]\n' "$1" "$2" "$3"; fail=$((fail + 1)); fi
}

TMP="$(mktemp -d)"
if command -v cygpath > /dev/null 2>&1; then TMP=$(cygpath -m "$TMP"); fi
trap 'rm -rf "$TMP"' EXIT
unset CLAUDE_CONFIG_DIR DFORGE_BUDGET DR_SUPERPOWERS_BUDGET CLAUDE_PROJECT_DIR
fc() { bash "$CMD" "$@" 2> "$TMP/stderr"; }
fresh() { export HOME="$TMP/home-$1"; mkdir -p "$HOME"; FILE="$HOME/.dforge/config.json"; }

# --- the value check lives in the schema module, shared with the cockpit ---
SCHEMA_MJS="$HERE/../../plugins/dforge/config/schema.mjs"
# A module path reaches node as an argument, which Git Bash converts, and is
# imported as a file URL: a bare C:/… specifier reads as a URL scheme.
vv() { node --input-type=module -e "import { pathToFileURL } from 'node:url'; const { isValidValue } = await import(pathToFileURL(process.argv[1]).href); console.log(isValidValue($1, $2))" "$SCHEMA_MJS" 2>&1; }
check "schema exports isValidValue: boolean" "$(vv '{ type: "boolean" }' 'true')" "true"
check "isValidValue: a fraction is not a number setting" "$(vv '{ type: "number", min: 0 }' '1.5')" "false"
check "isValidValue: 0 under a floor means unset" "$(vv '{ type: "number", floor: 1000 }' '0')" "true"
check "isValidValue: under the floor" "$(vv '{ type: "number", floor: 1000 }' '5')" "false"
check "isValidValue: enum member" "$(vv '{ type: "enum", values: ["a"] }' '"a"')" "true"
check "isValidValue: unknown type" "$(vv '{ type: "list" }' '[]')" "false"
check "isValidValue: a list of known names, any case and separator" "$(vv '{ type: "string", values: ["a", "b"] }' '"B, a b"')" "true"
check "isValidValue: an empty list" "$(vv '{ type: "string", values: ["a"] }' '""')" "true"
check "isValidValue: a list naming an unknown name" "$(vv '{ type: "string", values: ["a"] }' '"a,typo"')" "false"

# --- defaults, set, get, unset ---
fresh a
check "default" "$(fc get breakdownRows)" "6"
check "reading a setting does not create the file" "$([ -e "$FILE" ] && echo yes || echo no)" "no"
fc set breakdownRows 8; check "set: exit 0" "$?" "0"
check "set then get" "$(fc get breakdownRows)" "8"
fc set layout compact
check "get --json" "$(fc get --json | node -e 'const v = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(v.breakdownRows, v.layout, v.openAtStart)')" "8 compact true"
fc set breakdownRows 6
check "a default value is not stored" "$(node -e 'console.log(Object.keys(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))).join(","))' "$FILE")" "layout"
fc unset layout
check "unset" "$(fc get layout)" "auto"
fc set darkmemEnabled false
check "a keepDefault key is stored at its default" "$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).darkmemEnabled)' "$FILE")" "false"
fc unset darkmemEnabled

# --- refusals leave the file unchanged ---
before=$(cat "$FILE")
fc set nope 1; check "unknown key: exit 2" "$?" "2"
fc set breakdownRows 500; check "out of range: exit 2" "$?" "2"
fc set layout tiles; check "not an option: exit 2" "$?" "2"
fc set guardAttribution maybe; check "not a boolean: exit 2" "$?" "2"
fc set sections "plan, sesions"; check "a misspelt section: exit 2" "$?" "2"
fc set notifyOn none; check "notifyOn none is a valid list" "$?" "0"
fc unset notifyOn
fc get; check "usage: exit 2" "$?" "2"
fc get constructor; check "an inherited name is unknown: exit 2" "$?" "2"
fc unset toString; check "unset of an inherited name: exit 2" "$?" "2"
check "refusals change nothing" "$(cat "$FILE")" "$before"

# --- environment over file ---
fc set handoffTokens 300000
check "file value" "$(fc get handoffTokens)" "300000"
check "DFORGE_BUDGET wins" "$(DFORGE_BUDGET=400000 fc get handoffTokens)" "400000"
check "the pre-2.0 DR_SUPERPOWERS_BUDGET is not read" "$(DR_SUPERPOWERS_BUDGET=450000 fc get handoffTokens)" "300000"
check "an invalid override is ignored" "$(DFORGE_BUDGET=junk fc get handoffTokens)" "300000"
check "and warned about" "$(grep -c 'DFORGE_BUDGET' "$TMP/stderr")" "1"
check "an exponent override is ignored" "$(DFORGE_BUDGET=1e6 fc get handoffTokens)" "300000"

# --- a file that is not JSON is refused, not overwritten ---
printf 'not json' > "$FILE"
fc set breakdownRows 8; check "bad file: exit 1" "$?" "1"
check "bad file kept" "$(cat "$FILE")" "not json"

# --- the darkmem mapping, and a key the schema no longer has ---
fresh b
mkdir -p "$HOME/.dforge"
DM='{"url":"http://d.test","api_key_env":"DM_KEY","repos":{"/r":{"project":"p"}}}'
printf '{"layout":"compact","codexLane":true,"darkmem":%s}\n' "$DM" > "$FILE"
fc set breakdownRows 8
fc unset breakdownRows
fc set notifyDetail brief
check "set and unset keep the darkmem mapping whole" "$(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).darkmem))' "$FILE")" "$DM"
fc unset codexLane; check "unset of a removed setting: exit 0" "$?" "0"
check "unset removes a key the schema no longer has" "$(node -e 'console.log(Object.keys(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))).join(","))' "$FILE")" "layout,darkmem,notifyDetail"
fc unset codexLane; check "unset of a key the file lacks and the schema does not have: exit 2" "$?" "2"
fc unset darkmem; check "unset of darkmem is refused: exit 2" "$?" "2"
check "the darkmem mapping survives the refusal" "$(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).darkmem))' "$FILE")" "$DM"
fc get codexLane; check "get of a removed setting is still refused: exit 2" "$?" "2"
fc get warnAt; check "warnAt is no longer a setting: exit 2" "$?" "2"

# --- the workflow line leaves out what an auto run makes inert ---
fresh wl
fc set designApproval whole
fc set specReview false
check "workflow: nothing under the default autoRun=on" "$(fc workflow)" ""
fc set autoRun ask
check "workflow: both back under autoRun=ask" "$(fc workflow)" "dforge settings in force (each replaces the matching question or default in the skills): autoRun=ask; designApproval=whole; specReview=false"
fc set autoRun off
check "workflow: both stay under autoRun=off" "$(fc workflow)" "dforge settings in force (each replaces the matching question or default in the skills): autoRun=off; designApproval=whole; specReview=false"
fresh codexwf
fc set designApproval whole >/dev/null; fc set specReview false >/dev/null
check "workflow --host codex keeps overrides under autoRun=on" "$(fc workflow --host codex)" \
  "dforge settings in force (each replaces the matching question or default in the skills): designApproval=whole; specReview=false"
check "workflow on Claude still leaves them out" "$(fc workflow)" ""

# --- two setters at once: both keys land ---
# Each setter holds its read of config.json for 300 ms, so without a lock both
# read the same file and the later rename drops the other's key.
fresh race
mkdir -p "$HOME/.dforge"
printf '{}\n' > "$FILE"
slow_set() { # slow_set KEY VALUE
  node --input-type=module -e '
    import fs from "node:fs";
    import { pathToFileURL } from "node:url";
    const { main } = await import(pathToFileURL(process.argv[1]).href);
    const read = fs.readFileSync;
    fs.readFileSync = function (file, ...rest) {
      const data = read.call(this, file, ...rest);
      if (String(file).endsWith("config.json")) { const until = Date.now() + 300; while (Date.now() < until); }
      return data;
    };
    process.exitCode = main(["set", process.argv[2], process.argv[3]]);
  ' "$HERE/../../plugins/dforge/scripts/lib/dforge-config.mjs" "$1" "$2" > /dev/null 2>&1
}
slow_set notifyAfter 120 &
p1=$!
slow_set finishAction merge &
p2=$!
wait "$p1" "$p2"
check "concurrent setters: both keys kept" "$(fc get notifyAfter) $(fc get finishAction)" "120 merge"

# --- run through a symbolic link to the scripts directory, it still runs ---
fresh linked
ln -s "$(cd "$HERE/../../plugins/dforge/scripts" && pwd)" "$TMP/linked-scripts"
check "through a linked directory: get answers" "$(node "$TMP/linked-scripts/lib/dforge-config.mjs" get breakdownRows 2>&1)" "6"

# --- the workflow keys: defaults and refusals ---
fresh w
check "workflow keys: defaults" "$(fc get --json | node -e 'const v = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log([v.handoffMode, v.codexReview, v.worktree, v.processBias, v.designApproval, v.specReview, v.questionStyle, v.finishAction, v.autoRun, v.fastMode].join(" "))')" \
  "strict false ask standard sections true single ask on ask"
# Each key: its default, a value it accepts, and one it refuses.
while read -r key default valid invalid; do
  fresh "m-$key"
  check "$key: default" "$(fc get "$key")" "$default"
  fc set "$key" "$valid"; check "$key: a valid value: exit 0" "$?" "0"
  check "$key: the value is read back" "$(fc get "$key")" "$valid"
  fc set "$key" "$invalid"; check "$key: an invalid value: exit 2" "$?" "2"
  check "$key: a refusal keeps the value" "$(fc get "$key")" "$valid"
done <<'ROWS'
handoffMode strict relaxed loose
codexReview false true 0
agyReview false true maybe
decisionApi off shadow maybe
decisionConfidence 85 90 100
apiBudgetAnthropic 0 25 1001
apiBudgetOpenai 0 25 1001
apiBudgetAgentRouter 0 25 1001
keepWarm 50 4 60
lensCap 5 2 10
lensMinorFrom 20 10 501
autoRun on ask maybe
worktree ask always sometimes
processBias standard heavier heavy
designApproval sections whole none
specReview true false no
questionStyle single batched many
fastMode ask always sometimes
finishAction ask merge discard
documentStore darkmem local remote
progressSource darkmem local remote
ROWS
check "agyReview: follows codexReview, labelled Agy reviews, off by default, enforced by script" \
  "$(node --input-type=module -e "import { pathToFileURL } from 'node:url'; const { default: schema } = await import(pathToFileURL(process.argv[1]).href); const keys = Object.keys(schema); console.log([keys[keys.indexOf('codexReview') + 1], schema.agyReview?.label, schema.agyReview?.default, schema.agyReview?.enforcedBy, schema.agyReview?.group, 'agyLane' in schema].join(' | '))" "$(cd "$HERE/../../plugins/dforge/config" && pwd)/schema.mjs")" \
  'agyReview | Agy reviews | false | script | Workflow | false'
fresh ar-off
fc set autoRun off; check "autoRun: off is accepted" "$?" "0"
check "autoRun: off is read back" "$(fc get autoRun)" "off"

fresh lens-env
check "lensCap: the environment wins" "$(DFORGE_LENS_CAP=1 fc get lensCap)" "1"
check "lensMinorFrom: the environment wins" "$(DFORGE_LENS_MINOR_FROM=0 fc get lensMinorFrom)" "0"

# --- Claude's own settings file: one key changed, everything else kept ---
fresh k
keys() { node -e 'console.log(Object.keys(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))).join(","))' "$1"; }
at() { node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]]))' "$1" "$2"; }
mkdir -p "$HOME/.claude"
CS="$HOME/.claude/settings.json"
check "claude: defaults with no file" "$(fc get autoCompactWindow) $(fc get autoCompactEnabled)" "0 true"
printf '%s\n' '{"permissions":{"allow":["Bash(ls:*)"]},"autoCompactWindow":650000,"hooks":{}}' > "$CS"
check "claude: read from the settings file" "$(fc get autoCompactWindow)" "650000"
fc set autoCompactWindow 800000; check "claude set: exit 0" "$?" "0"
check "claude set: the value" "$(at "$CS" autoCompactWindow)" "800000"
check "claude set: every other key and the order kept" "$(keys "$CS")" "permissions,autoCompactWindow,hooks"
check "claude set: the permissions untouched" "$(at "$CS" permissions)" '{"allow":["Bash(ls:*)"]}'
check "claude set: nothing in the dforge file" "$([ -e "$FILE" ] && keys "$FILE" || echo "")" ""
fc set autoCompactWindow 50000; check "claude: below the floor: exit 2" "$?" "2"
fc set autoCompactWindow 1050000; check "claude: above the maximum: exit 2" "$?" "2"
check "claude: a refusal changes nothing" "$(at "$CS" autoCompactWindow)" "800000"
fc set autoCompactEnabled false
check "claude: a new key goes last" "$(keys "$CS")" "permissions,autoCompactWindow,hooks,autoCompactEnabled"
fc set autoCompactEnabled true
check "claude: the default boolean is written, not dropped" "$(at "$CS" autoCompactEnabled)" "true"
fc set autoCompactWindow 0
check "claude: 0 removes the key" "$(keys "$CS")" "permissions,hooks,autoCompactEnabled"
fc unset autoCompactEnabled
check "claude: unset removes the key" "$(keys "$CS")" "permissions,hooks"
check "claude: get --json carries both" "$(fc get --json | node -e 'const v = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(v.autoCompactWindow, v.autoCompactEnabled, v.breakdownRows)')" "0 true 6"

# A file that cannot be parsed is never replaced, and the dforge keys still resolve.
printf 'not json' > "$CS"
fc set autoCompactWindow 800000; check "claude: an unparseable file: exit 1" "$?" "1"
check "claude: an unparseable file is left byte-identical" "$(cat "$CS")" "not json"
check "claude: the file is named" "$(grep -c 'settings.json is not valid JSON' "$TMP/stderr")" "1"
check "claude: dforge keys still resolve" "$(fc get breakdownRows)" "6"
check "claude: the unreadable file reads as the default" "$(fc get autoCompactWindow)" "0"
rm -f "$CS"
fc set autoCompactWindow 800000
check "claude: a missing file is created with the one key" "$(tr -d ' \n' < "$CS")" '{"autoCompactWindow":800000}'
check "claude: no temporary file left" "$(ls "$HOME/.claude" | grep -c '\.tmp$')" "0"

# CLAUDE_CONFIG_DIR names the file.
mkdir -p "$TMP/alt-k"
printf '%s\n' '{"model":"opus"}' > "$TMP/alt-k/settings.json"
CLAUDE_CONFIG_DIR="$TMP/alt-k" fc set autoCompactWindow 500000
check "claude: CLAUDE_CONFIG_DIR is written" "$(keys "$TMP/alt-k/settings.json")" "model,autoCompactWindow"
check "claude: the home file is left alone" "$(at "$CS" autoCompactWindow)" "800000"

# A symlinked settings file stays a symlink, and its mode is kept. Neither holds on Windows.
if ! command -v cygpath > /dev/null 2>&1; then
  mkdir -p "$TMP/dotfiles"
  printf '%s\n' '{"model":"opus"}' > "$TMP/dotfiles/settings.json"
  chmod 600 "$TMP/dotfiles/settings.json"
  rm -f "$CS"; ln -s "$TMP/dotfiles/settings.json" "$CS"
  fc set autoCompactWindow 700000
  check "claude: a symlink stays a symlink" "$([ -L "$CS" ] && echo yes || echo no)" "yes"
  check "claude: the real file is written" "$(keys "$TMP/dotfiles/settings.json")" "model,autoCompactWindow"
  check "claude: the mode is kept" "$(node -e 'console.log((require("fs").statSync(process.argv[1]).mode & 0o777).toString(8))' "$TMP/dotfiles/settings.json")" "600"
  # A link whose destination does not exist yet is written through, not replaced.
  rm -f "$CS"; ln -s "$TMP/dotfiles/later.json" "$CS"
  fc set autoCompactWindow 600000
  check "claude: a dangling symlink stays a symlink" "$([ -L "$CS" ] && echo yes || echo no)" "yes"
  check "claude: its destination is created" "$(tr -d ' \n' < "$TMP/dotfiles/later.json")" '{"autoCompactWindow":600000}'
  # A dangling chain is followed to its end: no link in it is replaced by a file.
  rm -f "$CS"; ln -s "$TMP/dotfiles/end.json" "$TMP/dotfiles/hop.json"; ln -s "$TMP/dotfiles/hop.json" "$CS"
  fc set autoCompactWindow 550000
  check "claude: a dangling chain: the first link stays" "$([ -L "$CS" ] && echo yes || echo no)" "yes"
  check "claude: a dangling chain: the middle link stays" "$([ -L "$TMP/dotfiles/hop.json" ] && echo yes || echo no)" "yes"
  check "claude: a dangling chain: its end is created" "$(tr -d ' \n' < "$TMP/dotfiles/end.json" 2>/dev/null)" '{"autoCompactWindow":550000}'
  # A dangling chain of exactly 40 links, the most the loop allows, is still
  # followed: the 40th hop lands on the chain's final path.
  mkdir -p "$TMP/chain40"
  rm -f "$CS"; ln -s "$TMP/chain40/end.json" "$TMP/chain40/link39"
  for n in $(seq 38 -1 1); do ln -s "$TMP/chain40/link$((n + 1))" "$TMP/chain40/link$n"; done
  ln -s "$TMP/chain40/link1" "$CS"
  fc set autoCompactWindow 540000; check "claude: a 40-link dangling chain: exit 0" "$?" "0"
  check "claude: a 40-link dangling chain: its end is created" "$(tr -d ' \n' < "$TMP/chain40/end.json" 2>/dev/null)" '{"autoCompactWindow":540000}'
  check "claude: a 40-link dangling chain: the last link stays" "$([ -L "$TMP/chain40/link39" ] && echo yes || echo no)" "yes"
  # One link more is refused, and nothing is created at the chain's end. On
  # Linux the kernel's own 40-link limit refuses it (ELOOP) before the cap.
  mkdir -p "$TMP/chain41"
  rm -f "$CS"; ln -s "$TMP/chain41/end.json" "$TMP/chain41/link40"
  for n in $(seq 39 -1 1); do ln -s "$TMP/chain41/link$((n + 1))" "$TMP/chain41/link$n"; done
  ln -s "$TMP/chain41/link1" "$CS"
  fc set autoCompactWindow 530000; check "claude: a 41-link dangling chain: exit 1" "$?" "1"
  check "claude: a 41-link dangling chain: the refusal names the links" "$(grep -c 'symbolic links' "$TMP/stderr")" "1"
  check "claude: a 41-link dangling chain: nothing is created at its end" "$([ -e "$TMP/chain41/end.json" ] && echo yes || echo no)" "no"
  # The cap itself, reached by making realpath report the chain as missing, as
  # a system whose kernel allows longer chains would: the loop refuses it.
  capped=$(DFORGE_CONFIG_MJS="$HERE/../../plugins/dforge/scripts/lib/dforge-config.mjs" node --input-type=module -e '
    import fs from "node:fs";
    import { pathToFileURL } from "node:url";
    const { main } = await import(pathToFileURL(process.env.DFORGE_CONFIG_MJS).href);
    // After the import: the module loader resolves paths with realpathSync too.
    fs.realpathSync = () => { throw Object.assign(new Error("ENOENT: realpath stubbed"), { code: "ENOENT" }); };
    process.exitCode = main(["set", "autoCompactWindow", "520000"]);
  ' 2>&1; printf 'exit %s\n' "$?")
  check "claude: the hop cap refuses a 41-link chain" "$(grep -c -e 'more than 40 symbolic links' -e '^exit 1$' <<<"$capped")" "2"
  check "claude: the hop cap creates nothing at the chain's end" "$([ -e "$TMP/chain41/end.json" ] && echo yes || echo no)" "no"
fi

# As root, a rewrite keeps the file's owner and group: the temporary file is
# created by root and would otherwise hand a user's settings file to root.
if [ "$(id -u)" = 0 ] && ! command -v cygpath > /dev/null 2>&1; then
  mkdir -p "$TMP/alt-o"
  printf '%s\n' '{"model":"opus"}' > "$TMP/alt-o/settings.json"
  chown 4321:4322 "$TMP/alt-o/settings.json"
  CLAUDE_CONFIG_DIR="$TMP/alt-o" fc set autoCompactWindow 500000
  check "claude: as root, the value is written" "$(at "$TMP/alt-o/settings.json" autoCompactWindow)" "500000"
  check "claude: as root, the owner and group are kept" "$(node -e 'const s = require("fs").statSync(process.argv[1]); console.log(s.uid + ":" + s.gid)' "$TMP/alt-o/settings.json")" "4321:4322"
else
  echo "skip - the owner is kept when root writes (not running as root)"
fi

# claude-restore puts back what /model and /effort save, and touches nothing else.
mkdir -p "$TMP/alt-r"
RS="$TMP/alt-r/settings.json"
printf '%s\n' '{"permissions":{"allow":[]},"model":"sonnet","modelSettings":{"claude-sonnet-5-5":{"effortLevel":"high"}},"hooks":{}}' > "$RS"
CLAUDE_CONFIG_DIR="$TMP/alt-r" fc claude-restore '{"model":"opus[1m]","modelSettings":null}'
check "claude-restore: exit 0" "$?" "0"
check "claude-restore: the model is put back" "$(at "$RS" model)" '"opus[1m]"'
check "claude-restore: null removes a key, the others keep their order" "$(keys "$RS")" "permissions,model,hooks"
CLAUDE_CONFIG_DIR="$TMP/alt-r" fc claude-restore '{"model":null,"modelSettings":{"claude-opus-5-5":{"effortLevel":"max"}}}'
check "claude-restore: an object value is written" "$(at "$RS" modelSettings)" '{"claude-opus-5-5":{"effortLevel":"max"}}'
check "claude-restore: the model removed" "$(keys "$RS")" "permissions,hooks,modelSettings"
before=$(cat "$RS")
CLAUDE_CONFIG_DIR="$TMP/alt-r" fc claude-restore '{"permissions":null}'; check "claude-restore: another key: exit 2" "$?" "2"
CLAUDE_CONFIG_DIR="$TMP/alt-r" fc claude-restore '["model"]'; check "claude-restore: not an object: exit 2" "$?" "2"
CLAUDE_CONFIG_DIR="$TMP/alt-r" fc claude-restore 'nope'; check "claude-restore: not JSON: exit 2" "$?" "2"
check "claude-restore: a refusal changes nothing" "$(cat "$RS")" "$before"

# Each Claude key: its default, a value it accepts, and one it refuses.
while read -r key default valid invalid; do
  fresh "m-$key"
  check "$key: default" "$(fc get "$key")" "$default"
  fc set "$key" "$valid"; check "$key: a valid value: exit 0" "$?" "0"
  check "$key: the value is read back" "$(fc get "$key")" "$valid"
  fc set "$key" "$invalid"; check "$key: an invalid value: exit 2" "$?" "2"
  check "$key: a refusal keeps the value" "$(fc get "$key")" "$valid"
done <<'ROWS'
autoCompactWindow 0 100000 99999
autoCompactEnabled true false maybe
ROWS

# --- the workflow line: the skill-enforced keys that differ from their defaults ---
fresh x
check "workflow: nothing at the defaults" "$(fc workflow)" ""
fresh stale-lane; mkdir -p "$HOME/.dforge"; printf '%s\n' '{"codexLane":false}' > "$FILE"
check "a stored codexLane resolves without an error" "$(fc get --json >/dev/null; echo $?)" "0"
fresh w
fc workflow > /dev/null; check "workflow: exit 0" "$?" "0"
fc set processBias lighter; fc set worktree always; fc set codexReview true; fc set finishAction merge
check "workflow: only skill keys, in schema order" "$(fc workflow)" \
  "dforge settings in force (each replaces the matching question or default in the skills): worktree=always; processBias=lighter"
fc workflow extra; check "workflow takes no argument: exit 2" "$?" "2"

# --- dforge_setting: the value in force, or the default when the command cannot answer ---
. "$HERE/../../plugins/dforge/scripts/lib/dforge-env.sh"
check "dforge_setting reads the file" "$(dforge_setting worktree ask)" "always"
check "dforge_setting: an unknown key gives the default" "$(dforge_setting nope fallback)" "fallback"
printf 'not json' > "$FILE"
check "dforge_setting: a broken file gives the default" "$(dforge_setting worktree ask)" "ask"
dforge_setting worktree ask > /dev/null; check "dforge_setting never fails" "$?" "0"
fresh y
check "dforge_setting: a first read answers the default" "$(dforge_setting worktree ask)" "ask"
check "dforge_setting: a read never creates the settings file" "$([ -e "$FILE" ] && echo created || echo absent)" "absent"
fc set worktree never
check "DFORGE_NO_SETTINGS answers the default" "$(DFORGE_NO_SETTINGS=1 dforge_setting worktree ask)" "ask"
# A command that fails is never read for what it printed, with or without
# pipefail, and a caller under set -e and pipefail survives the failure.
mkdir -p "$TMP/fake/lib"
printf '#!/usr/bin/env bash\nprintf partial\nexit 1\n' > "$TMP/fake/dforge-config"
check "dforge_setting: a failed command's output is not used" "$(set +o pipefail; _DFORGE_ENV_DIR="$TMP/fake/lib"; dforge_setting worktree ask)" "ask"
check "dforge_setting: a set -e pipefail caller survives a failure" "$(set -eo pipefail; _DFORGE_ENV_DIR="$TMP/fake/lib"; dforge_setting worktree ask > /dev/null; echo survived)" "survived"
# Git Bash with path conversion off hands node the module path as written.
check "the command runs with path conversion off" "$(MSYS_NO_PATHCONV=1 fc get worktree)" "never"
# A number setting is a whole number.
fc set notifyAfter 5.5; check "a fraction: exit 2" "$?" "2"
# finishTimeout is retired: a value left in the file is ignored, and naming it is an error.
fresh retired
mkdir -p "$HOME/.dforge"
printf '{"finishAction":"merge","finishTimeout":45}\n' > "$FILE"
check "retired finishTimeout: get --json reads the rest" "$(fc get --json | node -e 'const v = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(v.finishAction + " " + ("finishTimeout" in v))')" "merge false"
fc get finishTimeout > /dev/null 2>&1; check "retired finishTimeout: get exits 2" "$?" "2"
check "finishAction: the title and description" "$(node --input-type=module -e "import { pathToFileURL } from 'node:url'; const { default: schema } = await import(pathToFileURL(process.argv[1]).href); console.log(schema.finishAction.title + ' | ' + schema.finishAction.description)" "$(cd "$HERE/../../plugins/dforge/config" && pwd)/schema.mjs")" 'When the work is done | ask asks before the first task. merge, pr or keep skips the question and runs that action as soon as the final review is clean; wait skips it and shows the finish menu then.'
fc set breakdownRows 7.5; check "a fraction of an older key: exit 2" "$?" "2"

# --- claude-restore takes effortLevel; drop-snapshot removes one session's snapshot (row 60) ---
fresh snapshot
mkdir -p "$HOME/.claude"
printf '%s\n' '{"model":"sonnet"}' > "$HOME/.claude/settings.json"
fc claude-restore '{"model":"opus[1m]","modelSettings":null,"effortLevel":"high"}'; check "claude-restore takes effortLevel: exit 0" "$?" "0"
check "claude-restore takes effortLevel: written" "$(at "$HOME/.claude/settings.json" effortLevel)" '"high"'
printf '%s\n' '{"model":"sonnet","effortLevel":"low"}' > "$HOME/.claude/settings.json"
fc claude-restore '{"effortLevel":null}'; check "claude-restore: a null effortLevel removes it" "$?:$(keys "$HOME/.claude/settings.json")" "0:model"
SNAPS="$HOME/.claude/dforge/sessions/saved-defaults"
mkdir -p "$SNAPS"
printf '{}\n' > "$SNAPS/sess-0.json"
printf '{}\n' > "$SNAPS/sess-9.json"
fc drop-snapshot 'sess/0'; check "drop-snapshot: exit 0" "$?" "0"
check "drop-snapshot: only that session's snapshot is gone, its id sanitised" "$(ls "$SNAPS" | tr '\n' ' ')" "sess-9.json "
fc drop-snapshot sess-0; check "drop-snapshot: a missing snapshot: exit 0" "$?" "0"
fc drop-snapshot; check "drop-snapshot: no session: exit 2" "$?" "2"

fresh broken
mkdir -p "$(dirname "$FILE")" && printf '{"layout": "full",}' > "$FILE"
# Node names the file in its platform's own form: backslashes on Windows.
SHOWN_FILE=$FILE
if command -v cygpath > /dev/null 2>&1; then SHOWN_FILE=$(cygpath -w "$FILE"); fi
check "workflow: a broken file prints the problem line" "$(fc workflow)" "dforge: $SHOWN_FILE is not a JSON object; every setting reads its default and notifyOn reads none until it parses"

fresh resolver
mkdir -p "$(dirname "$FILE")" && printf '{"notifyOn": "off", "sections": "plan,unknown"}' > "$FILE"
check "an invalid notifyOn reads none" "$(fc get notifyOn)" "none"
check "a mixed list keeps its known names" "$(fc get sections)" "plan"
fresh claudelock
mkdir -p "$HOME/.claude" && printf '{}' > "$HOME/.claude/settings.json"
# The delay holds each writer between its read and its write, so two unlocked
# writers always both read {} and the second rename drops the first key.
DFORGE_CLAUDE_WRITE_DELAY_MS=1500 fc set autoCompactWindow 700000 & DFORGE_CLAUDE_WRITE_DELAY_MS=1500 fc set autoCompactEnabled false & wait
check "two concurrent Claude-key writes both persist" "$(jq -c '{autoCompactWindow, autoCompactEnabled}' "$HOME/.claude/settings.json")" '{"autoCompactWindow":700000,"autoCompactEnabled":false}'

# --- API keys: key-set reads stdin, key-status prints only the tail ---
fresh keys
KEYS="$HOME/.dforge/api-keys.json"
check "key-status with no file: every key unset" "$(fc key-status | tr -d '\r')" '{"anthropic":null,"openai":null,"agentrouter":null}'
printf 'sk-test-SENTINEL-wxyz\n' | fc key-set openai; check "key-set: exit 0" "$?" "0"
check "key-set: the key is saved, its newline trimmed" "$(jq -r .openai "$KEYS" | tr -d '\r')" "sk-test-SENTINEL-wxyz"
check "key-status: only the last four characters" "$(fc key-status | tr -d '\r')" '{"anthropic":null,"openai":"…wxyz","agentrouter":null}'
if [ "$(uname -s | cut -c1-5)" != MINGW ] && [ "$(uname -s | cut -c1-4)" != MSYS ]; then
  check "key-set: the file is the owner's alone" "$(stat -c '%a' "$KEYS" 2>/dev/null || stat -f '%Lp' "$KEYS")" "600"
fi
printf 'two words' | fc key-set anthropic; check "key-set: a key with a space is refused" "$?" "2"
lacks_text=$(cat "$TMP/stderr")
case "$lacks_text" in *"two words"*) check "the refusal never repeats the text" "[$lacks_text]" "no text" ;; *) check "the refusal never repeats the text" yes yes ;; esac
printf 'x' | fc key-set vendor; check "key-set: an unknown budget is refused" "$?" "2"
printf '' | fc key-set openai
check "key-set: an empty key removes it" "$(jq -c . "$KEYS" | tr -d '\r')" '{}'
check "key-set leaves config.json alone" "$([ -e "$FILE" ] && echo yes || echo no)" "no"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
