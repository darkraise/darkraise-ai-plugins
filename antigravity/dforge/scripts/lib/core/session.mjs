// A run's state, its session's binding and its log: the run-state functions
// of lib/auto-run.sh, with lib/session-live.sh and lib/session-state.sh, read
// in process. Each function keeps its shell twin's inputs and output: a
// printed line is a string, printed lines an array of strings, nothing printed
// null, a test a boolean, and a status the shell's caller reads a number.
// Messages go to stderr as the shell prints them. A run-state write takes an
// update function in place of the shell's jq filter.
import childProcess from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { failAt, isoNow, localHm, now, pause, trAlnum } from './env.mjs';
import { flBranch, flCaller, flFile, flHolderText, flIsCaller, flJson, flPrimary, flStrandedJson } from './finish-lock.mjs';
import { LockFailed, locked, renameOver } from './lock.mjs';
import { msysPwd, msysVar, spawnFound, strerror, toNative } from './paths.mjs';
import { ExitError, captured, ledgerDone, planLedger, planLedgerAny, planLocate, planPrimaryRoot, planTasks } from './plan.mjs';
import { registerReset } from './reset.mjs';
import { resolve as settings } from '../dforge-config.mjs';

const win32 = process.platform === 'win32';
const STATE = '.dforge';
const SESSIONS = '.claude/dforge/sessions';

export const AR_STALE_MINUTES = 60;
export const AR_BEAT_SECONDS = 180;
export const AR_DEAD_MINUTES = 30;
export const AR_ENDED_GRACE_MINUTES = 5;
export const AR_ORPHAN_HOURS = 24;

// ---- shell primitives -------------------------------------------------------

function warn(text) {
  process.stderr.write(`${text}\n`);
}

// CMD 2>/dev/null
function quiet(fn) {
  const write = process.stderr.write;
  process.stderr.write = () => true;
  try {
    return fn();
  } finally {
    process.stderr.write = write;
  }
}

const homeVar = () => msysVar('HOME') || '';
const sessionVar = () => process.env.AR_SESSION || '';

// The path fs opens for a path the shell spells: under Git Bash a POSIX path
// is converted, a path under HOME with HOME's one conversion.
export function fsPath(p) {
  if (!win32 || !p.startsWith('/')) return p;
  const home = msysVar('HOME');
  if (home && home.startsWith('/') && (p === home || p.startsWith(`${home}/`))) return toNative(home) + p.slice(home.length);
  return toNative(p);
}

function stat(file) {
  try {
    return fs.statSync(fsPath(file));
  } catch {
    return null;
  }
}

function lstat(file) {
  try {
    return fs.lstatSync(fsPath(file));
  } catch {
    return null;
  }
}

const isFile = (file) => Boolean(stat(file)?.isFile());
const isDir = (dir) => Boolean(stat(dir)?.isDirectory());

function remove(file) {
  try {
    fs.rmSync(fsPath(file), { force: true });
  } catch {}
}

// [ A -ef B ]
export function sameFile(a, b) {
  const x = stat(a);
  const y = stat(b);
  return Boolean(x && y && x.dev === y.dev && x.ino === y.ino);
}

// $(…) cuts every trailing newline.
const sub = (text) => text.replace(/\n+$/, '');

// ${S%/*}
function cutLast(s) {
  const i = s.lastIndexOf('/');
  return i < 0 ? s : s.slice(0, i);
}

// Every git a hook starts is bounded (spec §Errors and bounds); a timeout
// throws, which the hook's check isolates.
function git(args) {
  const result = spawnFound('git', args, { encoding: 'utf8', timeout: 30000 });
  if (result.error) throw result.error;
  return result;
}

// A shell arithmetic word: a leading 0 reads as octal; null where bash fails.
function bashNumber(word) {
  if (!/^[0-9]+$/.test(word)) return null;
  if (word.length > 1 && word.startsWith('0')) return /^[0-7]+$/.test(word) ? parseInt(word, 8) : null;
  return Number(word);
}

// What bash prints where bashNumber gives null for a word of digits: the
// shell library LIB fails at LINE, the line of its twin that does the
// arithmetic, sourced from the plugin's scripts directory.
function octalError(lib, line, word) {
  return `${arPluginRoot()}/scripts/lib/${lib}: line ${line}: ${word}: value too great for base (error token is "${word}")`;
}

const sleeper = new Int32Array(new SharedArrayBuffer(4));

// ---- what jq reads and prints ----------------------------------------------

