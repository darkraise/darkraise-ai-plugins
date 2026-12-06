import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as P from '../../../plugins/dforge/scripts/lib/core/plan.mjs';
import * as G from '../../../plugins/dforge/scripts/lib/core/register.mjs';
import * as R from '../../../plugins/dforge/scripts/lib/core/roadmap.mjs';
import * as T from '../../../plugins/dforge/scripts/lib/core/route.mjs';
import * as S from '../../../plugins/dforge/scripts/lib/core/session.mjs';
import { canonical, caseEnv, FIXED_NOW, REPO_ROOT, runBatch, twins, VERSION } from './shell-diff.mjs';

const win32 = process.platform === 'win32';
const slash = (p) => (win32 ? p.replace(/\\/g, '/') : p);
const LIB = slash(fileURLToPath(new URL('../../../plugins/dforge/scripts/lib/', import.meta.url)));

// Every lib/roadmap.sh and lib/route.sh function the inventory places in
// roadmap.mjs or route.mjs, and the plan rows of lib/register.sh.
const FUNCTIONS = `_roadmap_ws_load _roadmap_is_roadmap roadmap_path roadmap_file roadmap_scan roadmap_rows roadmap_current
roadmap_registers _programme_cell _programme_spec programme_registers _programme_parents _programme_scope_plan _programme_scope_all
programme_scope _plan_roots _spec_plan_files _route_counted _route_covers _route_class _route_held route_rows register_plan_rows
_register_plan_rows`.split(/\s+/);

const NOW = FIXED_NOW;
let tmp;
const F = {};
let BASE;

const write = (file, text) => {
  fs.mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  fs.writeFileSync(file, text);
  fs.utimesSync(file, NOW, NOW);
};
const json = (v) => `${JSON.stringify(v, null, 2)}\n`;
const GIT_DATES = { GIT_AUTHOR_DATE: `@${FIXED_NOW} +0000`, GIT_COMMITTER_DATE: `@${FIXED_NOW} +0000` };
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_DATES } }).trim();
const table = (header, rows) => `${header}\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}\n`;
const register = (covers, rows) => `# Register\n\n${covers}\n\n${table('| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|', rows)}`;
const D = 'docs/dforge';
const plan = (name) => `${D}/plans/${name}.md`;
const spec = (name) => `${D}/specs/${name}.md`;
const reg = (name) => `${D}/registers/${name}.md`;
const task = (n, risk, total) => `### Task ${n}: t${n}\n\n**Evaluation:** files 1 - spec 0 - coupling 0 - risk ${risk} = ${total}\n\n`;

