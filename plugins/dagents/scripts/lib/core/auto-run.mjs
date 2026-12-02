// scripts/auto-run's Node port: main(argv) with the shell body's argument
// grammar, output and exit codes, for the subcommands the bash wrapper above
// that body sends here.
import { now } from './env.mjs';
import { arBound, arPathCache, arRunLive, arRunsJson, arState, arVersionCheck, jqCompare, jqPretty } from './session.mjs';

const USAGE = `usage: auto-run [--session ID] start --spec P [--register R] [--isolation worktree|in-place] [--force]
       auto-run [--session ID] resume [--run ID]
       auto-run list
       auto-run [--session ID] status | pending | task-complete | resumed | switch | stalled | carried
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
       auto-run [--session ID] verdict --tokens T --budget B --window W [--wave N]
       auto-run [--session ID] after-compact
       auto-run [--session ID] review-skip FAMILY [--until EPOCH] | review-skipped FAMILY
       auto-run [--session ID] api-error [--clear]
       auto-run [--session ID] total compactionSeconds|holds|stalls|apiErrors|reconcilePrompts|panelFailures
       auto-run [--session ID] counters
pending prints compact, after-compact, handoff, clear, resume, switch or none.
clear --phase is for a phase transition (the switch, finishing, or a plan that
      left inline mode before this change: a ledger executing-plans' recovery.md
      sends to subagent-driven-development) and never a self-resume; a plain
      clear is one, and the third in a row stops the run (exit 5).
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
      them); counters prints the totals, bound or not.
review-skipped exits 0 while the review family is skipped after a quota
      failure (review-skip records one), 1 when it is not.
Exit: 0 done; 1 failed (no handoff file, or node failed); 2 usage; 3 no run bound to this session;
      4 refused; 5 the run stopped, or handoff; 6 compact.
`;

const out = (text) => process.stdout.write(text);
const warn = (text) => process.stderr.write(`${text}\n`);

function usage() {
  process.stderr.write(USAGE);
  return 2;
}

// ---- what jq reads and prints ----------------------------------------------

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
  // jq -r … | tr -d '\r'
  out(`${line}\n`.replace(/\r/g, ''));
  return 0;
}

// ---- the read-only subcommands ---------------------------------------------

function bound() {
  if (arBound()) return true;
  warn('auto-run: no auto run is bound to this session');
  return false;
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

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

// jq -r's text for one output: a string raw, anything else as jq prints it.
const rawText = (v) => (typeof v === 'string' ? v : jqPretty(v).replace(/\n$/, ''));
// jq -c's text for one output.
const compactText = (v) => JSON.stringify(v).replace(/\x7f/g, '\\u007f');

// jq's lines through tr -d '\r'.
function print(lines) {
  out(lines.map((line) => `${line}\n`).join('').replace(/\r/g, ''));
}

// What a pipeline from ar_state prints: a state that is gone fails it
// (status 1) with nothing printed.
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
  if (args[0] !== 'list' || args.length !== 1) return usage();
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
    if (!isObject(t)) {
      ok = false;
    } else {
      const total = (key) => jqText(alt(field(t, key), 0));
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
    const stopped = alt(run.stopped, '');
    const state = run.active ? 'active' : typeof stopped === 'string' && stopped === '' ? 'finished' : 'stopped';
    return [run.id, state, alt(run.phase, 'none'), alt(run.isolation, 'none'), alt(run.session, ''),
      alt(run.workspace, ''), alt(run.spec, 'none')].map(joinText).join('\x1f');
  }).join('\n').replace(/\r/g, '');
  const lines = [];
  for (const line of text === '' ? [] : text.split('\n')) {
    const parts = line.split('\x1f');
    const [id = '', state = '', phase = '', iso = '', sid = '', ws = ''] = parts;
    if (!id) continue;
    const live = arRunLive(sid) ? 'live' : 'gone';
    lines.push(`${id} — ${state} — phase ${phase} — isolation ${iso} — session ${[...sid].slice(0, 8).join('')} ${live}`
      + ` — workspace ${ws || 'none'} — spec ${parts.slice(6).join('\x1f')}`);
  }
  out(lines.map((line) => `${line}\n`).join(''));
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
    if (typeof family !== 'string' || family !== args[0]) continue;
    const until = jqField(item, 'until');
    if (until === undefined) return 5;
    if (until === null || jqCompare(until, at) > 0) return 0;
  }
  return 1;
}

const COMMANDS = { status, pending, counters, list, decision, ruling, 'review-skipped': reviewSkipped };

export function main(argv) {
  const args = [...argv];
  let session = process.env.CLAUDE_CODE_SESSION_ID || '';
  if (args[0] === '--session') {
    if (args.length < 2 || !args[1]) return usage();
    session = args[1];
    args.splice(0, 2);
  }
  process.env.AR_SESSION = session;
  if (args.length < 1) return usage();
  const cmd = args.shift();
  arPathCache();
  if (!['start', 'stop', 'resume'].includes(cmd)) arVersionCheck();
  return Object.hasOwn(COMMANDS, cmd) ? COMMANDS[cmd](args) : usage();
}
