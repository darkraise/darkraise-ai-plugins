// scripts/auto-run's Node port: main(argv) with the shell body's argument
// grammar, output and exit codes, for the subcommands the bash wrapper above
// that body sends here.
import fs from 'node:fs';
import { resolve as resolveSettings } from '../dforge-config.mjs';
import { now } from './env.mjs';
import { msysVar, toNative } from './paths.mjs';
import { ExitError, planLedgerAny } from './plan.mjs';
import {
  arBound, arGet, arLog, arLogFile, arPathCache, arRunLive, arRunPrimary, arRunsJson, arSeenOk, arState, arStateDir,
  arVersionCheck, fsPath, jqCompare, jqPretty, sameFile, sessionSafe,
} from './session.mjs';

const USAGE = `usage: auto-run [--session ID] start --spec P [--register R] [--isolation worktree|in-place] [--force]
       auto-run [--session ID] resume [--run ID]
       auto-run list
       auto-run [--session ID] status | pending | task-complete | resumed | switch | stalled | carried
       auto-run [--session ID] cd-prefix [--dir DIR]
       auto-run [--session ID] setup-branch NAME
       auto-run [--session ID] compacted [--seconds N]
       auto-run [--session ID] attach --plan P
       auto-run [--session ID] phase spec|plan|execute|final|finish
       auto-run [--session ID] clear [--phase]
       auto-run [--session ID] rebind --to ID --run RUN
       auto-run [--session ID] failure [--reason TEXT]
       auto-run [--session ID] decision add --id ID --question Q [--options O] [--opus-reason R] [--task N]
       auto-run [--session ID] decision list | decision clear [--id ID]
       auto-run [--session ID] ruling add TEXT | ruling list
       auto-run [--session ID] stop [--reason TEXT] | stop --stale
       auto-run [--session ID] after-compact
       auto-run [--session ID] due --tokens N
       auto-run [--session ID] review-skip FAMILY [--until EPOCH] | review-skipped FAMILY
       auto-run [--session ID] api-error [--clear]
       auto-run [--session ID] total compactionSeconds|holds|stalls|apiErrors|reconcilePrompts|panelFailures
       auto-run [--session ID] counters | log
       auto-run preflight --isolation worktree|in-place
pending prints compact, after-compact, handoff, clear, resume, switch or none.
clear --phase is for a phase transition (the switch or finishing) and never a
      self-resume; a plain clear is one, and the third in a row stops the run
      (exit 5).
stop --stale stops every run here whose owner session is gone, from any
      session, and prints each one's pending decisions and rulings; exit 3
      when no owner is gone.
list prints one line per run of this repository: its id, state, phase,
      isolation, owner session and liveness, workspace and spec.
resume resumes the stopped run whose workspace (its home while it has none)
      is this checkout, or the run --run names; exit 4 lists the candidates.
api-error counts a turn that ended on an API error; the tenth in a row stops
      the run (exit 5). --clear and task-complete reset the count.
total adds one to a run total of an active run, bound or not (hooks book
      them); counters prints the totals, bound or not; log prints the run
      log, bound or not (exit 3 when there is none). All three follow the
      session's binding to a run in another checkout, as every command
      does, and otherwise act on this checkout's.
cd-prefix prints "cd '<checkout>' && " when the run's checkout (or DIR) is
      outside the directory this session started in, and nothing otherwise.
task-complete, phase execute|final|finish, setup-branch, clear and switch
      change nothing outside the run's repository: they exit 7 and print the
      command to run instead.
preflight prints what would stop an unattended run (free space below
      DFORGE_PREFLIGHT_FREE percent, default 15; a refused git write; with
      --isolation worktree a refused scratch worktree), or preflight: ok, then
      one line per review family; it needs no run and exits 0.
due books a compaction (exit 6) when N tokens reach the run's limit and nothing
      is pending, and prints the limit, hard and the pending action; exit 3
      when the model's window is unknown. phase plan|execute|final,
      task-complete and ruling add print the run's budget line last
      (AR_NO_BUDGET_LINE=1 leaves it out).
review-skipped exits 0 while the review family is skipped after a quota
      failure (review-skip records one), 1 when it is not.
Exit: 0 done; 1 failed (no handoff file, or node failed); 2 usage; 3 no run bound to this session;
      4 refused; 5 the run stopped, or handoff; 6 compact; 7 run from another checkout: run the printed command.
`;

const out = (text) => process.stdout.write(text);
const warn = (text) => process.stderr.write(`${text}\n`);

function usage() {
  process.stderr.write(USAGE);
  return 2;
}

