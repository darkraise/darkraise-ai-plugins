#!/usr/bin/env bash
# lib/session-live.sh: a session is live while its cockpit beats, or, with no
# cockpit, while its transcript is written; gone otherwise, with a reason;
# surely dead only on stronger evidence (session_dead).
set -uo pipefail
unset CLAUDE_CONFIG_DIR CLAUDE_PROJECT_DIR CLAUDE_CODE_SESSION_ID

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$HERE/../../plugins/dforge/scripts/lib/session-live.sh"

pass=0 fail=0
check() { # check <name> <got> <want>
  if [ "$2" = "$3" ]; then printf 'ok   - %s\n' "$1"; pass=$((pass + 1))
  else printf 'FAIL - %s\n       want: [%s]\n       got:  [%s]\n' "$1" "$3" "$2"; fail=$((fail + 1)); fi
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export HOME="$TMP/home"
mkdir -p "$HOME/.claude/dforge/sessions/cockpit" "$HOME/.claude/dforge/sessions/by-id" "$HOME/.claude/projects/p"

# ago SECONDS: that long ago as touch -t reads it, from GNU or BSD date.
ago() { local t=$(( $(date +%s) - $1 )); date -d "@$t" +%Y%m%d%H%M.%S 2>/dev/null || date -r "$t" +%Y%m%d%H%M.%S; }
beat() { printf '%s\n' "$2" > "$HOME/.claude/dforge/sessions/cockpit/$1"; } # beat <session> <epoch>
transcript() { # transcript <session> [seconds ago]
  local tp="$HOME/.claude/projects/p/$1.jsonl"
  printf '{}\n' > "$tp"
  printf '{"transcript_path":"%s"}\n' "$tp" > "$HOME/.claude/dforge/sessions/by-id/$1.json"
  [ -z "${2:-}" ] || touch -t "$(ago "$2")" "$tp"
}
gone() { session_gone "$1"; printf '%s|%s' "$?" "$SESSION_GONE_REASON"; } # gone <session>: status|reason

# beat_fresh_is_live
beat s-fresh "$(date +%s)"
check "beat_fresh_is_live" "$(gone s-fresh)" "1|"

# beat_old_is_gone
beat s-old $(( $(date +%s) - AR_BEAT_SECONDS - 60 ))
out=$(gone s-old)
check "beat_old_is_gone: status" "${out%%|*}" "0"
check "beat_old_is_gone: reason" "$(case ${out#*|} in 'beat '*' old') echo beat ;; *) echo "${out#*|}" ;; esac)" "beat"
check "beat_old_is_gone: the age" "${out#*|}" "beat 4m old"

# no_beat_idle_transcript_is_gone
transcript s-idle $(( (AR_STALE_MINUTES + 1) * 60 ))
out=$(gone s-idle)
check "no_beat_idle_transcript_is_gone: status" "${out%%|*}" "0"
check "no_beat_idle_transcript_is_gone: reason" "${out#*|}" "no beat, transcript idle 1h"
transcript s-busy
check "no_beat_idle_transcript_is_gone: a fresh transcript is live" "$(gone s-busy)" "1|"

# no_beat_missing_transcript_is_gone
out=$(gone s-none)
check "no_beat_missing_transcript_is_gone: status" "${out%%|*}" "0"
check "no session is gone" "$(gone '' | cut -d'|' -f1)" "0"

# a beat file outranks the transcript: a fresh transcript with an old beat is gone
transcript s-old
check "an old beat outranks a fresh transcript" "$(gone s-old | cut -d'|' -f1)" "0"

# session_dead: surely dead, never on an unreadable beat
dead() { session_dead "$@"; printf '%s|%s' "$?" "$SESSION_GONE_REASON"; } # dead <session> [run file]: status|reason
now=$(date +%s)
beat d-29m $(( now - 29 * 60 ))
check "session_dead: a beat 29 min old is not dead" "$(dead d-29m | cut -d'|' -f1)" "1"
beat d-30m $(( now - 30 * 60 ))
check "session_dead: a beat 30 min old is dead" "$(dead d-30m)" "0|beat 30m old"
beat d-181s $(( now - 181 ))
check "session_dead: a beat 181 s old is gone, not dead" "$(dead d-181s | cut -d'|' -f1)" "1"
beat d-abc abc
check "session_dead: an unreadable beat is never dead" "$(dead d-abc | cut -d'|' -f1)" "1"
printf '%s\nended %s\n' "$now" $(( now - 4 * 60 )) > "$HOME/.claude/dforge/sessions/cockpit/d-end4"
check "session_dead: ended 4 min ago with a fresh beat is not dead" "$(dead d-end4 | cut -d'|' -f1)" "1"
printf '%s\nended %s\n' $(( now - 5 * 60 )) $(( now - 5 * 60 )) > "$HOME/.claude/dforge/sessions/cockpit/d-end5"
check "session_dead: ended 5 min ago is dead" "$(dead d-end5)" "0|ended"
transcript d-idle $(( 61 * 60 ))
check "session_dead: no beat, transcript idle 61 min is dead" "$(dead d-idle)" "0|no beat, transcript idle 1h"
run="$TMP/run.json"
printf '{}\n' > "$run"
touch -t "$(ago $(( 5 * 60 )))" "$run"
check "session_dead: no beat, no transcript, a run file 5 min old is not dead" "$(dead d-none "$run" | cut -d'|' -f1)" "1"
touch -t "$(ago $(( 25 * 3600 )))" "$run"
check "session_dead: no beat, no transcript, a run file 25 h old is dead" "$(dead d-none "$run")" "0|orphan run file"
check "session_dead: the orphan rule needs the run file" "$(dead d-none | cut -d'|' -f1)" "1"
check "session_dead: no session is dead" "$(dead '')" "0|no session"

# V5: a Codex session never beats; its rollout's last write is its liveness
# signal, read against max(240, ceil((heavyRunWait + 3720) / 60)) minutes.
unset CODEX_HOME DFORGE_NO_SETTINGS
CID=01a26311-86ea-7981-be5e-5a68b06793e1
rollout() { # rollout <Y/M/D> <minutes ago> [id] [codex home]
  local f="${4:-$HOME/.codex}/sessions/$1/rollout-2026-12-10T00-00-00-${3:-$CID}.jsonl"
  mkdir -p "${f%/*}"
  printf '{}\n' > "$f"
  touch -t "$(ago $(( $2 * 60 )))" "$f"
}
codex() { printf '%s / %s' "$(gone "codex-$CID")" "$(dead "codex-$CID" "$@")"; } # codex [run file]

# A1: an idle Codex rollout reads gone
rollout 2026/12/10 241
check "A1: a rollout idle 241 min is gone and dead" "$(codex)" "0|no beat, rollout idle 4h / 0|no beat, rollout idle 4h"
rm -rf "$HOME/.codex"
rollout 2026/12/10 241 "$CID" "$TMP/elsewhere"
check "A1: CODEX_HOME names the sessions tree" "$(CODEX_HOME="$TMP/elsewhere" codex)" "0|no beat, rollout idle 4h / 0|no beat, rollout idle 4h"

# A2: a 90-minute rollout and a missing one read live
rollout 2026/12/10 90
check "A2: a rollout written 90 min ago is live" "$(codex)" "1| / 1|"
rollout 2026/12/09 600
check "A2: the newest day directory decides" "$(codex)" "1| / 1|"
rm -rf "$HOME/.codex"
rollout 2026/12/11 600 01a26311-0000-0000-0000-000000000000
touch -t "$(ago $(( 25 * 3600 )))" "$run"
check "A2: no rollout is live; dead only by the orphan rule" "$(codex "$run")" "1| / 0|orphan run file"
touch -t "$(ago 3600)" "$run"
check "A2: no rollout and a fresh run file" "$(codex "$run")" "1| / 1|"
for d in 01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31; do
  mkdir -p "$HOME/.codex/sessions/2027/01/$d"
done
rollout 2026/12/10 600
check "A2: a rollout past the newest 31 day directories is not found" "$(codex)" "1| / 1|"
rm -rf "$HOME/.codex"

# A3: the bound follows heavyRunWait
bash "$HERE/../../plugins/dforge/scripts/dforge-config" set heavyRunWait 14400 >/dev/null
rollout 2026/12/10 300
check "A3: idle 300 min under a 302 min bound is live" "$(codex)" "1| / 1|"
rollout 2026/12/10 303
check "A3: idle 303 min under a 302 min bound is gone" "$(codex)" "0|no beat, rollout idle 5h / 0|no beat, rollout idle 5h"
check "A3: a shell reads the bound once" "$(session_codex_idle_bound; echo "$_SESSION_CODEX_IDLE_MINUTES"; bash "$HERE/../../plugins/dforge/scripts/dforge-config" set heavyRunWait 3600 >/dev/null; session_codex_idle_bound; echo "$_SESSION_CODEX_IDLE_MINUTES"; bash "$HERE/../../plugins/dforge/scripts/dforge-config" set heavyRunWait 14400 >/dev/null)" "$(printf '302\n302')"

# A4: a non-terminal native run keeps its thread live
rollout 2026/12/10 600
state="$HOME/.dforge/codex-runs/k/r1/state.json"
mkdir -p "${state%/*}"
printf '{"threadId":"%s","status":"waiting"}\n' "$CID" > "$state"
check "A4: a waiting native run keeps its thread live" "$(codex)" "1| / 1|"
printf '{"threadId":"%s","status":"complete"}\n' "$CID" > "$state"
check "A4: a complete native run does not" "$(codex)" "0|no beat, rollout idle 10h / 0|no beat, rollout idle 10h"
printf '{"threadId":"%s","status":"stopped"}\n' "$CID" > "$state"
check "A4: a stopped native run does not" "$(gone "codex-$CID")" "0|no beat, rollout idle 10h"
printf '{"threadId":"another-thread","status":"waiting"}\n' > "$state"
check "A4: a native run of another thread does not" "$(gone "codex-$CID")" "0|no beat, rollout idle 10h"

# Claude-only id: an Antigravity conversation never reads as a Claude session
unset ANTIGRAVITY_CONVERSATION_ID CODEX_THREAD_ID CODEX_SESSION_ID
check "claude-only id: Antigravity hides the Claude id" "$(ANTIGRAVITY_CONVERSATION_ID=a CLAUDE_CODE_SESSION_ID=c1 session_claude)" ""
check "claude-only id: Codex keeps the Claude id" "$(CODEX_THREAD_ID=t1 CLAUDE_CODE_SESSION_ID=c1 session_claude)" "c1"
check "claude-only id: Codex alone is no Claude id" "$(CODEX_THREAD_ID=t1 session_claude)" ""

# native id rule: Antigravity, then Claude, then Codex
check "native id rule: Antigravity first" "$(ANTIGRAVITY_CONVERSATION_ID=abc-1 CLAUDE_CODE_SESSION_ID=c1 CODEX_THREAD_ID=t1 session_current)" "agy-abc-1"
check "native id rule: a malformed Antigravity id is no id" "$(ANTIGRAVITY_CONVERSATION_ID='a b' CLAUDE_CODE_SESSION_ID=c1 session_current)" ""
check "native id rule: Claude" "$(CLAUDE_CODE_SESSION_ID=c1 session_current)" "c1"
check "native id rule: Codex" "$(CODEX_THREAD_ID=t1 session_current)" "codex-t1"

# agy liveness: a run record that is not stopped, or a recent conversation log
agy_log() { # agy_log <product> <id> [seconds ago]
  local f="$HOME/.gemini/$1/brain/$2/.system_generated/logs/transcript_full.jsonl"
  mkdir -p "${f%/*}"
  printf '{}\n' > "$f"
  [ -z "${3:-}" ] || touch -t "$(ago "$3")" "$f"
}
agy_log antigravity-cli abc
check "agy liveness: a fresh CLI log is live" "$(gone agy-abc)" "1|"
rm -rf "$HOME/.gemini"
agy_log antigravity-ide abc
check "agy liveness: a fresh IDE log is live" "$(gone agy-abc)" "1|"
rm -rf "$HOME/.gemini"
agy_log antigravity abc $(( 10 * 3600 ))
check "agy liveness: a log idle past the bound is gone" "$(gone agy-abc)" "0|no beat, transcript idle 10h"
rm -rf "$HOME/.gemini"
check "agy liveness: no log is gone" "$(gone agy-abc)" "0|no beat, no transcript"
state="$HOME/.dforge/antigravity-runs/k/r/state.json"
mkdir -p "${state%/*}"
printf '{"status":"paused","sessionId":"abc"}\n' > "$state"
check "agy liveness: a paused run record keeps it live" "$(gone agy-abc)" "1|"
printf '{"status":"stopped","sessionId":"abc"}\n' > "$state"
check "agy liveness: a stopped run record does not" "$(gone agy-abc)" "0|no beat, no transcript"
rm -rf "$HOME/.dforge/antigravity-runs"

# claim: a live agy- claim is refused to another session
repo="$TMP/claim-repo"
mkdir -p "$repo/.dforge/handoff"
git -C "$repo" init -q
printf '# Handoff\n' > "$repo/.dforge/handoff/agy.md"
agy_log antigravity-cli abc
SCRIPTS="$HERE/../../plugins/dforge/scripts"
out=$(cd "$repo" && ANTIGRAVITY_CONVERSATION_ID=abc timeout 60 bash "$SCRIPTS/handoff" claim .dforge/handoff/agy.md 2>&1)
check "claim: an Antigravity session claims as agy-<id>" "$out" "claimed agy"
(cd "$repo" && CLAUDE_CODE_SESSION_ID=other timeout 60 bash "$SCRIPTS/handoff" claim .dforge/handoff/agy.md >/dev/null 2>&1)
check "claim: a live agy- claim is refused to another session" "$?" "3"
rm -rf "$HOME/.gemini"

# readers: a Claude-only reader sees no Claude id under Antigravity, and the
# same one under Codex as with the Claude id alone
held() { (cd "$repo" && timeout 60 bash "$SCRIPTS/finish-lock" with -- bash "$SCRIPTS/finish-lock" status 2>&1) | sed 's/ — since .*//'; }
seat() { (cd "$repo" && timeout 60 bash "$SCRIPTS/seat-floor" --kind read-only dforge:judge-opus 2>&1); }
mkdir -p "$HOME/.claude/dforge/sessions/state"
printf '{"session":"c1","updated":%s,"window":200000,"model":"claude-fable-5-2","partial":false,"launches":[]}\n' "$(($(date +%s) * 1000))" \
  > "$HOME/.claude/dforge/sessions/state/c1.json"
check "readers under Antigravity: finish-lock records no session" "$(ANTIGRAVITY_CONVERSATION_ID=abc CLAUDE_CODE_SESSION_ID=c1 held)" "$(held)"
check "readers under Antigravity: seat-floor reads no Claude model" "$(ANTIGRAVITY_CONVERSATION_ID=abc CLAUDE_CODE_SESSION_ID=c1 seat)" "$(seat)"
check "readers under Codex unchanged: finish-lock" "$(CODEX_THREAD_ID=t1 CLAUDE_CODE_SESSION_ID=c1 held)" "$(CLAUDE_CODE_SESSION_ID=c1 held)"
check "readers under Codex unchanged: seat-floor" "$(CODEX_THREAD_ID=t1 CLAUDE_CODE_SESSION_ID=c1 seat)" "$(CLAUDE_CODE_SESSION_ID=c1 seat)"
check "readers: the Claude id raises the seat (the fixture is live)" "$(CLAUDE_CODE_SESSION_ID=c1 seat)" "seat=dforge:judge-fable raised-from=dforge:judge-opus model=fable"
rm -rf "$HOME/.claude/dforge/sessions/state"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
