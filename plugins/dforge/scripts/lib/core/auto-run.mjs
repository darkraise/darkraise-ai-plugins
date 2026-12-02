// scripts/auto-run's Node port: main(argv) with the shell body's argument
// grammar, output and exit codes, for the subcommands the bash wrapper above
// that body sends here.
import { resolve as resolveSettings } from '../dforge-config.mjs';
import { arBound, arLog, arPathCache, arSeenOk, arState, arVersionCheck } from './session.mjs';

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

const COMMANDS = { status };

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