// ---- what jq reads and prints ----------------------------------------------

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// A // B
const alt = (v, fallback) => (v === undefined || v === null || v === false ? fallback : v);
const field = (state, key) => (Object.hasOwn(state, key) ? state[key] : null);

// jq's text for a value in \(…): a string raw, anything else as jq -c prints it.
function jqText(v) {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'object') return JSON.stringify(v).replace(/\x7f/g, '\\u007f');
  return String(v);
}

// jq's length; undefined where jq fails (a boolean has none).
function jqLength(v) {
  if (v === null) return 0;
  if (typeof v === 'boolean') return undefined;
  if (typeof v === 'number') return Math.abs(v);
  if (typeof v === 'string') return [...v].length;
  return Array.isArray(v) ? v.length : Object.keys(v).length;
}

// (. // 0) | tonumber? // 0
function jqNumber(v) {
  const x = alt(v, 0);
  if (typeof x === 'number') return x;
  if (typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x))) return Number(x);
  return 0;
}

// ---- the subcommands --------------------------------------------------------

// ar_status: the run's line, null where jq fails on the state.
function statusLine(state) {
  const f = (key) => field(state, key);
  const decisions = jqLength(f('decisions'));
  if (decisions === undefined) return null;
  return `auto run: ${jqText(f('phase'))} — regime ${jqText(f('regime'))} — pending ${jqText(alt(f('pending'), 'none'))}`
    + ` — ${jqText(f('compactions'))} compactions — ${jqText(f('resumes'))} resumes — ${decisions} pending decisions`
    + ` — spec ${jqText(f('spec'))} — plan ${jqText(alt(f('plan'), 'none'))} — base ${jqText(alt(f('base'), 'none'))}`
    + ` — register ${jqText(f('register'))} — isolation ${jqText(alt(f('isolation'), 'worktree'))}`
    + `${alt(f('branch'), null) !== null ? ` — branch ${jqText(f('branch'))}` : ''}${f('setupDue') === true ? ' — setup due' : ''}`;
}

// "api rungs: off" when the Decisions API is off and every API budget cap is
// 0; nothing when the settings cannot be read.
function apiRungs() {
  if (process.env.DFORGE_NO_SETTINGS) {
    out('api rungs: off\n');
    return;
  }
  let settings;
  try {
    settings = JSON.parse(JSON.stringify(resolveSettings(process.env, () => {})));
  } catch {
    return;
  }
  if (!isObject(settings)) return;
  const f = (key) => field(settings, key);
  if (alt(f('decisionApi'), 'off') !== 'off') return;
  if (![f('apiBudgetAnthropic'), f('apiBudgetOpenai'), f('apiBudgetAgentRouter')].every((v) => jqNumber(v) === 0)) return;
  out('api rungs: off\n');
}

function status(args) {
  if (args.length !== 0) return usage();
  if (!arBound()) {
    warn('auto-run: no auto run is bound to this session');
    return 3;
  }
  const state = arState();
  if (state === null) return 1;
  const line = statusLine(state);
  if (line === null) return 5;
  // $(… | tr -d '\r'), then printf '%s\n'
  out(`${line.replace(/\r/g, '').replace(/\n+$/, '')}\n`);
  out(arSeenOk(process.env.AR_SESSION) ? 'cockpit: sees this run\n' : 'cockpit: does not see this run\n');
  apiRungs();
  return 0;
}

// ---- the read-only subcommands ---------------------------------------------

const NOT_BOUND = 'auto-run: no auto run is bound to this session';

function bound() {
  if (arBound()) return true;
  warn(NOT_BOUND);
  return false;
}

// $(…) cuts every trailing newline.
const sub = (text) => text.replace(/\n+$/, '');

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

function stat(file) {
  try {
    return fs.statSync(fsPath(file));
  } catch {
    return null;
  }
}

// .KEY: null on null, undefined (jq's error) on a value that has no keys.
function jqField(v, key) {
  if (v === null) return null;
  return isObject(v) ? field(v, key) : undefined;
}

// .[]: an array's elements, an object's values; undefined where jq fails.
function jqEach(v) {
  if (Array.isArray(v)) return v;
  return isObject(v) ? Object.values(v) : undefined;
}

// jq's == on a string.
const jqIs = (v, text) => typeof v === 'string' && v === text;

// jq -r's text for one output: a string raw, anything else as jq prints it.
const rawText = (v) => (typeof v === 'string' ? v : sub(jqPretty(v)));
// jq -c's text for one output.
const compactText = (v) => JSON.stringify(v).replace(/\x7f/g, '\\u007f');

