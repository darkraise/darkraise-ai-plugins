import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as P from '../../../plugins/dforge/scripts/lib/core/plan.mjs';
import * as R from '../../../plugins/dforge/scripts/lib/core/register.mjs';
import { canonical, caseEnv, FIXED_NOW, HOSTS, REPO_ROOT, shellCall, twins, VERSION, wrapperSleeper } from './core-harness.mjs';

const win32 = process.platform === 'win32';
const slash = (p) => (win32 ? p.replace(/\\/g, '/') : p);
const SCRIPTS = slash(fileURLToPath(new URL('../../../plugins/dforge/scripts/', import.meta.url)));
const LAUNCH = slash(fileURLToPath(new URL('./fixtures/node-launch.sh', import.meta.url)));
const MODULE = new URL('../../../plugins/dforge/scripts/lib/core/register.mjs', import.meta.url).href;

// Every function Task 2's inventory lists for lib/plan.sh, lib/register.sh
// and lib/roots.sh; register_plan_rows and _register_plan_rows come with
// roadmap.mjs (Task 13, amendment A19).
const FUNCTIONS = `plan_tasks plan_lettered ledger_done ledger_plan ledger_blocked plan_header_line plan_header
plan_is_codex _plan_ctx plan_root plan_locate plan_ledger_any plan_item_citations plan_worktree_kind plan_checkout
_plan_ledger_names _plan_ledger_tree plan_ledger plan_apply_amendments plan_amendments_file plan_require_same_project
plan_final_review_state _plan_touches_code register_field register_scan register_cells register_rows register_open
register_covers register_files register_for_spec _dforge_path _dforge_long dforge_darkmem_possible _dforge_local
_dforge_applied_darkmem dforge_stores_init dforge_docs_root dforge_docs_store dforge_progress_store dforge_ledger_dir
dforge_handoff_file _dforge_handoff_key _dforge_handoff_listed dforge_handoff_key_check dforge_handoff_files
dforge_ledger_files dforge_name_key dforge_name_spellings dforge_resolve _dforge_name_of dforge_name`.split(/\s+/);

const PLAN = `# Three Plan

**Goal:** g
**Spec:** \`docs/dforge/specs/s.md\`
**Host:** codex

\`\`\`text
### Task 9: fenced, not a task
**Goal:** fenced
\`\`\`

### Task A1: lettered

### Task 1: First

**Items:** five#1, docs/dforge/registers/five.md#2, 3 and 4
**Items:** none here

### Task 2. Second
text two
### Task 003 - Third
\`\`\`\`md
\`\`\`
### Task 4: inside a four-backtick fence
\`\`\`
\`\`\`\`
end
`;
const LEDGER = `# SDD ledger — plan: docs/dforge/plans/2026-01-01-three.md
Task 1: implementer inline (assigned; base abc)
Task 1: complete (commits a..b, unreviewed) — done
Task 2: BLOCKED — ruling seat — x
Task 3: BLOCKED — x
Task 3: complete (commits b..c)
Task 2: waiting — a question
Task 3: minor (deferred): y
Task 10: complete (commits c..d)
Task 2: Ruling: z
`;
const amendment = (id, target, old, neu) => `## ${id} — ${target}\nReason: r\n### Old\n\`\`\`\`text\n${old}\n\`\`\`\`\n### New\n\`\`\`\`text\n${neu}\n\`\`\`\`\n\n`;
const REGISTER = `# Register

**Covers:** \`docs/dforge/specs/s.md\`, docs/forge/specs/t.md ,
**Source:** items

| # | Item | Assigned | Acceptance | State | Note |
|---|---|---|---|---|---|
| 1 | one | \`docs/dforge/plans/2026-01-01-three.md\` | a | open | - |
| 2 | two \\| pipe | - | b | done | n |
| 3 | three | - | c | deferred | why |
| 4 | four | - | d | bogus | - |
| 5 | five | - | e | verify | check |
| x | not numeric | - | f | open | - |
| 6 | short row |
\`\`\`text
| 7 | fenced | - | g | open | - |
\`\`\`
`;
const EMPTY_REGISTER = '# Empty\n\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n';

let tmp;
let wrapper;
const F = {};
const write = (file, text) => {
  fs.mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
  fs.writeFileSync(file, text);
  fs.utimesSync(file, FIXED_NOW, FIXED_NOW);
};
// The environment's identity outranks -c user.*, so both it and the dates are set here: a recorded commit id holds wherever the suite runs.
const GIT_COMMIT = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_AUTHOR_DATE: `@${FIXED_NOW} +0000`, GIT_COMMITTER_DATE: `@${FIXED_NOW} +0000` };
const git = (cwd, ...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_COMMIT } }).trim();
const commit = (cwd, file, text, message) => {
  write(`${cwd}/${file}`, text);
  git(cwd, 'add', file);
  git(cwd, 'commit', '-q', '-m', message);
  return git(cwd, 'rev-parse', 'HEAD');
};

