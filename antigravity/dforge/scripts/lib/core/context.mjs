// The budget line: lib/context.sh, the budget functions of lib/auto-run.sh and
// lib/dforge-env.sh's dforge_setting, read in process. Each function keeps its
// shell twin's inputs and output: a printed line is a string, nothing printed
// null, a test a boolean; a function whose caller reads both what it printed
// and its status returns { line, status }. The shell's CTX_* globals live in process.env, as AR_RUN_FILE
// does in session.mjs, and a call the shell makes inside $(…) runs in
// subshell(), so what it sets does not reach its caller.
import childProcess from 'node:child_process';
import fs from 'node:fs';
import SCHEMA from '../../../config/schema.mjs';
import { resolve as resolveSettings } from '../dforge-config.mjs';
import { isoNow, trAlnum } from './env.mjs';
import { msysVar, spawnFound, toNative } from './paths.mjs';
import { ledgerDone, planPrimaryRoot, planTasks, pwd } from './plan.mjs';
import { arBound, arEnterFinal, arGet, arTranscript, claudeSessionId, ssWindow } from './session.mjs';

const win32 = process.platform === 'win32';
const STATE = '.dforge';
const SESSIONS = '.claude/dforge/sessions';

export const CTX_COMPACT_PCT = 93;
export const CTX_TASK_MARGIN = 140000;
export const CTX_FINAL_PCT = 85;
export const CTX_TAIL_TASKS = 2;
export const CTX_PLAN_PCT = 150;
export const CTX_ROLLOUT_SCAN = 40;

// ---- shell primitives -------------------------------------------------------

const env = (name) => process.env[name] || '';
const homeVar = () => msysVar('HOME') || '';

