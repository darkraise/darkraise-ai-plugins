// The register router (lib/route.sh): next-step's one next action from the
// open rows of the registers it reads. The helpers lib/route.sh takes from
// next-step come in as HELPERS: planName(root, name), planFinished(root,
// name), executionLaunch(line) and launchFor(tier).
import fs from 'node:fs';
import { fsPath, spawnFound, toNative } from './paths.mjs';
import {
  basenameOf, captured, dforgeHandoffFiles, dforgeName, dforgeNameKey, dforgePath, dforgeResolve, dforgeRoots, dirnameOf,
  fenceReader, isTask, planHeaderLine, planLedgerAny, planLettered, planPrimaryRoot, planTasks,
} from './plan.mjs';
import { readFields, readTabs, registerCovers } from './register.mjs';
import { arRunLive, arRunsJson, arSameCheckout, sessionGone } from './session.mjs';
import { wsAll, wsBusy, wsGet, wsLanes, wsOwner, wsTop } from './workspace.mjs';

const RS = '\x1e';

function stat(file) {
  try {
    return fs.statSync(fsPath(file));
  } catch {
    return null;
  }
}

const isFile = (file) => Boolean(stat(file)?.isFile());
const isDir = (dir) => Boolean(stat(dir)?.isDirectory());

function git(args) {
  return spawnFound('git', args, { encoding: 'utf8' });
}

// What a command substitution keeps.
const sub = (text) => text.replace(/\n+$/, '');

function quiet(fn) {
  const write = process.stderr.write;
  process.stderr.write = () => true;
  try {
    return fn();
  } finally {
    process.stderr.write = write;
  }
}