before(() => {
  wrapper = wrapperSleeper();
  if (wrapper) process.env.DFORGE_WRAPPER_PID = wrapper.pid;
  tmp = slash(fs.realpathSync(fs.mkdtempSync(`${os.tmpdir()}/plan-register-`)));
  const repo = (F.repo = `${tmp}/repo`);
  fs.mkdirSync(repo);
  git(repo, 'init', '-q');
  write(`${repo}/docs/dforge/plans/2026-01-01-three.md`, PLAN);
  write(`${repo}/docs/dforge/plans/2026-01-01-crlf.md`, PLAN.replace(/\n/g, '\r\n'));
  write(`${repo}/docs/dforge/plans/2026-01-01-alone.md`, '# Alone\n\n**Spec:** docs/forge/specs/s.md\n\n### Task 1: Only\n');
  write(`${repo}/docs/dforge/registers/five.md`, REGISTER);
  write(`${repo}/docs/dforge/registers/empty.md`, EMPTY_REGISTER);
  git(repo, 'add', '.');
  F.c1 = commit(repo, 'code.txt', '1\n', 'c1');
  F.c2 = commit(repo, 'docs/dforge/notes.md', 'n\n', 'c2');
  git(repo, 'checkout', '-q', '-b', 'side');
  F.s1 = commit(repo, 'side.txt', 's\n', 's1');
  git(repo, 'checkout', '-q', 'main');
  F.c3 = commit(repo, 'docs/dforge/more.md', 'm\n', 'c3');
  git(repo, 'merge', '-q', '--no-ff', '-m', 'merge side', 'side');
  F.c4 = commit(repo, 'code2.txt', '2\n', 'c4');
  F.c5 = commit(repo, 'docs/dforge/last.md', 'l\n', 'c5');
  write(`${repo}/.dforge/sdd/2026-01-01-three/progress.md`, LEDGER);
  write(`${repo}/.dforge/sdd/2026-01-01-three/amendments.md`,
    amendment('A1', 'Header', '**Goal:** g', '**Goal:** amended') + amendment('A2', 'Task 2', 'text two', 'text two amended\nmore'));
  write(`${repo}/.dforge/handoff/adhoc-0123abcd.md`, 'h\n');
  F.wt = `${tmp}/wt`;
  git(repo, 'worktree', 'add', '-q', F.wt, '-b', 'wt');
  write(`${F.wt}/.dforge/sdd/2026-01-01-alone/progress.md`, '# SDD ledger — plan: docs/dforge/plans/2026-01-01-alone.md\n');
  write(`${F.wt}/.dforge/sdd/worktree.json`, '{"kind":"borrowed","madeFor":"2026-01-01-crlf"}\n');
  for (const name of ['2026-01-01-alone.md', 'latest.md', 'bad name.md']) write(`${F.wt}/.dforge/handoff/${name}`, 'h\n');
  write(`${tmp}/badrec/.dforge/sdd/worktree.json`, '{');
  write(`${tmp}/outside/note.md`, 'x\n');
  // A Windows runner without the symlink privilege takes a junction or none.
  try {
    fs.symlinkSync(repo, `${tmp}/link`, 'junction');
    F.link = `${tmp}/link`;
  } catch {
    F.link = null;
  }
  F.three = `${repo}/docs/dforge/plans/2026-01-01-three.md`;
  F.crlf = `${repo}/docs/dforge/plans/2026-01-01-crlf.md`;
  F.alone = `${repo}/docs/dforge/plans/2026-01-01-alone.md`;
  F.five = `${repo}/docs/dforge/registers/five.md`;
  write((F.fiveCrlf = `${tmp}/reg/five-crlf.md`), REGISTER.replace(/\n/g, '\r\n'));
  F.empty = `${repo}/docs/dforge/registers/empty.md`;
  F.amend = `${repo}/.dforge/sdd/2026-01-01-three/amendments.md`;
  write((F.incomplete = `${tmp}/amend/incomplete.md`), '## A1 — Task 1\n### Old\n````text\n### Task 1: First\n````\n');
  write((F.stray = `${tmp}/amend/stray.md`), amendment('A3', 'Task 2', 'not in the plan', 'x'));
  write((F.twice = `${tmp}/amend/twice.md`), amendment('A4', 'Header', '', 'x'));
  write((F.amendCrlf = `${tmp}/amend/crlf.md`), fs.readFileSync(F.amend, 'utf8').replace(/\n/g, '\r\n'));
  const short = (sha) => sha.slice(0, 7);
  F.ledgers = {
    none: 'Task 1: complete\n',
    nocommits: 'Final review: clean\n',
    head: `Final review: clean (commits ${short(F.c1)}..${short(F.c5)})\n`,
    bogus: 'Final review: clean (commits aaaaaaa..deadbee)\nFinal review: clean (commits a..b\n',
    stale: `Final review: clean (commits ${short(F.c1)}..${short(F.c2)}, 1 parked)\n`,
    docs: `Final review: clean (commits ${short(F.c1)}..${short(F.c4)})\r\n`,
    merged: `Final review: clean (commits ${short(F.c1)}..${short(F.s1)})\n`,
  };
  for (const [name, text] of Object.entries(F.ledgers)) write(`${tmp}/ledgers/${name}.md`, text);
  F.home = `${tmp}/home`;
  fs.mkdirSync(F.home);
  write(`${tmp}/home-dm/.dforge/config.json`, '{\n  "darkmem": {}\n}\n');
  const stores = { 'stores-empty': '', 'stores-bad': '{', 'stores-array': '[]', 'stores-null': 'null', 'stores-dm': JSON.stringify({ [repo]: { documents: 'darkmem' } }), 'stores-other': JSON.stringify({ '/elsewhere': { progress: 'darkmem' } }) };
  for (const [name, text] of Object.entries(stores)) write(`${tmp}/home-${name}/.dforge/stores.json`, text);
  // As tests/dforge/fixtures/darkmem-stores.sh maps a repository: both
  // families applied darkmem, kept in the mirror.
  const mirror = `${tmp}/home-mirror/.dforge/mirror/proj`;
  const applied = JSON.stringify({ [repo]: { documents: 'darkmem', progress: 'darkmem' } });
  write(`${tmp}/home-mirror/.dforge/config.json`, JSON.stringify({ darkmemEnabled: true, darkmem: { url: 'http://127.0.0.1:9', repos: { [repo]: { project: 'proj' } } } }));
  write(`${tmp}/home-mirror/.dforge/stores.json`, applied);
  write((F.mirrorPlan = `${mirror}/dforge/plans/2026-01-01-mirror.md`), '# Mirror\n\n### Task 1: One\n');
  write(`${mirror}/work/sdd/2026-01-01-three/progress.md`, LEDGER);
  write(`${mirror}/work/handoff/adhoc-11111111.md`, 'h\n');
  // A home under git: a mirror plan still belongs to the working directory's checkout.
  git(`${tmp}/home-mirror`, 'init', '-q');
  write(`${tmp}/home-broken/.dforge/config.json`, '{"darkmem": {}}');
  write(`${tmp}/home-broken/.dforge/stores.json`, applied);
});