// jq's lines through tr -d '\r'.
function print(lines) {
  out(lines.map((line) => `${line}\n`).join('').replace(/\r/g, ''));
}

// Lines a pipeline from ar_state prints: the run's state is read again, and a
// state that is gone fails the pipeline (status 1) with nothing printed.
function fromState(each) {
  const state = arState();
  if (state === null) return 1;
  const lines = [];
  const rc = each(state, lines);
  print(lines);
  return rc;
}

function pending(args) {
  if (args.length !== 0) return usage();
  if (!bound()) return 3;
  return fromState((state, lines) => {
    lines.push(rawText(alt(field(state, 'pending'), 'none')));
    return 0;
  });
}

// (.KEY // [])[] printed by TEXT, each line; 5 where jq fails.
function listed(key, text) {
  return fromState((state, lines) => {
    const items = jqEach(alt(field(state, key), []));
    if (items === undefined) return 5;
    for (const item of items) lines.push(text(item));
    return 0;
  });
}

function decision(args) {
  if (args[0] !== 'list') return usage();
  if (args.length !== 1) return usage();
  if (!bound()) return 3;
  return listed('decisions', compactText);
}

function ruling(args) {
  if (args.length !== 1 || args[0] !== 'list') return usage();
  if (!bound()) return 3;
  return listed('rulings', rawText);
}

// ar_counters, bound or not: any failure reads as no run in this checkout.
function counters(args) {
  if (args.length !== 0) return usage();
  const state = arState();
  const lines = [];
  let ok = state !== null;
  if (ok) {
    const t = alt(field(state, 'totals'), {});
    const total = (key) => jqText(alt(jqField(t, key), 0));
    if (!isObject(t)) {
      ok = false;
    } else {
      lines.push(`compactions: ${jqText(alt(field(state, 'compactions'), 0))} (${total('compactionSeconds')} s)`,
        `holds: ${total('holds')}`, `stalls: ${total('stalls')}`, `API errors: ${total('apiErrors')}`,
        `reconcile prompts: ${total('reconcilePrompts')}`, `panel failures: ${total('panelFailures')}`);
      const m = field(state, 'mismatch');
      if (m !== null) {
        if (isObject(m)) {
          const f = (key) => jqText(field(m, key));
          lines.push(`version mismatch: ${f('run')} at ${f('root')} vs ${f('call')} at ${f('callRoot')}`);
        } else {
          ok = false;
        }
      }
    }
  }
  print(lines);
  if (ok) return 0;
  warn('auto-run: no auto run in this checkout');
  return 3;
}

// jq's join: null as nothing, a string raw, anything else as JSON.
const joinText = (v) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v));

// ar_list: one line per run of this repository, oldest first, read back as
// the shell's read loop splits jq's lines.
function list(args) {
  if (args.length !== 0) return usage();
  const runs = arRunsJson();
  if (runs === null) return 1;
  const sorted = [...runs].sort((a, b) => jqCompare(alt(a.startedAt, ''), alt(b.startedAt, '')));
  const text = sorted.map((run) => {
    const state = run.active ? 'active' : jqIs(alt(run.stopped, ''), '') ? 'finished' : 'stopped';
    return [run.id, state, alt(run.phase, 'none'), alt(run.isolation, 'none'), alt(run.session, ''),
      alt(run.workspace, ''), alt(run.spec, 'none')].map(joinText).join('\x1f');
  }).join('\n').replace(/\r/g, '');
  const lines = [];
  for (const line of text === '' ? [] : text.split('\n')) {
    const parts = line.split('\x1f');
    const [id = '', state = '', phase = '', iso = '', sid = '', ws = ''] = parts;
    const spec = parts.slice(6).join('\x1f');
    if (!id) continue;
    const live = arRunLive(sid) ? 'live' : 'gone';
    lines.push(`${id} — ${state} — phase ${phase} — isolation ${iso} — session ${[...sid].slice(0, 8).join('')} ${live}`
      + ` — workspace ${ws || 'none'} — spec ${spec}`);
  }
  out(lines.map((line) => `${line}\n`).join(''));
  return 0;
}

// The run log, bound or not, with every \r taken out.
function log(args) {
  if (args.length !== 0) return usage();
  const file = arLogFile() ?? `${arStateDir() ?? ''}/auto-run-log.tsv`;
  if (!stat(file)?.isFile()) {
    warn('auto-run: no run log in this checkout');
    return 3;
  }
  let data;
  try {
    data = fs.readFileSync(fsPath(file));
  } catch {
    return 1;
  }
  process.stdout.write(data.filter((byte) => byte !== 0x0d));
  return 0;
}