// The docs a checkout carries: specs at three depths, the plans that name
// them, the registers covering them and, unless BARE, a roadmap with an open
// milestone and a closed one.
function docs(top, bare = false) {
  const d = `${top}/${D}`;
  for (const [name, depth] of [['light', 'light'], ['standard', 'standard'], ['full', 'full'], ['s1'], ['s2'], ['s3'], ['s4'], ['s5'], ['prog']]) {
    write(`${d}/specs/${name}.md`, `# ${name}\n\n${depth ? `**Depth:** ${depth}\n` : ''}`);
  }
  write(`${d}/plans/2026-01-02-light.md`, `# Light\n\n**Spec:** \`${spec('light')}\`\n**Execution:** inline — \`claude --model sonnet --effort high\`\n`
    + `**Items:** epic#1, 2, light-reg.md#3, nosuch#4\n\n${task(1, 1, 2)}`);
  write(`${d}/plans/2026-01-03-standard.md`, `# Standard\n\n**Spec:** ${spec('standard')} (approved)\n**Program:** \`${spec('prog')}\` sub-project 2\n\n${task(1, 2, 4)}${task(2, 1, 3)}`);
  write(`${d}/plans/2026-01-04-full.md`, `# Full\n\n**Spec:** \`${spec('full')}\`\n**Execution:** inline — \`claude --model opus --effort high\`\n\n${task(1, 3, 6)}`);
  write(`${d}/plans/2026-01-01-done.md`, `# Done\n\n**Spec:** \`${spec('s2')}\`\n\n${task(1, 0, 1)}`);
  write(`${d}/plans/2026-01-06-s2b.md`, `# S2 again\n\n**Program:** \`${spec('s2')}\` sub-project 012\n\n${task(1, 0, 1)}`);
  write(`${d}/plans/2026-01-07-s2c.md`, `# S2 third\r\n\r\n**Spec:**   \`${spec('s2')}\r\n\r\n${task(1, 0, 1)}`);
  write(`${d}/plans/2026-01-04-s2old.md`, `# S2 old\n\n**Spec:** ${spec('s2')}\n\n${task(1, 0, 1)}`);
  write(`${d}/plans/2026-01-01-s3.md`, `# S3\n\n**Spec:** \`${spec('s3')}\`\n\n${task(1, 0, 1)}`);
  write(`${d}/plans/2025-12-01-s4.md`, `# S4\n\n\`\`\`\n**Spec:** \`${spec('s5')}\`\n\`\`\`\n**Spec:** \`${spec('s4')}\`\n\n${task(1, 0, 1)}`);
  write(`${d}/plans/2026-01-08-notask.md`, `# No task\n\n**Spec:** \`${spec('s5')}\`\n`);
  write(`${d}/plans/2026-01-09-lettered.md`, '# Lettered\n\n### Task A1: x\n');
  write(`${d}/plans/2026-01-10-bare.md`, `# Bare\n\n${task(1, 0, 1)}`);
  write(`${d}/plans/.2026-01-11-hidden.md`, `**Spec:** \`${spec('s5')}\`\n\n${task(1, 0, 1)}`);
  write(`${d}/plans/completed.md`, `# Completed\n\n- 2026-01-05 \`${plan('2026-01-01-done')}\`\r\n- 2026-01-06 \`${plan('2026-01-01-s3')}\`\n`);
  write(`${d}/registers/epic.md`, register(`**Covers:** \`${spec('s1')}\`, ${spec('light')}`, [
    ['1', 'light plan', `\`${plan('2026-01-02-light')}\``, 'a', 'open', '-'],
    ['2', 'spec, no plan', spec('s5'), 'a', 'open', '-'],
    ['3', 'unassigned', '`-`', 'a', 'open', '-'],
    ['4', 'label', 'auth', 'a', 'open', '-'],
    ['5', 'spec with plans', spec('s2'), 'a', 'doing', '-'],
    ['6', 'spec built', `\`${spec('s3')}\``, 'a', 'open', '-'],
    ['7', 'elsewhere', 'other/elsewhere.md', 'a', 'open', '-'],
    ['8', 'unrecorded', `\`${spec('s4')}\``, 'a', 'open', '-'],
    ['9', 'stale', plan('2026-01-01-done'), 'a', 'open', '-'],
    ['10', 'waiting', '-', 'a', 'verify', 'check'],
    ['11', 'held by a run', `\`${plan('2026-01-04-full')}\``, 'a', 'open', '-'],
    ['12', 'held by a claim', plan('2026-01-03-standard'), 'a', 'open', '-'],
    ['13', 'lettered', plan('2026-01-09-lettered'), 'a', 'open', '-'],
  ]));
  write(`${d}/registers/light-reg.md`, register(`**Covers:** \`${spec('light')}\``, [
    ['1', 'own', `\`${plan('2026-01-02-light')}\``, 'a', 'done', '-'], ['2', 'bare id taken', '-', 'a', 'open', '-'],
    ['3', 'cited', '-', 'a', 'open', '-'], ['4', 'other', '`./docs/forge/plans/2026-01-02-light.md`', 'a', 'open', '-']]));
  write(`${d}/registers/s3-reg.md`, register(`**Covers:** ${spec('s3')}`, [['1', 'follow', spec('s3'), 'a', 'open', '-'], ['2', 'follow too', spec('s3'), 'a', 'open', '-']]));
  write(`${d}/registers/prog-reg.md`, register(`**Covers:** \`${spec('prog')}\``, [['1', 'p', plan('2026-01-03-standard'), 'a', 'open', '-'], ['2', 'q', spec('light'), 'a', 'open', '-']]));
  if (bare) return;
  write(`${d}/registers/m1.md`, register('', [['1', 'epic full', `\`${spec('full')}\``, 'a', 'open', '-'],
    ['2', 'epic light', spec('light'), 'a', 'done', '-'], ['3', 'later', spec('s2'), 'a', 'deferred', 'later'], ['4', 'none', '-', 'a', 'open', '-']]));
  write(`${d}/registers/m2.md`, register('', [['1', 'old epic', spec('s1'), 'a', 'done', '-']]));
  write(`${d}/roadmap.md`, `# Roadmap\n\n${table('| M | Name | Exit | Register | State | Note |\n|---|---|---|---|---|---|', [
    ['M2', 'two', 'x', `\`${reg('m2')}\``, 'closed', '-'], ['M1', 'one', 'x', reg('m1'), 'open', '-'], ['M3', '', 'x', reg('prog-reg'), 'open', '-'],
    ['X4', 'no', 'x', reg('s3-reg'), 'open', '-'], ['M5', 'short', 'x', reg('s3-reg'), 'open']])}\n\`\`\`\n| M9 | fenced | x | ${reg('s3-reg')} | open | - |\n\`\`\`\n`);
}