after(() => {
  if (wrapper) {
    wrapper.stop();
    delete process.env.DFORGE_WRAPPER_PID;
  }
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// _plan_ctx of a plan argument that reads as an option: dirname refuses it, so
// the shell's $(dirname …) is empty. dirname's diagnostic is the platform's own
// wording (GNU, BSD or uutils), which node does not reproduce.
const PLAN_CTX_OPTION = [
  'e=$(mktemp); out=$(_plan_ctx --latest 2>"$e"); rc=$?; printf \'%s\\n\' "$out"',
  `sed -e '/^dirname: /d' -e "/^Try 'dirname --help'/d" -e '/^usage: dirname /d' -e "/^error: unexpected argument '.*' found\\$/,/^For more information, try '--help'\\.\\$/d" "$e" >&2`,
  'rm -f "$e"; (exit $rc)',
].join('; ');
const shapes = {
  lines: (v) => ({ stdout: v.map((l) => `${l}\n`).join(''), status: 0 }),
  line: (v) => ({ stdout: v === null ? '' : `${v}\n`, status: 0 }),
  found: (v) => ({ stdout: v === null ? '' : `${v}\n`, status: v === null ? 1 : 0 }),
  pair: (v) => ({ stdout: v ? `${v.join('\t')}\n` : '', status: v ? 0 : 1 }),
  pairs: (v) => ({ stdout: v.map((p) => `${p.join('\t')}\n`).join(''), status: 0 }),
  bool: (v) => ({ stdout: '', status: v ? 0 : 1 }),
  check: (v) => ({ stdout: '', status: v ? 0 : 2 }),
  status2: (v) => ({ stdout: v === null ? '' : `${v}\n`, status: v === null ? 2 : 0 }),
  text: (v) => ({ stdout: v, status: 0 }),
  none: () => ({ stdout: '', status: 0 }),
};

// The module's answer as the shell would print it: stdout, status, stderr.
function nodeCall(fn, shape) {
  let stderr = '';
  const write = process.stderr.write;
  process.stderr.write = (chunk) => {
    stderr += chunk;
    return true;
  };
  try {
    return { ...shapes[shape](fn()), stderr };
  } catch (error) {
    if (!(error instanceof P.ExitError)) throw error;
    return { stdout: '', status: error.status, stderr: `${stderr}${error.message}\n` };
  } finally {
    process.stderr.write = write;
  }
}

const T = twins(import.meta.url, [`${SCRIPTS}lib/register.sh`]);

// Run in CWD with HOME: the shell through core-harness, the module in process.
function compare(cwd, home, label, script, fn, shape) {
  const env = caseEnv({ HOME: home, PWD: cwd, DFORGE_NOW: String(FIXED_NOW), TZ: 'UTC', ...(wrapper && { DFORGE_WRAPPER_PID: wrapper.pid }) });
  const shell = T.shell ? shellCall('register', 'eval', [script], { cwd, env }) : undefined;
  const saved = { cwd: process.cwd(), env: { ...process.env } };
  const reset = (to) => {
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, to);
  };
  process.chdir(cwd);
  reset(env);
  let node;
  try {
    node = nodeCall(fn, shape);
  } finally {
    process.chdir(saved.cwd);
    reset(saved.env);
  }
  const ctx = { tmp, home, pids: wrapper ? [wrapper.pid] : [], host: HOSTS, version: VERSION, root: REPO_ROOT };
  T.check({ id: canonical(`${label}: ${script} in ${cwd} (HOME ${home})`, ctx), fn: label, node: canonical(node, ctx), shell: shell && canonical(shell, ctx) });
}

const roots = (s) => [s.top, s.docsStore, s.docsRoot, s.progressStore, s.ledgerRoot, s.handoffDir, s.project];
const ROOTS_SHELL = 'printf "%s\\n" "$_DFORGE_TOP" "$_DFORGE_DOCS_STORE" "$_DFORGE_DOCS_ROOT" "$_DFORGE_PROGRESS_STORE" "$_DFORGE_LEDGER_ROOT" "$_DFORGE_HANDOFF_DIR" "$_DFORGE_PROJECT"';

// [shell function, script, module call, shape]; the script runs in a bash
// that sourced lib/register.sh (and so lib/plan.sh and lib/roots.sh).
function rootCases(where) {
  const rel = 'docs/dforge/plans/2026-01-01-three.md';
  return [
    ['dforge_stores_init', `dforge_stores_init ${q(where)}; ${ROOTS_SHELL}`, () => roots(P.dforgeStoresInit(where)), 'lines'],
    ['dforge_stores_init', `dforge_stores_init; ${ROOTS_SHELL}`, () => roots(P.dforgeStoresInit()), 'lines'],
    ['dforge_docs_root', `dforge_docs_root ${q(where)}`, () => P.dforgeDocsRoot(where), 'line'],
    ['dforge_docs_store', `dforge_docs_store ${q(where)}`, () => P.dforgeDocsStore(where), 'line'],
    ['dforge_progress_store', 'dforge_progress_store', () => P.dforgeProgressStore(), 'line'],
    ['dforge_ledger_dir', `dforge_ledger_dir slug ${q(where)}`, () => P.dforgeLedgerDir('slug', where), 'line'],
    ['dforge_handoff_file', `dforge_handoff_file key-1 ${q(where)}`, () => P.dforgeHandoffFile('key-1', where), 'status2'],
    ['dforge_handoff_files', `dforge_handoff_files ${q(where)}`, () => P.dforgeHandoffFiles(where), 'lines'],
    ['dforge_ledger_files', `dforge_ledger_files ${q(where)}`, () => P.dforgeLedgerFiles(where), 'pairs'],
    ['dforge_resolve', `dforge_resolve docs/forge/plans/x.md ${q(where)}`, () => P.dforgeResolve('docs/forge/plans/x.md', where), 'line'],
    ['dforge_resolve', `dforge_resolve ./other/rel.md ${q(where)}`, () => P.dforgeResolve('./other/rel.md', where), 'line'],
    ['dforge_name', `dforge_name ${q(F.three)} ${q(where)}`, () => P.dforgeName(F.three, where), 'line'],
    ['dforge_name', `dforge_name ${rel}`, () => P.dforgeName(rel), 'line'],
    ['dforge_name', 'dforge_name dforge/plans/2026-01-01-three.md', () => P.dforgeName('dforge/plans/2026-01-01-three.md'), 'line'],
    ...(F.link ? [['dforge_name', `dforge_name ${q(`${F.link}/${rel}`)} ${q(F.repo)}`, () => P.dforgeName(`${F.link}/${rel}`, F.repo), 'line']] : []),
    ['dforge_name', `dforge_name ${q(`${tmp}/outside/note.md`)}`, () => P.dforgeName(`${tmp}/outside/note.md`), 'line'],
    ['dforge_name', `dforge_name ${q(`${tmp}/nowhere/x.md`)}`, () => P.dforgeName(`${tmp}/nowhere/x.md`), 'line'],
    ['_dforge_name_of', `dforge_stores_init ${q(where)}; _dforge_name_of ${q(`${F.repo}/docs/dforge/x.md`)}`, () => (P.dforgeStoresInit(where), P.dforgeNameOf(`${F.repo}/docs/dforge/x.md`)), 'found'],
    ['_dforge_name_of', `dforge_stores_init ${q(where)}; _dforge_name_of ${q(`${F.wt}/code.txt`)}`, () => (P.dforgeStoresInit(where), P.dforgeNameOf(`${F.wt}/code.txt`)), 'found'],
    ['plan_locate', `plan_locate ${rel}`, () => P.planLocate(rel), 'line'],
    ['plan_locate', 'plan_locate docs/forge/plans/2026-01-01-three.md', () => P.planLocate('docs/forge/plans/2026-01-01-three.md'), 'line'],
    ['plan_ledger', `plan_ledger ${q(F.three)}`, () => P.planLedger(F.three), 'line'],
    ['plan_ledger', `plan_ledger ${q(`${F.wt}/docs/dforge/plans/2026-01-01-alone.md`)}`, () => P.planLedger(`${F.wt}/docs/dforge/plans/2026-01-01-alone.md`), 'line'],
    ['_plan_ctx', `_plan_ctx ${q(`${tmp}/outside/note.md`)}`, () => P.planCtx(`${tmp}/outside/note.md`), 'line'],
    ['_plan_ctx', PLAN_CTX_OPTION, () => P.planCtx('--latest'), 'line'],
    ['plan_root', `plan_root ${q(`${tmp}/outside/note.md`)}`, () => P.planRoot(`${tmp}/outside/note.md`), 'line'],
    ['plan_require_same_project', `plan_require_same_project ${q(F.three)}`, () => P.planRequireSameProject(F.three, '_'), 'none'],
    ['plan_require_same_project', `plan_require_same_project ${q(`${F.wt}/x.md`)}`, () => P.planRequireSameProject(`${F.wt}/x.md`, '_'), 'none'],
    ['plan_require_same_project', `plan_require_same_project ${q(`${tmp}/outside/note.md`)}`, () => P.planRequireSameProject(`${tmp}/outside/note.md`, '_'), 'none'],
  ];
}

function repoCases() {
  const { repo, wt, three, crlf, alone, five, empty } = F;
  const header = P.planHeader(three).join('\n');
  const cases = [
    ['_dforge_path', '_dforge_path /a/b', () => P.dforgePath('/a/b'), 'line'],
    ['_dforge_long', `_dforge_long ${q(`${repo}/missing/x`)}`, () => P.dforgeLong(`${repo}/missing/x`), 'line'],
    ['_dforge_local', `_dforge_local ${q(`${tmp}/outside`)} ''; ${ROOTS_SHELL}`, () => roots(P.dforgeLocal(`${tmp}/outside`, '')), 'lines'],
    ['_dforge_local', `_dforge_local ${q(`${tmp}/outside`)} ${q(repo)}; ${ROOTS_SHELL}`, () => roots(P.dforgeLocal(`${tmp}/outside`, repo)), 'lines'],
    ['dforge_name_key', 'dforge_name_key ./docs/superpowers/plans/x.md', () => P.dforgeNameKey('./docs/superpowers/plans/x.md'), 'line'],
    ['dforge_name_key', 'dforge_name_key docs/forge/', () => P.dforgeNameKey('docs/forge/'), 'line'],
    ['dforge_name_key', 'dforge_name_key /', () => P.dforgeNameKey('/'), 'line'],
    ['dforge_name_key', 'dforge_name_key src/x', () => P.dforgeNameKey('src/x'), 'line'],
    ['dforge_name_spellings', 'dforge_name_spellings docs/forge/specs/s.md', () => P.dforgeNameSpellings('docs/forge/specs/s.md'), 'lines'],
    ['dforge_name_spellings', 'dforge_name_spellings docs/superpowers', () => P.dforgeNameSpellings('docs/superpowers'), 'lines'],
    ['dforge_name_spellings', 'dforge_name_spellings README.md', () => P.dforgeNameSpellings('README.md'), 'lines'],
    ['dforge_resolve', 'dforge_resolve docs/superpowers', () => P.dforgeResolve('docs/superpowers'), 'line'],
    ['dforge_resolve', 'dforge_resolve /abs/x', () => P.dforgeResolve('/abs/x'), 'line'],
    ['dforge_resolve', 'dforge_resolve C:/x', () => P.dforgeResolve('C:/x'), 'line'],
    ['dforge_handoff_file', 'dforge_handoff_file latest', () => P.dforgeHandoffFile('latest'), 'status2'],
    ['dforge_handoff_file', `dforge_handoff_file 'a b'`, () => P.dforgeHandoffFile('a b'), 'status2'],
  ];
  for (const key of ['2026-01-01-three', 'latest', 'a/b', 'x.y_z-1', '']) {
    cases.push(['_dforge_handoff_key', `_dforge_handoff_key ${q(key)}`, () => P.dforgeHandoffKey(key), 'bool']);
  }
  for (const file of [`${wt}/.dforge/handoff/2026-01-01-alone.md`, `${wt}/.dforge/handoff/latest.md`, `${wt}/.dforge/handoff/bad name.md`, `${wt}/.dforge/handoff/gone.md`]) {
    cases.push(['_dforge_handoff_listed', `_dforge_handoff_listed ${q(file)}`, () => P.dforgeHandoffListed(file), 'bool']);
  }
  for (const [kind, key] of [['plan', 'p'], ['plan', 'adhoc-1'], ['draft', 'latest'], ['adhoc', 'adhoc-0123abcd'], ['adhoc', 'adhoc-0123ABCD'], ['adhoc', 'adhoc-legacy-x.y'], ['other', 'x']]) {
    cases.push(['dforge_handoff_key_check', `dforge_handoff_key_check ${kind} ${q(key)}`, () => P.dforgeHandoffKeyCheck(kind, key), 'check']);
  }
  for (const file of [three, crlf, alone]) {
    cases.push(
      ['plan_tasks', `plan_tasks ${q(file)}`, () => P.planTasks(file), 'lines'],
      ['plan_lettered', `plan_lettered ${q(file)}`, () => P.planLettered(file), 'lines'],
      ['plan_header', `plan_header ${q(file)}`, () => P.planHeader(file), 'lines'],
      ['plan_header_line', `plan_header_line ${q(file)} Spec`, () => P.planHeaderLine(file, 'Spec'), 'line'],
      ['plan_header_line', `plan_header_line ${q(file)} Items`, () => P.planHeaderLine(file, 'Items'), 'line'],
      ['plan_item_citations', `plan_item_citations ${q(file)}`, () => P.planItemCitations(file), 'lines'],
      ['plan_amendments_file', `plan_amendments_file ${q(file)}`, () => P.planAmendmentsFile(file), 'line'],
      ['plan_ledger', `plan_ledger ${q(file)}`, () => P.planLedger(file), 'line'],
      ['plan_ledger_any', `plan_ledger_any ${q(repo)} ${q(file)}`, () => P.planLedgerAny(repo, file), 'pair'],
      ['plan_checkout', `plan_checkout ${q(repo)} ${q(file)}`, () => P.planCheckout(repo, file), 'line'],
      ['_plan_ctx', `_plan_ctx ${q(file)}`, () => P.planCtx(file), 'line'],
      ['plan_root', `plan_root ${q(file)}`, () => P.planRoot(file), 'line'],
      ['plan_apply_amendments', `plan_apply_amendments ${q(file)} ${q(F.amend)}`, () => P.planApplyAmendments(file, F.amend), 'text'],
      ['plan_apply_amendments', `plan_apply_amendments ${q(file)} ''`, () => P.planApplyAmendments(file, ''), 'text'],
    );
  }
  for (const amend of [F.incomplete, F.stray, F.twice, F.amendCrlf, `${tmp}/amend/missing.md`]) {
    cases.push(['plan_apply_amendments', `plan_apply_amendments ${q(three)} ${q(amend)}`, () => P.planApplyAmendments(three, amend), 'text']);
  }
  for (const ledger of [`${repo}/.dforge/sdd/2026-01-01-three/progress.md`, `${wt}/.dforge/sdd/2026-01-01-alone/progress.md`, five]) {
    cases.push(
      ['ledger_done', `ledger_done ${q(ledger)}`, () => P.ledgerDone(ledger), 'lines'],
      ['ledger_plan', `ledger_plan ${q(ledger)}`, () => P.ledgerPlan(ledger), 'line'],
      ['ledger_blocked', `ledger_blocked ${q(ledger)}`, () => P.ledgerBlocked(ledger), 'lines'],
    );
  }
  for (const [ledger, checkout] of [[`${wt}/.dforge/sdd/2026-01-01-alone/progress.md`, wt], [`${repo}/.dforge/sdd/2026-01-01-three/progress.md`, repo], [five, repo]]) {
    for (const key of ['docs/dforge/plans/2026-01-01-alone.md', 'docs/dforge/plans/2026-01-01-three.md']) {
      cases.push(['_plan_ledger_names', `dforge_stores_init ${q(repo)}; _plan_ledger_names ${q(ledger)} ${q(checkout)} ${q(key)}`,
        () => (P.dforgeStoresInit(repo), P.planLedgerNames(ledger, checkout, key)), 'bool']);
    }
  }
  for (const slug of ['2026-01-01-alone', '2026-01-01-three', 'nothing']) {
    cases.push(['_plan_ledger_tree', `_plan_ledger_tree ${q(repo)} ${slug}`, () => P.planLedgerTree(repo, slug), 'line']);
  }
  for (const [top, primary] of [[wt, repo], [repo, repo], [`${repo}/.worktrees/x`, repo], [`${repo}/worktrees/y`, repo], [`${tmp}/badrec`, repo]]) {
    cases.push(['plan_worktree_kind', `plan_worktree_kind ${q(top)} ${q(primary)}`, () => P.planWorktreeKind(top, primary), 'status2']);
  }
  cases.push(
    ['plan_is_codex', `plan_is_codex ${q(header)}`, () => P.planIsCodex(header), 'bool'],
    ['plan_is_codex', `plan_is_codex ${q('```\nHost: codex\n```')}`, () => P.planIsCodex('```\nHost: codex\n```'), 'bool'],
    ['_plan_touches_code', `_plan_touches_code ${q(repo)} ${q('docs/dforge/a.md\ncode.txt')}`, () => P.planTouchesCode(repo, 'docs/dforge/a.md\ncode.txt'), 'bool'],
    ['_plan_touches_code', `_plan_touches_code ${q(repo)} ${q('docs/dforge/a.md\n\ndocs/dforge/b/c.md')}`, () => P.planTouchesCode(repo, 'docs/dforge/a.md\n\ndocs/dforge/b/c.md'), 'bool'],
  );
  for (const name of Object.keys(F.ledgers)) {
    const ledger = `${tmp}/ledgers/${name}.md`;
    cases.push(['plan_final_review_state', `plan_final_review_state ${q(ledger)}`, () => P.planFinalReviewState(ledger), 'line']);
  }
  cases.push(['plan_final_review_state', `plan_final_review_state ${q(`${tmp}/ledgers/stale.md`)} ${q(`${tmp}/outside`)}`, () => P.planFinalReviewState(`${tmp}/ledgers/stale.md`, `${tmp}/outside`), 'line']);
  for (const file of [five, F.fiveCrlf, empty, F.three]) {
    cases.push(
      ['register_field', `register_field ${q(file)} Covers`, () => R.registerField(file, 'Covers'), 'line'],
      ['register_field', `register_field ${q(file)} Goal`, () => R.registerField(file, 'Goal'), 'line'],
      ['register_scan', `register_scan ${q(file)}`, () => R.registerScan(file), 'lines'],
      ['register_rows', `register_rows ${q(file)}`, () => R.registerRows(file), 'lines'],
      ['register_open', `register_open ${q(file)}`, () => R.registerOpen(file), 'lines'],
      ['register_covers', `register_covers ${q(file)}`, () => R.registerCovers(file), 'lines'],
      ['register_cells', `register_rows ${q(file)} | register_cells`, () => R.registerCells(shapes.lines(R.registerRows(file)).stdout), 'text'],
    );
  }
  cases.push(
    ['register_files', `register_files ${q(repo)}`, () => R.registerFiles(repo), 'lines'],
    ['register_files', `register_files ${q(`${tmp}/outside`)}`, () => R.registerFiles(`${tmp}/outside`), 'lines'],
    ['register_for_spec', `register_for_spec ${q(repo)} docs/superpowers/specs/s.md`, () => R.registerForSpec(repo, 'docs/superpowers/specs/s.md'), 'lines'],
    ['register_for_spec', `register_for_spec ${q(repo)} docs/dforge/specs/none.md docs/dforge/specs/t.md`, () => R.registerForSpec(repo, 'docs/dforge/specs/none.md', 'docs/dforge/specs/t.md'), 'lines'],
    ['register_for_spec', `register_for_spec ${q(repo)}`, () => R.registerForSpec(repo), 'lines'],
  );
  return cases;
}

function homeCases() {
  return ['home', 'home-dm', ...['empty', 'bad', 'array', 'null', 'dm', 'other'].map((s) => `home-stores-${s}`)].flatMap((name) => {
    const home = `${tmp}/${name}`;
    return [
      [home, 'dforge_darkmem_possible', 'dforge_darkmem_possible', () => P.dforgeDarkmemPossible(), 'bool'],
      [home, '_dforge_applied_darkmem', `_dforge_applied_darkmem ${q(F.wt)}`, () => P.dforgeAppliedDarkmem(F.wt), 'bool'],
    ];
  });
}

test('diff: plan, ledger and register reads match lib/plan.sh and lib/register.sh', () => {
  for (const [label, script, fn, shape] of repoCases()) compare(F.repo, F.home, label, script, fn, shape);
});

test('diff: roots match lib/roots.sh from each checkout and outside any', () => {
  for (const [cwd, where] of [[F.repo, F.repo], [F.wt, F.wt], [`${F.repo}/docs`, `${F.repo}/docs`], [`${tmp}/outside`, `${tmp}/outside`], [F.repo, F.wt]]) {
    for (const [label, script, fn, shape] of rootCases(where)) compare(cwd, F.home, label, script, fn, shape);
  }
  for (const [label, script, fn, shape] of rootCases(F.repo)) compare(F.repo, `${tmp}/home-dm`, label, script, fn, shape);
});

test('diff: roots and plans read through a darkmem mirror, and a resolver that fails', () => {
  const { repo, three, mirrorPlan } = F;
  const rel = 'docs/dforge/plans/2026-01-01-three.md';
  const mirrorCases = [
    ['plan_locate', `plan_locate ${rel}`, () => P.planLocate(rel), 'line'],
    ['plan_locate', `plan_locate ${q(mirrorPlan)}`, () => P.planLocate(mirrorPlan), 'line'],
    ['_plan_ctx', `_plan_ctx ${q(mirrorPlan)}`, () => P.planCtx(mirrorPlan), 'line'],
    ['plan_ledger', `plan_ledger ${q(three)}`, () => P.planLedger(three), 'line'],
    ['plan_ledger_any', `plan_ledger_any ${q(repo)} ${q(three)}`, () => P.planLedgerAny(repo, three), 'pair'],
    ['plan_checkout', `plan_checkout ${q(repo)} ${q(three)}`, () => P.planCheckout(repo, three), 'line'],
    ['plan_amendments_file', `plan_amendments_file ${q(three)}`, () => P.planAmendmentsFile(three), 'line'],
    ['plan_require_same_project', `plan_require_same_project ${q(mirrorPlan)}`, () => P.planRequireSameProject(mirrorPlan, '_'), 'none'],
    ['_plan_touches_code', `_plan_touches_code ${q(repo)} docs/dforge/a.md`, () => P.planTouchesCode(repo, 'docs/dforge/a.md'), 'bool'],
    ['register_files', `register_files ${q(repo)}`, () => R.registerFiles(repo), 'lines'],
  ];
  for (const [label, script, fn, shape] of [...rootCases(repo), ...mirrorCases]) compare(repo, `${tmp}/home-mirror`, label, script, fn, shape);
  for (const [label, script, fn, shape] of rootCases(F.wt)) compare(F.wt, `${tmp}/home-mirror`, label, script, fn, shape);
  for (const [label, script, fn, shape] of [...rootCases(repo), ...mirrorCases]) compare(repo, `${tmp}/home-broken`, label, script, fn, shape);
});

test('diff: the darkmem checks match per home', () => {
  for (const [home, label, script, fn, shape] of homeCases()) compare(F.repo, home, label, script, fn, shape);
});

test('diff: every listed function has a case', () => {
  const covered = new Set([...repoCases(), ...rootCases(F.repo)].map(([label]) => label).concat(homeCases().map(([, label]) => label)));
  assert.deepEqual(FUNCTIONS.filter((name) => !covered.has(name)), []);
});

test('register-write: concurrent register set and registerSet lose no update', async () => {
  const file = `${F.repo}/docs/dforge/registers/race.md`;
  const rows = Array.from({ length: 40 }, (_, i) => `| ${i + 1} | item ${i + 1} | - | a | open | - |\n`).join('');
  write(file, `# Race\n\n**Covers:** -\n\n| # | Item | Assigned | Acceptance | State | Note |\n|---|---|---|---|---|---|\n${rows}`);
  const go = `${tmp}/race.go`;
  const writer = `${tmp}/race-writer.mjs`;
  write(writer, `import fs from 'node:fs';
import { registerSet } from ${JSON.stringify(MODULE)};
const [file, go] = process.argv.slice(2);
const tick = new Int32Array(new SharedArrayBuffer(4));
while (!fs.existsSync(go)) Atomics.wait(tick, 0, 0, 10);
for (let id = 21; id <= 40; id++) { registerSet(file, String(id), 'done'); Atomics.wait(tick, 0, 0, 60); }
`);
  const env = { ...process.env, HOME: F.home };
  delete env.NODE_TEST_CONTEXT;
  const run = (command, args, extra = {}) => new Promise((resolve) => {
    const child = spawn(command, args, { cwd: F.repo, env: { ...env, ...extra }, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('close', (status) => resolve({ status, stderr }));
  });
  const shell = run('bash', ['-c', 'while [ ! -e "$1" ]; do sleep 0.01; done; for ((i = 1; i <= 20; i++)); do bash "$2" set "$3" "$i" done || exit 1; done', '_', go, `${SCRIPTS}register`, file]);
  const node = run('bash', [LAUNCH, writer, file, go]);
  fs.writeFileSync(go, '');
  const results = await Promise.all([shell, node]);
  assert.deepEqual(results, [{ status: 0, stderr: '' }, { status: 0, stderr: '' }]);
  const states = R.registerRows(file).map((row) => row.split('\t')[4]);
  assert.deepEqual(states, Array(40).fill('done'));

  // A shell writer paused while it holds the lock: registerSet waits for it,
  // so neither the row the shell writes on release nor Node's is lost.
  const pause = `${tmp}/race-pause`;
  const paused = run('bash', [`${SCRIPTS}register`, 'set', file, '1', 'doing'], { DFORGE_PAUSE_AT: 'lock-held', DFORGE_PAUSE_DIR: pause });
  const reached = `${pause}/lock-held.reached`;
  for (let i = 0; i < 600 && !fs.existsSync(reached); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(fs.existsSync(reached), 'the shell writer reached lock-held');
  const held = fs.readFileSync(file, 'utf8');
  const waiting = run('bash', [LAUNCH, '--input-type=module', '-e', `import { registerSet } from ${JSON.stringify(MODULE)}; registerSet(process.argv[1], '2', 'doing');`, file]);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(fs.readFileSync(file, 'utf8'), held, 'registerSet wrote while the shell held the lock');
  fs.writeFileSync(`${pause}/lock-held.go`, '');
  assert.deepEqual(await Promise.all([paused, waiting]), [{ status: 0, stderr: '' }, { status: 0, stderr: '' }]);
  assert.deepEqual(R.registerRows(file).slice(0, 2).map((row) => row.split('\t')[4]), ['doing', 'doing']);
});

// ledger_blocked's shell checks (plan-lib.test.sh, phase-0-verification A6),
// on Node: the shell function went with the shell body of next-step.
const LEDGER_BLOCKED = [
  ['ledger_blocked: a terminal BLOCKED', 'Task 2: BLOCKED — ruling seat — what to do\n', '2 '],
  ['ledger_blocked: a BLOCKED a later complete superseded', 'Task 6: BLOCKED — ruling seat — quota\nTask 6: implementer inline (assigned; base abc1234)\nTask 6: complete (def5678, unreviewed) — done: x\n', ''],
  ['ledger_blocked: a BLOCKED a later assignment superseded', 'Task 4: BLOCKED — ruling seat — what\nTask 4: implementer inline (assigned; base abc1234)\n', ''],
  ['ledger_blocked: non-terminal lines do not clear it', 'Task 3: BLOCKED — ruling seat — what\nTask 3: minor (deferred): a wart\nTask 3: parked — f — Ruling: why\nTask 3: Ruling: a call — why — cost\nRuling: a bare ruling — why — cost\nTask 3: waiting — which way?\n', '3 '],
  ...['—', '–', '-'].map((dash) => [`ledger_blocked: a waiting line with '${dash}' does not clear it`, `Task 3: BLOCKED — ruling seat — what\nTask 3: waiting ${dash} which way?\n`, '3 ']),
  ['ledger_blocked: unique and numerically sorted', 'Task 10: BLOCKED — a\nTask 2: BLOCKED — b\nTask 10: BLOCKED — c\n', '2 10 '],
  ['ledger_blocked: CRLF', 'Task 6: BLOCKED — ruling seat — quota\r\nTask 6: implementer inline (assigned; base abc1234)\r\nTask 6: complete (def5678, unreviewed) — done: x\r\n', ''],
  ['ledger_blocked: nothing blocked', 'Task 3: fix round 1/5 (x)\n', ''],
  ...['—', '–', '-'].map((dash) => [`A6: ledger_blocked steps over a waiting line with '${dash}'`, `Task 2: BLOCKED — needs a ruling\nTask 2: waiting ${dash} which colour?\n`, '2 ']),
  ['A6: ledger_blocked: a later task line that is not a waiting line clears the block', 'Task 2: BLOCKED — needs a ruling\nTask 2: implementer inline (assigned; base abc1234)\n', ''],
];
for (const [name, body, want] of LEDGER_BLOCKED) {
  test(name, () => {
    const file = `${fs.mkdtempSync(`${os.tmpdir()}/ledger-blocked-`)}/progress.md`;
    fs.writeFileSync(file, `# SDD ledger — plan: x${body.includes('\r') ? '\r' : ''}\n${body}`);
    assert.equal(P.ledgerBlocked(file).map((n) => `${n} `).join(''), want);
  });
}

const HOST_ROWS = [
  ['# P\n\n**Goal:** x\n', 'claude'],
  ['# P\n\nHost: codex\n', 'codex'],
  ['# P\n\n**Host:** antigravity\n', 'antigravity'],
  ['# P\n\n```\nHost: antigravity\n```\n', 'claude'],
  ['# P\n\nHost: gemini\n', 'unknown'],
];
test('planHost twins', () => {
  for (const [header, want] of HOST_ROWS) {
    assert.equal(P.planHost(header), want, header);
    const shell = execFileSync('bash', ['-c', '. lib/plan.sh; plan_host "$H"'], { cwd: SCRIPTS, env: { ...process.env, H: header }, encoding: 'utf8' }).trim();
    assert.equal(shell, want, `plan_host: ${header}`);
    const native = want === 'codex' || want === 'antigravity';
    assert.equal(P.planIsNative(header), native, header);
    const status = spawnSync('bash', ['-c', '. lib/plan.sh; plan_is_native "$H"'], { cwd: SCRIPTS, env: { ...process.env, H: header } }).status;
    assert.equal(status === 0, native, `plan_is_native: ${header}`);
  }
});

test('planExecutionPair', () => {
  assert.deepEqual(P.planExecutionPair('# P\n\n**Execution:** inline — antigravity gemini-4-carbon / high — heaviest task scores 6\n'), { host: 'antigravity', model: 'gemini-4-carbon', effort: 'high' });
  assert.deepEqual(P.planExecutionPair('# P\n\n**Execution:** inline — codex gpt-6.2-sol / high — x\n'), { host: 'codex', model: 'gpt-6.2-sol', effort: 'high' });
  assert.deepEqual(P.planExecutionPair('# P\n\n**Execution:** inline -- `antigravity gemini-4-neon / xhigh` - y\n'), { host: 'antigravity', model: 'gemini-4-neon', effort: 'xhigh' });
  assert.equal(P.planExecutionPair('# P\n\n**Execution:** inline — `claude --model opus --effort high` — x\n'), null);
});