// ar_checkout: the run's recorded workspace while it exists, else the
// worktree of the attached plan's ledger, else the run's primary.
function arCheckout() {
  const primary = arRunPrimary();
  if (primary === null) return null;
  const ws = sub(arGet('workspace') ?? '');
  if (ws && stat(ws)?.isDirectory()) return ws;
  const plan = sub(arGet('plan') ?? '');
  if (plan) {
    let found = null;
    try {
      found = quiet(() => planLedgerAny(primary, plan));
    } catch (error) {
      if (!(error instanceof ExitError)) throw error;
    }
    if (found !== null && found[1]) return found[1];
  }
  return primary;
}

const quote = (s) => `'${s.replace(/'/g, "'\\''")}'`;

// ar_cd_prefix: "cd '<DIR>' && " when DIR (the run's checkout by default) is
// outside the directory the session started in; nothing when inside it or
// when that directory is unknown.
function cdPrefixText(dir) {
  const sid = process.env.AR_SESSION || process.env.CLAUDE_CODE_SESSION_ID || '';
  const rec = `${msysVar('HOME') || ''}/.claude/dforge/sessions/by-id/${sessionSafe(sid)}.json`;
  if (!stat(rec)?.isFile()) return '';
  let record;
  try {
    record = JSON.parse(fs.readFileSync(fsPath(rec), 'utf8'));
  } catch {
    return '';
  }
  // .cwd // empty | strings
  const value = jqField(record, 'cwd');
  if (value === undefined || typeof value !== 'string') return '';
  let cwd = sub(value.replace(/\r/g, ''));
  if (!cwd) return '';
  const checkout = dir || arCheckout();
  if (!checkout) return '';
  cwd = toNative(cwd);
  const spelled = toNative(checkout);
  if (spelled === cwd || spelled.startsWith(`${cwd}/`)) return '';
  // Another spelling of the same directory (an 8.3 short name under Git Bash,
  // a symlink) matches by identity: the checkout or one of its parents.
  if (stat(cwd)?.isDirectory()) {
    let d = checkout;
    while (d) {
      // A bare drive is its root to MSYS; node would stat its own working
      // directory on that drive.
      if (sameFile(process.platform === 'win32' && /^[A-Za-z]:$/.test(d) ? `${d}/` : d, cwd)) return '';
      const i = d.lastIndexOf('/');
      const up = i < 0 ? d : d.slice(0, i);
      if (up === d) break;
      d = up;
    }
  }
  return `cd ${quote(checkout)} && `;
}

function cdPrefix(args) {
  if (!(args.length === 0 || (args.length === 2 && args[0] === '--dir' && args[1]))) return usage();
  if (!bound()) return 3;
  out(cdPrefixText(args[1] || ''));
  return 0;
}

// ar_review_skipped: 0 while FAMILY's recorded skip lasts, 1 when it does
// not, 5 where jq fails on the state.
function reviewSkipped(args) {
  if (args.length !== 1 || !args[0]) return usage();
  if (!bound()) return 3;
  const state = arState();
  if (state === null) return 4;
  const items = jqEach(alt(field(state, 'reviewSkips'), []));
  if (items === undefined) return 5;
  const at = now();
  for (const item of items) {
    const family = jqField(item, 'family');
    if (family === undefined) return 5;
    if (!jqIs(family, args[0])) continue;
    const until = jqField(item, 'until');
    if (until === undefined) return 5;
    if (until === null || jqCompare(until, at) > 0) return 0;
  }
  return 1;
}

const COMMANDS = {
  status, pending, counters, list, log, decision, ruling, 'cd-prefix': cdPrefix, 'review-skipped': reviewSkipped,
};

function run(argv, ctx) {
  const args = [...argv];
  let session = process.env.CLAUDE_CODE_SESSION_ID || '';
  if (args[0] === '--session') {
    if (args.length < 2 || !args[1]) return usage();
    session = args[1];
    args.splice(0, 2);
  }
  process.env.AR_SESSION = session;
  if (args.length < 1) return usage();
  ctx.cmd = args.shift();
  arPathCache();
  if (!['start', 'stop', 'resume'].includes(ctx.cmd)) arVersionCheck();
  return Object.hasOwn(COMMANDS, ctx.cmd) ? COMMANDS[ctx.cmd](args) : usage();
}

// An error nothing above expected: the run log of the caller's run, when one
// resolves, gets an internal-error row, and entry.mjs prints the error.
export function main(argv) {
  const ctx = { cmd: '' };
  try {
    return run(argv, ctx);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    try {
      arLog('internal-error', `${ctx.cmd}: ${message}`);
    } catch {}
    throw error;
  }
}