before(() => {
  tmp = slash(fs.realpathSync(fs.mkdtempSync(`${os.tmpdir()}/roadmap-route-`)));
  const home = (F.home = `${tmp}/home`);
  const main = (F.main = `${tmp}/main`);
  fs.mkdirSync(main);
  git(main, 'init', '-q');
  docs(main);
  git(main, 'add', '.');
  git(main, 'commit', '-q', '-m', 'docs');
  // CRLF copies, outside the directories the scans walk, for the cases that read a file by name.
  const crlf = (F.crlf = `${tmp}/crlf`);
  for (const [name, from] of [['roadmap', `${D}/roadmap.md`], ['epic', reg('epic')], ['m1', reg('m1')], ['s3-reg', reg('s3-reg')]]) {
    write(`${crlf}/${name}.md`, fs.readFileSync(`${main}/${from}`, 'utf8').replace(/\n/g, '\r\n'));
  }
  const add = (name, branch) => {
    F[name] = `${tmp}/${name}`;
    git(main, 'worktree', 'add', '-q', F[name], '-b', branch);
  };
  add('wt', 'wt');
  add('ws', 'feat/ws');
  add('wsr', 'feat/wsr');
  add('alane', 'lane/b');
  add('lane', 'lane/a');
  write(`${F.ws}/.dforge/sdd/workspace.json`, json({ programme: reg('epic'), branch: 'feat/ws' }));
  write(`${F.wsr}/.dforge/sdd/workspace.json`, json({ programme: `${D}/roadmap.md`, branch: 'feat/wsr' }));
  write(`${F.lane}/.dforge/sdd/worktree.json`, json({ kind: 'made', workspace: F.ws, madeFor: plan('2026-01-09-lettered'), branch: 'lane/a' }));
  write(`${F.lane}/.dforge/sdd/2026-01-09-lettered/finish.json`, json({ blocked: { case: 'workspace-busy' } }));
  // A lane listed first whose finish was not held up by a busy workspace.
  write(`${F.alane}/.dforge/sdd/worktree.json`, json({ kind: 'made', workspace: F.ws, madeFor: plan('2026-01-10-bare'), branch: 'lane/b' }));
  write(`${F.alane}/.dforge/sdd/2026-01-10-bare/finish.json`, json({ blocked: { case: 'other' } }));
  // A plans directory at a checkout's top level, which no plan root reads.
  write(`${main}/plans/2026-01-08-top.md`, `# Top\n\n**Spec:** \`${spec('s2')}\`\n\n${task(1, 0, 1)}`);
  const ledger = (top, name) => write(`${top}/.dforge/sdd/${name}/progress.md`, `# SDD ledger — plan: ${plan(name)}\nTask 1: implementer inline (assigned; base abc)\n`);
  ledger(F.main, '2026-01-02-light');
  ledger(F.wt, '2026-01-06-s2b');
  // An open ledger keeps the workspace busy, but for its own plan.
  ledger(F.ws, '2026-01-03-standard');

  F.bare = `${tmp}/bare`;
  fs.mkdirSync(F.bare);
  git(F.bare, 'init', '-q');
  docs(F.bare, true);
  git(F.bare, 'add', '.');
  git(F.bare, 'commit', '-q', '-m', 'docs');
  F.outside = `${tmp}/outside`;
  fs.mkdirSync(F.outside);

  // Runs, claims and the sessions that hold plans.
  const runs = `${main}/.dforge/sdd/auto-run`;
  write(`${runs}/r1.json`, json({ active: true, runId: 'r1', session: 'live1', workspace: F.wt, plan: plan('2026-01-04-full') }));
  write(`${runs}/r2.json`, json({ active: true, runId: 'r2', session: 'dead1', plan: plan('2026-01-02-light') }));
  write(`${runs}/r3.json`, json({ active: false, runId: 'r3', session: 'live1', plan: plan('2026-01-02-light') }));
  const claim = (key, sid) => write(`${main}/.dforge/handoff/claims/${key}`, `x=1\r\nsession=${sid}\r\n`);
  claim('2026-01-03-standard', 'live2');
  claim('2026-01-02-light', 'dead1');
  claim('2026-01-09-lettered', '');
  write(`${F.ws}/.dforge/handoff/2026-01-03-standard.md`, '# handoff\n');
  write(`${F.wt}/.dforge/handoff/2026-01-03-standard.md`, '# handoff\n');
  const beat = (sid, at) => write(`${home}/.claude/dforge/sessions/cockpit/${sid}`, `${at}\n`);
  for (const sid of ['live1', 'live2']) beat(sid, NOW);
  beat('dead1', NOW - 4000);

  BASE = caseEnv({ HOME: home, DFORGE_NOW: String(NOW), TZ: 'UTC' });
});