// $(…): what the function sets stays inside it.
export function subshell(fn) {
  const saved = { ...process.env };
  try {
    return fn();
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
}

// $(…) cuts every trailing newline.
const sub = (text) => text.replace(/\n+$/, '');

// Bash arithmetic on a word the callers give as decimal digits.
const num = (word) => Number(word || 0);
const div = (a, b) => Math.trunc(a / b);
const kilo = (n) => div(num(n) + 500, 1000);

function fsPath(p) {
  if (!win32 || !p.startsWith('/')) return p;
  const home = msysVar('HOME');
  if (home && home.startsWith('/') && (p === home || p.startsWith(`${home}/`))) return toNative(home) + p.slice(home.length);
  return toNative(p);
}

function stat(file, bigint = false) {
  try {
    return fs.statSync(fsPath(file), { bigint });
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

function readText(file) {
  try {
    return fs.readFileSync(fsPath(file), 'utf8');
  } catch {
    return null;
  }
}

const bytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));

// basename PATH [SUFFIX]
function basename(p, suffix = '') {
  let s = p.replace(/\/+$/, '');
  if (s === '') return p === '' ? '' : '/';
  s = s.slice(s.lastIndexOf('/') + 1);
  if (suffix && s !== suffix && s.endsWith(suffix)) s = s.slice(0, -suffix.length);
  return s;
}

// The last N lines of FILE as tail -n prints them, or null when it cannot be read.
function tail(file, n) {
  let fd;
  try {
    fd = fs.openSync(fsPath(file), 'r');
  } catch {
    return null;
  }
  try {
    const size = fs.fstatSync(fd).size;
    const parts = [];
    let pos = size;
    let seen = 0;
    while (pos > 0) {
      const len = Math.min(65536, pos);
      pos -= len;
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, pos);
      for (let i = len - 1; i >= 0; i--) {
        if (buf[i] !== 10 || pos + i === size - 1) continue;
        if (++seen === n) {
          parts.unshift(buf.subarray(i + 1));
          return Buffer.concat(parts).toString('utf8');
        }
      }
      parts.unshift(buf);
    }
    return Buffer.concat(parts).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

// The first line of FILE as head -n 1 prints it, or null.
function head(file) {
  const text = readText(file);
  if (text === null) return null;
  const i = text.indexOf('\n');
  return i < 0 ? text : text.slice(0, i + 1);
}

// ls -t PATHS: the newest first, ties by name; a path that is gone is left out.
function newestFirst(paths) {
  return paths
    .map((p) => ({ p, m: stat(p, true)?.mtimeNs ?? null }))
    .filter((x) => x.m !== null)
    .sort((a, b) => (a.m > b.m ? -1 : a.m < b.m ? 1 : bytes(a.p, b.p)))
    .map((x) => x.p);
}

// DIR/PREFIX*SUFFIX as bash globs it: no dotfiles; a directory is left out.
function glob(dir, prefix, suffix) {
  let names;
  try {
    names = fs.readdirSync(fsPath(dir));
  } catch {
    return [];
  }
  return names
    .filter((n) => !n.startsWith('.') && n.startsWith(prefix) && n.endsWith(suffix) && n.length >= prefix.length + suffix.length)
    .map((n) => `${dir}/${n}`)
    .filter((p) => !isDir(p));
}

function git(args) {
  const result = spawnFound('git', args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}

// dforge_self_ignore DIR
function selfIgnore(dir) {
  if (!isDir(dir) || lstat(dir)?.isSymbolicLink() || lstat(`${dir}/.gitignore`)) return;
  try {
    fs.writeFileSync(fsPath(`${dir}/.gitignore`), '*\n', { flag: 'wx' });
  } catch {}
}

// ---- what jq reads and prints ----------------------------------------------

class JqError extends Error {}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// A // B
const alt = (v, fallback) => (v === undefined || v === null || v === false ? fallback : v);

// .KEY: null on null or a missing key; a value with no keys is jq's error.
function field(v, key) {
  if (v === null || v === undefined) return null;
  if (!isObject(v)) throw new JqError(key);
  return Object.hasOwn(v, key) ? v[key] : null;
}

function jqType(v) {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'number') return 'number';
  if (typeof v === 'string') return 'string';
  return Array.isArray(v) ? 'array' : 'object';
}

function rank(v) {
  return ['null', 'boolean', 'number', 'string', 'array', 'object'].indexOf(jqType(v)) + (v === true ? 0.5 : 0);
}

function jqCompare(a, b) {
  const r = rank(a) - rank(b);
  if (r !== 0) return r;
  if (typeof a === 'number') return a - b;
  if (typeof a === 'string') return bytes(a, b);
  if (Array.isArray(a)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      const c = jqCompare(a[i], b[i]);
      if (c !== 0) return c;
    }
    return a.length - b.length;
  }
  if (isObject(a)) {
    const ka = Object.keys(a).sort(bytes);
    const kb = Object.keys(b).sort(bytes);
    const c = jqCompare(ka, kb);
    if (c !== 0) return c;
    for (const k of ka) {
      const d = jqCompare(a[k], b[k]);
      if (d !== 0) return d;
    }
  }
  return 0;
}

const jqEqual = (a, b) => jqCompare(a, b) === 0;

// A + B
function jqAdd(a, b) {
  if (a === null) return b;
  if (b === null) return a;
  const t = jqType(a);
  if (t !== jqType(b)) throw new JqError('add');
  if (t === 'number') return a + b;
  if (t === 'string') return a + b;
  if (t === 'array') return [...a, ...b];
  if (t === 'object') return { ...a, ...b };
  throw new JqError('add');
}

// jq -r's text for one output, without its newline.
function jqRaw(v) {
  if (typeof v === 'string') return v;
  return JSON.stringify(v, null, 2).replace(/\x7f/g, '\\u007f');
}

// The one JSON value TEXT holds, or undefined where jq fails.
function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// jq -R -n '[inputs | select(length > 0) | (try fromjson catch null) | objects]'
function lineObjects(text) {
  return text.replace(/\r/g, '').split('\n').filter((l) => l.length > 0).map(parse).filter(isObject);
}

// $(jq -r FILTER) on one value: FILTER(v) is its output or undefined, and a
// JqError is jq failing; either prints nothing.
function rawOut(fn) {
  let v;
  try {
    v = fn();
  } catch (error) {
    if (error instanceof JqError) return '';
    throw error;
  }
  return v === undefined ? '' : sub(jqRaw(v));
}

// ---- lib/dforge-env.sh ------------------------------------------------------

// The setting in force, read as `dforge-config get KEY` reads it, or DEFAULT
// when it cannot answer.
export function dforgeSetting(key, dflt) {
  let value = '';
  if (!process.env.DFORGE_NO_SETTINGS) {
    try {
      if (Object.hasOwn(SCHEMA, key)) value = sub(`${resolveSettings(process.env, () => {})[key]}\n`);
    } catch {
      value = '';
    }
    value = value.replace(/\r/g, '');
  }
  return value || dflt;
}

// ---- lib/auto-run.sh: the budget rule ----------------------------------------

export function arHard(budget, window) {
  let hard = div(num(budget) * 125, 100);
  const point = div(num(window) * 93, 100) - 40000;
  if (hard > point) hard = point;
  if (hard < num(budget)) hard = num(budget);
  return String(hard);
}

// ---- lib/context.sh: the transcript -----------------------------------------

// What ctx_native prints: cygpath -w's line under Git Bash, else PATH.
export function ctxNative(p) {
  return win32 ? `${toNative(p).replace(/\//g, '\\')}\n` : p;
}

// What ctx_posix prints: cygpath -u's line under Git Bash, else PATH.
export function ctxPosix(p) {
  if (!win32) return p;
  const result = childProcess.spawnSync('cygpath', ['-u', p], { encoding: 'utf8' });
  return result.error ? p : result.stdout;
}

export function ctxKey(p) {
  return trAlnum(sub(ctxNative(p)));
}

// $PWD, the checkout's top level and its primary's.
export function ctxCandidates() {
  const lines = [pwd()];
  const result = git(['rev-parse', '--show-toplevel']);
  if (result.status !== 0) return lines;
  lines.push(sub(result.stdout));
  const primary = planPrimaryRoot('.');
  if (primary !== null) lines.push(primary);
  return lines;
}

const projectsDir = () => `${process.env.CLAUDE_CONFIG_DIR || `${homeVar()}/.claude`}/projects`;

// $(jq -r '.KEY // empty' < FILE 2>/dev/null | tr -d '\r')
function recordField(file, key) {
  const v = parse(readText(file) ?? '');
  return sub(rawOut(() => (v === undefined ? undefined : alt(field(v, key), undefined))).replace(/\r/g, ''));
}

// Sets CTX_TRANSCRIPT and CTX_SOURCE (record | record? | guessed); false when
// no transcript is found.
export function ctxFindTranscript() {
  process.env.CTX_TRANSCRIPT = '';
  process.env.CTX_SOURCE = '';
  // No agy transcript reader exists yet, so any transcript or rollout found
  // from an Antigravity conversation belongs to another session.
  if (process.env.ANTIGRAVITY_CONVERSATION_ID) return false;
  const own = claudeSessionId();
  if (own) {
    const found = subshell(() => arTranscript(own));
    process.env.CTX_TRANSCRIPT = found ?? '';
    if (found === null) return false;
    process.env.CTX_SOURCE = 'record';
    return true;
  }
  const cands = subshell(() => ctxCandidates());
  for (const c of cands) {
    if (!c) continue;
    const key = ctxKey(c);
    const rec = `${homeVar()}/${SESSIONS}/${key}.json`;
    if (!isFile(rec)) continue;
    let tp = recordField(rec, 'transcript_path');
    if (!tp) continue;
    tp = sub(ctxPosix(tp));
    if (!isFile(tp)) continue;
    process.env.CTX_TRANSCRIPT = tp;
    process.env.CTX_SOURCE = 'record';
    const sid = recordField(rec, 'session_id');
    const newest = newestFirst(glob(`${projectsDir()}/${key}`, '', '.jsonl'))[0] ?? '';
    if (newest && sid && basename(newest, '.jsonl') !== sid) process.env.CTX_SOURCE = 'record?';
    return true;
  }
  for (const c of cands) {
    if (!c) continue;
    const newest = newestFirst(glob(`${projectsDir()}/${ctxKey(c)}`, '', '.jsonl'))[0];
    if (newest) {
      process.env.CTX_TRANSCRIPT = newest;
      process.env.CTX_SOURCE = 'guessed';
      return true;
    }
  }
  return false;
}

// VALUE once a positive integer, else null.
export function ctxCount(value) {
  const v = String(value ?? '').replace(/\r/g, '');
  return /^[1-9][0-9]*$/.test(v) ? v : null;
}

// The token count in transcript TEXT, or null.
export function ctxReduce(text) {
  const out = rawOut(() => {
    let state = {};
    for (const o of lineObjects(text)) {
      if (!jqEqual(alt(field(o, 'isSidechain'), false), false)) continue;
      const type = field(o, 'type');
      if (jqEqual(type, 'system') && jqEqual(field(o, 'subtype'), 'compact_boundary')) {
        const t = field(field(o, 'compactMetadata'), 'postTokens');
        state = { b: typeof t === 'number' && t === Math.floor(t) && t > 0 ? t : null };
        continue;
      }
      if (!jqEqual(type, 'assistant')) continue;
      const message = field(o, 'message');
      if (jqEqual(alt(field(message, 'model'), ''), '<synthetic>')) continue;
      const usage = field(message, 'usage');
      if (jqType(usage) !== 'object') continue;
      const t = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens']
        .map((key) => alt(field(usage, key), 0))
        .reduce((a, b) => jqAdd(a, b));
      if (jqCompare(t, 0) > 0) state = { ...state, a: t };
    }
    const v = alt(alt(state.a, null), alt(state.b, null));
    return v === null ? undefined : v;
  });
  return out || null;
}

// The context size FILE's transcript holds, or null.
export function ctxMeasure(file) {
  let out = ctxReduce(tail(file, 400) ?? '') ?? '';
  if (!out) out = ctxReduce(readText(file) ?? '') ?? '';
  return ctxCount(out);
}

// The context size at FILE's first main-chain response, or null: what a
// session holds before it has read anything. That entry sits near the top,
// so only the first megabytes are read.
export function ctxFirstMeasure(file) {
  let text;
  try {
    const fd = fs.openSync(fsPath(file), 'r');
    try {
      const buf = Buffer.alloc(4 << 20);
      text = buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, 0)).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
  for (const o of lineObjects(text)) {
    if (o.type !== 'assistant' || (o.isSidechain ?? false) !== false) continue;
    const usage = o.message?.usage;
    if (o.message?.model === '<synthetic>' || typeof usage !== 'object' || usage === null) continue;
    const t = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens']
      .map((key) => Number(usage[key]) || 0)
      .reduce((a, b) => a + b);
    if (t > 0) return t;
  }
  return null;
}

export function ctxModelReduce(text) {
  const out = rawOut(() => {
    let last;
    for (const o of lineObjects(text)) {
      if (!(jqEqual(alt(field(o, 'isSidechain'), false), false) && jqEqual(field(o, 'type'), 'assistant'))) continue;
      const model = alt(field(field(o, 'message'), 'model'), null);
      if (model !== null && !jqEqual(model, '<synthetic>')) last = model;
    }
    return last;
  });
  return out || null;
}

// What ctx_model prints: the model of the last main-chain assistant entry.
export function ctxModel(file) {
  let out = ctxModelReduce(tail(file, 400) ?? '') ?? '';
  if (!out) out = ctxModelReduce(readText(file) ?? '') ?? '';
  return out;
}

// What ctx_window_sid prints.
export function ctxWindowSid() {
  if (claudeSessionId()) return claudeSessionId();
  if (env('CTX_TRANSCRIPT')) return `${basename(env('CTX_TRANSCRIPT'), '.jsonl')}\n`;
  return '';
}

// Sets CTX_WINDOW_FOUND and CTX_WINDOW_SOURCE (session file | table), and
// CTX_WINDOW_DROPPED to the model of a session file naming another model.
export function ctxWindowLookup(model, sid) {
  let w = '';
  process.env.CTX_WINDOW_SOURCE = '';
  process.env.CTX_WINDOW_DROPPED = '';
  const read = sid ? subshell(() => ssWindow(sid, model)) : null;
  if (read?.window !== undefined) {
    w = sub(read.window);
    process.env.CTX_WINDOW_SOURCE = 'session file';
  } else {
    if (read?.dropped !== undefined) process.env.CTX_WINDOW_DROPPED = sub(read.dropped);
    if (/haiku/.test(model)) w = '200000';
    else if (/^claude-(fable|opus|sonnet)-5-/.test(model)) w = '1000000';
    if (w) process.env.CTX_WINDOW_SOURCE = 'table';
  }
  process.env.CTX_WINDOW_FOUND = w;
}

export function ctxWindowPrime(model) {
  const sid = sub(subshell(() => ctxWindowSid()));
  ctxWindowLookup(model, sid);
  process.env.CTX_WINDOW_CACHE_KEY = `${model}|${sid}`;
  process.env.CTX_WINDOW_CACHE_SOURCE = env('CTX_WINDOW_SOURCE');
  process.env.CTX_WINDOW_CACHE_VALUE = env('CTX_WINDOW_FOUND');
  process.env.CTX_WINDOW_CACHE_DROPPED = env('CTX_WINDOW_DROPPED');
}

// The model's window, or null; SID: the window's session when not given.
export function ctxModelWindow(model, ...rest) {
  const sid = rest.length >= 1 ? rest[0] : sub(subshell(() => ctxWindowSid()));
  if ((process.env.CTX_WINDOW_CACHE_KEY ?? '') === `${model}|${sid}`) {
    process.env.CTX_WINDOW_SOURCE = env('CTX_WINDOW_CACHE_SOURCE');
    process.env.CTX_WINDOW_FOUND = env('CTX_WINDOW_CACHE_VALUE');
    process.env.CTX_WINDOW_DROPPED = env('CTX_WINDOW_CACHE_DROPPED');
  } else {
    ctxWindowLookup(model, sid);
  }
  return env('CTX_WINDOW_FOUND') || null;
}

// ---- lib/context.sh: Codex rollouts -----------------------------------------

export function ctxRolloutReduce(text) {
  const out = rawOut(() => {
    let last;
    for (const o of lineObjects(text)) {
      if (!jqEqual(field(o, 'type'), 'event_msg')) continue;
      const payload = o.payload;
      if (!isObject(payload) || !jqEqual(field(payload, 'type'), 'token_count')) continue;
      if (!isObject(payload.info) || !isObject(payload.info.last_token_usage)) continue;
      const tokens = payload.info.last_token_usage.input_tokens;
      if (typeof tokens === 'number') last = tokens;
    }
    return last;
  });
  return out || null;
}

export function ctxMeasureRollout(file) {
  let out = ctxRolloutReduce(tail(file, 400) ?? '') ?? '';
  if (!out) out = ctxRolloutReduce(readText(file) ?? '') ?? '';
  return ctxCount(out);
}

// Rollout paths newest-first: day directories (DIR/*/*/*) newest-first, files
// by modification time inside each.
export function ctxRolloutFiles(dir) {
  const days = [];
  const walk = (at, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(fsPath(at), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (depth === 3) days.push(`${at}/${entry.name}`);
      else walk(`${at}/${entry.name}`, depth + 1);
    }
  };
  if (!lstat(dir)?.isSymbolicLink()) walk(dir, 1);
  return days.sort(bytes).reverse().flatMap((day) => newestFirst(glob(day, 'rollout-', '.jsonl')));
}

// Sets CTX_ROLLOUT to this session's rollout; false when none matches.
export function ctxFindRollout() {
  process.env.CTX_ROLLOUT = '';
  if (process.env.ANTIGRAVITY_CONVERSATION_ID) return false;
  const sessions = `${process.env.CODEX_HOME || `${homeVar()}/.codex`}/sessions`;
  if (!isDir(sessions)) return false;
  const cands = sub(subshell(() => ctxCandidates()).filter(Boolean).map((c) => `${ctxNative(c)}\n`).join('')).split('\n');
  let n = 0;
  for (const f of ctxRolloutFiles(sessions)) {
    if (!f) continue;
    n += 1;
    if (n > CTX_ROLLOUT_SCAN) return false;
    const v = parse((head(f) ?? '').replace(/\r/g, ''));
    const cwd = rawOut(() => {
      if (v === undefined) return undefined;
      const payload = field(v, 'payload');
      const o = alt(field(payload, 'originator'), '');
      if (jqEqual(o, 'codex_exec') || jqEqual(o, 'Claude Code') || jqEqual(alt(field(payload, 'source'), ''), 'exec')) return undefined;
      return alt(field(payload, 'cwd'), undefined);
    });
    if (!cwd) continue;
    const patterns = cwd.split('\n');
    if (cands.some((line) => patterns.includes(line))) {
      process.env.CTX_ROLLOUT = f;
      return true;
    }
  }
  return false;
}

// ---- lib/context.sh: the budget ---------------------------------------------

// autoCompactWindow from the user, project and local settings, the last file
// that sets it winning; '' when none does.
export function ctxAutoCompactWindow() {
  const files = [`${process.env.CLAUDE_CONFIG_DIR || `${homeVar()}/.claude`}/settings.json`];
  const project = env('CLAUDE_PROJECT_DIR');
  if (project) files.push(`${project}/.claude/settings.json`, `${project}/.claude/settings.local.json`);
  let acw = '';
  for (const f of files) {
    if (!isFile(f)) continue;
    const v = parse(readText(f) ?? '');
    const out = rawOut(() => {
      if (v === undefined) return undefined;
      const w = field(v, 'autoCompactWindow');
      return typeof w === 'number' ? Math.floor(w) : undefined;
    });
    const value = sub(out.replace(/\r/g, ''));
    if (value) acw = value;
  }
  return acw;
}

export function ctxWindow(model) {
  let window = subshell(() => ctxModelWindow(model));
  if (window === null) return null;
  const acw = ctxAutoCompactWindow();
  if (acw && num(acw) > 0 && num(acw) < num(window)) window = acw;
  return window;
}

export function ctxBudget(model) {
  const window = ctxWindow(model);
  if (window === null) return null;
  let budget = div(num(window) * CTX_COMPACT_PCT, 100) - CTX_TASK_MARGIN;
  if (budget < div(num(window), 5)) budget = div(num(window), 5);
  return String(budget);
}

export function ctxFinalBudget(model) {
  const window = ctxWindow(model);
  return window === null ? null : String(div(num(window) * CTX_FINAL_PCT, 100));
}

// The pinned task budget: DFORGE_BUDGET, else the handoffTokens setting; ''.
export function ctxPinnedBudget() {
  const value = env('DFORGE_BUDGET');
  if (/^[0-9]+$/.test(value)) {
    const v = value.replace(/^0+/, '');
    if (!v) return '';
    if (v.length <= 7 && num(v) <= 2000000) return v;
  }
  const pinned = dforgeSetting('handoffTokens', '0');
  return /^[0-9]+$/.test(pinned) && pinned !== '0' ? pinned : '';
}

// ctx_plan_mode PLAN_SRC LEDGER: [] where the shell prints nothing,
// ['tail', R] for --tail R, ['final'] for --final.
export function ctxPlanMode(planSrc, ledger) {
  const done = new Set(isFile(ledger) ? ledgerDone(ledger) : []);
  const tasks = new Set(planTasks(planSrc).map((row) => row.split('\t')[0]));
  if (tasks.size === 0) return [];
  const remaining = [...tasks].filter((n) => !done.has(n)).length;
  if (remaining === 0) return ['final'];
  return remaining <= CTX_TAIL_TASKS ? ['tail', String(remaining)] : [];
}

export function ctxPlanBudget(model, mode = '') {
  const final = ctxFinalBudget(model);
  if (final === null) return null;
  let task = '';
  if ((mode || 'strict') !== 'relaxed') task = ctxPinnedBudget();
  if (!task) task = ctxBudget(model) ?? '';
  let plan = div(num(task) * CTX_PLAN_PCT, 100);
  if (plan > num(final)) plan = num(final);
  return String(plan);
}

export function ctxHard(model) {
  const window = ctxWindow(model);
  if (window === null) return null;
  let budget = ctxPinnedBudget();
  if (!budget) {
    budget = ctxBudget(model);
    if (budget === null) return null;
  }
  return arHard(budget, window);
}

export function ctxPrimaryRoot() {
  return planPrimaryRoot('.');
}

// Append one row to budget-log.tsv; never fails its caller.
export function ctxLogObservation(tokens) {
  const primary = subshell(() => ctxPrimaryRoot());
  if (primary === null) return 0;
  const base = `${primary}/${STATE}/sdd`;
  try {
    fs.mkdirSync(fsPath(base), { recursive: true });
  } catch {
    return 0;
  }
  selfIgnore(base);
  let sid;
  if (env('CTX_SOURCE') === 'rollout') {
    const v = parse((head(env('CTX_ROLLOUT')) ?? '').replace(/\r/g, ''));
    sid = rawOut(() => (v === undefined ? undefined : alt(field(field(v, 'payload'), 'session_id'), undefined)));
  } else {
    sid = sub(subshell(() => ctxWindowSid()));
  }
  try {
    fs.appendFileSync(fsPath(`${base}/budget-log.tsv`), `${isoNow()}\t${tokens}\t${env('DFORGE_BUDGET_CALLER') || 'direct'}\t${sid}\n`);
  } catch {}
  return 0;
}

export function ctxSourceText() {
  if (env('CTX_WINDOW_SOURCE') === 'session file') return `${env('CTX_SOURCE')}, window session file`;
  if (env('CTX_WINDOW_SOURCE') === 'table' && env('CTX_WINDOW_DROPPED')) return `${env('CTX_SOURCE')}, window table (session file names ${env('CTX_WINDOW_DROPPED')})`;
  return env('CTX_SOURCE');
}

// ctx_line [final | tail R | plan | finish]: { line, status } — 0 ok,
// 5 handoff, 3 unknown. moveToFinal false leaves a bound run in its phase.
export function ctxLine(kind = '', count = '', { moveToFinal = true } = {}) {
  let budget = '';
  let model = '';
  let found = 0;
  let claude = '';
  let rollout = '';
  let label = 'budget';
  let limit = 'task';
  let phase = '';
  let finishing = 0;
  let hard = '';
  process.env.CTX_TOKENS = '';
  const mode = subshell(() => dforgeSetting('handoffMode', 'strict'));
  if (kind === 'final') {
    label = 'budget (final)';
    finishing = 1;
    if (mode === 'relaxed') limit = 'final';
  }
  if (kind === 'tail') {
    if (mode === 'relaxed') limit = 'final';
    else finishing = 1;
    label = (count || '1') === '1' ? 'budget (last task)' : `budget (last ${count} tasks)`;
  }
  if (kind === 'plan') {
    label = 'budget (plan)';
    limit = 'plan';
  }
  if (kind === 'finish') {
    label = 'budget (finishing)';
    if (mode === 'relaxed') {
      limit = 'final';
      finishing = 1;
    } else {
      limit = 'hard';
    }
  }
  if (kind !== 'plan') {
    process.env.AR_SESSION = env('AR_SESSION') || claudeSessionId();
    if (arBound()) {
      if (kind === 'final' && moveToFinal) arEnterFinal();
      phase = sub(subshell(() => arGet('phase')) ?? '');
    }
  }
  if (limit === 'task' && mode === 'relaxed') {
    limit = 'relaxed';
    label = 'budget (relaxed)';
  }
  if (ctxFindTranscript()) claude = env('CTX_TRANSCRIPT');
  if (!claudeSessionId() || env('CTX_SOURCE') !== 'record') {
    if (ctxFindRollout()) rollout = env('CTX_ROLLOUT');
  }
  if (rollout && (!claude || newer(rollout, claude))) {
    process.env.CTX_TRANSCRIPT = rollout;
    process.env.CTX_SOURCE = 'rollout';
    const tokens = subshell(() => ctxMeasureRollout(rollout));
    if (tokens === null) return { line: `${label}: unknown — unknown — no usage entry in ${rollout}`, status: 3 };
    process.env.CTX_TOKENS = tokens;
    ctxLogObservation(tokens);
    return { line: `${label}: ${kilo(tokens)}k measured — unknown — source: rollout`, status: 3 };
  }
  if (claude) {
    found = 1;
    process.env.CTX_TRANSCRIPT = claude;
    model = subshell(() => ctxModel(claude));
  }
  ctxWindowPrime(model);
  const $ = (fn) => subshell(fn);
  if (mode !== 'relaxed') hard = $(() => ctxHard(model)) ?? '';
  if (limit === 'final' || limit === 'relaxed') budget = $(() => ctxFinalBudget(model)) ?? '';
  else if (limit === 'hard' || (limit === 'plan' && hard)) budget = hard;
  else if (limit === 'plan') budget = $(() => ctxPlanBudget(model, mode)) ?? '';
  else {
    budget = $(() => ctxPinnedBudget());
    if (!budget) budget = $(() => ctxBudget(model)) ?? '';
  }
  const of = budget ? ` of ${kilo(budget)}k` : '';
  if (found === 0) return { line: `${label}: unknown${of} — unknown — no transcript found`, status: 3 };
  const tokens = $(() => ctxMeasure(env('CTX_TRANSCRIPT')));
  if (tokens === null) return { line: `${label}: unknown${of} — unknown — no usage entry in ${env('CTX_TRANSCRIPT')}`, status: 3 };
  process.env.CTX_TOKENS = tokens;
  ctxLogObservation(tokens);
  const tk = kilo(tokens);
  const dropped = env('CTX_WINDOW_DROPPED');
  if (!budget) return { line: `${label}: ${tk}k measured — unknown — the model's window is unknown${dropped ? ` (session file names ${dropped})` : ''}`, status: 3 };
  const bk = kilo(budget);
  const pct = div(num(tokens) * 100, num(budget));
  let past = false;
  if (finishing === 1) past = Boolean(hard) && num(tokens) >= num(hard);
  else past = num(tokens) >= num(budget);
  // A run's early boundary; relaxed mode reads no pinned task budget.
  if (!past && phase === 'execute' && kind === '' && /^(task-close|task-brief):/.test(env('DFORGE_BUDGET_CALLER'))) {
    const task = mode === 'relaxed' ? $(() => ctxBudget(model)) ?? '' : budget;
    if (task) past = num(tokens) >= Math.max(num(budget) - div(num(task), 5), 1);
  }
  const verdict = past ? 'handoff' : 'ok';
  return { line: `${label}: ${tk}k of ${bk}k (${pct}%) — ${verdict} — source: ${ctxSourceText()}`, status: past ? 5 : 0 };
}

// [ A -nt B ]
function newer(a, b) {
  const x = stat(a, true);
  const y = stat(b, true);
  return Boolean(x && (!y || x.mtimeNs > y.mtimeNs));
}