// awk's == on two strings: numeric when both read as numbers.
function awkEqual(a, b) {
  const number = /^[ \t\n]*[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?[ \t\n]*$/;
  return number.test(a) && number.test(b) ? Number(a) === Number(b) : a === b;
}

// `cut -fN <<<"$TEXT"`, as a command substitution keeps it.
const cut = (text, n) => sub(`${text}\n`.split('\n').slice(0, -1).map((line) => (line.includes('\t') ? line.split('\t')[n - 1] ?? '' : line)).join('\n'));

// printf %06d: a leading 0 reads as octal, a number bash cannot read as 0.
function sixDigits(digits) {
  const n = /^0[0-7]*$/.test(digits) ? parseInt(digits, 8) : /^[1-9][0-9]*$/.test(digits) ? Number(digits) : 0;
  return String(n).padStart(6, '0');
}

const jqTruthy = (v) => v !== null && v !== undefined && v !== false;

class JqError extends Error {}

const compact = (v) => JSON.stringify(v).replace(/\x7f/g, '\\u007f');

// jq 1.8 (jq.exe on Git Bash, Homebrew's on macOS) cuts at 30 bytes instead,
// first slicing a long string to 30 characters, ends on a whole character and
// keeps the closing quote or bracket. The port starts no jq to ask its version,
// so the text is pinned to the jq of the CI hosts: 1.7 on Linux, 1.8 on macOS
// and Windows. A host with another jq gets the shell's other truncation.
const JQ18 = process.platform === 'win32' || process.platform === 'darwin';

function dump(v) {
  if (!JQ18) {
    const bytes = Buffer.from(compact(v));
    return bytes.length > 14 ? `${bytes.subarray(0, 11).toString()}...` : bytes.toString();
  }
  const bytes = Buffer.from(compact(typeof v === 'string' && Buffer.byteLength(v) > 30 ? Array.from(v).slice(0, 30).join('') : v));
  if (bytes.length <= 29) return bytes.toString();
  const delim = { '"': '"', '[': ']', '{': '}' }[String.fromCharCode(bytes[0])] ?? '';
  let l = 30 - (delim ? 5 : 4);
  while (l > 0 && (bytes[l] & 0xc0) === 0x80) l--;
  return `${bytes.subarray(0, l).toString()}...${delim}`;
}

const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

// join(SEP) as jq 1.7 defines it.
function join(values, sep) {
  let out = null;
  for (const v of values) {
    const acc = out === null ? '' : out + sep;
    if (v !== null && typeof v === 'object') throw new JqError(`string (${dump(acc)}) and ${kind(v)} (${dump(v)}) cannot be added`);
    out = acc + (v === null ? '' : typeof v === 'string' ? v : compact(v));
  }
  return out ?? '';
}

// `jq -r '.blocked.case // empty' < FILE 2>/dev/null | tr -d '\r'`
function blockedCase(file) {
  let v;
  try {
    v = JSON.parse(fs.readFileSync(fsPath(file), 'utf8'));
  } catch {
    return '';
  }
  const field = (x, key) => {
    if (x === null) return null;
    if (typeof x !== 'object' || Array.isArray(x)) throw new JqError();
    return Object.hasOwn(x, key) ? x[key] : null;
  };
  try {
    const c = field(field(v, 'blocked'), 'case');
    if (!jqTruthy(c)) return '';
    return (typeof c === 'string' ? c : JSON.stringify(c, null, 2)).replace(/\r/g, '');
  } catch (error) {
    if (error instanceof JqError) return '';
    throw error;
  }
}

// The lines awk reads from FILE: only a trailing \r cut, after Git Bash's
// gawk has dropped the \r before each \n.
function awkLines(file) {
  const text = fs.readFileSync(fsPath(file), 'utf8');
  const lines = (process.platform === 'win32' ? text.replace(/\r\n/g, '\n') : text).split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines.map((line) => line.replace(/\r$/, ''));
}

// "<root>\t<name prefix>" for each place a plan name can be read from: the
// docs root in use, then the docs directory and top level of the checkout and
// of every worktree (the primary among them).
export function planRoots(root) {
  const roots = dforgeRoots();
  const top = roots.top || root;
  const out = [`${roots.docsRoot}\tdocs/dforge`];
  const listed = git(['-C', top, 'worktree', 'list', '--porcelain']).stdout.replace(/\r/g, '').split('\n')
    .filter((line) => line.startsWith('worktree ')).map((line) => line.slice('worktree '.length));
  for (const given of [top, ...listed]) {
    const tree = dforgePath(given);
    out.push(`${tree || '.'}/docs/dforge\tdocs/dforge`, `${tree}\t`);
  }
  return out;
}

// "<name>\t<path>\t<sub-project or empty>" for every plan whose header Spec
// or Program line names SPEC, once per name key, the first root winning.
export function specPlanFiles(root, spec, roots = planRoots(root)) {
  const want = dforgeNameKey(spec);
  const files = [];
  for (const line of roots) {
    const [dir, prefix] = readTabs(line, 2);
    if (!prefix || !isDir(`${dir}/plans`)) continue;
    let names = [];
    try {
      names = fs.readdirSync(fsPath(`${dir}/plans`)).filter((n) => !n.startsWith('.') && n.endsWith('.md')).sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    } catch {}
    for (const n of names) {
      const f = `${dir}/plans/${n}`;
      if (n === 'completed.md' || !isFile(f) || stat(f).size === 0) continue;
      files.push([f, `${prefix}/plans/${n}`]);
    }
  }
  const out = [];
  const seen = new Set();
  for (const [f, name] of files) {
    const inFence = fenceReader();
    const val = (line, key) => {
      const v = line.slice(key.length).replace(/^[ \t]+/, '');
      return v.startsWith('`') ? v.slice(1).replace(/`[^]*$/, '') : v.replace(/[ \t][^]*$/, '');
    };
    let specLine = '';
    let prog = '';
    let subp = '';
    let task = false;
    for (const line of awkLines(f)) {
      if (inFence(line)) continue;
      if (isTask(line) >= 0) {
        task = true;
        break;
      }
      if (line.startsWith('**Spec:**') && specLine === '') specLine = val(line, '**Spec:**');
      if (line.startsWith('**Program:**') && prog === '') {
        prog = val(line, '**Program:**');
        const m = /sub-project [0-9]+/.exec(line);
        if (m) subp = m[0].slice(12);
      }
    }
    if (!task) continue;
    if (dforgeNameKey(specLine) !== want && dforgeNameKey(prog) !== want) continue;
    const key = dforgeNameKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`${name}\t${f}\t${subp}`);
  }
  return out;
}

// A live plan's outcome can be read from completed.md: the index exists
// beside it and the plan is not older than the index's first entry.
export function routeCounted(path) {
  const index = `${dirnameOf(path)}/completed.md`;
  if (!isFile(index)) return false;
  const pdate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}/.exec(basenameOf(path))?.[0] ?? '';
  if (!pdate) return false;
  let cdate = '';
  for (const line of fs.readFileSync(fsPath(index), 'utf8').replace(/\r/g, '').split('\n')) {
    const m = /^- ([0-9]{4}-[0-9]{2}-[0-9]{2})/.exec(line);
    if (m) {
      cdate = m[1];
      break;
    }
  }
  return !cdate || !(pdate < cdate);
}

// REGISTER's Covers line names SPEC.
export function routeCovers(register, spec) {
  const want = dforgeNameKey(spec);
  return registerCovers(register).some((cov) => dforgeNameKey(cov) === want);
}

// The route of an Assigned cell, as "<kind>\x1e<rank>\x1e<target>\x1e<target
// path>\x1e<via spec>" (_ROUTE_CLASS). CTX: root (ROUTE_ROOT), finished
// (ROUTE_FINISHED) and the helpers.
export function routeClass(a, ctx) {
  const finishedKey = dforgeNameKey(ctx.finished ?? '');
  if (a === '' || a === '-') return `rule${RS}4${RS}${a}${RS}${RS}0`;
  if (dforgeNameKey(sub(ctx.planName(ctx.root, a))) === finishedKey || ctx.planFinished(ctx.root, a)) return 'stale';
  const file = captured(() => dforgeResolve(a));
  if (isFile(file)) {
    if (planTasks(file).length > 0 || planLettered(file).length > 0) return `plan${RS}1${RS}${a}${RS}${RS}0`;
    const plans = specPlanFiles(ctx.root, a, ctx.planRoots?.(ctx.root));
    if (plans.length === 0) return `spec${RS}2${RS}${a}${RS}${RS}0`;
    const counted = [];
    let live = false;
    for (const line of plans) {
      const [name, path, subp] = readTabs(line, 3);
      if (dforgeNameKey(name) === finishedKey || ctx.planFinished(ctx.root, name)) continue;
      if (routeCounted(path)) counted.push(`${sixDigits(subp || '999999')}\t${basenameOf(path)}\t${name}\t${path}`);
      else live = true;
    }
    if (counted.length > 0) {
      // The lowest sub-project first, else the oldest filename date.
      const pick = counted.sort((x, y) => Buffer.compare(Buffer.from(x), Buffer.from(y)))[0].split('\t');
      return `plan${RS}1${RS}${pick[2]}${RS}${pick[3]}${RS}1`;
    }
    return live ? 'unrecorded' : `finished${RS}2${RS}${a}${RS}${RS}0`;
  }
  if (a.endsWith('.md')) return 'elsewhere';
  return `label${RS}3${RS}${a}${RS}${RS}0`;
}

// "<checkout>\t<session>" (_ROUTE_HOLD) when a live session holds PLAN (PATH
// its file): the claim on its handoff key, or an active auto run naming it;
// null otherwise. CTX: root, primary (_ROUTE_PRIMARY), runs (_ROUTE_RUNS, an
// array).
export function routeHeld(plan, path, ctx) {
  const key = basenameOf(path, '.md');
  const claim = `${ctx.primary || '.'}/.dforge/handoff/claims/${key}`;
  let sid = '';
  let where = '';
  if (isFile(claim)) {
    const line = fs.readFileSync(fsPath(claim), 'utf8').replace(/\r/g, '').split('\n').find((l) => l.startsWith('session='));
    sid = line === undefined ? '' : line.slice('session='.length);
    if (!sid || sessionGone(sid) !== null) sid = '';
  }
  if (!sid) {
    const want = dforgeNameKey(captured(() => dforgeName(plan, ctx.root)));
    let rows = '';
    for (const run of ctx.runs) {
      if (run === null || !jqTruthy(run.active)) continue;
      const alt = (v) => (jqTruthy(v) ? v : '');
      try {
        rows += `${join([run.id ?? null, alt(run.session), alt(run.workspace), alt(run.plan)], '\x1f')}\n`;
      } catch (error) {
        if (!(error instanceof JqError)) throw error;
        process.stderr.write(`jq: error (at <stdin>:1): ${error.message}\n`);
        break;
      }
    }
    for (const row of rows.replace(/\r/g, '').split('\n').slice(0, -1)) {
      const [id, rsid, ws, rplan] = readFields(row, 4, '\x1f');
      if (!id || !rsid || !rplan) continue;
      if (dforgeNameKey(captured(() => dforgeName(rplan, ctx.root))) !== want) continue;
      if (!arRunLive(rsid)) continue;
      sid = rsid;
      where = ws;
      break;
    }
  }
  if (!sid) return null;
  const ledger = planLedgerAny(ctx.root, path);
  if (ledger !== null) where = ledger[1];
  else if (!where) {
    for (const f of dforgeHandoffFiles(ctx.root)) {
      if (f.slice(f.lastIndexOf('/') + 1) !== `${key}.md`) continue;
      const result = git(['-C', toNative(dirnameOf(f)), 'rev-parse', '--show-toplevel']);
      where = sub((result.stdout ?? '').replace(/\r/g, ''));
      if (result.status === 0 && where) break;
      where = '';
    }
  }
  return `${where}\t${sid}`;
}

// route_rows: classify the open rows LINES, each
// "<register>\t<id>\t<item>\t<assigned>\t<acceptance>\t<state>\t<note>". CTX:
// root, finished, ms and outsideMs (ROUTE_ROOT, ROUTE_FINISHED, ROUTE_MS,
// ROUTE_OUTSIDE_MS) and the helpers. Returns what route_rows sets: kind,
// target, action, launchCmd, launchPlan, launchDir, held, waiting, built,
// stale, elsewhere and unrecorded (ROUTE_*).
export function routeRows(lines, ctx) {
  const r = { kind: '', target: '', action: '', launchCmd: '', launchPlan: '', launchDir: '', held: '', waiting: '', built: '', stale: '', elsewhere: '', unrecorded: '' };
  const add = (list, id) => (r[list] = `${r[list] ? `${r[list]}, ` : ''}#${id}`);
  const finishedName = ctx.finished ?? '';
  const cands = [];
  let followups = '';
  const hereWs = wsTop(ctx.root);
  // The finishing plan's own ledger, branch and still-active run are not work
  // that keeps the workspace busy.
  if (hereWs !== null && wsBusy(hereWs, finishedName) === null) {
    for (const lane of wsLanes(hereWs)) {
      let [ltop, lplan] = readTabs(lane, 3);
      if (!ltop || !lplan) continue;
      // Read directly: finish-choice records a choice as a side effect.
      if (blockedCase(`${ltop}/.dforge/sdd/${basenameOf(lplan, '.md')}/finish.json`) !== 'workspace-busy') continue;
      if (!lplan.includes('/')) lplan = `docs/dforge/plans/${lplan.replace(/\.md$/, '')}.md`;
      cands.push([0, 0, 'lane', lplan, hereWs, '0']);
      break;
    }
  }
  const classes = new Map();
  const covered = new Map();
  let idx = 0;
  for (const line of lines) {
    const [rreg, rid, , rassigned, , rstate] = readFields(line.replace(/\t/g, '\x1f'), 7, '\x1f');
    const a = rassigned.replace(/^`/, '').replace(/`$/, '');
    if (rstate === 'verify') {
      add('waiting', rid);
      continue;
    }
    // Rows sharing an Assigned cell route alike, so each cell is classified once.
    if (!classes.has(a)) classes.set(a, routeClass(a, ctx));
    let [k, rank, t, tpath, vs] = readFields(classes.get(a), 5, RS);
    if (k === 'stale' || k === 'elsewhere' || k === 'unrecorded') {
      add(k, rid);
      continue;
    }
    if (k === 'finished') {
      const ck = `${rreg}\x1d${a}`;
      if (!covered.has(ck)) covered.set(ck, routeCovers(rreg, a));
      if (!covered.get(ck)) {
        add('built', rid);
        continue;
      }
      followups += `${dforgeNameKey(a)}\t#${rid}\n`;
      rank = '2';
      k = 'followup';
    }
    idx += 1;
    cands.push([Number(rank), idx, k, t, tpath, vs]);
  }

  // Rank order, ties in row order; the first candidate no live session holds wins.
  cands.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const heldKeys = new Set();
  let held = null;
  let routeWs = '';
  let targetPath = '';
  let viaSpec = '0';
  for (const [, , k, t, tpath, vs] of cands) {
    if (k === 'plan') {
      const path = tpath || captured(() => dforgeResolve(t));
      const pkey = dforgeNameKey(t);
      if (heldKeys.has(pkey)) continue;
      // _ROUTE_PRIMARY, _ROUTE_RUNS and _ROUTE_WSALL, read again while the
      // primary is unknown.
      if (held === null || !held.primary) {
        const primary = planPrimaryRoot(ctx.root) ?? '';
        held = { root: ctx.root, primary, runs: quiet(() => arRunsJson(primary)) ?? [], wsAll: (quiet(() => wsAll(primary)) ?? []).join('\n') };
      }
      const hold = routeHeld(t, path, held);
      if (hold !== null) {
        heldKeys.add(pkey);
        const wt = hold.slice(0, hold.indexOf('\t'));
        const session = Buffer.from(hold.slice(hold.indexOf('\t') + 1)).subarray(0, 8).toString();
        r.held = `${r.held ? `${r.held}; ` : ''}\`${t}\` in ${wt || 'an unknown checkout'} (session ${session})`;
        continue;
      }
      // A programme's plan runs in its workspace, wherever the caller is.
      if (held.wsAll) {
        const owner = wsOwner('plan', t, held.primary);
        if (owner.status === 0) routeWs = sub(owner.out ?? '');
      }
    }
    r.target = t;
    r.kind = k;
    targetPath = tpath;
    viaSpec = vs;
    break;
  }

  const launch = (line) => sub(ctx.executionLaunch(line));
  r.launchCmd = sub(ctx.launchFor('design'));
  switch (r.kind) {
    case 'plan': {
      if (!targetPath) targetPath = captured(() => dforgeResolve(r.target));
      const exec = planHeaderLine(targetPath, 'Execution') ?? '';
      const ledger = planLedgerAny(ctx.root, targetPath);
      if (ledger !== null) {
        const wt = ledger[1];
        // No live session holds the plan, so a ledger in another checkout is
        // resumed there.
        if (wt && !arSameCheckout(wt, ctx.root)) {
          r.action = `Resume \`${r.target}\` in ${wt} (no live session) with dforge:resume-execution.`;
          r.launchDir = wt;
        } else r.action = `Resume \`${r.target}\` with dforge:resume-execution.`;
      } else r.action = `Continue \`${r.target}\` with dforge:executing-plans.`;
      // Never into a busy checkout: a busy workspace takes the plan in a lane.
      if (routeWs) {
        if (wsBusy(routeWs, r.target, finishedName) !== null) {
          r.action = `Open a lane for \`${r.target}\`: run \`scripts/workspace lane open --plan ${r.target} --launch\` in ${routeWs}.`;
          r.launchDir = routeWs;
        } else r.launchDir = r.launchDir || routeWs;
      }
      if (viaSpec !== '0') r.action += ' If it was abandoned, record it in completed.md or delete it.';
      r.launchCmd = launch(exec);
      r.launchPlan = r.target;
      break;
    }
    case 'lane':
      r.action = `Merge the lane of \`${r.target}\` (kept workspace-busy) into ${wsGet('branch', targetPath) ?? ''} with dforge:finishing-a-development-branch.`;
      r.launchDir = targetPath;
      r.launchPlan = r.target;
      if (isFile(`${targetPath}/${r.target}`)) r.launchCmd = launch(planHeaderLine(`${targetPath}/${r.target}`, 'Execution') ?? '');
      break;
    case 'spec':
      r.action = `\`${r.target}\`: write its plan with dforge:writing-plans.`;
      break;
    case 'followup': {
      const key = dforgeNameKey(r.target);
      const ids = followups.split('\n').map((line) => line.split('\t')).filter((f) => awkEqual(f[0], key)).map((f) => f[1] ?? '');
      r.action = `\`${r.target}\`: write a follow-up plan for rows ${ids.join(', ')} with dforge:writing-plans.`;
      break;
    }
    case 'label':
      r.action = `\`${r.target}\`: write its spec in a fresh session.`;
      break;
    case 'rule':
      r.action = 'Rule on the open rows with dforge:brainstorming.';
      break;
    default: {
      const more = (text) => (r.action = r.action ? `${r.action} ${text}` : text);
      if (r.waiting) r.action = `Awaiting your check (verify): ${r.waiting}.`;
      if (r.elsewhere) more(`Assigned outside this repository: ${r.elsewhere}.`);
      if (r.unrecorded) more(`Spec plans exist, outcome unrecorded: ${r.unrecorded}.`);
      // The milestone audit is the check a verify row waits on, and a built
      // epic's, so a milestone with nothing else unresolved goes to it.
      const ms = ctx.ms ?? '';
      if (ms && `${r.waiting}${r.built}` && !`${r.stale}${r.elsewhere}${r.unrecorded}${ctx.outsideMs ?? ''}`) {
        r.kind = 'milestone';
        if (r.built) more(`Built, awaiting the audit: ${r.built}.`);
        r.action = `${r.action} Milestone ${cut(ms, 1)} (${cut(ms, 2)}) has nothing else open: audit and close it with dforge:closing-a-milestone.`;
      }
    }
  }
  return r;
}