after(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
const shapes = {
  // A line or nothing; status 0.
  opt: (v) => ({ stdout: v === null || v === '' ? '' : `${v}\n`, status: 0 }),
  always: (v) => ({ stdout: `${v}\n`, status: 0 }),
  lines: (v) => ({ stdout: (v ?? []).map((l) => `${l}\n`).join(''), status: v === null ? 1 : 0 }),
  // Lines read through a process substitution, which drops the status.
  rows: (v) => ({ stdout: v.map((l) => `${l}\n`).join(''), status: 0 }),
  bool: (v) => ({ stdout: '', status: v ? 0 : 1 }),
  status: (v) => ({ stdout: '', status: v }),
  hold: (v) => ({ stdout: `${v ?? ''}\n`, status: v === null ? 1 : 0 }),
  text: (v) => ({ stdout: v, status: 0 }),
};
const tail = { bool: ' || exit 1', lines: ' || exit 1', opt: ' || true', rows: ' || true' };

function inProcess(cwd, env, fn) {
  const saved = { ...process.env };
  const savedCwd = process.cwd();
  const reset = (to) => {
    for (const k of Object.keys(process.env)) delete process.env[k];
    Object.assign(process.env, to);
  };
  reset({ ...env, PWD: cwd });
  process.chdir(cwd);
  try {
    return fn();
  } finally {
    process.chdir(savedCwd);
    reset(saved);
  }
}

function nodeCall(fn, shape) {
  let stderr = '';
  const write = process.stderr.write;
  process.stderr.write = (chunk) => {
    stderr += chunk;
    return true;
  };
  try {
    return { ...shapes[shape](fn()), stderr };
  } finally {
    process.stderr.write = write;
  }
}

// next-step's own helpers, which lib/route.sh calls: the same small rule on
// each side.
const HELPERS_SH = `plan_name() { printf '%s\\n' "$2"; }
plan_finished() { local f; f="$(dirname "$(dforge_resolve "$2" "$1")")/completed.md"; [ -f "$f" ] && grep -qF "\\\`$2\\\`" "$f"; }
execution_launch() { grep -oE 'claude --model [^ \`]+ --effort [^ \`]+' <<<"$1" | head -n 1 || true; }
launch_for() { printf 'launch-%s' "$1"; }`;
const helpers = {
  planName: (root, name) => name,
  planFinished: (root, name) => {
    const f = `${P.dirnameOf(P.dforgeResolve(name, root))}/completed.md`;
    return fs.statSync(f, { throwIfNoEntry: false })?.isFile() === true && fs.readFileSync(f, 'utf8').includes(`\`${name}\``);
  },
  executionLaunch: (line) => /claude --model [^ `]+ --effort [^ `]+/.exec(line)?.[0] ?? '',
  launchFor: (tier) => `launch-${tier}`,
};

const covered = new Set();

// CASES from CWD: one bash sources the libraries once and runs each case in a
// subshell; the module runs each in process. Output and status must be equal.
// The values a case's result holds that differ from one run to the next.
const CTX = () => ({ tmp, home: F.home, host: os.hostname(), version: VERSION, root: REPO_ROOT });
const TW = twins(import.meta.url, ['auto-run', 'workspace', 'register', 'roadmap', 'route'].map((lib) => `${LIB}${lib}.sh`));

function compareMany(cases, cwd) {
  const env = BASE;
  const dir = slash(fs.mkdtempSync(`${tmp}/batch-`));
  const scripts = cases.map(([, script, , shape]) => `${script}${tail[shape] ?? ''}`);
  const live = TW.shell;
  if (live) runBatch(['auto-run', 'workspace', 'register', 'roadmap', 'route'].map((lib) => `${LIB}${lib}.sh`), scripts, { cwd, env: { ...env, PWD: cwd }, dir, prelude: HELPERS_SH });
  cases.forEach(([label, script, fn, shape], i) => {
    covered.add(label);
    const sh = live ? { stdout: fs.readFileSync(`${dir}/${i}.out`, 'utf8'), stderr: fs.readFileSync(`${dir}/${i}.err`, 'utf8'), status: Number(fs.readFileSync(`${dir}/${i}.st`, 'utf8')) } : undefined;
    const node = inProcess(cwd, env, () => nodeCall(fn, shape));
    TW.check({ id: canonical(`${label}: ${script} in ${cwd}`, CTX()), fn: label, node: canonical(node, CTX()), shell: sh && canonical(sh, CTX()) });
  });
  fs.rmSync(dir, { recursive: true, force: true });
}

const k = (label, script, fn, shape) => [label, script, fn, shape];

function roadmapCases() {
  const cases = [];
  const add = (label, script, fn, shape) => cases.push(k(label, script, fn, shape));
  add('_roadmap_ws_load', '_roadmap_ws_load', () => R.roadmapWsLoad() ?? 0, 'status');
  for (const name of [`${D}/roadmap.md`, `./${D}/roadmap.md`, 'docs/forge/roadmap.md', `${D}/roadmaps/x.md`, reg('epic'), 'roadmap.md']) {
    add('_roadmap_is_roadmap', `_roadmap_is_roadmap ${q(name)}`, () => R.roadmapIsRoadmap(name), 'bool');
  }
  for (const root of [F.main, F.ws, F.wsr, F.lane, F.bare, F.outside]) {
    add('roadmap_path', `roadmap_path ${q(root)}`, () => R.roadmapPath(root), 'opt');
    add('roadmap_file', `roadmap_file ${q(root)}`, () => R.roadmapFile(root), 'opt');
  }
  for (const file of [`${F.main}/${D}/roadmap.md`, `${F.main}/${reg('m1')}`, `${F.main}/${reg('epic')}`, `${F.crlf}/roadmap.md`, `${F.crlf}/epic.md`]) {
    add('roadmap_scan', `roadmap_scan ${q(file)}`, () => R.roadmapScan(file), 'lines');
    add('roadmap_rows', `roadmap_rows ${q(file)}`, () => R.roadmapRows(file), 'lines');
    add('roadmap_current', `roadmap_current ${q(file)}`, () => R.roadmapCurrent(file), 'opt');
  }
  for (const r of [reg('m1'), reg('m2'), reg('none'), `${F.main}/${reg('epic')}`, `${F.crlf}/m1.md`]) {
    add('roadmap_registers', `roadmap_registers ${q(F.main)} ${q(r)}`, () => R.roadmapRegisters(F.main, r), 'lines');
  }
  for (const cell of ['`x`', '-', '', '`-`', '``']) add('_programme_cell', `_programme_cell ${q(cell)}`, () => R.programmeCell(cell), 'opt');
  for (const p of ['2026-01-02-light', '2026-01-03-standard', '2026-01-07-s2c', '2026-01-09-lettered']) {
    const file = `${F.main}/${plan(p)}`;
    add('_programme_spec', `_programme_spec ${q(file)}`, () => R.programmeSpec(file), 'always');
  }
  for (const [root, prog] of [[F.main, reg('epic')], [F.main, `${D}/roadmap.md`], [F.bare, `${D}/roadmap.md`], [F.main, reg('none')]]) {
    add('programme_registers', `programme_registers ${q(root)} ${q(prog)}`, () => R.programmeRegisters(root, prog), 'lines');
  }
  for (const keys of [[plan('2026-01-02-light')], [spec('s2'), spec('full')], ['nothing']]) {
    add('_programme_parents', `_programme_parents ${q(F.main)} ${keys.map(q).join(' ')}`, () => R.programmeParents(F.main, ...keys), 'lines');
  }
  for (const [root, p] of [[F.main, plan('2026-01-02-light')], [F.main, `${F.main}/${plan('2026-01-03-standard')}`], [F.main, plan('2026-01-04-full')],
    [F.main, plan('2026-01-10-bare')], [F.main, plan('nosuch')], [F.bare, plan('2026-01-02-light')], [F.main, plan('2026-01-06-s2b')]]) {
    add('_programme_scope_plan', `_programme_scope_plan ${q(root)} ${q(p)}`, () => R.programmeScopePlan(root, p), 'lines');
    add('programme_scope', `programme_scope ${q(root)} ${q(p)}`, () => R.programmeScope(root, p), 'lines');
  }
  for (const root of [F.main, F.bare, F.wt]) {
    add('_programme_scope_all', `_programme_scope_all ${q(root)}`, () => R.programmeScopeAll(root), 'lines');
    add('programme_scope', `programme_scope ${q(root)}`, () => R.programmeScope(root), 'lines');
  }
  for (const root of [F.ws, F.wsr, F.lane]) add('programme_scope', `programme_scope ${q(root)} ${q(plan('2026-01-02-light'))}`, () => R.programmeScope(root, plan('2026-01-02-light')), 'lines');
  for (const [root, p] of [[F.main, `${F.main}/${plan('2026-01-02-light')}`], [F.main, `${F.main}/${plan('2026-01-03-standard')}`],
    [F.main, `${F.main}/${plan('2026-01-04-full')}`], [F.main, `${F.main}/${plan('2026-01-10-bare')}`], [F.bare, `${F.bare}/${plan('2026-01-02-light')}`],
    [F.main, plan('2026-01-02-light')]]) {
    add('register_plan_rows', `register_plan_rows ${q(root)} ${q(p)}`, () => G.registerPlanRows(root, p), 'lines');
    add('_register_plan_rows', `_register_plan_rows ${q(root)} ${q(p)}`, () => P.dforgeSubshell(() => G.registerPlanRowsAll(root, p)), 'lines');
  }
  return cases;
}

const open = (root, r) => G.registerOpen(`${root}/${reg(r)}`).map((row) => `${root}/${reg(r)}\t${row}`);
const ROUTE_OUT = 'kind target action launchCmd launchPlan launchDir held waiting built stale elsewhere unrecorded'.split(' ');
const ROUTE_VARS = 'KIND TARGET ACTION LAUNCH_CMD LAUNCH_PLAN LAUNCH_DIR HELD WAITING BUILT STALE ELSEWHERE UNRECORDED'.split(' ').map((v) => `"$ROUTE_${v}"`).join(' ');

function routeCases() {
  const cases = [];
  const add = (label, script, fn, shape) => cases.push(k(label, script, fn, shape));
  const init = (root) => `dforge_stores_init ${q(root)}; `;
  for (const root of [F.main, F.wt, F.bare, F.outside]) {
    add('_plan_roots', `${init(root)}_plan_roots ${q(root)}`, () => (P.dforgeStoresInit(root), T.planRoots(root)), 'rows');
  }
  for (const [root, s] of [[F.main, spec('s2')], [F.main, `./${spec('s5')}`], [F.main, 'docs/forge/specs/s4.md'], [F.wt, spec('s2')], [F.main, spec('prog')], [F.main, ''], [F.bare, spec('s3')]]) {
    add('_spec_plan_files', `${init(root)}_spec_plan_files ${q(root)} ${q(s)}`, () => (P.dforgeStoresInit(root), T.specPlanFiles(root, s)), 'lines');
  }
  for (const p of ['2026-01-06-s2b', '2026-01-04-s2old', '2026-01-05-same', '2026-01-02-light', 'nodate', '2026-01-02-x/']) {
    const file = `${F.main}/${plan(p)}`;
    add('_route_counted', `_route_counted ${q(file)}`, () => T.routeCounted(file), 'bool');
  }
  add('_route_counted', `_route_counted ${q(`${F.bare}/x/2026-01-01-y.md`)}`, () => T.routeCounted(`${F.bare}/x/2026-01-01-y.md`), 'bool');
  for (const [r, s] of [['s3-reg', spec('s3')], ['s3-reg', `./${spec('s3')}`], ['epic', spec('s3')], ['epic', 'docs/superpowers/specs/light.md'], ['m1', spec('s1')]]) {
    const file = `${F.main}/${reg(r)}`;
    add('_route_covers', `_route_covers ${q(file)} ${q(s)}`, () => T.routeCovers(file, s), 'bool');
  }
  for (const [r, s] of [['s3-reg', spec('s3')], ['epic', spec('s1')]]) {
    const file = `${F.crlf}/${r}.md`;
    add('_route_covers', `_route_covers ${q(file)} ${q(s)}`, () => T.routeCovers(file, s), 'bool');
  }
  for (const [root, finished] of [[F.main, ''], [F.main, plan('2026-01-02-light')], [F.bare, '']]) {
    for (const a of ['', '-', plan('2026-01-02-light'), `./${plan('2026-01-02-light')}`, plan('2026-01-01-done'), plan('2026-01-09-lettered'), spec('s2'), spec('s3'), spec('s4'),
      spec('s5'), 'other/elsewhere.md', 'auth', `${F.main}/${spec('s2')}`, plan('2026-01-08-notask')]) {
      const ctx = { root, finished, ...helpers };
      add('_route_class', `ROUTE_ROOT=${q(root)} ROUTE_FINISHED=${q(finished)}; ${init(root)}_route_class ${q(a)}; printf '%s\\n' "$_ROUTE_CLASS"`,
        () => (P.dforgeStoresInit(root), T.routeClass(a, ctx)), 'always');
    }
  }
  for (const [root, primary] of [[F.main, F.main], [F.wt, F.main], [F.bare, F.bare], [F.main, '']]) {
    for (const p of ['2026-01-04-full', '2026-01-03-standard', '2026-01-02-light', '2026-01-09-lettered', '2026-01-06-s2b']) {
      const path = `${root}/${plan(p)}`;
      add('_route_held', `ROUTE_ROOT=${q(root)} _ROUTE_PRIMARY=${q(primary)} _ROUTE_RUNS=$(ar_runs_json ${q(primary)} 2>/dev/null) || _ROUTE_RUNS='[]'; _route_held ${q(plan(p))} ${q(path)}; s=$?; printf '%s\\n' "$_ROUTE_HOLD"; exit $s`,
        () => T.routeHeld(plan(p), path, { root, primary, runs: S.arRunsJson(primary) ?? [] }), 'hold');
    }
  }
  const epic = open(F.main, 'epic');
  const pick = (...ids) => epic.filter((row) => ids.includes(row.split('\t')[1]));
  const sets = [
    [F.main, '', '', '', epic],
    [F.main, '', '', '', pick('5', '11')],
    [F.main, '', '', '', pick('11', '2', '12')],
    [F.main, plan('2026-01-02-light'), '', '', pick('1', '13')],
    [F.main, '', '', '', [...open(F.main, 's3-reg'), ...pick('4')]],
    [F.main, '', '', '', pick('3', '4')],
    [F.main, '', `M1\tone\tx\t${reg('m1')}\topen\t-`, '', pick('10', '6')],
    [F.main, '', `M1 only`, '', pick('10')],
    [F.main, '', `M1\tone`, 'yes', pick('10', '6')],
    [F.main, '', '', '', pick('10', '7', '8', '9', '6')],
    [F.main, '', '', '', pick('12')],
    [F.ws, '', '', '', pick('3')],
    [F.ws, plan('2026-01-03-standard'), '', '', pick('4', '13')],
    [F.main, '', '', '', pick('3')],
    [F.wt, '', '', '', pick('5')],
    [F.bare, '', '', '', open(F.bare, 'epic')],
    [F.main, '', '', '', []],
  ];
  for (const [root, finished, ms, outside, rows] of sets) {
    const ctx = { root, finished, ms, outsideMs: outside, ...helpers };
    const input = rows.map((row) => `${row}\n`).join('');
    add('route_rows', `ROUTE_ROOT=${q(root)} ROUTE_FINISHED=${q(finished)} ROUTE_MS=${q(ms)} ROUTE_OUTSIDE_MS=${q(outside)}; ${init(root)}`
      + `route_rows < <(printf '%s' ${q(input)}); printf '%s\\n' ${ROUTE_VARS}`,
    () => {
      P.dforgeStoresInit(root);
      const r = T.routeRows(rows, ctx);
      return ROUTE_OUT.map((key) => `${r[key]}\n`).join('');
    }, 'text');
  }
  return cases;
}

test('diff: roadmaps, programmes and the rows a plan carries', () => {
  compareMany(roadmapCases(), F.main);
  compareMany(roadmapCases().filter(([label]) => ['roadmap_path', 'programme_scope', '_route_class'].includes(label)), F.ws);
});

test('diff: the register router', () => {
  compareMany(routeCases(), F.main);
  compareMany(routeCases().filter(([label]) => ['_route_class', 'route_rows'].includes(label)), F.lane);
});

test('diff: every listed function has a case', () => {
  assert.deepEqual(FUNCTIONS.filter((name) => !covered.has(name)), []);
});