// The one JSON value FILE holds, or undefined where jq fails or prints nothing.
export function readJson(file) {
  let text;
  try {
    text = fs.readFileSync(fsPath(file), 'utf8');
  } catch {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// A // B
const alt = (v, fallback) => (v === undefined || v === null || v === false ? fallback : v);

// .KEY: null for a missing key or on null, undefined (jq's error) on a value
// that has no keys.
function field(v, key) {
  if (v === null) return null;
  if (!isObject(v)) return undefined;
  return Object.hasOwn(v, key) ? v[key] : null;
}

// jq's text for a value: -r output, \(…) and tostring.
function jqText(v) {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'object') return toJson(v);
  return String(v);
}

// jq -c (compact) or jq's default output (two-space indent). jq escapes DEL.
function toJson(v, pretty = false) {
  return JSON.stringify(v, null, pretty ? 2 : undefined).replace(/\x7f/g, '\\u007f');
}

export const jqPretty = (v) => `${toJson(v, true)}\n`;

// $(jq -r '.KEY // empty' < FILE)
export function rawField(file, key) {
  const v = readJson(file);
  const x = v === undefined ? undefined : field(v, key);
  return alt(x, null) === null ? '' : sub(jqText(x));
}

// $(jq -r '.KEY // "FALLBACK"' < FILE)
function rawAlt(file, key, fallback) {
  const v = readJson(file);
  const x = v === undefined ? undefined : field(v, key);
  return x === undefined ? '' : sub(jqText(alt(x, fallback)));
}

// jq's order: null < false < true < numbers < strings < arrays < objects.
function rank(v) {
  if (v === null) return 0;
  if (v === false) return 1;
  if (v === true) return 2;
  if (typeof v === 'number') return 3;
  if (typeof v === 'string') return 4;
  return Array.isArray(v) ? 5 : 6;
}

export function jqCompare(a, b) {
  const r = rank(a) - rank(b);
  if (r !== 0) return r;
  if (typeof a === 'number') return a - b;
  if (typeof a === 'string') return Buffer.compare(Buffer.from(a), Buffer.from(b));
  if (rank(a) < 5) return 0;
  return Buffer.compare(Buffer.from(JSON.stringify(a)), Buffer.from(JSON.stringify(b)));
}

function jqEqual(a, b) {
  if (rank(a) !== rank(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => jqEqual(x, b[i]));
  if (isObject(a)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && jqEqual(a[k], b[k]));
  }
  return a === b;
}

// ---- writes as the shell makes them ----------------------------------------

const TEMP_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

// mktemp PREFIXXXXXXX: a new file, mode 0600. [name, fd].
function makeTemp(prefix) {
  for (let tries = 0; ; tries++) {
    const name = prefix + Array.from(crypto.randomBytes(6), (b) => TEMP_CHARS[b % TEMP_CHARS.length]).join('');
    try {
      return [name, fs.openSync(fsPath(name), 'wx', 0o600)];
    } catch (error) {
      if (error.code !== 'EEXIST' || tries >= 100) throw error;
    }
  }
}

// tmp=$(mktemp FILE.XXXXXX); write TEXT(); [ -s tmp ] && mv -f tmp FILE:
// true when FILE was replaced. BEFORE runs between the write and the rename.
function writeBeside(file, text, before = () => {}, quiet = false) {
  let tmp;
  let fd;
  try {
    [tmp, fd] = makeTemp(`${file}.`);
  } catch (error) {
    warn(`mktemp: failed to create file via template '${file}.XXXXXX': ${strerror(error)}`);
    return false;
  }
  let done = false;
  try {
    let body;
    try {
      body = text();
      if (body) {
        try {
          fs.writeFileSync(fd, body);
        } catch (error) {
          if (!quiet && error instanceof Error && error.code) warn(`tr: write error: ${strerror(error)}`);
          throw error;
        }
      }
    } finally {
      fs.closeSync(fd);
    }
    if (!body) return false;
    before();
    try {
      renameOver(fsPath(tmp), fsPath(file));
    } catch (error) {
      if (error instanceof Error && error.code) warn(`mv: cannot move '${tmp}' to '${file}': ${strerror(error)}`);
      throw error;
    }
    done = true;
    return true;
  } catch (error) {
    if (error instanceof Error && error.code) return false;
    throw error;
  } finally {
    if (!done) remove(tmp);
  }
}

// dr_locked BASE CMD: CMD's status, or 1 with the lock's message.
export function lockedStatus(base, fn) {
  try {
    return locked(base, fn);
  } catch (error) {
    if (!(error instanceof LockFailed)) throw error;
    warn(error.message);
    return 1;
  }
}

// dforge_self_ignore DIR
function selfIgnore(dir) {
  if (!isDir(dir) || lstat(dir)?.isSymbolicLink() || lstat(`${dir}/.gitignore`)) return;
  try {
    fs.writeFileSync(fsPath(`${dir}/.gitignore`), '*\n', { flag: 'wx' });
  } catch {}
}

// ---- lib/session-live.sh ---------------------------------------------------

export function sessionSafe(s) {
  return trAlnum(s);
}

export function sessionAgeText(s) {
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.trunc(s / 60)}m`;
  if (s < 86400) return `${Math.trunc(s / 3600)}h`;
  return `${Math.trunc(s / 86400)}d`;
}

// The session's transcript: its by-id record's transcript_path, else the
// newest projects/*/SESSION.jsonl, or null. Under Git Bash the record's
// path is spelled with cygpath -u, as the shell spells it.
export function sessionTranscript(sid) {
  const rec = `${homeVar()}/${SESSIONS}/by-id/${sessionSafe(sid)}.json`;
  if (isFile(rec)) {
    const v = readJson(rec);
    let tp = v === undefined ? '' : sub(jqText(alt(field(v, 'transcript_path'), '')).replace(/\r/g, ''));
    if (tp && win32) {
      const result = childProcess.spawnSync('cygpath', ['-u', tp], { encoding: 'utf8' });
      if (!result.error) tp = sub(result.stdout);
    }
    if (tp && isFile(tp)) return tp;
  }
  // ls -t: the newest first, ties by name.
  const projects = `${process.env.CLAUDE_CONFIG_DIR || `${homeVar()}/.claude`}/projects`;
  let names;
  try {
    names = fs.readdirSync(fsPath(projects));
  } catch {
    return null;
  }
  let best = null;
  for (const name of names.filter((n) => !n.startsWith('.')).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))) {
    const file = `${projects}/${name}/${sid}.jsonl`;
    let mtime;
    try {
      mtime = fs.statSync(fsPath(file), { bigint: true }).mtimeNs;
    } catch {
      continue;
    }
    if (best === null || mtime > best.mtime) best = { file, mtime };
  }
  return best === null ? null : best.file;
}

export function sessionBeatFile(sid) {
  return `${homeVar()}/${SESSIONS}/cockpit/${sessionSafe(sid)}`;
}

// Seconds since the cockpit's last beat, or null: no file, no number, or a
// beat further ahead of this clock than AR_BEAT_SECONDS.
export function sessionBeatAge(sid) {
  const file = sessionBeatFile(sid);
  if (!isFile(file)) return null;
  let text;
  try {
    text = fs.readFileSync(fsPath(file), 'latin1');
  } catch {
    return null;
  }
  const word = text.split('\n')[0].replace(/[^0-9]/g, '');
  const beat = bashNumber(word);
  if (beat === null) {
    if (word) warn(octalError('session-live.sh', 63, word));
    return null;
  }
  const age = now() - beat;
  if (age < -AR_BEAT_SECONDS) return null;
  return age < 0 ? 0 : age;
}

// A directory's subdirectories, newest name first, as the shell's reversed
// glob lists them.
function codexDirs(dir) {
  try {
    return fs.readdirSync(fsPath(dir), { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.') && e.isDirectory())
      .map((e) => e.name)
      .sort((a, b) => Buffer.compare(Buffer.from(b), Buffer.from(a)));
  } catch {
    return [];
  }
}

// The Codex thread ID's rollout, rollout-*-ID.jsonl, in the newest 31 day
// directories of ${CODEX_HOME:-$HOME/.codex}/sessions/<Y>/<M>/<D>, newest
// first, matched by file name only; the first match wins. Null when none.
export function codexRollout(id) {
  const root = `${process.env.CODEX_HOME || `${homeVar()}/.codex`}/sessions`;
  const tail = `-${id}.jsonl`;
  let left = 31;
  for (const y of codexDirs(root)) {
    for (const m of codexDirs(`${root}/${y}`)) {
      for (const d of codexDirs(`${root}/${y}/${m}`)) {
        if (left-- === 0) return null;
        const dir = `${root}/${y}/${m}/${d}`;
        let names;
        try {
          names = fs.readdirSync(fsPath(dir)).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
        } catch {
          continue;
        }
        for (const name of names) {
          if (name.length >= 8 + tail.length && name.startsWith('rollout-') && name.endsWith(tail) && isFile(`${dir}/${name}`)) return `${dir}/${name}`;
        }
      }
    }
  }
  return null;
}

// Minutes a Codex rollout may sit unwritten before its session reads gone.
// Codex has no cockpit beat, and the longest a session legitimately waits is
// one heavy run: heavyRunWait for a slot, then up to an hour and two minutes.
export function codexIdleMinutes() {
  let wait = 3600;
  try {
    const value = Number(settings(process.env, () => {}).heavyRunWait);
    if (Number.isFinite(value)) wait = value;
  } catch {}
  return Math.max(240, Math.ceil((wait + 3720) / 60));
}

// A native run record (~/.dforge/codex-runs/<key>/<run>/state.json) naming
// thread ID with a status neither complete nor stopped: a native run can wait
// hours on an answer, so its thread stays live until the run ends.
function codexNativeLive(id) {
  const runs = `${homeVar()}/.dforge/codex-runs`;
  for (const key of codexDirs(runs)) {
    for (const run of codexDirs(`${runs}/${key}`)) {
      const v = readJson(`${runs}/${key}/${run}/state.json`);
      if (v && typeof v === 'object' && v.threadId === id && v.status !== 'complete' && v.status !== 'stopped') return true;
    }
  }
  return false;
}

// The Codex thread ID's rollout age, as sessionAgeText prints it, when the
// rollout was last written over codexIdleMinutes() ago; false while it is
// live (a non-terminal native run names it, or its rollout is recent); null
// when no rollout is found. Both ages read the real clock.
function codexIdle(id) {
  if (codexNativeLive(id)) return false;
  const file = codexRollout(id);
  if (file === null) return null;
  const st = lstat(file);
  if (st === null || Math.floor((Date.now() - st.mtimeMs) / 60000) <= codexIdleMinutes()) return false;
  return sessionAgeText(Math.floor(Date.now() / 1000) - Math.floor(st.mtimeMs / 1000));
}

// An Antigravity run record (~/.dforge/antigravity-runs/<key>/<run>/
// state.json) that is not stopped names session ID.
function agyNativeLive(id) {
  const runs = `${homeVar()}/.dforge/antigravity-runs`;
  for (const key of codexDirs(runs)) {
    for (const run of codexDirs(`${runs}/${key}`)) {
      const v = readJson(`${runs}/${key}/${run}/state.json`);
      if (v && typeof v === 'object' && v.sessionId === id && v.status !== 'stopped') return true;
    }
  }
  return false;
}

// The agy conversation ID's newest log age, as sessionAgeText prints it, when
// every file under each product's brain/ID/.system_generated/logs/ was last
// written over codexIdleMinutes() ago; false while it is live (a run record
// names it, or a log is recent); null when it has no log.
function agyIdle(id) {
  if (agyNativeLive(id)) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null;
  let newest = null;
  for (const product of ['antigravity-cli', 'antigravity', 'antigravity-ide']) {
    const dir = `${homeVar()}/.gemini/${product}/brain/${id}/.system_generated/logs`;
    let names;
    try {
      names = fs.readdirSync(fsPath(dir), { recursive: true });
    } catch {
      continue;
    }
    for (const name of names) {
      const st = lstat(`${dir}/${name}`);
      if (st !== null && st.isFile() && (newest === null || st.mtimeMs > newest)) newest = st.mtimeMs;
    }
  }
  if (newest === null) return null;
  if (Math.floor((Date.now() - newest) / 60000) <= codexIdleMinutes()) return false;
  return sessionAgeText(Math.floor(Date.now() / 1000) - Math.floor(newest / 1000));
}

// The session id by the native rule: agy-<id> in an Antigravity conversation
// (a malformed id gives '', never another host's id), else the Claude id,
// else codex-<id>.
export function nativeSessionId(env = process.env) {
  const agy = env.ANTIGRAVITY_CONVERSATION_ID;
  if (agy) return /^[A-Za-z0-9_-]+$/.test(agy) ? `agy-${agy}` : '';
  if (env.CLAUDE_CODE_SESSION_ID) return env.CLAUDE_CODE_SESSION_ID;
  const id = env.CODEX_THREAD_ID || env.CODEX_SESSION_ID || '';
  return /^[A-Za-z0-9_-]+$/.test(id) ? `codex-${id}` : '';
}

// The Claude session id, for Claude-only purposes; '' inside an Antigravity
// conversation.
export function claudeSessionId(env = process.env) {
  return env.ANTIGRAVITY_CONVERSATION_ID ? '' : env.CLAUDE_CODE_SESSION_ID || '';
}

export function sessionHost(sid) {
  if (sid.startsWith('agy-')) return 'antigravity';
  return sid.startsWith('codex-') ? 'codex' : 'claude';
}

export function currentSessionId() {
  return nativeSessionId();
}

// The reason SESSION is gone (the shell's SESSION_GONE_REASON), or null while
// it is live. find -mmin reads the real clock; the age it reports, now().
export function sessionGone(sid) {
  if (!sid) return 'no session';
  if (sid.startsWith('codex-')) {
    const idle = codexIdle(sid.slice(6));
    return typeof idle === 'string' ? `no beat, rollout idle ${idle}` : null;
  }
  if (sid.startsWith('agy-')) {
    const idle = agyIdle(sid.slice(4));
    if (idle === false) return null;
    return idle === null ? 'no beat, no transcript' : `no beat, transcript idle ${idle}`;
  }
  if (isFile(sessionBeatFile(sid))) {
    const age = sessionBeatAge(sid);
    if (age === null) return 'beat unreadable';
    if (age <= AR_BEAT_SECONDS) return null;
    return `beat ${sessionAgeText(age)} old`;
  }
  const tp = sessionTranscript(sid);
  if (tp === null) return 'no beat, no transcript';
  const st = lstat(tp);
  if (st === null || Math.floor((Date.now() - st.mtimeMs) / 60000) <= AR_STALE_MINUTES) return null;
  return `no beat, transcript idle ${sessionAgeText(now() - Math.floor(st.mtimeMs / 1000))}`;
}

// session_claim_gone: sessionGone, or 'ended' or 'left' when the session's
// cockpit marked its beat so: the session closed, or a /clear or /resume moved
// the conversation to a new id while the old id's beat is still fresh.
export function sessionClaimGone(sid) {
  if (sid && !sid.startsWith('codex-') && !sid.startsWith('agy-')) {
    let line = '';
    try {
      line = (fs.readFileSync(fsPath(sessionBeatFile(sid)), 'latin1').split('\n')[1] ?? '').replace(/\r/g, '');
    } catch {
      line = '';
    }
    if (/^(ended|left) [0-9]+$/.test(line)) return line.split(' ')[0];
  }
  return sessionGone(sid);
}

// session_dead: { dead, reason } — the session is surely dead, evidence an
// automatic stop may act on. The beat age reads now(); the ended marker, the
// transcript and the run file read the real clock, as the shell's date +%s.
export function sessionDead(sid, runfile = '') {
  if (!sid) return { dead: true, reason: 'no session' };
  const clock = () => Math.floor(Date.now() / 1000);
  const file = sessionBeatFile(sid);
  if (isFile(file)) {
    const age = sessionBeatAge(sid);
    if (age === null) return { dead: false, reason: 'beat unreadable' };
    let line = '';
    try {
      line = (fs.readFileSync(fsPath(file), 'latin1').split('\n')[1] ?? '').replace(/\r/g, '');
    } catch {
      line = '';
    }
    const word = line.startsWith('ended ') ? line.slice(6) : '';
    if (/^[0-9]+$/.test(word)) {
      const ended = bashNumber(word);
      // bash stops the whole command there.
      if (ended === null) throw new ExitError(1, octalError('session-live.sh', 112, word));
      if (clock() - ended >= AR_ENDED_GRACE_MINUTES * 60) return { dead: true, reason: 'ended' };
    }
    if (age < AR_DEAD_MINUTES * 60) return { dead: false, reason: '' };
    return { dead: true, reason: `beat ${sessionAgeText(age)} old` };
  }
  if (sid.startsWith('codex-')) {
    // No rollout found falls through to the orphan-run-file rule.
    const idle = codexIdle(sid.slice(6));
    if (typeof idle === 'string') return { dead: true, reason: `no beat, rollout idle ${idle}` };
    if (idle === false) return { dead: false, reason: '' };
  }
  if (sid.startsWith('agy-')) {
    // No conversation log falls through to the orphan-run-file rule.
    const idle = agyIdle(sid.slice(4));
    if (typeof idle === 'string') return { dead: true, reason: `no beat, transcript idle ${idle}` };
    if (idle === false) return { dead: false, reason: '' };
  }
  const tp = sessionTranscript(sid);
  if (tp !== null) {
    const st = lstat(tp);
    if (st === null || Math.floor((Date.now() - st.mtimeMs) / 60000) <= AR_STALE_MINUTES) return { dead: false, reason: '' };
    return { dead: true, reason: `no beat, transcript idle ${sessionAgeText(clock() - Math.floor(st.mtimeMs / 1000))}` };
  }
  if (!runfile || !isFile(runfile)) return { dead: false, reason: '' };
  const st = lstat(runfile);
  if (st === null || clock() - Math.floor(st.mtimeMs / 1000) <= AR_ORPHAN_HOURS * 3600) return { dead: false, reason: '' };
  return { dead: true, reason: 'orphan run file' };
}

// ---- lib/session-state.sh --------------------------------------------------

export const ssId = sessionSafe;

export function ssFile(sid) {
  return `${homeVar()}/${SESSIONS}/state/${ssId(sid)}.json`;
}

// The turn stamp's modification time in epoch seconds, or null.
export function ssStamp(sid) {
  const st = lstat(`${homeVar()}/${SESSIONS}/turns/${ssId(sid)}`);
  return st === null ? null : String(Math.floor(st.mtimeMs / 1000));
}

// One line per turn, reader and reason, in the state directory of the working
// directory's checkout; outside a checkout nothing.
export function ssLog(sid, reader, reason) {
  const result = git(['rev-parse', '--show-toplevel']);
  if (result.status !== 0) return;
  const top = sub(result.stdout.replace(/\r/g, ''));
  if (!top) return;
  const dir = `${top}/${STATE}`;
  const log = `${dir}/session-state.log`;
  const line = sub(`${ssStamp(sid) ?? '0'}\t${sid}\t${reader}\t${reason}`);
  if (isFile(log)) {
    try {
      if (fs.readFileSync(fsPath(log), 'utf8').split('\n').includes(line)) return;
    } catch {}
  }
  try {
    fs.mkdirSync(fsPath(dir), { recursive: true });
  } catch {
    return;
  }
  selfIgnore(dir);
  try {
    fs.appendFileSync(fsPath(log), `${line}\n`);
  } catch {}
}

// def hm: . / 1000 | floor | localtime | strftime("%H:%M"), "-" on error.
function hm(v) {
  if (typeof v !== 'number') return '-';
  const secs = Math.floor(v / 1000);
  return Number.isNaN(new Date(secs * 1000).getTime()) ? '-' : localHm(secs);
}

// def text: tostring, runs of tab, CR, LF and \x1f as one space, 80 characters.
function cleanText(v) {
  return Array.from(jqText(v).replace(/[\t\r\n\x1f]+/g, ' ')).slice(0, 80).join('');
}

// The window reader's agreement of the file's model with MODEL (ss_window).
function ssModelsAgree(file, model) {
  const bare = (s) => s.replace(/\[[^\]]*\]$/, '');
  const f = typeof file === 'string' ? bare(file) : '';
  const m = bare(model);
  const within = (part, whole) => `-${whole}-`.includes(`-${part}-`);
  const suffixed = (s, base) => s.startsWith(`${base}-`) && /^[0-9]+$/.test(s.slice(base.length + 1));
  return f === '' || m === '' || f === m
    || (!f.startsWith('claude-') && within(f, m))
    || suffixed(m, f) || suffixed(f, m)
    || !['haiku', 'sonnet', 'opus', 'fable'].some((x) => within(x, f));
}

// What _ss_read's jq prints for READER, or a thrown error where jq fails.
function ssVerdict(v, sid, reader, stamp, model = '') {
  if (!isObject(v)) return 'unparseable\n';
  if (field(v, 'session') !== sid) return 'session mismatch\n';
  if (reader === 'window') {
    const w = field(v, 'window');
    if (!(typeof w === 'number' && w > 0 && Number.isInteger(w))) return 'missing\n';
    const fileModel = field(v, 'model');
    return ssModelsAgree(fileModel, model) ? `ok\t${jqText(w)}\n` : `drop\t${jqText(fileModel)}\n`;
  }
  if (reader === 'model') {
    const m = field(v, 'model');
    return typeof m === 'string' && m !== '' ? `ok\t${m}\n` : 'missing\n';
  }
  if (field(v, 'partial') !== false) return 'partial\n';
  const updated = field(v, 'updated');
  if (stamp < 0 || typeof updated !== 'number' || updated < stamp * 1000) return 'stale\n';
  const list = alt(field(v, 'launches'), []);
  if (typeof list !== 'object') throw new Error('cannot iterate');
  const lines = ['ok'];
  for (const e of Array.isArray(list) ? list : Object.values(list)) {
    const get = (key) => {
      const x = field(e, key);
      if (x === undefined) throw new Error('cannot index');
      return x;
    };
    const out = alt(get('outputFile'), '');
    const role = get('service') === true ? 'service' : get('timer') === true ? 'timer' : 'work';
    lines.push(['ok', jqText(get('kind')), jqText(get('id')), hm(get('startedAt')), out === '' ? '-' : jqText(out), cleanText(alt(get('what'), '')), role].join('\x1f'));
  }
  return `${lines.join('\n')}\n`;
}

// The reader's verdict lines ("ok…", or the window reader's "drop…" after
// logging the mismatch), or null after logging the rejection (LOG false: as
// with _ss_log stubbed out).
// Callers run with pipefail, so a failing jq reads as unparseable.
export function ssRead(sid, reader, log = true, model = '') {
  const f = ssFile(sid);
  if (!isFile(f)) {
    if (log) ssLog(sid, reader, 'missing');
    return null;
  }
  let stamp = -1;
  if (reader === 'launches') stamp = Number(ssStamp(sid) ?? -1);
  let out;
  try {
    const v = readJson(f);
    out = v === undefined ? 'unparseable' : sub(ssVerdict(v, sid, reader, stamp, model).replace(/\r/g, ''));
  } catch {
    out = 'unparseable';
  }
  if (out === '') out = 'unparseable';
  if (out.startsWith('ok')) return out.split('\n');
  if (out.startsWith('drop')) {
    if (log) ssLog(sid, reader, `model mismatch ${out.slice(5)} ${model}`);
    return out.split('\n');
  }
  if (log) ssLog(sid, reader, out);
  return null;
}

// ss_window: { window } when trusted, { dropped: <file model> } when MODEL and
// the file's model disagree, else null.
export function ssWindow(sid, model = '') {
  const out = ssRead(sid, 'window', true, model);
  if (out === null) return null;
  const text = out.join('\n');
  return text.startsWith('drop\t') ? { dropped: text.slice(5) } : { window: text.startsWith('ok\t') ? text.slice(3) : text };
}

// The running launches as in-flight lines. IDLE(kind, id, file, transcript)
// stands for inflight_idle when lib/in-flight.sh is loaded.
export function ssLaunches(sid, transcript = '', idle = null) {
  const out = ssRead(sid, 'launches');
  if (out === null) return null;
  const lines = [];
  for (const line of out) {
    const [, kind = '', id = '', start = '', file = '', what = '', ...rest] = line.split('\x1f');
    if (!kind) continue;
    const idleText = idle ? idle(kind, id, file, transcript) : 'idle -';
    lines.push([kind, id, start, idleText, what, rest.join('\x1f')].join('\t'));
  }
  return lines;
}

// ---- lib/auto-run.sh: where runs live --------------------------------------

export function arPrimaryRoot() {
  return planPrimaryRoot('.');
}

// True in the primary checkout: its git directory is the common one.
export function arInPrimary() {
  const result = git(['rev-parse', '--absolute-git-dir', '--path-format=absolute', '--git-common-dir']);
  if (result.status !== 0) return false;
  const [dir = '', common = ''] = result.stdout.split('\n');
  return dir === common;
}

export function arStateDir(primary = '') {
  const p = primary || arPrimaryRoot();
  return p ? `${p}/${STATE}/sdd` : null;
}

export function arRunDir(primary = '') {
  const sdir = arStateDir(primary);
  return sdir === null ? null : `${sdir}/auto-run`;
}

// The working directory's checkout top level, as a native path.
export function arHere() {
  const result = git(['rev-parse', '--show-toplevel']);
  return result.status === 0 ? toNative(sub(result.stdout)) : null;
}

export function arSameCheckout(a, b) {
  if (!a || !b) return false;
  return toNative(a) === toNative(b) || sameFile(a, b);
}

// arCheckoutTop: CHECKOUT's top level, as a native path, when CHECKOUT is
// PRIMARY's repository's main checkout or one of its linked worktrees, at its
// top; else null, naming both. A directory posing as a git dir (it names the
// common dir and itself as its work tree) has itself as its git dir, which is
// neither the common dir nor one of its worktrees.
export function arCheckoutTop(checkout, primary) {
  const revParse = (dir, args) => git(['-C', toNative(dir), 'rev-parse', ...args]).stdout.replace(/\r/g, '');
  const [top = '', common = '', gitdir = ''] = sub(revParse(checkout,
    ['--show-toplevel', '--path-format=absolute', '--git-common-dir', '--absolute-git-dir'])).split('\n');
  const pcommon = sub(revParse(primary, ['--path-format=absolute', '--git-common-dir']));
  if (top && arSameCheckout(top, checkout) && common && pcommon && sameFile(common, pcommon)
      && gitdir && (sameFile(gitdir, common) || sameFile(cutLast(gitdir), `${common}/worktrees`))) return toNative(top);
  warn(`auto-run: ${checkout.replace(/[\x00-\x1f\x7f]/g, ' ')} is not a checkout of ${primary}`);
  return null;
}

// FN's status under the run directory's lock of LOCKPRIMARY (AR_LOCK_PRIMARY),
// else of the working directory's repository; 1 when the lock is not had.
// Not re-entrant: never call it with the lock held.
export function arDirLocked(fn, { lockPrimary = process.env.AR_LOCK_PRIMARY } = {}) {
  const primary = lockPrimary || arPrimaryRoot();
  if (!primary) return 1;
  const rdir = arRunDir(primary);
  try {
    fs.mkdirSync(fsPath(rdir), { recursive: true });
  } catch (error) {
    warn(`mkdir: cannot create directory '${rdir}': ${strerror(error)}`);
    return 1;
  }
  selfIgnore(arStateDir(primary));
  return lockedStatus(`${rdir}/.dir`, fn);
}

// The object ar_runs_json prints for one run.
function runObject(v, file, isRun, name, nativePrimary) {
  const get = (key) => field(v, key);
  const home = alt(get('startCheckout'), nativePrimary);
  const workspace = Object.hasOwn(v, 'workspace') ? v.workspace
    : get('isolation') === 'in-place' || get('startCheckout') !== null ? home : null;
  return {
    file,
    id: alt(get('runId'), isRun ? name.replace(/\.json$/, '') : 'legacy'),
    legacy: !isRun,
    active: get('active') === true,
    session: get('session'),
    phase: get('phase'),
    isolation: get('isolation'),
    home,
    workspace,
    ledgerLookup: !Object.hasOwn(v, 'workspace') && get('isolation') !== 'in-place' && get('startCheckout') === null && get('plan') !== null,
    startedAt: get('startedAt'),
    stopped: get('stopped'),
    stoppedAt: get('stoppedAt'),
    spec: get('spec'),
    plan: get('plan'),
    base: get('base'),
    rebind: get('rebind'),
  };
}

// Every run of the primary as one array (ar_runs_json prints it with jq -c),
// or null outside a repository. A file that is no JSON object hides no other.
export function arRunsJson(primary = '') {
  const p = primary || arPrimaryRoot();
  if (!p) return null;
  const sdir = arStateDir(p);
  const rdir = `${sdir}/auto-run`;
  const legacy = `${sdir}/auto-run.json`;
  const nativePrimary = toNative(p);
  let names = [];
  try {
    names = fs.readdirSync(fsPath(rdir));
  } catch {}
  const runs = [];
  const add = (file, isRun, name) => {
    const v = readJson(file);
    if (isObject(v)) runs.push(runObject(v, file, isRun, name, nativePrimary));
  };
  for (const name of names.filter((n) => !n.startsWith('.') && n.endsWith('.json')).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))) {
    if (isFile(`${rdir}/${name}`)) add(`${rdir}/${name}`, true, name);
  }
  if (isFile(legacy)) add(legacy, false, '');
  return runs.some((run) => run.ledgerLookup) ? arRunsLedgers(p, runs) : runs;
}

// A legacy worktree run with an attached plan executes in the worktree of the
// plan's ledger; a ledger in the primary names none.
export function arRunsLedgers(primary, runs) {
  for (const run of runs) {
    if (!run.ledgerLookup) continue;
    // read -r i plan with IFS=tab trims the tabs around the plan.
    const plan = jqText(run.plan).replace(/^\t+|\t+$/g, '');
    let found = null;
    try {
      found = quiet(() => planLedgerAny(primary, plan));
    } catch (error) {
      if (!(error instanceof ExitError)) throw error;
    }
    if (found === null || !found[1] || arSameCheckout(found[1], primary)) continue;
    run.workspace = toNative(found[1]);
  }
  return runs;
}

// [active|ended, file] for SID's run among RUNS: the active one, else the one
// started last; null when SID has none.
export function arPick(sid, runs) {
  const mine = (runs ?? []).filter((run) => run.session === sid);
  let pick = mine.find((run) => run.active) ?? null;
  if (pick === null) {
    for (const run of mine) if (pick === null || jqCompare(alt(run.startedAt, ''), alt(pick.startedAt, '')) >= 0) pick = run;
  }
  return pick === null ? null : [pick.active ? 'active' : 'ended', jqText(pick.file)];
}

const sessionId = () => process.env.AR_SESSION || claudeSessionId();

// The caller's run file, or null when the session owns no run. AR_RUN_FILE
// answers for AR_RUN_FILE_SESSION once a caller has set the pair.
export function arPath() {
  const sid = sessionId();
  if (!sid) return null;
  const cached = process.env.AR_RUN_FILE;
  if (cached && process.env.AR_RUN_FILE_SESSION === sid && isFile(cached)) return cached;
  return arPathFind(sid);
}

// SID's active run here, else in the primary its binding names, else its run
// that ended here, else there. AR_RESOLVE=local reads only here.
export function arPathFind(sid) {
  let primary = arPrimaryRoot();
  let here = null;
  let there = null;
  if (primary) here = arPick(sid, arRunsJson(primary));
  else primary = '';
  if (process.env.AR_RESOLVE !== 'local' && here?.[0] !== 'active' && isFile(arBindingFile(sid))) {
    const bound = sub(arBindingGet(sid, 'primary') ?? '');
    if (bound && isDir(bound) && !arSameCheckout(bound, primary)) there = arPick(sid, arRunsJson(bound));
  }
  if (here?.[0] === 'active') return here[1];
  if (there?.[0] === 'active') return there[1];
  return (here ?? there)?.[1] ?? null;
}

// Resolve once, and export the answer for later calls and child processes.
export function arPathCache() {
  delete process.env.AR_RUN_FILE;
  delete process.env.AR_RUN_FILE_SESSION;
  const sid = sessionId();
  if (!sid) return;
  const file = arPathFind(sid);
  if (file !== null) arUseFile(file);
}

export function arUseFile(file) {
  process.env.AR_RUN_FILE = file;
  process.env.AR_RUN_FILE_SESSION = sessionId();
}

// The primary holding a run file or the legacy file.
export function arFilePrimary(file) {
  let d = cutLast(file);
  if (d.slice(d.lastIndexOf('/') + 1) === 'auto-run') d = cutLast(d);
  return cutLast(cutLast(d));
}

export function arRunPrimary() {
  const path = arPath();
  return path === null ? null : arFilePrimary(path);
}

export function arLogFile() {
  const primary = arRunPrimary();
  return primary === null ? null : `${arStateDir(primary)}/auto-run-log.tsv`;
}

export function arRunLive(sid) {
  return sessionGone(sid) === null;
}

// "<b|c>\t<file>" for each live run in the way of a run occupying CHECKOUT
// with ISOLATION (rules b and c), the caller's own runs and EXCEPT left out;
// null outside a repository. The caller holds the run directory's lock.
export function arBlockers(checkout, isolation, except = '', { lockPrimary = process.env.AR_LOCK_PRIMARY } = {}) {
  const primary = lockPrimary || arPrimaryRoot();
  if (!primary) return null;
  const runs = arRunsJson(primary);
  if (runs === null) return null;
  const text = (v) => (v === null ? '' : jqText(v));
  const lines = [];
  for (const run of runs) {
    if (!run.active) continue;
    const [file, sid, ws, home] = [run.file, alt(run.session, ''), alt(run.workspace, ''), alt(run.home, '')].map(text);
    if (!file || file === except || sid === sessionVar()) continue;
    if (!arRunLive(sid)) continue;
    if (ws && arSameCheckout(ws, checkout)) lines.push(`b\t${file}`);
    else if (!ws && isolation === 'in-place' && arSameCheckout(checkout, primary) && arSameCheckout(home, primary)) lines.push(`c\t${file}`);
  }
  return lines;
}

// The run's id: its runId, else its file's name, else legacy.
export function arRunId(file) {
  const id = rawField(file, 'runId');
  if (id) return id;
  return /\/auto-run\/[\s\S]*\.json$/.test(file) ? file.slice(file.lastIndexOf('/') + 1).replace(/\.json$/, '') : 'legacy';
}

// The start refusal of rule b or c for the run in FILE, or null where jq fails.
export function arRefusal(rule, file) {
  const v = readJson(file);
  const id = arRunId(file);
  if (v === undefined || (v !== null && !isObject(v))) return null;
  const session = alt(field(v, 'session'), '');
  if (typeof session !== 'string') return null;
  const run = `${id} (${jqText(alt(field(v, 'spec'), 'none'))}, phase ${jqText(alt(field(v, 'phase'), 'none'))}, session ${Array.from(session).slice(0, 8).join('')})`;
  return rule === 'b'
    ? `auto-run: this checkout is the workspace of auto run ${run}; stop it with auto-run stop, or pass --force`
    : `auto-run: auto run ${run} is writing its spec or plan in the primary checkout; an in-place run here would move it onto another branch`;
}

// ---- lib/auto-run.sh: the finish lock in a start's way ---------------------

// The lock text as jq reads it: undefined for none or text it cannot parse.
function lockValue(json) {
  if (/^[ \t\r\n]*$/.test(json)) return undefined;
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

const lockState = (json) => {
  const v = lockValue(json);
  return isObject(v) ? v.state : undefined;
};

// The finish lock's JSON: JSON when given, else the lock on disk, an
// unreadable one reading as failed; '' when it is free.
export function arLockJson(...args) {
  if (args.length >= 1) return sub(args[0]);
  const json = flJson() ?? '';
  if (json) return json;
  const file = flFile();
  return file !== null && isFile(file) ? '{"state":"failed"}' : '';
}

// Rule e: an unreadable lock records no primaryBranch, so it cannot have left
// the primary off it.
export function arLockStranded(json) {
  const v = lockValue(json);
  return isObject(v) && Object.hasOwn(v, 'primaryBranch') && flStrandedJson(json);
}

// The start refusal of rule e (CHECKOUT is the primary, which a failed finish
// left off its branch) or d (an in-place run in the primary while another
// holder's finish holds the lock), for the lock in JSON, else on disk; null
// when neither holds.
export function arLockRefusal(checkout, isolation, ...json) {
  const lock = arLockJson(...json);
  if (!lock) return null;
  const primary = flPrimary();
  if (primary === null || !arSameCheckout(checkout, primary)) return null;
  if (arLockStranded(lock)) {
    const v = lockValue(lock);
    const branch = flBranch(primary) || 'a detached HEAD';
    return sub(`auto-run: the primary is on ${branch}, left there by a failed finish of ${jqText(alt(field(v, 'plan'), 'none'))}; it was on ${
      jqText(alt(field(v, 'primaryBranch'), 'a detached HEAD'))}`.replace(/\r/g, ''));
  }
  if (isolation === 'in-place' && lockState(lock) === 'held' && !flIsCaller(lock, flCaller())) {
    return `auto-run: a finish is merging in the primary checkout (${flHolderText(lock)}); start again when it is done`;
  }
  return null;
}

// On a failed lock that is not stranded, the line a start prints after
// `auto-run: `; null on any other lock.
export function arLockNotice(...json) {
  const lock = arLockJson(...json);
  if (!lock || lockState(lock) !== 'failed' || arLockStranded(lock)) return null;
  const v = lockValue(lock);
  return sub(`the base ${jqText(alt(field(v, 'base'), 'none'))} holds a failed merge of ${jqText(alt(field(v, 'plan'), 'none'))} at ${
    jqText(alt(field(v, 'failedHead'), 'unknown'))}`.replace(/\r/g, ''));
}

// ---- lib/auto-run.sh: the session's binding --------------------------------

export function arBindingFile(sid) {
  return `${homeVar()}/${SESSIONS}/run/${sessionSafe(sid)}.json`;
}

// The binding's KEY (primary or nonce) when it is a string, else null.
export function arBindingGet(sid, key) {
  const f = arBindingFile(sid);
  if (!isFile(f)) return null;
  const v = readJson(f);
  const x = v === undefined ? undefined : field(v, key);
  return typeof x === 'string' ? x : null;
}

// Write SID's binding to PRIMARY; the nonce, or null when it was not written.
export function arBindingWrite(sid, primary) {
  const f = arBindingFile(sid);
  try {
    fs.mkdirSync(fsPath(cutLast(f)), { recursive: true });
  } catch {
    return null;
  }
  const nonce = `${now()}-${process.pid}-${crypto.randomInt(32768)}`;
  return writeBeside(f, () => jqPretty({ primary, nonce, at: now() })) ? nonce : null;
}

// The cockpit has read this binding: its .seen echo holds the same primary
// and nonce.
export function arSeenOk(sid) {
  const f = arBindingFile(sid);
  const seen = `${f.replace(/\.json$/, '')}.seen`;
  if (!isFile(f) || !isFile(seen)) return false;
  const a = readJson(f);
  const b = readJson(seen);
  if (a === undefined || b === undefined) return false;
  const nonce = field(a, 'nonce');
  if (typeof nonce !== 'string') return false;
  const primary = field(b, 'primary');
  if (primary === undefined) return false;
  return jqEqual(field(a, 'primary'), primary) && jqEqual(nonce, field(b, 'nonce'));
}

// Wait DFORGE_BIND_WAIT seconds (10 by default), counted in whole seconds as
// bash's SECONDS counts them, for the cockpit to echo SID's binding.
export function arAckWait(sid) {
  const word = /^[0-9]+$/.test(process.env.DFORGE_BIND_WAIT || '') ? process.env.DFORGE_BIND_WAIT : '10';
  const wait = bashNumber(word);
  // bash stops the whole command there, the binding still written.
  if (wait === null) throw new ExitError(1, octalError('auto-run.sh', 457, word));
  const start = Math.floor(Date.now() / 1000);
  const end = wait === 0 ? start : start + wait + 1;
  for (;;) {
    if (arSeenOk(sid)) return true;
    if (Math.floor(Date.now() / 1000) >= end) return false;
    Atomics.wait(sleeper, 0, 0, 50);
  }
}

// Write SID's binding, wait for the cockpit's echo (2 without it), run FN,
// and when either fails put the binding's earlier bytes back, or remove it
// when there was none: FN's status.
export function arBindingAround(sid, primary, fn) {
  const f = arBindingFile(sid);
  let keep = '';
  if (isFile(f)) {
    let fd;
    try {
      [keep, fd] = makeTemp(`${f}.keep.`);
      fs.closeSync(fd);
      const st = fs.statSync(fsPath(f));
      fs.copyFileSync(fsPath(f), fsPath(keep));
      fs.chmodSync(fsPath(keep), st.mode & 0o7777);
      fs.utimesSync(fsPath(keep), st.atime, st.mtime);
    } catch {
      if (keep) remove(keep);
      return 1;
    }
  }
  const nonce = arBindingWrite(sid, primary);
  if (nonce === null) {
    if (keep) remove(keep);
    return 1;
  }
  let rc;
  if (arAckWait(sid)) rc = fn();
  else {
    warn('auto-run: the cockpit in this session does not see this run');
    rc = 2;
  }
  if (rc !== 0) {
    if (lockedStatus(f, () => arBindingRollback(f, nonce, keep)) !== 0 && keep) remove(keep);
  } else if (keep) remove(keep);
  return rc;
}

// Under the binding's lock: only while FILE still holds NONCE.
export function arBindingRollback(file, nonce, keep) {
  if (rawField(file, 'nonce') === nonce) {
    if (keep) {
      try {
        renameOver(fsPath(keep), fsPath(file));
      } catch {}
    } else remove(file);
  }
  if (keep) remove(keep);
  return 0;
}

// ---- lib/auto-run.sh: the run's state --------------------------------------

// The state object, or null when there is none.
export function arState() {
  const path = arPath();
  if (path === null || !isFile(path)) return null;
  const v = readJson(path);
  return isObject(v) ? v : null;
}

// True when an active run is bound to AR_SESSION.
export function arBound() {
  const sid = sessionVar();
  if (!sid || failAt('ar-state-read')) return false;
  const state = arState();
  return state !== null && state.active === true && state.session === sid;
}

// Apply UPDATE(state) -> state under the run file's lock: 0, 1 when it
// cannot, 3 when the run is no longer bound to this session or was replaced
// since its id was read here, before the wait.
export function arUpdate(update) {
  const path = arPath();
  if (path === null) return 1;
  const seen = rawField(path, 'runId');
  return lockedStatus(path, () => arWrite(path, update, seen));
}

// The locked write: with SEEN (the shell's AR_RUN_SEEN), the run must still be
// the one of that id.
export function arWrite(path, update, seen = process.env.AR_RUN_SEEN || '') {
  const ok = arWriteOk(path, seen);
  if (ok !== 0) return ok;
  return arPut(path, update, 'ar-update-locked');
}

export function arWriteOk(path, seen = process.env.AR_RUN_SEEN || '') {
  const v = readJson(path);
  if (isObject(v) && v.active === true && v.session === sessionVar()
    && (seen === '' || field(v, 'runId') === null || v.runId === seen)) return 0;
  warn('auto-run: no auto run is bound to this session');
  return 3;
}

// arWrite without the binding check: 0, or 1 when the state cannot be read or
// written. PAUSEAT names the seam between the write and the rename.
export function arPut(path, update, pauseAt = '') {
  return writeBeside(path, () => {
    const v = readJson(path);
    return v === undefined ? '' : jqPretty(update(v));
  }, () => {
    if (pauseAt) pause(pauseAt);
  }, true) ? 0 : 1;
}

export function arCreate(path, state) {
  return writeBeside(path, () => jqPretty(state)) ? 0 : 1;
}

// One field as ar_get prints it: a string raw, an array or object as compact
// JSON, null and false as nothing (null).
export function arGet(key) {
  const state = arState();
  if (state === null) return null;
  const v = alt(field(state, key), null);
  return v === null ? null : jqText(v);
}

export const arTranscript = sessionTranscript;
export const arBeatAge = sessionBeatAge;

// ---- lib/auto-run.sh: the run log ------------------------------------------

// Append one row to the run log of the caller's run; never fails its caller.
export function arLog(event, detail = '') {
  const path = arPath();
  return path === null ? 0 : arLogTo(path, event, detail);
}

export function arLogTo(path, event, detail = '') {
  const phase = isFile(path) ? rawField(path, 'phase') : '';
  const id = arRunId(path);
  const sdir = arStateDir(arFilePrimary(path)) ?? '';
  try {
    fs.appendFileSync(fsPath(`${sdir}/auto-run-log.tsv`),
      `${isoNow()}\t${event}\t${sessionVar()}\t${phase}\t${detail.replace(/[\t\n\r]/g, ' ')}\t${id}\n`);
  } catch {}
  return 0;
}

// The start row of a run this implementation starts: impl=node in its detail.
export function arLogStart(spec) {
  return arLog('start', `${spec} impl=node version=${arPluginVersion() ?? ''}`);
}

// ---- lib/auto-run.sh: the plugin a run runs on -----------------------------

const ROOT = fileURLToPath(new URL('../../../', import.meta.url)).replace(/\\/g, '/').replace(/\/$/, '');
let rootSpelled = null;
registerReset(() => { rootSpelled = null; });

// AR_PLUGIN_ROOT, spelled as the shell spells it. On Git Bash the wrapper
// passes its pwd and pwd -W of the root, as "<pwd>\n<pwd -W>": msysPwd of the
// native path node was started from need not be the caller's spelling.
// An inherited value naming another root is ignored.
export function arPluginRoot() {
  if (rootSpelled === null) {
    const [spelled, native] = (process.env.DFORGE_ROOT_SPELLED ?? '').split('\n');
    if (native === ROOT && spelled) rootSpelled = spelled;
    else rootSpelled = win32 ? msysPwd(ROOT) : ROOT;
  }
  return rootSpelled;
}

export function arPluginVersion() {
  return rawField(`${ROOT}/.claude-plugin/plugin.json`, 'version') || null;
}

// Warn once on stderr when this plugin's version differs from the one the
// run bound to AR_SESSION recorded, and record the first mismatch.
// AR_VERSION_CHECKED keeps the caller's child auto-run calls silent.
export function arVersionCheck() {
  if (process.env.AR_VERSION_CHECKED === '1') return;
  process.env.AR_VERSION_CHECKED = '1';
  if (!arBound()) return;
  const path = arPath();
  if (path === null) return;
  const run = rawField(path, 'version');
  if (!run) return;
  const mine = arPluginVersion();
  if (!mine || mine === run) return;
  warn(`auto run: plugin version mismatch — run ${run} at ${rawAlt(path, 'root', 'unknown')}, this call ${mine} at ${arPluginRoot()}`);
  quiet(() => lockedStatus(path, () => arPut(path, (state) => {
    if (alt(field(state, 'mismatch'), null) !== null) return state;
    // jq.exe takes the root as an argument, which MSYS rewrites to its
    // Windows spelling unless MSYS_NO_PATHCONV is set.
    const callRoot = process.env.MSYS_NO_PATHCONV === undefined ? toNative(arPluginRoot()) : arPluginRoot();
    state.mismatch = { run: field(state, 'version'), root: field(state, 'root'), call: mine, callRoot, at: isoNow() };
    return state;
  })));
}

// ---- lib/auto-run.sh: the run's workspace and its final phase --------------

// Record the working directory's checkout as the run's workspace when none is
// recorded or the recorded one is gone: 0, 1, or 4 when it is another live
// run's workspace, or, with STRICT '1', the recorded workspace is elsewhere.
export function arSettleWorkspace(strict) {
  const path = arPath();
  if (path === null) return 1;
  const primary = arFilePrimary(path);
  const here = arHere();
  if (here === null) return 1;
  const mine = (arRunsJson(primary) ?? []).find((run) => run.file === path);
  const ws = mine === undefined || alt(mine.workspace, null) === null ? '' : sub(jqText(mine.workspace));
  if (ws && isDir(ws)) {
    if (arSameCheckout(ws, here)) return 0;
    if (String(strict) !== '1') return 0;
    warn(`auto-run: the run's workspace is ${ws}; run phase execute there`);
    return 4;
  }
  // A worktree run never executes in the primary (arGuard's rule 3).
  if (sub(arGet('isolation') ?? '') !== 'in-place' && arInPrimary()) return 0;
  return arDirLocked(() => arRecordWorkspace(path, here, { lockPrimary: primary }), { lockPrimary: primary });
}

// Under the run directory's lock.
export function arRecordWorkspace(path, here, options = {}) {
  const blockers = arBlockers(here, 'worktree', path, options);
  if (blockers === null) return 1;
  const hit = blockers.find((line) => line.split('\t')[0] === 'b');
  const file = hit === undefined ? '' : hit.split('\t')[1] ?? '';
  if (file) {
    warn(`auto-run: ${here} is the workspace of auto run ${arRunId(file)} (${rawAlt(file, 'spec', 'none')})`);
    return 4;
  }
  return arUpdate((state) => {
    state.workspace = here;
    return state;
  });
}

// In the execute phase, once the attached plan's ledger has a complete line
// for every task, move the run to the final phase.
export function arEnterFinal() {
  if (sub(arGet('phase') ?? '') !== 'execute') return 0;
  let plan = sub(arGet('plan') ?? '');
  if (!plan) return 0;
  plan = captured(() => planLocate(plan));
  if (!isFile(plan)) return 0;
  const ledger = captured(() => planLedger(plan) ?? '');
  if (!ledger) return 0;
  const tasks = new Set(planTasks(plan).map((line) => line.split('\t')[0]));
  if (tasks.size === 0) return 0;
  const done = new Set(ledgerDone(ledger));
  if ([...tasks].some((task) => !done.has(task))) return 0;
  const settled = arSettleWorkspace('0');
  if (settled !== 0) return settled;
  const updated = arUpdate((state) => {
    state.phase = 'final';
    state.setupDue = false;
    return state;
  });
  if (updated !== 0) return updated;
  return arLog('phase', 'final');
}
